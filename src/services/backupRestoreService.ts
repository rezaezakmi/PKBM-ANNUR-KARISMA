import {
  deleteDoc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
} from 'firebase/firestore';
import { db, isValidUsernameFormat, normalizeUsername } from '../lib/firebase';
import {
  getStoredInstitutionId,
  INSTITUTION_CONFIGS,
  InstitutionId,
  isValidInstitutionId,
  tenantCollection,
  tenantDoc,
} from '../lib/institution';
import { SchoolSettings } from '../types/siakad';

export const BACKUP_FORMAT_VERSION = 'siakad-school-backup-v1' as const;
const MAX_BACKUP_FILE_BYTES = 40 * 1024 * 1024; // 40 MB safety cap
const LOCAL_VAULT_DB_NAME = 'siakad_local_backup_vault_v1';
const LOCAL_VAULT_STORE_NAME = 'snapshots';
const MAX_LOCAL_SNAPSHOTS_PER_INSTITUTION = 5;

export type BackupGroupId =
  | 'identity'
  | 'master'
  | 'learning'
  | 'content'
  | 'communication'
  | 'accounts';

export type RestoreMode = 'missing_only' | 'overwrite_all';

export type BackupLogAction =
  | 'backup_download'
  | 'snapshot_local'
  | 'restore_missing'
  | 'restore_overwrite';

export interface BackupGroupDefinition {
  id: BackupGroupId;
  label: string;
  description: string;
  collections: BackupCollectionName[];
  defaultSelected: boolean;
}

export type BackupCollectionName =
  | 'school_settings'
  | 'school_branding'
  | 'gallery_photos'
  | 'announcements'
  | 'classes'
  | 'subjects'
  | 'teachers'
  | 'students'
  | 'assignments'
  | 'online_classes'
  | 'exams'
  | 'question_bank'
  | 'teaching_documents'
  | 'issued_documents'
  | 'admin_tu_tabs'
  | 'tu_archives'
  | 'attendance_sessions'
  | 'tasks'
  | 'grade_weights'
  | 'grade_records'
  | 'monthly_progress_logs'
  | 'online_class_progress'
  | 'online_class_comments'
  | 'exam_submissions'
  | 'task_submissions'
  | 'direct_messages'
  | 'users'
  | 'account_lookups'
  | 'pending_activations'
  | 'login_card_credentials';

interface CollectionRestoreSpec {
  name: BackupCollectionName;
  groupId: BackupGroupId;
  label: string;
  phase: number;
  listStrategy: 'all' | 'status_active_archive' | 'status_active_done' | 'target_role' | 'gallery_slots';
  idMode: 'standard' | 'username' | 'gallery_slot' | 'claim_token';
  hasCreatedAt?: boolean;
  hasSubmittedAt?: boolean;
  hasPublishedAt?: boolean;
  hasUpdatedAt?: boolean;
  requireCreatedByOnCreate?: boolean;
  requireUpdatedBy?: boolean;
  requireOwnerUidOnCreate?: boolean;
  requireAuthorIdOnCreate?: boolean;
  preserveImmutableOnUpdate?: string[];
  updateAllowlistKeys?: string[];
}

export const BACKUP_GROUPS: BackupGroupDefinition[] = [
  {
    id: 'identity',
    label: 'Identitas, Kop Surat, Galeri & Pengumuman',
    description: 'Pengaturan sekolah, logo, tanda tangan, 5 foto KBM, dan pengumuman resmi.',
    collections: ['school_settings', 'school_branding', 'gallery_photos', 'announcements'],
    defaultSelected: true,
  },
  {
    id: 'master',
    label: 'Data Master Akademik',
    description: 'Rombel/kelas, mata pelajaran, guru/tutor, warga belajar (murid), dan jadwal mengajar.',
    collections: ['classes', 'subjects', 'teachers', 'students', 'assignments'],
    defaultSelected: true,
  },
  {
    id: 'learning',
    label: 'Presensi, Tugas, Nilai & Laporan Bulanan',
    description: 'Sesi presensi harian, tugas guru, jawaban murid, bobot & rekam nilai rapor, laporan bulanan.',
    collections: [
      'attendance_sessions',
      'tasks',
      'task_submissions',
      'grade_weights',
      'grade_records',
      'monthly_progress_logs',
    ],
    defaultSelected: true,
  },
  {
    id: 'content',
    label: 'Ujian, Bank Soal, Perangkat Ajar & Arsip Surat',
    description: 'Naskah & draft ujian/ulangan, hasil ujian online, bank soal, perangkat ajar AI, dan database surat.',
    collections: [
      'exams',
      'exam_submissions',
      'question_bank',
      'teaching_documents',
      'issued_documents',
      'admin_tu_tabs',
      'tu_archives',
    ],
    defaultSelected: true,
  },
  {
    id: 'communication',
    label: 'Kelas Online & Pesan Guru-Siswa',
    description: 'Jadwal kelas online, progres modul belajar, diskusi kelas, dan riwayat chat.',
    collections: [
      'online_classes',
      'online_class_progress',
      'online_class_comments',
      'direct_messages',
    ],
    defaultSelected: true,
  },
  {
    id: 'accounts',
    label: 'Akun Login & Kartu Kredensial',
    description: 'Profil akun login, indeks username, token aktivasi, dan kartu login cetak (Admin aktif tetap dilindungi).',
    collections: ['users', 'account_lookups', 'pending_activations', 'login_card_credentials'],
    defaultSelected: true,
  },
];

