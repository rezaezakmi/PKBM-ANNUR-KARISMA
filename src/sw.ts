import { clientsClaim } from 'workbox-core';
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';

// Minimal ambient Service Worker typings (avoids DOM vs WebWorker global conflicts in tsconfig)
interface SwPrecacheEntry {
  url: string;
  revision: string | null;
}

interface SwWindowClient {
  id: string;
  url: string;
  focused?: boolean;
  focus: () => Promise<SwWindowClient>;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
}

interface SwClients {
  matchAll: (options?: {
    type?: 'window' | 'worker' | 'sharedworker' | 'all';
    includeUncontrolled?: boolean;
  }) => Promise<SwWindowClient[]>;
  openWindow: (url: string) => Promise<SwWindowClient | null>;
}

interface SwExtendableEvent extends Event {
  waitUntil: (promise: Promise<unknown>) => void;
}

interface SwSyncEvent extends SwExtendableEvent {
  readonly tag: string;
  readonly lastChance: boolean;
}

interface SwPeriodicSyncEvent extends SwExtendableEvent {
  readonly tag: string;
}

interface SwNotificationLike {
  readonly tag: string;
  readonly data?: Record<string, unknown>;
  close: () => void;
}

interface SwNotificationEvent extends SwExtendableEvent {
  readonly notification: SwNotificationLike;
  readonly action: string;
}

interface SwPushMessageData {
  json: () => unknown;
  text: () => string;
}

interface SwPushEvent extends SwExtendableEvent {
  readonly data: SwPushMessageData | null;
}

interface SwMessageEvent extends SwExtendableEvent {
  readonly data: Record<string, unknown> | null;
  readonly ports: ReadonlyArray<MessagePort>;
}

interface SwRegistrationLike {
  showNotification: (
    title: string,
    options?: NotificationOptions & {
      vibrate?: number[];
      renotify?: boolean;
      actions?: Array<{ action: string; title: string }>;
    }
  ) => Promise<void>;
}

interface CustomSwGlobalScope {
  __WB_MANIFEST: Array<SwPrecacheEntry | string>;
  skipWaiting: () => Promise<void>;
  clients: SwClients;
  registration: SwRegistrationLike;
  addEventListener(type: 'install', listener: (event: SwExtendableEvent) => void): void;
  addEventListener(type: 'activate', listener: (event: SwExtendableEvent) => void): void;
  addEventListener(type: 'sync', listener: (event: SwSyncEvent) => void): void;
  addEventListener(type: 'periodicsync', listener: (event: SwPeriodicSyncEvent) => void): void;
  addEventListener(type: 'push', listener: (event: SwPushEvent) => void): void;
  addEventListener(type: 'notificationclick', listener: (event: SwNotificationEvent) => void): void;
  addEventListener(type: 'message', listener: (event: SwMessageEvent) => void): void;
}

declare const self: CustomSwGlobalScope;

const OFFLINE_SYNC_DB_NAME = 'siakad_offline_sync_v1';
const OFFLINE_SYNC_DB_VERSION = 1;
const OFFLINE_MUTATIONS_STORE = 'mutations';
const OFFLINE_META_STORE = 'meta';
const BACKGROUND_SYNC_TAG = 'siakad-firestore-sync';
const PERIODIC_TASK_CHECK_TAG = 'siakad-new-tasks-check';
const TASK_CHECK_SYNC_TAG = 'siakad-new-tasks-sync';
const TASK_NOTIF_META_KEY = 'sw_task_notif_state';
const OFFLINE_SYNC_CHANNEL_NAME = 'siakad-offline-sync';

interface StoredMutation {
  id: string;
  institutionId: 'annur_karisma' | 'an_naila';
  userUid: string;
  collectionName: string;
  docId: string;
  operation: 'upsert' | 'create' | 'update' | 'delete';
  createPayload?: Record<string, unknown>;
  updatePayload?: Record<string, unknown>;
  createTimestampFields?: string[];
  updateTimestampFields?: string[];
  createdAt: number;
}

