import React, { useMemo, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, BarChart3, Layers } from 'lucide-react';
import {
  GradeRecord,
  PageRoute,
  PaketType,
  Student,
  Subject,
  UserRole,
} from '../../types/siakad';
import { ANIMATION_DURATIONS } from '../../config/animations';

interface SubjectGradeAverageChartProps {
  gradeRecords: GradeRecord[];
  subjects: Subject[];
  effectiveRole: UserRole;
  currentStudent: Student | null;
  selectedProgram: 'Semua' | PaketType;
  onProgramChange?: (paket: 'Semua' | PaketType) => void;
  onNavigate: (route: PageRoute) => void;
  reducedMotion: boolean;
}

interface SubjectStatDatum {
  subjectKey: string;
  subjectName: string;
  shortLabel: string;
  paket: PaketType;
  avgFinal: number;
  avgTugas: number;
  avgUh: number;
  avgAsesmen: number;
  avgPraktik: number;
  avgSikap: number;
  kkm: number;
  minScore: number;
  maxScore: number;
  recordCount: number;
  passedCount: number;
  passRate: number;
  isAboveKkm: boolean;
}

type ChartMode = 'summary' | 'components';
type SortMode = 'highest' | 'lowest' | 'alpha';

function shortenSubjectLabel(name: string): string {
  const clean = name.trim();
  if (clean.length <= 16) return clean;
  // Prefer crisp abbreviations for common Indonesian subject prefixes
  const condensed = clean
    .replace(/^Bahasa Indonesia/i, 'B. Indo')
    .replace(/^Bahasa Inggris/i, 'B. Inggris')
    .replace(/^Matematika/i, 'MTK')
    .replace(/^Pendidikan Pancasila/i, 'PPKn')
    .replace(/^Pendidikan Agama/i, 'PAI')
    .replace(/^Ilmu Pengetahuan Alam/i, 'IPA')
    .replace(/^Ilmu Pengetahuan Sosial/i, 'IPS')
    .replace(/^Kewirausahaan/i, 'Kewirausahaan')
    .replace(/^Ekonomi & Akuntansi/i, 'Ekonomi')
    .replace(/^Desain Grafis.*$/i, 'Desain Grafis');

  if (condensed.length <= 18) return condensed;
  return `${condensed.slice(0, 16).trimEnd()}…`;
}

function getBarColor(avgFinal: number, kkm: number): string {
  if (avgFinal < kkm) return '#D97706'; // Amber — perlu pendampingan
  if (avgFinal >= 85) return '#047857'; // Emerald — sangat baik
  return '#0F766E'; // Teal — tuntas
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: SubjectStatDatum }>;
  chartMode: ChartMode;
  isStudentView: boolean;
}