// Urutan topologis sesuai ketergantungan relasional di firestore.rules
export const COLLECTION_SPECS: CollectionRestoreSpec[] = [
  // Phase 1: Base entities (no parent references)
  {
    name: 'school_settings',
    groupId: 'identity',
    label: 'Pengaturan Sekolah',
    phase: 1,
    listStrategy: 'all',
    idMode: 'standard',
    hasUpdatedAt: true,
    requireUpdatedBy: true,
  },
  {
    name: 'school_branding',
    groupId: 'identity',
    label: 'Identitas Publik Login',
    phase: 1,
    listStrategy: 'all',
    idMode: 'standard',
    hasUpdatedAt: true,
  },
  {
    name: 'gallery_photos',
    groupId: 'identity',
    label: 'Galeri Foto KBM',
    phase: 1,
    listStrategy: 'gallery_slots',
    idMode: 'gallery_slot',
    hasUpdatedAt: true,
    requireUpdatedBy: true,
  },
  {
    name: 'announcements',
    groupId: 'identity',
    label: 'Pengumuman Resmi',
    phase: 1,
    listStrategy: 'target_role',
    idMode: 'standard',
    hasCreatedAt: true,
    hasPublishedAt: true,
    hasUpdatedAt: true,
    requireAuthorIdOnCreate: true,
    preserveImmutableOnUpdate: ['authorId', 'authorName', 'authorRole', 'publishedAt', 'createdAt'],
    updateAllowlistKeys: ['title', 'content', 'category', 'targetRole', 'isPinned'],
  },
  {
    name: 'classes',
    groupId: 'master',
    label: 'Kelas / Rombel',
    phase: 1,
    listStrategy: 'status_active_archive',
    idMode: 'standard',
    hasCreatedAt: true,
    hasUpdatedAt: true,
    requireCreatedByOnCreate: true,
    preserveImmutableOnUpdate: ['createdBy', 'createdAt'],
  },
  {
    name: 'subjects',
    groupId: 'master',
    label: 'Mata Pelajaran',
    phase: 1,
    listStrategy: 'status_active_archive',
    idMode: 'standard',
    hasCreatedAt: true,
    hasUpdatedAt: true,
    requireCreatedByOnCreate: true,
    preserveImmutableOnUpdate: ['createdBy', 'createdAt'],
  },
  {
    name: 'teachers',
    groupId: 'master',
    label: 'Data Guru & Tutor',
    phase: 1,
    listStrategy: 'all',
    idMode: 'standard',
    hasCreatedAt: true,
    hasUpdatedAt: true,
    requireCreatedByOnCreate: true,
    preserveImmutableOnUpdate: ['createdBy', 'createdAt'],
  },
  // Phase 2: Entities depending on classes/subjects/teachers
  {
    name: 'students',
    groupId: 'master',
    label: 'Data Warga Belajar (Murid)',
    phase: 2,
    listStrategy: 'all',
    idMode: 'standard',
    hasCreatedAt: true,
    hasUpdatedAt: true,
    requireCreatedByOnCreate: true,
    preserveImmutableOnUpdate: ['createdBy', 'createdAt'],
  },
  {
    name: 'assignments',
    groupId: 'master',
    label: 'Penugasan & Jadwal Mengajar',
    phase: 2,
    listStrategy: 'status_active_done',
    idMode: 'standard',
    hasCreatedAt: true,
    hasUpdatedAt: true,
    requireCreatedByOnCreate: true,
    preserveImmutableOnUpdate: ['createdBy', 'createdAt'],
  },
  {
    name: 'online_classes',
    groupId: 'communication',
    label: 'Ruang Kelas Online',
    phase: 2,
    listStrategy: 'all',
    idMode: 'standard',
    hasCreatedAt: true,
    hasUpdatedAt: true,
    requireOwnerUidOnCreate: true,
    preserveImmutableOnUpdate: ['ownerUid', 'createdAt'],
  },
  {
    name: 'exams',
    groupId: 'content',
    label: 'Naskah & Draft Ujian',
    phase: 2,
    listStrategy: 'all',
    idMode: 'standard',
    hasCreatedAt: true,
    hasUpdatedAt: true,
    requireOwnerUidOnCreate: true,
    preserveImmutableOnUpdate: ['ownerUid', 'createdAt'],
  },
  {
    name: 'question_bank',
    groupId: 'content',
    label: 'Bank Soal',
    phase: 2,
    listStrategy: 'all',
    idMode: 'standard',
    hasCreatedAt: true,
    hasUpdatedAt: true,
    requireOwnerUidOnCreate: true,
    preserveImmutableOnUpdate: ['ownerUid', 'createdAt'],
  },
  {
    name: 'teaching_documents',
    groupId: 'content',
    label: 'Perangkat Ajar AI',
    phase: 2,
    listStrategy: 'all',
    idMode: 'standard',
    hasCreatedAt: true,
    hasUpdatedAt: true,
    requireOwnerUidOnCreate: true,
    preserveImmutableOnUpdate: ['ownerUid', 'createdAt'],
  },
  {
    name: 'issued_documents',
    groupId: 'content',
    label: 'Database Arsip Surat A4',
    phase: 2,
    listStrategy: 'all',
    idMode: 'standard',
    hasCreatedAt: true,
    hasUpdatedAt: true,
    requireOwnerUidOnCreate: true,
    preserveImmutableOnUpdate: ['ownerUid', 'createdAt'],
  },
  {
    name: 'admin_tu_tabs',
    groupId: 'content',
    label: 'Tab Kustom Administrasi TU',
    phase: 2,
    listStrategy: 'all',
    idMode: 'standard',
    hasCreatedAt: true,
    hasUpdatedAt: true,
    requireOwnerUidOnCreate: true,
    preserveImmutableOnUpdate: ['ownerUid', 'createdAt'],
  },
  {
    name: 'tu_archives',
    groupId: 'content',
    label: 'Arsip Upload Surat Masuk/Keluar TU',
    phase: 2,
    listStrategy: 'all',
    idMode: 'standard',
    hasCreatedAt: true,
    hasUpdatedAt: true,
    requireOwnerUidOnCreate: true,
    preserveImmutableOnUpdate: ['ownerUid', 'createdAt'],
  },
  // Phase 3: Dependent learning records
  {
    name: 'attendance_sessions',
    groupId: 'learning',
    label: 'Presensi Harian',
    phase: 3,
    listStrategy: 'all',
    idMode: 'standard',
    hasCreatedAt: true,
    hasUpdatedAt: true,
    requireOwnerUidOnCreate: true,
    preserveImmutableOnUpdate: ['createdAt'],
  },
  {
    name: 'tasks',
    groupId: 'learning',
    label: 'Tugas Pembelajaran',
    phase: 3,
    listStrategy: 'all',
    idMode: 'standard',
    hasCreatedAt: true,
    hasUpdatedAt: true,
    requireOwnerUidOnCreate: true,
    preserveImmutableOnUpdate: ['createdAt'],
  },
  {
    name: 'grade_weights',
    groupId: 'learning',
    label: 'Bobot Penilaian',
    phase: 3,
    listStrategy: 'all',
    idMode: 'standard',
    hasCreatedAt: true,
    hasUpdatedAt: true,
    requireOwnerUidOnCreate: true,
    preserveImmutableOnUpdate: ['ownerUid', 'createdAt'],
  },
  {
    name: 'grade_records',
    groupId: 'learning',
    label: 'Rekam Nilai & Rapor',
    phase: 3,
    listStrategy: 'all',
    idMode: 'standard',
    hasCreatedAt: true,
    hasUpdatedAt: true,
    requireOwnerUidOnCreate: true,
    preserveImmutableOnUpdate: ['studentId', 'subjectId', 'createdAt'],
  },
  {
    name: 'monthly_progress_logs',
    groupId: 'learning',
    label: 'Laporan Progres Bulanan',
    phase: 3,
    listStrategy: 'all',
    idMode: 'standard',
    hasCreatedAt: true,
    hasUpdatedAt: true,
    requireOwnerUidOnCreate: true,
    preserveImmutableOnUpdate: ['ownerUid', 'studentId', 'createdAt'],
  },
  {
    name: 'online_class_progress',
    groupId: 'communication',
    label: 'Progres Kelas Online',
    phase: 3,
    listStrategy: 'all',
    idMode: 'standard',
    hasUpdatedAt: true,
    preserveImmutableOnUpdate: ['sessionId', 'studentUid'],
  },
  {
    name: 'online_class_comments',
    groupId: 'communication',
    label: 'Diskusi Kelas Online',
    phase: 3,
    listStrategy: 'all',
    idMode: 'standard',
    hasCreatedAt: true,
    hasUpdatedAt: true,
    preserveImmutableOnUpdate: ['sessionId', 'authorUid', 'createdAt'],
  },
  // Phase 4: Submissions & direct messages
  {
    name: 'exam_submissions',
    groupId: 'content',
    label: 'Hasil Ujian Online',
    phase: 4,
    listStrategy: 'all',
    idMode: 'standard',
    hasSubmittedAt: true,
    hasUpdatedAt: true,
    preserveImmutableOnUpdate: ['examId', 'submittedAt'],
  },
  {
    name: 'task_submissions',
    groupId: 'learning',
    label: 'Jawaban Tugas Murid',
    phase: 4,
    listStrategy: 'all',
    idMode: 'standard',
    hasSubmittedAt: true,
    hasUpdatedAt: true,
    preserveImmutableOnUpdate: ['taskId', 'submittedAt'],
  },
  {
    name: 'direct_messages',
    groupId: 'communication',
    label: 'Pesan Guru & Siswa',
    phase: 4,
    listStrategy: 'all',
    idMode: 'standard',
    hasCreatedAt: true,
    hasUpdatedAt: true,
    preserveImmutableOnUpdate: ['threadId', 'senderUid', 'recipientUid', 'createdAt'],
  },
  // Phase 5: Accounts & login indices (active admin always protected)
  {
    name: 'users',
    groupId: 'accounts',
    label: 'Profil Akun Login',
    phase: 5,
    listStrategy: 'all',
    idMode: 'standard',
    hasCreatedAt: true,
    hasUpdatedAt: true,
    preserveImmutableOnUpdate: ['uid', 'createdAt'],
  },
  {
    name: 'account_lookups',
    groupId: 'accounts',
    label: 'Indeks Username Login',
    phase: 5,
    listStrategy: 'all',
    idMode: 'username',
    hasUpdatedAt: true,
  },
  {
    name: 'pending_activations',
    groupId: 'accounts',
    label: 'Token Aktivasi Akun Massal',
    phase: 5,
    listStrategy: 'all',
    idMode: 'claim_token',
    hasCreatedAt: true,
    hasUpdatedAt: true,
    requireCreatedByOnCreate: true,
    preserveImmutableOnUpdate: ['createdBy', 'createdAt'],
  },
  {
    name: 'login_card_credentials',
    groupId: 'accounts',
    label: 'Kartu Kredensial Login',
    phase: 5,
    listStrategy: 'all',
    idMode: 'standard',
    hasUpdatedAt: true,
    requireUpdatedBy: true,
    preserveImmutableOnUpdate: ['uid'],
  },
];

