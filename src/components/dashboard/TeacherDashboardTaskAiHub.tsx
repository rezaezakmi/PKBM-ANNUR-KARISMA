import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  FileText,
  Loader2,
  Paperclip,
  Plus,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import {
  Classroom,
  OnlineClassSession,
  PageRoute,
  PaketType,
  Subject,
  TaskAttachment,
  TaskSubmission,
  Teacher,
  TeacherTask,
  TeachingAssignment,
  UserRole,
} from '../../types/siakad';
import { postAiJson } from '../../utils/aiFetch';
import { sortClassesByJenjang } from '../../utils/excelUtils';
import { getTeacherSubjectsForClassOrPaket } from '../../data/kurikulumMerdeka';
import { TaskFormModal } from '../tugas/TaskFormModal';

interface TeacherDashboardTaskAiHubProps {
  effectiveRole: UserRole;
  currentTeacher: Teacher | null;
  profileName: string;
  profileUid: string;
  selectedProgram: 'Semua' | PaketType;
  tasks: TeacherTask[];
  taskSubmissions: TaskSubmission[];
  classes: Classroom[];
  onlineClasses: OnlineClassSession[];
  subjects: Subject[];
  assignments: TeachingAssignment[];
  scopedAssignments: TeachingAssignment[];
  onUploadTaskFile: (
    file: File,
    folder: string,
    onProgress?: (pct: number) => void
  ) => Promise<TaskAttachment>;
  onSaveTask: (
    payload: Omit<TeacherTask, 'id' | 'ownerUid' | 'accessUids' | 'createdAt' | 'updatedAt'> & {
      id?: string;
    },
    announce: boolean
  ) => Promise<void>;
  onReviewTaskSubmission: (
    submissionId: string,
    updates: {
      score: number;
      feedback: string;
      status: 'Sudah Dinilai' | 'Revisi';
      gradedBy: string;
    }
  ) => Promise<void>;
  onNavigate: (route: PageRoute) => void;
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

interface SingleGradeAiResponse extends Record<string, unknown> {
  score: number;
  recommendedStatus: 'Sudah Dinilai' | 'Revisi';
  feedback: string;
  reasoning: string;
  modelUsed?: string;
}

interface BulkGradeAiResponse extends Record<string, unknown> {
  drafts: Array<{
    submissionId: string;
    suggestedScore: number;
    recommendedStatus: 'Sudah Dinilai' | 'Revisi';
    draftComment: string;
    reasoning: string;
  }>;
  modelUsed?: string;
}

interface InlineGradeDraft {
  score: number;
  status: 'Sudah Dinilai' | 'Revisi';
  feedback: string;
  reasoning: string;
  isAiGenerated: boolean;
}

type QueueTab = 'pending' | 'revisi' | 'graded';

export const TeacherDashboardTaskAiHub: React.FC<TeacherDashboardTaskAiHubProps> = ({
  effectiveRole,
  currentTeacher,
  profileName,
  profileUid,
  selectedProgram,
  tasks,
  taskSubmissions,
  classes,
  onlineClasses,
  subjects,
  assignments,
  scopedAssignments,
  onUploadTaskFile,
  onSaveTask,
  onReviewTaskSubmission,
  onNavigate,
  onToast,
}) => {
  const [activeTab, setActiveTab] = useState<QueueTab>('pending');
  const [expandedSubId, setExpandedSubId] = useState<string | null>(null);
  const [draftsById, setDraftsById] = useState<Record<string, InlineGradeDraft>>({});
  const [aiGradingSubId, setAiGradingSubId] = useState<string | null>(null);
  const [bulkAiLoading, setBulkAiLoading] = useState(false);
  const [savingSubId, setSavingSubId] = useState<string | null>(null);
  const [savingAllDrafts, setSavingAllDrafts] = useState(false);
  const [errorBanner, setErrorBanner] = useState('');

  // Quick AI Task Form Modal state
  const [showTaskModal, setShowTaskModal] = useState(false);
  const [modalOpenAiDefault, setModalOpenAiDefault] = useState(true);
  const [quickClassId, setQuickClassId] = useState('');
  const [quickSubjectId, setQuickSubjectId] = useState('');
  const [quickTopic, setQuickTopic] = useState('');
  const [modalPrefill, setModalPrefill] = useState<{
    classId: string;
    subjectId: string;
    topic: string;
  }>({ classId: '', subjectId: '', topic: '' });

  const sortedActiveClasses = useMemo(() => {
    const active = classes.filter((c) => c.status === 'Aktif');
    const list = sortClassesByJenjang(active.length > 0 ? active : classes);
    if (selectedProgram !== 'Semua') {
      const byPaket = list.filter((c) => c.paket === selectedProgram);
      if (byPaket.length > 0) return byPaket;
    }
    return list;
  }, [classes, selectedProgram]);

  const effectiveQuickClassId = useMemo(() => {
    if (quickClassId && sortedActiveClasses.some((c) => c.id === quickClassId)) {
      return quickClassId;
    }
    if (scopedAssignments[0]?.classId && sortedActiveClasses.some((c) => c.id === scopedAssignments[0].classId)) {
      return scopedAssignments[0].classId;
    }
    return sortedActiveClasses[0]?.id || '';
  }, [quickClassId, sortedActiveClasses, scopedAssignments]);

  const selectedQuickClass = useMemo(
    () => sortedActiveClasses.find((c) => c.id === effectiveQuickClassId) || null,
    [sortedActiveClasses, effectiveQuickClassId]
  );

  const quickSubjects = useMemo(() => {
    const activeSubjects = subjects.filter((s) => s.status === 'Aktif');
    if (effectiveRole === 'guru' && currentTeacher && selectedQuickClass) {
      const matched = getTeacherSubjectsForClassOrPaket(
        currentTeacher,
        selectedQuickClass.paket,
        selectedQuickClass.id,
        subjects,
        scopedAssignments
      );
      if (matched.length > 0) return matched;
    }
    if (selectedQuickClass) {
      const byPaket = activeSubjects.filter((s) => s.paket === selectedQuickClass.paket);
      if (byPaket.length > 0) return byPaket;
    }
    return activeSubjects.length > 0 ? activeSubjects : subjects;
  }, [effectiveRole, currentTeacher, selectedQuickClass, subjects, scopedAssignments]);

  const effectiveQuickSubjectId = useMemo(() => {
    if (quickSubjectId && quickSubjects.some((s) => s.id === quickSubjectId)) {
      return quickSubjectId;
    }
    return quickSubjects[0]?.id || '';
  }, [quickSubjectId, quickSubjects]);

  // Scope tasks & submissions cleanly for Guru / Admin / Kepala PKBM
  const scopedTasks = useMemo(() => {
    let base = tasks;
    if (selectedProgram !== 'Semua') {
      base = base.filter((t) => t.paket === selectedProgram);
    }
    if (effectiveRole === 'guru' && currentTeacher) {
      const classIds = new Set(scopedAssignments.map((a) => a.classId));
      const teacherScoped = base.filter(
        (t) =>
          t.teacherId === currentTeacher.id ||
          t.teacherUid === currentTeacher.ownerUid ||
          t.teacherUid === profileUid ||
          classIds.has(t.classId)
      );
      if (teacherScoped.length > 0) base = teacherScoped;
    }
    return [...base].sort((a, b) => (b.dueAt || '').localeCompare(a.dueAt || ''));
  }, [tasks, selectedProgram, effectiveRole, currentTeacher, scopedAssignments, profileUid]);

  const taskById = useMemo(() => {
    const map = new Map<string, TeacherTask>();
    tasks.forEach((t) => map.set(t.id, t));
    return map;
  }, [tasks]);

  const scopedTaskIds = useMemo(() => new Set(scopedTasks.map((t) => t.id)), [scopedTasks]);

  const scopedSubmissions = useMemo(() => {
    const list = taskSubmissions.filter((sub) => scopedTaskIds.has(sub.taskId));
    return [...list].sort((a, b) => (b.submittedAt || '').localeCompare(a.submittedAt || ''));
  }, [taskSubmissions, scopedTaskIds]);

  const pendingSubmissions = useMemo(
    () => scopedSubmissions.filter((s) => s.status === 'Terkumpul' || s.status === 'Terlambat'),
    [scopedSubmissions]
  );

  const revisiSubmissions = useMemo(
    () => scopedSubmissions.filter((s) => s.status === 'Revisi'),
    [scopedSubmissions]
  );

  const gradedSubmissions = useMemo(
    () => scopedSubmissions.filter((s) => s.status === 'Sudah Dinilai'),
    [scopedSubmissions]
  );

  const visibleSubmissions = useMemo(() => {
    if (activeTab === 'revisi') return revisiSubmissions;
    if (activeTab === 'graded') return gradedSubmissions;
    return pendingSubmissions;
  }, [activeTab, pendingSubmissions, revisiSubmissions, gradedSubmissions]);

  const activeDraftIds = useMemo(
    () => Object.keys(draftsById).filter((id) => scopedSubmissions.some((s) => s.id === id)),
    [draftsById, scopedSubmissions]
  );

  const ensureDraftForSub = (sub: TaskSubmission): InlineGradeDraft => {
    if (draftsById[sub.id]) return draftsById[sub.id];
    const parentTask = taskById.get(sub.taskId);
    const defaultScore = sub.score > 0 ? sub.score : Math.round((parentTask?.maxScore || 100) * 0.8);
    return {
      score: defaultScore,
      status: sub.status === 'Revisi' ? 'Revisi' : 'Sudah Dinilai',
      feedback: sub.feedback || '',
      reasoning: '',
      isAiGenerated: false,
    };
  };

  const updateDraftField = (
    sub: TaskSubmission,
    patch: Partial<InlineGradeDraft>
  ) => {
    setDraftsById((prev) => {
      const base = prev[sub.id] || ensureDraftForSub(sub);
      return {
        ...prev,
        [sub.id]: { ...base, ...patch },
      };
    });
  };

  const handleSingleAiGrade = async (sub: TaskSubmission) => {
    const parentTask = taskById.get(sub.taskId);
    setAiGradingSubId(sub.id);
    setErrorBanner('');

    try {
      const result = await postAiJson<SingleGradeAiResponse>(
        '/api/tugas/grade-ai',
        {
          taskTitle: parentTask?.title || sub.taskTitle,
          taskDescription: parentTask?.description || '',
          subjectName: parentTask?.subjectName || sub.subjectName,
          paket: parentTask?.paket || 'Paket C',
          className: parentTask?.className || sub.className,
          maxScore: parentTask?.maxScore || 100,
          studentName: sub.studentName,
          answerText: sub.answerText || '',
          attachmentNames: (sub.attachments || []).map((a) => a.name),
        },
        { timeoutMs: 55_000 }
      );

      if (!result.ok || !result.data) {
        setErrorBanner(result.errorMessage || 'Gagal menilai kiriman tugas dengan AI.');
        return;
      }

      setDraftsById((prev) => ({
        ...prev,
        [sub.id]: {
          score: result.data!.score,
          status: result.data!.recommendedStatus,
          feedback: result.data!.feedback,
          reasoning: result.data!.reasoning,
          isAiGenerated: true,
        },
      }));
      setExpandedSubId(sub.id);
      onToast(`Draf nilai AI untuk ${sub.studentName} siap ditinjau.`, 'info');
    } finally {
      setAiGradingSubId(null);
    }
  };

  const handleBulkAiGradePending = async () => {
    const targets = pendingSubmissions.slice(0, 15);
    if (targets.length === 0) {
      onToast('Tidak ada kiriman tugas yang menunggu penilaian saat ini.', 'info');
      return;
    }

    setBulkAiLoading(true);
    setErrorBanner('');

    try {
      const payloadItems = targets.map((sub) => {
        const parentTask = taskById.get(sub.taskId);
        return {
          submissionId: sub.id,
          taskId: sub.taskId,
          taskTitle: parentTask?.title || sub.taskTitle,
          taskDescription: parentTask?.description || '',
          subjectName: parentTask?.subjectName || sub.subjectName,
          paket: parentTask?.paket || 'Paket C',
          className: parentTask?.className || sub.className,
          maxScore: parentTask?.maxScore || 100,
          studentName: sub.studentName,
          currentStatus: sub.status,
          currentScore: sub.score,
          answerText: sub.answerText || '',
          attachmentNames: (sub.attachments || []).map((a) => a.name),
        };
      });

      const result = await postAiJson<BulkGradeAiResponse>(
        '/api/tugas/bulk-grade-assistant',
        {
          mode: 'both',
          tone: 'konstruktif',
          items: payloadItems,
        },
        { timeoutMs: 65_000 }
      );

      if (!result.ok || !result.data || !Array.isArray(result.data.drafts)) {
        setErrorBanner(
          result.errorMessage || 'Gagal menyusun draf penilaian massal dengan AI.'
        );
        return;
      }

      const nextDrafts: Record<string, InlineGradeDraft> = {};
      result.data.drafts.forEach((d) => {
        nextDrafts[d.submissionId] = {
          score: d.suggestedScore,
          status: d.recommendedStatus === 'Revisi' ? 'Revisi' : 'Sudah Dinilai',
          feedback: d.draftComment,
          reasoning: d.reasoning,
          isAiGenerated: true,
        };
      });

      setDraftsById((prev) => ({ ...prev, ...nextDrafts }));
      setActiveTab('pending');
      if (targets[0]) {
        setExpandedSubId(targets[0].id);
      }
      onToast(
        `${result.data.drafts.length} draf penilaian AI berhasil disiapkan. Tinjau lalu klik Simpan.`,
        'success'
      );
    } finally {
      setBulkAiLoading(false);
    }
  };

  const handleSaveSingleDraft = async (sub: TaskSubmission) => {
    const draft = ensureDraftForSub(sub);
    const parentTask = taskById.get(sub.taskId);
    const maxScore = parentTask?.maxScore || 100;
    const clampedScore = Math.max(0, Math.min(maxScore, Math.round(Number(draft.score) || 0)));

    setSavingSubId(sub.id);
    setErrorBanner('');

    try {
      await onReviewTaskSubmission(sub.id, {
        score: clampedScore,
        feedback: draft.feedback.trim().slice(0, 3800),
        status: draft.status,
        gradedBy: currentTeacher?.fullName || profileName || 'Guru / Tutor',
      });
      setDraftsById((prev) => {
        const copy = { ...prev };
        delete copy[sub.id];
        return copy;
      });
      if (expandedSubId === sub.id) {
        setExpandedSubId(null);
      }
      onToast(`Nilai tugas ${sub.studentName} (${clampedScore}/${maxScore}) tersimpan.`, 'success');
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Gagal menyimpan nilai tugas ke server.'
      );
    } finally {
      setSavingSubId(null);
    }
  };

