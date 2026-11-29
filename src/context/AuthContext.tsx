import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import {
  User,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  auth,
  buildInternalEmail,
  db,
  isValidUsernameFormat,
  normalizeUsername,
} from '../lib/firebase';
import {
  getOtherInstitutionId,
  getStoredInstitutionId,
  INSTITUTION_CONFIGS,
  InstitutionConfig,
  InstitutionId,
  isDemoTextLabel,
  setStoredInstitutionId,
  tenantDoc,
} from '../lib/institution';
import {
  deriveActivationClaimToken,
  migratePendingUidReferencesAfterActivation,
} from '../services/accountService';
import { UserProfile, UserRole } from '../types/siakad';
import { saveStoredCredentials } from '../utils/credentialStore';
import {
  clearSwSyncContext,
  enqueueOfflineMutation,
  isLikelyOfflineError,
} from '../utils/offlineSyncQueue';
import { clearSwTaskNotifState } from '../utils/taskPushNotifications';
import { playLoginSuccess, playLogout } from '../utils/soundEffects';

export type AuthMode = 'firebase';

interface LoginResult {
  ok: boolean;
  error?: string;
  cooldownSeconds?: number;
  needsEmailProviderEnable?: boolean;
}

interface ThrottleState {
  failures: number;
  lockedUntil: number;
}

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  institutionId: InstitutionId;
  institutionConfig: InstitutionConfig;
  setInstitutionId: (id: InstitutionId) => void;
  effectiveRole: UserRole;
  authMode: AuthMode | null;
  loading: boolean;
  setupCompleted: boolean;
  setupStatusByInstitution: Record<InstitutionId, boolean>;
  checkingSetup: boolean;
  isBootstrappedAdmin: boolean;
  cooldownSeconds: number;
  loginWithUsername: (
    username: string,
    password: string,
    targetInstitutionId?: InstitutionId
  ) => Promise<LoginResult>;
  setupFirstAdmin: (params: {
    name: string;
    username: string;
    password: string;
    institutionId?: InstitutionId;
  }) => Promise<LoginResult>;
  updateOwnProfileAvatar: (avatarUrl: string) => Promise<void>;
  updateOwnBasicIdentity: (params: { name: string; email?: string }) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const THROTTLE_STORAGE_KEY = 'siakad_login_throttle_v1';

function readThrottle(): ThrottleState {
  try {
    const raw = localStorage.getItem(THROTTLE_STORAGE_KEY);
    if (!raw) return { failures: 0, lockedUntil: 0 };
    const parsed = JSON.parse(raw) as Partial<ThrottleState>;
    return {
      failures: Number(parsed.failures || 0),
      lockedUntil: Number(parsed.lockedUntil || 0),
    };
  } catch {
    return { failures: 0, lockedUntil: 0 };
  }
}