export interface BackupDocumentRecord {
  id: string;
  data: Record<string, unknown>;
}

export interface SchoolBackupPackage {
  format: typeof BACKUP_FORMAT_VERSION;
  institutionId: InstitutionId;
  schoolName: string;
  npsn: string;
  academicYear: string;
  semester: string;
  createdAt: string;
  createdByUid: string;
  createdByName: string;
  totalDocuments: number;
  collectionsCount: number;
  checksumSha256: string;
  collections: Partial<Record<BackupCollectionName, BackupDocumentRecord[]>>;
}

export interface LocalBackupSnapshotMeta {
  id: string;
  institutionId: InstitutionId;
  schoolName: string;
  fileName: string;
  createdAt: string;
  createdByName: string;
  totalDocuments: number;
  collectionsCount: number;
  sizeBytes: number;
  checksumSha256: string;
}

export interface BackupHistoryLogItem {
  id: string;
  action: BackupLogAction;
  actorUid: string;
  actorName: string;
  institutionId: InstitutionId;
  schoolName: string;
  fileName: string;
  totalDocuments: number;
  collectionsCount: number;
  checksumSha256: string;
  summaryNote: string;
  createdAt: string;
}

export interface BackupInspectionGroupStat {
  groupId: BackupGroupId;
  label: string;
  description: string;
  backupCount: number;
  liveCount: number;
  missingInLiveCount: number;
  overlapCount: number;
  collections: Array<{
    name: BackupCollectionName;
    label: string;
    backupCount: number;
    liveCount: number;
    missingInLiveCount: number;
  }>;
}

