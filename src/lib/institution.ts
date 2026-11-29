import {
  collection,
  CollectionReference,
  doc,
  DocumentData,
  DocumentReference,
  Firestore,
} from 'firebase/firestore';

export type InstitutionId = 'annur_karisma' | 'an_naila';

export interface InstitutionConfig {
  id: InstitutionId;
  name: string;
  shortName: string;
  badgeLabel: string;
  subtitle: string;
  locationBadge: string;
  slogan: string;
  emailDomain: string;
  websiteDomain: string;
  setupDocId: 'auth_setup' | 'auth_setup_an_naila';
  accentTagline: string;
}

export const INSTITUTION_LIST: InstitutionConfig[] = [
  {
    id: 'annur_karisma',
    name: 'PKBM ANNUR KARISMA',
    shortName: 'Annur Karisma',
    badgeLabel: 'PKBM ANNUR KARISMA',
    subtitle: 'Cipanas · Kab. Cianjur',
    locationBadge: 'SISTEM INFORMASI AKADEMIK · CIANJUR',
    slogan: 'Mencerdaskan Kehidupan Bangsa Melalui Pendidikan Kesetaraan Berkualitas',
    emailDomain: 'annurkarisma.app',
    websiteDomain: 'pkbm-annurkarisma.sch.id',
    setupDocId: 'auth_setup',
    accentTagline: 'Portal Akademik Paket A, B & C',
  },
  {
    id: 'an_naila',
    name: 'PKBM AN-NAILA',
    shortName: 'An-Naila',
    badgeLabel: 'PKBM AN-NAILA',
    subtitle: 'Pendidikan Kesetaraan Paket A, B & C',
    locationBadge: 'SISTEM INFORMASI AKADEMIK · PKBM AN-NAILA',
    slogan:
      'Membangun Generasi Mandiri, Berakhlak, dan Berdaya Saing Melalui Pendidikan Kesetaraan',
    emailDomain: 'annaila.app',
    websiteDomain: 'pkbm-annaila.sch.id',
    setupDocId: 'auth_setup_an_naila',
    accentTagline: 'Portal Akademik Paket A, B & C',
  },
];

export const INSTITUTION_CONFIGS: Record<InstitutionId, InstitutionConfig> = {
  annur_karisma: INSTITUTION_LIST[0],
  an_naila: INSTITUTION_LIST[1],
};

export const ACTIVE_INSTITUTION_STORAGE_KEY = 'siakad_active_institution_v1';

export function isValidInstitutionId(value: unknown): value is InstitutionId {
  return value === 'annur_karisma' || value === 'an_naila';
}

export function getStoredInstitutionId(): InstitutionId {
  if (typeof window === 'undefined') return 'annur_karisma';
  try {
    const stored = window.localStorage.getItem(ACTIVE_INSTITUTION_STORAGE_KEY);
    if (isValidInstitutionId(stored)) return stored;
  } catch {
    // ignore storage access issues
  }
  return 'annur_karisma';
}

export function setStoredInstitutionId(institutionId: InstitutionId): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ACTIVE_INSTITUTION_STORAGE_KEY, institutionId);
  } catch {
    // ignore storage quota errors
  }
}

export function getOtherInstitutionId(institutionId: InstitutionId): InstitutionId {
  return institutionId === 'annur_karisma' ? 'an_naila' : 'annur_karisma';
}

/**
 * Mengembalikan referensi koleksi Firestore yang terisolasi per lembaga.
 * - PKBM ANNUR KARISMA tetap menggunakan root collection (zero migration, backward compatible 100%).
 * - PKBM AN-NAILA menggunakan namespace terpisah: /institutions/an_naila/{collectionName}.
 */
export function tenantCollection(
  db: Firestore,
  institutionId: InstitutionId,
  collectionName: string
): CollectionReference<DocumentData> {
  if (institutionId === 'annur_karisma') {
    return collection(db, collectionName);
  }
  return collection(db, 'institutions', institutionId, collectionName);
}

/**
 * Mengembalikan referensi dokumen Firestore yang terisolasi per lembaga.
 */
