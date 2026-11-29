import React, { useMemo, useState } from 'react';
import {
  CalendarDays,
  Clock,
  Download,
  FileText,
  Search,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { Classroom, Student, Teacher, UserRole } from '../../types/siakad';
import {
  getStudentTrackSchedule,
  getTeacherPersonalSchedule,
  getTutorSessionCounts,
  matchTutorByName,
  OFFICIAL_SCHEDULE_META,
  OFFICIAL_SCHEDULE_ROWS,
  OFFICIAL_SCHEDULE_TRACKS,
  OFFICIAL_SCHEDULE_TUTORS,
  resolveStudentScheduleTrack,
  ScheduleDay,
  ScheduleTrackId,
  TUTOR_BY_CODE,
} from '../../data/officialScheduleData';

interface OfficialSchedulePanelProps {
  effectiveRole: UserRole;
  currentTeacher: Teacher | null;
  currentStudent: Student | null;
  profileName: string;
  profileClassLabel?: string;
  classes: Classroom[];
}

type ScheduleViewTab = 'personal' | 'matrix' | 'tutors';
type DayFilter = 'Semua' | ScheduleDay;

export const OfficialSchedulePanel: React.FC<OfficialSchedulePanelProps> = ({
  effectiveRole,
  currentTeacher,
  currentStudent,
  profileName,
  profileClassLabel,
  classes,
}) => {
  const isTeacher = effectiveRole === 'guru';
  const isStudent = effectiveRole === 'murid';

  const detectedTutor = useMemo(() => {
    if (!isTeacher) return null;
    return matchTutorByName(currentTeacher?.fullName) || matchTutorByName(profileName);
  }, [isTeacher, currentTeacher?.fullName, profileName]);

  const detectedTrack = useMemo(() => {
    if (!isStudent) return OFFICIAL_SCHEDULE_TRACKS[2];
    return resolveStudentScheduleTrack(currentStudent, classes, profileClassLabel);
  }, [isStudent, currentStudent, classes, profileClassLabel]);

  const [activeTab, setActiveTab] = useState<ScheduleViewTab>(
    isTeacher || isStudent ? 'personal' : 'matrix'
  );
  const [dayFilter, setDayFilter] = useState<DayFilter>('Semua');
  const [selectedTutorCode, setSelectedTutorCode] = useState<number>(
    detectedTutor?.code ?? OFFICIAL_SCHEDULE_TUTORS[0].code
  );
  const [selectedTrackId, setSelectedTrackId] = useState<ScheduleTrackId>(detectedTrack.id);
  const [matrixTutorFilter, setMatrixTutorFilter] = useState<number | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showPdfPreview, setShowPdfPreview] = useState(false);

  // Sync detected teacher/student if auth profile switches during demo role switching
  const effectiveTutorCode = useMemo(() => {
    if (isTeacher && detectedTutor && activeTab === 'personal') {
      return selectedTutorCode;
    }
    return selectedTutorCode;
  }, [isTeacher, detectedTutor, activeTab, selectedTutorCode]);

  const activeTutor = useMemo(
    () => TUTOR_BY_CODE[effectiveTutorCode] || OFFICIAL_SCHEDULE_TUTORS[0],
    [effectiveTutorCode]
  );

  const activeTrack = useMemo(
    () =>
      OFFICIAL_SCHEDULE_TRACKS.find((t) => t.id === selectedTrackId) ||
      OFFICIAL_SCHEDULE_TRACKS[0],
    [selectedTrackId]
  );

  // Sync default tutor/track when logged-in user entity changes
  React.useEffect(() => {
    if (isTeacher && detectedTutor) {
      setSelectedTutorCode(detectedTutor.code);
    }
  }, [isTeacher, detectedTutor]);

  React.useEffect(() => {
    if (isStudent && detectedTrack) {
      setSelectedTrackId(detectedTrack.id);
    }
  }, [isStudent, detectedTrack]);

  React.useEffect(() => {
    setActiveTab(isTeacher || isStudent ? 'personal' : 'matrix');
  }, [isTeacher, isStudent]);

  const teacherPersonalSlots = useMemo(
    () => getTeacherPersonalSchedule(activeTutor.code),
    [activeTutor.code]
  );

  const studentPersonalSlots = useMemo(
    () => getStudentTrackSchedule(activeTrack.id),
    [activeTrack.id]
  );

  const visibleDays: ScheduleDay[] = useMemo(() => {
    if (dayFilter === 'Sabtu') return ['Sabtu'];
    if (dayFilter === 'Minggu') return ['Minggu'];
    return ['Sabtu', 'Minggu'];
  }, [dayFilter]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredMatrixRows = useMemo(() => {
    return OFFICIAL_SCHEDULE_ROWS.filter((row) => {
      if (dayFilter !== 'Semua' && row.day !== dayFilter) return false;
      if (row.isBreak) {
        return matrixTutorFilter === 'all' && !normalizedQuery;
      }
      if (!row.cells) return false;

      const entries = Object.values(row.cells);
      const matchesTutor =
        matrixTutorFilter === 'all' ||
        entries.some((cell) => cell.tutorCode === matrixTutorFilter);

      if (!matchesTutor) return false;
      if (!normalizedQuery) return true;

      return entries.some((cell) => {
        const tutor = TUTOR_BY_CODE[cell.tutorCode];
        return (
          cell.subject.toLowerCase().includes(normalizedQuery) ||
          (tutor && tutor.name.toLowerCase().includes(normalizedQuery)) ||
          (tutor && tutor.subjectsLabel.toLowerCase().includes(normalizedQuery)) ||
          String(cell.tutorCode) === normalizedQuery
        );
      });
    });
  }, [dayFilter, matrixTutorFilter, normalizedQuery]);

  const teacherStats = useMemo(() => getTutorSessionCounts(activeTutor.code), [activeTutor.code]);

  const studentStats = useMemo(() => {
    const lessonSlots = studentPersonalSlots.filter((s) => !s.isBreak);
    const sabtu = lessonSlots.filter((s) => s.day === 'Sabtu').length;
    const minggu = lessonSlots.filter((s) => s.day === 'Minggu').length;
    const uniqueSubjects = new Set(lessonSlots.map((s) => s.subject.toLowerCase())).size;
    return { sabtu, minggu, total: lessonSlots.length, uniqueSubjects };
  }, [studentPersonalSlots]);

  const handleInspectTutorSchedule = (code: number) => {
    if (isTeacher) {
      setSelectedTutorCode(code);
      setActiveTab('personal');
    } else {
      setMatrixTutorFilter(code);
      setActiveTab('matrix');
    }
  };

  return (
    <section
      aria-label="Jadwal Pelajaran Resmi PKBM An Nur Karisma"
      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 sm:px-6 py-4 sm:py-5 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
              Tahun Pelajaran {OFFICIAL_SCHEDULE_META.academicYear}
            </span>
            <span aria-hidden="true">·</span>
            <span>{OFFICIAL_SCHEDULE_META.programScope}</span>
            <span aria-hidden="true">·</span>
            <span>Sabtu &amp; Minggu</span>
          </div>
          <h2 className="mt-1 font-display font-bold text-base sm:text-lg text-slate-900 dark:text-slate-100">
            Jadwal Pelajaran PKBM An Nur Karisma
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {isTeacher && detectedTutor
              ? `Menampilkan jadwal resmi · Terdeteksi sebagai Tutor #${detectedTutor.code} (${detectedTutor.name})`
              : isTeacher
                ? 'Pilih nama tutor untuk melihat jadwal mengajar pribadi atau buka matriks lengkap seluruh paket.'
                : isStudent
                  ? `Jadwal kelas terdeteksi: ${detectedTrack.label} (${detectedTrack.faseLabel} · ${detectedTrack.kelasLabel})`
                  : 'Matriks resmi jadwal pelajaran Paket A, B, dan C beserta pembagian 9 tutor pengampu.'}
          </p>
        </div>

        {/* Action buttons: PDF Preview & Download */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowPdfPreview((prev) => !prev)}
            className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{showPdfPreview ? 'Tutup PDF' : 'Pratinjau PDF'}</span>
          </button>
          <a
            href={OFFICIAL_SCHEDULE_META.pdfUrl}
            download="Jadwal_Pelajaran_PKBM_An_Nur_Karisma_2026_2027.pdf"
            className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Unduh PDF Resmi</span>
          </a>
        </div>
      </div>

      {/* Optional inline PDF viewer */}
      {showPdfPreview && (
        <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 mb-3">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Dokumen Asli: Jadwal Pelajaran PKBM An Nur Karisma TA {OFFICIAL_SCHEDULE_META.academicYear}
            </p>
            <button
              type="button"
              onClick={() => setShowPdfPreview(false)}
              aria-label="Tutup pratinjau PDF"
              className="p-1 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden bg-white h-[480px]">
            <iframe
              src={OFFICIAL_SCHEDULE_META.pdfUrl}
              title="Pratinjau PDF Jadwal Pelajaran PKBM An Nur Karisma"
              className="w-full h-full"
            />
          </div>
        </div>
      )}

      {/* Toolbar: View Mode Tabs + Day Filter + Contextual Selector */}
      <div className="px-5 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
        {/* Segmented View Tabs */}
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/90 w-fit">
          {(isTeacher || isStudent) && (
            <button
              type="button"
              onClick={() => setActiveTab('personal')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                activeTab === 'personal'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>{isTeacher ? 'Jadwal Mengajar Saya' : 'Jadwal Kelas Saya'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab('matrix')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
              activeTab === 'matrix'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <CalendarDays className="w-3.5 h-3.5" />
            <span>Matriks Lengkap (A, B, C)</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('tutors')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
              activeTab === 'tutors'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Kode Tutor (1–9)</span>
          </button>
        </div>

        {/* Right side controls */}
        <div className="flex flex-wrap items-center gap-2.5">
          {activeTab !== 'tutors' && (
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/90">
              {(['Semua', 'Sabtu', 'Minggu'] as DayFilter[]).map((day) => (
                <button
                  key={day}
                  type="button"
                  onClick={() => setDayFilter(day)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    dayFilter === day
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {day === 'Semua' ? 'Sabtu & Minggu' : day}
                </button>
              ))}
            </div>
          )}

          {activeTab === 'personal' && isTeacher && (
            <select
              aria-label="Pilih Tutor"
              value={selectedTutorCode}
              onChange={(e) => setSelectedTutorCode(Number(e.target.value))}
              className="min-h-[34px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-600/30"
            >
              {OFFICIAL_SCHEDULE_TUTORS.map((tutor) => (
                <option key={tutor.code} value={tutor.code}>
                  {tutor.code}. {tutor.name}
                  {detectedTutor?.code === tutor.code ? ' (Saya)' : ''}
                </option>
              ))}
            </select>
          )}

          {activeTab === 'personal' && isStudent && (
            <select
              aria-label="Pilih Paket dan Fase"
              value={selectedTrackId}
              onChange={(e) => setSelectedTrackId(e.target.value as ScheduleTrackId)}
              className="min-h-[34px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-600/30"
            >
              {OFFICIAL_SCHEDULE_TRACKS.map((track) => (
                <option key={track.id} value={track.id}>
                  {track.label} ({track.kelasLabel})
                  {detectedTrack.id === track.id ? ' — Kelas Saya' : ''}
                </option>
              ))}
            </select>
          )}

          {activeTab === 'matrix' && (
            <>
              <select
                aria-label="Filter berdasarkan Tutor"
                value={matrixTutorFilter === 'all' ? 'all' : String(matrixTutorFilter)}
                onChange={(e) =>
                  setMatrixTutorFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
                }
                className="min-h-[34px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-600/30"
              >
                <option value="all">Semua Tutor (1–9)</option>
                {OFFICIAL_SCHEDULE_TUTORS.map((tutor) => (
                  <option key={tutor.code} value={tutor.code}>
                    {tutor.code}. {tutor.name}
                  </option>
                ))}
              </select>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari mapel atau tutor..."
                  className="min-h-[34px] w-44 sm:w-52 pl-8 pr-7 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/30"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Hapus pencarian"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* TAB 1A: TEACHER PERSONAL VIEW */}
      {activeTab === 'personal' && isTeacher && (
        <div className="p-5 sm:p-6 space-y-5">
          {/* Teacher summary strip */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Kode {activeTutor.code} — {activeTutor.name}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Mata Pelajaran Diampu: {activeTutor.subjectsLabel}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
              <span>
                Sabtu: <strong className="font-semibold text-slate-900 dark:text-slate-100">{teacherStats.sabtu} sesi</strong>
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
              <span>
                Minggu: <strong className="font-semibold text-slate-900 dark:text-slate-100">{teacherStats.minggu} sesi</strong>
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
              <span>
                Total: <strong className="font-semibold text-emerald-700 dark:text-emerald-400">{teacherStats.total} jam tatap muka / pekan</strong>
              </span>
            </div>
          </div>

          <div className={`grid grid-cols-1 ${visibleDays.length === 2 ? 'lg:grid-cols-2' : ''} gap-6`}>
            {visibleDays.map((day) => {
              const daySlots = teacherPersonalSlots.filter((slot) => slot.day === day);
              return (
                <div key={day} className="min-w-0">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Hari {day}
                    </h3>
                    <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {daySlots.length} sesi mengajar
                    </span>
                  </div>

                  {daySlots.length === 0 ? (
                    <div className="py-8 px-4 text-center rounded-lg border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                      Tidak ada jadwal mengajar pada hari {day} untuk {activeTutor.name}.
                    </div>
                  ) : (
                    <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            <th className="py-2.5 px-3 w-12 text-center">Jam</th>
                            <th className="py-2.5 px-3 whitespace-nowrap">Waktu</th>
                            <th className="py-2.5 px-3">Mata Pelajaran</th>
                            <th className="py-2.5 px-3">Paket / Kelas</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                          {daySlots.map((slot) => (
                            <tr
                              key={slot.id}
                              className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                            >
                              <td className="py-2.5 px-3 text-center font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                {slot.jamKe}
                              </td>
                              <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                {slot.startTime}–{slot.endTime}
                              </td>
                              <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-slate-100">
                                {slot.subject}
                              </td>
                              <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                                {slot.trackSummary}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 1B: STUDENT PERSONAL VIEW */}
      {activeTab === 'personal' && isStudent && (
        <div className="p-5 sm:p-6 space-y-5">
          {/* Student track summary strip */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {activeTrack.label} — {activeTrack.faseLabel} ({activeTrack.kelasLabel})
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Waktu belajar 07:30 – 12:45 WIB · Istirahat Sabtu 10:15–10:45 · Istirahat Minggu 09:45–10:15
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
              <span>
                Sabtu: <strong className="font-semibold text-slate-900 dark:text-slate-100">{studentStats.sabtu} mapel</strong>
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
              <span>
                Minggu: <strong className="font-semibold text-slate-900 dark:text-slate-100">{studentStats.minggu} mapel</strong>
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
              <span>
                Total: <strong className="font-semibold text-emerald-700 dark:text-emerald-400">{studentStats.uniqueSubjects} mata pelajaran</strong>
              </span>
            </div>
          </div>

          <div className={`grid grid-cols-1 ${visibleDays.length === 2 ? 'lg:grid-cols-2' : ''} gap-6`}>
            {visibleDays.map((day) => {
              const daySlots = studentPersonalSlots.filter((slot) => slot.day === day);
              return (
                <div key={day} className="min-w-0">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Hari {day}
                    </h3>
                    <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      07:30 – 12:45 WIB
                    </span>
                  </div>

                  <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          <th className="py-2.5 px-3 w-12 text-center">Jam</th>
                          <th className="py-2.5 px-3 whitespace-nowrap">Waktu</th>
                          <th className="py-2.5 px-3">Mata Pelajaran</th>
                          <th className="py-2.5 px-3">Tutor Pengampu</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                        {daySlots.map((slot) =>
                          slot.isBreak ? (
                            <tr
                              key={slot.id}
                              className="bg-slate-100/80 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300"
                            >
                              <td className="py-2 px-3 text-center font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                {slot.jamKe}
                              </td>
                              <td className="py-2 px-3 font-mono tabular-nums whitespace-nowrap">
                                {slot.startTime}–{slot.endTime}
                              </td>
                              <td colSpan={2} className="py-2 px-3 font-medium">
                                {slot.subject}
                              </td>
                            </tr>
                          ) : (
                            <tr
                              key={slot.id}
                              className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                            >
                              <td className="py-2.5 px-3 text-center font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                {slot.jamKe}
                              </td>
                              <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                {slot.startTime}–{slot.endTime}
                              </td>
                              <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-slate-100">
                                {slot.subject}
                              </td>
                              <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                                <span className="font-mono tabular-nums text-slate-400 dark:text-slate-500 mr-1.5">
                                  #{slot.tutorCode}
                                </span>
                                <span>{slot.tutorName}</span>
                              </td>
                            </tr>
                          )
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: FULL OFFICIAL MATRIX (PAKET A, B, C FASE E, C FASE F) */}
      {activeTab === 'matrix' && (
        <div className="p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              <span>
                Menampilkan {filteredMatrixRows.length} baris jadwal resmi
                {matrixTutorFilter !== 'all'
                  ? ` · Filter Tutor #${matrixTutorFilter} (${TUTOR_BY_CODE[matrixTutorFilter]?.name})`
                  : ''}
                {normalizedQuery ? ` · Pencarian "${searchQuery.trim()}"` : ''}
              </span>
            </div>
            {(matrixTutorFilter !== 'all' || normalizedQuery || dayFilter !== 'Semua') && (
              <button
                type="button"
                onClick={() => {
                  setMatrixTutorFilter('all');
                  setSearchQuery('');
                  setDayFilter('Semua');
                }}
                className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
              >
                Reset filter
              </button>
            )}
          </div>

          {filteredMatrixRows.length === 0 ? (
            <div className="py-10 px-4 text-center rounded-lg border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
              Tidak ditemukan jadwal yang sesuai dengan filter atau kata kunci pencarian.
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full min-w-[820px] text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    <th className="py-3 px-3 w-20">Hari</th>
                    <th className="py-3 px-3 w-28 whitespace-nowrap">Waktu</th>
                    <th className="py-3 px-2.5 w-14 text-center">Jam</th>
                    {OFFICIAL_SCHEDULE_TRACKS.map((track) => {
                      const isOwnTrack = isStudent && detectedTrack.id === track.id;
                      return (
                        <th
                          key={track.id}
                          className={`py-3 px-3 border-l border-slate-200 dark:border-slate-800 ${
                            isOwnTrack
                              ? 'bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                              : ''
                          }`}
                        >
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {track.label}
                            {isOwnTrack && (
                              <span className="ml-1.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                                (Kelas Saya)
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] font-normal text-slate-500 dark:text-slate-400">
                            {track.faseLabel} · {track.kelasLabel}
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                  {filteredMatrixRows.map((row, idx) => {
                    const prevDay = idx > 0 ? filteredMatrixRows[idx - 1].day : null;
                    const isNewDay = prevDay !== null && prevDay !== row.day;

                    if (row.isBreak) {
                      return (
                        <tr
                          key={row.id}
                          className={`bg-slate-100/80 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 ${
                            isNewDay ? 'border-t-2 border-slate-300 dark:border-slate-700' : ''
                          }`}
                        >
                          <td className="py-2 px-3 font-semibold text-slate-700 dark:text-slate-300">
                            {row.day}
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums whitespace-nowrap">
                            {row.startTime}–{row.endTime}
                          </td>
                          <td className="py-2 px-2.5 text-center font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {row.jamKe}
                          </td>
                          <td
                            colSpan={4}
                            className="py-2 px-3 text-center font-semibold tracking-wide text-slate-700 dark:text-slate-200 border-l border-slate-200 dark:border-slate-800"
                          >
                            {row.breakLabel || 'Istirahat'}
                          </td>
                        </tr>
                      );
                    }

                    return (
                      <tr
                        key={row.id}
                        className={`hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors ${
                          isNewDay ? 'border-t-2 border-slate-300 dark:border-slate-700' : ''
                        }`}
                      >
                        <td className="py-2.5 px-3 font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                          {row.day}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {row.startTime}–{row.endTime}
                        </td>
                        <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {row.jamKe}
                        </td>
                        {OFFICIAL_SCHEDULE_TRACKS.map((track) => {
                          const cell = row.cells?.[track.id];
                          if (!cell) {
                            return (
                              <td
                                key={track.id}
                                className="py-2.5 px-3 border-l border-slate-200 dark:border-slate-800 text-slate-400"
                              >
                                —
                              </td>
                            );
                          }
                          const tutor = TUTOR_BY_CODE[cell.tutorCode];
                          const isOwnTeacherCell =
                            isTeacher && detectedTutor?.code === cell.tutorCode;
                          const isFilteredTutorCell =
                            matrixTutorFilter !== 'all' && cell.tutorCode === matrixTutorFilter;
                          const isOwnStudentTrack = isStudent && detectedTrack.id === track.id;
                          const matchesSearch =
                            Boolean(normalizedQuery) &&
                            (cell.subject.toLowerCase().includes(normalizedQuery) ||
                              Boolean(tutor?.name.toLowerCase().includes(normalizedQuery)));

                          const isHighlighted =
                            isFilteredTutorCell || matchesSearch || isOwnTeacherCell;
                          const isDimmed =
                            (matrixTutorFilter !== 'all' && !isFilteredTutorCell) ||
                            (Boolean(normalizedQuery) && !matchesSearch);

                          return (
                            <td
                              key={track.id}
                              className={`py-2.5 px-3 border-l border-slate-200 dark:border-slate-800 align-top transition-opacity ${
                                isHighlighted
                                  ? 'bg-emerald-50/80 dark:bg-emerald-950/35'
                                  : isOwnStudentTrack
                                    ? 'bg-slate-50/70 dark:bg-slate-800/35'
                                    : ''
                              } ${isDimmed ? 'opacity-40' : ''}`}
                            >
                              <div
                                className={`font-semibold leading-snug ${
                                  isHighlighted
                                    ? 'text-emerald-900 dark:text-emerald-200'
                                    : 'text-slate-900 dark:text-slate-100'
                                }`}
                              >
                                {cell.subject}
                              </div>
                              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                <span className="font-mono tabular-nums mr-1">
                                  {cell.tutorCode}.
                                </span>
                                <span>{tutor?.name || `Tutor ${cell.tutorCode}`}</span>
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: TUTOR DIRECTORY (KODE TUTOR 1–9) */}
      {activeTab === 'tutors' && (
        <div className="p-5 sm:p-6">
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full min-w-[640px] text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-3 w-16 text-center">Kode</th>
                  <th className="py-2.5 px-3">Nama Tutor</th>
                  <th className="py-2.5 px-3">Mata Pelajaran</th>
                  <th className="py-2.5 px-3 text-right">Sabtu</th>
                  <th className="py-2.5 px-3 text-right">Minggu</th>
                  <th className="py-2.5 px-3 text-right">Total Sesi</th>
                  <th className="py-2.5 px-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {OFFICIAL_SCHEDULE_TUTORS.map((tutor) => {
                  const counts = getTutorSessionCounts(tutor.code);
                  const isMe = isTeacher && detectedTutor?.code === tutor.code;
                  return (
                    <tr
                      key={tutor.code}
                      className={`hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors ${
                        isMe ? 'bg-emerald-50/50 dark:bg-emerald-950/20' : ''
                      }`}
                    >
                      <td className="py-2.5 px-3 text-center font-mono font-semibold tabular-nums text-slate-700 dark:text-slate-300">
                        {tutor.code}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-slate-100">
                        {tutor.name}
                        {isMe && (
                          <span className="ml-2 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                            · Anda
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                        {tutor.subjectsLabel}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {counts.sabtu}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {counts.minggu}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {counts.total} sesi
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleInspectTutorSchedule(tutor.code)}
                          className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap"
                        >
                          Lihat jadwal
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Official Provenance Footer */}
      <div className="px-5 sm:px-6 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
        <span>
          Ditetapkan di {OFFICIAL_SCHEDULE_META.issuedLocationDate} ·{' '}
          {OFFICIAL_SCHEDULE_META.institutionName}
        </span>
        <span>
          {OFFICIAL_SCHEDULE_META.principalTitle}:{' '}
          <strong className="font-medium text-slate-700 dark:text-slate-300">
            {OFFICIAL_SCHEDULE_META.principalName}
          </strong>
          {' · '}
          {OFFICIAL_SCHEDULE_META.vicePrincipalCurriculumTitle}:{' '}
          <strong className="font-medium text-slate-700 dark:text-slate-300">
            {OFFICIAL_SCHEDULE_META.vicePrincipalCurriculumName}
          </strong>
        </span>
      </div>
    </section>
  );
};
