import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  Auth,
  getAuth,
  inMemoryPersistence,
  setPersistence,
} from 'firebase/auth';
import {
  doc,
  enableNetwork,
  Firestore,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';
import { INSTITUTION_CONFIGS, InstitutionId } from './institution';

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIREBASE_DATABASE_ID = firebaseConfig.firestoreDatabaseId || '(default)';

const app = getApps().some((a) => a.name === '[DEFAULT]')
  ? getApp('[DEFAULT]')
  : initializeApp(firebaseConfig);

function createPersistentFirestore(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
        experimentalAutoDetectLongPolling: true,
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    try {
      return initializeFirestore(
        app,
        {
          localCache: memoryLocalCache(),
          experimentalAutoDetectLongPolling: true,
        },
        firebaseConfig.firestoreDatabaseId
      );
    } catch {
      return getFirestore(app, firebaseConfig.firestoreDatabaseId);
    }
  }
}

export const db = createPersistentFirestore();
export const auth = getAuth(app);
export const storage = getStorage(app);

const SECONDARY_APP_NAME = 'SiakadAccountProvisioner';
let secondaryAuthPromise: Promise<Auth> | null = null;

/**
 * Instance Firebase Auth kedua khusus pembuatan akun oleh Admin
 * menggunakan inMemoryPersistence agar sesi Admin utama tidak pernah ikut logout.
 */
export async function getProvisionerAuth(): Promise<Auth> {
  if (!secondaryAuthPromise) {
    secondaryAuthPromise = (async () => {
      const secondaryApp = getApps().some((a) => a.name === SECONDARY_APP_NAME)
        ? getApp(SECONDARY_APP_NAME)
        : initializeApp(firebaseConfig, SECONDARY_APP_NAME);
      const secondaryAuth = getAuth(secondaryApp);
      await setPersistence(secondaryAuth, inMemoryPersistence);
      return secondaryAuth;
    })();
  }
  return secondaryAuthPromise;
}

export const INTERNAL_EMAIL_DOMAIN = 'annurkarisma.app';

export function normalizeUsername(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[^a-z0-9._-]/g, '');
}

export function isValidUsernameFormat(username: string): boolean {
  return /^[a-z0-9._-]{3,40}$/.test(username);
}

export function buildInternalEmail(
  username: string,
  version = 1,
  collisionSalt?: string,
  institutionId: InstitutionId = 'annur_karisma'
): string {
  const clean = normalizeUsername(username);
  const versionSuffix = version > 1 ? `.v${version}` : '';
  const saltSuffix = collisionSalt ? `.${collisionSalt}` : '';
  const domain = INSTITUTION_CONFIGS[institutionId]?.emailDomain || INTERNAL_EMAIL_DOMAIN;
  return `${clean}${versionSuffix}${saltSuffix}@${domain}`;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }

  const probe = async () => {
    await getDocFromServer(doc(db, 'test', 'connection'));
  };

  try {
    await probe();
    return true;
  } catch (error) {
    const code = (error as { code?: string })?.code || '';
    const msg = error instanceof Error ? error.message : String(error || '');
    const lower = msg.toLowerCase();

    if (code === 'resource-exhausted' || lower.includes('quota')) {
      console.warn(
        'Kuota harian pembacaan database Firestore (paket gratis) telah tercapai dan akan reset otomatis besok.'
      );
      return false;
    }

    if (lower.includes('the client is offline')) {
      try {
        await enableNetwork(db).catch(() => {});
        await new Promise((resolve) => setTimeout(resolve, 1800));
        await probe();
        return true;
      } catch (retryError) {
        const retryMsg =
          retryError instanceof Error ? retryError.message : String(retryError || '');
        if (
          typeof navigator !== 'undefined' &&
          navigator.onLine !== false &&
          retryMsg.toLowerCase().includes('the client is offline')
        ) {
          console.warn(
            'Koneksi Firestore sedang tidak dapat dijangkau (offline atau menunggu pemulihan jaringan).'
          );
        }
        return false;
      }
    }

    return true;
  }
}

void testConnection();
