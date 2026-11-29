import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpenCheck,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileCheck2,
  FileText,
  GraduationCap,
  Loader2,
  Megaphone,
  MessageSquare,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import {
  Announcement,
  AttendanceSession,
  Classroom,
  ExamPackage,
  ExamSubmission,
  GradeRecord,
  IssuedDocument,
  MonthlyActivityProgressLog,
  MonthlyProgressCategory,
  PageRoute,
  PaketType,
  SchoolSettings,
  Student,
  TaskSubmission,
  Teacher,
  TeacherTask,
  TeachingAssignment,
  TeachingDocType,
  TeachingDocument,
} from '../../types/siakad';
import {
  getStudentsForClassroom,
  resolveStudentPlacement,
  sortClassesByJenjang,
  stripPaketPrefixFromClassName,
} from '../../utils/excelUtils';
import { generatePrincipalExecutiveReportPdf } from '../../utils/academicPdfUtils';

type ExecutiveTabId = 'teachers' | 'early_warning' | 'rombel' | 'supervision' | 'progress';
type TeacherFilterStatus = 'all' | 'optimal' | 'pending_review' | 'no_attendance';
type RiskFilterType = 'all' | 'attendance' | 'score' | 'tasks';
type ExamStatusFilter = 'all' | 'draft' | 'published';

