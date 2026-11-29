import React, { useMemo, useState } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowUpRight,
  RotateCcw,
  SlidersHorizontal,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  AttendanceSession,
  Classroom,
  ExamSubmission,
  GradeRecord,
  MonthlyActivityProgressLog,
  OnlineClassProgress,
  PageRoute,
  PaketType,
  SchoolSettings,
  Student,
  TaskSubmission,
  TeacherTask,
} from '../../types/siakad';
import { resolveStudentPlacement } from '../../utils/excelUtils';

type ForecastScenario = 'conservative' | 'baseline' | 'optimistic';

interface PrincipalForecastPanelProps {
  schoolSettings: SchoolSettings;
  selectedProgram: 'Semua' | PaketType;
  students: Student[];
  classes: Classroom[];
  gradeRecords: GradeRecord[];
  examSubmissions: ExamSubmission[];
  attendanceSessions: AttendanceSession[];
  tasks: TeacherTask[];
  taskSubmissions: TaskSubmission[];
  onlineClassProgress: OnlineClassProgress[];
  monthlyProgressLogs: MonthlyActivityProgressLog[];
  onNavigate: (route: PageRoute) => void;
}

interface TimelinePoint {
  label: string;
  isForecast: boolean;
  actualRate: number | null;
  forecastRate: number | null;
  bandBase: number | null;
  bandSpread: number | null;
  lowBound: number | null;
  highBound: number | null;
  sampleCount: number;
}

interface PaketForecastRow {
  paket: PaketType;
  activeStudents: number;
  currentRate: number;
  projectedRate: number;
  delta: number;
  projectedPassStudents: number;
  atRiskCount: number;
  attendanceRate: number;
  hasHistoricalData: boolean;
}

const PAKET_LIST: PaketType[] = ['Paket A', 'Paket B', 'Paket C'];
const TARGET_PASS_RATE = 75;
const MONTH_SHORT_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

function clampPercent(val: number): number {
  return Math.max(0, Math.min(100, Math.round(val)));
}