export function tenantDoc(
  db: Firestore,
  institutionId: InstitutionId,
  collectionName: string,
  docId: string
): DocumentReference<DocumentData> {
  if (institutionId === 'annur_karisma') {
    return doc(db, collectionName, docId);
  }
  return doc(db, 'institutions', institutionId, collectionName, docId);
}

/**
 * Mengembalikan path string untuk logging error Firestore.
 */
export function tenantPath(
  institutionId: InstitutionId,
  collectionName: string,
  docId?: string
): string {
  const base =
    institutionId === 'annur_karisma'
      ? collectionName
      : `institutions/${institutionId}/${collectionName}`;
  return docId ? `${base}/${docId}` : base;
}

/**
 * Mengembalikan key localStorage yang terisolasi per lembaga
 * (annur_karisma mempertahankan key lama agar cache eksisting tetap utuh).
 */
export function getTenantStorageKey(baseKey: string, institutionId: InstitutionId): string {
  if (institutionId === 'annur_karisma') return baseKey;
  return `${baseKey}__${institutionId}`;
}

export function isDemoPlaceholderSchoolName(value?: string | null): boolean {
  if (!value) return false;
  return /\blms\s+demo\b|\bdemo\s+pkbm\b/i.test(value.trim());
}

export function isDemoPlaceholderAddress(value?: string | null): boolean {
  if (!value) return false;
  return /kota\s+demo|kec\.\s*contoh|pendidikan\s+nusantara\s+no\.\s*10/i.test(value.trim());
}

export function isDemoPlaceholderContact(value?: string | null): boolean {
  if (!value) return false;
  return /\b(lmsdemo|demo\.sch|contoh\.|kota\s+demo)\b/i.test(value.trim());
}

const DEMO_LABEL_REGEX =
  /\b(lms\s*demo|demo\s*pkbm|akun\s*demo|guru\s*demo|murid\s*demo|siswa\s*demo|kepala\s*demo|admin\s*demo|tutor\s*demo|mapel\s*demo|rombel\s*demo|kelas\s*demo|demo|dummy|contoh|percobaan)\b/i;

const DEMO_USERNAME_REGEX =
  /(^demo$|^demo[._-]|[._-]demo$|^lmsdemo|^contoh$|^contoh[._-]|[._-]contoh$|^dummy[._-]|[._-]dummy$)/i;

export function isDemoTextLabel(value?: string | null): boolean {
  if (!value) return false;
  return DEMO_LABEL_REGEX.test(value.trim());
}

export function isDemoAccountRecord(account: {
  uid?: string;
  username?: string;
  name?: string;
  classLabel?: string;
  internalEmail?: string;
}): boolean {
  const uname = String(account.username || '').trim().toLowerCase();
  const name = String(account.name || '').trim();
  const classLabel = String(account.classLabel || '').trim();
  const email = String(account.internalEmail || '').trim().toLowerCase();
  return (
    DEMO_USERNAME_REGEX.test(uname) ||
    isDemoTextLabel(name) ||
    isDemoTextLabel(classLabel) ||
    /^(demo|lmsdemo|contoh)[._-]?.*@/.test(email) ||
    /@.*demo\./.test(email)
  );
}

export function isDemoSubjectRecord(subject: {
  id?: string;
  code?: string;
  name?: string;
}): boolean {
  const id = String(subject.id || '').trim().toLowerCase();
  const code = String(subject.code || '').trim();
  const name = String(subject.name || '').trim();
  return (
    id.startsWith('demo_') ||
    id.startsWith('subject_demo') ||
    isDemoTextLabel(name) ||
    isDemoTextLabel(code)
  );
}

export function isDemoClassRecord(cls: {
  id?: string;
  name?: string;
}): boolean {
  const id = String(cls.id || '').trim().toLowerCase();
  const name = String(cls.name || '').trim();
  return (
    id.startsWith('demo_') ||
    id.startsWith('kelas_demo') ||
    id.startsWith('class_demo') ||
    isDemoTextLabel(name)
  );
}