interface PrincipalExecutivePanelProps {
  schoolSettings: SchoolSettings;
  principalName: string;
  selectedProgram: 'Semua' | PaketType;
  students: Student[];
  teachers: Teacher[];
  classes: Classroom[];
  assignments: TeachingAssignment[];
  attendanceSessions: AttendanceSession[];
  tasks: TeacherTask[];
  taskSubmissions: TaskSubmission[];
  exams: ExamPackage[];
  examSubmissions: ExamSubmission[];
  gradeRecords: GradeRecord[];
  teachingDocuments: TeachingDocument[];
  issuedDocuments: IssuedDocument[];
  monthlyProgressLogs: MonthlyActivityProgressLog[];
  onToggleExamPublish: (exam: ExamPackage, nextPublished: boolean) => Promise<void>;
  onBroadcastAnnouncement: (
    payload: Omit<Announcement, 'id' | 'authorName' | 'authorId' | 'publishedAt'>
  ) => Promise<void>;
  onNavigate: (route: PageRoute) => void;
  onToast: (title: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
  onExportKpiPdf?: () => Promise<void>;
}

const DOC_TYPE_LABELS: Record<TeachingDocType, string> = {
  CP: 'Capaian Pembelajaran',
  TP_ATP: 'TP & ATP',
  KKTP: 'KKTP',
  PROTA: 'Program Tahunan',
  PROSEM: 'Program Semester',
  KALDIK: 'Kalender Pendidikan',
  MODUL_AJAR: 'Modul Ajar',
};

const MONTHLY_CATEGORIES: MonthlyProgressCategory[] = [
  'Progres Akademik',
  'Kehadiran & Disiplin',
  'Pendampingan Khusus',
  'Capaian Proyek',
];

const INDONESIAN_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

function normalizeText(value?: string): string {
  return (value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function formatMonthKeyLabel(monthKey: string): string {
  const parts = monthKey.split('-');
  if (parts.length !== 2) return monthKey;
  const year = parts[0];
  const monthIdx = Number(parts[1]) - 1;
  const monthName = INDONESIAN_MONTHS[monthIdx];
  return monthName ? `${monthName} ${year}` : monthKey;
}

function getCurrentMonthKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export const PrincipalExecutivePanel: React.FC<PrincipalExecutivePanelProps> = ({
  schoolSettings,
  principalName,
  selectedProgram,
  students,
  teachers,
  classes,
  assignments,
  attendanceSessions,
  tasks,
  taskSubmissions,
  exams,
  examSubmissions,
  gradeRecords,
  teachingDocuments,
  issuedDocuments,
  monthlyProgressLogs,
  onToggleExamPublish,
  onBroadcastAnnouncement,
  onNavigate,
  onToast,
  onExportKpiPdf,
}) => {
  const [activeTab, setActiveTab] = useState<ExecutiveTabId>('teachers');

  const [teacherSearch, setTeacherSearch] = useState('');
  const [teacherFilter, setTeacherFilter] = useState<TeacherFilterStatus>('all');

  const [riskSearch, setRiskSearch] = useState('');
  const [riskFilter, setRiskFilter] = useState<RiskFilterType>('all');

  const [examFilter, setExamFilter] = useState<ExamStatusFilter>('all');
  const [examSearch, setExamSearch] = useState('');
  const [togglingExamId, setTogglingExamId] = useState<string | null>(null);

  const [progressMonth, setProgressMonth] = useState<string>('ALL');
  const [progressCategory, setProgressCategory] = useState<'ALL' | MonthlyProgressCategory>('ALL');
  const [progressSearch, setProgressSearch] = useState('');

  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingKpiPdf, setExportingKpiPdf] = useState(false);

  const [showBroadcastForm, setShowBroadcastForm] = useState(false);
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastContent, setBroadcastContent] = useState('');
  const [broadcastCategory, setBroadcastCategory] =
    useState<Announcement['category']>('Administrasi');
  const [broadcastTarget, setBroadcastTarget] = useState<Announcement['targetRole']>('Semua');
  const [broadcastPinned, setBroadcastPinned] = useState(true);
  const [sendingBroadcast, setSendingBroadcast] = useState(false);

  const matchesProgram = (paket?: PaketType | string): boolean => {
    if (selectedProgram === 'Semua') return true;
    return paket === selectedProgram;
  };

  const scopedClasses = useMemo(
    () => sortClassesByJenjang(classes.filter((c) => matchesProgram(c.paket))),
    [classes, selectedProgram]
  );

  const scopedStudents = useMemo(
    () =>
      students.filter((student) => {
        const placement = resolveStudentPlacement(student, classes);
        return matchesProgram(placement.paket);
      }),
    [students, classes, selectedProgram]
  );

  const activeScopedStudents = useMemo(
    () => scopedStudents.filter((s) => s.status === 'Aktif'),
    [scopedStudents]
  );

  const scopedAttendance = useMemo(
    () => attendanceSessions.filter((s) => matchesProgram(s.paket)),
    [attendanceSessions, selectedProgram]
  );

  const scopedTasks = useMemo(
    () => tasks.filter((t) => matchesProgram(t.paket)),
    [tasks, selectedProgram]
  );

  const scopedTaskIds = useMemo(() => new Set(scopedTasks.map((t) => t.id)), [scopedTasks]);

  const scopedTaskSubmissions = useMemo(
    () => taskSubmissions.filter((sub) => scopedTaskIds.has(sub.taskId)),
    [taskSubmissions, scopedTaskIds]
  );

  const scopedExams = useMemo(
    () => exams.filter((e) => matchesProgram(e.paket)),
    [exams, selectedProgram]
  );

  const scopedExamIds = useMemo(() => new Set(scopedExams.map((e) => e.id)), [scopedExams]);

  const scopedExamSubmissions = useMemo(
    () =>
      examSubmissions.filter(
        (sub) => scopedExamIds.has(sub.examId) || matchesProgram(sub.paket)
      ),
    [examSubmissions, scopedExamIds, selectedProgram]
  );

  const scopedGrades = useMemo(
    () => gradeRecords.filter((g) => matchesProgram(g.paket)),
    [gradeRecords, selectedProgram]
  );

  const scopedTeachingDocs = useMemo(
    () => teachingDocuments.filter((d) => matchesProgram(d.paket)),
    [teachingDocuments, selectedProgram]
  );

  const scopedProgressLogs = useMemo(
    () => monthlyProgressLogs.filter((l) => matchesProgram(l.paket)),
    [monthlyProgressLogs, selectedProgram]
  );

  const scopedAssignments = useMemo(
    () => assignments.filter((a) => matchesProgram(a.paket)),
    [assignments, selectedProgram]
  );

  // 1. Monitoring Kinerja & Kedisiplinan Guru
  const teacherMetrics = useMemo(() => {
    const activeTeachers = teachers.filter((t) => t.status === 'Aktif');
    const sourceTeachers = activeTeachers.length > 0 ? activeTeachers : teachers;

    return sourceTeachers
      .map((teacher) => {
        const normName = normalizeText(teacher.fullName);
        const matchesTeacherIdentity = (id?: string, uid?: string, name?: string) => {
          if (id && id === teacher.id) return true;
          if (uid && teacher.ownerUid && uid === teacher.ownerUid) return true;
          if (name && normalizeText(name) === normName) return true;
          return false;
        };

        const teacherAssignments = scopedAssignments.filter((a) =>
          matchesTeacherIdentity(a.teacherId, a.teacherUid, a.teacherName)
        );
        const uniqueClassIds = new Set(teacherAssignments.map((a) => a.classId || a.className));
        const homeroomClasses = scopedClasses.filter(
          (c) =>
            c.homeroomTeacherId === teacher.id ||
            normalizeText(c.homeroomTeacherName) === normName
        );
        homeroomClasses.forEach((c) => uniqueClassIds.add(c.id));

        const teacherAttendance = scopedAttendance.filter((s) =>
          matchesTeacherIdentity(s.teacherId, s.ownerUid, s.teacherName)
        );

        const teacherTasks = scopedTasks.filter((t) =>
          matchesTeacherIdentity(t.teacherId, t.teacherUid || t.ownerUid, t.teacherName)
        );
        const teacherTaskIds = new Set(teacherTasks.map((t) => t.id));

        const teacherExams = scopedExams.filter((e) =>
          matchesTeacherIdentity(undefined, e.ownerUid, e.authorName)
        );
        const teacherExamIds = new Set(teacherExams.map((e) => e.id));

        const teacherDocs = scopedTeachingDocs.filter((d) =>
          matchesTeacherIdentity(undefined, d.ownerUid, d.authorName)
        );

        const pendingTaskReviews = scopedTaskSubmissions.filter(
          (sub) =>
            teacherTaskIds.has(sub.taskId) &&
            (sub.status === 'Terkumpul' || sub.status === 'Terlambat')
        ).length;

        const pendingEssayReviews = scopedExamSubmissions.filter(
          (sub) =>
            teacherExamIds.has(sub.examId) && sub.status === 'Menunggu Nilai Uraian'
        ).length;

        const pendingReviewCount = pendingTaskReviews + pendingEssayReviews;
        const attendanceCount = teacherAttendance.length;
        const taskExamCount = teacherTasks.length + teacherExams.length;
        const docCount = teacherDocs.length;
        const classCount = uniqueClassIds.size;

        let statusKey: 'optimal' | 'pending_review' | 'no_attendance' = 'optimal';
        let statusLabel = 'Optimal';
        if (pendingReviewCount > 0) {
          statusKey = 'pending_review';
          statusLabel = `Perlu Koreksi (${pendingReviewCount})`;
        } else if (attendanceCount === 0 && (classCount > 0 || selectedProgram === 'Semua')) {
          statusKey = 'no_attendance';
          statusLabel = 'Belum Ada Presensi';
        } else if (docCount === 0 && taskExamCount === 0) {
          statusKey = 'no_attendance';
          statusLabel = 'Perlu Kelengkapan';
        }

        return {
          teacher,
          classCount,
          attendanceCount,
          taskCount: teacherTasks.length,
          examCount: teacherExams.length,
          taskExamCount,
          docCount,
          pendingTaskReviews,
          pendingEssayReviews,
          pendingReviewCount,
          statusKey,
          statusLabel,
        };
      })
      .sort((a, b) => {
        if (b.pendingReviewCount !== a.pendingReviewCount) {
          return b.pendingReviewCount - a.pendingReviewCount;
        }
        return b.attendanceCount + b.taskExamCount - (a.attendanceCount + a.taskExamCount);
      });
  }, [
    teachers,
    scopedAssignments,
    scopedClasses,
    scopedAttendance,
    scopedTasks,
    scopedExams,
    scopedTeachingDocs,
    scopedTaskSubmissions,
    scopedExamSubmissions,
    selectedProgram,
  ]);

  const filteredTeachers = useMemo(() => {
    const q = normalizeText(teacherSearch);
    return teacherMetrics.filter((row) => {
      if (teacherFilter !== 'all' && row.statusKey !== teacherFilter) return false;
      if (!q) return true;
      return (
        normalizeText(row.teacher.fullName).includes(q) ||
        normalizeText(row.teacher.nip).includes(q) ||
        normalizeText(row.teacher.specialization).includes(q)
      );
    });
  }, [teacherMetrics, teacherFilter, teacherSearch]);

  // 2. Peringatan Dini Siswa Berisiko (Early Warning System)
  const atRiskStudents = useMemo(() => {
    const results: Array<{
      student: Student;
      className: string;
      paket: PaketType;
      attendanceRate: number | null;
      attendanceCount: number;
      avgScore: number | null;
      pendingTasksCount: number;
      riskFlags: Array<'attendance' | 'score' | 'tasks'>;
      riskReasons: string[];
    }> = [];

    for (const student of activeScopedStudents) {
      const placement = resolveStudentPlacement(student, classes);
      const normNis = normalizeText(student.nis);
      const normName = normalizeText(student.fullName);

      // Attendance
      let present = 0;
      let totalRec = 0;
      for (const session of scopedAttendance) {
        const rec = session.records.find(
          (r) =>
            r.studentId === student.id ||
            (normNis && normalizeText(r.studentNis) === normNis) ||
            normalizeText(r.studentName) === normName
        );
        if (rec) {
          totalRec += 1;
          if (rec.status === 'Hadir') present += 1;
        }
      }
      const attendanceRate = totalRec > 0 ? Math.round((present / totalRec) * 100) : null;

      // Academic score (gradeRecords primary, graded examSubmissions fallback)
      const studentGrades = scopedGrades.filter(
        (g) =>
          g.studentId === student.id ||
          (normNis && normalizeText(g.studentNis) === normNis)
      );
      let avgScore: number | null = null;
      if (studentGrades.length > 0) {
        const sum = studentGrades.reduce((acc, g) => acc + (Number(g.finalScore) || 0), 0);
        avgScore = Math.round((sum / studentGrades.length) * 10) / 10;
      } else {
        const studentExams = scopedExamSubmissions.filter(
          (ex) =>
            (student.ownerUid && ex.studentUid === student.ownerUid) ||
            (normNis && normalizeText(ex.studentNis) === normNis)
        );
        if (studentExams.length > 0) {
          const sum = studentExams.reduce((acc, ex) => acc + (Number(ex.finalScore) || 0), 0);
          avgScore = Math.round((sum / studentExams.length) * 10) / 10;
        }
      }

      // Tasks targeted at student's class
      const classTasks = scopedTasks.filter(
        (t) =>
          (placement.classId && t.classId === placement.classId) ||
          normalizeText(stripPaketPrefixFromClassName(t.className)) ===
            normalizeText(stripPaketPrefixFromClassName(placement.className))
      );
      let pendingTasksCount = 0;
      for (const t of classTasks) {
        const sub = scopedTaskSubmissions.find(
          (s) =>
            s.taskId === t.id &&
            (s.studentId === student.id ||
              (student.ownerUid && s.studentUid === student.ownerUid) ||
              (normNis && normalizeText(s.studentNis) === normNis))
        );
        if (!sub || sub.status === 'Revisi') {
          pendingTasksCount += 1;
        }
      }

      const riskFlags: Array<'attendance' | 'score' | 'tasks'> = [];
      const riskReasons: string[] = [];

      if (attendanceRate !== null && attendanceRate < 75) {
        riskFlags.push('attendance');
        riskReasons.push(`Kehadiran ${attendanceRate}%`);
      }
      if (avgScore !== null && avgScore < 75) {
        riskFlags.push('score');
        riskReasons.push(`Nilai ${avgScore.toFixed(1)}`);
      }
      if (pendingTasksCount >= 2) {
        riskFlags.push('tasks');
        riskReasons.push(`${pendingTasksCount} tugas tertunda`);
      }

      if (riskFlags.length > 0) {
        results.push({
          student,
          className: `${placement.paket} · ${stripPaketPrefixFromClassName(placement.className)}`,
          paket: placement.paket,
          attendanceRate,
          attendanceCount: totalRec,
          avgScore,
          pendingTasksCount,
          riskFlags,
          riskReasons,
        });
      }
    }

    return results.sort((a, b) => {
      if (b.riskFlags.length !== a.riskFlags.length) {
        return b.riskFlags.length - a.riskFlags.length;
      }
      return (a.avgScore ?? 100) - (b.avgScore ?? 100);
    });
  }, [
    activeScopedStudents,
    classes,
    scopedAttendance,
    scopedGrades,
    scopedExamSubmissions,
    scopedTasks,
    scopedTaskSubmissions,
  ]);

  const filteredAtRisk = useMemo(() => {
    const q = normalizeText(riskSearch);
    return atRiskStudents.filter((item) => {
      if (riskFilter !== 'all' && !item.riskFlags.includes(riskFilter)) return false;
      if (!q) return true;
      return (
        normalizeText(item.student.fullName).includes(q) ||
        normalizeText(item.student.nis).includes(q) ||
        normalizeText(item.className).includes(q)
      );
    });
  }, [atRiskStudents, riskFilter, riskSearch]);

  // 3. Perbandingan Capaian Antar Rombel
  const rombelComparisons = useMemo(() => {
    return scopedClasses.map((cls) => {
      const classStudents = getStudentsForClassroom(cls, students, classes).filter(
        (s) => s.status === 'Aktif'
      );
      const classStudentIds = new Set(classStudents.map((s) => s.id));
      const cleanName = stripPaketPrefixFromClassName(cls.name);
      const normClean = normalizeText(cleanName);

      const clsSessions = scopedAttendance.filter(
        (s) =>
          s.classId === cls.id ||
          (s.paket === cls.paket &&
            normalizeText(stripPaketPrefixFromClassName(s.className)) === normClean)
      );
      let hadirTotal = 0;
      let recordTotal = 0;
      for (const ses of clsSessions) {
        hadirTotal += ses.summaryHadir;
        recordTotal += ses.summaryHadir + ses.summaryIzin + ses.summarySakit + ses.summaryAlpa;
      }
      const attendanceRate = recordTotal > 0 ? Math.round((hadirTotal / recordTotal) * 100) : null;

      const clsGrades = scopedGrades.filter(
        (g) =>
          g.classId === cls.id ||
          classStudentIds.has(g.studentId) ||
          (g.paket === cls.paket &&
            normalizeText(stripPaketPrefixFromClassName(g.className)) === normClean)
      );
      const avgScore =
        clsGrades.length > 0
          ? Math.round(
              (clsGrades.reduce((sum, g) => sum + (Number(g.finalScore) || 0), 0) /
                clsGrades.length) *
                10
            ) / 10
          : null;
      const kkmPassRate =
        clsGrades.length > 0
          ? Math.round(
              (clsGrades.filter((g) => g.isPassed || g.finalScore >= (g.kkm || 75)).length /
                clsGrades.length) *
                100
            )
          : null;

      let statusLabel = 'Data Awal';
      let statusTone: 'good' | 'warn' | 'risk' | 'muted' = 'muted';
      if (attendanceRate !== null || avgScore !== null) {
        const lowAtt = attendanceRate !== null && attendanceRate < 75;
        const lowScore = avgScore !== null && avgScore < 75;
        if (lowAtt && lowScore) {
          statusLabel = 'Perlu Evaluasi';
          statusTone = 'risk';
        } else if (lowAtt || lowScore) {
          statusLabel = 'Perlu Pantauan';
          statusTone = 'warn';
        } else {
          statusLabel = 'Baik & Terkendali';
          statusTone = 'good';
        }
      }

      return {
        id: cls.id,
        shortLabel: `${cls.paket.replace('Paket ', 'Pkt ')} ${cleanName}`,
        className: cleanName,
        paket: cls.paket,
        homeroomTeacher: cls.homeroomTeacherName || 'Belum ditetapkan',
        studentCount: classStudents.length || cls.studentCount || 0,
        attendanceRate,
        avgScore,
        kkmPassRate,
        statusLabel,
        statusTone,
      };
    });
  }, [scopedClasses, students, classes, scopedAttendance, scopedGrades]);

  const rombelChartData = useMemo(
    () =>
      rombelComparisons.slice(0, 12).map((row) => ({
        name: row.shortLabel,
        kehadiran: row.attendanceRate ?? 0,
        nilai: row.avgScore ?? 0,
      })),
    [rombelComparisons]
  );

  // 4. Supervisi Ujian & Dokumen
  const draftExamsCount = useMemo(
    () => scopedExams.filter((e) => !e.isOnlinePublished).length,
    [scopedExams]
  );
  const publishedExamsCount = useMemo(
    () => scopedExams.filter((e) => e.isOnlinePublished).length,
    [scopedExams]
  );
  const pendingEssayCount = useMemo(
    () => scopedExamSubmissions.filter((s) => s.status === 'Menunggu Nilai Uraian').length,
    [scopedExamSubmissions]
  );
  const pendingTaskReviewTotal = useMemo(
    () =>
      scopedTaskSubmissions.filter(
        (s) => s.status === 'Terkumpul' || s.status === 'Terlambat'
      ).length,
    [scopedTaskSubmissions]
  );

  const filteredExams = useMemo(() => {
    const q = normalizeText(examSearch);
    return [...scopedExams]
      .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt))
      .filter((exam) => {
        if (examFilter === 'draft' && exam.isOnlinePublished) return false;
        if (examFilter === 'published' && !exam.isOnlinePublished) return false;
        if (!q) return true;
        return (
          normalizeText(exam.title).includes(q) ||
          normalizeText(exam.mapel).includes(q) ||
          normalizeText(exam.authorName).includes(q) ||
          normalizeText(exam.kelas).includes(q)
        );
      });
  }, [scopedExams, examFilter, examSearch]);

  const teachingDocBreakdown = useMemo(() => {
    const counts = new Map<TeachingDocType, number>();
    (Object.keys(DOC_TYPE_LABELS) as TeachingDocType[]).forEach((k) => counts.set(k, 0));
    scopedTeachingDocs.forEach((doc) => {
      counts.set(doc.docType, (counts.get(doc.docType) || 0) + 1);
    });
    return (Object.keys(DOC_TYPE_LABELS) as TeachingDocType[]).map((docType) => ({
      docType,
      label: DOC_TYPE_LABELS[docType],
      count: counts.get(docType) || 0,
    }));
  }, [scopedTeachingDocs]);

  const recentIssuedDocs = useMemo(
    () =>
      [...issuedDocuments]
        .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt))
        .slice(0, 6),
    [issuedDocuments]
  );

  // 5. Rekap Catatan Progres Bulanan Guru
  const availableMonths = useMemo(() => {
    const set = new Set<string>([getCurrentMonthKey()]);
    scopedProgressLogs.forEach((l) => {
      if (l.monthKey) set.add(l.monthKey);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [scopedProgressLogs]);

  const filteredProgressLogs = useMemo(() => {
    const q = normalizeText(progressSearch);
    return [...scopedProgressLogs]
      .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt))
      .filter((log) => {
        if (progressMonth !== 'ALL' && log.monthKey !== progressMonth) return false;
        if (progressCategory !== 'ALL' && log.category !== progressCategory) return false;
        if (!q) return true;
        return (
          normalizeText(log.studentName).includes(q) ||
          normalizeText(log.teacherName).includes(q) ||
          normalizeText(log.subjectName).includes(q) ||
          normalizeText(log.className).includes(q) ||
          normalizeText(log.summaryNote).includes(q)
        );
      });
  }, [scopedProgressLogs, progressMonth, progressCategory, progressSearch]);

  const progressStats = useMemo(() => {
    const total = filteredProgressLogs.length;
    const avg =
      total > 0
        ? Math.round(
            filteredProgressLogs.reduce((acc, item) => acc + (Number(item.progressPercent) || 0), 0) /
              total
          )
        : 0;
    const pendingSync = filteredProgressLogs.filter((l) => l.localSyncState === 'pending').length;
    return { total, avg, pendingSync, synced: total - pendingSync };
  }, [filteredProgressLogs]);

  // Executive KPI Summary
  const executiveKpis = useMemo(() => {
    let totalHadir = 0;
    let totalAll = 0;
    for (const s of scopedAttendance) {
      totalHadir += s.summaryHadir;
      totalAll += s.summaryHadir + s.summaryIzin + s.summarySakit + s.summaryAlpa;
    }
    const avgAttendanceRate = totalAll > 0 ? Math.round((totalHadir / totalAll) * 100) : 0;

    const avgAcademicScore =
      scopedGrades.length > 0
        ? Math.round(
            (scopedGrades.reduce((sum, g) => sum + (Number(g.finalScore) || 0), 0) /
              scopedGrades.length) *
              10
          ) / 10
        : 0;

    const kkmPassRate =
      scopedGrades.length > 0
        ? Math.round(
            (scopedGrades.filter((g) => g.isPassed || g.finalScore >= (g.kkm || 75)).length /
              scopedGrades.length) *
              100
          )
        : 0;

    return {
      avgAttendanceRate,
      avgAcademicScore,
      kkmPassRate,
      supervisionQueue: draftExamsCount + pendingEssayCount + pendingTaskReviewTotal,
    };
  }, [
    scopedAttendance,
    scopedGrades,
    draftExamsCount,
    pendingEssayCount,
    pendingTaskReviewTotal,
  ]);

  const handleTogglePublish = async (exam: ExamPackage) => {
    const nextPublished = !exam.isOnlinePublished;
    setTogglingExamId(exam.id);
    try {
      await onToggleExamPublish(exam, nextPublished);
      onToast(
        nextPublished
          ? `Ujian "${exam.title}" diterbitkan untuk peserta didik.`
          : `Ujian "${exam.title}" ditarik kembali ke Draft.`,
        'success'
      );
    } catch (err) {
      console.error(err);
      onToast('Gagal memperbarui status penerbitan ujian.', 'error');
    } finally {
      setTogglingExamId(null);
    }
  };

  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = broadcastTitle.trim();
    const cleanContent = broadcastContent.trim();
    if (!cleanTitle || !cleanContent) {
      onToast('Judul dan isi instruksi resmi wajib diisi.', 'warning');
      return;
    }
    setSendingBroadcast(true);
    try {
      await onBroadcastAnnouncement({
        title: cleanTitle,
        content: cleanContent,
        category: broadcastCategory,
        targetRole: broadcastTarget,
        isPinned: broadcastPinned,
      });
      setBroadcastTitle('');
      setBroadcastContent('');
      setShowBroadcastForm(false);
      onToast('Instruksi resmi Kepala Sekolah berhasil dipublikasikan.', 'success');
    } catch (err) {
      console.error(err);
      onToast('Gagal mempublikasikan instruksi resmi.', 'error');
    } finally {
      setSendingBroadcast(false);
    }
  };

  const handleExportExecutivePdf = async () => {
    setExportingPdf(true);
    try {
      const fileName = await generatePrincipalExecutiveReportPdf({
        schoolSettings,
        periodLabel: `Tahun Ajaran ${schoolSettings.academicYear} · Semester ${schoolSettings.semester}`,
        programFilterLabel:
          selectedProgram === 'Semua' ? 'Seluruh Program (Paket A, B, C)' : selectedProgram,
        principalName: principalName || schoolSettings.headmasterName || 'Kepala PKBM',
        summary: {
          totalStudents: activeScopedStudents.length,
          totalTeachers: teacherMetrics.length,
          totalClasses: scopedClasses.length,
          avgAttendanceRate: executiveKpis.avgAttendanceRate,
          avgAcademicScore: executiveKpis.avgAcademicScore,
          kkmPassRate: executiveKpis.kkmPassRate,
          atRiskStudentCount: atRiskStudents.length,
          draftExamCount: draftExamsCount,
          publishedExamCount: publishedExamsCount,
          pendingEssayCount,
          teachingDocCount: scopedTeachingDocs.length,
          issuedDocCount: issuedDocuments.length,
          monthlyProgressCount: scopedProgressLogs.length,
        },
        rombelRows: rombelComparisons.map((r) => ({
          className: r.className,
          paket: r.paket,
          homeroomTeacher: r.homeroomTeacher,
          studentCount: r.studentCount,
          attendanceRate: r.attendanceRate,
          avgScore: r.avgScore,
          kkmPassRate: r.kkmPassRate,
          statusLabel: r.statusLabel,
        })),
        teacherRows: teacherMetrics.map((t) => ({
          teacherName: t.teacher.fullName,
          specialization: t.teacher.specialization || 'Tutor',
          classCount: t.classCount,
          attendanceCount: t.attendanceCount,
          taskExamCount: t.taskExamCount,
          docCount: t.docCount,
          pendingReviewCount: t.pendingReviewCount,
          statusLabel: t.statusLabel,
        })),
        atRiskRows: atRiskStudents.map((s) => ({
          studentName: s.student.fullName,
          nis: s.student.nis,
          className: s.className,
          attendanceLabel: s.attendanceRate !== null ? `${s.attendanceRate}%` : '-',
          scoreLabel: s.avgScore !== null ? s.avgScore.toFixed(1) : '-',
          pendingTasksCount: s.pendingTasksCount,
          riskReasons: s.riskReasons.join(', '),
        })),
      });
      onToast(`Laporan Eksekutif berhasil diunduh (${fileName}).`, 'success');
    } catch (err) {
      console.error(err);
      onToast('Gagal menyusun PDF Laporan Eksekutif.', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const tabs: Array<{
    id: ExecutiveTabId;
    label: string;
    count: number;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'teachers', label: 'Kinerja Guru', count: teacherMetrics.length, icon: Users },
    { id: 'early_warning', label: 'Siswa Berisiko', count: atRiskStudents.length, icon: AlertTriangle },
    { id: 'rombel', label: 'Perbandingan Rombel', count: rombelComparisons.length, icon: GraduationCap },
    { id: 'supervision', label: 'Ujian & Dokumen', count: scopedExams.length, icon: FileCheck2 },
    { id: 'progress', label: 'Progres Bulanan', count: scopedProgressLogs.length, icon: BookOpenCheck },
  ];

  return (
    <section
      aria-label="Panel Eksekutif Kepala Sekolah"
      className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden"
    >
      {/* Executive Header */}
      <div className="px-5 py-4 sm:px-6 sm:py-5 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span className="text-xs font-semibold uppercase tracking-wider">
              Supervisi Mutu & Kendali Akademik
            </span>
          </div>
          <h2 className="mt-1 font-display text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
            Panel Eksekutif Kepala Sekolah
          </h2>
          <p className="mt-0.5 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            {selectedProgram === 'Semua'
              ? 'Cakupan Semua Program (Paket A, B, C)'
              : `Cakupan ${selectedProgram}`}{' '}
            · TA {schoolSettings.academicYear} Semester {schoolSettings.semester} ·{' '}
            <span className="tabular-nums">{activeScopedStudents.length}</span> siswa aktif ·{' '}
            <span className="tabular-nums">{teacherMetrics.length}</span> guru/tutor
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowBroadcastForm((prev) => !prev)}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold border transition-colors whitespace-nowrap shrink-0 ${
              showBroadcastForm
                ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900 dark:border-slate-100'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {showBroadcastForm ? <X className="w-4 h-4" /> : <Megaphone className="w-4 h-4" />}
            <span>{showBroadcastForm ? 'Tutup Form Instruksi' : 'Kirim Instruksi Resmi'}</span>
          </button>

          {onExportKpiPdf && (
            <button
              type="button"
              disabled={exportingKpiPdf}
              onClick={async () => {
                setExportingKpiPdf(true);
                try {
                  await onExportKpiPdf();
                } finally {
                  setExportingKpiPdf(false);
                }
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold border border-emerald-600/40 dark:border-emerald-500/40 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/50 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              {exportingKpiPdf ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileText className="w-4 h-4" />
              )}
              <span>{exportingKpiPdf ? 'Menyusun KPI...' : 'Ekspor Laporan KPI'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleExportExecutivePdf}
            disabled={exportingPdf}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white transition-colors whitespace-nowrap shrink-0"
          >
            {exportingPdf ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            <span>{exportingPdf ? 'Menyusun PDF...' : 'Ekspor Laporan PDF'}</span>
          </button>
        </div>
      </div>

      {/* Inline Collapsible Official Broadcast Form */}
      {showBroadcastForm && (
        <form
          onSubmit={handleSendBroadcast}
          className="px-5 py-4 sm:px-6 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Instruksi & Pengumuman Resmi Kepala Sekolah
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Langsung tampil di dasbor penerima sesuai sasaran yang dipilih.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-6">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Judul Instruksi / Edaran
              </label>
              <input
                type="text"
                value={broadcastTitle}
                onChange={(e) => setBroadcastTitle(e.target.value)}
                placeholder="Contoh: Batas Akhir Unggah Nilai & Kelengkapan Perangkat Ajar"
                className="w-full px-3 py-2 text-sm rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Sasaran Penerima
              </label>
              <select
                value={broadcastTarget}
                onChange={(e) => setBroadcastTarget(e.target.value as Announcement['targetRole'])}
                className="w-full px-3 py-2 text-sm rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
              >
                <option value="Semua">Semua Warga PKBM</option>
                <option value="Guru">Khusus Guru / Tutor</option>
                <option value="Murid">Khusus Peserta Didik</option>
              </select>
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Kategori
              </label>
              <select
                value={broadcastCategory}
                onChange={(e) => setBroadcastCategory(e.target.value as Announcement['category'])}
                className="w-full px-3 py-2 text-sm rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
              >
                <option value="Administrasi">Administrasi</option>
                <option value="Akademik">Akademik</option>
                <option value="Ujian">Ujian</option>
                <option value="Kegiatan">Kegiatan</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Isi Arahan Resmi
            </label>
            <textarea
              rows={2}
              value={broadcastContent}
              onChange={(e) => setBroadcastContent(e.target.value)}
              placeholder="Tuliskan arahan, jadwal supervisi, atau tindak lanjut yang perlu dilaksanakan..."
              className="w-full px-3 py-2 text-sm rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={broadcastPinned}
                onChange={(e) => setBroadcastPinned(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span>Sematkan di bagian atas papan pengumuman</span>
            </label>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowBroadcastForm(false)}
                className="px-3.5 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-900"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={sendingBroadcast}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white"
              >
                {sendingBroadcast ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>Publikasikan Instruksi</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Flat Hairline-Divided Executive KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 border-b border-slate-200 dark:border-slate-800">
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Rata-rata Kehadiran
          </p>
          <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {scopedAttendance.length > 0 ? `${executiveKpis.avgAttendanceRate}%` : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {scopedAttendance.length} sesi presensi terekam
          </p>
        </div>

        <div className="px-5 py-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Ketuntasan KKM (≥ 75)
          </p>
          <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {scopedGrades.length > 0 ? `${executiveKpis.kkmPassRate}%` : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Rata-rata nilai {scopedGrades.length > 0 ? executiveKpis.avgAcademicScore.toFixed(1) : '—'} ·{' '}
            {scopedGrades.length} entri nilai
          </p>
        </div>

        <button
          type="button"
          onClick={() => setActiveTab('early_warning')}
          className="px-5 py-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Siswa Perlu Pembinaan
            </p>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
          </div>
          <p
            className={`mt-1.5 font-display text-2xl font-bold tabular-nums ${
              atRiskStudents.length > 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {atRiskStudents.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {atRiskStudents.length > 0
              ? 'Indikator kehadiran, nilai, atau tugas'
              : 'Seluruh siswa aktif dalam batas aman'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('supervision')}
          className="px-5 py-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Antrean Supervisi
            </p>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
          </div>
          <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {executiveKpis.supervisionQueue}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {draftExamsCount} draft ujian · {pendingEssayCount + pendingTaskReviewTotal} belum dinilai
          </p>
        </button>
      </div>

      {/* Segmented Navigation Bar */}
      <div className="px-5 py-3 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 overflow-x-auto">
        <div
          role="tablist"
          aria-label="Modul Panel Eksekutif"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800 min-w-max"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{tab.label}</span>
                <span className="text-xs font-medium text-slate-400 dark:text-slate-500 tabular-nums">
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Workspace Tab Body */}
      <div className="p-5 sm:p-6">
        {/* TAB 1: KINERJA GURU */}
        {activeTab === 'teachers' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-1 flex-wrap items-center gap-2.5">
                <div className="relative flex-1 min-w-[220px] max-w-sm">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={teacherSearch}
                    onChange={(e) => setTeacherSearch(e.target.value)}
                    placeholder="Cari nama guru, NIP, atau bidang mapel..."
                    className="w-full pl-9 pr-3 py-2 text-sm rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                  />
                </div>
                <select
                  value={teacherFilter}
                  onChange={(e) => setTeacherFilter(e.target.value as TeacherFilterStatus)}
                  aria-label="Filter status kinerja guru"
                  className="px-3 py-2 text-sm rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                >
                  <option value="all">Semua Status Guru</option>
                  <option value="optimal">Optimal</option>
                  <option value="pending_review">Ada Antrean Koreksi</option>
                  <option value="no_attendance">Belum Ada Presensi / Kelengkapan</option>
                </select>
              </div>

              <button
                type="button"
                onClick={() => onNavigate('teachers')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
              >
                <span>Buka Data Guru Lengkap</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
              <table className="w-full text-left border-collapse min-w-[780px]">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4">Guru / Tutor</th>
                    <th className="py-3 px-3 text-right">Rombel</th>
                    <th className="py-3 px-3 text-right">Presensi</th>
                    <th className="py-3 px-3 text-right">Tugas & Ujian</th>
                    <th className="py-3 px-3 text-right">Perangkat</th>
                    <th className="py-3 px-3 text-right">Antrean Koreksi</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Tindakan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                  {filteredTeachers.length === 0 ? (
                    <tr>
                      <td
                        colSpan={8}
                        className="py-8 px-4 text-center text-sm text-slate-500 dark:text-slate-400"
                      >
                        Tidak ada data guru yang sesuai dengan filter saat ini.
                      </td>
                    </tr>
                  ) : (
                    filteredTeachers.map((row) => (
                      <tr
                        key={row.teacher.id}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-900 dark:text-white">
                            {row.teacher.fullName}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {row.teacher.specialization || 'Tutor Kesetaraan'}
                            {row.teacher.nip ? ` · NIP ${row.teacher.nip}` : ''}
                          </p>
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                          {row.classCount}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                          {row.attendanceCount}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                          {row.taskExamCount}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                          {row.docCount}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums font-semibold">
                          <span
                            className={
                              row.pendingReviewCount > 0
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-400 dark:text-slate-500'
                            }
                          >
                            {row.pendingReviewCount}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-xs font-semibold">
                          <span
                            className={
                              row.statusKey === 'optimal'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : row.statusKey === 'pending_review'
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-slate-500 dark:text-slate-400'
                            }
                          >
                            {row.statusLabel}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => onNavigate('chat')}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-emerald-400 whitespace-nowrap"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            <span>Hubungi</span>
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 2: SISWA BERISIKO (EARLY WARNING SYSTEM) */}
        {activeTab === 'early_warning' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-1 flex-wrap items-center gap-2.5">
                <div className="relative flex-1 min-w-[220px] max-w-sm">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={riskSearch}
                    onChange={(e) => setRiskSearch(e.target.value)}
                    placeholder="Cari nama siswa, NIS, atau rombel..."
                    className="w-full pl-9 pr-3 py-2 text-sm rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                  />
                </div>
                <select
                  value={riskFilter}
                  onChange={(e) => setRiskFilter(e.target.value as RiskFilterType)}
                  aria-label="Filter indikator risiko siswa"
                  className="px-3 py-2 text-sm rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                >
                  <option value="all">Semua Indikator Risiko</option>
                  <option value="attendance">Kehadiran &lt; 75%</option>
                  <option value="score">Rata-rata Nilai &lt; 75</option>
                  <option value="tasks">Tunggakan Tugas ≥ 2</option>
                </select>
              </div>

              <button
                type="button"
                onClick={() => onNavigate('monthly-report')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
              >
                <span>Buka Laporan Aktivitas Bulanan</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
              <table className="w-full text-left border-collapse min-w-[780px]">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4">Warga Belajar</th>
                    <th className="py-3 px-3">Rombel</th>
                    <th className="py-3 px-3 text-right">Kehadiran</th>
                    <th className="py-3 px-3 text-right">Rata-rata Nilai</th>
                    <th className="py-3 px-3 text-right">Tugas Tertunda</th>
                    <th className="py-3 px-4">Indikator Risiko</th>
                    <th className="py-3 px-4 text-right">Tindak Lanjut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                  {filteredAtRisk.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 px-4 text-center">
                        <div className="inline-flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-semibold text-sm">
                          <CheckCircle2 className="w-4 h-4" />
                          <span>
                            {atRiskStudents.length === 0
                              ? 'Tidak ada warga belajar berisiko pada filter program ini.'
                              : 'Tidak ada siswa yang cocok dengan kriteria pencarian.'}
                          </span>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredAtRisk.map((item) => (
                      <tr
                        key={item.student.id}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-900 dark:text-white">
                            {item.student.fullName}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                            NIS {item.student.nis}
                          </p>
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-300">
                          {item.className}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums font-semibold">
                          <span
                            className={
                              item.attendanceRate !== null && item.attendanceRate < 75
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-700 dark:text-slate-300'
                            }
                          >
                            {item.attendanceRate !== null ? `${item.attendanceRate}%` : '—'}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums font-semibold">
                          <span
                            className={
                              item.avgScore !== null && item.avgScore < 75
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-700 dark:text-slate-300'
                            }
                          >
                            {item.avgScore !== null ? item.avgScore.toFixed(1) : '—'}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums font-semibold">
                          <span
                            className={
                              item.pendingTasksCount >= 2
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-700 dark:text-slate-300'
                            }
                          >
                            {item.pendingTasksCount}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-xs font-medium text-rose-700 dark:text-rose-400">
                          {item.riskReasons.join(' · ')}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => onNavigate('monthly-report')}
                              className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap"
                            >
                              Laporan
                            </button>
                            <button
                              type="button"
                              onClick={() => onNavigate('chat')}
                              className="text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white whitespace-nowrap"
                            >
                              Pesan
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: PERBANDINGAN CAPAIAN ANTAR ROMBEL */}
        {activeTab === 'rombel' && (
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Grafik Perbandingan Kehadiran & Capaian Nilai Rombel
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Hijau: Kehadiran (%) · Biru: Rata-rata Nilai Akademik (Skala 0–100)
                </p>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('classes')}
                  className="text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-400 whitespace-nowrap"
                >
                  Kelola Rombel
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('grades')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap"
                >
                  <span>Buka Leger Nilai</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {rombelChartData.length > 0 ? (
              <div className="h-64 w-full border border-slate-200 dark:border-slate-800 rounded-xl p-4 bg-slate-50/40 dark:bg-slate-950/30">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={rombelChartData}
                    margin={{ top: 8, right: 12, left: -16, bottom: 4 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke="rgba(148, 163, 184, 0.25)"
                    />
                    <XAxis
                      dataKey="name"
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(148, 163, 184, 0.1)' }}
                      contentStyle={{
                        borderRadius: '12px',
                        border: '1px solid rgba(148, 163, 184, 0.25)',
                        backgroundColor: '#0f172a',
                        color: '#f8fafc',
                        fontSize: '12px',
                      }}
                    />
                    <Bar
                      dataKey="kehadiran"
                      name="Kehadiran (%)"
                      fill="#059669"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={24}
                    />
                    <Bar
                      dataKey="nilai"
                      name="Rata-rata Nilai"
                      fill="#0284c7"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={24}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-800 rounded-xl">
                Belum ada rombongan belajar terdaftar pada program ini.
              </div>
            )}

            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
              <table className="w-full text-left border-collapse min-w-[740px]">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4">Rombel</th>
                    <th className="py-3 px-3">Wali Kelas</th>
                    <th className="py-3 px-3 text-right">Siswa</th>
                    <th className="py-3 px-3 text-right">Kehadiran</th>
                    <th className="py-3 px-3 text-right">Rata-rata Nilai</th>
                    <th className="py-3 px-3 text-right">Tuntas KKM</th>
                    <th className="py-3 px-4">Status Mutu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                  {rombelComparisons.map((row) => (
                    <tr
                      key={row.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900 dark:text-white">
                          {row.className}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{row.paket}</p>
                      </td>
                      <td className="py-3 px-3 text-slate-700 dark:text-slate-300">
                        {row.homeroomTeacher}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                        {row.studentCount}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums font-semibold text-slate-900 dark:text-white">
                        {row.attendanceRate !== null ? `${row.attendanceRate}%` : '—'}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums font-semibold text-slate-900 dark:text-white">
                        {row.avgScore !== null ? row.avgScore.toFixed(1) : '—'}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                        {row.kkmPassRate !== null ? `${row.kkmPassRate}%` : '—'}
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold">
                        <span
                          className={
                            row.statusTone === 'good'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : row.statusTone === 'warn'
                                ? 'text-amber-700 dark:text-amber-400'
                                : row.statusTone === 'risk'
                                  ? 'text-rose-700 dark:text-rose-400'
                                  : 'text-slate-500 dark:text-slate-400'
                          }
                        >
                          {row.statusLabel}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 4: SUPERVISI UJIAN (DRAFT VS TERBIT), PERANGKAT AJAR & DOKUMEN RESMI */}
        {activeTab === 'supervision' && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            {/* Left: Exam Draft vs Published Supervision */}
            <div className="xl:col-span-7 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Supervisi Paket Ujian Online
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {draftExamsCount} draft menunggu terbit · {publishedExamsCount} terbit aktif ·{' '}
                    {pendingEssayCount} uraian menunggu koreksi
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onNavigate('exam-generator')}
                    className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap"
                  >
                    Bank & Draft Soal
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('online-exams')}
                    className="text-xs font-semibold text-slate-600 dark:text-slate-300 hover:underline whitespace-nowrap"
                  >
                    Ujian Online
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={examSearch}
                    onChange={(e) => setExamSearch(e.target.value)}
                    placeholder="Cari judul ujian, mapel, atau penyusun..."
                    className="w-full pl-9 pr-3 py-2 text-sm rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                  />
                </div>
                <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                  {(
                    [
                      { id: 'all', label: 'Semua' },
                      { id: 'draft', label: `Draft (${draftExamsCount})` },
                      { id: 'published', label: `Terbit (${publishedExamsCount})` },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setExamFilter(opt.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                        examFilter === opt.id
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
                {filteredExams.length === 0 ? (
                  <p className="py-8 px-4 text-center text-sm text-slate-500 dark:text-slate-400">
                    Belum ada paket ujian yang sesuai dengan filter.
                  </p>
                ) : (
                  filteredExams.slice(0, 10).map((exam) => {
                    const isBusy = togglingExamId === exam.id;
                    const submissionCount = scopedExamSubmissions.filter(
                      (s) => s.examId === exam.id
                    ).length;
                    return (
                      <div
                        key={exam.id}
                        className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                            {exam.title}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            <span
                              className={`font-semibold ${
                                exam.isOnlinePublished
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-amber-700 dark:text-amber-400'
                              }`}
                            >
                              {exam.isOnlinePublished ? 'Terbit' : 'Draft'}
                            </span>{' '}
                            · {exam.examType} · {exam.paket} {exam.kelas} · {exam.mapel} ·{' '}
                            <span className="tabular-nums">{exam.questions.length}</span> soal ·{' '}
                            <span className="tabular-nums">{submissionCount}</span> submisi
                          </p>
                          <p className="mt-0.5 text-xs text-slate-400 dark:text-slate-500">
                            Penyusun: {exam.authorName}
                          </p>
                        </div>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleTogglePublish(exam)}
                          className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
                            exam.isOnlinePublished
                              ? 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                              : 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700'
                          }`}
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : exam.isOnlinePublished ? (
                            <RotateCcw className="w-3.5 h-3.5" />
                          ) : (
                            <ClipboardCheck className="w-3.5 h-3.5" />
                          )}
                          <span>{exam.isOnlinePublished ? 'Tarik ke Draft' : 'Terbitkan'}</span>
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right: Teaching Docs & Issued Official Documents */}
            <div className="xl:col-span-5 space-y-5">
              {/* Teaching Docs Breakdown */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Kelengkapan Perangkat Ajar
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      Total {scopedTeachingDocs.length} dokumen kurikulum
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('generator')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap"
                  >
                    <span>Buka</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {teachingDocBreakdown.map((item) => (
                    <div
                      key={item.docType}
                      className="px-4 py-2.5 flex items-center justify-between text-xs sm:text-sm"
                    >
                      <span className="text-slate-700 dark:text-slate-300">{item.label}</span>
                      <span
                        className={`font-semibold tabular-nums ${
                          item.count > 0
                            ? 'text-slate-900 dark:text-white'
                            : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {item.count}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Recent Issued Documents */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Dokumen & Surat Resmi Terakhir
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      Total {issuedDocuments.length} dokumen terbit di arsip
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => onNavigate('documents')}
                      className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap"
                    >
                      Buat Surat
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('document-archive')}
                      className="text-xs font-semibold text-slate-600 dark:text-slate-300 hover:underline whitespace-nowrap"
                    >
                      Arsip
                    </button>
                  </div>
                </div>

                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {recentIssuedDocs.length === 0 ? (
                    <p className="py-6 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
                      Belum ada surat resmi yang dicatat di arsip.
                    </p>
                  ) : (
                    recentIssuedDocs.map((doc) => (
                      <div key={doc.id} className="px-4 py-3 flex items-start gap-3">
                        <FileText className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {doc.documentTitle}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                            {doc.documentNumber || 'Tanpa Nomor'} · {doc.recipientName || 'Umum'} ·{' '}
                            {doc.dateLabel}
                          </p>
                        </div>
                        <span
                          className={`text-xs font-semibold shrink-0 ${
                            doc.status === 'Terbit'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {doc.status}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: REKAP CATATAN PROGRES BULANAN GURU (INDEXEDDB & CLOUD) */}
        {activeTab === 'progress' && (
          <div className="space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-1 flex-wrap items-center gap-2.5">
                <div className="relative flex-1 min-w-[200px] max-w-xs">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={progressSearch}
                    onChange={(e) => setProgressSearch(e.target.value)}
                    placeholder="Cari siswa, guru, mapel, atau catatan..."
                    className="w-full pl-9 pr-3 py-2 text-sm rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                  />
                </div>

                <select
                  value={progressMonth}
                  onChange={(e) => setProgressMonth(e.target.value)}
                  aria-label="Filter bulan progres"
                  className="px-3 py-2 text-sm rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                >
                  <option value="ALL">Semua Bulan</option>
                  {availableMonths.map((mk) => (
                    <option key={mk} value={mk}>
                      {formatMonthKeyLabel(mk)}
                    </option>
                  ))}
                </select>

                <select
                  value={progressCategory}
                  onChange={(e) =>
                    setProgressCategory(e.target.value as 'ALL' | MonthlyProgressCategory)
                  }
                  aria-label="Filter kategori progres"
                  className="px-3 py-2 text-sm rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                >
                  <option value="ALL">Semua Kategori</option>
                  {MONTHLY_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={() => onNavigate('monthly-report')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
              >
                <span>Buka Modul Laporan Bulanan</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400 pb-1">
              <span className="tabular-nums">
                <strong className="text-slate-900 dark:text-white">{progressStats.total}</strong>{' '}
                catatan progres
              </span>
              <span>·</span>
              <span className="tabular-nums">
                Rata-rata capaian{' '}
                <strong className="text-slate-900 dark:text-white">{progressStats.avg}%</strong>
              </span>
              <span>·</span>
              <span className="tabular-nums text-emerald-700 dark:text-emerald-400">
                {progressStats.synced} tersinkron Cloud
              </span>
              {progressStats.pendingSync > 0 && (
                <>
                  <span>·</span>
                  <span className="tabular-nums text-amber-700 dark:text-amber-400 font-semibold">
                    {progressStats.pendingSync} antrean lokal IndexedDB
                  </span>
                </>
              )}
            </div>

            <div className="border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
              {filteredProgressLogs.length === 0 ? (
                <p className="py-8 px-4 text-center text-sm text-slate-500 dark:text-slate-400">
                  Belum ada catatan progres bulanan guru yang cocok dengan filter ini.
                </p>
              ) : (
                filteredProgressLogs.slice(0, 12).map((log) => (
                  <div
                    key={log.id}
                    className="p-4 flex flex-col md:flex-row md:items-start justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {log.studentName}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="text-xs text-slate-600 dark:text-slate-300">
                          {log.paket} {stripPaketPrefixFromClassName(log.className)}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          {log.subjectName}
                        </span>
                      </div>

                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {log.category} · {formatMonthKeyLabel(log.monthKey)} · Guru:{' '}
                        {log.teacherName} ·{' '}
                        <span
                          className={
                            log.localSyncState === 'pending'
                              ? 'font-semibold text-amber-700 dark:text-amber-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }
                        >
                          {log.localSyncState === 'pending'
                            ? 'Antrean Lokal IndexedDB'
                            : 'Tersinkron Cloud'}
                        </span>
                      </p>

                      <p className="text-sm text-slate-700 dark:text-slate-200">
                        {log.summaryNote}
                      </p>
                      {log.followUpPlan && (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Tindak lanjut: {log.followUpPlan}
                        </p>
                      )}
                    </div>

                    <div className="md:w-36 shrink-0 flex md:flex-col items-center md:items-end justify-between gap-2">
                      <span className="font-display text-lg font-bold text-slate-900 dark:text-white tabular-nums">
                        {log.progressPercent}%
                      </span>
                      <div className="w-28 md:w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-emerald-600 dark:bg-emerald-500"
                          style={{ width: `${Math.min(100, Math.max(0, log.progressPercent))}%` }}
                        />
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