  const handleSaveAllDrafts = async () => {
    if (activeDraftIds.length === 0) return;
    setSavingAllDrafts(true);
    setErrorBanner('');
    let savedCount = 0;

    try {
      for (const subId of activeDraftIds) {
        const sub = scopedSubmissions.find((s) => s.id === subId);
        const draft = draftsById[subId];
        if (!sub || !draft) continue;
        const parentTask = taskById.get(sub.taskId);
        const maxScore = parentTask?.maxScore || 100;
        const clampedScore = Math.max(0, Math.min(maxScore, Math.round(Number(draft.score) || 0)));
        await onReviewTaskSubmission(sub.id, {
          score: clampedScore,
          feedback: draft.feedback.trim().slice(0, 3800),
          status: draft.status,
          gradedBy: currentTeacher?.fullName || profileName || 'Guru / Tutor',
        });
        savedCount += 1;
      }
      setDraftsById({});
      setExpandedSubId(null);
      onToast(`${savedCount} nilai tugas dari draf AI berhasil disimpan.`, 'success');
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Sebagian draf gagal disimpan. Silakan coba lagi.'
      );
    } finally {
      setSavingAllDrafts(false);
    }
  };

  const openAiTaskBuilder = (opts?: { classId?: string; subjectId?: string; topic?: string }) => {
    setModalOpenAiDefault(true);
    setModalPrefill({
      classId: opts?.classId || effectiveQuickClassId,
      subjectId: opts?.subjectId || effectiveQuickSubjectId,
      topic: opts?.topic ?? quickTopic.trim(),
    });
    setShowTaskModal(true);
  };

  const handleSaveTaskFromDashboard = async (
    payload: Omit<TeacherTask, 'id' | 'ownerUid' | 'accessUids' | 'createdAt' | 'updatedAt'> & {
      id?: string;
    },
    announce: boolean
  ) => {
    await onSaveTask(payload, announce);
    setQuickTopic('');
    onToast('Tugas baru berhasil diterbitkan ke warga belajar.', 'success');
  };

  const formatShortDate = (iso?: string) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
  };

  return (
    <section
      aria-label="Pusat Tugas dan Penilaian AI Guru"
      className="rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 shadow-sm overflow-hidden"
    >
      {/* Header Bar */}
      <div className="px-5 sm:px-6 py-4 sm:py-5 border-b border-slate-100 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
            <Sparkles className="w-4 h-4 shrink-0" />
            <span className="text-xs font-bold uppercase tracking-wider">
              Asisten Tugas AI Guru
            </span>
          </div>
          <h3 className="mt-1 font-display font-bold text-lg text-slate-900 dark:text-white">
            Pembuatan Soal Tugas &amp; Penilaian AI Langsung di Dasbor
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {scopedTasks.length} tugas aktif
            <span aria-hidden="true"> · </span>
            <span className="font-semibold text-amber-700 dark:text-amber-400">
              {pendingSubmissions.length} kiriman menunggu dinilai
            </span>
            <span aria-hidden="true"> · </span>
            {gradedSubmissions.length} sudah dinilai
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => openAiTaskBuilder({ topic: '' })}
            className="min-h-[40px] px-4 rounded-xl bg-gradient-to-r from-emerald-700 to-amber-600 hover:from-emerald-800 hover:to-amber-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition-all whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>Buat Soal Tugas AI</span>
          </button>

          <button
            type="button"
            disabled={bulkAiLoading || pendingSubmissions.length === 0}
            onClick={handleBulkAiGradePending}
            className="min-h-[40px] px-3.5 rounded-xl border border-emerald-700/25 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 disabled:opacity-50 text-emerald-800 dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 tabular-nums"
          >
            {bulkAiLoading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                <span>Menilai AI...</span>
              </>
            ) : (
              <>
                <ClipboardCheck className="w-3.5 h-3.5 shrink-0" />
                <span>Nilai Semua AI ({pendingSubmissions.length})</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => onNavigate('tasks')}
            className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-emerald-600 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
          >
            <span>Papan Tugas</span>
            <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
          </button>
        </div>
      </div>

      {errorBanner && (
        <div className="mx-5 sm:mx-6 mt-4 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300 flex items-center justify-between gap-3">
          <span>{errorBanner}</span>
          <button
            type="button"
            onClick={() => setErrorBanner('')}
            className="text-rose-600 dark:text-rose-300 font-bold text-xs whitespace-nowrap"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Main Split Body */}
      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-100 dark:divide-slate-800">
        {/* Left 8 cols: Antrean Penilaian Tugas AI */}
        <div className="lg:col-span-8 p-5 sm:p-6 space-y-4">
          {/* Sub-header & Filter Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center border-b border-slate-200 dark:border-slate-800 gap-5">
              {(
                [
                  { id: 'pending', label: 'Menunggu Nilai', count: pendingSubmissions.length },
                  { id: 'revisi', label: 'Revisi', count: revisiSubmissions.length },
                  { id: 'graded', label: 'Sudah Dinilai', count: gradedSubmissions.length },
                ] as const
              ).map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`pb-2.5 text-xs font-bold border-b-2 transition-colors whitespace-nowrap tabular-nums ${
                      active
                        ? 'border-emerald-700 text-emerald-800 dark:border-emerald-400 dark:text-emerald-300'
                        : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    {tab.label} ({tab.count})
                  </button>
                );
              })}
            </div>

            {activeDraftIds.length > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={savingAllDrafts}
                  onClick={handleSaveAllDrafts}
                  className="min-h-[34px] px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 tabular-nums"
                >
                  {savingAllDrafts ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Menyimpan...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Simpan Semua Draf AI ({activeDraftIds.length})</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setDraftsById({})}
                  className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 whitespace-nowrap"
                >
                  Reset
                </button>
              </div>
            )}
          </div>

          {/* Submission Rows */}
          {visibleSubmissions.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                {activeTab === 'pending'
                  ? 'Semua kiriman tugas saat ini sudah dinilai.'
                  : activeTab === 'revisi'
                    ? 'Tidak ada kiriman tugas yang sedang dalam status revisi.'
                    : 'Belum ada kiriman tugas yang selesai dinilai.'}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Gunakan tombol &ldquo;Buat Soal Tugas AI&rdquo; untuk menerbitkan tugas baru ke warga belajar.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {visibleSubmissions.slice(0, 6).map((sub) => {
                const parentTask = taskById.get(sub.taskId);
                const maxScore = parentTask?.maxScore || 100;
                const draft = draftsById[sub.id];
                const isExpanded = expandedSubId === sub.id;
                const isAiLoadingThis = aiGradingSubId === sub.id;
                const isSavingThis = savingSubId === sub.id;
                const activeDraft = draft || ensureDraftForSub(sub);

                return (
                  <div key={sub.id} className="py-3.5 first:pt-1 last:pb-1">
                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                          <span className="font-bold text-slate-900 dark:text-white">
                            {sub.studentName}
                          </span>
                          <span className="text-slate-400 tabular-nums">NIS {sub.studentNis}</span>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                          <span className="text-slate-600 dark:text-slate-300">{sub.className}</span>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                          <span
                            className={
                              sub.status === 'Sudah Dinilai'
                                ? 'font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums'
                                : sub.status === 'Revisi'
                                  ? 'font-semibold text-amber-700 dark:text-amber-400'
                                  : sub.isLate
                                    ? 'font-semibold text-rose-600 dark:text-rose-400'
                                    : 'font-semibold text-amber-700 dark:text-amber-400'
                            }
                          >
                            {sub.status === 'Sudah Dinilai'
                              ? `Nilai ${sub.score}/${maxScore}`
                              : sub.isLate
                                ? 'Terlambat'
                                : sub.status}
                          </span>
                          {draft?.isAiGenerated && (
                            <>
                              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                              <span className="font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                                Saran AI: {draft.score}/{maxScore}
                              </span>
                            </>
                          )}
                        </div>

                        <p className="mt-1 text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                          {sub.subjectName} — {parentTask?.title || sub.taskTitle}
                        </p>

                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                          {sub.answerText || '(Dikumpulkan berupa berkas lampiran)'}
                        </p>

                        {(sub.attachments?.length || 0) > 0 && (
                          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                            <Paperclip className="w-3 h-3" />
                            <span>{sub.attachments.length} berkas lampiran</span>
                          </p>
                        )}
                      </div>

                      {/* Row Actions */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={isAiLoadingThis || bulkAiLoading}
                          onClick={() => handleSingleAiGrade(sub)}
                          className="min-h-[34px] px-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-950/80 border border-emerald-700/20 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                        >
                          {isAiLoadingThis ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                              <span>Menilai...</span>
                            </>
                          ) : (
                            <>
                              <Sparkles className="w-3.5 h-3.5 shrink-0" />
                              <span>{draft?.isAiGenerated ? 'Nilai Ulang AI' : 'Nilai AI'}</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => setExpandedSubId(isExpanded ? null : sub.id)}
                          className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-emerald-600 text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                        >
                          <span>{isExpanded ? 'Tutup' : 'Tinjau'}</span>
                          {isExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Inline Review & Edit Drawer */}
                    {isExpanded && (
                      <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                        {sub.answerText && (
                          <div className="rounded-xl bg-[#FAFAF7] dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 p-3">
                            <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                              Jawaban Lengkap Murid
                            </p>
                            <p className="text-xs text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed max-h-36 overflow-y-auto">
                              {sub.answerText}
                            </p>
                          </div>
                        )}

                        {activeDraft.reasoning && (
                          <p className="text-[11px] text-emerald-800 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-700/15 dark:border-emerald-500/20 rounded-lg px-3 py-2 leading-relaxed">
                            <span className="font-bold">Pertimbangan AI: </span>
                            {activeDraft.reasoning}
                          </p>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                          <div className="sm:col-span-3">
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                              Nilai (0–{maxScore})
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={maxScore}
                              value={activeDraft.score}
                              onChange={(e) =>
                                updateDraftField(sub, { score: Number(e.target.value) })
                              }
                              className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-bold text-slate-900 dark:text-white tabular-nums"
                            />
                          </div>

                          <div className="sm:col-span-4">
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                              Status Penilaian
                            </label>
                            <div className="grid grid-cols-2 gap-1.5">
                              {(['Sudah Dinilai', 'Revisi'] as const).map((st) => {
                                const selected = activeDraft.status === st;
                                return (
                                  <button
                                    key={st}
                                    type="button"
                                    onClick={() => updateDraftField(sub, { status: st })}
                                    className={`min-h-[38px] px-2 rounded-lg text-xs font-bold border transition-colors whitespace-nowrap ${
                                      selected
                                        ? st === 'Sudah Dinilai'
                                          ? 'border-emerald-700 bg-emerald-700 text-white'
                                          : 'border-amber-600 bg-amber-600 text-white'
                                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                    }`}
                                  >
                                    {st === 'Sudah Dinilai' ? 'Selesai' : 'Revisi'}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div className="sm:col-span-5 flex sm:justify-end sm:pt-5 gap-2">
                            <button
                              type="button"
                              disabled={isSavingThis}
                              onClick={() => handleSaveSingleDraft(sub)}
                              className="min-h-[38px] px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                            >
                              {isSavingThis ? (
                                <>
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  <span>Menyimpan...</span>
                                </>
                              ) : (
                                <>
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Simpan Nilai</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                            Umpan Balik untuk Murid (dapat disunting sebelum disimpan)
                          </label>
                          <textarea
                            rows={2}
                            value={activeDraft.feedback}
                            onChange={(e) => updateDraftField(sub, { feedback: e.target.value })}
                            placeholder="Tuliskan apresiasi atau arahan perbaikan tugas..."
                            className="w-full p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white leading-relaxed"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {visibleSubmissions.length > 6 && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span className="tabular-nums">
                Menampilkan 6 dari {visibleSubmissions.length} kiriman tugas
              </span>
              <button
                type="button"
                onClick={() => onNavigate('tasks')}
                className="font-bold text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
              >
                <span>Buka semua di Papan Tugas</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Right 4 cols: Generator Cepat Soal Tugas AI & Daftar Tugas Aktif */}
        <div className="lg:col-span-4 p-5 sm:p-6 bg-[#FAFAF7]/70 dark:bg-slate-900/50 space-y-5">
          {/* Quick AI Task Launcher */}
          <div className="space-y-3">
            <div>
              <h4 className="font-display font-bold text-sm text-slate-900 dark:text-white">
                Susun Cepat Soal Tugas AI
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Pilih kelas &amp; mapel, ketik materi, lalu AI susun soal &amp; rubrik siap terbit.
              </p>
            </div>

            <div className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
                <select
                  aria-label="Pilih Kelas Tujuan"
                  value={effectiveQuickClassId}
                  onChange={(e) => setQuickClassId(e.target.value)}
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-900 dark:text-white"
                >
                  {sortedActiveClasses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.paket})
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Pilih Mata Pelajaran"
                  value={effectiveQuickSubjectId}
                  onChange={(e) => setQuickSubjectId(e.target.value)}
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-900 dark:text-white"
                >
                  {quickSubjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <input
                type="text"
                value={quickTopic}
                onChange={(e) => setQuickTopic(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    openAiTaskBuilder();
                  }
                }}
                placeholder="Topik materi, misal: Persamaan Linear / Teks Laporan"
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />

              <button
                type="button"
                onClick={() => openAiTaskBuilder()}
                className="w-full min-h-[40px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>Lanjutkan Buat Soal AI</span>
              </button>
            </div>
          </div>

          {/* Recent Tasks List */}
          <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-display font-bold text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Tugas Aktif Terbaru
              </h4>
              <button
                type="button"
                onClick={() => {
                  setModalOpenAiDefault(false);
                  setModalPrefill({ classId: effectiveQuickClassId, subjectId: effectiveQuickSubjectId, topic: '' });
                  setShowTaskModal(true);
                }}
                className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
              >
                <Plus className="w-3 h-3" />
                <span>Manual</span>
              </button>
            </div>

            {scopedTasks.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-3">
                Belum ada tugas yang diterbitkan.
              </p>
            ) : (
              <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
                {scopedTasks.slice(0, 4).map((task) => {
                  const taskSubs = taskSubmissions.filter((s) => s.taskId === task.id);
                  const waiting = taskSubs.filter(
                    (s) => s.status === 'Terkumpul' || s.status === 'Terlambat'
                  ).length;

                  return (
                    <button
                      key={task.id}
                      type="button"
                      onClick={() => onNavigate('tasks')}
                      className="w-full py-2.5 first:pt-1 last:pb-0 text-left group flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-slate-900 dark:text-slate-100 group-hover:text-emerald-700 dark:group-hover:text-emerald-400 truncate">
                          {task.title}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
                          {task.subjectName} · {task.className} · Tenggat {formatShortDate(task.dueAt)}
                        </p>
                        <p className="mt-0.5 text-[11px] tabular-nums">
                          <span className="text-slate-600 dark:text-slate-300">
                            {taskSubs.length} terkumpul
                          </span>
                          {waiting > 0 && (
                            <>
                              <span aria-hidden="true" className="text-slate-400"> · </span>
                              <span className="font-semibold text-amber-700 dark:text-amber-400">
                                {waiting} menunggu dinilai
                              </span>
                            </>
                          )}
                        </p>
                      </div>
                      <FileText className="w-4 h-4 text-slate-300 dark:text-slate-600 group-hover:text-emerald-600 shrink-0 mt-0.5" />
                    </button>
                  );
                })}
              </div>
            )}

            <div className="pt-2 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1">
                <RotateCcw className="w-3 h-3" />
                Sinkron otomatis dengan Papan Tugas
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Embedded TaskFormModal directly usable from Dashboard */}
      <TaskFormModal
        open={showTaskModal}
        editingTask={null}
        effectiveRole={effectiveRole}
        currentTeacher={currentTeacher}
        teacherNameFallback={profileName || 'Guru / Tutor'}
        teacherUidFallback={profileUid || 'teacher_default'}
        classes={classes}
        onlineClasses={onlineClasses}
        subjects={subjects}
        assignments={assignments}
        initialOpenAiGenerator={modalOpenAiDefault}
        initialClassId={modalPrefill.classId}
        initialSubjectId={modalPrefill.subjectId}
        initialTopic={modalPrefill.topic}
        onUploadFile={onUploadTaskFile}
        onSave={handleSaveTaskFromDashboard}
        onClose={() => setShowTaskModal(false)}
      />
    </section>
  );
};
