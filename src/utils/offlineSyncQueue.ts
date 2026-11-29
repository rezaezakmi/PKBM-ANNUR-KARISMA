import { InstitutionId } from '../lib/institution';
import {
  DirectMessage,
  ExamSubmission,
  MonthlyActivityProgressLog,
  OnlineClassComment,
  OnlineClassProgress,
  TaskSubmission,
} from '../types/siakad';

export const OFFLINE_SYNC_DB_NAME = 'siakad_offline_sync_v1';
export const OFFLINE_SYNC_DB_VERSION = 1;
export const OFFLINE_MUTATIONS_STORE = 'mutations';
export const OFFLINE_META_STORE = 'meta';
export const BACKGROUND_SYNC_TAG = 'siakad-firestore-sync';
export const OFFLINE_SYNC_CHANNEL_NAME = 'siakad-offline-sync';

export type OfflineMutationKind =
  | 'task_submission'
  | 'exam_submission'
  | 'online_class_progress'
  | 'online_class_comment_add'
  | 'online_class_comment_delete'
  | 'direct_message_add'
  | 'direct_message_delete'
  | 'monthly_progress_upsert'
  | 'monthly_progress_delete'
  | 'profile_avatar';

export interface OfflineMutationRecord {
  id: string;
  dedupeKey: string;
  kind: OfflineMutationKind;
  institutionId: InstitutionId;
  userUid: string;
  collectionName:
    | 'task_submissions'
    | 'exam_submissions'
    | 'online_class_progress'
    | 'online_class_comments'
    | 'direct_messages'
    | 'monthly_progress_logs'
    | 'users';
  docId: string;
  operation: 'upsert' | 'create' | 'update' | 'delete';
  /** Fields to write on document creation (excluding serverTimestamp fields). */
  createPayload?: Record<string, unknown>;
  /** Fields to write on document update (matching firestore.rules affectedKeys allowlist). */
  updatePayload?: Record<string, unknown>;
  /** Server timestamp field names to inject on create. */
  createTimestampFields?: string[];
  /** Server timestamp field names to inject on update. */
  updateTimestampFields?: string[];
  /** Local UI representation so offline changes remain visible immediately & across offline reloads. */
  optimisticRecord?:
    | TaskSubmission
    | ExamSubmission
    | OnlineClassProgress
    | OnlineClassComment
    | DirectMessage
    | MonthlyActivityProgressLog
    | { uid: string; avatarUrl: string };
  label: string;
  createdAt: number;
  updatedAt: number;
  attempts: number;
  lastError?: string;
}

export interface SwSyncContext {
  key: 'sw_sync_config';
  projectId: string;
  databaseId: string;
  idToken: string;
  tokenExpiresAt: number;
  userUid: string;
  institutionId: InstitutionId;
  updatedAt: number;
}

type QueueChangeListener = () => void;
const listeners = new Set<QueueChangeListener>();
let sharedChannel: BroadcastChannel | null = null;

function getSyncChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (!sharedChannel) {
    try {
      sharedChannel = new BroadcastChannel(OFFLINE_SYNC_CHANNEL_NAME);
      sharedChannel.onmessage = () => {
        notifyLocalListeners();
      };
    } catch {
      return null;
    }
  }
  return sharedChannel;
}

function notifyLocalListeners(): void {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // Ignore subscriber errors
    }
  });
}

function broadcastQueueChange(eventType = 'QUEUE_CHANGED', extra?: Record<string, unknown>): void {
  notifyLocalListeners();
  try {
    getSyncChannel()?.postMessage({ type: eventType, ...extra });
  } catch {
    // Ignore BroadcastChannel errors
  }
}

export function subscribeOfflineQueueChanges(listener: QueueChangeListener): () => void {
  listeners.add(listener);
  getSyncChannel();
  return () => {
    listeners.delete(listener);
  };
}

function openOfflineSyncDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB tidak tersedia di browser ini.'));
      return;
    }
    const req = indexedDB.open(OFFLINE_SYNC_DB_NAME, OFFLINE_SYNC_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(OFFLINE_MUTATIONS_STORE)) {
        const store = db.createObjectStore(OFFLINE_MUTATIONS_STORE, { keyPath: 'id' });
        store.createIndex('byInstitutionUid', ['institutionId', 'userUid'], { unique: false });
        store.createIndex('byDedupeKey', 'dedupeKey', { unique: false });
        store.createIndex('byCreatedAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(OFFLINE_META_STORE)) {
        db.createObjectStore(OFFLINE_META_STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Gagal membuka IndexedDB offline sync.'));
  });
}

export function isLikelyOfflineError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  const obj = err as { code?: string; message?: string; name?: string } | null;
  const code = String(obj?.code || '').toLowerCase();
  const msg = String(obj?.message || (err instanceof Error ? err.message : err || '')).toLowerCase();

  if (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    code === 'aborted' ||
    code === 'failed-precondition'
  ) {
    return true;
  }

  return (
    msg.includes('client is offline') ||
    msg.includes('network error') ||
    msg.includes('network request failed') ||
    msg.includes('failed to fetch') ||
    msg.includes('could not reach cloud firestore') ||
    msg.includes('unavailable') ||
    msg.includes('err_internet_disconnected') ||
    msg.includes('load failed')
  );
}

export function isPermanentFirestoreRuleError(err: unknown): boolean {
  const obj = err as { code?: string; message?: string } | null;
  const code = String(obj?.code || '').toLowerCase();
  const msg = String(obj?.message || (err instanceof Error ? err.message : err || '')).toLowerCase();
  return (
    code === 'permission-denied' ||
    code === 'invalid-argument' ||
    code === 'not-found' ||
    msg.includes('permission-denied') ||
    msg.includes('missing or insufficient permissions') ||
    msg.includes('invalid-argument')
  );
}