export interface ParsedBackupPreview {
  pkg: SchoolBackupPackage;
  fileName: string;
  sizeBytes: number;
  checksumValid: boolean;
  institutionMatches: boolean;
  groupStats: BackupInspectionGroupStat[];
  totalBackupDocs: number;
  totalLiveDocs: number;
  totalMissingDocs: number;
}

export interface RestoreExecutionResult {
  restoredCount: number;
  updatedCount: number;
  skippedCount: number;
  failedCount: number;
  failures: Array<{ collection: string; docId: string; reason: string }>;
  perCollection: Array<{
    collection: BackupCollectionName;
    label: string;
    created: number;
    updated: number;
    skipped: number;
    failed: number;
  }>;
}

export interface BackupProgressInfo {
  phaseLabel: string;
  done: number;
  total: number;
}

const STANDARD_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const GALLERY_SLOT_IDS = new Set(['slot_1', 'slot_2', 'slot_3', 'slot_4', 'slot_5']);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function serializeFirestoreValue(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (value instanceof Timestamp) {
    return { __siakadType: 'timestamp', iso: value.toDate().toISOString() };
  }
  if (
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    try {
      return {
        __siakadType: 'timestamp',
        iso: (value as { toDate: () => Date }).toDate().toISOString(),
      };
    } catch {
      return null;
    }
  }
  if (Array.isArray(value)) {
    return value.map((item) => serializeFirestoreValue(item));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_KEYS.has(k) || v === undefined) continue;
      out[k] = serializeFirestoreValue(v);
    }
    return out;
  }
  return value;
}

function deserializeFirestoreValue(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => deserializeFirestoreValue(item));
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (obj.__siakadType === 'timestamp' && typeof obj.iso === 'string') {
      const parsedDate = new Date(obj.iso);
      if (!Number.isNaN(parsedDate.getTime())) {
        return Timestamp.fromDate(parsedDate);
      }
      return serverTimestamp();
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (FORBIDDEN_KEYS.has(k) || v === undefined) continue;
      out[k] = deserializeFirestoreValue(v);
    }
    return out;
  }
  return value;
}

export async function computeCollectionsChecksumSha256(
  collections: Partial<Record<BackupCollectionName, BackupDocumentRecord[]>>
): Promise<string> {
  const canonical = JSON.stringify(collections);
  const bytes = new TextEncoder().encode(canonical);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Fallback deterministik ringan jika crypto.subtle tidak tersedia
  let h = 2166136261;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 16777619);
  }
  return `fnv32_${(h >>> 0).toString(16).padStart(8, '0')}`;
}

export function buildBackupFileName(institutionId: InstitutionId, schoolName: string): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(
    now.getHours()
  )}${pad(now.getMinutes())}`;
  const slug = (schoolName || INSTITUTION_CONFIGS[institutionId].name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `backup-${slug || institutionId}-${stamp}.json`;
}

async function readCollectionDocsSafe(
  institutionId: InstitutionId,
  spec: CollectionRestoreSpec
): Promise<BackupDocumentRecord[]> {
  const colRef = tenantCollection(db, institutionId, spec.name);
  if (spec.listStrategy === 'gallery_slots') {
    const slots = ['slot_1', 'slot_2', 'slot_3', 'slot_4', 'slot_5'];
    const snaps = await Promise.all(
      slots.map((slotId) =>
        getDoc(tenantDoc(db, institutionId, 'gallery_photos', slotId)).catch(() => null)
      )
    );
    const docs: BackupDocumentRecord[] = [];
    snaps.forEach((snap) => {
      if (snap && snap.exists()) {
        docs.push({
          id: snap.id,
          data: serializeFirestoreValue(snap.data()) as Record<string, unknown>,
        });
      }
    });
    return docs;
  }

  let snap;
  if (spec.listStrategy === 'status_active_archive') {
    snap = await getDocs(query(colRef, where('status', 'in', ['Aktif', 'Arsip'])));
  } else if (spec.listStrategy === 'status_active_done') {
    snap = await getDocs(query(colRef, where('status', 'in', ['Aktif', 'Selesai'])));
  } else if (spec.listStrategy === 'target_role') {
    snap = await getDocs(query(colRef, where('targetRole', 'in', ['Semua', 'Guru', 'Murid'])));
  } else {
    snap = await getDocs(colRef);
  }

  return snap.docs.map((d) => ({
    id: d.id,
    data: serializeFirestoreValue(d.data()) as Record<string, unknown>,
  }));
}

async function readExistingRawCollectionMap(
  institutionId: InstitutionId,
  spec: CollectionRestoreSpec
): Promise<Map<string, Record<string, unknown>>> {
  const map = new Map<string, Record<string, unknown>>();
  const colRef = tenantCollection(db, institutionId, spec.name);
  try {
    if (spec.listStrategy === 'gallery_slots') {
      const slots = ['slot_1', 'slot_2', 'slot_3', 'slot_4', 'slot_5'];
      const snaps = await Promise.all(
        slots.map((slotId) =>
          getDoc(tenantDoc(db, institutionId, 'gallery_photos', slotId)).catch(() => null)
        )
      );
      snaps.forEach((snap) => {
        if (snap && snap.exists()) {
          map.set(snap.id, snap.data() as Record<string, unknown>);
        }
      });
      return map;
    }

    let snap;
    if (spec.listStrategy === 'status_active_archive') {
      snap = await getDocs(query(colRef, where('status', 'in', ['Aktif', 'Arsip'])));
    } else if (spec.listStrategy === 'status_active_done') {
      snap = await getDocs(query(colRef, where('status', 'in', ['Aktif', 'Selesai'])));
    } else if (spec.listStrategy === 'target_role') {
      snap = await getDocs(query(colRef, where('targetRole', 'in', ['Semua', 'Guru', 'Murid'])));
    } else {
      snap = await getDocs(colRef);
    }

    snap.docs.forEach((d) => {
      map.set(d.id, d.data() as Record<string, unknown>);
    });
  } catch {
    // Jika koleksi kosong atau gagal dibaca sebagian, kembalikan map saat ini
  }
  return map;
}

export async function recordBackupAuditLog(params: {
  institutionId: InstitutionId;
  action: BackupLogAction;
  actorUid: string;
  actorName: string;
  schoolName: string;
  fileName: string;
  totalDocuments: number;
  collectionsCount: number;
  checksumSha256: string;
  summaryNote: string;
}): Promise<void> {
  const safeId = `bkp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const cleanActorName = (params.actorName || 'Admin PKBM').trim().slice(0, 120);
  const cleanSchoolName = (
    params.schoolName || INSTITUTION_CONFIGS[params.institutionId].name
  )
    .trim()
    .slice(0, 150);

  await setDoc(tenantDoc(db, params.institutionId, 'backup_logs', safeId), {
    action: params.action,
    actorUid: params.actorUid,
    actorName: cleanActorName.length >= 2 ? cleanActorName : 'Admin PKBM',
    institutionId: params.institutionId,
    schoolName: cleanSchoolName.length >= 2 ? cleanSchoolName : 'PKBM',
    fileName: (params.fileName || 'backup.json').trim().slice(0, 180),
    totalDocuments: Math.max(0, Math.min(100000, Math.round(params.totalDocuments))),
    collectionsCount: Math.max(0, Math.min(50, Math.round(params.collectionsCount))),
    checksumSha256: (params.checksumSha256 || 'n/a').slice(0, 64),
    summaryNote: (params.summaryNote || '').slice(0, 400),
    createdAt: serverTimestamp(),
  }).catch((err) => {
    console.warn('Gagal mencatat log backup:', err);
  });
}