interface StoredSwSyncContext {
  key: 'sw_sync_config';
  projectId: string;
  databaseId: string;
  idToken: string;
  tokenExpiresAt: number;
  userUid: string;
  institutionId: 'annur_karisma' | 'an_naila';
}

interface StoredSwTaskNotifState {
  key: 'sw_task_notif_state';
  enabled: boolean;
  userUid: string;
  institutionId: 'annur_karisma' | 'an_naila';
  role: 'admin' | 'kepala_pkbm' | 'guru' | 'murid';
  schoolName: string;
  notifiedTaskIds: string[];
  lastCheckedAt: number;
  updatedAt: number;
}

// 1. Standard Workbox PWA Precaching & Runtime Caching
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST || []);

self.addEventListener('install', () => {
  void self.skipWaiting();
});

clientsClaim();

// SPA Navigation Fallback (tetap mengecualikan /api/*)
try {
  const navHandler = createHandlerBoundToURL('/index.html');
  const navigationRoute = new NavigationRoute(navHandler, {
    denylist: [/^\/api\//],
  });
  registerRoute(navigationRoute);
} catch {
  // Dev mode without precached /index.html safely skips NavigationRoute
}

registerRoute(
  ({ url }) => url.origin === 'https://fonts.googleapis.com',
  new CacheFirst({
    cacheName: 'google-fonts-cache',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 }),
    ],
  })
);

registerRoute(
  ({ url }) => url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'gstatic-fonts-cache',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 }),
    ],
  })
);

// 2. IndexedDB Helpers inside Service Worker
function openSyncDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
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
    req.onerror = () => reject(req.error || new Error('SW failed to open IndexedDB'));
  });
}

