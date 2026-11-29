import { InstitutionId } from '../lib/institution';
import {
  AttendanceSession,
  Classroom,
  MonthlyActivityProgressLog,
  Student,
  TaskSubmission,
  TeacherTask,
} from '../types/siakad';

export const MONTHLY_ACTIVITY_IDB_NAME = 'siakad_monthly_activity_v1';
export const MONTHLY_ACTIVITY_IDB_VERSION = 1;
const PROGRESS_LOGS_STORE = 'progress_logs';
const SNAPSHOTS_STORE = 'report_snapshots';

interface StoredProgressRecord {
  storageKey: string;
  institutionId: InstitutionId;
  logId: string;
  monthKey: string;
  studentId: string;
  syncState: 'synced' | 'pending' | 'pending_delete';
  updatedAtMs: number;
  data: MonthlyActivityProgressLog;
}

export interface MonthlyReportOfflineSnapshot {
  institutionId: InstitutionId;
  savedAt: string;
  students: Student[];
  classes: Classroom[];
  attendanceSessions: AttendanceSession[];
  tasks: TeacherTask[];
  taskSubmissions: TaskSubmission[];
}

function makeStorageKey(institutionId: InstitutionId, logId: string): string {
  return `${institutionId}::${logId}`;
}

export function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openMonthlyActivityDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isIndexedDbAvailable()) {
      reject(new Error('IndexedDB tidak didukung di browser ini.'));
      return;
    }
    const req = indexedDB.open(MONTHLY_ACTIVITY_IDB_NAME, MONTHLY_ACTIVITY_IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PROGRESS_LOGS_STORE)) {
        const store = db.createObjectStore(PROGRESS_LOGS_STORE, { keyPath: 'storageKey' });
        store.createIndex('byInstitution', 'institutionId', { unique: false });
        store.createIndex('byInstitutionMonth', ['institutionId', 'monthKey'], { unique: false });
        store.createIndex('byInstitutionStudent', ['institutionId', 'studentId'], { unique: false });
      }
      if (!db.objectStoreNames.contains(SNAPSHOTS_STORE)) {
        db.createObjectStore(SNAPSHOTS_STORE, { keyPath: 'institutionId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () =>
      reject(req.error || new Error('Gagal membuka database lokal IndexedDB laporan bulanan.'));
  });
}

export async function getAllLocalMonthlyProgressLogs(
  institutionId: InstitutionId
): Promise<MonthlyActivityProgressLog[]> {
  if (!isIndexedDbAvailable()) return [];
  try {
    const db = await openMonthlyActivityDb();
    const rows = await new Promise<StoredProgressRecord[]>((resolve, reject) => {
      const tx = db.transaction(PROGRESS_LOGS_STORE, 'readonly');
      const idx = tx.objectStore(PROGRESS_LOGS_STORE).index('byInstitution');
      const req = idx.getAll(IDBKeyRange.only(institutionId));
      req.onsuccess = () => resolve((req.result || []) as StoredProgressRecord[]);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return rows
      .filter((r) => r.syncState !== 'pending_delete')
      .map((r): MonthlyActivityProgressLog => ({
        ...r.data,
        localSyncState: r.syncState === 'pending' ? 'pending' : 'synced',
      }))
      .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  } catch {
    return [];
  }
}

export async function putLocalMonthlyProgressLog(
  institutionId: InstitutionId,
  log: MonthlyActivityProgressLog,
  syncState: 'synced' | 'pending' = 'pending'
): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  try {
    const db = await openMonthlyActivityDb();
    const record: StoredProgressRecord = {
      storageKey: makeStorageKey(institutionId, log.id),
      institutionId,
      logId: log.id,
      monthKey: log.monthKey,
      studentId: log.studentId,
      syncState,
      updatedAtMs: Date.now(),
      data: {
        ...log,
        localSyncState: syncState,
      },
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PROGRESS_LOGS_STORE, 'readwrite');
      tx.objectStore(PROGRESS_LOGS_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore storage quota or private-mode errors gracefully
  }
}

export async function markLocalMonthlyProgressDeleted(
  institutionId: InstitutionId,
  logId: string,
  hardDelete: boolean
): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  try {
    const db = await openMonthlyActivityDb();
    const key = makeStorageKey(institutionId, logId);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PROGRESS_LOGS_STORE, 'readwrite');
      const store = tx.objectStore(PROGRESS_LOGS_STORE);
      if (hardDelete) {
        store.delete(key);
      } else {
        const getReq = store.get(key);
        getReq.onsuccess = () => {
          const existing = getReq.result as StoredProgressRecord | undefined;
          if (existing) {
            store.put({
              ...existing,
              syncState: 'pending_delete',
              updatedAtMs: Date.now(),
            });
          }
        };
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore cleanup errors
  }
}

export async function syncRemoteMonthlyProgressToIdb(
  institutionId: InstitutionId,
  remoteLogs: MonthlyActivityProgressLog[],
  pendingIds: Set<string>,
  pendingDeleteIds: Set<string>
): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  try {
    const db = await openMonthlyActivityDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PROGRESS_LOGS_STORE, 'readwrite');
      const store = tx.objectStore(PROGRESS_LOGS_STORE);
      const idx = store.index('byInstitution');
      const existingReq = idx.getAll(IDBKeyRange.only(institutionId));

      existingReq.onsuccess = () => {
        const existingRows = (existingReq.result || []) as StoredProgressRecord[];
        const remoteIdSet = new Set(remoteLogs.map((l) => l.id));

        // Remove stale synced rows that no longer exist in Firestore (keep any unsynced local drafts)
        existingRows.forEach((row) => {
          if (
            row.syncState === 'synced' &&
            !pendingIds.has(row.logId) &&
            !remoteIdSet.has(row.logId)
          ) {
            store.delete(row.storageKey);
          }
        });

        // Write/refresh remote logs unless overridden by a newer pending local edit/delete
        remoteLogs.forEach((log) => {
          if (pendingIds.has(log.id) || pendingDeleteIds.has(log.id)) return;
          const record: StoredProgressRecord = {
            storageKey: makeStorageKey(institutionId, log.id),
            institutionId,
            logId: log.id,
            monthKey: log.monthKey,
            studentId: log.studentId,
            syncState: 'synced',
            updatedAtMs: Date.now(),
            data: { ...log, localSyncState: 'synced' },
          };
          store.put(record);
        });
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore cache sync errors
  }
}

export async function saveMonthlyReportOfflineSnapshot(
  snapshot: MonthlyReportOfflineSnapshot
): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  try {
    const db = await openMonthlyActivityDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SNAPSHOTS_STORE, 'readwrite');
      tx.objectStore(SNAPSHOTS_STORE).put(snapshot);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore quota/private mode errors
  }
}

export async function loadMonthlyReportOfflineSnapshot(
  institutionId: InstitutionId
): Promise<MonthlyReportOfflineSnapshot | null> {
  if (!isIndexedDbAvailable()) return null;
  try {
    const db = await openMonthlyActivityDb();
    const res = await new Promise<MonthlyReportOfflineSnapshot | null>((resolve, reject) => {
      const tx = db.transaction(SNAPSHOTS_STORE, 'readonly');
      const req = tx.objectStore(SNAPSHOTS_STORE).get(institutionId);
      req.onsuccess = () => resolve((req.result as MonthlyReportOfflineSnapshot) || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return res;
  } catch {
    return null;
  }
}