function writeThrottle(state: ThrottleState): void {
  try {
    localStorage.setItem(THROTTLE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

function clearThrottle(): void {
  try {
    localStorage.removeItem(THROTTLE_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

function recordFailedAttempt(): { failures: number; waitSeconds: number } {
  const prev = readThrottle();
  const failures = prev.failures + 1;
  let waitSeconds = 0;
  if (failures >= 11) {
    waitSeconds = 120;
  } else if (failures >= 8) {
    waitSeconds = 60;
  } else if (failures >= 5) {
    waitSeconds = 30;
  }
  const lockedUntil = waitSeconds > 0 ? Date.now() + waitSeconds * 1000 : 0;
  writeThrottle({ failures, lockedUntil });
  return { failures, waitSeconds };
}

function mapSnapshotToProfile(
  uid: string,
  data: Record<string, unknown>,
  institutionId: InstitutionId
): UserProfile {
  const toIso = (val: unknown): string | undefined => {
    if (!val) return undefined;
    if (typeof val === 'string') return val;
    if (
      typeof val === 'object' &&
      val !== null &&
      'toDate' in val &&
      typeof (val as { toDate: () => Date }).toDate === 'function'
    ) {
      return (val as { toDate: () => Date }).toDate().toISOString();
    }
    return undefined;
  };

  return {
    uid: String(data.uid || uid),
    institutionId,
    username: String(data.username || ''),
    internalEmail: String(data.internalEmail || ''),
    name: String(data.name || 'Pengguna SIAKAD'),
    role: (data.role as UserRole) || 'murid',
    status: data.status === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
    authVersion: typeof data.authVersion === 'number' ? data.authVersion : 1,
    nis: typeof data.nis === 'string' ? data.nis : undefined,
    nip: typeof data.nip === 'string' ? data.nip : undefined,
    linkedEntityId: typeof data.linkedEntityId === 'string' ? data.linkedEntityId : undefined,
    classLabel: typeof data.classLabel === 'string' ? data.classLabel : undefined,
    avatarUrl:
      typeof data.avatarUrl === 'string' && data.avatarUrl.trim() ? data.avatarUrl : undefined,
    pendingActivation: data.pendingActivation === true,
    activationToken: typeof data.activationToken === 'string' ? data.activationToken : undefined,
    previousPendingUid:
      typeof data.previousPendingUid === 'string' ? data.previousPendingUid : undefined,
    lastLoginAt: toIso(data.lastLoginAt),
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

function normalizeOfficialAdminProfileName(
  loadedProfile: UserProfile,
  uid: string,
  institutionId: InstitutionId
): UserProfile {
  if (
    institutionId === 'annur_karisma' &&
    loadedProfile.role === 'admin' &&
    isDemoTextLabel(loadedProfile.name)
  ) {
    const officialName = 'Admin PKBM Annur Karisma';
    updateDoc(tenantDoc(db, institutionId, 'users', uid), {
      name: officialName,
      updatedAt: serverTimestamp(),
    }).catch(() => {});
    updateDoc(tenantDoc(db, institutionId, 'login_card_credentials', uid), {
      name: officialName,
      updatedAt: serverTimestamp(),
    }).catch(() => {});
    return { ...loadedProfile, name: officialName };
  }
  return loadedProfile;
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [institutionId, setInstitutionIdState] = useState<InstitutionId>(getStoredInstitutionId);
  const [authMode, setAuthMode] = useState<AuthMode | null>(null);
  const [loading, setLoading] = useState(true);
  const [setupStatusByInstitution, setSetupStatusByInstitution] = useState<
    Record<InstitutionId, boolean>
  >({
    annur_karisma: true,
    an_naila: true,
  });
  const [checkingSetup, setCheckingSetup] = useState(true);
  const [cooldownSeconds, setCooldownSeconds] = useState<number>(() => {
    const { lockedUntil } = readThrottle();
    return lockedUntil > Date.now() ? Math.ceil((lockedUntil - Date.now()) / 1000) : 0;
  });

  const isProvisioningFirstAdminRef = useRef(false);
  const activeInstitutionRef = useRef<InstitutionId>(institutionId);

  const setInstitutionId = (nextId: InstitutionId) => {
    activeInstitutionRef.current = nextId;
    setInstitutionIdState(nextId);
    setStoredInstitutionId(nextId);
  };

  // Live countdown timer for login cooldown
  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setInterval(() => {
      const { lockedUntil } = readThrottle();
      const remaining = Math.max(0, Math.ceil((lockedUntil - Date.now()) / 1000));
      setCooldownSeconds(remaining);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSeconds]);

  // Check independent one-time Admin initialization locks for BOTH institutions
  useEffect(() => {
    let active = true;
    const checkSingleInstitution = async (
      setupDocId: string
    ): Promise<'initialized' | 'not_initialized' | 'error'> => {
      try {
        const snap = await getDoc(doc(db, 'system_config', setupDocId));
        return snap.exists() && snap.data()?.adminInitialized === true
          ? 'initialized'
          : 'not_initialized';
      } catch {
        return 'error';
      }
    };

    const checkSetupStatus = async () => {
      try {
        const [annurState, annailaState] = await Promise.all([
          checkSingleInstitution(INSTITUTION_CONFIGS.annur_karisma.setupDocId),
          checkSingleInstitution(INSTITUTION_CONFIGS.an_naila.setupDocId),
        ]);
        if (active) {
          setSetupStatusByInstitution((prev) => ({
            annur_karisma:
              annurState === 'error' ? prev.annur_karisma : annurState === 'initialized',
            an_naila:
              annailaState === 'error' ? prev.an_naila : annailaState === 'initialized',
          }));
        }
      } catch (err) {
        console.warn('Gagal memeriksa status setup admin awal:', err);
      } finally {
        if (active) {
          setCheckingSetup(false);
        }
      }
    };
    checkSetupStatus();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setProfile(null);
        setAuthMode(null);
        setLoading(false);
        return;
      }

      if (isProvisioningFirstAdminRef.current) {
        return;
      }

      try {
        // Deteksi lembaga milik UID yang login secara akurat:
        // utamakan domain email internal, lalu fallback periksa lembaga yang tersimpan & lembaga lainnya.
        const emailLower = (user.email || '').toLowerCase();
        const inferredFromEmail: InstitutionId | null = emailLower.endsWith(
          `@${INSTITUTION_CONFIGS.an_naila.emailDomain}`
        )
          ? 'an_naila'
          : emailLower.endsWith(`@${INSTITUTION_CONFIGS.annur_karisma.emailDomain}`)
            ? 'annur_karisma'
            : null;

        const firstTry: InstitutionId = inferredFromEmail || activeInstitutionRef.current;
        const secondTry: InstitutionId = getOtherInstitutionId(firstTry);

        let resolvedInstitution: InstitutionId | null = null;
        let resolvedData: Record<string, unknown> | null = null;

        const firstSnap = await getDoc(tenantDoc(db, firstTry, 'users', user.uid)).catch(() => null);
        if (firstSnap && firstSnap.exists()) {
          resolvedInstitution = firstTry;
          resolvedData = firstSnap.data() as Record<string, unknown>;
        } else {
          const secondSnap = await getDoc(tenantDoc(db, secondTry, 'users', user.uid)).catch(
            () => null
          );
          if (secondSnap && secondSnap.exists()) {
            resolvedInstitution = secondTry;
            resolvedData = secondSnap.data() as Record<string, unknown>;
          }
        }

        if (!resolvedInstitution || !resolvedData) {
          await signOut(auth).catch(() => {});
          setProfile(null);
          setAuthMode(null);
          setLoading(false);
          return;
        }

        const rawProfile = mapSnapshotToProfile(user.uid, resolvedData, resolvedInstitution);
        if (rawProfile.status !== 'Aktif') {
          await signOut(auth).catch(() => {});
          setProfile(null);
          setAuthMode(null);
          setLoading(false);
          return;
        }

        const loadedProfile = normalizeOfficialAdminProfileName(
          rawProfile,
          user.uid,
          resolvedInstitution
        );

        activeInstitutionRef.current = resolvedInstitution;
        setInstitutionIdState(resolvedInstitution);
        setStoredInstitutionId(resolvedInstitution);
        setProfile(loadedProfile);
        setAuthMode('firebase');
        setLoading(false);
      } catch (error) {
        console.error('Gagal memuat profil pengguna:', error);
        setProfile(null);
        setAuthMode(null);
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, []);

  const setupFirstAdmin: AuthContextValue['setupFirstAdmin'] = async ({
    name,
    username,
    password,
    institutionId: requestedInstitutionId,
  }) => {
    const targetInst: InstitutionId = requestedInstitutionId || activeInstitutionRef.current;
    const targetConfig = INSTITUTION_CONFIGS[targetInst];
    const cleanName = name.trim();
    const cleanUsername = normalizeUsername(username);

    if (cleanName.length < 2) {
      return { ok: false, error: 'Nama lengkap Admin minimal 2 karakter.' };
    }
    if (
      username.includes(' ') ||
      cleanUsername !== username.trim().toLowerCase() ||
      !isValidUsernameFormat(cleanUsername)
    ) {
      return {
        ok: false,
        error:
          'Username harus huruf kecil tanpa spasi (3–40 karakter, hanya huruf, angka, titik, _ atau -).',
      };
    }
    if (password.length < 6) {
      return { ok: false, error: 'Password minimal harus 6 karakter.' };
    }

    try {
      const existingSetup = await getDoc(doc(db, 'system_config', targetConfig.setupDocId));
      if (existingSetup.exists()) {
        setSetupStatusByInstitution((prev) => ({ ...prev, [targetInst]: true }));
        return {
          ok: false,
          error: `Setup Admin pertama untuk ${targetConfig.name} sudah selesai dan terkunci. Silakan masuk menggunakan halaman Login.`,
        };
      }

      const internalEmail = buildInternalEmail(cleanUsername, 1, undefined, targetInst);
      isProvisioningFirstAdminRef.current = true;

      const cred = await createUserWithEmailAndPassword(auth, internalEmail, password);
      const uid = cred.user.uid;

      const adminDocPayload = {
        uid,
        username: cleanUsername,
        internalEmail,
        name: cleanName.slice(0, 120),
        role: 'admin' as const,
        status: 'Aktif' as const,
        authVersion: 1,
        nip: targetInst === 'an_naila' ? 'ADM-AN-001' : 'ADM-001',
        createdBy: uid,
        lastLoginAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(tenantDoc(db, targetInst, 'users', uid), adminDocPayload);
      await setDoc(tenantDoc(db, targetInst, 'account_lookups', cleanUsername), {
        username: cleanUsername,
        internalEmail,
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'system_config', targetConfig.setupDocId), {
        adminInitialized: true,
        initializedAt: serverTimestamp(),
      });
      await setDoc(tenantDoc(db, targetInst, 'login_card_credentials', uid), {
        uid,
        username: cleanUsername,
        name: cleanName.slice(0, 120),
        role: 'admin',
        cardPassword: password.slice(0, 64),
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      saveStoredCredentials(
        [
          {
            uid,
            name: cleanName.slice(0, 120),
            username: cleanUsername,
            password: password.slice(0, 64),
            role: 'admin',
            issuedAt: new Date().toISOString(),
          },
        ],
        targetInst
      );

      const createdProfile: UserProfile = {
        uid,
        institutionId: targetInst,
        username: cleanUsername,
        internalEmail,
        name: cleanName.slice(0, 120),
        role: 'admin',
        status: 'Aktif',
        authVersion: 1,
        nip: adminDocPayload.nip,
        lastLoginAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      activeInstitutionRef.current = targetInst;
      setInstitutionIdState(targetInst);
      setStoredInstitutionId(targetInst);
      setSetupStatusByInstitution((prev) => ({ ...prev, [targetInst]: true }));
      setProfile(createdProfile);
      setAuthMode('firebase');
      setLoading(false);
      clearThrottle();
      setCooldownSeconds(0);

      return { ok: true };
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      const rawMessage = err instanceof Error ? err.message : String(err || '');
      const lowerMessage = rawMessage.toLowerCase();
      if (
        code === 'resource-exhausted' ||
        lowerMessage.includes('quota') ||
        lowerMessage.includes('free daily read units')
      ) {
        return {
          ok: false,
          error:
            'Kuota harian pembacaan database Firestore (paket gratis) telah tercapai. Data sekolah Anda tetap aman dan tidak terhapus. Kuota akan reset otomatis besok, atau upgrade database melalui Firebase Console.',
        };
      }
      if (code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found') {
        return {
          ok: false,
          needsEmailProviderEnable: true,
          error:
            'Metode login Email/Password belum diaktifkan di Firebase Console > Authentication > Sign-in method.',
        };
      }
      if (code === 'auth/email-already-in-use') {
        return {
          ok: false,
          error: 'Username tersebut sudah pernah dipakai. Silakan pilih username Admin yang lain.',
        };
      }
      if (code === 'auth/weak-password') {
        return { ok: false, error: 'Password terlalu lemah. Gunakan minimal 6 karakter kombinasi.' };
      }
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal membuat akun Admin pertama.',
      };
    } finally {
      isProvisioningFirstAdminRef.current = false;
    }
  };

  const loginWithUsername = async (
    rawUsername: string,
    password: string,
    targetInstitutionId?: InstitutionId
  ): Promise<LoginResult> => {
    const targetInst: InstitutionId = targetInstitutionId || activeInstitutionRef.current;
    const targetConfig = INSTITUTION_CONFIGS[targetInst];

    const throttle = readThrottle();
    if (throttle.lockedUntil > Date.now()) {
      const remaining = Math.ceil((throttle.lockedUntil - Date.now()) / 1000);
      setCooldownSeconds(remaining);
      return {
        ok: false,
        cooldownSeconds: remaining,
        error: `Terlalu banyak percobaan login gagal. Silakan coba lagi dalam ${remaining} detik.`,
      };
    }

    const cleanUsername = normalizeUsername(rawUsername);
    if (!rawUsername.trim() || !password) {
      return { ok: false, error: 'Username dan password wajib diisi.' };
    }

    if (!isValidUsernameFormat(cleanUsername) || rawUsername.trim().includes(' ')) {
      const { waitSeconds } = recordFailedAttempt();
      if (waitSeconds > 0) setCooldownSeconds(waitSeconds);
      return {
        ok: false,
        cooldownSeconds: waitSeconds,
        error:
          waitSeconds > 0
            ? `Username atau password salah untuk ${targetConfig.name}. Terlalu banyak percobaan gagal, tunggu ${waitSeconds} detik.`
            : `Username atau password salah untuk ${targetConfig.name}.`,
      };
    }

    try {
      const lookupSnap = await getDoc(
        tenantDoc(db, targetInst, 'account_lookups', cleanUsername)
      );
      if (!lookupSnap.exists()) {
        const { waitSeconds } = recordFailedAttempt();
        if (waitSeconds > 0) setCooldownSeconds(waitSeconds);
        return {
          ok: false,
          cooldownSeconds: waitSeconds,
          error:
            waitSeconds > 0
              ? `Username atau password salah untuk ${targetConfig.name}. Terlalu banyak percobaan gagal, tunggu ${waitSeconds} detik.`
              : `Username atau password salah untuk ${targetConfig.name}. Pastikan Anda memilih portal lembaga yang sesuai.`,
        };
      }

      const lookupData = lookupSnap.data();
      const internalEmail = String(lookupData?.internalEmail || '');
      const pendingUidFromLookup =
        typeof lookupData?.pendingUid === 'string' ? lookupData.pendingUid.trim() : '';
      if (!internalEmail) {
        const { waitSeconds } = recordFailedAttempt();
        if (waitSeconds > 0) setCooldownSeconds(waitSeconds);
        return {
          ok: false,
          cooldownSeconds: waitSeconds,
          error: `Username atau password salah untuk ${targetConfig.name}.`,
        };
      }

      // Pastikan onAuthStateChanged membaca lembaga target terlebih dahulu
      activeInstitutionRef.current = targetInst;
      setInstitutionIdState(targetInst);
      setStoredInstitutionId(targetInst);

      let signedInUser: User | null = null;
      let resolvedUserData: Record<string, unknown> | null = null;

      // Alur Aktivasi Mandiri Login Pertama (JIT) untuk akun yang dibuat massal tanpa batas rate-limit Auth
      if (pendingUidFromLookup) {
        try {
          const claimToken = await deriveActivationClaimToken({
            institutionId: targetInst,
            username: cleanUsername,
            internalEmail,
            password,
          });
          const pendingSnap = await getDoc(
            tenantDoc(db, targetInst, 'pending_activations', claimToken)
          ).catch(() => null);

          if (pendingSnap && pendingSnap.exists()) {
            const pendingData = pendingSnap.data() as Record<string, unknown>;
            const tokenMatchesLookup =
              String(pendingData.username || '') === cleanUsername &&
              String(pendingData.internalEmail || '') === internalEmail;

            if (tokenMatchesLookup) {
              if (pendingData.status !== 'Aktif') {
                return {
                  ok: false,
                  error:
                    'Akun Anda sedang dinonaktifkan oleh admin sekolah. Hubungi admin untuk mengaktifkan kembali.',
                };
              }

              isProvisioningFirstAdminRef.current = true;
              try {
                let cred;
                try {
                  cred = await createUserWithEmailAndPassword(auth, internalEmail, password);
                } catch (createErr: unknown) {
                  const createCode = (createErr as { code?: string })?.code || '';
                  if (createCode === 'auth/email-already-in-use') {
                    cred = await signInWithEmailAndPassword(auth, internalEmail, password);
                  } else {
                    throw createErr;
                  }
                }

                const realUid = cred.user.uid;
                const existingRealUserSnap = await getDoc(
                  tenantDoc(db, targetInst, 'users', realUid)
                ).catch(() => null);

                if (existingRealUserSnap && existingRealUserSnap.exists()) {
                  resolvedUserData = existingRealUserSnap.data() as Record<string, unknown>;
                } else {
                  const newUserPayload: Record<string, unknown> = {
                    uid: realUid,
                    username: String(pendingData.username),
                    internalEmail: String(pendingData.internalEmail),
                    name: String(pendingData.name),
                    role: pendingData.role as UserRole,
                    status: 'Aktif',
                    authVersion:
                      typeof pendingData.authVersion === 'number' ? pendingData.authVersion : 1,
                    pendingActivation: false,
                    activationToken: claimToken,
                    previousPendingUid: String(pendingData.pendingUid),
                    createdBy: String(pendingData.createdBy || realUid),
                    lastLoginAt: serverTimestamp(),
                    createdAt: serverTimestamp(),
                    updatedAt: serverTimestamp(),
                  };
                  if (typeof pendingData.nis === 'string' && pendingData.nis.trim()) {
                    newUserPayload.nis = pendingData.nis.trim();
                  }
                  if (typeof pendingData.nip === 'string' && pendingData.nip.trim()) {
                    newUserPayload.nip = pendingData.nip.trim();
                  }
                  if (
                    typeof pendingData.linkedEntityId === 'string' &&
                    pendingData.linkedEntityId.trim()
                  ) {
                    newUserPayload.linkedEntityId = pendingData.linkedEntityId.trim();
                  }
                  if (
                    typeof pendingData.classLabel === 'string' &&
                    pendingData.classLabel.trim()
                  ) {
                    newUserPayload.classLabel = pendingData.classLabel.trim();
                  }

                  await setDoc(tenantDoc(db, targetInst, 'users', realUid), newUserPayload);
                  resolvedUserData = {
                    ...newUserPayload,
                    lastLoginAt: new Date().toISOString(),
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                  };
                }

                await migratePendingUidReferencesAfterActivation({
                  realUid,
                  pendingUid: String(pendingData.pendingUid),
                  role: (pendingData.role as UserRole) || 'murid',
                  linkedEntityId:
                    typeof pendingData.linkedEntityId === 'string'
                      ? pendingData.linkedEntityId
                      : undefined,
                  username: cleanUsername,
                  activationToken: claimToken,
                  institutionId: targetInst,
                }).catch(() => {});

                signedInUser = cred.user;
              } finally {
                isProvisioningFirstAdminRef.current = false;
              }
            }
          }
        } catch (jitErr: unknown) {
          const jitCode = (jitErr as { code?: string })?.code || '';
          if (
            jitCode === 'auth/operation-not-allowed' ||
            jitCode === 'auth/configuration-not-found' ||
            jitCode === 'auth/too-many-requests'
          ) {
            throw jitErr;
          }
          // Jika aktivasi gagal selain error provider/rate-limit, lanjutkan ke alur login standar
        }
      }

      if (!signedInUser) {
        const cred = await signInWithEmailAndPassword(auth, internalEmail, password);
        signedInUser = cred.user;
        const userSnap = await getDoc(tenantDoc(db, targetInst, 'users', signedInUser.uid));

        if (!userSnap.exists()) {
          await signOut(auth).catch(() => {});
          const { waitSeconds } = recordFailedAttempt();
          if (waitSeconds > 0) setCooldownSeconds(waitSeconds);
          return {
            ok: false,
            cooldownSeconds: waitSeconds,
            error: `Username atau password salah untuk ${targetConfig.name}.`,
          };
        }

        resolvedUserData = userSnap.data() as Record<string, unknown>;
      }

      const rawLoadedProfile = mapSnapshotToProfile(
        signedInUser.uid,
        resolvedUserData || {},
        targetInst
      );

      if (rawLoadedProfile.status !== 'Aktif') {
        await signOut(auth).catch(() => {});
        return {
          ok: false,
          error:
            'Akun Anda sedang dinonaktifkan oleh admin sekolah. Hubungi admin untuk mengaktifkan kembali.',
        };
      }

      const loadedProfile = normalizeOfficialAdminProfileName(
        rawLoadedProfile,
        signedInUser.uid,
        targetInst
      );

      clearThrottle();
      setCooldownSeconds(0);

      updateDoc(tenantDoc(db, targetInst, 'users', signedInUser.uid), {
        lastLoginAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});

      const cred = { user: signedInUser };

      if (password.length >= 6 && password.length <= 64) {
        const cardPayload: Record<string, unknown> = {
          uid: cred.user.uid,
          username: loadedProfile.username,
          name: loadedProfile.name.trim().slice(0, 120),
          role: loadedProfile.role,
          cardPassword: password,
          updatedBy: cred.user.uid,
          updatedAt: serverTimestamp(),
        };
        if (loadedProfile.classLabel?.trim()) {
          cardPayload.classLabel = loadedProfile.classLabel.trim().slice(0, 120);
        }
        setDoc(
          tenantDoc(db, targetInst, 'login_card_credentials', cred.user.uid),
          cardPayload
        ).catch(() => {});
        if (loadedProfile.role === 'admin') {
          saveStoredCredentials(
            [
              {
                uid: cred.user.uid,
                name: loadedProfile.name.trim().slice(0, 120),
                username: loadedProfile.username,
                password,
                role: loadedProfile.role,
                classLabel: loadedProfile.classLabel,
                issuedAt: new Date().toISOString(),
              },
            ],
            targetInst
          );
        }
      }

      const updatedProfile: UserProfile = {
        ...loadedProfile,
        lastLoginAt: new Date().toISOString(),
      };
      setProfile(updatedProfile);
      setAuthMode('firebase');
      setLoading(false);
      playLoginSuccess();
      return { ok: true };
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      const rawMessage = err instanceof Error ? err.message : String(err || '');
      const lowerMessage = rawMessage.toLowerCase();
      if (
        code === 'resource-exhausted' ||
        lowerMessage.includes('quota') ||
        lowerMessage.includes('free daily read units')
      ) {
        return {
          ok: false,
          error:
            'Kuota harian pembacaan database Firestore (paket gratis) telah tercapai. Data sekolah Anda tetap aman dan tidak terhapus. Kuota akan reset otomatis besok, atau upgrade database melalui Firebase Console.',
        };
      }
      if (isLikelyOfflineError(err)) {
        return {
          ok: false,
          error:
            'Koneksi ke server database sedang offline atau terganggu. Periksa jaringan internet Anda lalu coba masuk kembali.',
        };
      }
      if (code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found') {
        return {
          ok: false,
          needsEmailProviderEnable: true,
          error:
            'Metode login Email/Password belum diaktifkan di Firebase Console > Authentication > Sign-in method.',
        };
      }
      if (code === 'auth/too-many-requests') {
        setCooldownSeconds(60);
        writeThrottle({ failures: 8, lockedUntil: Date.now() + 60000 });
        return {
          ok: false,
          cooldownSeconds: 60,
          error:
            'Terlalu banyak percobaan login gagal. Silakan tunggu 60 detik sebelum mencoba kembali.',
        };
      }

      const { waitSeconds } = recordFailedAttempt();
      if (waitSeconds > 0) setCooldownSeconds(waitSeconds);

      return {
        ok: false,
        cooldownSeconds: waitSeconds,
        error:
          waitSeconds > 0
            ? `Username atau password salah untuk ${targetConfig.name}. Terlalu banyak percobaan gagal, tunggu ${waitSeconds} detik.`
            : `Username atau password salah untuk ${targetConfig.name}.`,
      };
    }
  };

  const updateOwnProfileAvatar = async (avatarUrl: string) => {
    if (!firebaseUser || !profile) {
      throw new Error('Sesi pengguna tidak ditemukan. Silakan masuk ulang.');
    }
    const cleanUrl = avatarUrl.trim();
    if (cleanUrl.length > 118000) {
      throw new Error('Ukuran foto profil melebihi batas penyimpanan (maks ~115 KB).');
    }
    const activeInst = profile.institutionId || institutionId;
    const queueAvatarOffline = async () => {
      await enqueueOfflineMutation({
        dedupeKey: `profile_avatar:${activeInst}:${firebaseUser.uid}:${firebaseUser.uid}`,
        kind: 'profile_avatar',
        institutionId: activeInst,
        userUid: firebaseUser.uid,
        collectionName: 'users',
        docId: firebaseUser.uid,
        operation: 'update',
        updatePayload: { avatarUrl: cleanUrl },
        updateTimestampFields: ['updatedAt'],
        optimisticRecord: { uid: firebaseUser.uid, avatarUrl: cleanUrl },
        label: 'Pembaruan Foto Profil',
      });
    };

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      await queueAvatarOffline();
    } else {
      try {
        await updateDoc(tenantDoc(db, activeInst, 'users', firebaseUser.uid), {
          avatarUrl: cleanUrl,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        if (isLikelyOfflineError(err)) {
          await queueAvatarOffline();
        } else {
          throw err;
        }
      }
    }
    setProfile((prev) =>
      prev
        ? {
            ...prev,
            avatarUrl: cleanUrl || undefined,
            updatedAt: new Date().toISOString(),
          }
        : prev
    );
  };

  const updateOwnBasicIdentity = async (params: { name: string; email?: string }) => {
    if (!firebaseUser || !profile) {
      throw new Error('Sesi pengguna tidak ditemukan. Silakan masuk ulang.');
    }
    const cleanName = params.name.trim().slice(0, 120);
    if (cleanName.length < 2) {
      throw new Error('Nama lengkap minimal 2 karakter.');
    }
    const cleanEmail = (params.email || '').trim().slice(0, 160);
    const activeInst = profile.institutionId || institutionId;
    await updateDoc(tenantDoc(db, activeInst, 'users', firebaseUser.uid), {
      name: cleanName,
      email: cleanEmail,
      updatedAt: serverTimestamp(),
    });
    setProfile((prev) =>
      prev
        ? {
            ...prev,
            name: cleanName,
            email: cleanEmail || undefined,
            updatedAt: new Date().toISOString(),
          }
        : prev
    );
  };

  const logout = async () => {
    playLogout();
    await Promise.all([clearSwSyncContext(), clearSwTaskNotifState()]);
    if (firebaseUser) {
      await signOut(auth).catch(() => {});
    }
    setProfile(null);
    setAuthMode(null);
  };

  const isBootstrappedAdmin = profile?.role === 'admin' && profile?.status === 'Aktif';
  const effectiveRole: UserRole = profile?.role || 'murid';
  const setupCompleted = setupStatusByInstitution[institutionId];
  const institutionConfig = INSTITUTION_CONFIGS[institutionId];

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        institutionId,
        institutionConfig,
        setInstitutionId,
        effectiveRole,
        authMode,
        loading,
        setupCompleted,
        setupStatusByInstitution,
        checkingSetup,
        isBootstrappedAdmin,
        cooldownSeconds,
        loginWithUsername,
        setupFirstAdmin,
        updateOwnProfileAvatar,
        updateOwnBasicIdentity,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth harus digunakan di dalam AuthProvider');
  }
  return ctx;
}
