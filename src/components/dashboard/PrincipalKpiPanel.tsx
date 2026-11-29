import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowUpRight,
  BarChart3,
  CalendarRange,
  Download,
  GitCompareArrows,
  Loader2,
  Minus,
  RotateCcw,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  AttendanceSession,
  Classroom,
  ExamPackage,
  ExamSubmission,
  GradeRecord,
  OnlineClassProgress,
  OnlineClassSession,
  PageRoute,
  PaketType,
  SchoolSettings,
  Student,
  TaskSubmission,
  TeacherTask,
  TeachingDocument,
} from '../../types/siakad';
import {
  resolveStudentPlacement,
  stripPaketPrefixFromClassName,
} from '../../utils/excelUtils';
import { generatePrincipalKpiReportPdf } from '../../utils/academicPdfUtils';

type KpiFocusMode = 'all' | 'kelulusan' | 'kehadiran' | 'modul';
type SemesterFilter = 'ALL' | 'Ganjil' | 'Genap';

interface PrincipalKpiPanelProps {
  schoolSettings: SchoolSettings;
  principalName: string;
  selectedProgram: 'Semua' | PaketType;
  students: Student[];
  classes: Classroom[];
  attendanceSessions: AttendanceSession[];
  gradeRecords: GradeRecord[];
  exams: ExamPackage[];
  examSubmissions: ExamSubmission[];
  tasks: TeacherTask[];
  taskSubmissions: TaskSubmission[];
  onlineClasses: OnlineClassSession[];
  onlineClassProgress: OnlineClassProgress[];
  teachingDocuments: TeachingDocument[];
  onNavigate: (route: PageRoute) => void;
  onToast: (title: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
  exportTriggerRef?: React.MutableRefObject<(() => Promise<void>) | null>;
}

interface PaketKpiDatum {
  paket: PaketType;
  shortName: string;
  activeStudents: number;
  graduatedStudents: number;
  classCount: number;
  kelulusanRate: number;
  hasKelulusanData: boolean;
  passedGradeCount: number;
  totalGradeCount: number;
  avgScore: number | null;
  kehadiranRate: number;
  hasKehadiranData: boolean;
  attendanceSessionCount: number;
  modulDigitalRate: number;
  hasModulData: boolean;
  onlineClassCount: number;
  modulAjarCount: number;
  progressRecordsCount: number;
  engagedStudentCount: number;
  hasPeriodData: boolean;
  statusLabel: string;
  statusTone: 'strong' | 'good' | 'attention' | 'empty';
}

interface ChartPaketDatum extends PaketKpiDatum {
  prevKelulusanRate: number;
  prevKehadiranRate: number;
  prevModulDigitalRate: number;
  prevHasKelulusanData: boolean;
  prevHasKehadiranData: boolean;
  prevHasModulData: boolean;
  prevHasPeriodData: boolean;
}

interface PeriodKpiSnapshot {
  paketMetrics: PaketKpiDatum[];
  avgKelulusan: number;
  avgKehadiran: number;
  avgModul: number;
  hasKelulusanData: boolean;
  hasKehadiranData: boolean;
  hasModulData: boolean;
  bestKelulusan: PaketKpiDatum | undefined;
  totalSessions: number;
  totalOnlineClasses: number;
  totalModulDocs: number;
  filteredGradeCount: number;
  filteredAttendanceCount: number;
  filteredOnlineClassCount: number;
  hasAnyData: boolean;
}

const PAKET_LIST: PaketType[] = ['Paket A', 'Paket B', 'Paket C'];
const TARGET_THRESHOLD = 75;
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

function inferAcademicPeriodFromDate(dateStr?: string): {
  academicYear: string | null;
  semester: 'Ganjil' | 'Genap' | null;
  monthKey: string | null;
} {
  if (!dateStr) return { academicYear: null, semester: null, monthKey: null };
  const trimmed = dateStr.trim();
  const match = /^(\d{4})-(\d{2})/.exec(trimmed);
  let y = 0;
  let m = 0;
  if (match) {
    y = Number(match[1]);
    m = Number(match[2]);
  } else {
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
      return { academicYear: null, semester: null, monthKey: null };
    }
    y = parsed.getFullYear();
    m = parsed.getMonth() + 1;
  }
  if (!y || m < 1 || m > 12) {
    return { academicYear: null, semester: null, monthKey: null };
  }
  const monthKey = `${y}-${String(m).padStart(2, '0')}`;
  if (m >= 7) {
    return { academicYear: `${y}/${y + 1}`, semester: 'Ganjil', monthKey };
  }
  return { academicYear: `${y - 1}/${y}`, semester: 'Genap', monthKey };
}

function getPreviousAcademicYear(academicYear: string): string | null {
  const match = /^(\d{4})\s*\/\s*(\d{4})$/.exec(academicYear.trim());
  if (!match) return null;
  const start = Number(match[1]) - 1;
  const end = Number(match[2]) - 1;
  if (start < 2000 || end < 2001) return null;
  return `${start}/${end}`;
}

function shiftMonthKeyByYears(monthKey: string, deltaYears: number): string | null {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey.trim());
  if (!match) return null;
  const year = Number(match[1]) + deltaYears;
  return `${year}-${match[2]}`;
}

function formatMonthKeyLabel(monthKey: string): string {
  const [year, monthStr] = monthKey.split('-');
  const idx = Number(monthStr) - 1;
  const monthName = INDONESIAN_MONTHS[idx];
  return monthName && year ? `${monthName} ${year}` : monthKey;
}

function formatSignedDelta(delta: number): string {
  if (delta > 0) return `+${delta}%`;
  if (delta < 0) return `${delta}%`;
  return '0%';
}

function getDeltaTextColor(delta: number | null): string {
  if (delta === null) return 'text-slate-400 dark:text-slate-500';
  if (delta > 0) return 'text-emerald-700 dark:text-emerald-400';
  if (delta < 0) return 'text-rose-600 dark:text-rose-400';
  return 'text-slate-500 dark:text-slate-400';
}