export async function fetchBackupHistoryLogs(
  institutionId: InstitutionId = getStoredInstitutionId()
): Promise<BackupHistoryLogItem[]> {
  try {
    const snap = await getDocs(tenantCollection(db, institutionId, 'backup_logs'));
    const rows: BackupHistoryLogItem[] = snap.docs.map((d) => {
      const data = d.data();
      let createdIso = '';
      if (data.createdAt && typeof (data.createdAt as { toDate?: () => Date }).toDate === 'function') {
        createdIso = (data.createdAt as { toDate: () => Date }).toDate().toISOString();
      } else if (typeof data.createdAt === 'string') {
        createdIso = data.createdAt;
      }
      return {
        id: d.id,
        action: (data.action as BackupLogAction) || 'backup_download',
        actorUid: String(data.actorUid || ''),
        actorName: String(data.actorName || 'Admin'),
        institutionId: isValidInstitutionId(data.institutionId) ? data.institutionId : institutionId,
        schoolName: String(data.schoolName || INSTITUTION_CONFIGS[institutionId].name),
        fileName: String(data.fileName || ''),
        totalDocuments: Number(data.totalDocuments || 0),
        collectionsCount: Number(data.collectionsCount || 0),
        checksumSha256: String(data.checksumSha256 || ''),
        summaryNote: String(data.summaryNote || ''),
        createdAt: createdIso,
      };
    });
    return rows
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
      .slice(0, 25);
  } catch {
    return [];
  }
}

export async function deleteBackupHistoryLog(
  logId: string,
  institutionId: InstitutionId = getStoredInstitutionId()
): Promise<void> {
  if (!STANDARD_ID_REGEX.test(logId)) return;
  await deleteDoc(tenantDoc(db, institutionId, 'backup_logs', logId));
}

export async function createSchoolBackupPackage(params: {
  institutionId: InstitutionId;
  schoolSettings: SchoolSettings;
  adminUid: string;
  adminName: string;
  selectedGroupIds: BackupGroupId[];
  onProgress?: (info: BackupProgressInfo) => void;
}): Promise<{ pkg: SchoolBackupPackage; fileName: string; jsonText: string; sizeBytes: number }> {
  const { institutionId, schoolSettings, adminUid, adminName, selectedGroupIds, onProgress } =
    params;

  const selectedSet = new Set(selectedGroupIds);
  const targetSpecs = COLLECTION_SPECS.filter((s) => selectedSet.has(s.groupId));
  if (targetSpecs.length === 0) {
    throw new Error('Pilih minimal satu kategori data untuk di-backup.');
  }

  const collections: Partial<Record<BackupCollectionName, BackupDocumentRecord[]>> = {};
  let completed = 0;
  let totalDocuments = 0;

  // Baca 4 koleksi secara paralel untuk kecepatan tinggi tanpa membebani jaringan
  const BATCH = 4;
  for (let i = 0; i < targetSpecs.length; i += BATCH) {
    const slice = targetSpecs.slice(i, i + BATCH);
    await Promise.all(
      slice.map(async (spec) => {
        onProgress?.({
          phaseLabel: `Mengambil data ${spec.label}...`,
          done: completed,
          total: targetSpecs.length,
        });
        try {
          const docs = await readCollectionDocsSafe(institutionId, spec);
          collections[spec.name] = docs;
          totalDocuments += docs.length;
        } catch (err) {
          console.warn(`Lewati koleksi ${spec.name} saat backup:`, err);
          collections[spec.name] = [];
        } finally {
          completed++;
          onProgress?.({
            phaseLabel: `Selesai membaca ${spec.label}`,
            done: completed,
            total: targetSpecs.length,
          });
        }
      })
    );
  }

  const checksumSha256 = await computeCollectionsChecksumSha256(collections);
  const pkg: SchoolBackupPackage = {
    format: BACKUP_FORMAT_VERSION,
    institutionId,
    schoolName: schoolSettings.schoolName || INSTITUTION_CONFIGS[institutionId].name,
    npsn: schoolSettings.npsn || '-',
    academicYear: schoolSettings.academicYear || '-',
    semester: schoolSettings.semester || 'Ganjil',
    createdAt: new Date().toISOString(),
    createdByUid: adminUid,
    createdByName: adminName || 'Admin PKBM',
    totalDocuments,
    collectionsCount: targetSpecs.length,
    checksumSha256,
    collections,
  };

  const fileName = buildBackupFileName(institutionId, pkg.schoolName);
  const jsonText = JSON.stringify(pkg, null, 2);
  const sizeBytes = new Blob([jsonText]).size;

  return { pkg, fileName, jsonText, sizeBytes };
}

