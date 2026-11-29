import {
  getStoredInstitutionId,
  getTenantStorageKey,
  InstitutionId,
} from '../lib/institution';
import { SessionIssuedCredential } from '../types/siakad';

const BASE_STORAGE_KEY = 'siakad_issued_credentials_v1';

interface StoredCredentialMap {
  byUid: Record<string, SessionIssuedCredential>;
  byUsername: Record<string, SessionIssuedCredential>;
}

function getStorageKey(institutionId: InstitutionId = getStoredInstitutionId()): string {
  return getTenantStorageKey(BASE_STORAGE_KEY, institutionId);
}

function readRawStore(
  institutionId: InstitutionId = getStoredInstitutionId()
): StoredCredentialMap {
  if (typeof window === 'undefined') {
    return { byUid: {}, byUsername: {} };
  }
  try {
    const raw = window.localStorage.getItem(getStorageKey(institutionId));
    if (!raw) return { byUid: {}, byUsername: {} };
    const parsed = JSON.parse(raw) as
      | Partial<StoredCredentialMap>
      | Record<string, SessionIssuedCredential>;
    if (parsed && typeof parsed === 'object' && 'byUid' in parsed && parsed.byUid) {
      return {
        byUid: parsed.byUid as Record<string, SessionIssuedCredential>,
        byUsername: ((parsed as StoredCredentialMap).byUsername || {}) as Record<
          string,
          SessionIssuedCredential
        >,
      };
    }
    const byUid: Record<string, SessionIssuedCredential> = {};
    const byUsername: Record<string, SessionIssuedCredential> = {};
    Object.entries(parsed || {}).forEach(([k, val]) => {
      if (val && typeof val === 'object' && 'password' in val && typeof val.password === 'string') {
        byUid[k] = val as SessionIssuedCredential;
        if (val.username) {
          byUsername[val.username.trim().toLowerCase()] = val as SessionIssuedCredential;
        }
      }
    });
    return { byUid, byUsername };
  } catch {
    return { byUid: {}, byUsername: {} };
  }
}

function writeRawStore(
  store: StoredCredentialMap,
  institutionId: InstitutionId = getStoredInstitutionId()
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getStorageKey(institutionId), JSON.stringify(store));
  } catch {
    // Abaikan kuota storage penuh
  }
}

export function loadStoredCredentials(
  institutionId: InstitutionId = getStoredInstitutionId()
): Record<string, SessionIssuedCredential> {
  const store = readRawStore(institutionId);
  return { ...store.byUid };
}

/**
 * Menggabungkan kredensial lokal dan sinkronisasi Firestore tanpa menimpa sandi terbaru
 * dengan entri lama (stale) yang mungkin masih tersisa di browser.
 */
export function mergeCredentialsMaps(
  primaryMap: Record<string, SessionIssuedCredential>,
  secondaryMap: Record<string, SessionIssuedCredential>
): Record<string, SessionIssuedCredential> {
  const merged: Record<string, SessionIssuedCredential> = { ...secondaryMap };
  Object.entries(primaryMap).forEach(([uid, cred]) => {
    if (!cred?.password) return;
    const existing = merged[uid];
    if (!existing || !existing.password) {
      merged[uid] = cred;
      return;
    }
    const primaryTs = Date.parse(cred.issuedAt || '') || 0;
    const existingTs = Date.parse(existing.issuedAt || '') || 0;
    if (primaryTs >= existingTs) {
      merged[uid] = cred;
    }
  });
  return merged;
}

export function findStoredCredentialForAccount(
  map: Record<string, SessionIssuedCredential>,
  uid?: string,
  username?: string,
  institutionId: InstitutionId = getStoredInstitutionId()
): SessionIssuedCredential | undefined {
  if (uid && map[uid]?.password) return map[uid];
  const normUname = (username || '').trim().toLowerCase();
  if (!normUname) return undefined;
  const matches = Object.values(map).filter(
    (c) => c?.password && c.username.trim().toLowerCase() === normUname
  );
  if (matches.length > 0) {
    matches.sort((a, b) => (Date.parse(b.issuedAt || '') || 0) - (Date.parse(a.issuedAt || '') || 0));
    return matches[0];
  }
  const store = readRawStore(institutionId);
  return store.byUsername[normUname];
}

export function saveStoredCredentials(
  creds: SessionIssuedCredential[],
  institutionId: InstitutionId = getStoredInstitutionId()
): Record<string, SessionIssuedCredential> {
  const store = readRawStore(institutionId);
  creds.forEach((cred) => {
    if (!cred || !cred.uid || !cred.password) return;
    const normUname = cred.username ? cred.username.trim().toLowerCase() : '';
    if (normUname) {
      Object.entries(store.byUid).forEach(([existingUid, existingCred]) => {
        if (
          existingUid !== cred.uid &&
          existingCred?.username?.trim().toLowerCase() === normUname
        ) {
          delete store.byUid[existingUid];
        }
      });
      store.byUsername[normUname] = cred;
    }
    store.byUid[cred.uid] = cred;
  });
  writeRawStore(store, institutionId);
  return { ...store.byUid };
}

export function updateStoredCredentialMetadata(
  params: {
    uid: string;
    oldUsername?: string;
    newUsername: string;
    newName?: string;
    newClassLabel?: string;
  },
  institutionId: InstitutionId = getStoredInstitutionId()
): Record<string, SessionIssuedCredential> {
  const store = readRawStore(institutionId);
  const normOld = (params.oldUsername || '').trim().toLowerCase();
  const normNew = params.newUsername.trim().toLowerCase();
  const existing = store.byUid[params.uid] || (normOld ? store.byUsername[normOld] : undefined);
  if (existing) {
    const updated: SessionIssuedCredential = {
      ...existing,
      uid: params.uid,
      username: normNew,
      name: params.newName?.trim() || existing.name,
      classLabel: params.newClassLabel !== undefined ? params.newClassLabel : existing.classLabel,
      issuedAt: new Date().toISOString(),
    };
    if (normOld && normOld !== normNew && store.byUsername[normOld]?.uid === params.uid) {
      delete store.byUsername[normOld];
    }
    store.byUid[params.uid] = updated;
    store.byUsername[normNew] = updated;
    writeRawStore(store, institutionId);
  }
  return { ...store.byUid };
}

export function removeStoredCredential(
  uid: string,
  username?: string,
  institutionId: InstitutionId = getStoredInstitutionId()
): Record<string, SessionIssuedCredential> {
  const store = readRawStore(institutionId);
  delete store.byUid[uid];
  const normUname = (username || '').trim().toLowerCase();
  if (normUname && store.byUsername[normUname]?.uid === uid) {
    delete store.byUsername[normUname];
  }
  writeRawStore(store, institutionId);
  return { ...store.byUid };
}