interface SyncManagerLike {
  register: (tag: string) => Promise<void>;
}

export async function registerBackgroundSync(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return false;
  }
  try {
    const registration = (await navigator.serviceWorker.ready) as ServiceWorkerRegistration & {
      sync?: SyncManagerLike;
    };
    if (registration.sync && typeof registration.sync.register === 'function') {
      await registration.sync.register(BACKGROUND_SYNC_TAG);
      return true;
    }
    // Fallback notification to active SW for browsers without SyncManager (e.g. Safari/Firefox)
    registration.active?.postMessage({ type: 'QUEUE_UPDATED', tag: BACKGROUND_SYNC_TAG });
    return false;
  } catch {
    return false;
  }
}

export async function enqueueOfflineMutation(
  input: Omit<OfflineMutationRecord, 'id' | 'createdAt' | 'updatedAt' | 'attempts'>
): Promise<OfflineMutationRecord> {
  const db = await openOfflineSyncDb();
  const now = Date.now();
  const id = `mut_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

  const record: OfflineMutationRecord = {
    ...input,
    id,
    createdAt: now,
    updatedAt: now,
    attempts: 0,
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(OFFLINE_MUTATIONS_STORE, 'readwrite');
    const store = tx.objectStore(OFFLINE_MUTATIONS_STORE);
    const dedupeIndex = store.index('byDedupeKey');
    const getAllReq = dedupeIndex.getAll(IDBKeyRange.only(input.dedupeKey));

    getAllReq.onsuccess = () => {
      const existing = (getAllReq.result || []) as OfflineMutationRecord[];
      if (existing.length > 0) {
        // Keep earliest createdAt so chronological order stays fair, replace payload with latest edit
        const earliestCreatedAt = Math.min(...existing.map((e) => e.createdAt));
        record.createdAt = earliestCreatedAt;
        existing.forEach((old) => store.delete(old.id));
      }
      store.put(record);
    };

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Gagal menyimpan antrean offline.'));
  });

  db.close();
  broadcastQueueChange('MUTATION_ENQUEUED', { id: record.id });
  void registerBackgroundSync();
  return record;
}

export async function cancelPendingMutationByDedupeKey(dedupeKey: string): Promise<boolean> {
  try {
    const db = await openOfflineSyncDb();
    let removed = false;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(OFFLINE_MUTATIONS_STORE, 'readwrite');
      const store = tx.objectStore(OFFLINE_MUTATIONS_STORE);
      const dedupeIndex = store.index('byDedupeKey');
      const req = dedupeIndex.getAll(IDBKeyRange.only(dedupeKey));
      req.onsuccess = () => {
        const items = (req.result || []) as OfflineMutationRecord[];
        items.forEach((item) => {
          store.delete(item.id);
          removed = true;
        });
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    if (removed) {
      broadcastQueueChange('MUTATION_CANCELLED', { dedupeKey });
    }
    return removed;
  } catch {
    return false;
  }
}

export async function listPendingMutations(filter?: {
  institutionId?: InstitutionId;
  userUid?: string;
}): Promise<OfflineMutationRecord[]> {
  try {
    const db = await openOfflineSyncDb();
    const rows = await new Promise<OfflineMutationRecord[]>((resolve, reject) => {
      const tx = db.transaction(OFFLINE_MUTATIONS_STORE, 'readonly');
      const store = tx.objectStore(OFFLINE_MUTATIONS_STORE);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result || []) as OfflineMutationRecord[]);
      req.onerror = () => reject(req.error);
    });
    db.close();

    return rows
      .filter((row) => {
        if (filter?.institutionId && row.institutionId !== filter.institutionId) return false;
        if (filter?.userUid && row.userUid !== filter.userUid) return false;
        return true;
      })
      .sort((a, b) => a.createdAt - b.createdAt);
  } catch {
    return [];
  }
}

export async function removePendingMutation(id: string): Promise<void> {
  try {
    const db = await openOfflineSyncDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(OFFLINE_MUTATIONS_STORE, 'readwrite');
      tx.objectStore(OFFLINE_MUTATIONS_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    broadcastQueueChange('MUTATION_REMOVED', { id });
  } catch {
    // Ignore cleanup errors
  }
}

export async function markPendingMutationAttempt(
  id: string,
  errorMessage?: string
): Promise<void> {
  try {
    const db = await openOfflineSyncDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(OFFLINE_MUTATIONS_STORE, 'readwrite');
      const store = tx.objectStore(OFFLINE_MUTATIONS_STORE);
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        const current = getReq.result as OfflineMutationRecord | undefined;
        if (current) {
          store.put({
            ...current,
            attempts: (current.attempts || 0) + 1,
            lastError: errorMessage?.slice(0, 240),
            updatedAt: Date.now(),
          });
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    broadcastQueueChange('MUTATION_RETRY_MARKED', { id });
  } catch {
    // Ignore
  }
}

export async function saveSwSyncContext(
  ctx: Omit<SwSyncContext, 'key' | 'updatedAt'>
): Promise<void> {
  try {
    const db = await openOfflineSyncDb();
    const record: SwSyncContext = {
      key: 'sw_sync_config',
      ...ctx,
      updatedAt: Date.now(),
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(OFFLINE_META_STORE, 'readwrite');
      tx.objectStore(OFFLINE_META_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore IndexedDB quota/private-mode errors
  }
}

export async function clearSwSyncContext(): Promise<void> {
  try {
    const db = await openOfflineSyncDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(OFFLINE_META_STORE, 'readwrite');
      tx.objectStore(OFFLINE_META_STORE).delete('sw_sync_config');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore
  }
}