const SubjectGradeTooltip: React.FC<CustomTooltipProps> = ({
  active,
  payload,
  chartMode,
  isStudentView,
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const d = payload[0].payload;

  return (
    <div className="rounded-xl border border-emerald-950/15 dark:border-white/15 bg-white dark:bg-slate-900 px-3.5 py-3 shadow-lg text-xs max-w-[260px]">
      <p className="font-display font-bold text-slate-900 dark:text-white leading-snug">
        {d.subjectName}
      </p>
      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
        {d.paket}
        <span aria-hidden="true"> · </span>
        KKTP {d.kkm}
        {!isStudentView && (
          <>
            <span aria-hidden="true"> · </span>
            <span className="tabular-nums">{d.recordCount} data nilai</span>
          </>
        )}
      </p>

      <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-baseline justify-between gap-4">
        <span className="text-slate-600 dark:text-slate-300 font-medium">
          {isStudentView ? 'Nilai Akhir' : 'Rata-rata Nilai'}
        </span>
        <span
          className={`font-display font-extrabold text-base tabular-nums ${
            d.isAboveKkm
              ? 'text-emerald-700 dark:text-emerald-400'
              : 'text-amber-600 dark:text-amber-400'
          }`}
        >
          {d.avgFinal.toFixed(1)}
        </span>
      </div>

      {!isStudentView && (
        <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
          <span>Ketuntasan</span>
          <span className="font-semibold text-slate-700 dark:text-slate-200">
            {d.passedCount}/{d.recordCount} murid ({d.passRate}%)
          </span>
        </div>
      )}

      {!isStudentView && d.recordCount > 1 && (
        <div className="mt-0.5 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
          <span>Rentang Nilai</span>
          <span>
            {d.minScore} – {d.maxScore}
          </span>
        </div>
      )}

      <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] tabular-nums">
        <div className="flex justify-between text-slate-600 dark:text-slate-300">
          <span>Tugas</span>
          <span className="font-semibold">{d.avgTugas.toFixed(1)}</span>
        </div>
        <div className="flex justify-between text-slate-600 dark:text-slate-300">
          <span>UH</span>
          <span className="font-semibold">{d.avgUh.toFixed(1)}</span>
        </div>
        <div className="flex justify-between text-slate-600 dark:text-slate-300">
          <span>Asesmen</span>
          <span className="font-semibold">{d.avgAsesmen.toFixed(1)}</span>
        </div>
        <div className="flex justify-between text-slate-600 dark:text-slate-300">
          <span>Praktik</span>
          <span className="font-semibold">{d.avgPraktik.toFixed(1)}</span>
        </div>
      </div>

      {chartMode === 'summary' && (
        <p
          className={`mt-2 text-[11px] font-semibold ${
            d.isAboveKkm
              ? 'text-emerald-700 dark:text-emerald-400'
              : 'text-amber-700 dark:text-amber-400'
          }`}
        >
          {d.isAboveKkm
            ? 'Memenuhi ambang ketuntasan (KKTP)'
            : 'Di bawah KKTP · Perlu pendampingan'}
        </p>
      )}
    </div>
  );
};