async function readAllQueuedMutations(): Promise<StoredMutation[]> {
  const db = await openSyncDb();
  const rows = await new Promise<StoredMutation[]>((resolve, reject) => {
    const tx = db.transaction(OFFLINE_MUTATIONS_STORE, 'readonly');
    const req = tx.objectStore(OFFLINE_MUTATIONS_STORE).getAll();
    req.onsuccess = () => resolve((req.result || []) as StoredMutation[]);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return rows.sort((a, b) => a.createdAt - b.createdAt);
}

async function deleteQueuedMutation(id: string): Promise<void> {
  const db = await openSyncDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(OFFLINE_MUTATIONS_STORE, 'readwrite');
    tx.objectStore(OFFLINE_MUTATIONS_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

async function readSwSyncConfig(): Promise<StoredSwSyncContext | null> {
  const db = await openSyncDb();
  const row = await new Promise<StoredSwSyncContext | null>((resolve, reject) => {
    const tx = db.transaction(OFFLINE_META_STORE, 'readonly');
    const req = tx.objectStore(OFFLINE_META_STORE).get('sw_sync_config');
    req.onsuccess = () => resolve((req.result as StoredSwSyncContext | undefined) || null);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return row;
}

async function readSwTaskNotifState(): Promise<StoredSwTaskNotifState | null> {
  const db = await openSyncDb();
  const row = await new Promise<StoredSwTaskNotifState | null>((resolve, reject) => {
    const tx = db.transaction(OFFLINE_META_STORE, 'readonly');
    const req = tx.objectStore(OFFLINE_META_STORE).get(TASK_NOTIF_META_KEY);
    req.onsuccess = () => resolve((req.result as StoredSwTaskNotifState | undefined) || null);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return row;
}

async function writeSwTaskNotifState(state: StoredSwTaskNotifState): Promise<void> {
  const db = await openSyncDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(OFFLINE_META_STORE, 'readwrite');
    tx.objectStore(OFFLINE_META_STORE).put(state);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

// 3. Firestore REST Value Encoder for Headless Background Sync (when all tabs are closed)
type FirestoreRestValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { arrayValue: { values?: FirestoreRestValue[] } }
  | { mapValue: { fields: Record<string, FirestoreRestValue> } };

function encodeFirestoreValue(val: unknown): FirestoreRestValue {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (typeof val === 'boolean') {
    return { booleanValue: val };
  }
  if (typeof val === 'number') {
    if (Number.isInteger(val)) {
      return { integerValue: String(val) };
    }
    return { doubleValue: val };
  }
  if (typeof val === 'string') {
    return { stringValue: val };
  }
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map((item) => encodeFirestoreValue(item)),
      },
    };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreRestValue> = {};
    Object.entries(val as Record<string, unknown>).forEach(([k, v]) => {
      if (v !== undefined) {
        fields[k] = encodeFirestoreValue(v);
      }
    });
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function encodeFirestoreFields(payload: Record<string, unknown>): Record<string, FirestoreRestValue> {
  const fields: Record<string, FirestoreRestValue> = {};
  Object.entries(payload).forEach(([k, v]) => {
    if (v !== undefined) {
      fields[k] = encodeFirestoreValue(v);
    }
  });
  return fields;
}

function buildTenantDocumentName(
  projectId: string,
  databaseId: string,
  institutionId: 'annur_karisma' | 'an_naila',
  collectionName: string,
  docId: string
): string {
  const relPath =
    institutionId === 'annur_karisma'
      ? `${collectionName}/${docId}`
      : `institutions/${institutionId}/${collectionName}/${docId}`;
  return `projects/${projectId}/databases/${databaseId}/documents/${relPath}`;
}

async function commitMutationViaFirestoreRest(
  mutation: StoredMutation,
  cfg: StoredSwSyncContext
): Promise<'synced' | 'drop' | 'retry'> {
  const docName = buildTenantDocumentName(
    cfg.projectId,
    cfg.databaseId,
    mutation.institutionId,
    mutation.collectionName,
    mutation.docId
  );
  const headers: Record<string, string> = {
    Authorization: `Bearer ${cfg.idToken}`,
    'Content-Type': 'application/json',
  };

  if (mutation.operation === 'delete') {
    const deleteRes = await fetch(`https://firestore.googleapis.com/v1/${docName}`, {
      method: 'DELETE',
      headers,
    });
    if (deleteRes.ok || deleteRes.status === 404) return 'synced';
    if (deleteRes.status === 400 || deleteRes.status === 403) return 'drop';
    return 'retry';
  }

  let effectiveOp: 'create' | 'update' =
    mutation.operation === 'create'
      ? 'create'
      : mutation.operation === 'update'
        ? 'update'
        : 'create';

  if (mutation.operation === 'upsert') {
    const probeRes = await fetch(`https://firestore.googleapis.com/v1/${docName}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${cfg.idToken}` },
    });
    if (probeRes.ok) {
      effectiveOp = 'update';
    } else if (probeRes.status === 404) {
      effectiveOp = 'create';
    } else if (probeRes.status === 401 || probeRes.status === 403) {
      // Token expired or unreadable — retry when client tab re-authenticates
      return 'retry';
    } else {
      return 'retry';
    }
  }

  const rawPayload =
    effectiveOp === 'update' && mutation.updatePayload
      ? mutation.updatePayload
      : mutation.createPayload || {};
  const tsFields =
    effectiveOp === 'update'
      ? mutation.updateTimestampFields || ['updatedAt']
      : mutation.createTimestampFields || ['createdAt', 'updatedAt'];

  const writeObj: Record<string, unknown> = {
    update: {
      name: docName,
      fields: encodeFirestoreFields(rawPayload),
    },
    updateTransforms: tsFields.map((fieldPath) => ({
      fieldPath,
      setToServerValue: 'REQUEST_TIME',
    })),
  };

  if (effectiveOp === 'update') {
    writeObj.updateMask = {
      fieldPaths: Object.keys(rawPayload),
    };
    writeObj.currentDocument = { exists: true };
  }

  const commitUrl = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${cfg.databaseId}/documents:commit`;
  const commitRes = await fetch(commitUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({ writes: [writeObj] }),
  });

  if (commitRes.ok) return 'synced';
  if (commitRes.status === 400) return 'drop';
  if (commitRes.status === 401) return 'retry';
  if (commitRes.status === 403) return 'retry';
  return 'retry';
}

function triggerClientWindowSync(
  client: SwWindowClient,
  pendingCount: number
): Promise<{ syncedCount: number; remainingCount: number } | null> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(null), 15_000);
    channel.port1.onmessage = (evt: MessageEvent) => {
      clearTimeout(timer);
      const data = evt.data as { syncedCount?: number; remainingCount?: number } | null;
      resolve({
        syncedCount: Number(data?.syncedCount || 0),
        remainingCount: Number(data?.remainingCount || 0),
      });
    };
    try {
      client.postMessage(
        {
          type: 'SW_TRIGGER_FIRESTORE_SYNC',
          tag: BACKGROUND_SYNC_TAG,
          pendingCount,
        },
        [channel.port2]
      );
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
}

async function handleBackgroundSync(): Promise<void> {
  const pending = await readAllQueuedMutations();
  if (pending.length === 0) return;

  // Path A: Delegate to an open authenticated app window so Firebase SDK handles token refresh & live state
  const windowClients = await self.clients.matchAll({
    type: 'window',
    includeUncontrolled: true,
  });

  if (windowClients.length > 0) {
    const result = await triggerClientWindowSync(windowClients[0], pending.length);
    if (result && result.remainingCount === 0) {
      return;
    }
    if (result && result.remainingCount > 0) {
      throw new Error(`Masih ada ${result.remainingCount} perubahan menunggu koneksi stabil.`);
    }
  }

  // Path B: Headless Background Sync via Firestore REST API when no app tab is open
  const cfg = await readSwSyncConfig();
  if (!cfg || !cfg.idToken || !cfg.projectId || !cfg.databaseId) {
    throw new Error('Menunggu sesi aplikasi aktif untuk menyinkronkan antrean offline.');
  }

  // Skip headless upload if token is expired (will sync immediately when user opens app)
  if (Date.now() >= cfg.tokenExpiresAt - 60_000) {
    throw new Error('Token autentikasi perlu diperbarui di aplikasi sebelum unggah.');
  }

  let syncedCount = 0;
  let retryCount = 0;

  for (const item of pending) {
    if (item.userUid !== cfg.userUid) {
      continue;
    }
    try {
      const outcome = await commitMutationViaFirestoreRest(item, cfg);
      if (outcome === 'synced' || outcome === 'drop') {
        await deleteQueuedMutation(item.id);
        if (outcome === 'synced') syncedCount += 1;
      } else {
        retryCount += 1;
      }
    } catch {
      retryCount += 1;
    }
  }

  if (syncedCount > 0 && typeof BroadcastChannel !== 'undefined') {
    try {
      const bc = new BroadcastChannel(OFFLINE_SYNC_CHANNEL_NAME);
      bc.postMessage({ type: 'SW_BG_SYNC_COMPLETED', syncedCount });
      bc.close();
    } catch {
      // Ignore
    }
  }

  if (retryCount > 0) {
    throw new Error(`Masih ada ${retryCount} perubahan menunggu retry Background Sync.`);
  }
}

// 4. Local Push Notification & Background New-Task Check for Students
function readFirestoreStringField(
  fields: Record<string, { stringValue?: string }> | undefined,
  key: string
): string {
  return String(fields?.[key]?.stringValue || '').trim();
}

function formatDueShortInSw(dueAt: string): string {
  const dt = new Date(dueAt);
  if (Number.isNaN(dt.getTime())) return 'Segera dikerjakan';
  try {
    return dt.toLocaleDateString('id-ID', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return dueAt.slice(0, 16);
  }
}

async function checkNewTasksInBackground(): Promise<void> {
  if (typeof Notification !== 'undefined' && Notification.permission !== 'granted') {
    return;
  }

  const [cfg, notifState] = await Promise.all([
    readSwSyncConfig().catch(() => null),
    readSwTaskNotifState().catch(() => null),
  ]);

  if (!cfg || !notifState || !notifState.enabled || notifState.role !== 'murid') {
    return;
  }
  if (cfg.userUid !== notifState.userUid || cfg.institutionId !== notifState.institutionId) {
    return;
  }
  if (!cfg.idToken || Date.now() >= cfg.tokenExpiresAt - 60_000) {
    return;
  }

  const parentPath =
    cfg.institutionId === 'annur_karisma'
      ? `projects/${cfg.projectId}/databases/${cfg.databaseId}/documents`
      : `projects/${cfg.projectId}/databases/${cfg.databaseId}/documents/institutions/${cfg.institutionId}`;

  const queryUrl = `https://firestore.googleapis.com/v1/${parentPath}:runQuery`;
  const res = await fetch(queryUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'tasks' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'targetStudentUids' },
            op: 'ARRAY_CONTAINS',
            value: { stringValue: cfg.userUid },
          },
        },
      },
    }),
  });

  if (!res.ok) {
    return;
  }

  const rows = (await res.json()) as Array<{
    document?: {
      name?: string;
      fields?: Record<string, { stringValue?: string }>;
    };
  }>;

  const knownSet = new Set(notifState.notifiedTaskIds || []);
  const unseenTasks: Array<{
    id: string;
    title: string;
    subjectName: string;
    teacherName: string;
    className: string;
    dueAt: string;
    deliveryMode: string;
  }> = [];

  for (const row of rows) {
    const docObj = row.document;
    if (!docObj?.name) continue;
    const taskId = docObj.name.split('/').pop() || '';
    if (!taskId || knownSet.has(taskId)) continue;
    unseenTasks.push({
      id: taskId,
      title: readFirestoreStringField(docObj.fields, 'title') || 'Tugas Baru',
      subjectName: readFirestoreStringField(docObj.fields, 'subjectName') || 'Pembelajaran',
      teacherName: readFirestoreStringField(docObj.fields, 'teacherName') || 'Guru PKBM',
      className: readFirestoreStringField(docObj.fields, 'className') || '',
      dueAt: readFirestoreStringField(docObj.fields, 'dueAt'),
      deliveryMode: readFirestoreStringField(docObj.fields, 'deliveryMode'),
    });
  }

  const nextNotifiedIds = Array.from(
    new Set([...(notifState.notifiedTaskIds || []), ...unseenTasks.map((t) => t.id)])
  ).slice(-250);

  await writeSwTaskNotifState({
    ...notifState,
    notifiedTaskIds: nextNotifiedIds,
    lastCheckedAt: Date.now(),
    updatedAt: Date.now(),
  }).catch(() => {});

  if (unseenTasks.length === 0) {
    return;
  }

  if (unseenTasks.length > 2) {
    const latest = unseenTasks[0];
    await self.registration.showNotification(
      `${unseenTasks.length} Tugas Baru · ${notifState.schoolName || 'SIAKAD PKBM'}`,
      {
        body: `Termasuk "${latest.title}" (${latest.subjectName}) dari ${latest.teacherName}. Ketuk untuk membuka daftar tugas.`,
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag: `siakad-task-batch-${Date.now()}`,
        renotify: true,
        vibrate: [180, 80, 180],
        data: { url: '/tasks', route: 'tasks' },
        actions: [
          { action: 'open-task', title: 'Buka Tugas' },
          { action: 'dismiss', title: 'Nanti' },
        ],
      }
    );
    return;
  }

  for (const task of unseenTasks) {
    const isOnline = task.deliveryMode === 'online';
    const title = isOnline
      ? `Tugas Baru Kelas Online · ${task.subjectName}`
      : `Tugas Baru · ${task.subjectName}`;
    const dueLabel = formatDueShortInSw(task.dueAt);
    const classMeta = task.className ? ` (${task.className})` : '';
    await self.registration.showNotification(title, {
      body: `"${task.title}" dari ${task.teacherName}${classMeta}. Tenggat: ${dueLabel}.`,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: `siakad-task-${task.id}`,
      renotify: true,
      vibrate: [180, 80, 180],
      data: { url: '/tasks', route: 'tasks', taskId: task.id },
      actions: [
        { action: 'open-task', title: 'Buka Tugas' },
        { action: 'dismiss', title: 'Nanti' },
      ],
    });
  }
}