export const PrincipalKpiPanel: React.FC<PrincipalKpiPanelProps> = ({
  schoolSettings,
  principalName,
  selectedProgram,
  students,
  classes,
  attendanceSessions,
  gradeRecords,
  exams,
  examSubmissions,
  tasks,
  taskSubmissions,
  onlineClasses,
  onlineClassProgress,
  teachingDocuments,
  onNavigate,
  onToast,
  exportTriggerRef,
}) => {
  const [focusMode, setFocusMode] = useState<KpiFocusMode>('all');
  const [selectedAcademicYear, setSelectedAcademicYear] = useState<string>(
    schoolSettings.academicYear || 'ALL'
  );
  const [selectedSemester, setSelectedSemester] = useState<SemesterFilter>('ALL');
  const [selectedMonth, setSelectedMonth] = useState<string>('ALL');
  const [compareYoY, setCompareYoY] = useState<boolean>(false);
  const [exportingKpiPdf, setExportingKpiPdf] = useState<boolean>(false);

  const examById = useMemo(() => {
    const map = new Map<string, ExamPackage>();
    exams.forEach((ex) => map.set(ex.id, ex));
    return map;
  }, [exams]);

  const onlineClassById = useMemo(() => {
    const map = new Map<string, OnlineClassSession>();
    onlineClasses.forEach((oc) => map.set(oc.id, oc));
    return map;
  }, [onlineClasses]);

  const taskById = useMemo(() => {
    const map = new Map<string, TeacherTask>();
    tasks.forEach((t) => map.set(t.id, t));
    return map;
  }, [tasks]);

  const academicYearOptions = useMemo(() => {
    const set = new Set<string>();
    if (schoolSettings.academicYear) set.add(schoolSettings.academicYear);
    classes.forEach((c) => {
      if (c.academicYear) set.add(c.academicYear);
    });
    gradeRecords.forEach((g) => {
      if (g.academicYear) set.add(g.academicYear);
    });
    attendanceSessions.forEach((s) => {
      if (s.academicYear) set.add(s.academicYear);
    });
    exams.forEach((e) => {
      if (e.academicYear) set.add(e.academicYear);
    });
    teachingDocuments.forEach((d) => {
      if (d.academicYear) set.add(d.academicYear);
    });
    onlineClasses.forEach((oc) => {
      const inferred = inferAcademicPeriodFromDate(oc.scheduleDate || oc.createdAt);
      if (inferred.academicYear) set.add(inferred.academicYear);
    });
    tasks.forEach((t) => {
      const inferred = inferAcademicPeriodFromDate(t.dueAt || t.createdAt);
      if (inferred.academicYear) set.add(inferred.academicYear);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [
    schoolSettings.academicYear,
    classes,
    gradeRecords,
    attendanceSessions,
    exams,
    teachingDocuments,
    onlineClasses,
    tasks,
  ]);

  const monthOptions = useMemo(() => {
    const set = new Set<string>();
    const collect = (
      year?: string | null,
      semester?: 'Ganjil' | 'Genap' | null,
      monthKey?: string | null
    ) => {
      if (!monthKey) return;
      if (selectedAcademicYear !== 'ALL' && year && year !== selectedAcademicYear) return;
      if (selectedSemester !== 'ALL' && semester && semester !== selectedSemester) return;
      set.add(monthKey);
    };

    attendanceSessions.forEach((s) => {
      const inferred = inferAcademicPeriodFromDate(s.date || s.createdAt);
      collect(
        s.academicYear || inferred.academicYear,
        s.semester || inferred.semester,
        s.monthKey || inferred.monthKey
      );
    });
    gradeRecords.forEach((g) => {
      const inferred = inferAcademicPeriodFromDate(g.updatedAt || g.createdAt);
      collect(
        g.academicYear || inferred.academicYear,
        g.semester || inferred.semester,
        inferred.monthKey
      );
    });
    onlineClasses.forEach((oc) => {
      const inferred = inferAcademicPeriodFromDate(oc.scheduleDate || oc.createdAt);
      collect(inferred.academicYear, inferred.semester, inferred.monthKey);
    });
    tasks.forEach((t) => {
      const inferred = inferAcademicPeriodFromDate(t.dueAt || t.createdAt);
      collect(inferred.academicYear, inferred.semester, inferred.monthKey);
    });
    exams.forEach((e) => {
      const inferred = inferAcademicPeriodFromDate(e.sentOnlineAt || e.updatedAt || e.createdAt);
      collect(
        e.academicYear || inferred.academicYear,
        e.semester || inferred.semester,
        inferred.monthKey
      );
    });

    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [
    attendanceSessions,
    gradeRecords,
    onlineClasses,
    tasks,
    exams,
    selectedAcademicYear,
    selectedSemester,
  ]);

  const activeMonthFilter =
    selectedMonth !== 'ALL' && monthOptions.includes(selectedMonth) ? selectedMonth : 'ALL';

  const baseAcademicYear =
    selectedAcademicYear !== 'ALL'
      ? selectedAcademicYear
      : schoolSettings.academicYear || academicYearOptions[0] || null;

  const previousAcademicYear = useMemo(
    () => (baseAcademicYear ? getPreviousAcademicYear(baseAcademicYear) : null),
    [baseAcademicYear]
  );

  const isYoYActive = Boolean(compareYoY && selectedAcademicYear !== 'ALL' && previousAcademicYear);

  const previousMonthFilter = useMemo(() => {
    if (activeMonthFilter === 'ALL') return 'ALL';
    return shiftMonthKeyByYears(activeMonthFilter, -1) || 'ALL';
  }, [activeMonthFilter]);

  const computePeriodSnapshot = (
    targetYear: string,
    targetSemester: SemesterFilter,
    targetMonth: string
  ): PeriodKpiSnapshot => {
    const matchesTarget = (
      year?: string | null,
      semester?: 'Ganjil' | 'Genap' | null,
      monthKey?: string | null
    ): boolean => {
      if (targetYear !== 'ALL' && year !== targetYear) return false;
      if (targetSemester !== 'ALL' && semester !== targetSemester) return false;
      if (targetMonth !== 'ALL' && monthKey !== targetMonth) return false;
      return true;
    };

    const filteredClasses = classes.filter(
      (c) =>
        c.status !== 'Arsip' &&
        (targetYear === 'ALL' || !c.academicYear || c.academicYear === targetYear)
    );

    const filteredGrades = gradeRecords.filter((g) => {
      const inferred = inferAcademicPeriodFromDate(g.updatedAt || g.createdAt);
      return matchesTarget(
        g.academicYear || inferred.academicYear,
        g.semester || inferred.semester,
        inferred.monthKey
      );
    });

    const filteredAttendance = attendanceSessions.filter((s) => {
      const inferred = inferAcademicPeriodFromDate(s.date || s.createdAt);
      return matchesTarget(
        s.academicYear || inferred.academicYear,
        s.semester || inferred.semester,
        s.monthKey || inferred.monthKey
      );
    });

    const filteredExams = exams.filter((e) => {
      const inferred = inferAcademicPeriodFromDate(e.sentOnlineAt || e.updatedAt || e.createdAt);
      return matchesTarget(
        e.academicYear || inferred.academicYear,
        e.semester || inferred.semester,
        inferred.monthKey
      );
    });

    const filteredExamSubmissions = examSubmissions.filter((sub) => {
      const parent = examById.get(sub.examId);
      const inferred = inferAcademicPeriodFromDate(sub.submittedAt || sub.updatedAt);
      return matchesTarget(
        parent?.academicYear || inferred.academicYear,
        parent?.semester || inferred.semester,
        inferred.monthKey
      );
    });

    const filteredTasks = tasks.filter((t) => {
      const inferred = inferAcademicPeriodFromDate(t.dueAt || t.createdAt);
      return matchesTarget(inferred.academicYear, inferred.semester, inferred.monthKey);
    });

    const filteredTaskSubmissions = taskSubmissions.filter((sub) => {
      const parent = taskById.get(sub.taskId);
      const inferred = inferAcademicPeriodFromDate(
        sub.submittedAt || sub.updatedAt || parent?.dueAt || parent?.createdAt
      );
      return matchesTarget(inferred.academicYear, inferred.semester, inferred.monthKey);
    });

    const filteredOnlineClasses = onlineClasses.filter((oc) => {
      const inferred = inferAcademicPeriodFromDate(oc.scheduleDate || oc.createdAt);
      return matchesTarget(inferred.academicYear, inferred.semester, inferred.monthKey);
    });

    const filteredOnlineProgress = onlineClassProgress.filter((p) => {
      const parent = onlineClassById.get(p.sessionId);
      const inferred = inferAcademicPeriodFromDate(
        p.updatedAt || p.joinedAt || parent?.scheduleDate || parent?.createdAt
      );
      return matchesTarget(inferred.academicYear, inferred.semester, inferred.monthKey);
    });

    const filteredTeachingDocs = teachingDocuments.filter((d) => {
      const inferred = inferAcademicPeriodFromDate(d.updatedAt || d.createdAt);
      return matchesTarget(
        d.academicYear || inferred.academicYear,
        d.semester || inferred.semester,
        inferred.monthKey
      );
    });

    const paketMetrics: PaketKpiDatum[] = PAKET_LIST.map((paket) => {
      const paketClasses = filteredClasses.filter((c) => c.paket === paket);
      const paketStudents = students.filter(
        (s) => resolveStudentPlacement(s, classes).paket === paket
      );
      const activeStudents = paketStudents.filter((s) => s.status === 'Aktif');
      const graduatedStudents = paketStudents.filter((s) => s.status === 'Lulus');
      const activeStudentIds = new Set(activeStudents.map((s) => s.id));
      const activeStudentUids = new Set(activeStudents.map((s) => s.ownerUid).filter(Boolean));
      const activeStudentNis = new Set(
        activeStudents.map((s) => normalizeText(s.nis)).filter(Boolean)
      );

      // 1. Tren Kelulusan / Ketuntasan (%)
      const paketGrades = filteredGrades.filter((g) => g.paket === paket);
      const passedGrades = paketGrades.filter(
        (g) => g.isPassed || Number(g.finalScore) >= (g.kkm || 75)
      );
      const paketExamSubs = filteredExamSubmissions.filter((sub) => sub.paket === paket);

      let kelulusanRate = 0;
      let hasKelulusanData = false;
      let avgScore: number | null = null;
      if (paketGrades.length > 0) {
        hasKelulusanData = true;
        kelulusanRate = Math.round((passedGrades.length / paketGrades.length) * 100);
        const sum = paketGrades.reduce((acc, g) => acc + (Number(g.finalScore) || 0), 0);
        avgScore = Math.round((sum / paketGrades.length) * 10) / 10;
      } else if (paketExamSubs.length > 0) {
        hasKelulusanData = true;
        const passedSubs = paketExamSubs.filter((sub) => Number(sub.finalScore) >= 75);
        kelulusanRate = Math.round((passedSubs.length / paketExamSubs.length) * 100);
        const sum = paketExamSubs.reduce((acc, s) => acc + (Number(s.finalScore) || 0), 0);
        avgScore = Math.round((sum / paketExamSubs.length) * 10) / 10;
      } else if (
        targetYear === 'ALL' &&
        targetSemester === 'ALL' &&
        targetMonth === 'ALL' &&
        paketStudents.length > 0 &&
        graduatedStudents.length > 0
      ) {
        hasKelulusanData = true;
        kelulusanRate = Math.round((graduatedStudents.length / paketStudents.length) * 100);
      }

      // 2. Tingkat Kehadiran Warga Belajar (%)
      const paketSessions = filteredAttendance.filter((s) => s.paket === paket);
      let hadirTotal = 0;
      let allAttendanceTotal = 0;
      for (const session of paketSessions) {
        hadirTotal += session.summaryHadir;
        allAttendanceTotal +=
          session.summaryHadir +
          session.summaryIzin +
          session.summarySakit +
          session.summaryAlpa;
      }
      const hasKehadiranData = allAttendanceTotal > 0;
      const kehadiranRate = hasKehadiranData
        ? Math.round((hadirTotal / allAttendanceTotal) * 100)
        : 0;

      // 3. Pemanfaatan Modul Digital (%)
      const publishedOnline = filteredOnlineClasses.filter(
        (oc) => oc.paket === paket && oc.isPublished
      );
      const paketProgress = filteredOnlineProgress.filter((p) => p.paket === paket);
      const paketDocs = filteredTeachingDocs.filter((d) => d.paket === paket);
      const modulAjarDocs = paketDocs.filter((d) => d.docType === 'MODUL_AJAR');
      const publishedExams = filteredExams.filter((e) => e.paket === paket && e.isOnlinePublished);
      const paketTasks = filteredTasks.filter((t) => t.paket === paket);
      const paketTaskIds = new Set(paketTasks.map((t) => t.id));
      const paketTaskSubs = filteredTaskSubmissions.filter((sub) => paketTaskIds.has(sub.taskId));

      const coveredClassKeys = new Set<string>();
      publishedOnline.forEach((oc) => {
        if (oc.classId) coveredClassKeys.add(oc.classId);
        if (oc.className) {
          coveredClassKeys.add(normalizeText(stripPaketPrefixFromClassName(oc.className)));
        }
      });
      paketDocs.forEach((doc) => {
        if (doc.kelas) {
          coveredClassKeys.add(normalizeText(stripPaketPrefixFromClassName(doc.kelas)));
        }
      });
      publishedExams.forEach((ex) => {
        if (ex.kelas) {
          coveredClassKeys.add(normalizeText(stripPaketPrefixFromClassName(ex.kelas)));
        }
        (ex.targetClassIds || []).forEach((cid) => coveredClassKeys.add(cid));
      });
      paketTasks.forEach((t) => {
        if (t.classId) coveredClassKeys.add(t.classId);
      });

      let coveredClassCount = 0;
      for (const cls of paketClasses) {
        const cleanCls = normalizeText(stripPaketPrefixFromClassName(cls.name));
        if (coveredClassKeys.has(cls.id) || coveredClassKeys.has(cleanCls)) {
          coveredClassCount += 1;
        }
      }
      const classCoveragePct =
        paketClasses.length > 0
          ? Math.round((coveredClassCount / paketClasses.length) * 100)
          : publishedOnline.length > 0 || paketDocs.length > 0
            ? 100
            : 0;

      let materialProgressPct = 0;
      if (paketProgress.length > 0) {
        materialProgressPct = Math.round(
          paketProgress.reduce((acc, p) => acc + (Number(p.progressPercent) || 0), 0) /
            paketProgress.length
        );
      } else if (publishedOnline.length > 0) {
        const withMaterials = publishedOnline.filter(
          (oc) => Array.isArray(oc.materials) && oc.materials.length > 0
        ).length;
        materialProgressPct = Math.round((withMaterials / publishedOnline.length) * 100);
      } else if (paketDocs.length > 0) {
        materialProgressPct = Math.min(100, Math.round((paketDocs.length / 4) * 100));
      }

      const engagedStudents = new Set<string>();
      const registerIfActive = (id?: string, uid?: string, nis?: string) => {
        if (id && activeStudentIds.has(id)) {
          engagedStudents.add(id);
          return;
        }
        if (uid && activeStudentUids.has(uid)) {
          engagedStudents.add(uid);
          return;
        }
        const normNis = normalizeText(nis);
        if (normNis && activeStudentNis.has(normNis)) {
          engagedStudents.add(normNis);
        }
      };

      paketProgress.forEach((p) => registerIfActive(p.studentId, p.studentUid, p.studentNis));
      paketExamSubs.forEach((s) => registerIfActive(undefined, s.studentUid, s.studentNis));
      paketTaskSubs.forEach((s) => registerIfActive(s.studentId, s.studentUid, s.studentNis));

      const studentEngagementPct =
        activeStudents.length > 0
          ? Math.min(100, Math.round((engagedStudents.size / activeStudents.length) * 100))
          : 0;

      const hasModulData =
        publishedOnline.length > 0 ||
        paketDocs.length > 0 ||
        publishedExams.length > 0 ||
        paketTasks.length > 0 ||
        paketProgress.length > 0;

      const modulDigitalRate = hasModulData
        ? Math.min(
            100,
            Math.round(
              classCoveragePct * 0.4 + materialProgressPct * 0.35 + studentEngagementPct * 0.25
            )
          )
        : 0;

      const hasPeriodData = hasKelulusanData || hasKehadiranData || hasModulData;
      const compositeAvg = Math.round((kelulusanRate + kehadiranRate + modulDigitalRate) / 3);
      let statusLabel = 'Belum Ada Data';
      let statusTone: 'strong' | 'good' | 'attention' | 'empty' = 'empty';
      if (hasPeriodData) {
        if (compositeAvg >= 85) {
          statusLabel = 'Melampaui Target';
          statusTone = 'strong';
        } else if (compositeAvg >= TARGET_THRESHOLD) {
          statusLabel = 'Sesuai Target';
          statusTone = 'good';
        } else {
          statusLabel = 'Perlu Penguatan';
          statusTone = 'attention';
        }
      }

      return {
        paket,
        shortName: paket,
        activeStudents: activeStudents.length,
        graduatedStudents: graduatedStudents.length,
        classCount: paketClasses.length,
        kelulusanRate,
        hasKelulusanData,
        passedGradeCount: passedGrades.length,
        totalGradeCount: paketGrades.length,
        avgScore,
        kehadiranRate,
        hasKehadiranData,
        attendanceSessionCount: paketSessions.length,
        modulDigitalRate,
        hasModulData,
        onlineClassCount: publishedOnline.length,
        modulAjarCount: modulAjarDocs.length || paketDocs.length,
        progressRecordsCount: paketProgress.length,
        engagedStudentCount: engagedStudents.size,
        hasPeriodData,
        statusLabel,
        statusTone,
      };
    });

    const validKelulusan = paketMetrics.filter((m) => m.hasKelulusanData);
    const validKehadiran = paketMetrics.filter((m) => m.hasKehadiranData);
    const validModul = paketMetrics.filter((m) => m.hasModulData);

    const avgKelulusan =
      validKelulusan.length > 0
        ? Math.round(
            validKelulusan.reduce((sum, m) => sum + m.kelulusanRate, 0) / validKelulusan.length
          )
        : 0;

    const avgKehadiran =
      validKehadiran.length > 0
        ? Math.round(
            validKehadiran.reduce((sum, m) => sum + m.kehadiranRate, 0) / validKehadiran.length
          )
        : 0;

    const avgModul =
      validModul.length > 0
        ? Math.round(
            validModul.reduce((sum, m) => sum + m.modulDigitalRate, 0) / validModul.length
          )
        : 0;

    const bestKelulusan = [...paketMetrics].sort((a, b) => b.kelulusanRate - a.kelulusanRate)[0];
    const totalSessions = paketMetrics.reduce((s, m) => s + m.attendanceSessionCount, 0);
    const totalOnlineClasses = paketMetrics.reduce((s, m) => s + m.onlineClassCount, 0);
    const totalModulDocs = paketMetrics.reduce((s, m) => s + m.modulAjarCount, 0);

    return {
      paketMetrics,
      avgKelulusan,
      avgKehadiran,
      avgModul,
      hasKelulusanData: validKelulusan.length > 0,
      hasKehadiranData: validKehadiran.length > 0,
      hasModulData: validModul.length > 0,
      bestKelulusan,
      totalSessions,
      totalOnlineClasses,
      totalModulDocs,
      filteredGradeCount: filteredGrades.length,
      filteredAttendanceCount: filteredAttendance.length,
      filteredOnlineClassCount: filteredOnlineClasses.length,
      hasAnyData: paketMetrics.some((m) => m.hasPeriodData),
    };
  };

  const currentSnapshot = useMemo(
    () => computePeriodSnapshot(selectedAcademicYear, selectedSemester, activeMonthFilter),
    [
      selectedAcademicYear,
      selectedSemester,
      activeMonthFilter,
      classes,
      students,
      gradeRecords,
      attendanceSessions,
      exams,
      examSubmissions,
      tasks,
      taskSubmissions,
      onlineClasses,
      onlineClassProgress,
      teachingDocuments,
      examById,
      taskById,
      onlineClassById,
    ]
  );

  const previousSnapshot = useMemo(() => {
    if (!isYoYActive || !previousAcademicYear) return null;
    return computePeriodSnapshot(previousAcademicYear, selectedSemester, previousMonthFilter);
  }, [
    isYoYActive,
    previousAcademicYear,
    selectedSemester,
    previousMonthFilter,
    classes,
    students,
    gradeRecords,
    attendanceSessions,
    exams,
    examSubmissions,
    tasks,
    taskSubmissions,
    onlineClasses,
    onlineClassProgress,
    teachingDocuments,
    examById,
    taskById,
    onlineClassById,
  ]);

  const chartData = useMemo<ChartPaketDatum[]>(() => {
    return currentSnapshot.paketMetrics.map((row, idx) => {
      const prev = previousSnapshot?.paketMetrics[idx];
      return {
        ...row,
        prevKelulusanRate: prev?.kelulusanRate ?? 0,
        prevKehadiranRate: prev?.kehadiranRate ?? 0,
        prevModulDigitalRate: prev?.modulDigitalRate ?? 0,
        prevHasKelulusanData: prev?.hasKelulusanData ?? false,
        prevHasKehadiranData: prev?.hasKehadiranData ?? false,
        prevHasModulData: prev?.hasModulData ?? false,
        prevHasPeriodData: prev?.hasPeriodData ?? false,
      };
    });
  }, [currentSnapshot, previousSnapshot]);

  const yoyHeadlineDeltas = useMemo(() => {
    if (!isYoYActive || !previousSnapshot) {
      return { kelulusan: null, kehadiran: null, modul: null };
    }
    return {
      kelulusan:
        currentSnapshot.hasKelulusanData && previousSnapshot.hasKelulusanData
          ? currentSnapshot.avgKelulusan - previousSnapshot.avgKelulusan
          : null,
      kehadiran:
        currentSnapshot.hasKehadiranData && previousSnapshot.hasKehadiranData
          ? currentSnapshot.avgKehadiran - previousSnapshot.avgKehadiran
          : null,
      modul:
        currentSnapshot.hasModulData && previousSnapshot.hasModulData
          ? currentSnapshot.avgModul - previousSnapshot.avgModul
          : null,
    };
  }, [isYoYActive, currentSnapshot, previousSnapshot]);

  const focusOptions: Array<{ id: KpiFocusMode; label: string }> = [
    { id: 'all', label: 'Semua KPI' },
    { id: 'kelulusan', label: 'Tren Kelulusan' },
    { id: 'kehadiran', label: 'Kehadiran' },
    { id: 'modul', label: 'Modul Digital' },
  ];

  const activePeriodLabel = useMemo(() => {
    const parts: string[] = [];
    if (isYoYActive && previousAcademicYear) {
      parts.push(`YoY TA ${selectedAcademicYear} vs TA ${previousAcademicYear}`);
    } else {
      parts.push(
        selectedAcademicYear === 'ALL' ? 'Semua Tahun Ajaran' : `TA ${selectedAcademicYear}`
      );
    }
    parts.push(
      selectedSemester === 'ALL' ? 'Semua Semester' : `Semester ${selectedSemester}`
    );
    if (activeMonthFilter !== 'ALL') {
      parts.push(
        isYoYActive && previousMonthFilter !== 'ALL'
          ? `${formatMonthKeyLabel(activeMonthFilter)} vs ${formatMonthKeyLabel(previousMonthFilter)}`
          : formatMonthKeyLabel(activeMonthFilter)
      );
    }
    return parts.join(' · ');
  }, [
    isYoYActive,
    previousAcademicYear,
    selectedAcademicYear,
    selectedSemester,
    activeMonthFilter,
    previousMonthFilter,
  ]);

  const isCustomPeriodFilter =
    selectedAcademicYear !== (schoolSettings.academicYear || 'ALL') ||
    selectedSemester !== 'ALL' ||
    activeMonthFilter !== 'ALL' ||
    compareYoY;

  const handleToggleYoY = () => {
    if (compareYoY) {
      setCompareYoY(false);
      return;
    }
    if (selectedAcademicYear === 'ALL' && baseAcademicYear) {
      setSelectedAcademicYear(baseAcademicYear);
    }
    setCompareYoY(true);
  };

  const handleResetPeriod = () => {
    setSelectedAcademicYear(schoolSettings.academicYear || 'ALL');
    setSelectedSemester('ALL');
    setSelectedMonth('ALL');
    setCompareYoY(false);
  };

  const handleExportKpiPdf = async () => {
    setExportingKpiPdf(true);
    try {
      const fileName = await generatePrincipalKpiReportPdf({
        schoolSettings,
        principalName: principalName || schoolSettings.headmasterName || 'Kepala PKBM',
        periodLabel: activePeriodLabel,
        programFilterLabel:
          selectedProgram === 'Semua' ? 'Seluruh Program (Paket A, B, C)' : selectedProgram,
        targetThreshold: TARGET_THRESHOLD,
        isYoYActive,
        previousAcademicYear,
        summary: {
          avgKelulusan: currentSnapshot.avgKelulusan,
          avgKehadiran: currentSnapshot.avgKehadiran,
          avgModul: currentSnapshot.avgModul,
          prevAvgKelulusan: previousSnapshot?.avgKelulusan,
          prevAvgKehadiran: previousSnapshot?.avgKehadiran,
          prevAvgModul: previousSnapshot?.avgModul,
          prevHasKelulusanData: previousSnapshot?.hasKelulusanData,
          prevHasKehadiranData: previousSnapshot?.hasKehadiranData,
          prevHasModulData: previousSnapshot?.hasModulData,
          totalSessions: currentSnapshot.totalSessions,
          totalOnlineClasses: currentSnapshot.totalOnlineClasses,
          totalModulDocs: currentSnapshot.totalModulDocs,
          filteredGradeCount: currentSnapshot.filteredGradeCount,
        },
        paketRows: chartData.map((row) => ({
          paket: row.paket,
          activeStudents: row.activeStudents,
          classCount: row.classCount,
          kelulusanRate: row.kelulusanRate,
          kehadiranRate: row.kehadiranRate,
          modulDigitalRate: row.modulDigitalRate,
          prevKelulusanRate: row.prevKelulusanRate,
          prevKehadiranRate: row.prevKehadiranRate,
          prevModulDigitalRate: row.prevModulDigitalRate,
          prevHasKelulusanData: row.prevHasKelulusanData,
          prevHasKehadiranData: row.prevHasKehadiranData,
          prevHasModulData: row.prevHasModulData,
          attendanceSessionCount: row.attendanceSessionCount,
          onlineClassCount: row.onlineClassCount,
          modulAjarCount: row.modulAjarCount,
          statusLabel: row.statusLabel,
        })),
      });
      onToast(`Laporan KPI resmi berhasil diunduh (${fileName}).`, 'success');
    } catch (err) {
      console.error(err);
      onToast('Gagal menyusun dokumen PDF Laporan KPI.', 'error');
    } finally {
      setExportingKpiPdf(false);
    }
  };

  useEffect(() => {
    if (!exportTriggerRef) return;
    exportTriggerRef.current = handleExportKpiPdf;
    return () => {
      exportTriggerRef.current = null;
    };
  });

  const renderDeltaBadgeText = (delta: number | null, prevRate: number, prevHasData: boolean) => {
    if (!isYoYActive || !previousAcademicYear) return null;
    if (!prevHasData) {
      return (
        <span className="text-xs font-medium text-slate-400 dark:text-slate-500">
          TA {previousAcademicYear}: belum ada data
        </span>
      );
    }
    const Icon = delta === null || delta === 0 ? Minus : delta > 0 ? TrendingUp : TrendingDown;
    return (
      <span
        className={`inline-flex items-center gap-1 text-xs font-semibold tabular-nums ${getDeltaTextColor(
          delta
        )}`}
      >
        <Icon className="w-3.5 h-3.5 shrink-0" />
        <span>
          {delta !== null ? formatSignedDelta(delta) : '—'} vs TA {previousAcademicYear} ({prevRate}%)
        </span>
      </span>
    );
  };

  return (
    <section
      aria-label="Indikator Kinerja Utama (KPI)"
      className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden"
    >
      {/* Panel Header */}
      <div className="px-5 py-4 sm:px-6 sm:py-5 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
            <BarChart3 className="w-4 h-4 shrink-0" />
            <span className="text-xs font-semibold uppercase tracking-wider">
              Indikator Kinerja Utama (KPI)
            </span>
          </div>
          <h2 className="mt-1 font-display text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
            Tren Kelulusan, Kehadiran &amp; Modul Digital per Paket (A, B, C)
          </h2>
          <p className="mt-0.5 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            {activePeriodLabel}
            {selectedProgram !== 'Semua' ? ` · Sorotan aktif: ${selectedProgram}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start lg:self-auto shrink-0">
          <div
            role="tablist"
            aria-label="Filter tampilan grafik KPI"
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 overflow-x-auto"
          >
            {focusOptions.map((opt) => {
              const isActive = focusMode === opt.id;
              return (
                <button
                  key={opt.id}
                  role="tab"
                  type="button"
                  aria-selected={isActive}
                  onClick={() => setFocusMode(opt.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleExportKpiPdf}
            disabled={exportingKpiPdf}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white transition-colors whitespace-nowrap shrink-0"
          >
            {exportingKpiPdf ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>{exportingKpiPdf ? 'Menyusun PDF...' : 'Ekspor Laporan KPI'}</span>
          </button>
        </div>
      </div>

      {/* Time-Range & YoY Filter Toolbar */}
      <div className="px-5 py-3 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 mr-1">
            <CalendarRange className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>Rentang Waktu</span>
          </div>

          <select
            aria-label="Filter tahun ajaran KPI"
            value={selectedAcademicYear}
            onChange={(e) => {
              const nextVal = e.target.value;
              setSelectedAcademicYear(nextVal);
              setSelectedMonth('ALL');
              if (nextVal === 'ALL') setCompareYoY(false);
            }}
            className="px-3 py-1.5 text-xs font-medium rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
          >
            <option value="ALL">Semua Tahun Ajaran</option>
            {academicYearOptions.map((year) => (
              <option key={year} value={year}>
                TA {year}
              </option>
            ))}
          </select>

          <div
            role="group"
            aria-label="Filter semester KPI"
            className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800"
          >
            {(
              [
                { id: 'ALL', label: 'Semua Semester' },
                { id: 'Ganjil', label: 'Ganjil' },
                { id: 'Genap', label: 'Genap' },
              ] as const
            ).map((sem) => {
              const isActive = selectedSemester === sem.id;
              return (
                <button
                  key={sem.id}
                  type="button"
                  onClick={() => {
                    setSelectedSemester(sem.id);
                    setSelectedMonth('ALL');
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {sem.label}
                </button>
              );
            })}
          </div>

          <select
            aria-label="Filter bulan KPI"
            value={activeMonthFilter}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="px-3 py-1.5 text-xs font-medium rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
          >
            <option value="ALL">Semua Bulan</option>
            {monthOptions.map((mk) => (
              <option key={mk} value={mk}>
                {formatMonthKeyLabel(mk)}
              </option>
            ))}
          </select>

          {previousAcademicYear && (
            <button
              type="button"
              aria-pressed={isYoYActive}
              onClick={handleToggleYoY}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                isYoYActive
                  ? 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <GitCompareArrows className="w-3.5 h-3.5 shrink-0" />
              <span>
                {isYoYActive
                  ? `YoY: vs TA ${previousAcademicYear}`
                  : `Bandingkan YoY (vs ${previousAcademicYear})`}
              </span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-3 text-xs">
          <span className="text-slate-500 dark:text-slate-400 tabular-nums">
            {currentSnapshot.filteredGradeCount} nilai ·{' '}
            {currentSnapshot.filteredAttendanceCount} presensi ·{' '}
            {currentSnapshot.filteredOnlineClassCount} kelas daring
          </span>
          {isCustomPeriodFilter && (
            <button
              type="button"
              onClick={handleResetPeriod}
              className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {/* 3-Column Flat Hairline-Divided KPI Headline Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 border-b border-slate-200 dark:border-slate-800">
        <div className="px-5 py-4">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 shrink-0" aria-hidden="true" />
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Tren Kelulusan / Ketuntasan
            </p>
          </div>
          <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {currentSnapshot.avgKelulusan}%
          </p>
          <div className="mt-1 space-y-0.5">
            {isYoYActive && previousSnapshot ? (
              renderDeltaBadgeText(
                yoyHeadlineDeltas.kelulusan,
                previousSnapshot.avgKelulusan,
                previousSnapshot.hasKelulusanData
              )
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {currentSnapshot.bestKelulusan && currentSnapshot.bestKelulusan.kelulusanRate > 0
                  ? `Tertinggi: ${currentSnapshot.bestKelulusan.paket} (${currentSnapshot.bestKelulusan.kelulusanRate}%)`
                  : 'Menunggu input leger nilai'}
              </p>
            )}
          </div>
        </div>

        <div className="px-5 py-4">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-xs bg-sky-600 shrink-0" aria-hidden="true" />
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Tingkat Kehadiran Warga Belajar
            </p>
          </div>
          <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {currentSnapshot.avgKehadiran}%
          </p>
          <div className="mt-1 space-y-0.5">
            {isYoYActive && previousSnapshot ? (
              renderDeltaBadgeText(
                yoyHeadlineDeltas.kehadiran,
                previousSnapshot.avgKehadiran,
                previousSnapshot.hasKehadiranData
              )
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {currentSnapshot.totalSessions} sesi presensi di Paket A, B, C
              </p>
            )}
          </div>
        </div>

        <div className="px-5 py-4">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-xs bg-violet-600 shrink-0" aria-hidden="true" />
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Pemanfaatan Modul Digital
            </p>
          </div>
          <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {currentSnapshot.avgModul}%
          </p>
          <div className="mt-1 space-y-0.5">
            {isYoYActive && previousSnapshot ? (
              renderDeltaBadgeText(
                yoyHeadlineDeltas.modul,
                previousSnapshot.avgModul,
                previousSnapshot.hasModulData
              )
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {currentSnapshot.totalOnlineClasses} kelas daring · {currentSnapshot.totalModulDocs}{' '}
                modul &amp; perangkat
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Main Content: Grouped Bar Chart + Per-Paket KPI Breakdown */}
      <div className="p-5 sm:p-6 grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Grouped Bar Chart */}
        <div className="xl:col-span-7 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
              {(focusMode === 'all' || focusMode === 'kelulusan') && (
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600" aria-hidden="true" />
                  <span>
                    Kelulusan {isYoYActive ? `(${selectedAcademicYear})` : '(%)'}
                  </span>
                  {isYoYActive && previousAcademicYear && (
                    <>
                      <span
                        className="ml-1 w-2.5 h-2.5 rounded-xs bg-emerald-200 dark:bg-emerald-900/80 border border-emerald-400/60"
                        aria-hidden="true"
                      />
                      <span className="text-slate-400 dark:text-slate-500">
                        {previousAcademicYear}
                      </span>
                    </>
                  )}
                </span>
              )}
              {(focusMode === 'all' || focusMode === 'kehadiran') && (
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span className="w-2.5 h-2.5 rounded-xs bg-sky-600" aria-hidden="true" />
                  <span>
                    Kehadiran {isYoYActive ? `(${selectedAcademicYear})` : '(%)'}
                  </span>
                  {isYoYActive && previousAcademicYear && (
                    <>
                      <span
                        className="ml-1 w-2.5 h-2.5 rounded-xs bg-sky-200 dark:bg-sky-900/80 border border-sky-400/60"
                        aria-hidden="true"
                      />
                      <span className="text-slate-400 dark:text-slate-500">
                        {previousAcademicYear}
                      </span>
                    </>
                  )}
                </span>
              )}
              {(focusMode === 'all' || focusMode === 'modul') && (
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span className="w-2.5 h-2.5 rounded-xs bg-violet-600" aria-hidden="true" />
                  <span>
                    Modul Digital {isYoYActive ? `(${selectedAcademicYear})` : '(%)'}
                  </span>
                  {isYoYActive && previousAcademicYear && (
                    <>
                      <span
                        className="ml-1 w-2.5 h-2.5 rounded-xs bg-violet-200 dark:bg-violet-900/80 border border-violet-400/60"
                        aria-hidden="true"
                      />
                      <span className="text-slate-400 dark:text-slate-500">
                        {previousAcademicYear}
                      </span>
                    </>
                  )}
                </span>
              )}
            </div>
            <span className="text-xs text-slate-400 dark:text-slate-500 tabular-nums">
              Target mutu: {TARGET_THRESHOLD}%
            </span>
          </div>

          {isYoYActive && previousSnapshot && !previousSnapshot.hasAnyData && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Belum ada arsip data untuk TA {previousAcademicYear}{' '}
              {selectedSemester === 'ALL' ? '' : `Semester ${selectedSemester}`} · Batang pembanding
              akan terisi otomatis ketika data tahun ajaran sebelumnya tersedia.
            </p>
          )}

          <div className="h-72 w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/30 p-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                margin={{ top: 12, right: 16, left: -14, bottom: 4 }}
                barGap={isYoYActive ? 3 : 6}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="rgba(148, 163, 184, 0.25)"
                />
                <XAxis
                  dataKey="shortName"
                  tick={{ fontSize: 12, fill: '#64748b', fontWeight: 600 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, 100]}
                  ticks={[0, 25, 50, 75, 100]}
                  tickFormatter={(val) => `${val}%`}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                />
                <ReferenceLine
                  y={TARGET_THRESHOLD}
                  stroke="#94a3b8"
                  strokeDasharray="4 4"
                  strokeWidth={1.25}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(148, 163, 184, 0.08)' }}
                  content={({ active, payload, label }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const datum = payload[0]?.payload as ChartPaketDatum | undefined;
                    if (!datum) return null;

                    const formatTooltipRow = (
                      title: string,
                      colorClass: string,
                      curr: number,
                      prev: number,
                      prevHas: boolean
                    ) => {
                      const diff = prevHas ? curr - prev : null;
                      return (
                        <div className="flex items-center justify-between gap-4">
                          <span className={colorClass}>{title}</span>
                          <span className="font-semibold text-white">
                            {curr}%
                            {isYoYActive && previousAcademicYear && (
                              <span className="ml-1.5 font-normal text-slate-400">
                                ({prevHas ? `vs ${prev}% · ${formatSignedDelta(diff || 0)}` : 'TA lalu: —'})
                              </span>
                            )}
                          </span>
                        </div>
                      );
                    };

                    return (
                      <div className="rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-xs text-slate-100 shadow-lg space-y-1.5">
                        <p className="font-semibold text-white">
                          {label} ·{' '}
                          <span className="font-normal text-slate-300 tabular-nums">
                            {datum.activeStudents} siswa aktif ({datum.classCount} rombel)
                          </span>
                        </p>
                        <div className="space-y-1 pt-1 border-t border-slate-800 tabular-nums">
                          {formatTooltipRow(
                            'Tren Kelulusan',
                            'text-emerald-400',
                            datum.kelulusanRate,
                            datum.prevKelulusanRate,
                            datum.prevHasKelulusanData
                          )}
                          {formatTooltipRow(
                            'Kehadiran Warga Belajar',
                            'text-sky-400',
                            datum.kehadiranRate,
                            datum.prevKehadiranRate,
                            datum.prevHasKehadiranData
                          )}
                          {formatTooltipRow(
                            'Pemanfaatan Modul Digital',
                            'text-violet-400',
                            datum.modulDigitalRate,
                            datum.prevModulDigitalRate,
                            datum.prevHasModulData
                          )}
                        </div>
                        <p className="pt-1 border-t border-slate-800 text-[11px] text-slate-400 tabular-nums">
                          {datum.attendanceSessionCount} sesi presensi · {datum.onlineClassCount}{' '}
                          kelas daring · {datum.modulAjarCount} dokumen ajar
                        </p>
                      </div>
                    );
                  }}
                />

                {/* Kelulusan Pair */}
                {(focusMode === 'all' || focusMode === 'kelulusan') && isYoYActive && (
                  <Bar
                    dataKey="prevKelulusanRate"
                    name={`Kelulusan ${previousAcademicYear || ''} (%)`}
                    fill="#a7f3d0"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={focusMode === 'all' ? 18 : 42}
                  />
                )}
                {(focusMode === 'all' || focusMode === 'kelulusan') && (
                  <Bar
                    dataKey="kelulusanRate"
                    name="Tren Kelulusan (%)"
                    fill="#059669"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={focusMode === 'all' ? (isYoYActive ? 18 : 32) : isYoYActive ? 42 : 56}
                  />
                )}

                {/* Kehadiran Pair */}
                {(focusMode === 'all' || focusMode === 'kehadiran') && isYoYActive && (
                  <Bar
                    dataKey="prevKehadiranRate"
                    name={`Kehadiran ${previousAcademicYear || ''} (%)`}
                    fill="#bae6fd"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={focusMode === 'all' ? 18 : 42}
                  />
                )}
                {(focusMode === 'all' || focusMode === 'kehadiran') && (
                  <Bar
                    dataKey="kehadiranRate"
                    name="Kehadiran Warga Belajar (%)"
                    fill="#0284c7"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={focusMode === 'all' ? (isYoYActive ? 18 : 32) : isYoYActive ? 42 : 56}
                  />
                )}

                {/* Modul Digital Pair */}
                {(focusMode === 'all' || focusMode === 'modul') && isYoYActive && (
                  <Bar
                    dataKey="prevModulDigitalRate"
                    name={`Modul Digital ${previousAcademicYear || ''} (%)`}
                    fill="#ddd6fe"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={focusMode === 'all' ? 18 : 42}
                  />
                )}
                {(focusMode === 'all' || focusMode === 'modul') && (
                  <Bar
                    dataKey="modulDigitalRate"
                    name="Pemanfaatan Modul Digital (%)"
                    fill="#7c3aed"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={focusMode === 'all' ? (isYoYActive ? 18 : 32) : isYoYActive ? 42 : 56}
                  />
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Right: Structured Per-Paket Breakdown */}
        <div className="xl:col-span-5 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Rincian Capaian per Paket
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {isYoYActive && previousAcademicYear
                ? `YoY vs TA ${previousAcademicYear}`
                : `Target ≥ ${TARGET_THRESHOLD}%`}
            </span>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {chartData.map((row) => {
              const isHighlighted = selectedProgram === row.paket;
              const metricRows = [
                {
                  label: 'Kelulusan',
                  curr: row.kelulusanRate,
                  prev: row.prevKelulusanRate,
                  prevHas: row.prevHasKelulusanData,
                  barClass: 'bg-emerald-600',
                  prevBarClass: 'bg-emerald-200 dark:bg-emerald-900',
                },
                {
                  label: 'Kehadiran',
                  curr: row.kehadiranRate,
                  prev: row.prevKehadiranRate,
                  prevHas: row.prevHasKehadiranData,
                  barClass: 'bg-sky-600',
                  prevBarClass: 'bg-sky-200 dark:bg-sky-900',
                },
                {
                  label: 'Modul Digital',
                  curr: row.modulDigitalRate,
                  prev: row.prevModulDigitalRate,
                  prevHas: row.prevHasModulData,
                  barClass: 'bg-violet-600',
                  prevBarClass: 'bg-violet-200 dark:bg-violet-900',
                },
              ];

              return (
                <div
                  key={row.paket}
                  className={`p-4 space-y-2.5 transition-colors ${
                    isHighlighted ? 'bg-emerald-50/40 dark:bg-emerald-950/20' : ''
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <span className="font-semibold text-sm text-slate-900 dark:text-white">
                        {row.paket}
                      </span>
                      <span className="ml-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {row.activeStudents} siswa · {row.classCount} rombel
                      </span>
                    </div>
                    <span
                      className={`text-xs font-semibold shrink-0 ${
                        row.statusTone === 'strong'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : row.statusTone === 'good'
                            ? 'text-sky-700 dark:text-sky-400'
                            : row.statusTone === 'attention'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {row.statusLabel}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    {metricRows.map((m) => {
                      const delta = isYoYActive && m.prevHas ? m.curr - m.prev : null;
                      return (
                        <div key={m.label} className="flex items-center gap-3 text-xs">
                          <span className="w-24 text-slate-500 dark:text-slate-400 shrink-0">
                            {m.label}
                          </span>
                          <div className="flex-1 space-y-0.5">
                            <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                              <div
                                className={`h-full rounded-full ${m.barClass}`}
                                style={{ width: `${m.curr}%` }}
                              />
                            </div>
                            {isYoYActive && (
                              <div className="h-1 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${m.prevBarClass}`}
                                  style={{ width: `${m.prev}%` }}
                                />
                              </div>
                            )}
                          </div>
                          <div className="w-20 text-right tabular-nums shrink-0">
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {m.curr}%
                            </span>
                            {isYoYActive && (
                              <span
                                className={`ml-1.5 text-[11px] font-semibold ${getDeltaTextColor(
                                  delta
                                )}`}
                              >
                                {delta !== null ? formatSignedDelta(delta) : '—'}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="px-4 py-2.5 bg-slate-50/70 dark:bg-slate-800/40 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-500 dark:text-slate-400">Telusuri sumber data:</span>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('grades')}
                className="inline-flex items-center gap-0.5 font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
              >
                <span>Nilai</span>
                <ArrowUpRight className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('attendance')}
                className="inline-flex items-center gap-0.5 font-semibold text-sky-700 dark:text-sky-400 hover:underline"
              >
                <span>Presensi</span>
                <ArrowUpRight className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('online-classes')}
                className="inline-flex items-center gap-0.5 font-semibold text-violet-700 dark:text-violet-400 hover:underline"
              >
                <span>Kelas Online</span>
                <ArrowUpRight className="w-3 h-3" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
