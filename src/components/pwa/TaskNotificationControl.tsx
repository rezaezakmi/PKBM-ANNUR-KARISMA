import React, { useEffect, useState } from 'react';
import { BellOff, BellRing, CheckCircle2, Send, ShieldAlert, Smartphone, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import {
  disableTaskNotifications,
  getTaskNotificationPref,
  getTaskNotificationSupport,
  requestAndEnableTaskNotifications,
  sendTestTaskNotification,
  TASK_NOTIF_PREF_CHANGED_EVENT,
  TaskNotificationSupportInfo,
} from '../../utils/taskPushNotifications';

interface TaskNotificationControlProps {
  variant: 'dropdown' | 'banner';
  taskIds?: string[];
}

const DISMISS_BANNER_KEY_PREFIX = 'siakad_dismiss_task_push_banner_v1_';

export const TaskNotificationControl: React.FC<TaskNotificationControlProps> = ({
  variant,
  taskIds,
}) => {
  const { firebaseUser, profile, effectiveRole, institutionId, institutionConfig } = useAuth();
  const { tasks, schoolSettings } = useData();
  const { showToast } = useToast();

  const userUid = firebaseUser?.uid || profile?.uid || '';
  const schoolName = schoolSettings.schoolName || institutionConfig.shortName || 'SIAKAD PKBM';
  const currentTaskIds = taskIds ?? tasks.map((t) => t.id);

  const [support, setSupport] = useState<TaskNotificationSupportInfo>(() =>
    getTaskNotificationSupport()
  );
  const [prefEnabled, setPrefEnabled] = useState<boolean>(() => getTaskNotificationPref(userUid));
  const [busy, setBusy] = useState(false);
  const [dismissed, setDismissed] = useState<boolean>(() => {
    if (!userUid || typeof window === 'undefined') return false;
    try {
      return localStorage.getItem(`${DISMISS_BANNER_KEY_PREFIX}${userUid}`) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    setSupport(getTaskNotificationSupport());
    setPrefEnabled(getTaskNotificationPref(userUid));
  }, [userUid]);

  useEffect(() => {
    const syncState = () => {
      setSupport(getTaskNotificationSupport());
      setPrefEnabled(getTaskNotificationPref(userUid));
    };
    window.addEventListener(TASK_NOTIF_PREF_CHANGED_EVENT, syncState);
    window.addEventListener('focus', syncState);
    return () => {
      window.removeEventListener(TASK_NOTIF_PREF_CHANGED_EVENT, syncState);
      window.removeEventListener('focus', syncState);
    };
  }, [userUid]);

  // Fitur pengingat tugas lokal ditujukan khusus untuk akun murid/warga belajar
  if (effectiveRole !== 'murid' || !userUid) {
    return null;
  }

  const isActive = support.supported && support.permission === 'granted' && prefEnabled;

  const handleEnable = async () => {
    setBusy(true);
    try {
      const res = await requestAndEnableTaskNotifications({
        userUid,
        institutionId,
        role: effectiveRole,
        schoolName,
        currentTaskIds,
      });
      setSupport(getTaskNotificationSupport());
      setPrefEnabled(getTaskNotificationPref(userUid));
      showToast(res.message, res.ok ? 'success' : 'warning');
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async () => {
    setBusy(true);
    try {
      await disableTaskNotifications({
        userUid,
        institutionId,
        role: effectiveRole,
        schoolName,
      });
      setPrefEnabled(false);
      showToast('Notifikasi push lokal tugas baru dinonaktifkan.', 'info');
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async () => {
    setBusy(true);
    try {
      const ok = await sendTestTaskNotification(schoolName);
      showToast(
        ok
          ? 'Notifikasi uji coba dikirim! Periksa bilah notifikasi perangkatmu.'
          : 'Notifikasi belum dapat ditampilkan. Pastikan izin notifikasi browser aktif.',
        ok ? 'success' : 'warning'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDismissBanner = () => {
    setDismissed(true);
    try {
      localStorage.setItem(`${DISMISS_BANNER_KEY_PREFIX}${userUid}`, '1');
    } catch {
      // Ignore
    }
  };

  if (variant === 'dropdown') {
    return (
      <div className="mb-3 rounded-xl border border-emerald-950/10 dark:border-white/10 bg-emerald-50/70 dark:bg-emerald-950/30 p-3">
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-start gap-2 min-w-0">
            <div
              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                isActive
                  ? 'bg-emerald-600 text-white'
                  : support.permission === 'denied'
                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                    : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
              }`}
            >
              {isActive ? (
                <BellRing className="w-4 h-4" />
              ) : support.permission === 'denied' ? (
                <ShieldAlert className="w-4 h-4" />
              ) : (
                <BellOff className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900 dark:text-white leading-tight">
                Notifikasi Push Tugas Baru
              </p>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 leading-snug">
                {isActive
                  ? 'Aktif · Pengingat tugas baru muncul otomatis meski di latar belakang.'
                  : support.requiresIOSInstall
                    ? 'Pasang ke Layar Utama (PWA) agar notifikasi aktif di iPhone/iPad.'
                    : support.permission === 'denied'
                      ? 'Izin diblokir browser. Buka pengaturan situs untuk mengizinkan.'
                      : 'Aktifkan agar langsung dapat pengingat saat guru menambah tugas.'}
              </p>
            </div>
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          {isActive ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={handleTest}
                className="min-h-[32px] px-2.5 rounded-lg bg-white dark:bg-slate-800 border border-emerald-700/20 text-[11px] font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-slate-700 inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
              >
                <Send className="w-3 h-3" />
                <span>Uji Notifikasi</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleDisable}
                className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
              >
                Nonaktifkan
              </button>
            </>
          ) : support.supported && support.permission !== 'denied' ? (
            <button
              type="button"
              disabled={busy}
              onClick={handleEnable}
              className="min-h-[34px] px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <BellRing className="w-3.5 h-3.5" />
              <span>{busy ? 'Memproses...' : 'Aktifkan Notifikasi Tugas'}</span>
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  // Banner variant inside StudentTasksView
  if (isActive) {
    return (
      <div className="rounded-2xl border border-emerald-200/80 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/25 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-bold text-emerald-950 dark:text-emerald-100">
              Pengingat Push Tugas Baru Aktif
            </p>
            <p className="text-[11px] sm:text-xs text-emerald-800/80 dark:text-emerald-300/80">
              Notifikasi perangkat akan langsung berbunyi saat guru menambahkan tugas baru, termasuk di latar belakang.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={busy}
            onClick={handleTest}
            className="min-h-[36px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-xs font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/60 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Uji Notifikasi</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleDisable}
            className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-slate-900 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
          >
            Matikan
          </button>
        </div>
      </div>
    );
  }

  if (dismissed || (!support.supported && !support.requiresIOSInstall)) {
    return null;
  }

  return (
    <div className="rounded-2xl border border-amber-300/70 dark:border-amber-800/60 bg-gradient-to-r from-amber-50 via-white to-emerald-50/70 dark:from-amber-950/30 dark:via-slate-900 dark:to-emerald-950/20 p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-start gap-3 min-w-0">
        <div className="w-10 h-10 rounded-xl bg-amber-500/15 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
          {support.requiresIOSInstall ? (
            <Smartphone className="w-5 h-5" />
          ) : support.permission === 'denied' ? (
            <ShieldAlert className="w-5 h-5 text-rose-600 dark:text-rose-400" />
          ) : (
            <BellRing className="w-5 h-5" />
          )}
        </div>
        <div className="min-w-0">
          <p className="text-sm font-bold text-slate-900 dark:text-white">
            {support.requiresIOSInstall
              ? 'Pasang Aplikasi untuk Notifikasi Tugas di iPhone/iPad'
              : support.permission === 'denied'
                ? 'Izin Notifikasi Tugas Sedang Diblokir Browser'
                : 'Aktifkan Notifikasi Push Tugas Baru'}
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
            {support.requiresIOSInstall
              ? 'Ketuk tombol Bagikan (Share) lalu pilih "Tambah ke Layar Utama" agar pengingat tugas baru bisa muncul di perangkatmu.'
              : support.permission === 'denied'
                ? 'Izinkan notifikasi melalui ikon gembok di bilah alamat browser agar kamu tidak ketinggalan tugas baru dari guru.'
                : 'Dapatkan pengingat langsung di HP atau laptop begitu guru membagikan tugas baru — tetap bekerja meski aplikasi di latar belakang.'}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0 sm:ml-2">
        {support.supported && support.permission !== 'denied' && (
          <button
            type="button"
            disabled={busy}
            onClick={handleEnable}
            className="min-h-[40px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shadow-sm inline-flex items-center gap-2 transition-colors disabled:opacity-50"
          >
            <BellRing className="w-4 h-4" />
            <span>{busy ? 'Mengaktifkan...' : 'Aktifkan Notifikasi'}</span>
          </button>
        )}
        <button
          type="button"
          onClick={handleDismissBanner}
          aria-label="Tutup banner pengingat notifikasi"
          className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 flex items-center justify-center transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