self.addEventListener('sync', (event) => {
  if (event.tag === BACKGROUND_SYNC_TAG) {
    event.waitUntil(handleBackgroundSync());
  } else if (event.tag === TASK_CHECK_SYNC_TAG) {
    event.waitUntil(checkNewTasksInBackground().catch(() => {}));
  }
});

self.addEventListener('periodicsync', (event) => {
  if (event.tag === PERIODIC_TASK_CHECK_TAG) {
    event.waitUntil(checkNewTasksInBackground().catch(() => {}));
  }
});

self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      if (event.data) {
        try {
          const payload = event.data.json() as {
            title?: string;
            body?: string;
            taskId?: string;
            tag?: string;
          };
          if (payload?.title) {
            await self.registration.showNotification(String(payload.title), {
              body: String(payload.body || 'Ada tugas baru dari guru.'),
              icon: '/pwa-192x192.png',
              badge: '/pwa-192x192.png',
              tag: String(payload.tag || `siakad-task-${payload.taskId || Date.now()}`),
              renotify: true,
              vibrate: [180, 80, 180],
              data: { url: '/tasks', route: 'tasks', taskId: String(payload.taskId || '') },
              actions: [
                { action: 'open-task', title: 'Buka Tugas' },
                { action: 'dismiss', title: 'Nanti' },
              ],
            });
            return;
          }
        } catch {
          // Fall back to checking Firestore for new tasks
        }
      }
      await checkNewTasksInBackground().catch(() => {});
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'dismiss') {
    return;
  }

  const taskId = typeof event.notification.data?.taskId === 'string' ? event.notification.data.taskId : '';
  const targetPath = '/tasks';

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      for (const client of windowClients) {
        try {
          await client.focus();
          client.postMessage({
            type: 'SW_NAVIGATE_ROUTE',
            route: 'tasks',
            taskId,
          });
          return;
        } catch {
          // Try next client
        }
      }

      if (typeof self.clients.openWindow === 'function') {
        await self.clients.openWindow(targetPath);
      }
    })()
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data) return;

  if (data.type === 'SKIP_WAITING') {
    void self.skipWaiting();
    return;
  }

  if (data.type === 'CHECK_PENDING_SYNC') {
    event.waitUntil(
      handleBackgroundSync().catch(() => {
        // Non-fatal on manual ping; retry remains in IndexedDB
      })
    );
    return;
  }

  if (data.type === 'CHECK_NEW_TASKS_BG') {
    event.waitUntil(checkNewTasksInBackground().catch(() => {}));
    return;
  }

  if (data.type === 'SHOW_TASK_NOTIFICATION' && typeof data.title === 'string') {
    event.waitUntil(
      self.registration
        .showNotification(data.title, {
          body: typeof data.body === 'string' ? data.body : 'Ada tugas baru dari guru.',
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: typeof data.tag === 'string' ? data.tag : `siakad-task-${Date.now()}`,
          renotify: true,
          vibrate: [180, 80, 180],
          data: {
            url: '/tasks',
            route: 'tasks',
            taskId: typeof data.taskId === 'string' ? data.taskId : '',
          },
          actions: [
            { action: 'open-task', title: 'Buka Tugas' },
            { action: 'dismiss', title: 'Nanti' },
          ],
        })
        .catch(() => {})
    );
  }
});
