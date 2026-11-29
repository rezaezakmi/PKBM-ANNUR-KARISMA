import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ClipboardEdit,
  Loader2,
  MessageSquare,
  Search,
  Send,
  X,
} from 'lucide-react';
import {
  AttendanceSession,
  Classroom,
  DirectMessageTopic,
  GradeRecord,
  MonthlyActivityProgressLog,
  MonthlyProgressCategory,
  PageRoute,
  PaketType,
  Student,
  Subject,
  TaskSubmission,
  Teacher,
  TeacherTask,
  UserProfile,
} from '../../types/siakad';
import {
  resolveStudentPlacement,
  stripPaketPrefixFromClassName,
} from '../../utils/excelUtils';

type EarlyWarningFilter = 'all' | 'attendance' | 'task_kkm' | 'dual';
type RiskPriority = 'critical' | 'high' | 'moderate';

interface BelowKkmTaskDetail {
  title: string;
  subjectName: string;
  score: number;
  kkm: number;
}

interface FlaggedAcademicStudent {
  student: Student;
  paket: PaketType;
  classId: string;
  className: string;
  homeroomTeacherName: string;
  homeroomTeacher?: Teacher;
  attendanceRate: number | null;
  hadirCount: number;
  alpaCount: number;
  totalAttendanceRecords: number;
  isLowAttendance: boolean;
  avgTaskScore: number | null;
  lowestTaskScore: number | null;
  effectiveKkm: number;
  belowKkmTasks: BelowKkmTaskDetail[];
  revisionTaskCount: number;
  isTaskBelowKkm: boolean;
  priority: RiskPriority;
  priorityLabel: string;
  triggerSummary: string;
}

