import { InstitutionId } from '../lib/institution';
import { TeacherTask, UserRole } from '../types/siakad';
import {
  OFFLINE_META_STORE,
  OFFLINE_MUTATIONS_STORE,
  OFFLINE_SYNC_DB_NAME,
  OFFLINE_SYNC_DB_VERSION,
} from './offlineSyncQueue';
import { playNotification } from './soundEffects';

export const TASK_NOTIF_META_KEY = 'sw_task_notif_state';
export const PERIODIC_TASK_CHECK_TAG = 'siakad-new-tasks-check';
export const TASK_CHECK_SYNC_TAG = 'siakad-new-tasks-sync';
export const TASK_NOTIF_PREF_CHANGED_EVENT = 'siakad-task-notif-pref-changed';

export type TaskNotificationPermissionState =
  | 'granted'
  | 'denied'
  | 'default'
  | 'unsupported';

export interface TaskNotificationSupportInfo {
  supported: boolean;
  permission: TaskNotificationPermissionState;
  isIOS: boolean;
  isStandalone: boolean;
  requiresIOSInstall: boolean;
  supportsPeriodicSync: boolean;
}

export interface SwTaskNotifState {
  key: typeof TASK_NOTIF_META_KEY;
  enabled: boolean;
  userUid: string;
  institutionId: InstitutionId;
  role: UserRole;
  schoolName: string;
  notifiedTaskIds: string[];
  lastCheckedAt: number;
  updatedAt: number;
}

const PREF_STORAGE_PREFIX = 'siakad_task_push_pref_v1_';
const NOTIFIED_IDS_STORAGE_PREFIX = 'siakad_task_push_notified_ids_v1_';
const MAX_STORED_NOTIFIED_IDS = 250;

function openMetaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB tidak tersedia.'));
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
    req.onerror = () => reject(req.error || new Error('Gagal membuka penyimpanan notifikasi.'));
  });
}

export function getTaskNotificationSupport(): TaskNotificationSupportInfo {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      supported: false,
      permission: 'unsupported',
      isIOS: false,
      isStandalone: false,
      requiresIOSInstall: false,
      supportsPeriodicSync: false,
    };
  }

  const ua = navigator.userAgent.toLowerCase();
  const isIOS = /iphone|ipad|ipod/.test(ua);
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true;
  const hasNotificationApi = 'Notification' in window;
  const requiresIOSInstall = isIOS && !isStandalone && !hasNotificationApi;
  const permission: TaskNotificationPermissionState = hasNotificationApi
    ? (Notification.permission as TaskNotificationPermissionState)
    : 'unsupported';

  return {
    supported: hasNotificationApi,
    permission,
    isIOS,
    isStandalone,
    requiresIOSInstall,
    supportsPeriodicSync:
      'serviceWorker' in navigator && 'PeriodicSyncManager' in window,
  };
}

export function getTaskNotificationPref(userUid: string | null | undefined): boolean {
  if (!userUid || typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(`${PREF_STORAGE_PREFIX}${userUid}`) === '1';
  } catch {
    return false;
  }
}

