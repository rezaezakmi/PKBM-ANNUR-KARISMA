import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCheck,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  FileText,
  Filter,
  Loader2,
  Paperclip,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  Trash2,
  Wand2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { TaskSubmission, TeacherTask } from '../../types/siakad';
import { postAiJson } from '../../utils/aiFetch';
import { EmptyState } from '../ui/EmptyState';

type BulkMode = 'both' | 'comments' | 'grades';
type CommentTone = 'konstruktif' | 'ringkas' | 'akademis';
type SubmissionScope = 'pending' | 'all';
type QueueFilter = 'semua' | 'siap' | 'belum-draf' | 'revisi';

interface BulkDraftItem {
  submissionId: string;
  score: number;
  status: 'Sudah Dinilai' | 'Revisi';
  comment: string;
  reasoning: string;
  generatedAt: string;
  modeUsed: BulkMode;
}

interface BulkGradingApiResponse extends Record<string, unknown> {
  drafts?: Array<{
    submissionId: string;
    suggestedScore: number;
    recommendedStatus: 'Sudah Dinilai' | 'Revisi';
    draftComment: string;
    reasoning: string;
  }>;
  modelUsed?: string;
}

interface BulkGradingAssistantPanelProps {
  selectedClassId: string;
  onSelectClassId: (classId: string) => void;
  onOpenSpreadsheet: () => void;
}

