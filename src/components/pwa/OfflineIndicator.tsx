import React, { useEffect, useRef } from 'react';
import { CloudUpload, RefreshCw, WifiOff } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  const {
    pendingOfflineSyncCount,
    isBackgroundSyncing,
    lastOfflineSyncError,
    syncOfflineQueueNow,
  } = useData();
  const { showToast } = useToast();

  const prevPendingCountRef = useRef<number>(pendingOfflineSyncCount);
  const prevWasOfflineRef = useRef<boolean>(!isOnline);

  useEffect(() => {
    const prevCount = prevPendingCountRef.current;
    // Notify learner clearly when a new change is queued while offline
    if (!isOnline && pendingOfflineSyncCount > prevCount) {
      showToast(
        'Tersimpan untuk Sinkronisasi Otomatis',
        'info',
        'Perubahan Anda disimpan lokal dan akan otomatis diunggah ke Firestore saat koneksi internet kembali stabil.'
      );
    }

    // Notify when background sync finishes uploading all pending changes
    if (isOnline && prevCount > 0 && pendingOfflineSyncCount === 0 && !isBackgroundSyncing) {
      showToast(
        'Sinkronisasi Latar Belakang Selesai',
        'success',
        `${prevCount} perubahan offline berhasil diunggah ke Firestore.`
      );
    }

    prevPendingCountRef.current = pendingOfflineSyncCount;
  }, [isOnline, pendingOfflineSyncCount, isBackgroundSyncing, showToast]);

  useEffect(() => {
    // Reconnected notification when there were no queued mutations
    if (prevWasOfflineRef.current && isOnline && pendingOfflineSyncCount === 0 && !isBackgroundSyncing) {
      showToast('Koneksi Internet Kembali Stabil', 'success', 'Aplikasi kembali terhubung ke Firestore.');
    }
    prevWasOfflineRef.current = !isOnline;
  }, [isOnline, pendingOfflineSyncCount, isBackgroundSyncing, showToast]);

  useEffect(() => {
    if (lastOfflineSyncError) {
      showToast('Sebagian Sinkronisasi Tertunda', 'warning', lastOfflineSyncError);
    }
  }, [lastOfflineSyncError, showToast]);

  const showBanner = !isOnline || isBackgroundSyncing || pendingOfflineSyncCount > 0;

  return (
    <AnimatePresence>
      {showBanner && (
        <motion.div
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 20 }}
          className={`no-print fixed bottom-20 md:bottom-4 left-4 right-4 sm:right-auto z-[110] inline-flex items-center gap-2.5 rounded-xl border px-4 py-2.5 text-xs font-semibold text-white shadow-xl ${
            !isOnline
              ? 'border-amber-500/40 bg-amber-600'
              : isBackgroundSyncing
                ? 'border-emerald-500/40 bg-emerald-700'
                : 'border-teal-500/40 bg-teal-700'
          }`}
        >
          {!isOnline ? (
            <>
              <WifiOff className="w-4 h-4 shrink-0" />
              <span>
                {pendingOfflineSyncCount > 0
                  ? `Mode Offline — ${pendingOfflineSyncCount} perubahan tersimpan lokal & otomatis sinkron saat sinyal stabil.`
                  : 'Mode Offline — Perubahan warga belajar akan otomatis disimpan lokal dan disinkronkan saat online.'}
              </span>
            </>
          ) : isBackgroundSyncing ? (
            <>
              <RefreshCw className="w-4 h-4 shrink-0 animate-spin" />
              <span>
                Menyinkronkan {pendingOfflineSyncCount > 0 ? `${pendingOfflineSyncCount} ` : ''}
                perubahan offline ke Firestore...
              </span>
            </>
          ) : (
            <>
              <CloudUpload className="w-4 h-4 shrink-0" />
              <span>{pendingOfflineSyncCount} perubahan offline menunggu sinkronisasi.</span>
              <button
                type="button"
                onClick={() => void syncOfflineQueueNow()}
                className="ml-1 rounded-lg bg-white/20 hover:bg-white/30 px-2.5 py-1 text-[11px] font-bold text-white transition-colors"
              >
                Sinkronkan
              </button>
            </>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