export function setTaskNotificationPref(userUid: string, enabled: boolean): void {
  if (!userUid || typeof window === 'undefined') return;
  try {
    localStorage.setItem(`${PREF_STORAGE_PREFIX}${userUid}`, enabled ? '1' : '0');
    window.dispatchEvent(
      new CustomEvent(TASK_NOTIF_PREF_CHANGED_EVENT, {
        detail: { userUid, enabled },
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function isTaskNotificationActiveForUser(userUid: string | null | undefined): boolean {
  if (!userUid) return false;
  const support = getTaskNotificationSupport();
  return support.supported && support.permission === 'granted' && getTaskNotificationPref(userUid);
}

export function readNotifiedTaskIds(userUid: string | null | undefined): string[] {
  if (!userUid || typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(`${NOTIFIED_IDS_STORAGE_PREFIX}${userUid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === 'string').slice(-MAX_STORED_NOTIFIED_IDS)
      : [];
  } catch {
    return [];
  }
}

export function rememberNotifiedTaskIds(userUid: string, taskIds: string[]): string[] {
  if (!userUid || typeof window === 'undefined') return [];
  const merged = Array.from(new Set([...readNotifiedTaskIds(userUid), ...taskIds])).slice(
    -MAX_STORED_NOTIFIED_IDS
  );
  try {
    localStorage.setItem(`${NOTIFIED_IDS_STORAGE_PREFIX}${userUid}`, JSON.stringify(merged));
  } catch {
    // Ignore storage errors
  }
  return merged;
}

export async function readSwTaskNotifState(): Promise<SwTaskNotifState | null> {
  try {
    const db = await openMetaDb();
    const record = await new Promise<SwTaskNotifState | null>((resolve, reject) => {
      const tx = db.transaction(OFFLINE_META_STORE, 'readonly');
      const req = tx.objectStore(OFFLINE_META_STORE).get(TASK_NOTIF_META_KEY);
      req.onsuccess = () => resolve((req.result as SwTaskNotifState | undefined) || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return record;
  } catch {
    return null;
  }
}

export async function syncSwTaskNotifState(params: {
  enabled: boolean;
  userUid: string;
  institutionId: InstitutionId;
  role: UserRole;
  schoolName: string;
  additionalNotifiedTaskIds?: string[];
}): Promise<void> {
  try {
    const existing = await readSwTaskNotifState();
    const existingIds =
      existing && existing.userUid === params.userUid ? existing.notifiedTaskIds || [] : [];
    const localIds = readNotifiedTaskIds(params.userUid);
    const mergedIds = Array.from(
      new Set([...existingIds, ...localIds, ...(params.additionalNotifiedTaskIds || [])])
    ).slice(-MAX_STORED_NOTIFIED_IDS);

    rememberNotifiedTaskIds(params.userUid, mergedIds);

    const record: SwTaskNotifState = {
      key: TASK_NOTIF_META_KEY,
      enabled: params.enabled,
      userUid: params.userUid,
      institutionId: params.institutionId,
      role: params.role,
      schoolName: params.schoolName.slice(0, 100),
      notifiedTaskIds: mergedIds,
      lastCheckedAt: existing?.lastCheckedAt || Date.now(),
      updatedAt: Date.now(),
    };

    const db = await openMetaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(OFFLINE_META_STORE, 'readwrite');
      tx.objectStore(OFFLINE_META_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Non-fatal in private browsing / restricted sandbox
  }
}

export async function clearSwTaskNotifState(): Promise<void> {
  try {
    const db = await openMetaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(OFFLINE_META_STORE, 'readwrite');
      tx.objectStore(OFFLINE_META_STORE).delete(TASK_NOTIF_META_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore cleanup errors
  }
}

interface PeriodicSyncManagerLike {
  register: (tag: string, options?: { minInterval?: number }) => Promise<void>;
  unregister?: (tag: string) => Promise<void>;
}

interface SyncManagerLike {
  register: (tag: string) => Promise<void>;
}

export async function registerBackgroundTaskCheck(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return false;
  }
  try {
    const registration = (await navigator.serviceWorker.ready) as ServiceWorkerRegistration & {
      periodicSync?: PeriodicSyncManagerLike;
      sync?: SyncManagerLike;
    };

    if (registration.periodicSync && typeof registration.periodicSync.register === 'function') {
      try {
        await registration.periodicSync.register(PERIODIC_TASK_CHECK_TAG, {
          minInterval: 15 * 60 * 1000, // 15 menit (browser mengatur interval aktual secara adaptif)
        });
        return true;
      } catch {
        // Periodic Background Sync membutuhkan PWA terpasang atau izin khusus browser
      }
    }

    if (registration.sync && typeof registration.sync.register === 'function') {
      try {
        await registration.sync.register(TASK_CHECK_SYNC_TAG);
        return true;
      } catch {
        // Ignore
      }
    }
    return false;
  } catch {
    return false;
  }
}

export async function requestSwBackgroundTaskCheck(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.ready;
    registration.active?.postMessage({ type: 'CHECK_NEW_TASKS_BG' });
  } catch {
    // Ignore when SW is not active
  }
}

function formatDueDateShort(dueAt: string): string {
  const dt = new Date(dueAt);
  if (Number.isNaN(dt.getTime())) return 'Segera dikerjakan';
  return dt.toLocaleDateString('id-ID', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

async function displayOsNotification(payload: {
  title: string;
  body: string;
  tag: string;
  taskId?: string;
  url?: string;
}): Promise<boolean> {
  const support = getTaskNotificationSupport();
  if (!support.supported || support.permission !== 'granted') {
    return false;
  }

  const options: NotificationOptions & {
    vibrate?: number[];
    renotify?: boolean;
    actions?: Array<{ action: string; title: string }>;
  } = {
    body: payload.body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: payload.tag,
    renotify: true,
    vibrate: [180, 80, 180],
    data: {
      url: payload.url || '/tasks',
      route: 'tasks',
      taskId: payload.taskId || '',
    },
    actions: [
      { action: 'open-task', title: 'Buka Tugas' },
      { action: 'dismiss', title: 'Nanti' },
    ],
  };

  // Utamakan ServiceWorkerRegistration.showNotification agar bekerja di latar belakang & HP (Android/iOS PWA)
  if ('serviceWorker' in navigator) {
    try {
      const registration = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 2000)),
      ]);
      if (registration && typeof registration.showNotification === 'function') {
        await registration.showNotification(payload.title, options);
        return true;
      }
    } catch {
      // Lanjutkan ke fallback Notification constructor
    }
  }

  // Fallback untuk browser desktop ketika Service Worker belum aktif
  try {
    const notif = new Notification(payload.title, {
      body: payload.body,
      icon: '/pwa-192x192.png',
      tag: payload.tag,
    });
    notif.onclick = () => {
      try {
        window.focus();
        window.dispatchEvent(
          new CustomEvent('siakad-open-tasks-from-notif', {
            detail: { taskId: payload.taskId || '' },
          })
        );
      } catch {
        // Ignore
      }
      notif.close();
    };
    return true;
  } catch {
    return false;
  }
}

export async function requestAndEnableTaskNotifications(params: {
  userUid: string;
  institutionId: InstitutionId;
  role: UserRole;
  schoolName: string;
  currentTaskIds: string[];
}): Promise<{ ok: boolean; permission: TaskNotificationPermissionState; message: string }> {
  const support = getTaskNotificationSupport();
  if (support.requiresIOSInstall) {
    return {
      ok: false,
      permission: 'unsupported',
      message:
        'Di iPhone/iPad, pasang aplikasi ke Layar Utama (Add to Home Screen) terlebih dahulu agar notifikasi push dapat aktif.',
    };
  }
  if (!support.supported) {
    return {
      ok: false,
      permission: 'unsupported',
      message: 'Browser ini belum mendukung notifikasi push lokal PWA.',
    };
  }

  let nextPermission: NotificationPermission = Notification.permission;
  if (nextPermission === 'default') {
    try {
      nextPermission = await Notification.requestPermission();
    } catch {
      return {
        ok: false,
        permission: 'denied',
        message: 'Gagal meminta izin notifikasi dari browser.',
      };
    }
  }

  if (nextPermission !== 'granted') {
    setTaskNotificationPref(params.userUid, false);
    await syncSwTaskNotifState({
      enabled: false,
      userUid: params.userUid,
      institutionId: params.institutionId,
      role: params.role,
      schoolName: params.schoolName,
      additionalNotifiedTaskIds: params.currentTaskIds,
    });
    return {
      ok: false,
      permission: nextPermission as TaskNotificationPermissionState,
      message:
        'Izin notifikasi diblokir. Aktifkan izin Notifikasi di pengaturan browser untuk menerima pengingat tugas baru.',
    };
  }

  setTaskNotificationPref(params.userUid, true);
  await syncSwTaskNotifState({
    enabled: true,
    userUid: params.userUid,
    institutionId: params.institutionId,
    role: params.role,
    schoolName: params.schoolName,
    additionalNotifiedTaskIds: params.currentTaskIds,
  });
  await registerBackgroundTaskCheck();

  await displayOsNotification({
    title: `Pengingat Tugas ${params.schoolName} Aktif`,
    body: 'Kamu akan menerima notifikasi otomatis setiap kali guru membagikan tugas baru, termasuk saat aplikasi di latar belakang.',
    tag: 'siakad-task-notif-welcome',
    url: '/tasks',
  });

  return {
    ok: true,
    permission: 'granted',
    message: 'Notifikasi push lokal tugas baru berhasil diaktifkan.',
  };
}

export async function disableTaskNotifications(params: {
  userUid: string;
  institutionId: InstitutionId;
  role: UserRole;
  schoolName: string;
}): Promise<void> {
  setTaskNotificationPref(params.userUid, false);
  await syncSwTaskNotifState({
    enabled: false,
    userUid: params.userUid,
    institutionId: params.institutionId,
    role: params.role,
    schoolName: params.schoolName,
  });

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const registration = (await navigator.serviceWorker.ready) as ServiceWorkerRegistration & {
        periodicSync?: PeriodicSyncManagerLike;
      };
      if (registration.periodicSync?.unregister) {
        await registration.periodicSync.unregister(PERIODIC_TASK_CHECK_TAG).catch(() => {});
      }
    } catch {
      // Ignore
    }
  }
}

export async function showLocalNewTaskNotification(params: {
  task: TeacherTask;
  userUid: string;
  institutionId: InstitutionId;
  role: UserRole;
  schoolName: string;
}): Promise<boolean> {
  const { task, userUid, institutionId, role, schoolName } = params;
  if (role !== 'murid') return false;
  if (!isTaskNotificationActiveForUser(userUid)) return false;

  // Deduplikasi lintas localStorage + IndexedDB (cegah notifikasi ganda antara foreground & SW background)
  const localKnown = readNotifiedTaskIds(userUid);
  if (localKnown.includes(task.id)) return false;

  const swState = await readSwTaskNotifState();
  if (swState && swState.userUid === userUid && swState.notifiedTaskIds?.includes(task.id)) {
    rememberNotifiedTaskIds(userUid, [task.id]);
    return false;
  }

  rememberNotifiedTaskIds(userUid, [task.id]);
  await syncSwTaskNotifState({
    enabled: true,
    userUid,
    institutionId,
    role,
    schoolName,
    additionalNotifiedTaskIds: [task.id],
  });

  const isOnlineTask = task.deliveryMode === 'online' || Boolean(task.onlineClassId);
  const title = isOnlineTask
    ? `Tugas Baru Kelas Online · ${task.subjectName}`
    : `Tugas Baru · ${task.subjectName}`;
  const dueShort = formatDueDateShort(task.dueAt);
  const body = `"${task.title}" dari ${task.teacherName} (${task.className}). Tenggat: ${dueShort}.`;

  if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
    playNotification();
  }

  return displayOsNotification({
    title,
    body,
    tag: `siakad-task-${task.id}`,
    taskId: task.id,
    url: '/tasks',
  });
}

export async function sendTestTaskNotification(schoolName: string): Promise<boolean> {
  return displayOsNotification({
    title: `Contoh Pengingat Tugas · ${schoolName}`,
    body: 'Notifikasi push lokal berjalan lancar! Saat guru menambahkan tugas baru, pengingat seperti ini akan langsung muncul di perangkatmu.',
    tag: `siakad-task-test-${Date.now()}`,
    url: '/tasks',
  });
}