interface PrincipalAcademicEarlyWarningPanelProps {
  principalUid: string;
  principalName: string;
  selectedProgram: 'Semua' | PaketType;
  students: Student[];
  teachers: Teacher[];
  classes: Classroom[];
  subjects: Subject[];
  attendanceSessions: AttendanceSession[];
  tasks: TeacherTask[];
  taskSubmissions: TaskSubmission[];
  gradeRecords: GradeRecord[];
  onSaveFollowUpLog: (item: {
    monthKey: string;
    studentId: string;
    studentUid?: string;
    studentName: string;
    studentNis: string;
    paket: PaketType;
    classId: string;
    className: string;
    subjectName: string;
    category: MonthlyProgressCategory;
    progressPercent: number;
    summaryNote: string;
    followUpPlan: string;
    teacherId?: string;
    teacherName?: string;
  }) => Promise<{ log: MonthlyActivityProgressLog; savedOffline: boolean }>;
  onSendDirectMessage: (payload: {
    threadId: string;
    recipientUid: string;
    recipientName: string;
    recipientRole: UserProfile['role'];
    participantUids: string[];
    studentId: string;
    teacherId: string;
    className: string;
    paket: PaketType;
    topic: DirectMessageTopic;
    contextTitle: string;
    message: string;
  }) => Promise<unknown>;
  onNavigate: (route: PageRoute) => void;
  onToast: (title: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

const ATTENDANCE_MIN_THRESHOLD = 75;
const DEFAULT_KKM = 75;

const FOLLOW_UP_TEMPLATES = [
  'Koordinasi dengan wali kelas & hubungi orang tua/wali untuk evaluasi kehadiran.',
  'Jadwalkan pendampingan remedial tugas bersama tutor mata pelajaran terkait.',
  'Lakukan sesi konseling belajar personal dan pantau progres mingguan.',
];

function normalizeText(value?: string): string {
  return (value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function getCurrentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export const PrincipalAcademicEarlyWarningPanel: React.FC<
  PrincipalAcademicEarlyWarningPanelProps
> = ({
  principalUid,
  principalName,
  selectedProgram,
  students,
  teachers,
  classes,
  subjects,
  attendanceSessions,
  tasks,
  taskSubmissions,
  gradeRecords,
  onSaveFollowUpLog,
  onSendDirectMessage,
  onNavigate,
  onToast,
}) => {
  const [filterMode, setFilterMode] = useState<EarlyWarningFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [paketLocalFilter, setPaketLocalFilter] = useState<'Semua' | PaketType>('Semua');

  const [activeActionStudentId, setActiveActionStudentId] = useState<string | null>(null);
  const [followUpText, setFollowUpText] = useState('');
  const [savingFollowUp, setSavingFollowUp] = useState(false);
  const [sendingMessageId, setSendingMessageId] = useState<string | null>(null);

  const effectivePaketFilter: 'Semua' | PaketType =
    selectedProgram !== 'Semua' ? selectedProgram : paketLocalFilter;

  const subjectKkmLookup = useMemo(() => {
    const byId = new Map<string, number>();
    const byName = new Map<string, number>();
    subjects.forEach((subj) => {
      const kkmVal = Number(subj.kkm) || DEFAULT_KKM;
      byId.set(subj.id, kkmVal);
      byName.set(normalizeText(subj.name), kkmVal);
    });
    return { byId, byName };
  }, [subjects]);

  const taskById = useMemo(() => {
    const map = new Map<string, TeacherTask>();
    tasks.forEach((t) => map.set(t.id, t));
    return map;
  }, [tasks]);

  const activeStudentsInScope = useMemo(() => {
    return students.filter((student) => {
      if (student.status !== 'Aktif') return false;
      const placement = resolveStudentPlacement(student, classes);
      if (effectivePaketFilter !== 'Semua' && placement.paket !== effectivePaketFilter) {
        return false;
      }
      return true;
    });
  }, [students, classes, effectivePaketFilter]);

  const flaggedStudents = useMemo<FlaggedAcademicStudent[]>(() => {
    const results: FlaggedAcademicStudent[] = [];

    for (const student of activeStudentsInScope) {
      const placement = resolveStudentPlacement(student, classes);
      const cleanClassName = stripPaketPrefixFromClassName(placement.className);
      const normNis = normalizeText(student.nis);
      const normName = normalizeText(student.fullName);

      const classroom = classes.find(
        (c) =>
          c.id === placement.classId ||
          (c.paket === placement.paket &&
            normalizeText(stripPaketPrefixFromClassName(c.name)) === normalizeText(cleanClassName))
      );

      const homeroomTeacher = teachers.find(
        (t) =>
          (classroom?.homeroomTeacherId && t.id === classroom.homeroomTeacherId) ||
          (classroom?.homeroomTeacherName &&
            normalizeText(t.fullName) === normalizeText(classroom.homeroomTeacherName))
      );

      // 1. Attendance calculation (< 75%)
      let hadirCount = 0;
      let alpaCount = 0;
      let totalAttendanceRecords = 0;

      for (const session of attendanceSessions) {
        const rec = session.records.find(
          (r) =>
            r.studentId === student.id ||
            (normNis && normalizeText(r.studentNis) === normNis) ||
            normalizeText(r.studentName) === normName
        );
        if (rec) {
          totalAttendanceRecords += 1;
          if (rec.status === 'Hadir') hadirCount += 1;
          if (rec.status === 'Alpa') alpaCount += 1;
        }
      }

      const attendanceRate =
        totalAttendanceRecords > 0
          ? Math.round((hadirCount / totalAttendanceRecords) * 100)
          : null;
      const isLowAttendance =
        attendanceRate !== null && attendanceRate < ATTENDANCE_MIN_THRESHOLD;

      // 2. Task scores vs KKM
      const belowKkmTasks: BelowKkmTaskDetail[] = [];
      const taskScoreSamples: number[] = [];
      const kkmSamples: number[] = [];
      let revisionTaskCount = 0;

      const studentTaskSubs = taskSubmissions.filter(
        (sub) =>
          sub.studentId === student.id ||
          (student.ownerUid && sub.studentUid === student.ownerUid) ||
          (normNis && normalizeText(sub.studentNis) === normNis)
      );

      const subjectsFlaggedFromSubmissions = new Set<string>();

      for (const sub of studentTaskSubs) {
        if (sub.status === 'Revisi') {
          revisionTaskCount += 1;
        }
        const isGraded = sub.status === 'Sudah Dinilai' || (Number(sub.score) > 0 && sub.gradedAt);
        if (!isGraded) continue;

        const parentTask = taskById.get(sub.taskId);
        const maxScore = Number(parentTask?.maxScore) || 100;
        const rawScore = Number(sub.score) || 0;
        const normalizedScore =
          maxScore > 0 && maxScore !== 100
            ? Math.round((rawScore / maxScore) * 100)
            : Math.round(rawScore);

        const kkm =
          subjectKkmLookup.byId.get(sub.subjectId) ||
          subjectKkmLookup.byName.get(normalizeText(sub.subjectName)) ||
          DEFAULT_KKM;

        taskScoreSamples.push(normalizedScore);
        kkmSamples.push(kkm);

        if (normalizedScore < kkm) {
          belowKkmTasks.push({
            title: sub.taskTitle || 'Tugas',
            subjectName: sub.subjectName || 'Umum',
            score: normalizedScore,
            kkm,
          });
          subjectsFlaggedFromSubmissions.add(normalizeText(sub.subjectName));
        }
      }

      // Also check GradeRecord.tugas against GradeRecord.kkm
      const studentGrades = gradeRecords.filter(
        (g) =>
          g.studentId === student.id ||
          (normNis && normalizeText(g.studentNis) === normNis)
      );

      for (const g of studentGrades) {
        const tugasVal = Number(g.tugas) || 0;
        if (tugasVal <= 0) continue;
        const kkm = Number(g.kkm) || DEFAULT_KKM;
        taskScoreSamples.push(tugasVal);
        kkmSamples.push(kkm);

        if (tugasVal < kkm && !subjectsFlaggedFromSubmissions.has(normalizeText(g.subjectName))) {
          belowKkmTasks.push({
            title: 'Nilai Tugas Semester',
            subjectName: g.subjectName || 'Mata Pelajaran',
            score: Math.round(tugasVal),
            kkm,
          });
        }
      }

      const avgTaskScore =
        taskScoreSamples.length > 0
          ? Math.round(
              (taskScoreSamples.reduce((a, b) => a + b, 0) / taskScoreSamples.length) * 10
            ) / 10
          : null;
      const lowestTaskScore =
        taskScoreSamples.length > 0 ? Math.min(...taskScoreSamples) : null;
      const effectiveKkm =
        kkmSamples.length > 0
          ? Math.round(kkmSamples.reduce((a, b) => a + b, 0) / kkmSamples.length)
          : DEFAULT_KKM;

      const isTaskBelowKkm =
        belowKkmTasks.length > 0 || (avgTaskScore !== null && avgTaskScore < effectiveKkm);

      if (!isLowAttendance && !isTaskBelowKkm) continue;

      let priority: RiskPriority = 'moderate';
      let priorityLabel = 'Perlu Pantauan';
      if (isLowAttendance && isTaskBelowKkm) {
        priority = 'critical';
        priorityLabel = 'Kritis (Ganda)';
      } else if (
        (attendanceRate !== null && attendanceRate < 60) ||
        (lowestTaskScore !== null && lowestTaskScore < 60) ||
        belowKkmTasks.length >= 2
      ) {
        priority = 'high';
        priorityLabel = 'Prioritas Tinggi';
      }

      const reasons: string[] = [];
      if (isLowAttendance && attendanceRate !== null) {
        reasons.push(
          `Kehadiran ${attendanceRate}% (${hadirCount}/${totalAttendanceRecords} sesi${
            alpaCount > 0 ? `, ${alpaCount} alpa` : ''
          })`
        );
      }
      if (isTaskBelowKkm) {
        if (belowKkmTasks.length > 0) {
          const sample = belowKkmTasks[0];
          reasons.push(
            `${belowKkmTasks.length} tugas < KKM (${sample.subjectName}: ${sample.score}/${sample.kkm})`
          );
        } else if (avgTaskScore !== null) {
          reasons.push(`Rata-rata tugas ${avgTaskScore.toFixed(1)} < KKM ${effectiveKkm}`);
        }
      }

      results.push({
        student,
        paket: placement.paket,
        classId: placement.classId,
        className: cleanClassName,
        homeroomTeacherName:
          homeroomTeacher?.fullName || classroom?.homeroomTeacherName || 'Belum ditetapkan',
        homeroomTeacher,
        attendanceRate,
        hadirCount,
        alpaCount,
        totalAttendanceRecords,
        isLowAttendance,
        avgTaskScore,
        lowestTaskScore,
        effectiveKkm,
        belowKkmTasks,
        revisionTaskCount,
        isTaskBelowKkm,
        priority,
        priorityLabel,
        triggerSummary: reasons.join(' · '),
      });
    }

    const priorityWeight: Record<RiskPriority, number> = {
      critical: 3,
      high: 2,
      moderate: 1,
    };

    return results.sort((a, b) => {
      if (priorityWeight[b.priority] !== priorityWeight[a.priority]) {
        return priorityWeight[b.priority] - priorityWeight[a.priority];
      }
      const aMin = Math.min(a.attendanceRate ?? 100, a.lowestTaskScore ?? 100);
      const bMin = Math.min(b.attendanceRate ?? 100, b.lowestTaskScore ?? 100);
      return aMin - bMin;
    });
  }, [
    activeStudentsInScope,
    classes,
    teachers,
    attendanceSessions,
    taskSubmissions,
    taskById,
    subjectKkmLookup,
    gradeRecords,
  ]);

  const counts = useMemo(() => {
    const lowAttendanceCount = flaggedStudents.filter((f) => f.isLowAttendance).length;
    const lowTaskCount = flaggedStudents.filter((f) => f.isTaskBelowKkm).length;
    const dualRiskCount = flaggedStudents.filter(
      (f) => f.isLowAttendance && f.isTaskBelowKkm
    ).length;
    const totalAlpa = flaggedStudents.reduce((sum, f) => sum + f.alpaCount, 0);
    const totalBelowKkmTasks = flaggedStudents.reduce(
      (sum, f) => sum + Math.max(f.belowKkmTasks.length, f.isTaskBelowKkm ? 1 : 0),
      0
    );
    const pctOfActive =
      activeStudentsInScope.length > 0
        ? Math.round((flaggedStudents.length / activeStudentsInScope.length) * 100)
        : 0;
    return {
      total: flaggedStudents.length,
      lowAttendanceCount,
      lowTaskCount,
      dualRiskCount,
      totalAlpa,
      totalBelowKkmTasks,
      pctOfActive,
    };
  }, [flaggedStudents, activeStudentsInScope.length]);

  const visibleStudents = useMemo(() => {
    const q = normalizeText(searchQuery);
    return flaggedStudents.filter((item) => {
      if (filterMode === 'attendance' && !item.isLowAttendance) return false;
      if (filterMode === 'task_kkm' && !item.isTaskBelowKkm) return false;
      if (filterMode === 'dual' && !(item.isLowAttendance && item.isTaskBelowKkm)) return false;
      if (!q) return true;
      return (
        normalizeText(item.student.fullName).includes(q) ||
        normalizeText(item.student.nis).includes(q) ||
        normalizeText(item.className).includes(q) ||
        normalizeText(item.homeroomTeacherName).includes(q) ||
        normalizeText(item.triggerSummary).includes(q)
      );
    });
  }, [flaggedStudents, filterMode, searchQuery]);

  const openFollowUpEditor = (item: FlaggedAcademicStudent) => {
    if (activeActionStudentId === item.student.id) {
      setActiveActionStudentId(null);
      return;
    }
    setActiveActionStudentId(item.student.id);
    if (item.isLowAttendance && item.isTaskBelowKkm) {
      setFollowUpText(
        'Koordinasi wali kelas, hubungi orang tua/wali terkait kehadiran, dan jadwalkan remedial tugas bersama tutor.'
      );
    } else if (item.isLowAttendance) {
      setFollowUpText(FOLLOW_UP_TEMPLATES[0]);
    } else {
      setFollowUpText(FOLLOW_UP_TEMPLATES[1]);
    }
  };

  const handleSaveProactiveFollowUp = async (item: FlaggedAcademicStudent) => {
    const cleanPlan = followUpText.trim();
    if (!cleanPlan) {
      onToast('Tuliskan rencana tindak lanjut pembinaan terlebih dahulu.', 'warning');
      return;
    }
    setSavingFollowUp(true);
    try {
      const progressEstimate = Math.min(
        100,
        Math.max(
          20,
          Math.round(
            ((item.attendanceRate ?? 75) + (item.avgTaskScore ?? item.effectiveKkm)) / 2
          )
        )
      );
      const primarySubject =
        item.belowKkmTasks[0]?.subjectName || 'Pembinaan Akademik & Kehadiran';
      const result = await onSaveFollowUpLog({
        monthKey: getCurrentMonthKey(),
        studentId: item.student.id,
        studentUid: item.student.ownerUid || undefined,
        studentName: item.student.fullName,
        studentNis: item.student.nis,
        paket: item.paket,
        classId: item.classId,
        className: item.className,
        subjectName: primarySubject,
        category: 'Pendampingan Khusus',
        progressPercent: progressEstimate,
        summaryNote: `Peringatan Dini Akademik (${item.priorityLabel}): ${item.triggerSummary}.`,
        followUpPlan: cleanPlan,
        teacherId: item.homeroomTeacher?.id || principalUid,
        teacherName: principalName,
      });
      setActiveActionStudentId(null);
      setFollowUpText('');
      onToast(
        result.savedOffline
          ? `Tindak lanjut untuk ${item.student.fullName} disimpan ke lokal (IndexedDB) dan akan tersinkron otomatis.`
          : `Tindak lanjut pembinaan untuk ${item.student.fullName} berhasil dicatat.`,
        'success'
      );
    } catch (err) {
      console.error(err);
      onToast('Gagal menyimpan catatan tindak lanjut pembinaan.', 'error');
    } finally {
      setSavingFollowUp(false);
    }
  };

  const handleSendProactiveMessage = async (item: FlaggedAcademicStudent) => {
    const targetTeacherUid = item.homeroomTeacher?.ownerUid;
    const targetStudentUid = item.student.ownerUid;

    if (!targetTeacherUid && !targetStudentUid) {
      onToast(
        `Membuka ruang pesan untuk koordinasi pembinaan ${item.student.fullName}.`,
        'info'
      );
      onNavigate('chat');
      return;
    }

    const useTeacher = Boolean(targetTeacherUid && targetTeacherUid !== principalUid);
    const recipientUid = useTeacher ? targetTeacherUid! : targetStudentUid!;
    const recipientName = useTeacher ? item.homeroomTeacherName : item.student.fullName;
    const recipientRole: UserProfile['role'] = useTeacher ? 'guru' : 'murid';

    if (!recipientUid || recipientUid === principalUid) {
      onNavigate('chat');
      return;
    }

    setSendingMessageId(item.student.id);
    try {
      const sortedParticipants = [principalUid, recipientUid].sort();
      const threadId = `ews_${sortedParticipants.join('_')}_${item.student.id}`;
      const messageBody = useTeacher
        ? `Mohon tindak lanjut pembinaan untuk warga belajar ${item.student.fullName} (${item.paket} ${item.className}) terkait indikator Peringatan Dini Akademik: ${item.triggerSummary}. Terima kasih.`
        : `Halo ${item.student.fullName}, Kepala PKBM memantau capaian belajar saat ini (${item.triggerSummary}). Mohon segera berkoordinasi dengan wali kelas/tutor untuk pendampingan belajar agar dapat mencapai target KKM.`;

      await onSendDirectMessage({
        threadId,
        recipientUid,
        recipientName,
        recipientRole,
        participantUids: sortedParticipants,
        studentId: item.student.id,
        teacherId: item.homeroomTeacher?.id || '',
        className: item.className,
        paket: item.paket,
        topic: item.isTaskBelowKkm ? 'Tugas' : 'Umum',
        contextTitle: `Peringatan Dini Akademik · ${item.student.fullName}`,
        message: messageBody,
      });

      onToast(
        `Pesan tindak lanjut proaktif berhasil dikirim ke ${recipientName}.`,
        'success'
      );
    } catch (err) {
      console.error(err);
      onToast('Gagal mengirim pesan langsung. Anda dapat melanjutkan melalui menu Pesan.', 'error');
      onNavigate('chat');
    } finally {
      setSendingMessageId(null);
    }
  };

  const filterTabs: Array<{ id: EarlyWarningFilter; label: string; count: number }> = [
    { id: 'all', label: 'Semua', count: counts.total },
    { id: 'attendance', label: 'Kehadiran < 75%', count: counts.lowAttendanceCount },
    { id: 'task_kkm', label: 'Tugas < KKM', count: counts.lowTaskCount },
    { id: 'dual', label: 'Risiko Ganda', count: counts.dualRiskCount },
  ];

  return (
    <section
      aria-label="Peringatan Dini Akademik"
      className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 py-4 sm:px-6 sm:py-5 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-rose-700 dark:text-rose-400">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span className="text-xs font-semibold uppercase tracking-wider">
              Intervensi Proaktif Akademik
            </span>
          </div>
          <h2 className="mt-1 font-display text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
            Peringatan Dini Akademik
          </h2>
          <p className="mt-0.5 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Warga belajar aktif dengan tingkat kehadiran di bawah {ATTENDANCE_MIN_THRESHOLD}% atau
            nilai tugas di bawah KKM ·{' '}
            {effectivePaketFilter === 'Semua'
              ? 'Semua Program (Paket A, B, C)'
              : `Cakupan ${effectivePaketFilter}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs self-start lg:self-auto shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('attendance')}
            className="inline-flex items-center gap-1 font-semibold text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-400 whitespace-nowrap"
          >
            <span>Rekap Presensi</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('tasks')}
            className="inline-flex items-center gap-1 font-semibold text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-400 whitespace-nowrap"
          >
            <span>Penilaian Tugas</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('monthly-report')}
            className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap"
          >
            <span>Laporan Bulanan</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 4-Column Flat Hairline-Divided Alert Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-slate-200 dark:divide-slate-800 border-b border-slate-200 dark:border-slate-800">
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Total Perlu Tindakan
          </p>
          <p
            className={`mt-1.5 font-display text-2xl font-bold tabular-nums ${
              counts.total > 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {counts.total}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {counts.pctOfActive}% dari {activeStudentsInScope.length} siswa aktif
          </p>
        </div>

        <div className="px-5 py-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Kehadiran &lt; {ATTENDANCE_MIN_THRESHOLD}%
          </p>
          <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {counts.lowAttendanceCount}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Total {counts.totalAlpa} catatan alpa terekam
          </p>
        </div>

        <div className="px-5 py-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Nilai Tugas &lt; KKM
          </p>
          <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {counts.lowTaskCount}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {counts.totalBelowKkmTasks} nilai tugas di bawah batas KKM
          </p>
        </div>

        <div className="px-5 py-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Risiko Ganda (Kritis)
          </p>
          <p
            className={`mt-1.5 font-display text-2xl font-bold tabular-nums ${
              counts.dualRiskCount > 0
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-slate-900 dark:text-white'
            }`}
          >
            {counts.dualRiskCount}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Kehadiran rendah &amp; tugas di bawah KKM
          </p>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="px-5 py-3 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Filter pemicu peringatan dini akademik"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800 overflow-x-auto self-start"
        >
          {filterTabs.map((tab) => {
            const isActive = filterMode === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={isActive}
                onClick={() => setFilterMode(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span>{tab.label}</span>
                <span className="text-slate-400 dark:text-slate-500 tabular-nums">{tab.count}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {selectedProgram === 'Semua' && (
            <select
              aria-label="Filter paket peringatan dini"
              value={paketLocalFilter}
              onChange={(e) => setPaketLocalFilter(e.target.value as 'Semua' | PaketType)}
              className="px-3 py-1.5 text-xs font-medium rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
            >
              <option value="Semua">Semua Paket</option>
              <option value="Paket A">Paket A</option>
              <option value="Paket B">Paket B</option>
              <option value="Paket C">Paket C</option>
            </select>
          )}

          <div className="relative min-w-[220px] flex-1 sm:flex-initial">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama siswa, NIS, atau rombel..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
            />
          </div>
        </div>
      </div>

      {/* Table Body */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[860px]">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <th className="py-3 px-5">Warga Belajar</th>
              <th className="py-3 px-3">Rombel &amp; Wali Kelas</th>
              <th className="py-3 px-3 text-right">Kehadiran</th>
              <th className="py-3 px-3 text-right">Nilai Tugas / KKM</th>
              <th className="py-3 px-4">Pemicu Peringatan</th>
              <th className="py-3 px-3">Prioritas</th>
              <th className="py-3 px-5 text-right">Tindakan Proaktif</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
            {visibleStudents.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 px-5 text-center">
                  <div className="inline-flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-semibold text-sm">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      {counts.total === 0
                        ? 'Seluruh warga belajar aktif memiliki kehadiran ≥ 75% dan nilai tugas memenuhi KKM.'
                        : 'Tidak ada warga belajar yang sesuai dengan filter pencarian saat ini.'}
                    </span>
                  </div>
                </td>
              </tr>
            ) : (
              visibleStudents.map((item) => {
                const isEditingFollowUp = activeActionStudentId === item.student.id;
                const isSendingMsg = sendingMessageId === item.student.id;

                return (
                  <React.Fragment key={item.student.id}>
                    <tr className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="py-3.5 px-5">
                        <p className="font-semibold text-slate-900 dark:text-white">
                          {item.student.fullName}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          NIS {item.student.nis}
                          {item.student.guardianName ? ` · Wali: ${item.student.guardianName}` : ''}
                        </p>
                      </td>

                      <td className="py-3.5 px-3">
                        <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                          {item.paket} · {item.className}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {item.homeroomTeacherName}
                        </p>
                      </td>

                      <td className="py-3.5 px-3 text-right tabular-nums">
                        <p
                          className={`font-semibold ${
                            item.isLowAttendance
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {item.attendanceRate !== null ? `${item.attendanceRate}%` : '—'}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {item.totalAttendanceRecords > 0
                            ? `${item.hadirCount}/${item.totalAttendanceRecords} sesi`
                            : 'Belum ada sesi'}
                        </p>
                      </td>

                      <td className="py-3.5 px-3 text-right tabular-nums">
                        <p
                          className={`font-semibold ${
                            item.isTaskBelowKkm
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {item.avgTaskScore !== null
                            ? `${item.avgTaskScore.toFixed(1)} / ${item.effectiveKkm}`
                            : '—'}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {item.belowKkmTasks.length > 0
                            ? `${item.belowKkmTasks.length} tugas < KKM`
                            : item.revisionTaskCount > 0
                              ? `${item.revisionTaskCount} tugas revisi`
                              : 'Memenuhi KKM'}
                        </p>
                      </td>

                      <td className="py-3.5 px-4 text-xs text-slate-700 dark:text-slate-300 max-w-xs">
                        {item.triggerSummary}
                      </td>

                      <td className="py-3.5 px-3 text-xs font-semibold whitespace-nowrap">
                        <span
                          className={
                            item.priority === 'critical'
                              ? 'text-rose-700 dark:text-rose-400'
                              : item.priority === 'high'
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-slate-600 dark:text-slate-300'
                          }
                        >
                          {item.priorityLabel}
                        </span>
                      </td>

                      <td className="py-3.5 px-5 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => openFollowUpEditor(item)}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                              isEditingFollowUp
                                ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900 dark:border-slate-100'
                                : 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 border-emerald-600/30 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                            }`}
                          >
                            {isEditingFollowUp ? (
                              <X className="w-3.5 h-3.5" />
                            ) : (
                              <ClipboardEdit className="w-3.5 h-3.5" />
                            )}
                            <span>{isEditingFollowUp ? 'Tutup' : 'Catat Pembinaan'}</span>
                          </button>

                          <button
                            type="button"
                            disabled={isSendingMsg}
                            onClick={() => handleSendProactiveMessage(item)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap"
                          >
                            {isSendingMsg ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <MessageSquare className="w-3.5 h-3.5" />
                            )}
                            <span>Kirim Pesan</span>
                          </button>
                        </div>
                      </td>
                    </tr>

                    {isEditingFollowUp && (
                      <tr className="bg-slate-50/90 dark:bg-slate-800/50">
                        <td colSpan={7} className="px-5 py-4">
                          <div className="space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <p className="text-xs font-semibold text-slate-900 dark:text-white">
                                  Catat Tindak Lanjut Pembinaan · {item.student.fullName} (
                                  {item.paket} {item.className})
                                </p>
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                  Tersimpan langsung ke Laporan Progres Bulanan kategori
                                  Pendampingan Khusus.
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {FOLLOW_UP_TEMPLATES.map((tpl, idx) => (
                                  <button
                                    key={idx}
                                    type="button"
                                    onClick={() => setFollowUpText(tpl)}
                                    className="px-2.5 py-1 rounded-md text-[11px] font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-emerald-500 hover:text-emerald-700 dark:hover:text-emerald-400 transition-colors"
                                  >
                                    {idx === 0
                                      ? 'Hubungi Wali'
                                      : idx === 1
                                        ? 'Remedial Tugas'
                                        : 'Konseling Belajar'}
                                  </button>
                                ))}
                              </div>
                            </div>

                            <div className="flex flex-col sm:flex-row gap-2.5">
                              <input
                                type="text"
                                value={followUpText}
                                onChange={(e) => setFollowUpText(e.target.value)}
                                placeholder="Tuliskan rencana tindakan proaktif Kepala PKBM..."
                                className="flex-1 px-3 py-2 text-xs sm:text-sm rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                              />
                              <button
                                type="button"
                                disabled={savingFollowUp}
                                onClick={() => handleSaveProactiveFollowUp(item)}
                                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white whitespace-nowrap shrink-0"
                              >
                                {savingFollowUp ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Send className="w-3.5 h-3.5" />
                                )}
                                <span>Simpan Tindak Lanjut</span>
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
};