function formatShortDateTime(iso: string): string {
  if (!iso) return '-';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function getStatusTextClass(status: TaskSubmission['status']): string {
  switch (status) {
    case 'Sudah Dinilai':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'Revisi':
      return 'text-rose-700 dark:text-rose-400';
    case 'Terlambat':
      return 'text-amber-700 dark:text-amber-400';
    default:
      return 'text-sky-700 dark:text-sky-400';
  }
}

export const BulkGradingAssistantPanel: React.FC<BulkGradingAssistantPanelProps> = ({
  selectedClassId,
  onSelectClassId,
  onOpenSpreadsheet,
}) => {
  const { profile } = useAuth();
  const { classes, subjects, tasks, taskSubmissions, reviewTaskSubmission } = useData();
  const { showToast } = useToast();

  // Filter controls
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [subjectFilter, setSubjectFilter] = useState<string>('ALL');
  const [assignmentSearch, setAssignmentSearch] = useState<string>('');
  const [scope, setScope] = useState<SubmissionScope>('pending');
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('semua');

  // AI generation options
  const [mode, setMode] = useState<BulkMode>('both');
  const [tone, setTone] = useState<CommentTone>('konstruktif');
  const [customRubric, setCustomRubric] = useState<string>('');

  // Map submissions by taskId for quick lookup
  const submissionsByTaskId = useMemo(() => {
    const map = new Map<string, TaskSubmission[]>();
    taskSubmissions.forEach((sub) => {
      const list = map.get(sub.taskId) || [];
      list.push(sub);
      map.set(sub.taskId, list);
    });
    return map;
  }, [taskSubmissions]);

  const taskById = useMemo(() => {
    const map = new Map<string, TeacherTask>();
    tasks.forEach((t) => map.set(t.id, t));
    return map;
  }, [tasks]);

  // Default-select assignments that currently have pending submissions (or any submission)
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>(() => {
    const withPending = tasks
      .filter((t) =>
        taskSubmissions.some(
          (s) => s.taskId === t.id && (s.status === 'Terkumpul' || s.status === 'Terlambat')
        )
      )
      .map((t) => t.id);
    if (withPending.length > 0) return withPending;
    return tasks
      .filter((t) => taskSubmissions.some((s) => s.taskId === t.id))
      .map((t) => t.id);
  });

  const hasAutoSelectedRef = useRef<boolean>(selectedTaskIds.length > 0);

  useEffect(() => {
    if (hasAutoSelectedRef.current || tasks.length === 0 || taskSubmissions.length === 0) return;
    const withPending = tasks
      .filter((t) =>
        taskSubmissions.some(
          (s) => s.taskId === t.id && (s.status === 'Terkumpul' || s.status === 'Terlambat')
        )
      )
      .map((t) => t.id);
    const initial =
      withPending.length > 0
        ? withPending
        : tasks.filter((t) => taskSubmissions.some((s) => s.taskId === t.id)).map((t) => t.id);
    if (initial.length > 0) {
      hasAutoSelectedRef.current = true;
      setSelectedTaskIds(initial);
    }
  }, [tasks, taskSubmissions]);

  // Generated AI drafts keyed by submissionId
  const [draftsBySubId, setDraftsBySubId] = useState<Record<string, BulkDraftItem>>({});
  // Checked submissionIds ready to be applied in batch
  const [checkedSubIds, setCheckedSubIds] = useState<Record<string, boolean>>({});
  // Expanded student answer previews
  const [expandedAnswerIds, setExpandedAnswerIds] = useState<Record<string, boolean>>({});

  // Busy & progress states
  const [isGeneratingBulk, setIsGeneratingBulk] = useState(false);
  const [generateProgress, setGenerateProgress] = useState<{ done: number; total: number }>({
    done: 0,
    total: 0,
  });
  const [generatingSingleId, setGeneratingSingleId] = useState<string | null>(null);
  const [savingSingleId, setSavingSingleId] = useState<string | null>(null);
  const [isApplyingBulk, setIsApplyingBulk] = useState(false);

  const reviewerName = profile?.name || 'Guru / Tutor PKBM';

  // Filtered assignment list for left panel
  const filteredTasks = useMemo(() => {
    const q = assignmentSearch.trim().toLowerCase();
    return tasks
      .filter((t) => {
        if (classFilter !== 'ALL' && t.classId !== classFilter) return false;
        if (subjectFilter !== 'ALL' && t.subjectId !== subjectFilter) return false;
        if (
          q &&
          !t.title.toLowerCase().includes(q) &&
          !t.subjectName.toLowerCase().includes(q) &&
          !t.className.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const aPending = (submissionsByTaskId.get(a.id) || []).filter(
          (s) => s.status === 'Terkumpul' || s.status === 'Terlambat'
        ).length;
        const bPending = (submissionsByTaskId.get(b.id) || []).filter(
          (s) => s.status === 'Terkumpul' || s.status === 'Terlambat'
        ).length;
        if (bPending !== aPending) return bPending - aPending;
        return b.createdAt.localeCompare(a.createdAt);
      });
  }, [tasks, classFilter, subjectFilter, assignmentSearch, submissionsByTaskId]);

  const selectedTaskIdSet = useMemo(() => new Set(selectedTaskIds), [selectedTaskIds]);

  // All submissions belonging to the selected assignments, filtered by scope
  const matchedSubmissions = useMemo(() => {
    const priority: Record<TaskSubmission['status'], number> = {
      Terkumpul: 1,
      Terlambat: 2,
      Revisi: 3,
      'Sudah Dinilai': 4,
    };

    return taskSubmissions
      .filter((sub) => {
        if (!selectedTaskIdSet.has(sub.taskId)) return false;
        if (scope === 'pending') {
          return sub.status === 'Terkumpul' || sub.status === 'Terlambat';
        }
        return true;
      })
      .sort((a, b) => {
        const diff = priority[a.status] - priority[b.status];
        if (diff !== 0) return diff;
        if (a.taskTitle !== b.taskTitle) return a.taskTitle.localeCompare(b.taskTitle, 'id');
        return a.studentName.localeCompare(b.studentName, 'id');
      });
  }, [taskSubmissions, selectedTaskIdSet, scope]);

  // Further filtered by review queue tab
  const visibleSubmissions = useMemo(() => {
    return matchedSubmissions.filter((sub) => {
      const draft = draftsBySubId[sub.id];
      if (queueFilter === 'siap') return Boolean(draft);
      if (queueFilter === 'belum-draf') return !draft;
      if (queueFilter === 'revisi') {
        return draft ? draft.status === 'Revisi' : sub.status === 'Revisi';
      }
      return true;
    });
  }, [matchedSubmissions, draftsBySubId, queueFilter]);

  const queueStats = useMemo(() => {
    let draftCount = 0;
    let checkedReadyCount = 0;
    let pendingCount = 0;
    matchedSubmissions.forEach((sub) => {
      if (sub.status === 'Terkumpul' || sub.status === 'Terlambat') pendingCount += 1;
      if (draftsBySubId[sub.id]) {
        draftCount += 1;
        if (checkedSubIds[sub.id]) checkedReadyCount += 1;
      }
    });
    return {
      total: matchedSubmissions.length,
      pendingCount,
      draftCount,
      checkedReadyCount,
    };
  }, [matchedSubmissions, draftsBySubId, checkedSubIds]);

  const toggleTaskSelection = (taskId: string) => {
    setSelectedTaskIds((prev) =>
      prev.includes(taskId) ? prev.filter((id) => id !== taskId) : [...prev, taskId]
    );
  };

  const handleSelectAllVisibleTasks = () => {
    const visibleIds = filteredTasks.map((t) => t.id);
    setSelectedTaskIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
  };

  const handleSelectTasksWithSubmissions = () => {
    const ids = filteredTasks
      .filter((t) => {
        const subs = submissionsByTaskId.get(t.id) || [];
        return scope === 'pending'
          ? subs.some((s) => s.status === 'Terkumpul' || s.status === 'Terlambat')
          : subs.length > 0;
      })
      .map((t) => t.id);
    setSelectedTaskIds(ids);
  };

  const handleClearTaskSelection = () => {
    setSelectedTaskIds([]);
  };

  const buildPayloadItem = (sub: TaskSubmission) => {
    const task = taskById.get(sub.taskId);
    return {
      submissionId: sub.id,
      taskId: sub.taskId,
      taskTitle: task?.title || sub.taskTitle,
      taskDescription: task?.description || '',
      subjectName: task?.subjectName || sub.subjectName,
      paket: task?.paket || 'Paket C',
      className: task?.className || sub.className,
      maxScore: task?.maxScore ?? 100,
      studentName: sub.studentName,
      currentStatus: sub.status,
      currentScore: sub.score,
      answerText: sub.answerText || '',
      attachmentNames: (sub.attachments || []).map((a) => a.name),
    };
  };

  const applyApiDraftsToState = (
    targetSubs: TaskSubmission[],
    apiDrafts: NonNullable<BulkGradingApiResponse['drafts']>
  ) => {
    const nowIso = new Date().toISOString();
    const subMap = new Map(targetSubs.map((s) => [s.id, s]));

    setDraftsBySubId((prev) => {
      const next = { ...prev };
      apiDrafts.forEach((d) => {
        const sub = subMap.get(d.submissionId);
        if (!sub) return;
        const existingDraft = prev[sub.id];
        const taskMax = taskById.get(sub.taskId)?.maxScore ?? 100;
        const preservedScore =
          existingDraft?.score ?? (sub.score > 0 ? sub.score : Math.min(taskMax, d.suggestedScore));
        const preservedComment = existingDraft?.comment ?? sub.feedback ?? '';

        next[sub.id] = {
          submissionId: sub.id,
          score: mode === 'comments' ? preservedScore : d.suggestedScore,
          status:
            mode === 'comments'
              ? sub.status === 'Revisi'
                ? 'Revisi'
                : 'Sudah Dinilai'
              : d.recommendedStatus,
          comment:
            mode === 'grades' && preservedComment.trim().length > 0
              ? preservedComment
              : d.draftComment,
          reasoning: d.reasoning,
          generatedAt: nowIso,
          modeUsed: mode,
        };
      });
      return next;
    });

    setCheckedSubIds((prev) => {
      const next = { ...prev };
      apiDrafts.forEach((d) => {
        next[d.submissionId] = true;
      });
      return next;
    });
  };

  const handleGenerateBulkDrafts = async () => {
    if (matchedSubmissions.length === 0) {
      showToast(
        'Belum ada kiriman yang cocok',
        'info',
        'Pilih tugas yang memiliki kiriman murid atau ubah cakupan ke "Semua Kiriman".'
      );
      return;
    }

    setIsGeneratingBulk(true);
    setGenerateProgress({ done: 0, total: matchedSubmissions.length });

    const CHUNK_SIZE = 8;
    let totalGenerated = 0;

    try {
      for (let i = 0; i < matchedSubmissions.length; i += CHUNK_SIZE) {
        const chunk = matchedSubmissions.slice(i, i + CHUNK_SIZE);
        const result = await postAiJson<BulkGradingApiResponse>(
          '/api/tugas/bulk-grade-assistant',
          {
            mode,
            tone,
            customRubric: customRubric.trim(),
            items: chunk.map(buildPayloadItem),
          },
          { timeoutMs: 65_000 }
        );

        if (!result.ok || !result.data) {
          throw new Error(result.errorMessage || 'Layanan AI gagal memproses draf penilaian.');
        }

        const drafts = Array.isArray(result.data.drafts) ? result.data.drafts : [];
        applyApiDraftsToState(chunk, drafts);
        totalGenerated += drafts.length;
        setGenerateProgress({
          done: Math.min(matchedSubmissions.length, i + chunk.length),
          total: matchedSubmissions.length,
        });
      }

      showToast(
        `Draf AI selesai (${totalGenerated} kiriman)`,
        'success',
        'Tinjau dan sunting saran nilai atau komentar, lalu klik Terapkan Draf Terpilih.'
      );
    } catch (err) {
      showToast(
        'Gagal membuat draf penilaian AI',
        'error',
        err instanceof Error ? err.message : 'Layanan AI sedang tidak tersedia.'
      );
    } finally {
      setIsGeneratingBulk(false);
    }
  };

  const handleGenerateSingleDraft = async (sub: TaskSubmission) => {
    setGeneratingSingleId(sub.id);
    try {
      const result = await postAiJson<BulkGradingApiResponse>(
        '/api/tugas/bulk-grade-assistant',
        {
          mode,
          tone,
          customRubric: customRubric.trim(),
          items: [buildPayloadItem(sub)],
        },
        { timeoutMs: 50_000 }
      );
      if (!result.ok || !result.data) {
        throw new Error(result.errorMessage || 'Terjadi kesalahan saat menghubungi AI.');
      }
      const drafts = Array.isArray(result.data.drafts) ? result.data.drafts : [];
      if (drafts.length > 0) {
        applyApiDraftsToState([sub], drafts);
        showToast(
          `Draf AI dibuat untuk ${sub.studentName}`,
          'success',
          'Silakan periksa nilai dan komentar sebelum disimpan.'
        );
      }
    } catch (err) {
      showToast(
        `Gagal membuat draf untuk ${sub.studentName}`,
        'error',
        err instanceof Error ? err.message : 'Terjadi kesalahan saat menghubungi AI.'
      );
    } finally {
      setGeneratingSingleId(null);
    }
  };

  const updateDraftField = (
    subId: string,
    patch: Partial<Pick<BulkDraftItem, 'score' | 'status' | 'comment'>>
  ) => {
    setDraftsBySubId((prev) => {
      const existing = prev[subId];
      if (!existing) return prev;
      return {
        ...prev,
        [subId]: {
          ...existing,
          ...patch,
        },
      };
    });
  };

  const discardDraft = (subId: string) => {
    setDraftsBySubId((prev) => {
      const next = { ...prev };
      delete next[subId];
      return next;
    });
    setCheckedSubIds((prev) => {
      const next = { ...prev };
      delete next[subId];
      return next;
    });
  };

  const handleApplySingleDraft = async (sub: TaskSubmission) => {
    const draft = draftsBySubId[sub.id];
    if (!draft) return;

    const maxScore = taskById.get(sub.taskId)?.maxScore ?? 100;
    const safeScore =
      draft.status === 'Revisi'
        ? 0
        : Math.max(0, Math.min(maxScore, Math.round(Number(draft.score) || 0)));

    setSavingSingleId(sub.id);
    try {
      await reviewTaskSubmission(sub.id, {
        status: draft.status,
        score: safeScore,
        feedback: draft.comment.trim(),
        gradedBy: reviewerName,
      });

      discardDraft(sub.id);
      if (sub.classId && sub.classId !== selectedClassId) {
        onSelectClassId(sub.classId);
      }
      showToast(
        `Nilai tersimpan untuk ${sub.studentName}`,
        'success',
        draft.status === 'Revisi'
          ? 'Status diubah menjadi Perlu Revisi.'
          : `Skor ${safeScore}/${maxScore} dan umpan balik berhasil disimpan.`
      );
    } catch (err) {
      showToast(
        'Gagal menyimpan penilaian',
        'error',
        err instanceof Error ? err.message : 'Terjadi kesalahan saat menyimpan ke database.'
      );
    } finally {
      setSavingSingleId(null);
    }
  };

  const handleApplyAllCheckedDrafts = async () => {
    const targets = matchedSubmissions.filter(
      (sub) => Boolean(draftsBySubId[sub.id]) && Boolean(checkedSubIds[sub.id])
    );

    if (targets.length === 0) {
      showToast(
        'Belum ada draf yang dicentang',
        'info',
        'Buat draf AI terlebih dahulu dan pastikan minimal satu baris dicentang.'
      );
      return;
    }

    setIsApplyingBulk(true);
    let savedCount = 0;
    let failedCount = 0;
    let lastSavedClassId = selectedClassId;

    for (const sub of targets) {
      const draft = draftsBySubId[sub.id];
      if (!draft) continue;
      const maxScore = taskById.get(sub.taskId)?.maxScore ?? 100;
      const safeScore =
        draft.status === 'Revisi'
          ? 0
          : Math.max(0, Math.min(maxScore, Math.round(Number(draft.score) || 0)));

      try {
        await reviewTaskSubmission(sub.id, {
          status: draft.status,
          score: safeScore,
          feedback: draft.comment.trim(),
          gradedBy: reviewerName,
        });
        savedCount += 1;
        lastSavedClassId = sub.classId || lastSavedClassId;
        discardDraft(sub.id);
      } catch {
        failedCount += 1;
      }
    }

    setIsApplyingBulk(false);

    if (lastSavedClassId && lastSavedClassId !== selectedClassId) {
      onSelectClassId(lastSavedClassId);
    }

    if (savedCount > 0) {
      showToast(
        `${savedCount} penilaian tugas berhasil disimpan`,
        failedCount > 0 ? 'info' : 'success',
        failedCount > 0
          ? `${failedCount} kiriman gagal disimpan. Anda dapat menarik nilai tugas terbaru di tab Spreadsheet Nilai.`
          : 'Buka tab Spreadsheet Nilai dan klik "Tarik Nilai Tugas & Ujian" untuk menyinkronkan kolom Tugas.'
      );
    } else {
      showToast(
        'Gagal menyimpan draf massal',
        'error',
        'Periksa koneksi dan hak akses akun lalu coba kembali.'
      );
    }
  };

  const handleToggleAllVisibleDraftChecks = () => {
    const visibleWithDrafts = visibleSubmissions.filter((sub) => Boolean(draftsBySubId[sub.id]));
    if (visibleWithDrafts.length === 0) return;
    const allChecked = visibleWithDrafts.every((sub) => Boolean(checkedSubIds[sub.id]));
    setCheckedSubIds((prev) => {
      const next = { ...prev };
      visibleWithDrafts.forEach((sub) => {
        next[sub.id] = !allChecked;
      });
      return next;
    });
  };

  const activeSelectedTasksSummary = useMemo(() => {
    const selectedTasks = tasks.filter((t) => selectedTaskIdSet.has(t.id));
    const subjectsCount = new Set(selectedTasks.map((t) => t.subjectId)).size;
    return {
      taskCount: selectedTasks.length,
      subjectsCount,
    };
  }, [tasks, selectedTaskIdSet]);

  return (
    <div className="space-y-5">
      {/* Top Action & Summary Strip */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="font-display font-bold text-lg text-slate-900 dark:text-white tracking-tight">
            Asisten Penilaian Tugas Massal (AI)
          </h3>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Pilih beberapa tugas sekaligus, susun draf nilai dan komentar secara otomatis dengan AI, tinjau tiap baris, lalu simpan ke buku nilai.
          </p>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              {activeSelectedTasksSummary.taskCount} tugas dipilih
            </span>
            <span aria-hidden="true">·</span>
            <span>{activeSelectedTasksSummary.subjectsCount} mata pelajaran</span>
            <span aria-hidden="true">·</span>
            <span>{queueStats.total} kiriman dalam antrean</span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
              {queueStats.draftCount} draf AI siap tinjau
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onOpenSpreadsheet}
            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/80 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <span>Buka Spreadsheet Nilai</span>
            <ArrowRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={handleGenerateBulkDrafts}
            disabled={isGeneratingBulk || matchedSubmissions.length === 0}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors shadow-sm whitespace-nowrap shrink-0"
          >
            {isGeneratingBulk ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span className="tabular-nums">
                  Menyusun Draf ({generateProgress.done}/{generateProgress.total})
                </span>
              </>
            ) : (
              <>
                <Wand2 className="w-4 h-4" />
                <span className="tabular-nums">
                  Buat Draf AI ({matchedSubmissions.length} Kiriman)
                </span>
              </>
            )}
          </button>
        </div>
      </section>

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* LEFT COLUMN (5 cols): Multi-Assignment Selector + AI Settings */}
        <section className="xl:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          {/* Assignment Picker Header */}
          <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h4 className="font-display font-bold text-sm sm:text-base text-slate-900 dark:text-white">
                  1. Pilih Tugas
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Centang satu atau beberapa tugas lintas kelas dan mapel.
                </p>
              </div>
              <div className="flex items-center gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={handleSelectTasksWithSubmissions}
                  className="px-2.5 py-1.5 rounded-lg text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 font-semibold transition-colors whitespace-nowrap"
                >
                  Ada Kiriman
                </button>
                <button
                  type="button"
                  onClick={handleSelectAllVisibleTasks}
                  className="px-2.5 py-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold transition-colors whitespace-nowrap"
                >
                  Semua
                </button>
                <button
                  type="button"
                  onClick={handleClearTaskSelection}
                  className="px-2.5 py-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium transition-colors whitespace-nowrap"
                >
                  Reset
                </button>
              </div>
            </div>

            {/* Search & Filters */}
            <div className="space-y-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={assignmentSearch}
                  onChange={(e) => setAssignmentSearch(e.target.value)}
                  placeholder="Cari judul tugas, mapel, atau kelas..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  aria-label="Filter Kelas"
                  value={classFilter}
                  onChange={(e) => setClassFilter(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                >
                  <option value="ALL">Semua Kelas / Rombel</option>
                  {classes.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.name}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter Mata Pelajaran"
                  value={subjectFilter}
                  onChange={(e) => setSubjectFilter(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                >
                  <option value="ALL">Semua Mata Pelajaran</option>
                  {subjects.map((subj) => (
                    <option key={subj.id} value={subj.id}>
                      {subj.name} ({subj.paket})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Multi-Assignment Checkbox List */}
          <div className="max-h-[340px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {filteredTasks.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                Tidak ada tugas yang cocok dengan filter saat ini.
              </div>
            ) : (
              filteredTasks.map((task) => {
                const isSelected = selectedTaskIdSet.has(task.id);
                const subs = submissionsByTaskId.get(task.id) || [];
                const pendingSubs = subs.filter(
                  (s) => s.status === 'Terkumpul' || s.status === 'Terlambat'
                ).length;
                const gradedSubs = subs.filter((s) => s.status === 'Sudah Dinilai').length;

                return (
                  <label
                    key={task.id}
                    className={`flex items-start gap-3 px-4 sm:px-5 py-3.5 cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-emerald-50/70 dark:bg-emerald-950/25'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleTaskSelection(task.id)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-emerald-700 focus:ring-emerald-600 cursor-pointer shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                        {task.title}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                        <span className="truncate max-w-[200px]">{task.subjectName}</span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate max-w-[180px]">{task.className}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">Maks. {task.maxScore}</span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums">
                        <span
                          className={
                            pendingSubs > 0
                              ? 'font-semibold text-amber-700 dark:text-amber-400'
                              : 'text-slate-400 dark:text-slate-500'
                          }
                        >
                          {pendingSubs} belum dinilai
                        </span>
                        <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-slate-500 dark:text-slate-400">
                          {gradedSubs} selesai / {subs.length} total kiriman
                        </span>
                      </div>
                    </div>
                  </label>
                );
              })
            )}
          </div>

          {/* AI Configuration Panel */}
          <div className="p-4 sm:p-5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 space-y-4">
            <h4 className="font-display font-bold text-sm text-slate-900 dark:text-white">
              2. Pengaturan Draf AI
            </h4>

            {/* Generation Mode */}
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Jenis Keluaran AI
              </span>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800">
                {(
                  [
                    { id: 'both', label: 'Nilai & Komentar' },
                    { id: 'comments', label: 'Komentar Saja' },
                    { id: 'grades', label: 'Saran Nilai' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setMode(opt.id)}
                    className={`min-h-[36px] px-2 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap truncate ${
                      mode === opt.id
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Tone & Scope */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Nada Komentar
                </span>
                <select
                  aria-label="Nada Komentar AI"
                  value={tone}
                  onChange={(e) => setTone(e.target.value as CommentTone)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                >
                  <option value="konstruktif">Konstruktif &amp; Hangat</option>
                  <option value="ringkas">Ringkas &amp; Langsung</option>
                  <option value="akademis">Rinci &amp; Akademis</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Cakupan Kiriman
                </span>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setScope('pending')}
                    className={`min-h-[34px] px-2 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      scope === 'pending'
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Belum Dinilai
                  </button>
                  <button
                    type="button"
                    onClick={() => setScope('all')}
                    className={`min-h-[34px] px-2 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      scope === 'all'
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Semua Kiriman
                  </button>
                </div>
              </div>
            </div>

            {/* Optional Custom Rubric */}
            <div className="space-y-1.5">
              <label
                htmlFor="bulk-custom-rubric"
                className="text-xs font-semibold text-slate-600 dark:text-slate-300 block"
              >
                Catatan / Fokus Rubrik Tambahan (Opsional)
              </label>
              <textarea
                id="bulk-custom-rubric"
                rows={2}
                maxLength={600}
                value={customRubric}
                onChange={(e) => setCustomRubric(e.target.value)}
                placeholder="Contoh: Tekankan kelengkapan data lapangan, kerapian struktur kalimat, dan ketepatan perhitungan saldo."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600 resize-none"
              />
            </div>
          </div>
        </section>

        {/* RIGHT COLUMN (7 cols): Bulk Draft Review Queue & Apply */}
        <section className="xl:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          {/* Review Queue Toolbar */}
          <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="font-display font-bold text-sm sm:text-base text-slate-900 dark:text-white">
                  3. Tinjau &amp; Terapkan Draf Penilaian
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Sunting nilai atau komentar bila perlu sebelum menyimpan ke data murid.
                </p>
              </div>

              {queueStats.draftCount > 0 && (
                <button
                  type="button"
                  onClick={handleApplyAllCheckedDrafts}
                  disabled={isApplyingBulk || queueStats.checkedReadyCount === 0}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
                >
                  {isApplyingBulk ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Menyimpan...</span>
                    </>
                  ) : (
                    <>
                      <CheckCheck className="w-4 h-4" />
                      <span className="tabular-nums">
                        Terapkan Draf Terpilih ({queueStats.checkedReadyCount})
                      </span>
                    </>
                  )}
                </button>
              )}
            </div>

            {/* Queue Filter Bar + Bulk Check Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                {(
                  [
                    { id: 'semua', label: `Semua (${matchedSubmissions.length})` },
                    { id: 'siap', label: `Ada Draf (${queueStats.draftCount})` },
                    {
                      id: 'belum-draf',
                      label: `Belum Draf (${matchedSubmissions.length - queueStats.draftCount})`,
                    },
                    { id: 'revisi', label: 'Perlu Revisi' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setQueueFilter(tab.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                      queueFilter === tab.id
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {queueStats.draftCount > 0 && (
                <button
                  type="button"
                  onClick={handleToggleAllVisibleDraftChecks}
                  className="text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-400 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Filter className="w-3.5 h-3.5" />
                  <span>Toggle Centang Draf</span>
                </button>
              )}
            </div>
          </div>

          {/* Submission Review Rows */}
          {selectedTaskIds.length === 0 ? (
            <div className="p-8">
              <EmptyState
                icon={FileText}
                title="Belum Ada Tugas Dipilih"
                description="Centang minimal satu tugas pada daftar di sebelah kiri untuk memuat kiriman murid dan mulai menyusun draf penilaian AI."
                actionLabel="Pilih Tugas yang Ada Kiriman"
                onAction={handleSelectTasksWithSubmissions}
              />
            </div>
          ) : matchedSubmissions.length === 0 ? (
            <div className="p-8">
              <EmptyState
                icon={CheckSquare}
                title={
                  scope === 'pending'
                    ? 'Semua Kiriman pada Tugas Terpilih Sudah Dinilai'
                    : 'Belum Ada Kiriman Murid pada Tugas Terpilih'
                }
                description={
                  scope === 'pending'
                    ? 'Ubah cakupan ke "Semua Kiriman" jika Anda ingin menyusun ulang komentar atau memperbarui nilai pada tugas yang sudah dinilai.'
                    : 'Pilih tugas lain yang sudah memiliki kiriman dari warga belajar.'
                }
                actionLabel={scope === 'pending' ? 'Tampilkan Semua Kiriman' : undefined}
                onAction={scope === 'pending' ? () => setScope('all') : undefined}
              />
            </div>
          ) : visibleSubmissions.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                Tidak ada kiriman pada filter ini.
              </p>
              <button
                type="button"
                onClick={() => setQueueFilter('semua')}
                className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
              >
                Tampilkan semua kiriman ({matchedSubmissions.length})
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {visibleSubmissions.map((sub) => {
                const task = taskById.get(sub.taskId);
                const maxScore = task?.maxScore ?? 100;
                const draft = draftsBySubId[sub.id];
                const isChecked = Boolean(checkedSubIds[sub.id]);
                const isExpanded = Boolean(expandedAnswerIds[sub.id]);
                const isGeneratingThis = generatingSingleId === sub.id;
                const isSavingThis = savingSingleId === sub.id;
                const answerPreviewLimit = 220;
                const hasLongAnswer = (sub.answerText || '').length > answerPreviewLimit;

                return (
                  <article key={sub.id} className="p-4 sm:p-5 space-y-3.5">
                    {/* Row Header */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        {draft ? (
                          <button
                            type="button"
                            onClick={() =>
                              setCheckedSubIds((prev) => ({
                                ...prev,
                                [sub.id]: !prev[sub.id],
                              }))
                            }
                            aria-label={`Pilih draf untuk ${sub.studentName}`}
                            className="mt-0.5 text-emerald-700 dark:text-emerald-400 hover:opacity-80 shrink-0"
                          >
                            {isChecked ? (
                              <CheckSquare className="w-5 h-5" />
                            ) : (
                              <Square className="w-5 h-5 text-slate-400" />
                            )}
                          </button>
                        ) : (
                          <div className="mt-1 w-4 h-4 rounded border border-dashed border-slate-300 dark:border-slate-700 shrink-0" />
                        )}

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <h5 className="font-semibold text-sm text-slate-900 dark:text-white">
                              {sub.studentName}
                            </h5>
                            <span className="text-xs font-mono tabular-nums text-slate-400 dark:text-slate-500">
                              NIS {sub.studentNis}
                            </span>
                            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                              ·
                            </span>
                            <span className={`text-xs font-semibold ${getStatusTextClass(sub.status)}`}>
                              {sub.status}
                            </span>
                            {sub.status === 'Sudah Dinilai' && (
                              <>
                                <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                                  ·
                                </span>
                                <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                                  Nilai saat ini: {sub.score}/{maxScore}
                                </span>
                              </>
                            )}
                          </div>

                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                            <span className="font-medium text-slate-700 dark:text-slate-300">
                              {task?.title || sub.taskTitle}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{task?.subjectName || sub.subjectName}</span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">
                              Dikirim {formatShortDateTime(sub.submittedAt)}
                            </span>
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleGenerateSingleDraft(sub)}
                        disabled={isGeneratingThis || isGeneratingBulk}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        {isGeneratingThis ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : draft ? (
                          <RefreshCw className="w-3.5 h-3.5" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        )}
                        <span>{draft ? 'Regenerasi' : 'Buat Draf AI'}</span>
                      </button>
                    </div>

                    {/* Student Submission Content Preview */}
                    <div className="pl-7 sm:pl-8 space-y-2">
                      <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3.5 py-2.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                        {sub.answerText
                          ? isExpanded || !hasLongAnswer
                            ? sub.answerText
                            : `${sub.answerText.slice(0, answerPreviewLimit)}...`
                          : '(Murid tidak menulis teks jawaban, periksa lampiran berkas.)'}

                        {hasLongAnswer && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedAnswerIds((prev) => ({
                                ...prev,
                                [sub.id]: !prev[sub.id],
                              }))
                            }
                            className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline block"
                          >
                            {isExpanded ? (
                              <>
                                <ChevronUp className="w-3.5 h-3.5" />
                                <span>Ringkas jawaban</span>
                              </>
                            ) : (
                              <>
                                <ChevronDown className="w-3.5 h-3.5" />
                                <span>Lihat jawaban lengkap</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>

                      {sub.attachments && sub.attachments.length > 0 && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1 font-medium text-slate-600 dark:text-slate-300">
                            <Paperclip className="w-3.5 h-3.5" />
                            Lampiran:
                          </span>
                          {sub.attachments.map((att) => (
                            <span key={att.id} className="truncate max-w-[240px]">
                              {att.name}
                            </span>
                          ))}
                        </div>
                      )}

                      {/* Editable AI Draft Area */}
                      {draft ? (
                        <div className="pt-2 space-y-3 border-t border-slate-100 dark:border-slate-800">
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                            {/* Suggested Score Input */}
                            <div className="sm:col-span-4 space-y-1">
                              <label
                                htmlFor={`draft-score-${sub.id}`}
                                className="text-xs font-semibold text-slate-600 dark:text-slate-300 block"
                              >
                                Saran Nilai (0–{maxScore})
                              </label>
                              <div className="flex items-center gap-2">
                                <input
                                  id={`draft-score-${sub.id}`}
                                  type="number"
                                  min={0}
                                  max={maxScore}
                                  disabled={draft.status === 'Revisi'}
                                  value={draft.status === 'Revisi' ? 0 : draft.score}
                                  onChange={(e) =>
                                    updateDraftField(sub.id, {
                                      score: Math.max(
                                        0,
                                        Math.min(maxScore, Number(e.target.value) || 0)
                                      ),
                                    })
                                  }
                                  className="w-24 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                                />
                                <span className="text-xs font-mono tabular-nums text-slate-400">
                                  / {maxScore}
                                </span>
                              </div>
                            </div>

                            {/* Recommended Status Toggle */}
                            <div className="sm:col-span-8 space-y-1">
                              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 block">
                                Status Penilaian
                              </span>
                              <div className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateDraftField(sub.id, { status: 'Sudah Dinilai' })
                                  }
                                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                                    draft.status === 'Sudah Dinilai'
                                      ? 'bg-emerald-700 text-white shadow-sm'
                                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                  }`}
                                >
                                  Sudah Dinilai
                                </button>
                                <button
                                  type="button"
                                  onClick={() => updateDraftField(sub.id, { status: 'Revisi' })}
                                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                                    draft.status === 'Revisi'
                                      ? 'bg-rose-600 text-white shadow-sm'
                                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                  }`}
                                >
                                  Minta Revisi
                                </button>
                              </div>
                            </div>
                          </div>

                          {/* Editable Draft Comment */}
                          <div className="space-y-1">
                            <label
                              htmlFor={`draft-comment-${sub.id}`}
                              className="text-xs font-semibold text-slate-600 dark:text-slate-300 block"
                            >
                              Draf Komentar / Umpan Balik Murid
                            </label>
                            <textarea
                              id={`draft-comment-${sub.id}`}
                              rows={3}
                              maxLength={4000}
                              value={draft.comment}
                              onChange={(e) =>
                                updateDraftField(sub.id, { comment: e.target.value })
                              }
                              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm text-slate-800 dark:text-slate-100 leading-relaxed focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                            />
                          </div>

                          {/* AI Reasoning + Single-Row Actions */}
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-0.5">
                            <p className="text-xs text-slate-500 dark:text-slate-400 leading-snug">
                              <span className="font-semibold text-slate-700 dark:text-slate-300">
                                Dasar AI:
                              </span>{' '}
                              {draft.reasoning}
                            </p>

                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => discardDraft(sub.id)}
                                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 inline-flex items-center gap-1 transition-colors whitespace-nowrap"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Buang</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleApplySingleDraft(sub)}
                                disabled={isSavingThis || isApplyingBulk}
                                className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                              >
                                {isSavingThis ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Check className="w-3.5 h-3.5" />
                                )}
                                <span>Simpan Baris Ini</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : (
                        sub.feedback && (
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            <span className="font-semibold text-slate-600 dark:text-slate-300">
                              Komentar sebelumnya:
                            </span>{' '}
                            {sub.feedback}
                          </p>
                        )
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
