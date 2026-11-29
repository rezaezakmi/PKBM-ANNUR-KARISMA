import { createUserWithEmailAndPassword, signOut } from 'firebase/auth';
import {
  arrayUnion,
  deleteDoc,
  deleteField,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import * as XLSX from 'xlsx';
import { readSpreadsheetWorkbook } from '../utils/excelUtils';
import {
  buildInternalEmail,
  db,
  getProvisionerAuth,
  isValidUsernameFormat,
  normalizeUsername,
} from '../lib/firebase';
import {
  getStoredInstitutionId,
  INSTITUTION_CONFIGS,
  InstitutionId,
  tenantCollection,
  tenantDoc,
} from '../lib/institution';
import {
  Classroom,
  SessionIssuedCredential,
  Student,
  Teacher,
  UserProfile,
  UserRole,
} from '../types/siakad';

export interface CreateAccountInput {
  name: string;
  username: string;
  password: string;
  role: UserRole;
  linkedEntityId?: string;
  nis?: string;
  nip?: string;
  classLabel?: string;
}

export interface AccountImportRowPreview {
  rowNumber: number;
  name: string;
  username: string;
  password: string;
  rawRole: string;
  role: UserRole;
  kelas: string;
  matchedEntityId?: string;
  nis?: string;
  nip?: string;
  valid: boolean;
  reason?: string;
}

export function generateRandomPassword(length = 10): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%';
  const all = upper + lower + digits + symbols;

  const pick = (pool: string) => pool[Math.floor(Math.random() * pool.length)];
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < Math.max(8, length)) {
    chars.push(pick(all));
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

export async function isUsernameAvailable(
  rawUsername: string,
  existingUsers: UserProfile[] = [],
  ignoreUid?: string,
  institutionId: InstitutionId = getStoredInstitutionId()
): Promise<{ available: boolean; normalized: string; reason?: string }> {
  const normalized = normalizeUsername(rawUsername);
  if (normalized !== rawUsername.trim().toLowerCase() || rawUsername.includes(' ')) {
    return {
      available: false,
      normalized,
      reason:
        'Username hanya boleh huruf kecil, angka, titik (.), garis bawah (_), atau tanda hubung (-) tanpa spasi.',
    };
  }
  if (!isValidUsernameFormat(normalized)) {
    return {
      available: false,
      normalized,
      reason: 'Username harus terdiri dari 3–40 karakter huruf kecil/angka/._- tanpa spasi.',
    };
  }

  const localDuplicate = existingUsers.some(
    (u) => u.username.toLowerCase() === normalized && u.uid !== ignoreUid
  );
  if (localDuplicate) {
    return {
      available: false,
      normalized,
      reason: `Username "${normalized}" sudah dipakai akun lain.`,
    };
  }

  try {
    const lookupSnap = await getDoc(tenantDoc(db, institutionId, 'account_lookups', normalized));
    if (lookupSnap.exists()) {
      const targetUser = existingUsers.find((u) => u.uid === ignoreUid);
      const isSameEmail =
        targetUser && lookupSnap.data()?.internalEmail === targetUser.internalEmail;
      if (!isSameEmail) {
        return {
          available: false,
          normalized,
          reason: `Username "${normalized}" sudah terdaftar.`,
        };
      }
    }
  } catch {
    // Abaikan jika gagal memeriksa lookup
  }

  return { available: true, normalized };
}

export function isFirebaseRateLimitError(err: unknown): boolean {
  const code = String((err as { code?: string })?.code || '').toLowerCase();
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return (
    code.includes('too-many-requests') ||
    code.includes('quota-exceeded') ||
    msg.includes('too-many-requests') ||
    msg.includes('too_many_attempts') ||
    msg.includes('rate-limit') ||
    msg.includes('rate_limit') ||
    msg.includes('429')
  );
}

function generatePendingUid(): string {
  const timePart = Date.now().toString(36);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(10);
    crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `p_${timePart}_${hex}`;
  }
  const fallback = `${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 12)}`;
  return `p_${timePart}_${fallback.replace(/[^a-z0-9]/gi, '').slice(0, 20)}`;
}

/**
 * Menghasilkan token aktivasi 64-karakter heksadesimal deterministik menggunakan PBKDF2-SHA256
 * (100.000 iterasi) agar kredensial yang belum diaktivasi tidak pernah menyimpan sandi teks polos
 * di koleksi publik maupun profil pengguna.
 */
export async function deriveActivationClaimToken(params: {
  institutionId: InstitutionId;
  username: string;
  internalEmail: string;
  password: string;
}): Promise<string> {
  const cleanUser = normalizeUsername(params.username);
  const cleanEmail = params.internalEmail.trim().toLowerCase();
  const encoder = new TextEncoder();
  const saltBytes = encoder.encode(
    `siakad-jit-v1:${params.institutionId}:${cleanUser}:${cleanEmail}`
  );
  const passBytes = encoder.encode(params.password);

  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const baseKey = await crypto.subtle.importKey('raw', passBytes, { name: 'PBKDF2' }, false, [
      'deriveBits',
    ]);
    const derivedBits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: saltBytes,
        iterations: 100000,
        hash: 'SHA-256',
      },
      baseKey,
      256
    );
    return Array.from(new Uint8Array(derivedBits), (b) => b.toString(16).padStart(2, '0')).join(
      ''
    );
  }

  throw new Error('Peramban tidak mendukung Web Crypto API untuk aktivasi akun aman.');
}

async function provisionAuthCredentialWithRetry(
  username: string,
  version: number,
  password: string,
  institutionId: InstitutionId
): Promise<{ uid: string; internalEmail: string }> {
  const secondaryAuth = await getProvisionerAuth();
  let candidateEmail = buildInternalEmail(username, version, undefined, institutionId);

  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const cred = await createUserWithEmailAndPassword(
          secondaryAuth,
          candidateEmail,
          password
        );
        return { uid: cred.user.uid, internalEmail: candidateEmail };
      } catch (err: unknown) {
        const code = (err as { code?: string })?.code || '';
        if (code === 'auth/email-already-in-use' && attempt < 3) {
          const salt = `${Date.now().toString(36).slice(-3)}${attempt}`;
          candidateEmail = buildInternalEmail(username, version, salt, institutionId);
          continue;
        }
        throw err;
      }
    }
    throw new Error('Gagal membuat kredensial autentikasi.');
  } finally {
    await signOut(secondaryAuth).catch(() => {});
  }
}

