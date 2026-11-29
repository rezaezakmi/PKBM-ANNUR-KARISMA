import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  DatabaseBackup,
  Download,
  FileJson,
  HardDrive,
  History,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import {
  BACKUP_GROUPS,
  BackupGroupId,
  BackupHistoryLogItem,
  BackupLogAction,
  BackupProgressInfo,
  createSchoolBackupPackage,
  deleteBackupHistoryLog,
  deleteLocalBackupSnapshot,
  executeSchoolRestore,
  fetchBackupHistoryLogs,
  listLocalBackupSnapshots,
  loadLocalBackupSnapshot,
  LocalBackupSnapshotMeta,
  parseAndInspectBackupPackage,
  ParsedBackupPreview,
  recordBackupAuditLog,
  RestoreExecutionResult,
  RestoreMode,
  saveLocalBackupSnapshot,
  triggerBackupFileDownload,
} from '../../services/backupRestoreService';

const ALL_GROUP_IDS: BackupGroupId[] = BACKUP_GROUPS.map((g) => g.id);

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function formatDateTimeId(iso: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getActionLabel(action: BackupLogAction): string {
  switch (action) {
    case 'backup_download':
      return 'Unduh Backup JSON';
    case 'snapshot_local':
      return 'Snapshot Lokal';
    case 'restore_missing':
      return 'Restore Data Hilang';
    case 'restore_overwrite':
      return 'Restore Timpa Penuh';
    default:
      return 'Aktivitas Backup';
  }
}

export const BackupRestorePanel: React.FC = () => {
  const { effectiveRole, firebaseUser, profile, institutionId, institutionConfig } = useAuth();
  const {
    schoolSettings,
    students,
    teachers,
    classes,
    subjects,
    exams,
    gradeRecords,
    accounts,
  } = useData();
  const { showToast } = useToast();

  const isAdmin = effectiveRole === 'admin';
  const adminUid = firebaseUser?.uid || profile?.uid || '';
  const adminName = profile?.name || 'Admin PKBM';
  const adminUsername = profile?.username || '';

  // Backup state
  const [selectedBackupGroups, setSelectedBackupGroups] = useState<BackupGroupId[]>(ALL_GROUP_IDS);
  const [backupRunning, setBackupRunning] = useState<'download' | 'snapshot' | null>(null);
  const [backupProgress, setBackupProgress] = useState<BackupProgressInfo | null>(null);

  // Local snapshots & cloud audit logs
  const [localSnapshots, setLocalSnapshots] = useState<LocalBackupSnapshotMeta[]>([]);
  const [loadingSnapshots, setLoadingSnapshots] = useState(true);
  const [confirmDeleteSnapshotId, setConfirmDeleteSnapshotId] = useState<string | null>(null);

  const [historyLogs, setHistoryLogs] = useState<BackupHistoryLogItem[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [confirmDeleteLogId, setConfirmDeleteLogId] = useState<string | null>(null);

  // Restore state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [preview, setPreview] = useState<ParsedBackupPreview | null>(null);
  const [selectedRestoreGroups, setSelectedRestoreGroups] = useState<BackupGroupId[]>(ALL_GROUP_IDS);
  const [expandedGroupId, setExpandedGroupId] = useState<BackupGroupId | null>(null);
  const [restoreMode, setRestoreMode] = useState<RestoreMode>('missing_only');
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [restoreProgress, setRestoreProgress] = useState<BackupProgressInfo | null>(null);
  const [restoreResult, setRestoreResult] = useState<RestoreExecutionResult | null>(null);
  const [showResultBreakdown, setShowResultBreakdown] = useState(false);

  const loadSnapshotsAndLogs = useCallback(async () => {
    setLoadingSnapshots(true);
    setLoadingLogs(true);
    try {
      const [snaps, logs] = await Promise.all([
        listLocalBackupSnapshots(institutionId),
        fetchBackupHistoryLogs(institutionId),
      ]);
      setLocalSnapshots(snaps);
      setHistoryLogs(logs);
    } finally {
      setLoadingSnapshots(false);
      setLoadingLogs(false);
    }
  }, [institutionId]);

  useEffect(() => {
    if (!isAdmin) return;
    setPreview(null);
    setRestoreResult(null);
    setInspectError(null);
    setConfirmChecked(false);
    void loadSnapshotsAndLogs();
  }, [isAdmin, institutionId, loadSnapshotsAndLogs]);

  const liveMainRecordsCount = useMemo(() => {
    return (
      students.length +
      teachers.length +
      classes.length +
      subjects.length +
      exams.length +
      gradeRecords.length +
      accounts.length
    );
  }, [
    students.length,
    teachers.length,
    classes.length,
    subjects.length,
    exams.length,
    gradeRecords.length,
    accounts.length,
  ]);

  const latestBackupLog = useMemo(() => {
    return (
      historyLogs.find(
        (l) => l.action === 'backup_download' || l.action === 'snapshot_local'
      ) || null
    );
  }, [historyLogs]);

  const toggleBackupGroup = (groupId: BackupGroupId) => {
    setSelectedBackupGroups((prev) =>
      prev.includes(groupId) ? prev.filter((id) => id !== groupId) : [...prev, groupId]
    );
  };

  const toggleRestoreGroup = (groupId: BackupGroupId) => {
    setSelectedRestoreGroups((prev) =>
      prev.includes(groupId) ? prev.filter((id) => id !== groupId) : [...prev, groupId]
    );
  };

  const handleRunBackup = async (target: 'download' | 'snapshot') => {
    if (!isAdmin || !adminUid) return;
    if (selectedBackupGroups.length === 0) {
      showToast('Pilih minimal satu kategori data untuk di-backup.', 'warning');
      return;
    }

    setBackupRunning(target);
    setBackupProgress({ phaseLabel: 'Menyiapkan proses backup...', done: 0, total: 1 });
    try {
      const { pkg, fileName, jsonText, sizeBytes } = await createSchoolBackupPackage({
        institutionId,
        schoolSettings,
        adminUid,
        adminName,
        selectedGroupIds: selectedBackupGroups,
        onProgress: setBackupProgress,
      });

      if (target === 'download') {
        triggerBackupFileDownload(jsonText, fileName);
        await recordBackupAuditLog({
          institutionId,
          action: 'backup_download',
          actorUid: adminUid,
          actorName: adminName,
          schoolName: pkg.schoolName,
          fileName,
          totalDocuments: pkg.totalDocuments,
          collectionsCount: pkg.collectionsCount,
          checksumSha256: pkg.checksumSha256,
          summaryNote: `Unduh ${pkg.totalDocuments} dokumen (${formatBytes(sizeBytes)})`,
        });
        showToast(
          `File backup berhasil diunduh (${pkg.totalDocuments} dokumen · ${formatBytes(sizeBytes)}).`,
          'success'
        );
      } else {
        await saveLocalBackupSnapshot({ pkg, fileName, sizeBytes });
        await recordBackupAuditLog({
          institutionId,
          action: 'snapshot_local',
          actorUid: adminUid,
          actorName: adminName,
          schoolName: pkg.schoolName,
          fileName,
          totalDocuments: pkg.totalDocuments,
          collectionsCount: pkg.collectionsCount,
          checksumSha256: pkg.checksumSha256,
          summaryNote: `Snapshot lokal ${pkg.totalDocuments} dokumen (${formatBytes(sizeBytes)})`,
        });
        showToast(
          `Snapshot lokal berhasil disimpan (${pkg.totalDocuments} dokumen · ${formatBytes(sizeBytes)}).`,
          'success'
        );
      }

      await loadSnapshotsAndLogs();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal membuat backup data sekolah.',
        'error'
      );
    } finally {
      setBackupRunning(null);
      setBackupProgress(null);
    }
  };

  const inspectFile = async (file: File) => {
    setInspecting(true);
    setInspectError(null);
    setRestoreResult(null);
    setConfirmChecked(false);
    try {
      const result = await parseAndInspectBackupPackage({
        rawInput: file,
        expectedInstitutionId: institutionId,
      });
      setPreview(result);
      const nonEmptyGroups = result.groupStats
        .filter((g) => g.backupCount > 0)
        .map((g) => g.groupId);
      setSelectedRestoreGroups(nonEmptyGroups.length > 0 ? nonEmptyGroups : ALL_GROUP_IDS);
      setRestoreMode('missing_only');
    } catch (err) {
      setPreview(null);
      setInspectError(
        err instanceof Error ? err.message : 'Gagal membaca file backup yang dipilih.'
      );
    } finally {
      setInspecting(false);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    void inspectFile(file);
  };

  const handleDropFile = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    void inspectFile(file);
  };

  const handleInspectLocalSnapshot = async (snapshotId: string) => {
    setInspecting(true);
    setInspectError(null);
    setRestoreResult(null);
    setConfirmChecked(false);
    try {
      const stored = await loadLocalBackupSnapshot(snapshotId);
      if (!stored) {
        throw new Error('Snapshot lokal tidak ditemukan atau sudah dihapus.');
      }
      const result = await parseAndInspectBackupPackage({
        rawInput: {
          pkg: stored.pkg,
          fileName: stored.fileName,
          sizeBytes: stored.sizeBytes,
        },
        expectedInstitutionId: institutionId,
      });
      setPreview(result);
      const nonEmptyGroups = result.groupStats
        .filter((g) => g.backupCount > 0)
        .map((g) => g.groupId);
      setSelectedRestoreGroups(nonEmptyGroups.length > 0 ? nonEmptyGroups : ALL_GROUP_IDS);
      setRestoreMode('missing_only');
      showToast('Snapshot lokal dimuat ke pratinjau restore.', 'info');
    } catch (err) {
      setInspectError(
        err instanceof Error ? err.message : 'Gagal memuat snapshot lokal.'
      );
    } finally {
      setInspecting(false);
    }
  };

  const handleDownloadLocalSnapshot = async (snapshotId: string) => {
    try {
      const stored = await loadLocalBackupSnapshot(snapshotId);
      if (!stored) {
        showToast('Snapshot lokal tidak ditemukan.', 'warning');
        return;
      }
      triggerBackupFileDownload(JSON.stringify(stored.pkg, null, 2), stored.fileName);
      showToast(`File ${stored.fileName} berhasil diunduh.`, 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal mengunduh snapshot lokal.',
        'error'
      );
    }
  };

  const handleDeleteLocalSnapshot = async (snapshotId: string) => {
    try {
      await deleteLocalBackupSnapshot(snapshotId);
      setConfirmDeleteSnapshotId(null);
      setLocalSnapshots((prev) => prev.filter((s) => s.id !== snapshotId));
      showToast('Snapshot lokal dihapus dari peramban ini.', 'info');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal menghapus snapshot lokal.',
        'error'
      );
    }
  };

  const handleDeleteHistoryLog = async (logId: string) => {
    try {
      await deleteBackupHistoryLog(logId, institutionId);
      setConfirmDeleteLogId(null);
      setHistoryLogs((prev) => prev.filter((l) => l.id !== logId));
      showToast('Catatan riwayat backup dihapus.', 'info');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal menghapus catatan riwayat.',
        'error'
      );
    }
  };

  const selectedRestoreSummary = useMemo(() => {
    if (!preview) return { backupDocs: 0, missingDocs: 0, overlapDocs: 0 };
    const set = new Set(selectedRestoreGroups);
    return preview.groupStats.reduce(
      (acc, g) => {
        if (!set.has(g.groupId)) return acc;
        acc.backupDocs += g.backupCount;
        acc.missingDocs += g.missingInLiveCount;
        acc.overlapDocs += g.overlapCount;
        return acc;
      },
      { backupDocs: 0, missingDocs: 0, overlapDocs: 0 }
    );
  }, [preview, selectedRestoreGroups]);

  const canExecuteRestore = Boolean(
    preview &&
      preview.checksumValid &&
      preview.institutionMatches &&
      selectedRestoreGroups.length > 0 &&
      confirmChecked &&
      !restoring &&
      adminUid
  );

  const handleExecuteRestore = async () => {
    if (!preview || !canExecuteRestore) return;
    setRestoring(true);
    setRestoreResult(null);
    setRestoreProgress({ phaseLabel: 'Memulai pemulihan data...', done: 0, total: 1 });
    try {
      const result = await executeSchoolRestore({
        pkg: preview.pkg,
        fileName: preview.fileName,
        institutionId,
        selectedGroupIds: selectedRestoreGroups,
        mode: restoreMode,
        adminUid,
        adminName,
        adminUsername,
        onProgress: setRestoreProgress,
      });
      setRestoreResult(result);
      setConfirmChecked(false);
      setShowResultBreakdown(result.failedCount > 0);

      // Perbarui perbandingan live server pada pratinjau saat ini
      const refreshedPreview = await parseAndInspectBackupPackage({
        rawInput: {
          pkg: preview.pkg,
          fileName: preview.fileName,
          sizeBytes: preview.sizeBytes,
        },
        expectedInstitutionId: institutionId,
      });
      setPreview(refreshedPreview);
      await loadSnapshotsAndLogs();

      if (result.failedCount > 0) {
        showToast(
          `Restore selesai sebagian: ${result.restoredCount + result.updatedCount} berhasil, ${result.failedCount} gagal.`,
          'warning'
        );
      } else {
        showToast(
          `Restore selesai: ${result.restoredCount} data baru dipulihkan, ${result.updatedCount} diperbarui.`,
          'success'
        );
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Proses restore gagal dijalankan.',
        'error'
      );
    } finally {
      setRestoring(false);
      setRestoreProgress(null);
    }
  };

  if (!isAdmin) {
    return (
      <div className="rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 p-6 flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <h3 className="font-display font-bold text-sm text-amber-950 dark:text-amber-200">
            Akses Khusus Administrator
          </h3>
          <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
            Fitur Backup &amp; Restore Data Sekolah hanya dapat diakses oleh akun Admin lembaga.
          </p>
        </div>
      </div>
    );
  }

  const backupPct =
    backupProgress && backupProgress.total > 0
      ? Math.min(100, Math.round((backupProgress.done / backupProgress.total) * 100))
      : 0;

  const restorePct =
    restoreProgress && restoreProgress.total > 0
      ? Math.min(100, Math.round((restoreProgress.done / restoreProgress.total) * 100))
      : 0;

  return (
    <div className="space-y-6">
      {/* Top 4-Cell Summary Strip */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="p-4 sm:p-5 space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Backup Terakhir
          </p>
          <p className="font-display font-bold text-base text-slate-900 dark:text-white tabular-nums truncate">
            {latestBackupLog ? formatDateTimeId(latestBackupLog.createdAt) : 'Belum Pernah'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
            {latestBackupLog
              ? `${getActionLabel(latestBackupLog.action)} · ${latestBackupLog.totalDocuments.toLocaleString('id-ID')} dok`
              : 'Disarankan rutin backup sebelum hapus data'}
          </p>
        </div>

        <div className="p-4 sm:p-5 space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Data Utama Aktif
          </p>
          <p className="font-display font-bold text-base text-slate-900 dark:text-white tabular-nums">
            {liveMainRecordsCount.toLocaleString('id-ID')} rekaman
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
            {students.length} murid · {teachers.length} guru · {classes.length} kelas · {exams.length} ujian
          </p>
        </div>

        <div className="p-4 sm:p-5 space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Snapshot Lokal Perangkat
          </p>
          <p className="font-display font-bold text-base text-slate-900 dark:text-white tabular-nums">
            {localSnapshots.length} / 5 tersimpan
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
            Titik pemulihan cepat di peramban ini
          </p>
        </div>

        <div className="p-4 sm:p-5 space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Portal Lembaga Terisolasi
          </p>
          <p className="font-display font-bold text-base text-emerald-700 dark:text-emerald-400 truncate">
            {schoolSettings.schoolName || institutionConfig.name}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
            NPSN {schoolSettings.npsn || '-'} · TA {schoolSettings.academicYear}
          </p>
        </div>
      </div>

      {/* Main 2-Column Workspace: Create Backup (Left) + Inspect & Restore (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Buat Backup Data Sekolah */}
        <section className="xl:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-5">
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <DatabaseBackup className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
                  Buat Cadangan (Backup)
                </h3>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Arsipkan seluruh data sekolah ke berkas JSON bersegel SHA-256 atau simpan sebagai
                snapshot pemulihan cepat di perangkat ini.
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Kategori Data yang Dicadangkan ({selectedBackupGroups.length}/{BACKUP_GROUPS.length})
              </span>
              <div className="flex items-center gap-3 text-xs">
                <button
                  type="button"
                  disabled={Boolean(backupRunning)}
                  onClick={() => setSelectedBackupGroups(ALL_GROUP_IDS)}
                  className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline disabled:opacity-50 whitespace-nowrap"
                >
                  Pilih Semua
                </button>
                <button
                  type="button"
                  disabled={Boolean(backupRunning)}
                  onClick={() => setSelectedBackupGroups([])}
                  className="font-medium text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 disabled:opacity-50 whitespace-nowrap"
                >
                  Kosongkan
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
              {BACKUP_GROUPS.map((group) => {
                const checked = selectedBackupGroups.includes(group.id);
                return (
                  <label
                    key={group.id}
                    className={`flex items-start gap-3 p-3 cursor-pointer transition-colors ${
                      checked
                        ? 'bg-emerald-50/40 dark:bg-emerald-950/20'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={Boolean(backupRunning)}
                      onChange={() => toggleBackupGroup(group.id)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 dark:text-white">
                          {group.label}
                        </span>
                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                          {group.collections.length} koleksi
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                        {group.description}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          {backupProgress && (
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-700 dark:text-slate-300 font-medium truncate pr-2">
                  {backupProgress.phaseLabel}
                </span>
                <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums shrink-0">
                  {backupPct}%
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-emerald-600 transition-all duration-200"
                  style={{ width: `${backupPct}%` }}
                />
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <button
              type="button"
              disabled={Boolean(backupRunning) || restoring || selectedBackupGroups.length === 0}
              onClick={() => void handleRunBackup('download')}
              className="flex-1 min-h-[44px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              {backupRunning === 'download' ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <Download className="w-4 h-4 shrink-0" />
              )}
              <span>
                {backupRunning === 'download' ? 'Menyiapkan File...' : 'Unduh File Backup (.json)'}
              </span>
            </button>

            <button
              type="button"
              disabled={Boolean(backupRunning) || restoring || selectedBackupGroups.length === 0}
              onClick={() => void handleRunBackup('snapshot')}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              {backupRunning === 'snapshot' ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <HardDrive className="w-4 h-4 shrink-0" />
              )}
              <span>Simpan Snapshot Lokal</span>
            </button>
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed pt-1 border-t border-slate-100 dark:border-slate-800">
            Tips keamanan: Simpan berkas <span className="font-mono">.json</span> hasil unduhan di
            Google Drive resmi lembaga atau flashdisk setiap akhir pekan dan sebelum melakukan
            penghapusan atau pembaruan data massal.
          </p>
        </section>

        {/* Right: Restore Data Sekolah */}
        <section className="xl:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <RotateCcw className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
                  Pulihkan Data (Restore)
                </h3>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Unggah file backup <span className="font-mono">.json</span> atau pilih snapshot
                lokal di bawah untuk membandingkan data hilang sebelum memulihkan ke database.
              </p>
            </div>
            {preview && !restoring && (
              <button
                type="button"
                onClick={() => {
                  setPreview(null);
                  setRestoreResult(null);
                  setInspectError(null);
                  setConfirmChecked(false);
                }}
                className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <X className="w-3.5 h-3.5" />
                <span>Ganti File</span>
              </button>
            )}
          </div>

          {/* File Dropzone (shown when no preview loaded) */}
          {!preview && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={handleDropFile}
              className={`rounded-xl border-2 border-dashed p-8 text-center transition-colors ${
                dragOver
                  ? 'border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/30'
                  : 'border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/30'
              }`}
            >
              {inspecting ? (
                <div className="flex flex-col items-center gap-3 py-4">
                  <Loader2 className="w-7 h-7 text-emerald-600 animate-spin" />
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-slate-800 dark:text-white">
                      Memverifikasi &amp; Membandingkan Data Server...
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Memeriksa integritas SHA-256, kecocokan lembaga, dan jumlah data yang hilang.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-3">
                  <div className="w-12 h-12 rounded-xl bg-emerald-100/80 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
                    <FileJson className="w-6 h-6" />
                  </div>
                  <div className="space-y-1 max-w-md">
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      Tarik file backup (.json) ke sini atau pilih dari perangkat
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Maksimal 40 MB. File akan diperiksa dan dibandingkan terlebih dahulu tanpa
                      mengubah database sebelum Anda mengonfirmasi.
                    </p>
                  </div>
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="min-h-[42px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                    >
                      <Upload className="w-4 h-4" />
                      <span>Pilih File Backup (.json)</span>
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".json,application/json"
                      onChange={handleFileInputChange}
                      className="hidden"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {inspectError && (
            <div className="rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50/70 dark:bg-rose-950/30 p-4 flex items-start gap-3">
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <p className="text-xs text-rose-800 dark:text-rose-200 leading-relaxed">
                {inspectError}
              </p>
            </div>
          )}

          {/* Loaded Preview & Comparison */}
          {preview && (
            <div className="space-y-4">
              {/* File Verification Summary */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileJson className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                    <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                      {preview.fileName}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap">
                    {preview.checksumValid && preview.institutionMatches ? (
                      <>
                        <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        <span className="text-emerald-700 dark:text-emerald-400">
                          Integritas SHA-256 &amp; Lembaga Cocok
                        </span>
                      </>
                    ) : (
                      <>
                        <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                        <span className="text-rose-700 dark:text-rose-400">
                          Verifikasi Tidak Lolos
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <p className="text-[11px] text-slate-600 dark:text-slate-400 tabular-nums leading-relaxed">
                  {preview.pkg.schoolName} · Dibuat {formatDateTimeId(preview.pkg.createdAt)} oleh{' '}
                  {preview.pkg.createdByName} · {formatBytes(preview.sizeBytes)} ·{' '}
                  {preview.totalBackupDocs.toLocaleString('id-ID')} dokumen di backup ·{' '}
                  <span className="font-semibold text-amber-700 dark:text-amber-400">
                    {preview.totalMissingDocs.toLocaleString('id-ID')} belum ada di server
                  </span>
                </p>
              </div>

              {/* Blocking Validation Errors */}
              {(!preview.institutionMatches || !preview.checksumValid) && (
                <div className="rounded-xl border border-rose-200 dark:border-rose-800/80 bg-rose-50/80 dark:bg-rose-950/35 p-4 space-y-1.5">
                  {!preview.institutionMatches && (
                    <p className="text-xs font-semibold text-rose-800 dark:text-rose-200">
                      Portal lembaga tidak cocok: file ini milik{' '}
                      <span className="underline">{preview.pkg.schoolName}</span>, sedangkan Anda
                      sedang membuka portal{' '}
                      <span className="underline">{institutionConfig.name}</span>. Restore lintas
                      lembaga diblokir otomatis demi menjaga isolasi data.
                    </p>
                  )}
                  {!preview.checksumValid && (
                    <p className="text-xs font-semibold text-rose-800 dark:text-rose-200">
                      Checksum SHA-256 tidak cocok. Berkas mungkin rusak saat diunduh atau sudah
                      dimodifikasi secara manual, sehingga tidak dapat dipulihkan.
                    </p>
                  )}
                </div>
              )}

              {/* Comparison Table per Category */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/60 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        <th className="py-2.5 pl-3 pr-2 w-9">Pilih</th>
                        <th className="py-2.5 px-2">Kategori Data</th>
                        <th className="py-2.5 px-2 text-right whitespace-nowrap">Backup</th>
                        <th className="py-2.5 px-2 text-right whitespace-nowrap">Server</th>
                        <th className="py-2.5 pl-2 pr-3 text-right whitespace-nowrap">
                          Hilang / Baru
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {preview.groupStats.map((g) => {
                        const checked = selectedRestoreGroups.includes(g.groupId);
                        const isExpanded = expandedGroupId === g.groupId;
                        return (
                          <React.Fragment key={g.groupId}>
                            <tr
                              className={
                                checked
                                  ? 'bg-emerald-50/30 dark:bg-emerald-950/15'
                                  : 'bg-white dark:bg-slate-900'
                              }
                            >
                              <td className="py-2.5 pl-3 pr-2 align-middle">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={restoring || g.backupCount === 0}
                                  onChange={() => toggleRestoreGroup(g.groupId)}
                                  className="h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600 disabled:opacity-40"
                                />
                              </td>
                              <td className="py-2.5 px-2 align-middle">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedGroupId((prev) =>
                                      prev === g.groupId ? null : g.groupId
                                    )
                                  }
                                  className="text-left inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white hover:text-emerald-700 dark:hover:text-emerald-400"
                                >
                                  <span>{g.label}</span>
                                  {isExpanded ? (
                                    <ChevronUp className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                  ) : (
                                    <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                  )}
                                </button>
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                {g.backupCount.toLocaleString('id-ID')}
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                {g.liveCount.toLocaleString('id-ID')}
                              </td>
                              <td className="py-2.5 pl-2 pr-3 text-right font-mono font-bold tabular-nums">
                                <span
                                  className={
                                    g.missingInLiveCount > 0
                                      ? 'text-amber-700 dark:text-amber-400'
                                      : 'text-slate-400 dark:text-slate-500'
                                  }
                                >
                                  {g.missingInLiveCount > 0
                                    ? `+${g.missingInLiveCount.toLocaleString('id-ID')}`
                                    : '0'}
                                </span>
                              </td>
                            </tr>
                            {isExpanded && (
                              <tr className="bg-slate-50/70 dark:bg-slate-800/35">
                                <td colSpan={5} className="px-4 py-2.5">
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-[11px]">
                                    {g.collections.map((c) => (
                                      <div
                                        key={c.name}
                                        className="flex items-center justify-between gap-2 py-0.5 text-slate-600 dark:text-slate-300"
                                      >
                                        <span className="truncate">{c.label}</span>
                                        <span className="font-mono tabular-nums whitespace-nowrap text-slate-500 dark:text-slate-400">
                                          {c.backupCount} bkp · {c.liveCount} srv
                                          {c.missingInLiveCount > 0 && (
                                            <span className="text-amber-700 dark:text-amber-400 font-semibold">
                                              {' '}
                                              (+{c.missingInLiveCount})
                                            </span>
                                          )}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Restore Mode Selector */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label
                  className={`rounded-xl border p-3.5 cursor-pointer transition-colors ${
                    restoreMode === 'missing_only'
                      ? 'border-emerald-600 bg-emerald-50/50 dark:bg-emerald-950/25'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <input
                      type="radio"
                      name="restoreMode"
                      value="missing_only"
                      checked={restoreMode === 'missing_only'}
                      disabled={restoring}
                      onChange={() => setRestoreMode('missing_only')}
                      className="mt-0.5 text-emerald-700 focus:ring-emerald-600"
                    />
                    <div className="space-y-0.5">
                      <p className="text-xs font-bold text-slate-900 dark:text-white">
                        Pulihkan Data Hilang Saja (Aman)
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                        Hanya mengembalikan{' '}
                        <span className="font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                          {selectedRestoreSummary.missingDocs.toLocaleString('id-ID')} dokumen
                        </span>{' '}
                        yang terhapus/belum ada. Data terbaru di server tidak ditimpa.
                      </p>
                    </div>
                  </div>
                </label>

                <label
                  className={`rounded-xl border p-3.5 cursor-pointer transition-colors ${
                    restoreMode === 'overwrite_all'
                      ? 'border-amber-500 bg-amber-50/50 dark:bg-amber-950/25'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <input
                      type="radio"
                      name="restoreMode"
                      value="overwrite_all"
                      checked={restoreMode === 'overwrite_all'}
                      disabled={restoring}
                      onChange={() => setRestoreMode('overwrite_all')}
                      className="mt-0.5 text-amber-600 focus:ring-amber-500"
                    />
                    <div className="space-y-0.5">
                      <p className="text-xs font-bold text-slate-900 dark:text-white">
                        Timpa &amp; Kembalikan Penuh
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                        Menulis ulang hingga{' '}
                        <span className="font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                          {selectedRestoreSummary.backupDocs.toLocaleString('id-ID')} dokumen
                        </span>{' '}
                        ke kondisi persis seperti saat backup dibuat.
                      </p>
                    </div>
                  </div>
                </label>
              </div>

              {/* Admin Self-Lockout Guard & Confirmation */}
              <div className="space-y-3 pt-1">
                <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmChecked}
                    disabled={restoring || !preview.checksumValid || !preview.institutionMatches}
                    onChange={(e) => setConfirmChecked(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600 disabled:opacity-40"
                  />
                  <span className="leading-relaxed">
                    Saya memastikan akan memulihkan data untuk{' '}
                    <strong className="text-slate-900 dark:text-white">
                      {schoolSettings.schoolName || institutionConfig.name}
                    </strong>
                    . Akun Admin aktif (<span className="font-mono">@{adminUsername || 'admin'}</span>
                    ) dilindungi otomatis agar tidak terkunci.
                  </span>
                </label>

                {restoreProgress && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-700 dark:text-slate-300 font-medium truncate pr-2">
                        {restoreProgress.phaseLabel}
                      </span>
                      <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums shrink-0">
                        {restorePct}%
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-emerald-600 transition-all duration-200"
                        style={{ width: `${restorePct}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2.5">
                  <button
                    type="button"
                    disabled={!canExecuteRestore}
                    onClick={() => void handleExecuteRestore()}
                    className={`min-h-[44px] px-5 rounded-xl text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-45 whitespace-nowrap ${
                      restoreMode === 'overwrite_all'
                        ? 'bg-amber-600 hover:bg-amber-700'
                        : 'bg-emerald-700 hover:bg-emerald-800'
                    }`}
                  >
                    {restoring ? (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    ) : (
                      <RotateCcw className="w-4 h-4 shrink-0" />
                    )}
                    <span>
                      {restoring
                        ? 'Memulihkan Data...'
                        : restoreMode === 'overwrite_all'
                          ? 'Jalankan Restore Timpa Penuh'
                          : 'Pulihkan Data yang Hilang Sekarang'}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Restore Result Report */}
          {restoreResult && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/50 dark:bg-emerald-950/20 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <span className="text-xs sm:text-sm font-bold text-emerald-950 dark:text-emerald-200">
                    Ringkasan Hasil Pemulihan Data
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowResultBreakdown((v) => !v)}
                  className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap"
                >
                  {showResultBreakdown ? 'Sembunyikan Rincian' : 'Lihat Rincian per Koleksi'}
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums">
                <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-2">
                  <p className="text-[11px] text-slate-500">Dipulihkan Baru</p>
                  <p className="font-mono font-bold text-sm text-emerald-700 dark:text-emerald-400">
                    {restoreResult.restoredCount.toLocaleString('id-ID')}
                  </p>
                </div>
                <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-2">
                  <p className="text-[11px] text-slate-500">Diperbarui</p>
                  <p className="font-mono font-bold text-sm text-sky-700 dark:text-sky-400">
                    {restoreResult.updatedCount.toLocaleString('id-ID')}
                  </p>
                </div>
                <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-2">
                  <p className="text-[11px] text-slate-500">Dilewati (Aman)</p>
                  <p className="font-mono font-bold text-sm text-slate-700 dark:text-slate-300">
                    {restoreResult.skippedCount.toLocaleString('id-ID')}
                  </p>
                </div>
                <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-2">
                  <p className="text-[11px] text-slate-500">Gagal</p>
                  <p
                    className={`font-mono font-bold text-sm ${
                      restoreResult.failedCount > 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-500'
                    }`}
                  >
                    {restoreResult.failedCount.toLocaleString('id-ID')}
                  </p>
                </div>
              </div>

              {showResultBreakdown && (
                <div className="space-y-2 pt-1">
                  <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 text-[11px]">
                    {restoreResult.perCollection.map((row) => (
                      <div
                        key={row.collection}
                        className="flex items-center justify-between gap-2 px-3 py-1.5"
                      >
                        <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                          {row.label}
                        </span>
                        <span className="font-mono tabular-nums text-slate-500 whitespace-nowrap">
                          +{row.created} baru · {row.updated} ubah · {row.skipped} lewat
                          {row.failed > 0 && (
                            <span className="text-rose-600 dark:text-rose-400 font-semibold">
                              {' '}
                              · {row.failed} gagal
                            </span>
                          )}
                        </span>
                      </div>
                    ))}
                  </div>

                  {restoreResult.failures.length > 0 && (
                    <div className="max-h-36 overflow-y-auto rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/30 p-3 space-y-1 text-[11px] text-rose-800 dark:text-rose-200">
                      <p className="font-bold">Rincian Dokumen yang Gagal Ditulis:</p>
                      {restoreResult.failures.slice(0, 20).map((f, idx) => (
                        <p key={`${f.collection}-${f.docId}-${idx}`} className="font-mono truncate">
                          [{f.collection}] {f.docId}: {f.reason}
                        </p>
                      ))}
                      {restoreResult.failures.length > 20 && (
                        <p className="italic">
                          ...dan {restoreResult.failures.length - 20} kendala lainnya.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Bottom 2-Column Grid: Local Snapshots (Left) & Cloud Audit Log (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Left: Local Snapshot Vault */}
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2 min-w-0">
              <Archive className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <h3 className="font-display font-bold text-sm sm:text-base text-slate-900 dark:text-white truncate">
                  Snapshot Pemulihan Cepat (Lokal)
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Menyimpan hingga 5 titik pemulihan terakhir langsung di peramban ini.
                </p>
              </div>
            </div>
          </div>

          {loadingSnapshots ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Memuat snapshot lokal...</span>
            </div>
          ) : localSnapshots.length === 0 ? (
            <div className="py-8 text-center space-y-1">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Belum ada snapshot lokal tersimpan
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Klik &ldquo;Simpan Snapshot Lokal&rdquo; di panel kiri untuk membuat titik pemulihan
                instan.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {localSnapshots.map((snap) => (
                <div
                  key={snap.id}
                  className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {snap.fileName}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {formatDateTimeId(snap.createdAt)} · {snap.totalDocuments.toLocaleString('id-ID')}{' '}
                      dok · {formatBytes(snap.sizeBytes)}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={inspecting || restoring}
                      onClick={() => void handleInspectLocalSnapshot(snap.id)}
                      className="min-h-[36px] px-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300 text-xs font-semibold whitespace-nowrap transition-colors disabled:opacity-50"
                    >
                      Pratinjau &amp; Restore
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadLocalSnapshot(snap.id)}
                      title="Unduh file JSON"
                      className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>

                    {confirmDeleteSnapshotId === snap.id ? (
                      <button
                        type="button"
                        onClick={() => void handleDeleteLocalSnapshot(snap.id)}
                        className="min-h-[36px] px-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold whitespace-nowrap"
                      >
                        Yakin Hapus?
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteSnapshotId(snap.id)}
                        title="Hapus snapshot"
                        className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Right: Cloud Backup & Restore Audit Log */}
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2 min-w-0">
              <History className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <h3 className="font-display font-bold text-sm sm:text-base text-slate-900 dark:text-white truncate">
                  Riwayat Aktivitas Backup &amp; Restore
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Catatan audit permanen tersimpan di database lembaga.
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={loadingLogs}
              onClick={() => void loadSnapshotsAndLogs()}
              className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingLogs ? 'animate-spin' : ''}`} />
              <span>Muat Ulang</span>
            </button>
          </div>

          {loadingLogs ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Memuat riwayat audit...</span>
            </div>
          ) : historyLogs.length === 0 ? (
            <div className="py-8 text-center space-y-1">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Belum ada catatan aktivitas backup atau restore
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Setiap unduhan backup, snapshot lokal, dan pemulihan akan tercatat otomatis di sini.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[360px] overflow-y-auto pr-1">
              {historyLogs.map((log) => {
                const isRestore =
                  log.action === 'restore_missing' || log.action === 'restore_overwrite';
                return (
                  <div
                    key={log.id}
                    className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <span
                          className={`font-bold ${
                            isRestore
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {getActionLabel(log.action)}
                        </span>
                        <span className="text-slate-300 dark:text-slate-700">·</span>
                        <span className="text-slate-600 dark:text-slate-300 font-medium truncate">
                          {log.actorName}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {log.summaryNote || log.fileName}
                      </p>
                      <p className="text-[11px] text-slate-400 dark:text-slate-500 inline-flex items-center gap-1 tabular-nums">
                        <Clock className="w-3 h-3 shrink-0" />
                        <span>{formatDateTimeId(log.createdAt)}</span>
                        <span>·</span>
                        <span>{log.totalDocuments.toLocaleString('id-ID')} dok</span>
                      </p>
                    </div>

                    <div className="shrink-0">
                      {confirmDeleteLogId === log.id ? (
                        <button
                          type="button"
                          onClick={() => void handleDeleteHistoryLog(log.id)}
                          className="min-h-[32px] px-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold whitespace-nowrap"
                        >
                          Hapus
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteLogId(log.id)}
                          title="Hapus catatan riwayat"
                          className="min-h-[32px] min-w-[32px] rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