export const SubjectGradeAverageChart: React.FC<SubjectGradeAverageChartProps> = ({
  gradeRecords,
  subjects,
  effectiveRole,
  currentStudent,
  selectedProgram,
  onProgramChange,
  onNavigate,
  reducedMotion,
}) => {
  const [chartMode, setChartMode] = useState<ChartMode>('summary');
  const [sortMode, setSortMode] = useState<SortMode>('highest');

  const isStudentView = effectiveRole === 'murid';

  const subjectLookup = useMemo(() => {
    const map = new Map<string, Subject>();
    subjects.forEach((s) => map.set(s.id, s));
    return map;
  }, [subjects]);

  // Filter records by role & selected Paket
  const scopedRecords = useMemo(() => {
    if (isStudentView) {
      if (!currentStudent) return [];
      return gradeRecords.filter(
        (r) => r.studentId === currentStudent.id || r.studentNis === currentStudent.nis
      );
    }
    if (selectedProgram !== 'Semua') {
      return gradeRecords.filter((r) => r.paket === selectedProgram);
    }
    return gradeRecords;
  }, [gradeRecords, isStudentView, currentStudent, selectedProgram]);

  // Aggregate per subject
  const chartData = useMemo<SubjectStatDatum[]>(() => {
    const groups = new Map<
      string,
      {
        subjectKey: string;
        subjectName: string;
        paket: PaketType;
        kkm: number;
        records: GradeRecord[];
      }
    >();

    scopedRecords.forEach((rec) => {
      const subObj = subjectLookup.get(rec.subjectId);
      const subjectName = subObj?.name || rec.subjectName || 'Mata Pelajaran';
      const key = `${rec.subjectId || subjectName}__${rec.paket}`;
      const existing = groups.get(key);
      if (existing) {
        existing.records.push(rec);
      } else {
        groups.set(key, {
          subjectKey: key,
          subjectName,
          paket: rec.paket,
          kkm: rec.kkm || subObj?.kkm || 75,
          records: [rec],
        });
      }
    });

    const list: SubjectStatDatum[] = Array.from(groups.values()).map((grp) => {
      const n = grp.records.length;
      const sumFinal = grp.records.reduce((acc, r) => acc + r.finalScore, 0);
      const sumTugas = grp.records.reduce((acc, r) => acc + r.tugas, 0);
      const sumUh = grp.records.reduce((acc, r) => acc + r.uh, 0);
      const sumAsesmen = grp.records.reduce((acc, r) => acc + (r.asts + r.asat) / 2, 0);
      const sumPraktik = grp.records.reduce((acc, r) => acc + r.praktik, 0);
      const sumSikap = grp.records.reduce((acc, r) => acc + r.sikap, 0);
      const scores = grp.records.map((r) => r.finalScore);
      const passedCount = grp.records.filter((r) => r.isPassed || r.finalScore >= grp.kkm).length;
      const avgFinal = Number((sumFinal / n).toFixed(1));

      return {
        subjectKey: grp.subjectKey,
        subjectName: grp.subjectName,
        shortLabel: shortenSubjectLabel(grp.subjectName),
        paket: grp.paket,
        avgFinal,
        avgTugas: Number((sumTugas / n).toFixed(1)),
        avgUh: Number((sumUh / n).toFixed(1)),
        avgAsesmen: Number((sumAsesmen / n).toFixed(1)),
        avgPraktik: Number((sumPraktik / n).toFixed(1)),
        avgSikap: Number((sumSikap / n).toFixed(1)),
        kkm: grp.kkm,
        minScore: Math.min(...scores),
        maxScore: Math.max(...scores),
        recordCount: n,
        passedCount,
        passRate: Math.round((passedCount / n) * 100),
        isAboveKkm: avgFinal >= grp.kkm,
      };
    });

    if (sortMode === 'highest') {
      list.sort((a, b) => b.avgFinal - a.avgFinal);
    } else if (sortMode === 'lowest') {
      list.sort((a, b) => a.avgFinal - b.avgFinal);
    } else {
      list.sort((a, b) => a.subjectName.localeCompare(b.subjectName, 'id'));
    }

    return list;
  }, [scopedRecords, subjectLookup, sortMode]);

  const summaryStats = useMemo(() => {
    if (chartData.length === 0 || scopedRecords.length === 0) {
      return {
        overallAvg: 0,
        avgKkm: 75,
        passRate: 0,
        passedTotal: 0,
        recordsTotal: 0,
        highestSubject: null as SubjectStatDatum | null,
        lowestSubject: null as SubjectStatDatum | null,
      };
    }

    const recordsTotal = scopedRecords.length;
    const overallAvg =
      scopedRecords.reduce((acc, r) => acc + r.finalScore, 0) / recordsTotal;
    const avgKkm = Math.round(
      chartData.reduce((acc, d) => acc + d.kkm, 0) / chartData.length
    );
    const passedTotal = scopedRecords.filter(
      (r) => r.isPassed || r.finalScore >= (r.kkm || 75)
    ).length;
    const byHighest = [...chartData].sort((a, b) => b.avgFinal - a.avgFinal);

    return {
      overallAvg: Number(overallAvg.toFixed(1)),
      avgKkm,
      passRate: Math.round((passedTotal / recordsTotal) * 100),
      passedTotal,
      recordsTotal,
      highestSubject: byHighest[0] || null,
      lowestSubject: byHighest[byHighest.length - 1] || null,
    };
  }, [chartData, scopedRecords]);

  return (
    <section
      aria-label="Statistik Rata-rata Nilai Siswa per Mata Pelajaran"
      className="rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 shadow-sm overflow-hidden"
    >
      {/* Header Toolbar */}
      <div className="px-5 sm:px-6 py-4 sm:py-5 border-b border-slate-100 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="min-w-0">
          <h3 className="font-display font-bold text-base sm:text-lg text-slate-900 dark:text-white">
            {isStudentView
              ? 'Statistik Nilai Saya per Mata Pelajaran'
              : 'Statistik Rata-rata Nilai Siswa per Mata Pelajaran'}
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {isStudentView
              ? `Perbandingan nilai akhir ${currentStudent?.fullName || 'warga belajar'} terhadap ambang ketuntasan (KKTP)`
              : `Agregasi capaian nilai rapor aktif ${
                  selectedProgram === 'Semua' ? 'seluruh jenjang Paket A, B, dan C' : selectedProgram
                } dibandingkan KKTP`}
          </p>
        </div>

        {/* Interactive Controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Chart Mode Segmented Switch */}
          <div
            role="group"
            aria-label="Mode tampilan grafik nilai"
            className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700"
          >
            <button
              type="button"
              onClick={() => setChartMode('summary')}
              className={`min-h-[34px] px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                chartMode === 'summary'
                  ? 'bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5 shrink-0" />
              <span>Rata-rata vs KKTP</span>
            </button>
            <button
              type="button"
              onClick={() => setChartMode('components')}
              className={`min-h-[34px] px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                chartMode === 'components'
                  ? 'bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span>Komponen Nilai</span>
            </button>
          </div>

          {/* Sort Selector */}
          <select
            aria-label="Urutkan mata pelajaran"
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
            className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            <option value="highest">Nilai Tertinggi</option>
            <option value="lowest">Nilai Terendah</option>
            <option value="alpha">Abjad Mapel (A–Z)</option>
          </select>

          <button
            type="button"
            onClick={() => onNavigate('grades')}
            className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-emerald-600 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
          >
            <span>{isStudentView ? 'Buka Rapor' : 'Kelola Nilai'}</span>
            <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
          </button>
        </div>
      </div>

      {/* Summary KPI Strip (unboxed, hairline-separated, tabular-nums) */}
      {chartData.length > 0 && (
        <div className="px-5 sm:px-6 py-3.5 border-b border-slate-100 dark:border-slate-800 bg-[#FAFAF7]/70 dark:bg-slate-950/30 grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {isStudentView ? 'Rata-rata Nilai Saya' : 'Rata-rata Keseluruhan'}
            </p>
            <p className="mt-0.5 font-display font-extrabold text-xl text-slate-900 dark:text-white tabular-nums">
              {summaryStats.overallAvg.toFixed(1)}
              <span className="ml-1.5 text-xs font-medium text-slate-400">
                / 100
              </span>
            </p>
          </div>

          <div className="min-w-0">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Tingkat Ketuntasan KKTP
            </p>
            <p className="mt-0.5 font-display font-extrabold text-xl text-emerald-700 dark:text-emerald-400 tabular-nums">
              {summaryStats.passRate}%
              <span className="ml-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                ({summaryStats.passedTotal}/{summaryStats.recordsTotal})
              </span>
            </p>
          </div>

          <div className="min-w-0">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Capaian Tertinggi
            </p>
            <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white truncate tabular-nums">
              {summaryStats.highestSubject
                ? `${summaryStats.highestSubject.avgFinal.toFixed(1)} · ${summaryStats.highestSubject.subjectName}`
                : '—'}
            </p>
          </div>

          <div className="min-w-0">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {summaryStats.lowestSubject && !summaryStats.lowestSubject.isAboveKkm
                ? 'Perlu Pendampingan'
                : 'Nilai Terendah'}
            </p>
            <p
              className={`mt-0.5 text-sm font-bold truncate tabular-nums ${
                summaryStats.lowestSubject && !summaryStats.lowestSubject.isAboveKkm
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-slate-900 dark:text-white'
              }`}
            >
              {summaryStats.lowestSubject
                ? `${summaryStats.lowestSubject.avgFinal.toFixed(1)} · ${summaryStats.lowestSubject.subjectName}`
                : '—'}
            </p>
          </div>
        </div>
      )}

      {/* Chart Canvas or Empty State */}
      <div className="p-5 sm:p-6">
        {chartData.length === 0 ? (
          <div className="py-12 px-4 text-center">
            <p className="font-display font-bold text-sm sm:text-base text-slate-800 dark:text-slate-100">
              Belum ada data nilai untuk {selectedProgram === 'Semua' ? 'periode ini' : selectedProgram}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Grafik perbandingan rata-rata nilai per mata pelajaran akan otomatis muncul setelah nilai warga belajar dicatat di menu Penilaian &amp; Rapor.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
              {!isStudentView && selectedProgram !== 'Semua' && onProgramChange && (
                <button
                  type="button"
                  onClick={() => onProgramChange('Semua')}
                  className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-emerald-600 whitespace-nowrap"
                >
                  Tampilkan Semua Paket
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('grades')}
                className="min-h-[40px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <span>{isStudentView ? 'Buka Menu Penilaian' : 'Input Nilai Sekarang'}</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Legend Row */}
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-300">
              {chartMode === 'summary' ? (
                <div className="flex flex-wrap items-center gap-4">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#047857]" />
                    Sangat Baik (≥ 85)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#0F766E]" />
                    Tuntas (≥ KKTP)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#D97706]" />
                    Perlu Pendampingan (&lt; KKTP)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-4 border-t-2 border-dashed border-slate-500 dark:border-slate-400" />
                    Batas KKTP
                  </span>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-4">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#047857]" />
                    Tugas
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#0F766E]" />
                    Ulangan Harian
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#D4A017]" />
                    Asesmen (ASTS/ASAT)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#0284C7]" />
                    Praktik
                  </span>
                </div>
              )}

              <span className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                {chartData.length} mata pelajaran · Skala 0–100
              </span>
            </div>

            {/* Recharts Responsive Canvas */}
            <div className="h-[300px] sm:h-[320px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={chartData}
                  margin={{ top: 12, right: 16, left: -14, bottom: 20 }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#94a3b833" />
                  <XAxis
                    dataKey="shortLabel"
                    interval={0}
                    angle={chartData.length > 5 ? -16 : 0}
                    textAnchor={chartData.length > 5 ? 'end' : 'middle'}
                    height={chartData.length > 5 ? 54 : 34}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 100]}
                    ticks={[0, 25, 50, 75, 100]}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(16, 185, 129, 0.08)' }}
                    content={
                      <SubjectGradeTooltip
                        chartMode={chartMode}
                        isStudentView={isStudentView}
                      />
                    }
                  />

                  {chartMode === 'summary' ? (
                    <>
                      <ReferenceLine
                        y={summaryStats.avgKkm}
                        stroke="#64748b"
                        strokeDasharray="4 4"
                        strokeOpacity={0.6}
                      />
                      <Bar
                        dataKey="avgFinal"
                        name={isStudentView ? 'Nilai Akhir' : 'Rata-rata Nilai'}
                        radius={[8, 8, 0, 0]}
                        maxBarSize={52}
                        isAnimationActive={!reducedMotion}
                        animationDuration={ANIMATION_DURATIONS.chartMs}
                        animationEasing="ease-out"
                      >
                        {chartData.map((entry) => (
                          <Cell
                            key={entry.subjectKey}
                            fill={getBarColor(entry.avgFinal, entry.kkm)}
                          />
                        ))}
                      </Bar>
                      <Line
                        type="monotone"
                        dataKey="kkm"
                        name="KKTP Mapel"
                        stroke="#475569"
                        strokeWidth={2}
                        strokeDasharray="4 4"
                        dot={{ r: 3.5, fill: '#ffffff', stroke: '#475569', strokeWidth: 2 }}
                        activeDot={{ r: 5 }}
                        isAnimationActive={!reducedMotion}
                        animationDuration={ANIMATION_DURATIONS.chartMs}
                      />
                    </>
                  ) : (
                    <>
                      <Bar
                        dataKey="avgTugas"
                        name="Tugas"
                        fill="#047857"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={18}
                        isAnimationActive={!reducedMotion}
                        animationDuration={ANIMATION_DURATIONS.chartMs}
                      />
                      <Bar
                        dataKey="avgUh"
                        name="Ulangan Harian"
                        fill="#0F766E"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={18}
                        isAnimationActive={!reducedMotion}
                        animationDuration={ANIMATION_DURATIONS.chartMs}
                      />
                      <Bar
                        dataKey="avgAsesmen"
                        name="Asesmen (ASTS/ASAT)"
                        fill="#D4A017"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={18}
                        isAnimationActive={!reducedMotion}
                        animationDuration={ANIMATION_DURATIONS.chartMs}
                      />
                      <Bar
                        dataKey="avgPraktik"
                        name="Praktik"
                        fill="#0284C7"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={18}
                        isAnimationActive={!reducedMotion}
                        animationDuration={ANIMATION_DURATIONS.chartMs}
                      />
                    </>
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </div>
    </section>
  );
};