async function provisionPendingAccountInFirestore(params: {
  cleanName: string;
  normalizedUsername: string;
  password: string;
  role: UserRole;
  status?: 'Aktif' | 'Nonaktif';
  authVersion: number;
  linkedEntityId?: string;
  nis?: string;
  nip?: string;
  classLabel?: string;
  adminUid: string;
  institutionId: InstitutionId;
  oldUid?: string;
}): Promise<SessionIssuedCredential> {
  const {
    cleanName,
    normalizedUsername,
    password,
    role,
    status = 'Aktif',
    authVersion,
    linkedEntityId,
    nis,
    nip,
    classLabel,
    adminUid,
    institutionId,
    oldUid,
  } = params;

  const pendingUid = generatePendingUid();
  const uniqueSalt = pendingUid.slice(-6);
  const internalEmail = buildInternalEmail(
    normalizedUsername,
    authVersion,
    uniqueSalt,
    institutionId
  );

  const claimToken = await deriveActivationClaimToken({
    institutionId,
    username: normalizedUsername,
    internalEmail,
    password,
  });

  const cleanNis = nis?.trim() ? nis.trim().slice(0, 32) : undefined;
  const cleanNip = nip?.trim() ? nip.trim().slice(0, 32) : undefined;
  const cleanLinkedId = linkedEntityId?.trim() ? linkedEntityId.trim().slice(0, 128) : undefined;
  const cleanClassLabel = classLabel?.trim() ? classLabel.trim().slice(0, 120) : undefined;

  const pendingPayload: Record<string, unknown> = {
    pendingUid,
    username: normalizedUsername,
    internalEmail,
    name: cleanName,
    role,
    status,
    authVersion,
    createdBy: adminUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (cleanNis) pendingPayload.nis = cleanNis;
  if (cleanNip) pendingPayload.nip = cleanNip;
  if (cleanLinkedId) pendingPayload.linkedEntityId = cleanLinkedId;
  if (cleanClassLabel) pendingPayload.classLabel = cleanClassLabel;

  // JANGAN PERNAH menyimpan password teks polos ke dokumen users atau account_lookups!
  const userPayload: Record<string, unknown> = {
    uid: pendingUid,
    username: normalizedUsername,
    internalEmail,
    name: cleanName,
    role,
    status,
    authVersion,
    pendingActivation: true,
    activationToken: claimToken,
    createdBy: adminUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (cleanNis) userPayload.nis = cleanNis;
  if (cleanNip) userPayload.nip = cleanNip;
  if (cleanLinkedId) userPayload.linkedEntityId = cleanLinkedId;
  if (cleanClassLabel) userPayload.classLabel = cleanClassLabel;

  const cardPayload: Record<string, unknown> = {
    uid: pendingUid,
    username: normalizedUsername,
    name: cleanName,
    role,
    cardPassword: password.slice(0, 64),
    updatedBy: adminUid,
    updatedAt: serverTimestamp(),
  };
  if (cleanClassLabel) cardPayload.classLabel = cleanClassLabel;

  await Promise.all([
    setDoc(tenantDoc(db, institutionId, 'pending_activations', claimToken), pendingPayload),
    setDoc(tenantDoc(db, institutionId, 'users', pendingUid), userPayload),
    setDoc(tenantDoc(db, institutionId, 'account_lookups', normalizedUsername), {
      username: normalizedUsername,
      internalEmail,
      pendingUid,
      updatedAt: serverTimestamp(),
    }),
    setDoc(tenantDoc(db, institutionId, 'login_card_credentials', pendingUid), cardPayload).catch(
      () => {}
    ),
  ]);

  await syncUidReferencesInFirestore({
    oldUid,
    newUid: pendingUid,
    role,
    linkedEntityId: cleanLinkedId,
    adminUid,
    institutionId,
  }).catch((err) => {
    console.warn('Sinkronisasi tautan UID parsial:', err);
  });

  return {
    uid: pendingUid,
    name: cleanName,
    username: normalizedUsername,
    password,
    role,
    classLabel: cleanClassLabel,
    issuedAt: new Date().toISOString(),
  };
}

/**
 * Memigrasikan seluruh tautan dokumen akademik dari pendingUid ke realUid
 * segera setelah pengguna berhasil melakukan aktivasi mandiri saat login pertama kali.
 */
export async function migratePendingUidReferencesAfterActivation(params: {
  realUid: string;
  pendingUid: string;
  role: UserRole;
  linkedEntityId?: string;
  username: string;
  activationToken: string;
  institutionId: InstitutionId;
}): Promise<void> {
  const { realUid, pendingUid, role, linkedEntityId, username, activationToken, institutionId } =
    params;
  if (!realUid || !pendingUid || realUid === pendingUid) return;

  const tCol = (name: string) => tenantCollection(db, institutionId, name);
  const tDoc = (name: string, id: string) => tenantDoc(db, institutionId, name, id);

  const replaceUid = (arr: unknown, maxLen: number): string[] => {
    const list = Array.isArray(arr) ? arr.filter((v): v is string => typeof v === 'string') : [];
    return Array.from(new Set([...list.filter((id) => id !== pendingUid), realUid])).slice(
      0,
      maxLen
    );
  };

  const cleanupTasks: Array<Promise<unknown>> = [
    updateDoc(tDoc('account_lookups', normalizeUsername(username)), {
      pendingUid: deleteField(),
      updatedAt: serverTimestamp(),
    }).catch(() => {}),
    deleteDoc(tDoc('pending_activations', activationToken)).catch(() => {}),
    deleteDoc(tDoc('users', pendingUid)).catch(() => {}),
    deleteDoc(tDoc('login_card_credentials', pendingUid)).catch(() => {}),
  ];

  if (role === 'murid') {
    if (linkedEntityId) {
      cleanupTasks.push(
        (async () => {
          const stuRef = tDoc('students', linkedEntityId);
          const stuSnap = await getDoc(stuRef);
          if (stuSnap.exists()) {
            await updateDoc(stuRef, {
              ownerUid: realUid,
              accessUids: replaceUid(stuSnap.data().accessUids, 30),
              updatedAt: serverTimestamp(),
            });
          }
        })().catch(() => {})
      );
    }

    cleanupTasks.push(
      (async () => {
        const tasksSnap = await getDocs(
          query(tCol('tasks'), where('targetStudentUids', 'array-contains', pendingUid))
        );
        await Promise.all(
          tasksSnap.docs.map((d) =>
            updateDoc(d.ref, {
              targetStudentUids: replaceUid(d.data().targetStudentUids, 100),
              updatedAt: serverTimestamp(),
            }).catch(() => {})
          )
        );
      })().catch(() => {})
    );

    cleanupTasks.push(
      (async () => {
        const attSnap = await getDocs(
          query(tCol('attendance_sessions'), where('studentUids', 'array-contains', pendingUid))
        );
        await Promise.all(
          attSnap.docs.map((d) =>
            updateDoc(d.ref, {
              studentUids: replaceUid(d.data().studentUids, 100),
              updatedAt: serverTimestamp(),
            }).catch(() => {})
          )
        );
      })().catch(() => {})
    );

    cleanupTasks.push(
      (async () => {
        const grdSnap = await getDocs(
          query(tCol('grade_records'), where('studentUid', '==', pendingUid))
        );
        await Promise.all(
          grdSnap.docs.map((d) =>
            updateDoc(d.ref, {
              studentUid: realUid,
              accessUids: replaceUid(d.data().accessUids, 50),
              updatedAt: serverTimestamp(),
            }).catch(() => {})
          )
        );
      })().catch(() => {})
    );
  } else if (role === 'guru') {
    if (linkedEntityId) {
      cleanupTasks.push(
        (async () => {
          const tRef = tDoc('teachers', linkedEntityId);
          const tSnap = await getDoc(tRef);
          if (tSnap.exists()) {
            await updateDoc(tRef, {
              ownerUid: realUid,
              accessUids: replaceUid(tSnap.data().accessUids, 30),
              updatedAt: serverTimestamp(),
            });
          }
        })().catch(() => {})
      );
    }

    cleanupTasks.push(
      (async () => {
        const asgSnap = await getDocs(
          query(tCol('assignments'), where('status', 'in', ['Aktif', 'Selesai']))
        );
        const matching = asgSnap.docs.filter((d) => d.data().teacherUid === pendingUid);
        await Promise.all(
          matching.map((d) =>
            updateDoc(d.ref, {
              teacherUid: realUid,
              accessUids: replaceUid(d.data().accessUids, 30),
              updatedAt: serverTimestamp(),
            }).catch(() => {})
          )
        );
      })().catch(() => {})
    );

    cleanupTasks.push(
      (async () => {
        const exSnap = await getDocs(
          query(tCol('exams'), where('accessUids', 'array-contains', pendingUid))
        );
        await Promise.all(
          exSnap.docs.map((d) =>
            updateDoc(d.ref, {
              accessUids: replaceUid(d.data().accessUids, 30),
              updatedAt: serverTimestamp(),
            }).catch(() => {})
          )
        );
      })().catch(() => {})
    );

    cleanupTasks.push(
      (async () => {
        const tdSnap = await getDocs(
          query(tCol('teaching_documents'), where('accessUids', 'array-contains', pendingUid))
        );
        await Promise.all(
          tdSnap.docs.map((d) =>
            updateDoc(d.ref, {
              accessUids: replaceUid(d.data().accessUids, 30),
              updatedAt: serverTimestamp(),
            }).catch(() => {})
          )
        );
      })().catch(() => {})
    );
  }

  await Promise.all(cleanupTasks);
}

async function syncUidReferencesInFirestore(params: {
  oldUid?: string;
  newUid: string;
  role: UserRole;
  linkedEntityId?: string;
  adminUid: string;
  institutionId: InstitutionId;
}): Promise<void> {
  const { oldUid, newUid, role, linkedEntityId, adminUid, institutionId } = params;
  const tCol = (name: string) => tenantCollection(db, institutionId, name);
  const tDoc = (name: string, id: string) => tenantDoc(db, institutionId, name, id);

  const replaceUidInArray = (arr: unknown): string[] => {
    const list = Array.isArray(arr) ? arr.filter((v): v is string => typeof v === 'string') : [];
    const filtered = oldUid ? list.filter((id) => id !== oldUid) : list;
    return Array.from(new Set([...filtered, newUid, adminUid].filter(Boolean)));
  };

  // 1. Tautkan dokumen student jika role murid & ada linkedEntityId atau oldUid
  if (role === 'murid') {
    if (linkedEntityId) {
      const stuRef = tDoc('students', linkedEntityId);
      const stuSnap = await getDoc(stuRef);
      if (stuSnap.exists()) {
        const d = stuSnap.data();
        await updateDoc(stuRef, {
          ownerUid: newUid,
          accessUids: replaceUidInArray(d.accessUids).slice(0, 30),
          updatedAt: serverTimestamp(),
        });
      }
    }

    if (oldUid && oldUid !== newUid) {
      const studentSnap = await getDocs(query(tCol('students'), where('ownerUid', '==', oldUid)));
      await Promise.all(
        studentSnap.docs.map((docSnap) =>
          updateDoc(docSnap.ref, {
            ownerUid: newUid,
            accessUids: replaceUidInArray(docSnap.data().accessUids).slice(0, 30),
            updatedAt: serverTimestamp(),
          })
        )
      );

      const [tasksSnap, tsubSnap, attSnap, grdSnap, exSubSnap] = await Promise.all([
        getDocs(query(tCol('tasks'), where('targetStudentUids', 'array-contains', oldUid))),
        getDocs(query(tCol('task_submissions'), where('studentUid', '==', oldUid))),
        getDocs(query(tCol('attendance_sessions'), where('studentUids', 'array-contains', oldUid))),
        getDocs(query(tCol('grade_records'), where('studentUid', '==', oldUid))),
        getDocs(query(tCol('exam_submissions'), where('studentUid', '==', oldUid))),
      ]);

      await Promise.all([
        ...tasksSnap.docs.map((d) => {
          const prevTargets = Array.isArray(d.data().targetStudentUids)
            ? d.data().targetStudentUids
            : [];
          const nextTargets = Array.from(
            new Set([...prevTargets.filter((x: string) => x !== oldUid), newUid])
          ).slice(0, 100);
          return updateDoc(d.ref, {
            targetStudentUids: nextTargets,
            updatedAt: serverTimestamp(),
          });
        }),
        ...tsubSnap.docs.map((d) =>
          updateDoc(d.ref, {
            studentUid: newUid,
            accessUids: replaceUidInArray(d.data().accessUids).slice(0, 50),
            updatedAt: serverTimestamp(),
          })
        ),
        ...attSnap.docs.map((d) => {
          const prevStudents = Array.isArray(d.data().studentUids) ? d.data().studentUids : [];
          const nextStudents = Array.from(
            new Set([...prevStudents.filter((x: string) => x !== oldUid), newUid])
          ).slice(0, 100);
          return updateDoc(d.ref, {
            studentUids: nextStudents,
            updatedAt: serverTimestamp(),
          });
        }),
        ...grdSnap.docs.map((d) =>
          updateDoc(d.ref, {
            studentUid: newUid,
            accessUids: replaceUidInArray(d.data().accessUids).slice(0, 50),
            updatedAt: serverTimestamp(),
          })
        ),
        ...exSubSnap.docs.map((d) =>
          updateDoc(d.ref, {
            studentUid: newUid,
            accessUids: replaceUidInArray(d.data().accessUids).slice(0, 30),
            updatedAt: serverTimestamp(),
          })
        ),
      ]);
    } else if (linkedEntityId) {
      const stuSnap = await getDoc(tDoc('students', linkedEntityId));
      const classId = stuSnap.exists() ? stuSnap.data().classId : null;
      if (classId) {
        const classTasksSnap = await getDocs(query(tCol('tasks'), where('classId', '==', classId)));
        await Promise.all(
          classTasksSnap.docs.map((d) => {
            const prev = Array.isArray(d.data().targetStudentUids)
              ? (d.data().targetStudentUids as string[])
              : [];
            if (prev.includes(newUid) || prev.length >= 100) {
              return Promise.resolve();
            }
            return updateDoc(d.ref, {
              targetStudentUids: arrayUnion(newUid),
              updatedAt: serverTimestamp(),
            });
          })
        );
      }
      const grdSnap = await getDocs(
        query(tCol('grade_records'), where('studentId', '==', linkedEntityId))
      );
      await Promise.all(
        grdSnap.docs.map((d) =>
          updateDoc(d.ref, {
            studentUid: newUid,
            updatedAt: serverTimestamp(),
          })
        )
      );
    }
  }

  // 2. Tautkan dokumen teacher & jadwal jika role guru
  if (role === 'guru') {
    if (linkedEntityId) {
      const tRef = tDoc('teachers', linkedEntityId);
      const tSnap = await getDoc(tRef);
      if (tSnap.exists()) {
        const d = tSnap.data();
        await updateDoc(tRef, {
          ownerUid: newUid,
          accessUids: replaceUidInArray(d.accessUids).slice(0, 30),
          updatedAt: serverTimestamp(),
        });
      }

      const allAsgSnap = await getDocs(
        query(tCol('assignments'), where('status', 'in', ['Aktif', 'Selesai']))
      );
      const asgByTeacherDocs = allAsgSnap.docs.filter((d) => d.data().teacherId === linkedEntityId);
      const classIds: string[] = [];
      await Promise.all(
        asgByTeacherDocs.map((d) => {
          if (d.data().classId) classIds.push(d.data().classId);
          return updateDoc(d.ref, {
            teacherUid: newUid,
            accessUids: replaceUidInArray(d.data().accessUids).slice(0, 30),
            updatedAt: serverTimestamp(),
          });
        })
      );

      for (const classId of Array.from(new Set(classIds))) {
        const stuInClassSnap = await getDocs(
          query(tCol('students'), where('classId', '==', classId))
        );
        await Promise.all(
          stuInClassSnap.docs.map((d) =>
            updateDoc(d.ref, {
              accessUids: replaceUidInArray(d.data().accessUids).slice(0, 30),
              updatedAt: serverTimestamp(),
            })
          )
        );
      }

      // 2b. Tautkan juga seluruh Draft & Naskah Ujian, Perangkat Ajar, serta Bank Soal milik guru tersebut
      if (tSnap.exists()) {
        const teacherNameNorm = String(tSnap.data().fullName || '').trim().toLowerCase();
        const teacherOldOwnerUid = String(tSnap.data().ownerUid || '').trim();
        const [allExamsSnap, allDocsSnap, allQbSnap] = await Promise.all([
          getDocs(tCol('exams')).catch(() => null),
          getDocs(tCol('teaching_documents')).catch(() => null),
          getDocs(tCol('question_bank')).catch(() => null),
        ]);
        const matchesTeacherAuthor = (data: Record<string, unknown>): boolean => {
          const authorNorm = String(data.authorName || '').trim().toLowerCase();
          const docOwner = String(data.ownerUid || '').trim();
          const list = Array.isArray(data.accessUids) ? (data.accessUids as string[]) : [];
          if (list.includes(newUid)) return false;
          if (teacherOldOwnerUid && (docOwner === teacherOldOwnerUid || list.includes(teacherOldOwnerUid))) {
            return true;
          }
          if (teacherNameNorm && authorNorm && (authorNorm === teacherNameNorm || authorNorm.includes(teacherNameNorm) || teacherNameNorm.includes(authorNorm))) {
            return true;
          }
          return false;
        };

        const linkUpdates: Array<Promise<unknown>> = [];
        allExamsSnap?.docs.forEach((d) => {
          if (matchesTeacherAuthor(d.data())) {
            linkUpdates.push(
              updateDoc(d.ref, {
                accessUids: replaceUidInArray(d.data().accessUids).slice(0, 30),
                updatedAt: serverTimestamp(),
              }).catch(() => {})
            );
          }
        });
        allDocsSnap?.docs.forEach((d) => {
          if (matchesTeacherAuthor(d.data())) {
            linkUpdates.push(
              updateDoc(d.ref, {
                accessUids: replaceUidInArray(d.data().accessUids).slice(0, 30),
                updatedAt: serverTimestamp(),
              }).catch(() => {})
            );
          }
        });
        allQbSnap?.docs.forEach((d) => {
          if (matchesTeacherAuthor(d.data())) {
            linkUpdates.push(
              updateDoc(d.ref, {
                accessUids: replaceUidInArray(d.data().accessUids).slice(0, 30),
                updatedAt: serverTimestamp(),
              }).catch(() => {})
            );
          }
        });
        if (linkUpdates.length > 0) {
          await Promise.all(linkUpdates);
        }
      }
    }

    if (oldUid && oldUid !== newUid) {
      const [
        asgUidSnap,
        tasksUidSnap,
        tsubAccessSnap,
        attUidSnap,
        gwUidSnap,
        grdUidSnap,
        tdSnap,
        qbSnap,
        exSnap,
      ] = await Promise.all([
        getDocs(query(tCol('assignments'), where('status', 'in', ['Aktif', 'Selesai']))),
        getDocs(query(tCol('tasks'), where('accessUids', 'array-contains', oldUid))),
        getDocs(query(tCol('task_submissions'), where('accessUids', 'array-contains', oldUid))),
        getDocs(query(tCol('attendance_sessions'), where('accessUids', 'array-contains', oldUid))),
        getDocs(query(tCol('grade_weights'), where('accessUids', 'array-contains', oldUid))),
        getDocs(query(tCol('grade_records'), where('accessUids', 'array-contains', oldUid))),
        getDocs(query(tCol('teaching_documents'), where('accessUids', 'array-contains', oldUid))),
        getDocs(query(tCol('question_bank'), where('accessUids', 'array-contains', oldUid))),
        getDocs(query(tCol('exams'), where('accessUids', 'array-contains', oldUid))),
      ]);

      const matchingAsgUidDocs = asgUidSnap.docs.filter((d) => {
        const list = Array.isArray(d.data().accessUids) ? d.data().accessUids : [];
        return list.includes(oldUid) || d.data().teacherUid === oldUid;
      });

      await Promise.all([
        ...matchingAsgUidDocs.map((d) =>
          updateDoc(d.ref, {
            teacherUid: d.data().teacherUid === oldUid ? newUid : d.data().teacherUid,
            accessUids: replaceUidInArray(d.data().accessUids).slice(0, 30),
            updatedAt: serverTimestamp(),
          })
        ),
        ...tasksUidSnap.docs.map((d) =>
          updateDoc(d.ref, {
            teacherUid: d.data().teacherUid === oldUid ? newUid : d.data().teacherUid,
            ownerUid: d.data().ownerUid === oldUid ? newUid : d.data().ownerUid,
            accessUids: replaceUidInArray(d.data().accessUids).slice(0, 50),
            updatedAt: serverTimestamp(),
          })
        ),
        ...tsubAccessSnap.docs.map((d) =>
          updateDoc(d.ref, {
            accessUids: replaceUidInArray(d.data().accessUids).slice(0, 50),
            updatedAt: serverTimestamp(),
          })
        ),
        ...attUidSnap.docs.map((d) =>
          updateDoc(d.ref, {
            ownerUid: d.data().ownerUid === oldUid ? newUid : d.data().ownerUid,
            accessUids: replaceUidInArray(d.data().accessUids).slice(0, 50),
            updatedAt: serverTimestamp(),
          })
        ),
        ...gwUidSnap.docs.map((d) =>
          updateDoc(d.ref, {
            ownerUid: d.data().ownerUid === oldUid ? newUid : d.data().ownerUid,
            accessUids: replaceUidInArray(d.data().accessUids).slice(0, 50),
            updatedAt: serverTimestamp(),
          })
        ),
        ...grdUidSnap.docs.map((d) =>
          updateDoc(d.ref, {
            ownerUid: d.data().ownerUid === oldUid ? newUid : d.data().ownerUid,
            accessUids: replaceUidInArray(d.data().accessUids).slice(0, 50),
            updatedAt: serverTimestamp(),
          })
        ),
        ...tdSnap.docs.map((d) =>
          updateDoc(d.ref, {
            accessUids: replaceUidInArray(d.data().accessUids).slice(0, 30),
            updatedAt: serverTimestamp(),
          })
        ),
        ...qbSnap.docs.map((d) =>
          updateDoc(d.ref, {
            accessUids: replaceUidInArray(d.data().accessUids).slice(0, 30),
            updatedAt: serverTimestamp(),
          })
        ),
        ...exSnap.docs.map((d) =>
          updateDoc(d.ref, {
            accessUids: replaceUidInArray(d.data().accessUids).slice(0, 30),
            updatedAt: serverTimestamp(),
          })
        ),
      ]);
    }
  }
}

export async function createManagedAccount(params: {
  input: CreateAccountInput;
  adminUid: string;
  existingUsers: UserProfile[];
  institutionId?: InstitutionId;
  instantProvision?: boolean;
}): Promise<SessionIssuedCredential> {
  const { input, adminUid, existingUsers, instantProvision = true } = params;
  const institutionId: InstitutionId = params.institutionId || getStoredInstitutionId();

  const check = await isUsernameAvailable(input.username, existingUsers, undefined, institutionId);
  if (!check.available) {
    throw new Error(check.reason || 'Username tidak valid atau sudah digunakan.');
  }

  if (!input.password || input.password.length < 6) {
    throw new Error('Password minimal harus 6 karakter.');
  }

  const cleanName = input.name.trim().slice(0, 120);
  if (cleanName.length < 2) {
    throw new Error('Nama lengkap minimal 2 karakter.');
  }

  if (instantProvision) {
    return provisionPendingAccountInFirestore({
      cleanName,
      normalizedUsername: check.normalized,
      password: input.password,
      role: input.role,
      authVersion: 1,
      linkedEntityId: input.linkedEntityId,
      nis: input.nis,
      nip: input.nip,
      classLabel: input.classLabel,
      adminUid,
      institutionId,
    });
  }

  let newUid: string;
  let internalEmail: string;
  try {
    const provisioned = await provisionAuthCredentialWithRetry(
      check.normalized,
      1,
      input.password,
      institutionId
    );
    newUid = provisioned.uid;
    internalEmail = provisioned.internalEmail;
  } catch (err) {
    if (isFirebaseRateLimitError(err)) {
      return provisionPendingAccountInFirestore({
        cleanName,
        normalizedUsername: check.normalized,
        password: input.password,
        role: input.role,
        authVersion: 1,
        linkedEntityId: input.linkedEntityId,
        nis: input.nis,
        nip: input.nip,
        classLabel: input.classLabel,
        adminUid,
        institutionId,
      });
    }
    throw err;
  }

  // JANGAN PERNAH menyimpan password dalam bentuk apa pun ke dokumen users!
  const userPayload: Record<string, unknown> = {
    uid: newUid,
    username: check.normalized,
    internalEmail,
    name: cleanName,
    role: input.role,
    status: 'Aktif',
    authVersion: 1,
    createdBy: adminUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.nis?.trim()) userPayload.nis = input.nis.trim().slice(0, 32);
  if (input.nip?.trim()) userPayload.nip = input.nip.trim().slice(0, 32);
  if (input.linkedEntityId?.trim()) {
    userPayload.linkedEntityId = input.linkedEntityId.trim().slice(0, 128);
  }
  if (input.classLabel?.trim()) userPayload.classLabel = input.classLabel.trim().slice(0, 120);

  await setDoc(tenantDoc(db, institutionId, 'users', newUid), userPayload);
  await setDoc(tenantDoc(db, institutionId, 'account_lookups', check.normalized), {
    username: check.normalized,
    internalEmail,
    updatedAt: serverTimestamp(),
  });
  await setDoc(tenantDoc(db, institutionId, 'login_card_credentials', newUid), {
    uid: newUid,
    username: check.normalized,
    name: cleanName,
    role: input.role,
    ...(input.classLabel?.trim() ? { classLabel: input.classLabel.trim().slice(0, 120) } : {}),
    cardPassword: input.password.slice(0, 64),
    updatedBy: adminUid,
    updatedAt: serverTimestamp(),
  }).catch(() => {});

  await syncUidReferencesInFirestore({
    newUid,
    role: input.role,
    linkedEntityId: input.linkedEntityId,
    adminUid,
    institutionId,
  }).catch((err) => {
    console.warn('Sinkronisasi tautan UID parsial:', err);
  });

  return {
    uid: newUid,
    name: cleanName,
    username: check.normalized,
    password: input.password,
    role: input.role,
    classLabel: input.classLabel,
    issuedAt: new Date().toISOString(),
  };
}

export async function updateManagedUsername(params: {
  account: UserProfile;
  newUsernameRaw: string;
  newName?: string;
  newClassLabel?: string;
  existingUsers: UserProfile[];
  adminUid?: string;
  institutionId?: InstitutionId;
}): Promise<{ username: string }> {
  const { account, newUsernameRaw, newName, newClassLabel, existingUsers, adminUid } = params;
  const institutionId: InstitutionId =
    params.institutionId || account.institutionId || getStoredInstitutionId();

  const check = await isUsernameAvailable(
    newUsernameRaw,
    existingUsers,
    account.uid,
    institutionId
  );
  if (!check.available) {
    throw new Error(check.reason || 'Username tidak valid atau sudah dipakai.');
  }

  const nextUsername = check.normalized;
  const isUsernameChanged = nextUsername !== account.username;
  const targetDocId = account.docId || account.uid;
  const nextName =
    newName && newName.trim().length >= 2 ? newName.trim().slice(0, 120) : account.name;
  const nextClassLabel =
    newClassLabel !== undefined ? newClassLabel.trim().slice(0, 120) : account.classLabel;

  let rotatedActivationToken: string | undefined;
  if (account.pendingActivation && account.activationToken) {
    const oldTokenRef = tenantDoc(db, institutionId, 'pending_activations', account.activationToken);
    if (isUsernameChanged) {
      const credSnap = await getDoc(
        tenantDoc(db, institutionId, 'login_card_credentials', targetDocId)
      ).catch(() => null);
      const savedCardPassword =
        credSnap && credSnap.exists() ? String(credSnap.data()?.cardPassword || '') : '';
      if (savedCardPassword.length >= 6) {
        const nextToken = await deriveActivationClaimToken({
          institutionId,
          username: nextUsername,
          internalEmail: account.internalEmail,
          password: savedCardPassword,
        });
        const pendingPayload: Record<string, unknown> = {
          pendingUid: targetDocId,
          username: nextUsername,
          internalEmail: account.internalEmail,
          name: nextName,
          role: account.role,
          status: account.status,
          authVersion: account.authVersion || 1,
          createdBy: adminUid || targetDocId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (account.nis) pendingPayload.nis = account.nis;
        if (account.nip) pendingPayload.nip = account.nip;
        if (account.linkedEntityId) pendingPayload.linkedEntityId = account.linkedEntityId;
        if (nextClassLabel) pendingPayload.classLabel = nextClassLabel;
        await setDoc(
          tenantDoc(db, institutionId, 'pending_activations', nextToken),
          pendingPayload
        );
        if (nextToken !== account.activationToken) {
          await deleteDoc(oldTokenRef).catch(() => {});
        }
        rotatedActivationToken = nextToken;
      }
    } else {
      const pendingPatch: Record<string, unknown> = {
        name: nextName,
        updatedAt: serverTimestamp(),
      };
      if (newClassLabel !== undefined) {
        pendingPatch.classLabel = nextClassLabel || '';
      }
      await updateDoc(oldTokenRef, pendingPatch).catch(() => {});
    }
  }

  if (isUsernameChanged) {
    const lookupPayload: Record<string, unknown> = {
      username: nextUsername,
      internalEmail: account.internalEmail,
      updatedAt: serverTimestamp(),
    };
    if (account.pendingActivation) {
      lookupPayload.pendingUid = targetDocId;
    }
    await setDoc(tenantDoc(db, institutionId, 'account_lookups', nextUsername), lookupPayload);
  }

  const patch: Record<string, unknown> = {
    username: nextUsername,
    updatedAt: serverTimestamp(),
  };
  if (newName && newName.trim().length >= 2) {
    patch.name = nextName;
  }
  if (newClassLabel !== undefined) {
    patch.classLabel = nextClassLabel || '';
  }
  if (rotatedActivationToken) {
    patch.activationToken = rotatedActivationToken;
  }

  await updateDoc(tenantDoc(db, institutionId, 'users', targetDocId), patch);

  try {
    const credRef = tenantDoc(db, institutionId, 'login_card_credentials', targetDocId);
    const credSnap = await getDoc(credRef);
    if (credSnap.exists()) {
      const credPatch: Record<string, unknown> = {
        username: nextUsername,
        ...(adminUid ? { updatedBy: adminUid } : {}),
        updatedAt: serverTimestamp(),
      };
      if (newName && newName.trim().length >= 2) {
        credPatch.name = nextName;
      }
      if (newClassLabel !== undefined) {
        credPatch.classLabel = nextClassLabel || '';
      }
      await updateDoc(credRef, credPatch).catch(() => {});
    }
  } catch {
    // Abaikan bila dokumen kartu belum tersimpan
  }

  if (isUsernameChanged && account.username) {
    await deleteDoc(
      tenantDoc(db, institutionId, 'account_lookups', normalizeUsername(account.username))
    ).catch(() => {});
  }

  return { username: nextUsername };
}

export async function saveLoginCardCredential(params: {
  account: UserProfile;
  cardPassword: string;
  actorUid: string;
  institutionId?: InstitutionId;
}): Promise<SessionIssuedCredential> {
  const { account, cardPassword, actorUid } = params;
  const institutionId: InstitutionId =
    params.institutionId || account.institutionId || getStoredInstitutionId();

  const cleanPwd = cardPassword.trim();
  if (cleanPwd.length < 6 || cleanPwd.length > 64) {
    throw new Error('Password kartu harus terdiri dari 6 hingga 64 karakter.');
  }

  const targetUid = account.docId || account.uid;
  const cleanName = (account.name || account.username).trim().slice(0, 120);
  const payload: Record<string, unknown> = {
    uid: targetUid,
    username: normalizeUsername(account.username),
    name: cleanName.length >= 2 ? cleanName : `${cleanName}__`.slice(0, 2),
    role: account.role,
    cardPassword: cleanPwd,
    updatedBy: actorUid,
    updatedAt: serverTimestamp(),
  };
  if (account.classLabel?.trim()) {
    payload.classLabel = account.classLabel.trim().slice(0, 120);
  }

  await setDoc(tenantDoc(db, institutionId, 'login_card_credentials', targetUid), payload);

  return {
    uid: targetUid,
    name: cleanName,
    username: normalizeUsername(account.username),
    password: cleanPwd,
    role: account.role,
    classLabel: account.classLabel,
    issuedAt: new Date().toISOString(),
  };
}

export async function resetManagedPassword(params: {
  account: UserProfile;
  newPassword: string;
  adminUid: string;
  institutionId?: InstitutionId;
  instantProvision?: boolean;
}): Promise<SessionIssuedCredential> {
  const { account, newPassword, adminUid, instantProvision = true } = params;
  const institutionId: InstitutionId =
    params.institutionId || account.institutionId || getStoredInstitutionId();

  if (account.uid === adminUid) {
    throw new Error(
      'Akun Admin yang sedang Anda gunakan tidak dapat direset dari sesi ini. Gunakan akun Admin lain jika ingin mereset password Anda sendiri.'
    );
  }
  if (!newPassword || newPassword.length < 6) {
    throw new Error('Password baru minimal harus 6 karakter.');
  }

  const nextVersion = Math.min(999, (account.authVersion || 1) + 1);
  const oldDocId = account.docId || account.uid;

  const cleanupOldDocs = async () => {
    await deleteDoc(tenantDoc(db, institutionId, 'users', oldDocId)).catch(() => {});
    await deleteDoc(tenantDoc(db, institutionId, 'login_card_credentials', oldDocId)).catch(
      () => {}
    );
    if (account.activationToken) {
      await deleteDoc(
        tenantDoc(db, institutionId, 'pending_activations', account.activationToken)
      ).catch(() => {});
    }
  };

  const runPendingReset = async (): Promise<SessionIssuedCredential> => {
    const issued = await provisionPendingAccountInFirestore({
      cleanName: account.name.trim().slice(0, 120),
      normalizedUsername: normalizeUsername(account.username),
      password: newPassword,
      role: account.role,
      status: account.status,
      authVersion: nextVersion,
      linkedEntityId: account.linkedEntityId,
      nis: account.nis,
      nip: account.nip,
      classLabel: account.classLabel,
      adminUid,
      institutionId,
      oldUid: account.uid,
    });
    await cleanupOldDocs();
    return issued;
  };

  if (instantProvision || account.pendingActivation) {
    return runPendingReset();
  }

  let newUid: string;
  let internalEmail: string;
  try {
    const provisioned = await provisionAuthCredentialWithRetry(
      account.username,
      nextVersion,
      newPassword,
      institutionId
    );
    newUid = provisioned.uid;
    internalEmail = provisioned.internalEmail;
  } catch (err) {
    if (isFirebaseRateLimitError(err)) {
      return runPendingReset();
    }
    throw err;
  }

  const newProfileDoc: Record<string, unknown> = {
    uid: newUid,
    username: account.username,
    internalEmail,
    name: account.name,
    role: account.role,
    status: account.status,
    authVersion: nextVersion,
    createdBy: adminUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (account.nis) newProfileDoc.nis = account.nis;
  if (account.nip) newProfileDoc.nip = account.nip;
  if (account.linkedEntityId) newProfileDoc.linkedEntityId = account.linkedEntityId;
  if (account.classLabel) newProfileDoc.classLabel = account.classLabel;

  await setDoc(tenantDoc(db, institutionId, 'users', newUid), newProfileDoc);
  await setDoc(tenantDoc(db, institutionId, 'account_lookups', account.username), {
    username: account.username,
    internalEmail,
    updatedAt: serverTimestamp(),
  });
  await setDoc(tenantDoc(db, institutionId, 'login_card_credentials', newUid), {
    uid: newUid,
    username: account.username,
    name: account.name.trim().slice(0, 120),
    role: account.role,
    ...(account.classLabel?.trim() ? { classLabel: account.classLabel.trim().slice(0, 120) } : {}),
    cardPassword: newPassword.slice(0, 64),
    updatedBy: adminUid,
    updatedAt: serverTimestamp(),
  }).catch(() => {});

  await syncUidReferencesInFirestore({
    oldUid: account.uid,
    newUid,
    role: account.role,
    linkedEntityId: account.linkedEntityId,
    adminUid,
    institutionId,
  }).catch((err) => {
    console.warn('Peringatan migrasi UID saat reset password:', err);
  });

  await cleanupOldDocs();

  return {
    uid: newUid,
    name: account.name,
    username: account.username,
    password: newPassword,
    role: account.role,
    classLabel: account.classLabel,
    issuedAt: new Date().toISOString(),
  };
}

export async function toggleManagedAccountStatus(params: {
  account: UserProfile;
  nextStatus: 'Aktif' | 'Nonaktif';
  adminUid: string;
  institutionId?: InstitutionId;
}): Promise<void> {
  const { account, nextStatus, adminUid } = params;
  const institutionId: InstitutionId =
    params.institutionId || account.institutionId || getStoredInstitutionId();

  if (account.uid === adminUid && nextStatus === 'Nonaktif') {
    throw new Error('Anda tidak dapat menonaktifkan akun Admin yang sedang aktif digunakan.');
  }
  await updateDoc(tenantDoc(db, institutionId, 'users', account.docId || account.uid), {
    status: nextStatus,
    updatedAt: serverTimestamp(),
  });
  if (account.pendingActivation && account.activationToken) {
    await updateDoc(
      tenantDoc(db, institutionId, 'pending_activations', account.activationToken),
      {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      }
    ).catch(() => {});
  }
}

export async function deleteManagedAccount(params: {
  account: UserProfile;
  adminUid: string;
  institutionId?: InstitutionId;
}): Promise<void> {
  const { account, adminUid } = params;
  const institutionId: InstitutionId =
    params.institutionId || account.institutionId || getStoredInstitutionId();

  const targetDocId = account.docId || account.uid;
  if (account.uid === adminUid || targetDocId === adminUid) {
    throw new Error('Anda tidak dapat menghapus akun Admin yang sedang login.');
  }

  try {
    const lookupKey = normalizeUsername(account.username);
    if (lookupKey) {
      await deleteDoc(tenantDoc(db, institutionId, 'account_lookups', lookupKey)).catch(() => {});
    }
  } catch {
    // Ignore lookup deletion failure if already removed
  }

  if (account.activationToken) {
    await deleteDoc(
      tenantDoc(db, institutionId, 'pending_activations', account.activationToken)
    ).catch(() => {});
  }

  if (account.linkedEntityId) {
    try {
      if (account.role === 'murid') {
        await updateDoc(tenantDoc(db, institutionId, 'students', account.linkedEntityId), {
          ownerUid: adminUid,
          updatedAt: serverTimestamp(),
        });
      } else if (account.role === 'guru') {
        await updateDoc(tenantDoc(db, institutionId, 'teachers', account.linkedEntityId), {
          ownerUid: adminUid,
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      // Ignore if linked entity does not exist
    }
  }

  await deleteDoc(tenantDoc(db, institutionId, 'users', targetDocId));
  await deleteDoc(tenantDoc(db, institutionId, 'login_card_credentials', targetDocId)).catch(
    () => {}
  );

  if (account.uid && account.uid !== targetDocId && account.uid !== adminUid) {
    await deleteDoc(tenantDoc(db, institutionId, 'users', account.uid)).catch(() => {});
    await deleteDoc(tenantDoc(db, institutionId, 'login_card_credentials', account.uid)).catch(
      () => {}
    );
  }
  if (account.username) {
    try {
      const dupSnap = await getDocs(
        query(tenantCollection(db, institutionId, 'users'), where('username', '==', account.username))
      );
      await Promise.all(
        dupSnap.docs
          .filter((d) => d.id !== adminUid && d.id !== targetDocId)
          .map((d) => deleteDoc(d.ref))
      );
    } catch {
      // Ignore duplicate sweep errors
    }
  }
}

function parseExcelRole(raw: string): UserRole | null {
  const val = raw.trim().toLowerCase();
  if (val === 'murid' || val === 'siswa' || val === 'warga belajar' || val === 'student') {
    return 'murid';
  }
  if (val === 'guru' || val === 'tutor' || val === 'teacher' || val === 'pengajar') {
    return 'guru';
  }
  if (val === 'kepala' || val === 'kepala pkbm' || val === 'kepala_pkbm' || val === 'headmaster') {
    return 'kepala_pkbm';
  }
  if (val === 'admin' || val === 'administrator' || val === 'operator') {
    return 'admin';
  }
  return null;
}

export async function parseAccountImportFile(params: {
  file: File;
  existingUsers: UserProfile[];
  students: Student[];
  teachers: Teacher[];
  classes: Classroom[];
}): Promise<AccountImportRowPreview[]> {
  const { file, existingUsers, students, teachers, classes } = params;
  const workbook = await readSpreadsheetWorkbook(file);
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('File Excel kosong atau tidak memiliki lembar kerja.');
  }
  const sheet = workbook.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
  if (rawRows.length === 0) {
    throw new Error('Tidak ditemukan baris data pada file Excel.');
  }

  const existingUsernames = new Set(existingUsers.map((u) => u.username.toLowerCase()));
  const seenInFile = new Set<string>();

  const results: AccountImportRowPreview[] = [];

  for (let i = 0; i < rawRows.length; i++) {
    const raw = rawRows[i];
    const rowNum = i + 2;

    const normalizedMap: Record<string, string> = {};
    Object.entries(raw).forEach(([k, v]) => {
      normalizedMap[k.trim().toLowerCase()] = String(v ?? '').trim();
    });

    const name =
      normalizedMap['nama'] ||
      normalizedMap['nama lengkap'] ||
      normalizedMap['name'] ||
      '';
    const rawUsername =
      normalizedMap['username'] ||
      normalizedMap['nama pengguna'] ||
      normalizedMap['user'] ||
      '';
    const password =
      normalizedMap['password'] ||
      normalizedMap['kata sandi'] ||
      normalizedMap['sandi'] ||
      '';
    const rawRole =
      normalizedMap['role'] ||
      normalizedMap['peran'] ||
      normalizedMap['jabatan'] ||
      'murid';
    const kelas =
      normalizedMap['kelas'] ||
      normalizedMap['class'] ||
      normalizedMap['mapel'] ||
      normalizedMap['kelas/mapel'] ||
      '';

    const cleanUsername = rawUsername.trim().toLowerCase();
    const parsedRole = parseExcelRole(rawRole);

    const reasons: string[] = [];
    if (name.length < 2) reasons.push('Nama minimal 2 karakter');
    if (!rawUsername) {
      reasons.push('Username wajib diisi');
    } else if (
      /\s/.test(rawUsername) ||
      rawUsername !== cleanUsername ||
      !isValidUsernameFormat(cleanUsername)
    ) {
      reasons.push('Username harus huruf kecil tanpa spasi (3-40 karakter: a-z, 0-9, . _ -)');
    } else if (existingUsernames.has(cleanUsername)) {
      reasons.push(`Username "${cleanUsername}" sudah ada`);
    } else if (seenInFile.has(cleanUsername)) {
      reasons.push(`Duplikat username "${cleanUsername}" di file`);
    }

    if (password.length < 6) {
      reasons.push('Password minimal 6 karakter');
    }

    if (!parsedRole) {
      reasons.push(`Role "${rawRole}" tidak dikenal (gunakan: guru, murid, kepala, admin)`);
    }

    let matchedEntityId: string | undefined;
    let nis: string | undefined;
    let nip: string | undefined;
    let resolvedClassLabel = kelas;

    if (parsedRole === 'murid') {
      const stu = students.find(
        (s) =>
          s.nis.toLowerCase() === cleanUsername ||
          s.fullName.toLowerCase() === name.toLowerCase()
      );
      if (stu) {
        matchedEntityId = stu.id;
        nis = stu.nis;
        if (!resolvedClassLabel) resolvedClassLabel = stu.className;
      } else if (kelas) {
        const clsMatch = classes.find((c) => c.name.toLowerCase() === kelas.toLowerCase());
        if (clsMatch) resolvedClassLabel = clsMatch.name;
      }
    } else if (parsedRole === 'guru') {
      const tch = teachers.find(
        (t) =>
          t.nip.toLowerCase() === cleanUsername ||
          t.fullName.toLowerCase() === name.toLowerCase()
      );
      if (tch) {
        matchedEntityId = tch.id;
        nip = tch.nip;
        if (!resolvedClassLabel) resolvedClassLabel = tch.specialization;
      }
    }

    if (cleanUsername) seenInFile.add(cleanUsername);

    results.push({
      rowNumber: rowNum,
      name,
      username: cleanUsername || rawUsername,
      password,
      rawRole,
      role: parsedRole || 'murid',
      kelas: resolvedClassLabel,
      matchedEntityId,
      nis,
      nip,
      valid: reasons.length === 0,
      reason: reasons.length > 0 ? reasons.join('; ') : undefined,
    });
  }

  return results;
}

export function downloadAccountImportTemplate(
  institutionId: InstitutionId = getStoredInstitutionId()
): void {
  const isAnNaila = institutionId === 'an_naila';
  const cfg = INSTITUTION_CONFIGS[institutionId];
  const sampleRows = [
    {
      nama: isAnNaila ? 'Fajar Sidiq Permana' : 'Budi Santoso',
      username: isAnNaila ? '2610c1201' : '2026001',
      password: isAnNaila ? 'PasswordFajar2026!' : 'PasswordBudi2026!',
      role: 'murid',
      kelas: isAnNaila ? 'Paket C - Kelas 12 AN-NAILA' : 'Paket C - Kelas 12 CIPANAS',
    },
    {
      nama: isAnNaila ? 'Dewi Rahmawati, S.Pd.' : 'Siti Aminah, S.Pd.',
      username: isAnNaila ? 'dewi.rahmawati' : 'siti.aminah',
      password: isAnNaila ? 'PasswordDewi2026!' : 'PasswordSiti2026!',
      role: 'guru',
      kelas: 'Bahasa Indonesia & Literasi',
    },
  ];
  const worksheet = XLSX.utils.json_to_sheet(sampleRows, {
    header: ['nama', 'username', 'password', 'role', 'kelas'],
  });
  worksheet['!cols'] = [
    { wch: 26 },
    { wch: 20 },
    { wch: 22 },
    { wch: 14 },
    { wch: 30 },
  ];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Template Akun');
  const slug = cfg.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  XLSX.writeFile(workbook, `template-import-akun-${slug}.xlsx`);
}

export interface RepairAllAccountLoginsResult {
  totalAccounts: number;
  repairedLookups: number;
  syncedExamDrafts: number;
  relinkedTeachers: number;
  relinkedStudents: number;
}

/**
 * Memperbaiki seluruh entri login (account_lookups) yang hilang/tidak sinkron untuk semua akun
 * di koleksi users, serta menautkan ulang akses Draft Ujian/Ulangan Guru dan entitas master
 * tanpa mengubah password akun yang sudah ada.
 */
export async function repairAllAccountLoginsAndLinks(params: {
  adminUid: string;
  institutionId?: InstitutionId;
}): Promise<RepairAllAccountLoginsResult> {
  const { adminUid } = params;
  const institutionId: InstitutionId = params.institutionId || getStoredInstitutionId();
  const tCol = (name: string) => tenantCollection(db, institutionId, name);
  const tDoc = (name: string, id: string) => tenantDoc(db, institutionId, name, id);

  const [usersSnap, lookupsSnap, teachersSnap, studentsSnap, examsSnap, assignmentsSnap] =
    await Promise.all([
      getDocs(tCol('users')),
      getDocs(tCol('account_lookups')).catch(() => null),
      getDocs(tCol('teachers')).catch(() => null),
      getDocs(tCol('students')).catch(() => null),
      getDocs(tCol('exams')).catch(() => null),
      getDocs(query(tCol('assignments'), where('status', 'in', ['Aktif', 'Selesai']))).catch(() => null),
    ]);

  const existingLookupMap = new Map<string, string>();
  lookupsSnap?.docs.forEach((d) => {
    existingLookupMap.set(d.id, String(d.data()?.internalEmail || ''));
  });

  const norm = (val?: unknown) => String(val || '').trim().toLowerCase();

  let repairedLookups = 0;
  let relinkedTeachers = 0;
  let relinkedStudents = 0;
  let syncedExamDrafts = 0;

  const teacherUsers: Array<{ uid: string; name: string; linkedEntityId?: string }> = [];
  const lookupWrites: Array<Promise<unknown>> = [];

  for (const uDoc of usersSnap.docs) {
    const data = uDoc.data();
    const uid = String(data.uid || uDoc.id);
    const username = normalizeUsername(String(data.username || ''));
    const internalEmail = String(data.internalEmail || '').trim();
    const role = String(data.role || 'murid') as UserRole;
    const name = String(data.name || '').trim();

    if (username && isValidUsernameFormat(username) && internalEmail) {
      if (existingLookupMap.get(username) !== internalEmail) {
        const lookupPayload: Record<string, unknown> = {
          username,
          internalEmail,
          updatedAt: serverTimestamp(),
        };
        if (data.pendingActivation === true) {
          lookupPayload.pendingUid = uid;
        }
        lookupWrites.push(
          setDoc(tDoc('account_lookups', username), lookupPayload).catch(() => {})
        );
        existingLookupMap.set(username, internalEmail);
        repairedLookups++;
      }
    }

    if (role === 'guru') {
      teacherUsers.push({
        uid,
        name,
        linkedEntityId: typeof data.linkedEntityId === 'string' ? data.linkedEntityId : undefined,
      });
    }
  }

  if (lookupWrites.length > 0) {
    await Promise.all(lookupWrites);
  }

  // Tautkan ulang guru dengan master teachers & assignments
  const teacherUidByName = new Map<string, string>();
  const teacherUidByTeacherId = new Map<string, string>();
  const teacherDocs = teachersSnap?.docs || [];
  const teacherRelinkOps: Array<Promise<unknown>> = [];

  for (const tu of teacherUsers) {
    if (tu.name) teacherUidByName.set(norm(tu.name), tu.uid);
    const matchedTeacherDoc = teacherDocs.find((td) => {
      const d = td.data();
      return (
        (tu.linkedEntityId && td.id === tu.linkedEntityId) ||
        String(d.ownerUid || '') === tu.uid ||
        (tu.name && norm(d.fullName) === norm(tu.name))
      );
    });
    if (matchedTeacherDoc) {
      const td = matchedTeacherDoc.data();
      teacherUidByTeacherId.set(matchedTeacherDoc.id, tu.uid);
      if (td.fullName) teacherUidByName.set(norm(td.fullName), tu.uid);
      const prevAccess = Array.isArray(td.accessUids) ? (td.accessUids as string[]) : [];
      if (td.ownerUid !== tu.uid || !prevAccess.includes(tu.uid)) {
        const nextAccess = Array.from(new Set([...prevAccess, adminUid, tu.uid].filter(Boolean))).slice(0, 30);
        teacherRelinkOps.push(
          updateDoc(matchedTeacherDoc.ref, {
            ownerUid: tu.uid,
            accessUids: nextAccess,
            updatedAt: serverTimestamp(),
          }).catch(() => {})
        );
        relinkedTeachers++;
      }
    }
  }

  // Sinkronkan teacherUid pada assignments
  assignmentsSnap?.docs.forEach((aDoc) => {
    const d = aDoc.data();
    const matchedUid =
      teacherUidByTeacherId.get(String(d.teacherId || '')) ||
      teacherUidByName.get(norm(d.teacherName));
    if (!matchedUid) return;
    const prevAccess = Array.isArray(d.accessUids) ? (d.accessUids as string[]) : [];
    if (d.teacherUid !== matchedUid || !prevAccess.includes(matchedUid)) {
      const nextAccess = Array.from(new Set([...prevAccess, adminUid, matchedUid].filter(Boolean))).slice(0, 30);
      teacherRelinkOps.push(
        updateDoc(aDoc.ref, {
          teacherUid: matchedUid,
          accessUids: nextAccess,
          updatedAt: serverTimestamp(),
        }).catch(() => {})
      );
    }
  });

  // Tautkan ulang seluruh naskah & Draft Ujian/Ulangan ke UID guru penyusun/pengampu
  const allTeacherUids = Array.from(new Set(teacherUsers.map((t) => t.uid)));
  examsSnap?.docs.forEach((eDoc) => {
    const d = eDoc.data();
    const authorNorm = norm(d.authorName);
    const mapelNorm = norm(d.mapel);
    const paketVal = String(d.paket || '');
    const prevAccess = Array.isArray(d.accessUids) ? (d.accessUids as string[]) : [];
    const matchedUids = new Set<string>();

    if (authorNorm) {
      const exactUid = teacherUidByName.get(authorNorm);
      if (exactUid) matchedUids.add(exactUid);
      teacherUsers.forEach((tu) => {
        const tn = norm(tu.name);
        if (tn && (authorNorm.includes(tn) || tn.includes(authorNorm))) {
          matchedUids.add(tu.uid);
        }
      });
    }

    // Cocokkan juga dengan guru yang mengampu mapel & paket tersebut di assignments
    assignmentsSnap?.docs.forEach((aDoc) => {
      const ad = aDoc.data();
      if (String(ad.paket || '') === paketVal && norm(ad.subjectName) === mapelNorm) {
        const tUid =
          teacherUidByTeacherId.get(String(ad.teacherId || '')) ||
          teacherUidByName.get(norm(ad.teacherName)) ||
          String(ad.teacherUid || '');
        if (tUid && allTeacherUids.includes(tUid)) {
          matchedUids.add(tUid);
        }
      }
    });

    const missingUids = Array.from(matchedUids).filter((u) => !prevAccess.includes(u));
    if (missingUids.length > 0) {
      const nextAccess = Array.from(new Set([...prevAccess, adminUid, ...missingUids])).slice(0, 30);
      teacherRelinkOps.push(
        updateDoc(eDoc.ref, {
          accessUids: nextAccess,
          updatedAt: serverTimestamp(),
        }).catch(() => {})
      );
      syncedExamDrafts++;
    }
  });

  // Tautkan ulang ownerUid & accessUids pada students milik akun murid eksisting
  const studentDocs = studentsSnap?.docs || [];
  const studentById = new Map(studentDocs.map((sd) => [sd.id, sd]));
  const studentByNis = new Map<string, (typeof studentDocs)[number]>();
  studentDocs.forEach((sd) => {
    const nis = norm(sd.data().nis);
    if (nis) studentByNis.set(nis, sd);
  });

  for (const uDoc of usersSnap.docs) {
    const d = uDoc.data();
    if (d.role !== 'murid') continue;
    const uid = String(d.uid || uDoc.id);
    const linked = typeof d.linkedEntityId === 'string' ? studentById.get(d.linkedEntityId) : undefined;
    const byNis = d.nis ? studentByNis.get(norm(d.nis)) : undefined;
    const targetStu = linked || byNis;
    if (!targetStu) continue;
    const sd = targetStu.data();
    const prevAccess = Array.isArray(sd.accessUids) ? (sd.accessUids as string[]) : [];
    if (sd.ownerUid !== uid || !prevAccess.includes(uid)) {
      const nextAccess = Array.from(new Set([...prevAccess, adminUid, uid].filter(Boolean))).slice(0, 30);
      teacherRelinkOps.push(
        updateDoc(targetStu.ref, {
          ownerUid: uid,
          accessUids: nextAccess,
          updatedAt: serverTimestamp(),
        }).catch(() => {})
      );
      relinkedStudents++;
    }
  }

  if (teacherRelinkOps.length > 0) {
    await Promise.all(teacherRelinkOps);
  }

  return {
    totalAccounts: usersSnap.size,
    repairedLookups,
    syncedExamDrafts,
    relinkedTeachers,
    relinkedStudents,
  };
}