export function triggerBackupFileDownload(jsonText: string, fileName: string): void {
  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

// =========================================================================
// IndexedDB Local Snapshot Vault (menyimpan hingga 5 titik pemulihan per lembaga)
// =========================================================================

interface StoredLocalSnapshot extends LocalBackupSnapshotMeta {
  pkg: SchoolBackupPackage;
}

function openLocalVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB tidak tersedia di peramban ini.'));
      return;
    }
    const req = indexedDB.open(LOCAL_VAULT_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const idb = req.result;
      if (!idb.objectStoreNames.contains(LOCAL_VAULT_STORE_NAME)) {
        const store = idb.createObjectStore(LOCAL_VAULT_STORE_NAME, { keyPath: 'id' });
        store.createIndex('institutionId', 'institutionId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Gagal membuka penyimpanan snapshot lokal.'));
  });
}

export async function listLocalBackupSnapshots(
  institutionId: InstitutionId
): Promise<LocalBackupSnapshotMeta[]> {
  try {
    const idb = await openLocalVaultDb();
    return await new Promise<LocalBackupSnapshotMeta[]>((resolve, reject) => {
      const tx = idb.transaction(LOCAL_VAULT_STORE_NAME, 'readonly');
      const store = tx.objectStore(LOCAL_VAULT_STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const all = (req.result as StoredLocalSnapshot[]) || [];
        const filtered = all
          .filter((item) => item.institutionId === institutionId)
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
          .map(({ pkg: _omit, ...meta }) => meta);
        resolve(filtered);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveLocalBackupSnapshot(params: {
  pkg: SchoolBackupPackage;
  fileName: string;
  sizeBytes: number;
}): Promise<LocalBackupSnapshotMeta> {
  const idb = await openLocalVaultDb();
  const id = `snap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const record: StoredLocalSnapshot = {
    id,
    institutionId: params.pkg.institutionId,
    schoolName: params.pkg.schoolName,
    fileName: params.fileName,
    createdAt: params.pkg.createdAt,
    createdByName: params.pkg.createdByName,
    totalDocuments: params.pkg.totalDocuments,
    collectionsCount: params.pkg.collectionsCount,
    sizeBytes: params.sizeBytes,
    checksumSha256: params.pkg.checksumSha256,
    pkg: params.pkg,
  };

  await new Promise<void>((resolve, reject) => {
    const tx = idb.transaction(LOCAL_VAULT_STORE_NAME, 'readwrite');
    tx.objectStore(LOCAL_VAULT_STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Gagal menyimpan snapshot lokal.'));
  });

  // Pangkas snapshot lama agar tetap maksimal 5 snapshot terbaru per lembaga
  const existing = await listLocalBackupSnapshots(params.pkg.institutionId);
  if (existing.length > MAX_LOCAL_SNAPSHOTS_PER_INSTITUTION) {
    const toRemove = existing.slice(MAX_LOCAL_SNAPSHOTS_PER_INSTITUTION);
    await Promise.all(toRemove.map((s) => deleteLocalBackupSnapshot(s.id).catch(() => {})));
  }

  const { pkg: _omit, ...meta } = record;
  return meta;
}

export async function loadLocalBackupSnapshot(snapshotId: string): Promise<StoredLocalSnapshot | null> {
  const idb = await openLocalVaultDb();
  return new Promise<StoredLocalSnapshot | null>((resolve, reject) => {
    const tx = idb.transaction(LOCAL_VAULT_STORE_NAME, 'readonly');
    const req = tx.objectStore(LOCAL_VAULT_STORE_NAME).get(snapshotId);
    req.onsuccess = () => resolve((req.result as StoredLocalSnapshot) || null);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteLocalBackupSnapshot(snapshotId: string): Promise<void> {
  const idb = await openLocalVaultDb();
  return new Promise<void>((resolve, reject) => {
    const tx = idb.transaction(LOCAL_VAULT_STORE_NAME, 'readwrite');
    tx.objectStore(LOCAL_VAULT_STORE_NAME).delete(snapshotId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// =========================================================================
// Parsing, Verification, and Live Server Comparison
// =========================================================================

function hasPrototypePollutionKeys(obj: unknown, depth = 0): boolean {
  if (depth > 8 || !obj || typeof obj !== 'object') return false;
  if (Array.isArray(obj)) {
    return obj.some((item) => hasPrototypePollutionKeys(item, depth + 1));
  }
  for (const key of Object.keys(obj as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key)) return true;
    if (hasPrototypePollutionKeys((obj as Record<string, unknown>)[key], depth + 1)) {
      return true;
    }
  }
  return false;
}

export async function parseAndInspectBackupPackage(params: {
  rawInput: File | { pkg: SchoolBackupPackage; fileName: string; sizeBytes: number };
  expectedInstitutionId: InstitutionId;
}): Promise<ParsedBackupPreview> {
  const { rawInput, expectedInstitutionId } = params;

  let pkg: SchoolBackupPackage;
  let fileName: string;
  let sizeBytes: number;

  if (rawInput instanceof File) {
    if (rawInput.size > MAX_BACKUP_FILE_BYTES) {
      throw new Error('Ukuran file backup melebihi batas maksimal 40 MB.');
    }
    fileName = rawInput.name;
    sizeBytes = rawInput.size;
    const text = await rawInput.text();
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error('File bukan format JSON yang valid. Pastikan Anda memilih file backup SIAKAD (.json).');
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Struktur file backup tidak valid.');
    }
    if (hasPrototypePollutionKeys(parsed)) {
      throw new Error('File backup ditolak karena mengandung kunci objek tidak aman.');
    }

    const candidate = parsed as Partial<SchoolBackupPackage>;
    if (candidate.format !== BACKUP_FORMAT_VERSION) {
      throw new Error(
        'Format file backup tidak dikenali. Gunakan file hasil fitur Backup Data Sekolah SIAKAD.'
      );
    }
    if (!isValidInstitutionId(candidate.institutionId)) {
      throw new Error('Identitas lembaga di dalam file backup tidak valid.');
    }
    if (!candidate.collections || typeof candidate.collections !== 'object') {
      throw new Error('File backup tidak memiliki data koleksi.');
    }

    pkg = candidate as SchoolBackupPackage;
  } else {
    pkg = rawInput.pkg;
    fileName = rawInput.fileName;
    sizeBytes = rawInput.sizeBytes;
  }

  const expectedChecksum = await computeCollectionsChecksumSha256(pkg.collections);
  const checksumValid =
    typeof pkg.checksumSha256 === 'string' && pkg.checksumSha256 === expectedChecksum;
  const institutionMatches = pkg.institutionId === expectedInstitutionId;

  // Bandingkan dokumen di file backup dengan data live di server
  const liveIdsByCollection = new Map<BackupCollectionName, Set<string>>();
  if (institutionMatches) {
    const specsPresent = COLLECTION_SPECS.filter(
      (s) => Array.isArray(pkg.collections[s.name]) && (pkg.collections[s.name]?.length || 0) > 0
    );
    const BATCH = 5;
    for (let i = 0; i < specsPresent.length; i += BATCH) {
      const slice = specsPresent.slice(i, i + BATCH);
      await Promise.all(
        slice.map(async (spec) => {
          const existingMap = await readExistingRawCollectionMap(expectedInstitutionId, spec);
          liveIdsByCollection.set(spec.name, new Set(existingMap.keys()));
        })
      );
    }
  }

  let totalBackupDocs = 0;
  let totalLiveDocs = 0;
  let totalMissingDocs = 0;

  const groupStats: BackupInspectionGroupStat[] = BACKUP_GROUPS.map((group) => {
    let groupBackup = 0;
    let groupLive = 0;
    let groupMissing = 0;
    let groupOverlap = 0;

    const colDetails = group.collections.map((colName) => {
      const spec = COLLECTION_SPECS.find((s) => s.name === colName)!;
      const backupDocs = Array.isArray(pkg.collections[colName]) ? pkg.collections[colName]! : [];
      const liveSet = liveIdsByCollection.get(colName) || new Set<string>();

      let missing = 0;
      let overlap = 0;
      backupDocs.forEach((docRec) => {
        if (liveSet.has(docRec.id)) overlap++;
        else missing++;
      });

      groupBackup += backupDocs.length;
      groupLive += liveSet.size;
      groupMissing += missing;
      groupOverlap += overlap;

      return {
        name: colName,
        label: spec.label,
        backupCount: backupDocs.length,
        liveCount: liveSet.size,
        missingInLiveCount: missing,
      };
    });

    totalBackupDocs += groupBackup;
    totalLiveDocs += groupLive;
    totalMissingDocs += groupMissing;

    return {
      groupId: group.id,
      label: group.label,
      description: group.description,
      backupCount: groupBackup,
      liveCount: groupLive,
      missingInLiveCount: groupMissing,
      overlapCount: groupOverlap,
      collections: colDetails,
    };
  });

  return {
    pkg,
    fileName,
    sizeBytes,
    checksumValid,
    institutionMatches,
    groupStats,
    totalBackupDocs,
    totalLiveDocs,
    totalMissingDocs,
  };
}

// =========================================================================
// Safe Topological Restore Execution
// =========================================================================

function isDocIdValidForSpec(docId: string, spec: CollectionRestoreSpec): boolean {
  if (typeof docId !== 'string' || !docId) return false;
  if (spec.idMode === 'gallery_slot') return GALLERY_SLOT_IDS.has(docId);
  if (spec.idMode === 'username') return isValidUsernameFormat(docId);
  if (spec.idMode === 'claim_token') return STANDARD_ID_REGEX.test(docId) && docId.length === 64;
  return STANDARD_ID_REGEX.test(docId);
}

function buildRestoredDocumentPayload(params: {
  spec: CollectionRestoreSpec;
  docId: string;
  rawBackupData: Record<string, unknown>;
  existingData: Record<string, unknown> | undefined;
  adminUid: string;
}): Record<string, unknown> {
  const { spec, docId, rawBackupData, existingData, adminUid } = params;
  const restored = deserializeFirestoreValue(rawBackupData) as Record<string, unknown>;
  const isUpdate = Boolean(existingData);

  // Jika koleksi memiliki allowlist khusus untuk update (mis. announcements), mulai dari existingData
  if (isUpdate && spec.updateAllowlistKeys && existingData) {
    const merged: Record<string, unknown> = { ...existingData };
    for (const key of spec.updateAllowlistKeys) {
      if (key in restored && restored[key] !== undefined) {
        merged[key] = restored[key];
      }
    }
    if (spec.hasUpdatedAt) merged.updatedAt = serverTimestamp();
    return merged;
  }

  const payload: Record<string, unknown> = { ...restored };

  // Paksa kecocokan ID kunci di payload
  if (spec.name === 'users' || spec.name === 'login_card_credentials') {
    payload.uid = docId;
  } else if (spec.name === 'account_lookups') {
    payload.username = docId;
  }

  if (isUpdate && existingData) {
    // Pertahankan seluruh field immutable yang dijaga firestore.rules saat UPDATE
    for (const key of spec.preserveImmutableOnUpdate || []) {
      if (key in existingData) {
        payload[key] = existingData[key];
      }
    }
    if (spec.requireUpdatedBy) {
      payload.updatedBy = adminUid;
    }
    if (spec.hasUpdatedAt) {
      payload.updatedAt = serverTimestamp();
    }
    return payload;
  }

  // Jalur CREATE (dokumen yang hilang/terhapus dipulihkan kembali)
  if (spec.requireCreatedByOnCreate) {
    payload.createdBy = adminUid;
  }
  if (spec.requireUpdatedBy) {
    payload.updatedBy = adminUid;
  }
  if (spec.requireAuthorIdOnCreate) {
    payload.authorId = adminUid;
  }
  if (spec.requireOwnerUidOnCreate) {
    const prevOwner = typeof payload.ownerUid === 'string' ? payload.ownerUid : '';
    payload.ownerUid = adminUid;
    if ('accessUids' in payload || Array.isArray(payload.accessUids)) {
      const prevList = Array.isArray(payload.accessUids)
        ? (payload.accessUids as unknown[]).filter((v): v is string => typeof v === 'string')
        : [];
      const mergedAccess = Array.from(
        new Set([...prevList, prevOwner, adminUid].filter(Boolean))
      ).slice(0, 30);
      payload.accessUids = mergedAccess;
    }
  }
  if (spec.hasCreatedAt) {
    payload.createdAt = serverTimestamp();
  }
  if (spec.hasSubmittedAt) {
    payload.submittedAt = serverTimestamp();
  }
  if (spec.hasPublishedAt) {
    payload.publishedAt = serverTimestamp();
  }
  if (spec.hasUpdatedAt) {
    payload.updatedAt = serverTimestamp();
  }

  return payload;
}

export async function executeSchoolRestore(params: {
  pkg: SchoolBackupPackage;
  fileName: string;
  institutionId: InstitutionId;
  selectedGroupIds: BackupGroupId[];
  mode: RestoreMode;
  adminUid: string;
  adminName: string;
  adminUsername: string;
  onProgress?: (info: BackupProgressInfo) => void;
}): Promise<RestoreExecutionResult> {
  const {
    pkg,
    fileName,
    institutionId,
    selectedGroupIds,
    mode,
    adminUid,
    adminName,
    adminUsername,
    onProgress,
  } = params;

  if (pkg.institutionId !== institutionId) {
    throw new Error(
      `File backup milik ${pkg.schoolName} (${pkg.institutionId}) tidak dapat dipulihkan ke portal ${INSTITUTION_CONFIGS[institutionId].name}.`
    );
  }

  const expectedChecksum = await computeCollectionsChecksumSha256(pkg.collections);
  if (pkg.checksumSha256 !== expectedChecksum) {
    throw new Error(
      'Verifikasi integritas (SHA-256) gagal. File backup mungkin rusak atau telah diubah secara manual.'
    );
  }

  const selectedSet = new Set(selectedGroupIds);
  const targetSpecs = COLLECTION_SPECS.filter(
    (s) => selectedSet.has(s.groupId) && Array.isArray(pkg.collections[s.name])
  ).sort((a, b) => a.phase - b.phase);

  const normalizedAdminUsername = normalizeUsername(adminUsername || '');

  let totalDocsToProcess = 0;
  targetSpecs.forEach((s) => {
    totalDocsToProcess += pkg.collections[s.name]?.length || 0;
  });

  let processedDocs = 0;
  let restoredCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  const failures: Array<{ collection: string; docId: string; reason: string }> = [];
  const perCollection: RestoreExecutionResult['perCollection'] = [];

  for (const spec of targetSpecs) {
    const docs = pkg.collections[spec.name] || [];
    if (docs.length === 0) continue;

    onProgress?.({
      phaseLabel: `Memeriksa ${spec.label}...`,
      done: processedDocs,
      total: Math.max(1, totalDocsToProcess),
    });

    const existingMap = await readExistingRawCollectionMap(institutionId, spec);
    let colCreated = 0;
    let colUpdated = 0;
    let colSkipped = 0;
    let colFailed = 0;

    // Tulis dalam batch paralel 5 dokumen per koleksi (tetap berurutan antar phase!)
    const WRITE_BATCH = 5;
    for (let i = 0; i < docs.length; i += WRITE_BATCH) {
      const slice = docs.slice(i, i + WRITE_BATCH);
      await Promise.all(
        slice.map(async (docRec) => {
          try {
            const docId = String(docRec.id || '');
            if (!isDocIdValidForSpec(docId, spec)) {
              colSkipped++;
              skippedCount++;
              return;
            }

            // Lindungi akun Admin yang sedang aktif agar tidak pernah terkunci saat restore!
            if (spec.name === 'users' && docId === adminUid) {
              colSkipped++;
              skippedCount++;
              return;
            }
            if (
              spec.name === 'account_lookups' &&
              normalizedAdminUsername &&
              docId === normalizedAdminUsername
            ) {
              colSkipped++;
              skippedCount++;
              return;
            }
            if (spec.name === 'login_card_credentials' && docId === adminUid) {
              colSkipped++;
              skippedCount++;
              return;
            }

            const existingData = existingMap.get(docId);
            if (existingData && mode === 'missing_only') {
              colSkipped++;
              skippedCount++;
              return;
            }

            const payload = buildRestoredDocumentPayload({
              spec,
              docId,
              rawBackupData: docRec.data || {},
              existingData,
              adminUid,
            });

            await setDoc(tenantDoc(db, institutionId, spec.name, docId), payload);
            if (existingData) {
              colUpdated++;
              updatedCount++;
            } else {
              colCreated++;
              restoredCount++;
            }
          } catch (err) {
            colFailed++;
            failedCount++;
            failures.push({
              collection: spec.label,
              docId: String(docRec.id || '-'),
              reason: err instanceof Error ? err.message : 'Gagal menulis dokumen ke Firestore.',
            });
          } finally {
            processedDocs++;
            onProgress?.({
              phaseLabel: `Memulihkan ${spec.label} (${processedDocs}/${totalDocsToProcess})...`,
              done: processedDocs,
              total: Math.max(1, totalDocsToProcess),
            });
          }
        })
      );
    }

    perCollection.push({
      collection: spec.name,
      label: spec.label,
      created: colCreated,
      updated: colUpdated,
      skipped: colSkipped,
      failed: colFailed,
    });
  }

  await recordBackupAuditLog({
    institutionId,
    action: mode === 'missing_only' ? 'restore_missing' : 'restore_overwrite',
    actorUid: adminUid,
    actorName: adminName,
    schoolName: pkg.schoolName,
    fileName,
    totalDocuments: restoredCount + updatedCount,
    collectionsCount: perCollection.filter((c) => c.created + c.updated > 0).length,
    checksumSha256: pkg.checksumSha256,
    summaryNote: `Dipulihkan baru: ${restoredCount}, diperbarui: ${updatedCount}, dilewati: ${skippedCount}, gagal: ${failedCount}`,
  });

  return {
    restoredCount,
    updatedCount,
    skippedCount,
    failedCount,
    failures,
    perCollection,
  };
}
