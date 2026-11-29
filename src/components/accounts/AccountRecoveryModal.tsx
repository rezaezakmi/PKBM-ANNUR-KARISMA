import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  FileText,
  GraduationCap,
  KeyRound,
  Loader2,
  Printer,
  RotateCcw,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { isValidUsernameFormat, normalizeUsername } from '../../lib/firebase';
import {
  isDemoAccountRecord,
  isDemoClassRecord,
  isDemoSubjectRecord,
} from '../../lib/institution';
import {
  createManagedAccount,
  repairAllAccountLoginsAndLinks,
} from '../../services/accountService';
import { SessionIssuedCredential, UserProfile } from '../../types/siakad';

interface AccountRecoveryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onIssuedCredentials: (creds: SessionIssuedCredential[]) => void;
  onOpenBulkStudents: () => void;
  onPrintBatch: (uids: string[]) => void;
}

function buildTeacherUsername(fullName: string, used: Set<string>): string {
  const withoutTitle = fullName.split(',')[0] || fullName;
  const parts = withoutTitle
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const base = parts.length > 0 ? parts.slice(0, 2).join('.').slice(0, 32) : 'guru.pkbm';
  const cleanBase = isValidUsernameFormat(base) ? base : 'guru.pkbm';
  let candidate = cleanBase;
  let counter = 2;
  while (used.has(candidate)) {
    candidate = `${cleanBase.slice(0, 34)}${counter}`;
    counter++;
  }
  used.add(candidate);
  return candidate;
}