function normalizeText(value?: string): string {
  return (value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function getNextSemesters(
  academicYear: string,
  semester: 'Ganjil' | 'Genap'
): Array<{ academicYear: string; semester: 'Ganjil' | 'Genap'; shortLabel: string; fullLabel: string }> {
  const match = /^(\d{4})\s*\/\s*(\d{4})$/.exec((academicYear || '').trim());
  const startY = match ? Number(match[1]) : new Date().getFullYear();
  const endY = match ? Number(match[2]) : startY + 1;

  const first =
    semester === 'Ganjil'
      ? {
          academicYear: `${startY}/${endY}`,
          semester: 'Genap' as const,
        }
      : {
          academicYear: `${startY + 1}/${endY + 1}`,
          semester: 'Ganjil' as const,
        };

  const second =
    first.semester === 'Ganjil'
      ? {
          academicYear: first.academicYear,
          semester: 'Genap' as const,
        }
      : {
          academicYear: `${Number(first.academicYear.split('/')[0]) + 1}/${
            Number(first.academicYear.split('/')[1]) + 1
          }`,
          semester: 'Ganjil' as const,
        };

  return [first, second].map((item) => ({
    ...item,
    shortLabel: `${item.semester === 'Ganjil' ? 'Ganjil' : 'Genap'} ${item.academicYear.slice(2, 4)}/${item.academicYear.slice(7, 9)}`,
    fullLabel: `Semester ${item.semester} TA ${item.academicYear}`,
  }));
}

function parseMonthKeyFromIso(dateStr?: string): string | null {
  if (!dateStr) return null;
  const match = /^(\d{4})-(\d{2})/.exec(dateStr.trim());
  if (match) return `${match[1]}-${match[2]}`;
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function formatShortMonthKey(monthKey: string): string {
  const [y, m] = monthKey.split('-');
  const idx = Number(m) - 1;
  const label = MONTH_SHORT_ID[idx];
  return label && y ? `${label} '${y.slice(2)}` : monthKey;
}

function computeLinearSlope(values: number[]): number {
  const n = values.length;
  if (n < 2) return 0;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (let i = 0; i < n; i += 1) {
    sumX += i;
    sumY += values[i];
    sumXY += i * values[i];
    sumXX += i * i;
  }
  const denom = n * sumXX - sumX * sumX;
  if (denom === 0) return 0;
  return (n * sumXY - sumX * sumY) / denom;
}

export const PrincipalForecastPanel: React.FC<PrincipalForecastPanelProps> = ({
  schoolSettings,
  selectedProgram,
  students,
  classes,
  gradeRecords,
  examSubmissions,
  attendanceSessions,
  tasks,
  taskSubmissions,
  onlineClassProgress,
  monthlyProgressLogs,
  onNavigate,
}) => {
  const [scenario, setScenario] = useState<ForecastScenario>('baseline');
  const [attendanceBoost, setAttendanceBoost] = useState<number>(0);
  const [mentoringCoverage, setMentoringCoverage] = useState<number>(0);

  const nextSemesters = useMemo(
    () => getNextSemesters(schoolSettings.academicYear, schoolSettings.semester),
    [schoolSettings.academicYear, schoolSettings.semester]
  );

  const forecastModel = useMemo(() => {
    const matchesSelectedProgram = (paket?: PaketType | string) =>
      selectedProgram === 'Semua' || paket === selectedProgram;

    const computeGroupForecast = (targetPaket: 'ALL' | PaketType) => {
      const inGroup = (paket?: PaketType | string) =>
        targetPaket === 'ALL' ? matchesSelectedProgram(paket) : paket === targetPaket;

      const groupStudents = students.filter((s) => {
        const p = resolveStudentPlacement(s, classes).paket;
        return s.status === 'Aktif' && inGroup(p);
      });

      const groupGrades = gradeRecords.filter((g) => inGroup(g.paket));
      const groupExamSubs = examSubmissions.filter((sub) => inGroup(sub.paket));
      const groupSessions = attendanceSessions.filter((s) => inGroup(s.paket));
      const groupTasks = tasks.filter((t) => inGroup(t.paket));
      const groupTaskIds = new Set(groupTasks.map((t) => t.id));
      const groupTaskSubs = taskSubmissions.filter((sub) => groupTaskIds.has(sub.taskId));
      const groupOnlineProg = onlineClassProgress.filter((p) => inGroup(p.paket));
      const groupMonthlyLogs = monthlyProgressLogs.filter((l) => inGroup(l.paket));

      // 1. Current pass rate
      let currentRate = 0;
      let hasHistoricalData = false;
      if (groupGrades.length > 0) {
        hasHistoricalData = true;
        const passed = groupGrades.filter(
          (g) => g.isPassed || Number(g.finalScore) >= (g.kkm || 75)
        ).length;
        currentRate = Math.round((passed / groupGrades.length) * 100);
      } else if (groupExamSubs.length > 0) {
        hasHistoricalData = true;
        const passed = groupExamSubs.filter((s) => Number(s.finalScore) >= 75).length;
        currentRate = Math.round((passed / groupExamSubs.length) * 100);
      }

      // 2. Historical timeline buckets (prefer academicYear+semester buckets if >= 2, else monthly)
      const semesterMap = new Map<string, { sortKey: string; label: string; passed: number; total: number }>();
      groupGrades.forEach((g) => {
        const yr = g.academicYear || schoolSettings.academicYear;
        const sem = g.semester || schoolSettings.semester;
        const semNum = sem === 'Ganjil' ? '1' : '2';
        const key = `${yr}-${semNum}`;
        const existing = semesterMap.get(key) || {
          sortKey: key,
          label: `${sem === 'Ganjil' ? 'Ganjil' : 'Genap'} ${yr.slice(2, 4)}/${yr.slice(7, 9)}`,
          passed: 0,
          total: 0,
        };
        existing.total += 1;
        if (g.isPassed || Number(g.finalScore) >= (g.kkm || 75)) existing.passed += 1;
        semesterMap.set(key, existing);
      });

      const monthMap = new Map<string, { sortKey: string; label: string; passed: number; total: number }>();
      groupGrades.forEach((g) => {
        const mk = parseMonthKeyFromIso(g.updatedAt || g.createdAt);
        if (!mk) return;
        const existing = monthMap.get(mk) || {
          sortKey: mk,
          label: formatShortMonthKey(mk),
          passed: 0,
          total: 0,
        };
        existing.total += 1;
        if (g.isPassed || Number(g.finalScore) >= (g.kkm || 75)) existing.passed += 1;
        monthMap.set(mk, existing);
      });
      if (monthMap.size < 2) {
        groupExamSubs.forEach((sub) => {
          const mk = parseMonthKeyFromIso(sub.submittedAt || sub.updatedAt);
          if (!mk) return;
          const existing = monthMap.get(mk) || {
            sortKey: mk,
            label: formatShortMonthKey(mk),
            passed: 0,
            total: 0,
          };
          existing.total += 1;
          if (Number(sub.finalScore) >= 75) existing.passed += 1;
          monthMap.set(mk, existing);
        });
      }

      const rawBuckets =
        semesterMap.size >= 2
          ? Array.from(semesterMap.values()).sort((a, b) => a.sortKey.localeCompare(b.sortKey))
          : Array.from(monthMap.values())
              .sort((a, b) => a.sortKey.localeCompare(b.sortKey))
              .slice(-4);

      const historicalPoints =
        rawBuckets.length > 0
          ? rawBuckets.map((b) => ({
              label: b.label,
              rate: Math.round((b.passed / b.total) * 100),
              sampleCount: b.total,
            }))
          : hasHistoricalData
            ? [
                {
                  label: `${schoolSettings.semester} ${schoolSettings.academicYear.slice(2, 4)}/${schoolSettings.academicYear.slice(7, 9)}`,
                  rate: currentRate,
                  sampleCount: groupGrades.length || groupExamSubs.length,
                },
              ]
            : [];

      const historicalSlope = computeLinearSlope(historicalPoints.map((p) => p.rate));
      const dampenedSlope = Math.max(-8, Math.min(8, historicalSlope * 0.6));

      // 3. Leading indicator: Attendance rate
      let hadirTotal = 0;
      let attAllTotal = 0;
      groupSessions.forEach((ses) => {
        hadirTotal += ses.summaryHadir;
        attAllTotal += ses.summaryHadir + ses.summaryIzin + ses.summarySakit + ses.summaryAlpa;
      });
      const attendanceRate = attAllTotal > 0 ? Math.round((hadirTotal / attAllTotal) * 100) : 0;
      const effectiveAttendance = Math.min(100, attendanceRate + attendanceBoost);
      const attendanceSignal =
        attAllTotal > 0 ? (effectiveAttendance - 80) * 0.18 : attendanceBoost * 0.18;

      // 4. Leading indicator: Learning progress & task completion
      const progressSamples: number[] = [];
      groupMonthlyLogs.forEach((l) => progressSamples.push(Number(l.progressPercent) || 0));
      groupOnlineProg.forEach((p) => progressSamples.push(Number(p.progressPercent) || 0));
      if (groupTaskSubs.length > 0) {
        const gradedGood = groupTaskSubs.filter(
          (s) => s.status === 'Sudah Dinilai' && Number(s.score) >= 75
        ).length;
        const onTimeRatio = Math.round(
          ((groupTaskSubs.filter((s) => !s.isLate).length * 0.5 + gradedGood * 0.5) /
            groupTaskSubs.length) *
            100
        );
        progressSamples.push(onTimeRatio);
      }
      const avgEngagement =
        progressSamples.length > 0
          ? progressSamples.reduce((a, b) => a + b, 0) / progressSamples.length
          : 75;
      const engagementSignal = (avgEngagement - 75) * 0.14;

      // 5. At-risk drag (students currently averaging < 75 or attendance < 75%)
      let atRiskCount = 0;
      groupStudents.forEach((student) => {
        const normNis = normalizeText(student.nis);
        const sGrades = groupGrades.filter(
          (g) => g.studentId === student.id || (normNis && normalizeText(g.studentNis) === normNis)
        );
        const sAvg =
          sGrades.length > 0
            ? sGrades.reduce((sum, g) => sum + (Number(g.finalScore) || 0), 0) / sGrades.length
            : null;
        if (sAvg !== null && sAvg < 75) {
          atRiskCount += 1;
        }
      });

      const riskRatio = groupStudents.length > 0 ? atRiskCount / groupStudents.length : 0;
      // Mentoring coverage reduces at-risk drag up to 70%
      const mitigatedRiskRatio = riskRatio * (1 - (mentoringCoverage / 100) * 0.7);
      const riskDrag = mitigatedRiskRatio * 12;

      // Sample size determines confidence band width
      const totalEvidence =
        groupGrades.length + groupExamSubs.length + groupSessions.length + groupMonthlyLogs.length;
      const uncertaintyMargin = totalEvidence >= 25 ? 4 : totalEvidence >= 10 ? 5.5 : 7;

      const scenarioOffset =
        scenario === 'optimistic'
          ? uncertaintyMargin * 0.75
          : scenario === 'conservative'
            ? -uncertaintyMargin * 0.75
            : 0;

      const baseRawNext1 = hasHistoricalData
        ? currentRate + dampenedSlope + attendanceSignal + engagementSignal - riskDrag
        : 0;

      const projectedNext1 = hasHistoricalData ? clampPercent(baseRawNext1 + scenarioOffset) : 0;
      const lowNext1 = hasHistoricalData ? clampPercent(baseRawNext1 - uncertaintyMargin) : 0;
      const highNext1 = hasHistoricalData ? clampPercent(baseRawNext1 + uncertaintyMargin) : 0;

      // Second semester out (further dampened)
      const secondStepDelta =
        (dampenedSlope * 0.55 + attendanceSignal * 0.65 + engagementSignal * 0.5 - riskDrag * 0.45);
      const baseRawNext2 = hasHistoricalData ? baseRawNext1 + secondStepDelta : 0;
      const projectedNext2 = hasHistoricalData
        ? clampPercent(baseRawNext2 + scenarioOffset * 1.15)
        : 0;
      const lowNext2 = hasHistoricalData
        ? clampPercent(baseRawNext2 - uncertaintyMargin * 1.25)
        : 0;
      const highNext2 = hasHistoricalData
        ? clampPercent(baseRawNext2 + uncertaintyMargin * 1.25)
        : 0;

      // Pure simulation impact (difference vs 0 boost & 0 mentoring)
      const baselineWithoutPolicy = hasHistoricalData
        ? clampPercent(
            currentRate +
              dampenedSlope +
              (attAllTotal > 0 ? (attendanceRate - 80) * 0.18 : 0) +
              engagementSignal -
              riskRatio * 12 +
              scenarioOffset
          )
        : 0;
      const policyImpactDelta = projectedNext1 - baselineWithoutPolicy;

      let confidenceLabel: 'Tinggi' | 'Sedang' | 'Awal' = 'Awal';
      if (totalEvidence >= 25) confidenceLabel = 'Tinggi';
      else if (totalEvidence >= 10) confidenceLabel = 'Sedang';

      let primaryDriver = 'Stabilitas Nilai Historis';
      if (attendanceBoost > 0 || mentoringCoverage > 0) {
        primaryDriver = 'Simulasi Intervensi Kepala PKBM';
      } else if (riskDrag > 3) {
        primaryDriver = 'Tekanan Siswa Di Bawah KKM';
      } else if (attendanceSignal >= engagementSignal && attAllTotal > 0) {
        primaryDriver =
          attendanceRate >= 80
            ? 'Kedisiplinan Kehadiran Positif'
            : 'Perlu Penguatan Kehadiran';
      } else if (progressSamples.length > 0) {
        primaryDriver = 'Progres Modul & Tugas Belajar';
      }

      return {
        activeStudents: groupStudents.length,
        currentRate,
        projectedNext1,
        projectedNext2,
        lowNext1,
        highNext1,
        lowNext2,
        highNext2,
        delta: projectedNext1 - currentRate,
        atRiskCount,
        attendanceRate,
        hasHistoricalData,
        historicalPoints,
        totalEvidence,
        gradeSampleCount: groupGrades.length + groupExamSubs.length,
        sessionSampleCount: groupSessions.length,
        confidenceLabel,
        primaryDriver,
        policyImpactDelta,
      };
    };

    const overall = computeGroupForecast('ALL');
    const paketRows: PaketForecastRow[] = PAKET_LIST.map((paket) => {
      const m = computeGroupForecast(paket);
      return {
        paket,
        activeStudents: m.activeStudents,
        currentRate: m.currentRate,
        projectedRate: m.projectedNext1,
        delta: m.delta,
        projectedPassStudents: Math.round((m.activeStudents * m.projectedNext1) / 100),
        atRiskCount: m.atRiskCount,
        attendanceRate: m.attendanceRate,
        hasHistoricalData: m.hasHistoricalData,
      };
    });

    // Build continuous Recharts timeline (bridge last actual point to forecast line)
    const timeline: TimelinePoint[] = [];
    overall.historicalPoints.forEach((pt, idx) => {
      const isLastActual = idx === overall.historicalPoints.length - 1;
      timeline.push({
        label: pt.label,
        isForecast: false,
        actualRate: pt.rate,
        forecastRate: isLastActual ? pt.rate : null,
        bandBase: isLastActual ? pt.rate : null,
        bandSpread: isLastActual ? 0 : null,
        lowBound: isLastActual ? pt.rate : null,
        highBound: isLastActual ? pt.rate : null,
        sampleCount: pt.sampleCount,
      });
    });

    if (overall.hasHistoricalData) {
      timeline.push({
        label: `Proyeksi ${nextSemesters[0].shortLabel}`,
        isForecast: true,
        actualRate: null,
        forecastRate: overall.projectedNext1,
        bandBase: overall.lowNext1,
        bandSpread: Math.max(0, overall.highNext1 - overall.lowNext1),
        lowBound: overall.lowNext1,
        highBound: overall.highNext1,
        sampleCount: overall.activeStudents,
      });
      timeline.push({
        label: `Proyeksi ${nextSemesters[1].shortLabel}`,
        isForecast: true,
        actualRate: null,
        forecastRate: overall.projectedNext2,
        bandBase: overall.lowNext2,
        bandSpread: Math.max(0, overall.highNext2 - overall.lowNext2),
        lowBound: overall.lowNext2,
        highBound: overall.highNext2,
        sampleCount: overall.activeStudents,
      });
    }

    return { overall, paketRows, timeline };
  }, [
    selectedProgram,
    students,
    classes,
    gradeRecords,
    examSubmissions,
    attendanceSessions,
    tasks,
    taskSubmissions,
    onlineClassProgress,
    monthlyProgressLogs,
    schoolSettings.academicYear,
    schoolSettings.semester,
    scenario,
    attendanceBoost,
    mentoringCoverage,
    nextSemesters,
  ]);

  const { overall, paketRows, timeline } = forecastModel;
  const projectedPassTotal = Math.round((overall.activeStudents * overall.projectedNext1) / 100);
  const estimatedNeedSupport = Math.max(0, overall.activeStudents - projectedPassTotal);
  const isSimulationModified =
    scenario !== 'baseline' || attendanceBoost > 0 || mentoringCoverage > 0;

  const scenarioOptions: Array<{ id: ForecastScenario; label: string }> = [
    { id: 'conservative', label: 'Konservatif' },
    { id: 'baseline', label: 'Realistis' },
    { id: 'optimistic', label: 'Optimistis' },
  ];

  const handleResetSimulation = () => {
    setScenario('baseline');
    setAttendanceBoost(0);
    setMentoringCoverage(0);
  };

  return (
    <section
      aria-label="Proyeksi Kinerja Masa Depan"
      className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden"
    >
      {/* Panel Header */}
      <div className="px-5 py-4 sm:px-6 sm:py-5 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sky-700 dark:text-sky-400">
            <TrendingUp className="w-4 h-4 shrink-0" />
            <span className="text-xs font-semibold uppercase tracking-wider">
              Proyeksi Kinerja Masa Depan
            </span>
          </div>
          <h2 className="mt-1 font-display text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
            Prediksi Tren Kelulusan {nextSemesters[0].fullLabel}
          </h2>
          <p className="mt-0.5 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Model prediktif berbasis data historis nilai, kehadiran, tugas &amp; progres belajar ·{' '}
            {selectedProgram === 'Semua'
              ? 'Semua Program (Paket A, B, C)'
              : `Cakupan ${selectedProgram}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start lg:self-auto shrink-0">
          <div
            role="tablist"
            aria-label="Skenario proyeksi kelulusan"
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800"
          >
            {scenarioOptions.map((opt) => {
              const isActive = scenario === opt.id;
              return (
                <button
                  key={opt.id}
                  role="tab"
                  type="button"
                  aria-selected={isActive}
                  onClick={() => setScenario(opt.id)}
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
        </div>
      </div>

      {/* 3-Column Flat Hairline-Divided Forecast Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 border-b border-slate-200 dark:border-slate-800">
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Proyeksi Kelulusan ({nextSemesters[0].shortLabel})
          </p>
          <div className="mt-1.5 flex items-baseline gap-2.5">
            <span className="font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              {overall.hasHistoricalData ? `${overall.projectedNext1}%` : '—'}
            </span>
            {overall.hasHistoricalData && (
              <span
                className={`inline-flex items-center gap-1 text-xs font-semibold tabular-nums ${
                  overall.delta > 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : overall.delta < 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {overall.delta >= 0 ? (
                  <TrendingUp className="w-3.5 h-3.5" />
                ) : (
                  <TrendingDown className="w-3.5 h-3.5" />
                )}
                <span>
                  {overall.delta > 0 ? `+${overall.delta}%` : `${overall.delta}%`} vs saat ini (
                  {overall.currentRate}%)
                </span>
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {overall.hasHistoricalData
              ? `Rentang estimasi: ${overall.lowNext1}% – ${overall.highNext1}%`
              : 'Menunggu data historis nilai atau ujian'}
          </p>
        </div>

        <div className="px-5 py-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Estimasi Warga Belajar Tuntas / Lulus
          </p>
          <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {overall.hasHistoricalData
              ? `~${projectedPassTotal} / ${overall.activeStudents}`
              : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {overall.hasHistoricalData
              ? estimatedNeedSupport > 0
                ? `Estimasi ${estimatedNeedSupport} siswa perlu pendampingan intensif`
                : 'Seluruh siswa aktif diproyeksikan tuntas KKM'
              : 'Belum cukup data untuk proyeksi jumlah siswa'}
          </p>
        </div>

        <div className="px-5 py-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Faktor Penggerak &amp; Keyakinan Model
          </p>
          <p className="mt-1.5 font-display text-lg font-bold text-slate-900 dark:text-white truncate">
            {overall.primaryDriver}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Keyakinan{' '}
            <span
              className={`font-semibold ${
                overall.confidenceLabel === 'Tinggi'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : overall.confidenceLabel === 'Sedang'
                    ? 'text-sky-700 dark:text-sky-400'
                    : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              {overall.confidenceLabel}
            </span>{' '}
            · {overall.gradeSampleCount} data nilai · {overall.sessionSampleCount} sesi presensi
          </p>
        </div>
      </div>

      {/* Main Content: Forecast Trajectory Chart + Paket Breakdown & Policy Simulator */}
      <div className="p-5 sm:p-6 grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Trajectory & Confidence Band Chart */}
        <div className="xl:col-span-7 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <span className="w-3 h-0.5 bg-emerald-600 inline-block" aria-hidden="true" />
                Aktual Historis (%)
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium">
                <span
                  className="w-3 h-0.5 border-t-2 border-dashed border-sky-600 inline-block"
                  aria-hidden="true"
                />
                Proyeksi Semester Berikutnya (%)
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-500 dark:text-slate-400">
                <span
                  className="w-2.5 h-2.5 rounded-xs bg-sky-200/80 dark:bg-sky-900/70 inline-block"
                  aria-hidden="true"
                />
                Rentang Estimasi
              </span>
            </div>
            <span className="text-xs text-slate-400 dark:text-slate-500 tabular-nums">
              Target KKM: {TARGET_PASS_RATE}%
            </span>
          </div>

          {timeline.length > 0 ? (
            <div className="h-72 w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/30 p-4">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={timeline}
                  margin={{ top: 14, right: 18, left: -14, bottom: 4 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke="rgba(148, 163, 184, 0.25)"
                  />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#64748b', fontWeight: 500 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 100]}
                    ticks={[0, 25, 50, 75, 100]}
                    tickFormatter={(v) => `${v}%`}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <ReferenceLine
                    y={TARGET_PASS_RATE}
                    stroke="#94a3b8"
                    strokeDasharray="4 4"
                    strokeWidth={1.25}
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const pt = payload[0]?.payload as TimelinePoint | undefined;
                      if (!pt) return null;
                      return (
                        <div className="rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-xs text-slate-100 shadow-lg space-y-1.5">
                          <p className="font-semibold text-white">
                            {pt.label}{' '}
                            <span className="font-normal text-slate-400">
                              · {pt.isForecast ? 'Prediksi' : 'Aktual Historis'}
                            </span>
                          </p>
                          <div className="pt-1 border-t border-slate-800 space-y-1 tabular-nums">
                            {pt.actualRate !== null && (
                              <div className="flex items-center justify-between gap-4">
                                <span className="text-emerald-400">Tingkat Kelulusan Aktual</span>
                                <span className="font-semibold text-white">{pt.actualRate}%</span>
                              </div>
                            )}
                            {pt.isForecast && pt.forecastRate !== null && (
                              <>
                                <div className="flex items-center justify-between gap-4">
                                  <span className="text-sky-400">Proyeksi Kelulusan</span>
                                  <span className="font-semibold text-white">
                                    {pt.forecastRate}%
                                  </span>
                                </div>
                                <div className="flex items-center justify-between gap-4 text-slate-300">
                                  <span>Rentang Estimasi</span>
                                  <span>
                                    {pt.lowBound}% – {pt.highBound}%
                                  </span>
                                </div>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    }}
                  />
                  {/* Confidence Band (transparent base + shaded spread) */}
                  <Area
                    type="monotone"
                    dataKey="bandBase"
                    stackId="band"
                    stroke="none"
                    fill="transparent"
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                  <Area
                    type="monotone"
                    dataKey="bandSpread"
                    stackId="band"
                    stroke="none"
                    fill="rgba(2, 132, 199, 0.14)"
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="actualRate"
                    name="Aktual Historis (%)"
                    stroke="#059669"
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: '#059669', strokeWidth: 0 }}
                    activeDot={{ r: 6 }}
                    connectNulls={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="forecastRate"
                    name="Proyeksi Kelulusan (%)"
                    stroke="#0284c7"
                    strokeWidth={2.5}
                    strokeDasharray="6 4"
                    dot={{ r: 4.5, fill: '#0284c7', stroke: '#ffffff', strokeWidth: 1.5 }}
                    activeDot={{ r: 6 }}
                    connectNulls={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-72 flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/30 p-6 text-center text-sm text-slate-500 dark:text-slate-400">
              Belum tersedia data historis nilai atau hasil ujian untuk membentuk kurva proyeksi.
            </div>
          )}
        </div>

        {/* Right: Per-Paket Projection & Interactive Policy Simulator */}
        <div className="xl:col-span-5 space-y-4">
          {/* Per-Paket Forecast Table */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Proyeksi Kelulusan per Paket
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {nextSemesters[0].shortLabel}
              </span>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {paketRows.map((row) => (
                <div
                  key={row.paket}
                  className="px-4 py-3 flex items-center justify-between gap-3 text-xs sm:text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-white">{row.paket}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {row.hasHistoricalData
                        ? `~${row.projectedPassStudents}/${row.activeStudents} siswa tuntas · Hadir ${row.attendanceRate}%`
                        : `${row.activeStudents} siswa aktif · Belum ada data nilai`}
                    </p>
                  </div>

                  <div className="text-right shrink-0 tabular-nums">
                    {row.hasHistoricalData ? (
                      <>
                        <p className="font-semibold text-slate-900 dark:text-white">
                          <span className="text-slate-400 dark:text-slate-500 font-normal">
                            {row.currentRate}% →{' '}
                          </span>
                          <span>{row.projectedRate}%</span>
                        </p>
                        <p
                          className={`text-xs font-semibold ${
                            row.delta > 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : row.delta < 0
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {row.delta > 0 ? `+${row.delta}%` : `${row.delta}%`} proyeksi
                        </p>
                      </>
                    ) : (
                      <span className="text-xs text-slate-400 dark:text-slate-500">—</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Interactive Policy Simulator */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3 bg-slate-50/50 dark:bg-slate-950/30">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                <SlidersHorizontal className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                <span>Simulasi Intervensi Kebijakan</span>
              </div>
              {isSimulationModified && (
                <button
                  type="button"
                  onClick={handleResetSimulation}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset</span>
                </button>
              )}
            </div>

            <div className="space-y-3">
              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label
                    htmlFor="forecast-attendance-boost"
                    className="text-slate-600 dark:text-slate-300"
                  >
                    Target Kenaikan Kehadiran
                  </label>
                  <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                    +{attendanceBoost}%
                  </span>
                </div>
                <input
                  id="forecast-attendance-boost"
                  type="range"
                  min={0}
                  max={15}
                  step={1}
                  value={attendanceBoost}
                  onChange={(e) => setAttendanceBoost(Number(e.target.value))}
                  className="w-full accent-emerald-600 cursor-pointer"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label
                    htmlFor="forecast-mentoring-coverage"
                    className="text-slate-600 dark:text-slate-300"
                  >
                    Pendampingan Siswa Berisiko
                  </label>
                  <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                    {mentoringCoverage}%
                  </span>
                </div>
                <input
                  id="forecast-mentoring-coverage"
                  type="range"
                  min={0}
                  max={100}
                  step={10}
                  value={mentoringCoverage}
                  onChange={(e) => setMentoringCoverage(Number(e.target.value))}
                  className="w-full accent-sky-600 cursor-pointer"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                Dampak simulasi:{' '}
                <strong className="text-slate-900 dark:text-white">
                  {overall.policyImpactDelta > 0
                    ? `+${overall.policyImpactDelta}%`
                    : `${overall.policyImpactDelta}%`}
                </strong>{' '}
                kelulusan
              </span>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('grades')}
                  className="inline-flex items-center gap-0.5 font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                >
                  <span>Leger Nilai</span>
                  <ArrowUpRight className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('monthly-report')}
                  className="inline-flex items-center gap-0.5 font-semibold text-sky-700 dark:text-sky-400 hover:underline"
                >
                  <span>Progres Bulanan</span>
                  <ArrowUpRight className="w-3 h-3" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
