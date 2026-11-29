import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Clock,
  Eye,
  EyeOff,
  FileText,
  Lightbulb,
  RefreshCw,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import {
  Classroom,
  GradeRecord,
  OnlineClassSession,
  PageRoute,
  Student,
  Subject,
  TaskSubmission,
  TeacherTask,
  TeachingDocument,
} from '../../types/siakad';
import {
  resolveStudentPlacement,
  stripPaketPrefixFromClassName,
} from '../../utils/excelUtils';

interface StudentAiModuleRecommendationsProps {
  student: Student | null;
  profileUid?: string;
  fallbackName: string;
  classes: Classroom[];
  subjects: Subject[];
  tasks: TeacherTask[];
  taskSubmissions: TaskSubmission[];
  gradeRecords: GradeRecord[];
  onlineClasses: OnlineClassSession[];
  teachingDocuments: TeachingDocument[];
  onNavigate: (route: PageRoute) => void;
  onToast: (title: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

interface AnalyzedTopic {
  key: string;
  subjectName: string;
  topicTitle: string;
  studentScore: number;
  classAverage: number;
  gap: number; // classAverage - studentScore (>0 means below class average)
  benchmarkLabel: string;
  teacherFeedback: string;
  source: 'task' | 'grade';
}

interface AiModuleRecommendation {
  id: string;
  subjectName: string;
  topicTitle: string;
  moduleTitle: string;
  priority: 'Tinggi' | 'Sedang' | 'Pengayaan';
  estimatedMinutes: number;
  whyRecommended: string;
  keyConcepts: string[];
  studySteps: string[];
  miniPracticeQuestion: string;
  miniPracticeHint: string;
  matchedSchoolModuleTitle: string;
}

interface AiRecommendationResponse {
  modelUsed: string;
  summaryInsight: string;
  recommendations: AiModuleRecommendation[];
  mode: 'remedial' | 'enrichment';
  generatedAt: string;
}

const COMPLETED_STORAGE_KEY = 'siakad_ai_completed_modules_v1';
const CACHE_STORAGE_PREFIX = 'siakad_ai_student_recs_v1_';

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function formatScoreId(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1).replace('.', ',');
}

function loadCompletedSet(): Set<string> {
  try {
    const raw = window.localStorage.getItem(COMPLETED_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function saveCompletedSet(nextSet: Set<string>) {
  try {
    window.localStorage.setItem(COMPLETED_STORAGE_KEY, JSON.stringify(Array.from(nextSet)));
  } catch {
    // Ignore storage quota errors
  }
}

function readCachedRecommendation(signature: string): AiRecommendationResponse | null {
  try {
    const raw = window.sessionStorage.getItem(`${CACHE_STORAGE_PREFIX}${signature}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AiRecommendationResponse;
    if (!parsed || !Array.isArray(parsed.recommendations) || parsed.recommendations.length === 0) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedRecommendation(signature: string, payload: AiRecommendationResponse) {
  try {
    window.sessionStorage.setItem(`${CACHE_STORAGE_PREFIX}${signature}`, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

export const StudentAiModuleRecommendations: React.FC<StudentAiModuleRecommendationsProps> = ({
  student,
  profileUid,
  fallbackName,
  classes,
  subjects,
  tasks,
  taskSubmissions,
  gradeRecords,
  onlineClasses,
  teachingDocuments,
  onNavigate,
  onToast,
}) => {
  const [aiResult, setAiResult] = useState<AiRecommendationResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [revealedHintIds, setRevealedHintIds] = useState<Record<string, boolean>>({});
  const [completedKeys, setCompletedKeys] = useState<Set<string>>(() => loadCompletedSet());

  const lastFetchedSignatureRef = useRef<string>('');
  const abortControllerRef = useRef<AbortController | null>(null);

  const studentIdentity = useMemo(() => {
    const placement = student ? resolveStudentPlacement(student, classes) : null;
    const paket = placement?.paket || student?.paket || 'Paket C';
    const rawClassName = placement?.className || student?.className || '';
    const displayClassName = stripPaketPrefixFromClassName(rawClassName) || rawClassName;
    const classId = placement?.classId || student?.classId || '';
    const studentName = student?.fullName || fallbackName || 'Warga Belajar';
    const identityKey = student?.id || student?.nis || profileUid || 'murid';

    return {
      paket,
      rawClassName,
      displayClassName,
      classId,
      studentName,
      identityKey,
    };
  }, [student, classes, fallbackName, profileUid]);

  const subjectKkmMap = useMemo(() => {
    const map = new Map<string, number>();
    subjects.forEach((subj) => {
      if (subj.id) map.set(subj.id, subj.kkm || 75);
      if (subj.name) map.set(subj.name.trim().toLowerCase(), subj.kkm || 75);
    });
    return map;
  }, [subjects]);

  const { belowAverageTopics, allEvaluatedTopics, availableModules } = useMemo(() => {
    const taskById = new Map<string, TeacherTask>();
    tasks.forEach((t) => taskById.set(t.id, t));

    const isSubmissionForStudent = (sub: TaskSubmission): boolean => {
      if (student) {
        if (sub.studentId && sub.studentId === student.id) return true;
        if (student.nis && sub.studentNis && sub.studentNis === student.nis) return true;
        if (student.ownerUid && sub.studentUid && sub.studentUid === student.ownerUid) return true;
      }
      if (profileUid && sub.studentUid && sub.studentUid === profileUid) return true;
      return false;
    };

    const isGradeForStudent = (rec: GradeRecord): boolean => {
      if (student) {
        if (rec.studentId && rec.studentId === student.id) return true;
        if (student.nis && rec.studentNis && rec.studentNis === student.nis) return true;
        if (student.ownerUid && rec.studentUid && rec.studentUid === student.ownerUid) return true;
      }
      if (profileUid && rec.studentUid && rec.studentUid === profileUid) return true;
      return false;
    };

    const isGradedSubmission = (sub: TaskSubmission): boolean =>
      sub.status === 'Sudah Dinilai' || sub.score > 0 || Boolean(sub.gradedAt);

    const normalizeSubmissionScore = (sub: TaskSubmission): number => {
      const task = taskById.get(sub.taskId);
      const maxScore = task && task.maxScore > 0 ? task.maxScore : 100;
      return round1(Math.max(0, Math.min(100, (sub.score / maxScore) * 100)));
    };

    // Group graded submissions by taskId to compute exact class average per task
    const gradedSubsByTask = new Map<string, TaskSubmission[]>();
    taskSubmissions.forEach((sub) => {
      if (!isGradedSubmission(sub)) return;
      const list = gradedSubsByTask.get(sub.taskId) || [];
      list.push(sub);
      gradedSubsByTask.set(sub.taskId, list);
    });

    const analyzed: AnalyzedTopic[] = [];
    const coveredTaskKeys = new Set<string>();
    const coveredSubjects = new Set<string>();

    const studentGradedSubs = taskSubmissions.filter(
      (sub) => isSubmissionForStudent(sub) && isGradedSubmission(sub)
    );

    studentGradedSubs.forEach((sub) => {
      const task = taskById.get(sub.taskId);
      const subjectName = sub.subjectName || task?.subjectName || 'Umum';
      const topicTitle = sub.taskTitle || task?.title || 'Tugas Pembelajaran';
      const dedupeKey = `${sub.taskId}::${topicTitle.toLowerCase()}`;
      if (coveredTaskKeys.has(dedupeKey)) return;
      coveredTaskKeys.add(dedupeKey);
      coveredSubjects.add(subjectName.trim().toLowerCase());

      const studentScore = normalizeSubmissionScore(sub);
      const allTaskGraded = gradedSubsByTask.get(sub.taskId) || [];
      const sameClassGraded = sub.classId
        ? allTaskGraded.filter((item) => item.classId === sub.classId)
        : allTaskGraded;
      const peerCohort = sameClassGraded.length >= 2 ? sameClassGraded : allTaskGraded;

      let classAverage: number;
      let benchmarkLabel: string;

      if (peerCohort.length >= 2) {
        const sum = peerCohort.reduce((acc, item) => acc + normalizeSubmissionScore(item), 0);
        classAverage = round1(sum / peerCohort.length);
        benchmarkLabel = `Rata-rata kelas (${peerCohort.length} murid)`;
      } else {
        // Fallback to class gradeRecords.tugas average for the same subject if classmates have grades
        const classSubjectGrades = gradeRecords.filter(
          (rec) =>
            rec.tugas > 0 &&
            (rec.subjectId === sub.subjectId ||
              rec.subjectName.trim().toLowerCase() === subjectName.trim().toLowerCase()) &&
            (!studentIdentity.classId ||
              rec.classId === studentIdentity.classId ||
              rec.paket === studentIdentity.paket)
        );
        if (classSubjectGrades.length >= 2) {
          const sum = classSubjectGrades.reduce((acc, rec) => acc + rec.tugas, 0);
          classAverage = round1(sum / classSubjectGrades.length);
          benchmarkLabel = `Rata-rata tugas kelas (${classSubjectGrades.length} murid)`;
        } else {
          const kkm =
            subjectKkmMap.get(sub.subjectId) ||
            subjectKkmMap.get(subjectName.trim().toLowerCase()) ||
            75;
          classAverage = kkm;
          benchmarkLabel = `Standar KKM (${kkm})`;
        }
      }

      analyzed.push({
        key: `task_${sub.taskId}`,
        subjectName,
        topicTitle,
        studentScore,
        classAverage,
        gap: round1(classAverage - studentScore),
        benchmarkLabel,
        teacherFeedback: sub.feedback || '',
        source: 'task',
      });
    });

    // Also inspect gradeRecords.tugas for subjects not already covered by task submissions
    const studentGrades = gradeRecords.filter((rec) => isGradeForStudent(rec) && rec.tugas > 0);
    studentGrades.forEach((rec) => {
      const subjectNorm = rec.subjectName.trim().toLowerCase();
      if (coveredSubjects.has(subjectNorm)) return;
      coveredSubjects.add(subjectNorm);

      const peerGradesSameClass = gradeRecords.filter(
        (g) =>
          g.tugas > 0 &&
          (g.subjectId === rec.subjectId || g.subjectName.trim().toLowerCase() === subjectNorm) &&
          g.classId === rec.classId
      );
      const peerGradesSamePaket = gradeRecords.filter(
        (g) =>
          g.tugas > 0 &&
          (g.subjectId === rec.subjectId || g.subjectName.trim().toLowerCase() === subjectNorm) &&
          g.paket === rec.paket
      );
      const peerCohort =
        peerGradesSameClass.length >= 2 ? peerGradesSameClass : peerGradesSamePaket;

      let classAverage: number;
      let benchmarkLabel: string;
      if (peerCohort.length >= 2) {
        const sum = peerCohort.reduce((acc, g) => acc + g.tugas, 0);
        classAverage = round1(sum / peerCohort.length);
        benchmarkLabel = `Rata-rata tugas kelas (${peerCohort.length} murid)`;
      } else {
        const kkm = rec.kkm || subjectKkmMap.get(subjectNorm) || 75;
        classAverage = kkm;
        benchmarkLabel = `Standar KKM (${kkm})`;
      }

      const studentScore = round1(rec.tugas);
      analyzed.push({
        key: `grade_${rec.id}`,
        subjectName: rec.subjectName,
        topicTitle: `Tugas ${rec.subjectName} (${rec.semester})`,
        studentScore,
        classAverage,
        gap: round1(classAverage - studentScore),
        benchmarkLabel,
        teacherFeedback: rec.achievementDescription || '',
        source: 'grade',
      });
    });

    const sortedAll = [...analyzed].sort((a, b) => b.gap - a.gap);
    const belowAvg = sortedAll.filter((item) => item.studentScore < item.classAverage);

    // Collect relevant school modules in student's paket
    const schoolModules: Array<{
      id: string;
      title: string;
      subjectName: string;
      source: 'Kelas Online' | 'Modul Ajar';
    }> = [];

    onlineClasses
      .filter((oc) => oc.isPublished && oc.paket === studentIdentity.paket)
      .slice(0, 8)
      .forEach((oc) => {
        schoolModules.push({
          id: oc.id,
          title: oc.title,
          subjectName: oc.subjectName,
          source: 'Kelas Online',
        });
      });

    teachingDocuments
      .filter((doc) => doc.paket === studentIdentity.paket)
      .slice(0, 6)
      .forEach((doc) => {
        schoolModules.push({
          id: doc.id,
          title: doc.title || doc.materi,
          subjectName: doc.mapel,
          source: 'Modul Ajar',
        });
      });

    return {
      belowAverageTopics: belowAvg,
      allEvaluatedTopics: sortedAll,
      availableModules: schoolModules,
    };
  }, [
    tasks,
    taskSubmissions,
    gradeRecords,
    onlineClasses,
    teachingDocuments,
    student,
    profileUid,
    studentIdentity.classId,
    studentIdentity.paket,
    subjectKkmMap,
  ]);

  const buildSignature = useCallback(
    (mode: 'remedial' | 'enrichment', topics: AnalyzedTopic[]) => {
      const topicPart = topics
        .slice(0, 6)
        .map((t) => `${t.subjectName}|${t.topicTitle}|${t.studentScore}|${t.classAverage}`)
        .join(';');
      return `${studentIdentity.identityKey}::${mode}::${topicPart}`;
    },
    [studentIdentity.identityKey]
  );

  const fetchRecommendations = useCallback(
    async (mode: 'remedial' | 'enrichment', options?: { bypassCache?: boolean; notify?: boolean }) => {
      const sourceTopics = mode === 'remedial' ? belowAverageTopics : allEvaluatedTopics.slice(0, 4);
      if (sourceTopics.length === 0) return;

      const signature = buildSignature(mode, sourceTopics);
      if (!options?.bypassCache) {
        const cached = readCachedRecommendation(signature);
        if (cached) {
          setAiResult(cached);
          setErrorMessage(null);
          lastFetchedSignatureRef.current = signature;
          setExpandedIds((prev) => {
            if (Object.keys(prev).length > 0) return prev;
            const next: Record<string, boolean> = {};
            cached.recommendations.slice(0, 2).forEach((rec) => {
              next[rec.id] = true;
            });
            return next;
          });
          return;
        }
      }

      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setLoading(true);
      setErrorMessage(null);

      try {
        const response = await fetch('/api/student/module-recommendations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            studentName: studentIdentity.studentName,
            paket: studentIdentity.paket,
            className: studentIdentity.displayClassName,
            mode,
            weakTopics: sourceTopics.slice(0, 6).map((t) => ({
              subjectName: t.subjectName,
              topicTitle: t.topicTitle,
              studentScore: t.studentScore,
              classAverage: t.classAverage,
              gap: t.gap,
              teacherFeedback: t.teacherFeedback,
            })),
            availableModules: availableModules.map((m) => ({
              title: m.title,
              subjectName: m.subjectName,
              source: m.source,
            })),
          }),
        });

        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          const serverMsg =
            typeof data?.message === 'string' && data.message.trim()
              ? data.message
              : 'Gagal memuat rekomendasi modul belajar AI dari server.';
          throw new Error(serverMsg);
        }

        const payload: AiRecommendationResponse = {
          modelUsed: String(data.modelUsed || ''),
          summaryInsight: String(data.summaryInsight || ''),
          recommendations: Array.isArray(data.recommendations) ? data.recommendations : [],
          mode,
          generatedAt: new Date().toISOString(),
        };

        setAiResult(payload);
        lastFetchedSignatureRef.current = signature;
        writeCachedRecommendation(signature, payload);

        const initialExpanded: Record<string, boolean> = {};
        payload.recommendations.slice(0, 2).forEach((rec) => {
          initialExpanded[rec.id] = true;
        });
        setExpandedIds(initialExpanded);

        if (options?.notify) {
          onToast(
            mode === 'enrichment'
              ? 'Modul pengayaan AI berhasil disusun.'
              : 'Rekomendasi modul belajar AI berhasil diperbarui.',
            'success'
          );
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        const msg =
          err instanceof Error && err.message
            ? err.message
            : 'Terjadi gangguan saat menyusun rekomendasi modul AI.';
        setErrorMessage(msg);
        if (options?.notify) {
          onToast(msg, 'error');
        }
      } finally {
        if (abortControllerRef.current === controller) {
          setLoading(false);
        }
      }
    },
    [
      belowAverageTopics,
      allEvaluatedTopics,
      availableModules,
      buildSignature,
      studentIdentity.studentName,
      studentIdentity.paket,
      studentIdentity.displayClassName,
      onToast,
    ]
  );

  // Automatically trigger AI recommendations when topics below class average are detected
  useEffect(() => {
    if (belowAverageTopics.length === 0) return;
    const signature = buildSignature('remedial', belowAverageTopics);
    if (lastFetchedSignatureRef.current === signature) return;
    lastFetchedSignatureRef.current = signature;
    void fetchRecommendations('remedial');
  }, [belowAverageTopics, buildSignature, fetchRecommendations]);

  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, []);

  const getCompletionKey = useCallback(
    (rec: AiModuleRecommendation) =>
      `${studentIdentity.identityKey}::${rec.subjectName.toLowerCase()}::${rec.topicTitle.toLowerCase()}`,
    [studentIdentity.identityKey]
  );

  const toggleCompleted = (rec: AiModuleRecommendation) => {
    const key = getCompletionKey(rec);
    setCompletedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      saveCompletedSet(next);
      return next;
    });
  };

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleHint = (id: string) => {
    setRevealedHintIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const completedCount = useMemo(() => {
    if (!aiResult?.recommendations) return 0;
    return aiResult.recommendations.filter((rec) => completedKeys.has(getCompletionKey(rec))).length;
  }, [aiResult, completedKeys, getCompletionKey]);

  const totalRecommendations = aiResult?.recommendations.length || 0;

  const findMatchingTopic = (rec: AiModuleRecommendation): AnalyzedTopic | undefined => {
    const titleLower = rec.topicTitle.trim().toLowerCase();
    const subjectLower = rec.subjectName.trim().toLowerCase();
    return (
      allEvaluatedTopics.find(
        (t) =>
          t.topicTitle.trim().toLowerCase() === titleLower ||
          (t.subjectName.trim().toLowerCase() === subjectLower &&
            (t.topicTitle.toLowerCase().includes(titleLower) ||
              titleLower.includes(t.topicTitle.toLowerCase())))
      ) ||
      allEvaluatedTopics.find((t) => t.subjectName.trim().toLowerCase() === subjectLower)
    );
  };

  return (
    <section
      aria-label="Rekomendasi Modul Berbasis AI"
      className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
    >
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-indigo-600 uppercase dark:text-indigo-400">
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            <span>Pendampingan Belajar Personal</span>
          </div>
          <h2 className="mt-0.5 text-base font-semibold text-slate-900 dark:text-slate-100">
            Rekomendasi Modul Berbasis AI
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {studentIdentity.paket}
            {studentIdentity.displayClassName ? ` · ${studentIdentity.displayClassName}` : ''}
            {' · '}
            {belowAverageTopics.length > 0
              ? `${belowAverageTopics.length} topik tugas terdeteksi di bawah rata-rata kelas`
              : allEvaluatedTopics.length > 0
                ? 'Semua nilai tugas telah mencapai atau melampaui rata-rata kelas'
                : 'Menunggu hasil penilaian tugas dari guru'}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {totalRecommendations > 0 && (
            <span className="text-xs font-medium text-slate-600 tabular-nums dark:text-slate-300">
              {completedCount}/{totalRecommendations} selesai
            </span>
          )}
          {belowAverageTopics.length > 0 ? (
            <button
              type="button"
              disabled={loading}
              onClick={() => void fetchRecommendations('remedial', { bypassCache: true, notify: true })}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{loading ? 'Menganalisis...' : 'Perbarui Analisis AI'}</span>
            </button>
          ) : allEvaluatedTopics.length > 0 ? (
            <button
              type="button"
              disabled={loading}
              onClick={() => void fetchRecommendations('enrichment', { bypassCache: true, notify: true })}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-indigo-500 dark:hover:bg-indigo-600"
            >
              <Sparkles className={`h-3.5 w-3.5 ${loading ? 'animate-pulse' : ''}`} />
              <span>{loading ? 'Menyusun Modul...' : 'Buat Modul Pengayaan AI'}</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Body */}
      <div className="space-y-5 p-5">
        {/* Case 1: No graded tasks yet */}
        {allEvaluatedTopics.length === 0 && (
          <div className="flex flex-col items-start justify-between gap-4 rounded-lg border border-dashed border-slate-200 bg-slate-50/70 p-4 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-800/40">
            <div className="space-y-1">
              <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                Belum ada nilai tugas yang dinilai untuk dianalisis
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Begitu guru menilai tugasmu, AI akan otomatis membandingkan nilaimu dengan rata-rata kelas dan menyiapkan modul belajar tambahan yang paling sesuai.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('tasks')}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              <span>Buka Daftar Tugas</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Case 2: All scores >= class average and user hasn't generated enrichment yet */}
        {allEvaluatedTopics.length > 0 && belowAverageTopics.length === 0 && !aiResult && !loading && !errorMessage && (
          <div className="flex flex-col items-start justify-between gap-4 rounded-lg border border-emerald-200 bg-emerald-50/60 p-4 sm:flex-row sm:items-center dark:border-emerald-900/60 dark:bg-emerald-950/25">
            <div className="flex items-start gap-3">
              <TrendingUp className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <div>
                <p className="text-sm font-semibold text-emerald-950 dark:text-emerald-200">
                  Performa tugasmu di atas rata-rata kelas
                </p>
                <p className="mt-0.5 text-xs text-emerald-800/90 dark:text-emerald-300/80">
                  Dari {allEvaluatedTopics.length} topik tugas yang telah dinilai, tidak ada topik yang tertinggal dari rata-rata kelas. Kamu tetap bisa meminta modul pengayaan AI untuk memperdalam materi.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('online-classes')}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-50 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-300 dark:hover:bg-emerald-950/50"
            >
              <span>Jelajahi Kelas Online</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Diagnostic Strip: Below-Average Topics */}
        {belowAverageTopics.length > 0 && (
          <div>
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                Topik Perlu Penguatan (Di Bawah Rata-rata Kelas)
              </h3>
              <span className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
                {belowAverageTopics.length} topik terdeteksi
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {belowAverageTopics.slice(0, 4).map((topic) => (
                <div
                  key={topic.key}
                  className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-800/40"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {topic.topicTitle}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {topic.subjectName} · {topic.benchmarkLabel}
                    </p>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {formatScoreId(topic.studentScore)}
                      <span className="font-normal text-slate-400">
                        {' / '}
                        {formatScoreId(topic.classAverage)}
                      </span>
                    </div>
                    <div className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                      -{formatScoreId(topic.gap)} poin
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Loading Skeleton */}
        {loading && (
          <div className="space-y-3" aria-busy="true">
            <div className="flex items-center gap-2 text-xs font-medium text-indigo-600 dark:text-indigo-400">
              <Sparkles className="h-3.5 w-3.5 animate-pulse" />
              <span>AI sedang menyusun rekomendasi modul belajar tambahan sesuai topik nilaimu...</span>
            </div>
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {[0, 1].map((idx) => (
                <div
                  key={idx}
                  className="animate-pulse space-y-3 rounded-lg border border-slate-200 p-4 dark:border-slate-800"
                >
                  <div className="h-3 w-1/3 rounded bg-slate-200 dark:bg-slate-800" />
                  <div className="h-4 w-4/5 rounded bg-slate-200 dark:bg-slate-800" />
                  <div className="h-3 w-full rounded bg-slate-100 dark:bg-slate-800/70" />
                  <div className="h-3 w-5/6 rounded bg-slate-100 dark:bg-slate-800/70" />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Explicit Error State (never masked with mock data) */}
        {!loading && errorMessage && (
          <div className="flex flex-col items-start justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50/70 p-4 sm:flex-row sm:items-center dark:border-rose-900/60 dark:bg-rose-950/30">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <div>
                <p className="text-xs font-semibold text-rose-900 dark:text-rose-200">
                  Gagal menyusun rekomendasi modul AI
                </p>
                <p className="mt-0.5 text-xs text-rose-700 dark:text-rose-300">{errorMessage}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                void fetchRecommendations(belowAverageTopics.length > 0 ? 'remedial' : 'enrichment', {
                  bypassCache: true,
                  notify: true,
                })
              }
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300 dark:hover:bg-rose-950/60"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Coba Lagi</span>
            </button>
          </div>
        )}

        {/* AI Summary & Recommended Modules */}
        {!loading && aiResult && aiResult.recommendations.length > 0 && (
          <div className="space-y-4">
            {/* Summary Insight */}
            {aiResult.summaryInsight && (
              <div className="flex items-start gap-2.5 rounded-lg border border-indigo-200/80 bg-indigo-50/60 px-4 py-3 dark:border-indigo-900/60 dark:bg-indigo-950/25">
                <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                <p className="text-xs leading-relaxed text-indigo-950 dark:text-indigo-200">
                  {aiResult.summaryInsight}
                </p>
              </div>
            )}

            {/* Module Cards */}
            <div className="space-y-3">
              {aiResult.recommendations.map((rec) => {
                const isExpanded = Boolean(expandedIds[rec.id]);
                const isHintVisible = Boolean(revealedHintIds[rec.id]);
                const isCompleted = completedKeys.has(getCompletionKey(rec));
                const matchedTopic = findMatchingTopic(rec);

                const priorityTone =
                  rec.priority === 'Tinggi'
                    ? 'text-rose-600 dark:text-rose-400'
                    : rec.priority === 'Pengayaan'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400';

                return (
                  <article
                    key={rec.id}
                    className={`rounded-lg border transition-colors ${
                      isCompleted
                        ? 'border-emerald-200 bg-emerald-50/30 dark:border-emerald-900/50 dark:bg-emerald-950/15'
                        : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/80'
                    }`}
                  >
                    {/* Card Header */}
                    <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className={`font-semibold ${priorityTone}`}>
                            Prioritas {rec.priority}
                          </span>
                          <span>·</span>
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            {rec.subjectName}
                          </span>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Clock className="h-3 w-3" />
                            {rec.estimatedMinutes} menit
                          </span>
                        </div>

                        <h4
                          className={`text-sm font-semibold ${
                            isCompleted
                              ? 'text-slate-500 line-through dark:text-slate-400'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {rec.moduleTitle}
                        </h4>

                        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                          {rec.whyRecommended}
                        </p>

                        {matchedTopic && (
                          <p className="pt-0.5 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                            Acuan: {matchedTopic.topicTitle} · Nilai kamu{' '}
                            <strong className="font-semibold text-slate-700 dark:text-slate-200">
                              {formatScoreId(matchedTopic.studentScore)}
                            </strong>{' '}
                            vs rata-rata kelas{' '}
                            <strong className="font-semibold text-slate-700 dark:text-slate-200">
                              {formatScoreId(matchedTopic.classAverage)}
                            </strong>
                          </p>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleCompleted(rec)}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                            isCompleted
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                          }`}
                        >
                          {isCompleted ? (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          ) : (
                            <Circle className="h-3.5 w-3.5" />
                          )}
                          <span>{isCompleted ? 'Selesai' : 'Tandai Selesai'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => toggleExpanded(rec.id)}
                          aria-expanded={isExpanded}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          <span>{isExpanded ? 'Tutup' : 'Pelajari'}</span>
                          {isExpanded ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Expandable Study Guide */}
                    {isExpanded && (
                      <div className="space-y-4 border-t border-slate-200/80 bg-slate-50/50 px-4 py-4 dark:border-slate-800 dark:bg-slate-950/30">
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                          {/* Key Concepts */}
                          <div>
                            <h5 className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                              Konsep Inti yang Perlu Dikuasai
                            </h5>
                            <ul className="mt-2 space-y-1.5">
                              {rec.keyConcepts.map((concept, idx) => (
                                <li
                                  key={idx}
                                  className="flex items-start gap-2 text-xs leading-relaxed text-slate-700 dark:text-slate-300"
                                >
                                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-500" />
                                  <span>{concept}</span>
                                </li>
                              ))}
                            </ul>
                          </div>

                          {/* Study Steps */}
                          <div>
                            <h5 className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                              Langkah Belajar Mandiri
                            </h5>
                            <ol className="mt-2 space-y-1.5">
                              {rec.studySteps.map((step, idx) => (
                                <li
                                  key={idx}
                                  className="flex items-start gap-2 text-xs leading-relaxed text-slate-700 dark:text-slate-300"
                                >
                                  <span className="shrink-0 font-semibold text-indigo-600 tabular-nums dark:text-indigo-400">
                                    {idx + 1}.
                                  </span>
                                  <span>{step}</span>
                                </li>
                              ))}
                            </ol>
                          </div>
                        </div>

                        {/* Mini Practice Question */}
                        {rec.miniPracticeQuestion && (
                          <div className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                                Latihan Cepat (Cek Pemahaman)
                              </span>
                              {rec.miniPracticeHint && (
                                <button
                                  type="button"
                                  onClick={() => toggleHint(rec.id)}
                                  className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 dark:hover:text-indigo-300"
                                >
                                  {isHintVisible ? (
                                    <>
                                      <EyeOff className="h-3.5 w-3.5" />
                                      <span>Sembunyikan Pembahasan</span>
                                    </>
                                  ) : (
                                    <>
                                      <Eye className="h-3.5 w-3.5" />
                                      <span>Lihat Petunjuk & Pembahasan</span>
                                    </>
                                  )}
                                </button>
                              )}
                            </div>
                            <p className="mt-1.5 text-xs leading-relaxed font-medium text-slate-800 dark:text-slate-100">
                              {rec.miniPracticeQuestion}
                            </p>
                            {isHintVisible && rec.miniPracticeHint && (
                              <div className="mt-2.5 border-t border-slate-100 pt-2.5 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:text-slate-300">
                                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                  Pembahasan:{' '}
                                </span>
                                {rec.miniPracticeHint}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Quick Action Links */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {rec.matchedSchoolModuleTitle ? (
                              <span>
                                Modul PKBM terkait:{' '}
                                <strong className="font-medium text-slate-700 dark:text-slate-200">
                                  {rec.matchedSchoolModuleTitle}
                                </strong>
                              </span>
                            ) : (
                              <span>Gunakan materi ini sebagai panduan belajar mandiri tambahan.</span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onNavigate('online-classes')}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                            >
                              <BookOpen className="h-3.5 w-3.5" />
                              <span>Buka Kelas Online</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onNavigate('tasks')}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                            >
                              <FileText className="h-3.5 w-3.5" />
                              <span>Tinjau Tugas</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