export const AccountRecoveryModal: React.FC<AccountRecoveryModalProps> = ({
  isOpen,
  onClose,
  onIssuedCredentials,
  onOpenBulkStudents,
  onPrintBatch,
}) => {
  const { firebaseUser, profile, institutionId, institutionConfig } = useAuth();
  const {
    accounts,
    teachers,
    students,
    subjects,
    classes,
    schoolSettings,
    restoreTeacherExamDraftsAndAccess,
    cleanupDemoAccountsSubjectsAndClasses,
  } = useData();
  const { showToast } = useToast();

  const adminUid = firebaseUser?.uid || profile?.uid || '';
  const [busyStep, setBusyStep] = useState<'none' | 'repair' | 'staff' | 'cleanup' | 'all'>('none');
  const [defaultStaffPassword, setDefaultStaffPassword] = useState('PkbmAnnur2026!');
  const [issuedList, setIssuedList] = useState<SessionIssuedCredential[]>([]);
  const [statusLog, setStatusLog] = useState<string[]>([]);

  const diagnostics = useMemo(() => {
    const nonDemoAccounts = accounts.filter(
      (a) => a.uid === adminUid || !isDemoAccountRecord(a)
    );
    const hasHeadmasterAccount = nonDemoAccounts.some((a) => a.role === 'kepala_pkbm');

    const linkedTeacherIds = new Set(
      nonDemoAccounts
        .filter((a) => a.role === 'guru' && a.linkedEntityId)
        .map((a) => a.linkedEntityId!)
    );
    const linkedTeacherUids = new Set(
      nonDemoAccounts.filter((a) => a.role === 'guru').map((a) => a.uid)
    );
    const linkedTeacherNames = new Set(
      nonDemoAccounts
        .filter((a) => a.role === 'guru')
        .map((a) => a.name.trim().toLowerCase())
    );

    const missingTeachers = teachers.filter(
      (t) =>
        t.status === 'Aktif' &&
        !linkedTeacherIds.has(t.id) &&
        !linkedTeacherUids.has(t.ownerUid) &&
        !linkedTeacherNames.has(t.fullName.trim().toLowerCase())
    );

    const linkedStudentIds = new Set(
      nonDemoAccounts
        .filter((a) => a.role === 'murid' && a.linkedEntityId)
        .map((a) => a.linkedEntityId!)
    );
    const linkedStudentNis = new Set(
      nonDemoAccounts
        .filter((a) => a.role === 'murid' && a.nis)
        .map((a) => a.nis!.trim().toLowerCase())
    );
    const missingStudents = students.filter(
      (s) =>
        !linkedStudentIds.has(s.id) &&
        !(s.nis && linkedStudentNis.has(s.nis.trim().toLowerCase()))
    );

    const demoAccounts = accounts.filter(
      (a) => a.uid !== adminUid && isDemoAccountRecord(a)
    );
    const demoSubjects = subjects.filter((s) => isDemoSubjectRecord(s));
    const demoClasses = classes.filter((c) => isDemoClassRecord(c));

    return {
      hasHeadmasterAccount,
      missingTeachers,
      missingStudents,
      demoAccountsCount: demoAccounts.length,
      demoSubjectsCount: demoSubjects.length,
      demoClassesCount: demoClasses.length,
      totalDemoCount: demoAccounts.length + demoSubjects.length + demoClasses.length,
    };
  }, [accounts, teachers, students, subjects, classes, adminUid]);

  if (!isOpen) return null;

  const appendLog = (line: string) => {
    setStatusLog((prev) => [...prev, line]);
  };

  const runRepairLoginsAndDrafts = async (): Promise<void> => {
    if (!adminUid) return;
    const draftRes = await restoreTeacherExamDraftsAndAccess();
    const repairRes = await repairAllAccountLoginsAndLinks({
      adminUid,
      institutionId,
    });
    appendLog(
      `Perbaikan login selesai: ${repairRes.repairedLookups} akses login diperbaiki, ${draftRes.restoredDrafts} draft ujian guru dipulihkan, ${repairRes.syncedExamDrafts} tautan ujian disinkronkan.`
    );
  };

  const runRestoreStaffAccounts = async (): Promise<SessionIssuedCredential[]> => {
    if (!adminUid) return [];
    const safePwd = defaultStaffPassword.trim();
    if (safePwd.length < 6) {
      throw new Error('Password bawaan minimal 6 karakter.');
    }

    const usedUsernames = new Set(accounts.map((a) => a.username.trim().toLowerCase()));
    const rollingUsers: UserProfile[] = [...accounts];
    const created: SessionIssuedCredential[] = [];

    // 1. Pulihkan akun Kepala PKBM jika belum ada
    if (!diagnostics.hasHeadmasterAccount) {
      const headName =
        schoolSettings.headmasterName?.trim() || 'Kepala PKBM Annur Karisma';
      let headUsername = 'kepala.pkbm';
      let suffix = 2;
      while (usedUsernames.has(headUsername)) {
        headUsername = `kepala.pkbm${suffix}`;
        suffix++;
      }
      usedUsernames.add(headUsername);

      try {
        const cred = await createManagedAccount({
          input: {
            name: headName,
            username: headUsername,
            password: safePwd,
            role: 'kepala_pkbm',
            nip: schoolSettings.headmasterNip || 'KEPALA-PKBM-001',
            classLabel: 'Kepala PKBM',
          },
          adminUid,
          existingUsers: rollingUsers,
          institutionId,
          instantProvision: true,
        });
        created.push(cred);
        rollingUsers.push({
          uid: cred.uid,
          username: cred.username,
          internalEmail: `${cred.username}@${institutionConfig.emailDomain}`,
          name: cred.name,
          role: 'kepala_pkbm',
          status: 'Aktif',
          classLabel: 'Kepala PKBM',
        });
        appendLog(`Akun Kepala PKBM dipulihkan: @${cred.username} (${cred.name})`);
      } catch (err) {
        appendLog(
          `Lewati akun Kepala PKBM: ${err instanceof Error ? err.message : 'Gagal membuat akun'}`
        );
      }
    }

    // 2. Pulihkan akun semua Tutor/Guru yang belum punya akun login
    for (const teacher of diagnostics.missingTeachers) {
      const uname = buildTeacherUsername(teacher.fullName, usedUsernames);
      try {
        const cred = await createManagedAccount({
          input: {
            name: teacher.fullName,
            username: uname,
            password: safePwd,
            role: 'guru',
            linkedEntityId: teacher.id,
            nip: teacher.nip,
            classLabel: teacher.specialization,
          },
          adminUid,
          existingUsers: rollingUsers,
          institutionId,
          instantProvision: true,
        });
        created.push(cred);
        rollingUsers.push({
          uid: cred.uid,
          username: cred.username,
          internalEmail: `${cred.username}@${institutionConfig.emailDomain}`,
          name: cred.name,
          role: 'guru',
          status: 'Aktif',
          linkedEntityId: teacher.id,
          nip: teacher.nip,
          classLabel: teacher.specialization,
        });
        appendLog(`Akun Guru dipulihkan: @${cred.username} (${cred.name})`);
      } catch (err) {
        appendLog(
          `Gagal memulihkan akun ${teacher.fullName}: ${err instanceof Error ? err.message : 'Error'}`
        );
      }
    }

    if (created.length > 0) {
      onIssuedCredentials(created);
      setIssuedList((prev) => [...created, ...prev]);
    }
    return created;
  };

  const runCleanupDemo = async (): Promise<void> => {
    const res = await cleanupDemoAccountsSubjectsAndClasses();
    appendLog(
      `Pembersihan data demo selesai: ${res.deletedAccounts} akun demo, ${res.deletedSubjects} mapel demo, ${res.deletedClasses} rombel demo, ${res.deletedTeachers + res.deletedStudents} master demo dihapus.`
    );
  };

  const handleRunAll = async () => {
    if (!adminUid) return;
    setBusyStep('all');
    setStatusLog([]);
    try {
      await runRestoreStaffAccounts();
      await runRepairLoginsAndDrafts();
      await runCleanupDemo();
      showToast(
        'Pemulihan akun login, draft ujian guru, dan penghapusan data demo selesai!',
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menjalankan pemulihan.', 'error');
    } finally {
      setBusyStep('none');
    }
  };

  const handleOnlyRepair = async () => {
    setBusyStep('repair');
    setStatusLog([]);
    try {
      await runRepairLoginsAndDrafts();
      showToast('Login akun eksisting & tautan draft ujian guru berhasil diperbaiki.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbaiki login.', 'error');
    } finally {
      setBusyStep('none');
    }
  };

  const handleOnlyStaff = async () => {
    setBusyStep('staff');
    setStatusLog([]);
    try {
      const created = await runRestoreStaffAccounts();
      await runRepairLoginsAndDrafts();
      showToast(
        created.length > 0
          ? `${created.length} akun Kepala PKBM & Guru berhasil dipulihkan.`
          : 'Semua akun Kepala PKBM & Guru sudah terdaftar.',
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memulihkan akun staf.', 'error');
    } finally {
      setBusyStep('none');
    }
  };

  const handleOnlyCleanup = async () => {
    setBusyStep('cleanup');
    setStatusLog([]);
    try {
      await runCleanupDemo();
      showToast('Semua akun, mapel, dan rombel demo berhasil dibersihkan.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membersihkan data demo.', 'error');
    } finally {
      setBusyStep('none');
    }
  };

  const handleExportIssuedExcel = () => {
    if (issuedList.length === 0) return;
    const rows = issuedList.map((c, idx) => ({
      No: idx + 1,
      Nama: c.name,
      Peran: c.role === 'kepala_pkbm' ? 'Kepala PKBM' : c.role === 'guru' ? 'Guru / Tutor' : 'Murid',
      Username: c.username,
      Password: c.password,
      Keterangan: c.classLabel || '-',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [{ wch: 5 }, { wch: 28 }, { wch: 15 }, { wch: 22 }, { wch: 20 }, { wch: 30 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Akun Dipulihkan');
    XLSX.writeFile(wb, `rekap-login-dipulihkan-${normalizeUsername(institutionConfig.shortName)}.xlsx`);
  };

  const isBusy = busyStep !== 'none';

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <div className="w-full max-w-3xl rounded-2xl border border-emerald-950/15 dark:border-white/10 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden my-auto">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 bg-emerald-950 text-white">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-emerald-300" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display font-extrabold text-base sm:text-lg truncate">
                Pemulihan Login Akun, Draft Ujian &amp; Hapus Data Demo
              </h3>
              <p className="text-xs text-emerald-200/85 truncate">
                {institutionConfig.name} · Pemulihan non-destruktif + pembersihan akun, mapel &amp; rombel demo
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="min-h-[38px] min-w-[38px] rounded-lg hover:bg-white/10 flex items-center justify-center text-white/80 hover:text-white transition-colors disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5 max-h-[78vh] overflow-y-auto">
          {/* Diagnostic Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-[#FAFAF7] dark:bg-slate-800/60 p-3">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Kepala PKBM</p>
              <p className="mt-1 font-display font-extrabold text-base text-slate-900 dark:text-white">
                {diagnostics.hasHeadmasterAccount ? 'Terdaftar' : 'Belum Ada'}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {diagnostics.hasHeadmasterAccount ? 'Siap login' : 'Siap dipulihkan'}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-[#FAFAF7] dark:bg-slate-800/60 p-3">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Guru Belum Punya Akun</p>
              <p className="mt-1 font-display font-extrabold text-xl text-sky-700 dark:text-sky-400 tabular-nums">
                {diagnostics.missingTeachers.length}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                Dari {teachers.length} tutor resmi
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-[#FAFAF7] dark:bg-slate-800/60 p-3">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Murid Belum Punya Akun</p>
              <p className="mt-1 font-display font-extrabold text-xl text-emerald-700 dark:text-emerald-400 tabular-nums">
                {diagnostics.missingStudents.length}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                Dari {students.length} warga belajar
              </p>
            </div>

            <div className="rounded-xl border border-rose-200 dark:border-rose-900/50 bg-rose-50/70 dark:bg-rose-950/30 p-3">
              <p className="text-[11px] font-semibold text-rose-700 dark:text-rose-300">Data Demo Terdeteksi</p>
              <p className="mt-1 font-display font-extrabold text-xl text-rose-700 dark:text-rose-400 tabular-nums">
                {diagnostics.totalDemoCount}
              </p>
              <p className="text-[11px] text-rose-600/90 dark:text-rose-300/80 tabular-nums">
                {diagnostics.demoAccountsCount} akun · {diagnostics.demoSubjectsCount} mapel · {diagnostics.demoClassesCount} rombel
              </p>
            </div>
          </div>

          {/* Password Default untuk Pemulihan Kepala & Guru */}
          <div className="rounded-xl border border-emerald-700/20 bg-emerald-50/60 dark:bg-emerald-950/25 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-emerald-950 dark:text-emerald-200">
                Password Awal untuk Akun Kepala PKBM &amp; Guru yang Dipulihkan
              </p>
              <p className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80">
                Akun yang sudah ada TIDAK akan diubah password-nya; hanya akun yang hilang yang dibuatkan login baru.
              </p>
            </div>
            <input
              type="text"
              value={defaultStaffPassword}
              onChange={(e) => setDefaultStaffPassword(e.target.value)}
              disabled={isBusy}
              className="sm:w-52 min-h-[40px] px-3 rounded-lg border border-emerald-700/25 bg-white dark:bg-slate-900 text-xs font-mono font-bold text-slate-900 dark:text-white"
            />
          </div>

          {/* Primary All-in-One CTA */}
          <button
            type="button"
            disabled={isBusy}
            onClick={handleRunAll}
            className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-gradient-to-r from-emerald-700 via-emerald-600 to-amber-600 text-white text-sm font-extrabold shadow-sm hover:brightness-105 flex items-center justify-center gap-2 transition-all disabled:opacity-60"
          >
            {busyStep === 'all' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RotateCcw className="w-4 h-4" />
            )}
            <span>
              {busyStep === 'all'
                ? 'Sedang Memulihkan & Membersihkan Data Demo...'
                : 'Jalankan Sekaligus: Pulihkan Login, Draft Ujian Guru & Hapus Semua Data Demo'}
            </span>
          </button>

          {/* Individual Targeted Actions */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              disabled={isBusy}
              onClick={handleOnlyRepair}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/70 hover:bg-slate-50 dark:hover:bg-slate-800 p-3.5 text-left transition-colors disabled:opacity-60"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                {busyStep === 'repair' ? (
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                ) : (
                  <KeyRound className="w-4 h-4 text-emerald-600" />
                )}
                <span>1. Perbaiki Login &amp; Draft Ujian Guru</span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Bangun ulang indeks login username untuk semua akun aktif + pulihkan 7 draft ujian guru dan tautkan ke akun guru.
              </p>
            </button>

            <button
              type="button"
              disabled={isBusy}
              onClick={handleOnlyStaff}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/70 hover:bg-slate-50 dark:hover:bg-slate-800 p-3.5 text-left transition-colors disabled:opacity-60"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                {busyStep === 'staff' ? (
                  <Loader2 className="w-4 h-4 animate-spin text-sky-600" />
                ) : (
                  <UserCheck className="w-4 h-4 text-sky-600" />
                )}
                <span>2. Pulihkan Akun Kepala &amp; 7 Guru</span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Buatkan akun login resmi untuk Kepala PKBM &amp; semua tutor yang belum memiliki akun, siap dicetak.
              </p>
            </button>

            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                onClose();
                onOpenBulkStudents();
              }}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/70 hover:bg-slate-50 dark:hover:bg-slate-800 p-3.5 text-left transition-colors disabled:opacity-60"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                <GraduationCap className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <span>3. Pulihkan Akun Murid Serentak ({diagnostics.missingStudents.length})</span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Buka pembuat akun serentak untuk seluruh warga belajar yang belum memiliki akun login (username &amp; sandi NIS).
              </p>
            </button>

            <button
              type="button"
              disabled={isBusy}
              onClick={handleOnlyCleanup}
              className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 hover:bg-rose-100/70 dark:hover:bg-rose-950/50 p-3.5 text-left transition-colors disabled:opacity-60"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-rose-800 dark:text-rose-300">
                {busyStep === 'cleanup' ? (
                  <Loader2 className="w-4 h-4 animate-spin text-rose-600" />
                ) : (
                  <Trash2 className="w-4 h-4 text-rose-600" />
                )}
                <span>4. Hapus Semua Akun, Mapel &amp; Rombel Demo</span>
              </div>
              <p className="mt-1 text-[11px] text-rose-700/85 dark:text-rose-300/80">
                Bersihkan akun demo, mapel demo, dan rombel demo/placeholder tanpa menyentuh akun Admin aktif &amp; data resmi PKBM.
              </p>
            </button>
          </div>

          {/* Log Hasil Proses */}
          {statusLog.length > 0 && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/50 dark:bg-emerald-950/25 p-3.5 space-y-1.5">
              <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>Ringkasan Pemulihan</span>
              </p>
              <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300">
                {statusLog.map((line, i) => (
                  <li key={i} className="leading-snug">
                    • {line}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Daftar Kredensial Baru yang Dipulihkan */}
          {issuedList.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950/50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-emerald-600" />
                  <span>Akun Login Baru yang Berhasil Dipulihkan ({issuedList.length})</span>
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportIssuedExcel}
                    className="min-h-[34px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh Excel</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const uids = issuedList.map((c) => c.uid);
                      onClose();
                      onPrintBatch(uids);
                    }}
                    className="min-h-[34px] px-3 rounded-lg bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 inline-flex items-center gap-1.5"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Cetak Kartu Login</span>
                  </button>
                </div>
              </div>

              <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {issuedList.map((c) => (
                  <div
                    key={c.uid}
                    className="py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 dark:text-white truncate">{c.name}</p>
                      <p className="text-[11px] text-slate-500 font-mono">
                        @{c.username} · sandi: <span className="font-bold text-emerald-700 dark:text-emerald-400">{c.password}</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(`Username: ${c.username}\nPassword: ${c.password}`);
                        showToast(`Kredensial @${c.username} disalin`, 'success');
                      }}
                      className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Salin</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-100 dark:border-slate-800 bg-[#FAFAF7] dark:bg-slate-950/60 flex items-center justify-between gap-3">
          <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>Semua perubahan langsung tersimpan di database resmi {institutionConfig.shortName}.</span>
          </p>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="min-h-[38px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 disabled:opacity-50"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
};
