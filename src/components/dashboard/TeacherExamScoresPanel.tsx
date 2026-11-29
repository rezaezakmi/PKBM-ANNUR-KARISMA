import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Award,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  FileDown,
  FileQuestion,
  Loader2,
  Search,
  Users,
} from 'lucide-react';
import {
  Classroom,
  ExamPackage,
  ExamSubmission,
  ExamType,
  PageRoute,
  SchoolSettings,
  Student,
  Teacher,
  TeachingAssignment,
  UserRole,
} from '../../types/siakad';
import {
  exportRecordsToExcel,
  getStudentsForClassroom,
  sortClassesByJenjang,
  stripPaketPrefixFromClassName,
} from '../../utils/excelUtils';
import { generateTeacherExamScoresPdf } from '../../utils/classGradesPdfUtils';
import { DashboardJenjangFilter } from './JenjangFilterDropdown';

interface TeacherExamScoresPanelProps {
  effectiveRole: UserRole;
  currentTeacher: Teacher | null;
  profileName: string;
  profileUid: string;
  selectedProgram: DashboardJenjangFilter;
  schoolSettings: SchoolSettings;
  exams: ExamPackage[];
  examSubmissions: ExamSubmission[];
  students: Student[];
  classes: Classroom[];
  teachers: Teacher[];
  scopedAssignments: TeachingAssignment[];
  onNavigate: (route: PageRoute) => void;
  onToast: (message: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

interface StudentExamRow {
  rowKey: string;
  studentId: string;
  studentName: string;
  studentNis: string;
  classId: string;
  className: string;
  classShortName: string;
  paket: string;
  examId: string | null;
  examTitle: string;
  examType: ExamType | null;
  mapel: string;
  authorName: string;
  status: 'Selesai Dinilai' | 'Menunggu Nilai Uraian' | 'Belum Mengerjakan';
  autoScore: number | null;
  essayScore: number | null;
  maxScore: number | null;
  finalScore: number | null;
  submittedAt: string | null;
}

function normalizeText(value?: string): string {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function doesExamMatchClass(exam: ExamPackage, cls: Classroom): boolean {
  if (exam.paket !== cls.paket) return false;
  if (exam.distributionScope === 'paket') return true;
  if (exam.targetClassIds && exam.targetClassIds.length > 0) {
    if (exam.targetClassIds.includes(cls.id)) return true;
  }
  const clsNorm = normalizeText(cls.name);
  if (exam.targetClassNames && exam.targetClassNames.length > 0) {
    if (
      exam.targetClassNames.some((n) => {
        const norm = normalizeText(n);
        return norm === clsNorm || norm.includes(clsNorm) || clsNorm.includes(norm);
      })
    ) {
      return true;
    }
  }
  if (
    (!exam.targetClassIds || exam.targetClassIds.length === 0) &&
    (!exam.targetClassNames || exam.targetClassNames.length === 0)
  ) {
    if (!exam.kelas) return true;
    const examNorm = normalizeText(exam.kelas);
    return examNorm === clsNorm || examNorm.includes(clsNorm) || clsNorm.includes(examNorm);
  }
  return false;
}

function doesSubmissionMatchStudent(sub: ExamSubmission, student: Student): boolean {
  if (student.ownerUid && sub.studentUid && sub.studentUid === student.ownerUid) return true;
  if (student.nis && sub.studentNis && sub.studentNis.trim() === student.nis.trim()) return true;
  const subName = normalizeText(sub.studentName);
  const stuName = normalizeText(student.fullName);
  return Boolean(subName && stuName && subName === stuName);
}

const EXAM_TYPE_BADGE: Record<ExamType, string> = {
  ASAT: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300',
  UH: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300',
  ASTS: 'bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300',
  PAS: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
};

export const TeacherExamScoresPanel: React.FC<TeacherExamScoresPanelProps> = ({
  effectiveRole,
  currentTeacher,
  profileName,
  profileUid,
  selectedProgram,
  schoolSettings,
  exams,
  examSubmissions,
  students,
  classes,
  teachers,
  scopedAssignments,
  onNavigate,
  onToast,
}) => {
  const [selectedTeacherFilter, setSelectedTeacherFilter] = useState<string>('ALL');
  const [selectedClassId, setSelectedClassId] = useState<string>('ALL');
  const [selectedExamType, setSelectedExamType] = useState<'ALL' | ExamType>('ALL');
  const [selectedExamId, setSelectedExamId] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isExportingPdf, setIsExportingPdf] = useState<boolean>(false);

  const isTeacherRole = effectiveRole === 'guru';

  // Resolve teacher's own exams (owned, in accessUids, authored, or matches assigned class+subject)
  const teacherScopedExams = useMemo(() => {
    const programFiltered =
      selectedProgram === 'Semua'
        ? exams
        : exams.filter((e) => e.paket === selectedProgram);

    if (!isTeacherRole) {
      if (selectedTeacherFilter === 'ALL') return programFiltered;
      const pickedTeacher = teachers.find((t) => t.id === selectedTeacherFilter);
      if (!pickedTeacher) return programFiltered;
      const pickedNorm = normalizeText(pickedTeacher.fullName);
      return programFiltered.filter((e) => {
        if (pickedTeacher.ownerUid && e.ownerUid === pickedTeacher.ownerUid) return true;
        if (pickedTeacher.ownerUid && e.accessUids?.includes(pickedTeacher.ownerUid)) return true;
        if (normalizeText(e.authorName) === pickedNorm) return true;
        return false;
      });
    }

    const teacherNames = [currentTeacher?.fullName, profileName]
      .filter(Boolean)
      .map((n) => normalizeText(n));
    const teacherMapels = new Set(
      scopedAssignments.map((a) => normalizeText(a.subjectName)).filter(Boolean)
    );
    const teacherClassIds = new Set(scopedAssignments.map((a) => a.classId));

    return programFiltered.filter((e) => {
      if (profileUid && (e.ownerUid === profileUid || e.accessUids?.includes(profileUid))) {
        return true;
      }
      if (
        currentTeacher?.ownerUid &&
        (e.ownerUid === currentTeacher.ownerUid ||
          e.accessUids?.includes(currentTeacher.ownerUid))
      ) {
        return true;
      }
      if (teacherNames.length > 0 && teacherNames.includes(normalizeText(e.authorName))) {
        return true;
      }
      if (teacherMapels.has(normalizeText(e.mapel))) {
        if (e.distributionScope === 'paket') return true;
        if (e.targetClassIds?.some((id) => teacherClassIds.has(id))) return true;
        const matchedClass = classes.find((c) => teacherClassIds.has(c.id) && doesExamMatchClass(e, c));
        if (matchedClass) return true;
      }
      return false;
    });
  }, [
    exams,
    selectedProgram,
    isTeacherRole,
    selectedTeacherFilter,
    teachers,
    currentTeacher,
    profileName,
    profileUid,
    scopedAssignments,
    classes,
  ]);

  // Exams filtered by examType
  const typeFilteredExams = useMemo(() => {
    if (selectedExamType === 'ALL') return teacherScopedExams;
    return teacherScopedExams.filter((e) => e.examType === selectedExamType);
  }, [teacherScopedExams, selectedExamType]);

  // Relevant classrooms for this teacher / view
  const relevantClasses = useMemo(() => {
    const programClasses =
      selectedProgram === 'Semua'
        ? classes
        : classes.filter((c) => c.paket === selectedProgram);

    let list: Classroom[];
    if (isTeacherRole) {
      const assignedClassIds = new Set(scopedAssignments.map((a) => a.classId));
      list = programClasses.filter((cls) => {
        if (assignedClassIds.has(cls.id)) return true;
        if (
          currentTeacher?.id &&
          cls.homeroomTeacherId &&
          cls.homeroomTeacherId === currentTeacher.id
        ) {
          return true;
        }
        return teacherScopedExams.some((ex) => doesExamMatchClass(ex, cls));
      });
      if (list.length === 0) {
        list = programClasses;
      }
    } else {
      list = programClasses;
    }

    return sortClassesByJenjang(list);
  }, [classes, selectedProgram, isTeacherRole, scopedAssignments, currentTeacher, teacherScopedExams]);

  // Ensure selectedClassId remains valid
  const effectiveClassId = useMemo(() => {
    if (selectedClassId === 'ALL') return 'ALL';
    return relevantClasses.some((c) => c.id === selectedClassId) ? selectedClassId : 'ALL';
  }, [selectedClassId, relevantClasses]);

  const activeClasses = useMemo(() => {
    if (effectiveClassId === 'ALL') return relevantClasses;
    return relevantClasses.filter((c) => c.id === effectiveClassId);
  }, [relevantClasses, effectiveClassId]);

  // Exams available for the selected class(es)
  const examsForActiveClasses = useMemo(() => {
    return typeFilteredExams.filter((ex) =>
      activeClasses.some((cls) => doesExamMatchClass(ex, cls))
    );
  }, [typeFilteredExams, activeClasses]);

  const effectiveExamId = useMemo(() => {
    if (selectedExamId === 'ALL') return 'ALL';
    return examsForActiveClasses.some((e) => e.id === selectedExamId) ? selectedExamId : 'ALL';
  }, [selectedExamId, examsForActiveClasses]);

  const examsById = useMemo(() => {
    const map = new Map<string, ExamPackage>();
    exams.forEach((e) => map.set(e.id, e));
    return map;
  }, [exams]);

  // Submissions that belong to our scoped exams
  const scopedSubmissions = useMemo(() => {
    const examIds = new Set(teacherScopedExams.map((e) => e.id));
    return examSubmissions.filter((sub) => {
      if (examIds.has(sub.examId)) return true;
      if (isTeacherRole && profileUid && sub.accessUids?.includes(profileUid)) {
        const ref = examsById.get(sub.examId);
        if (!ref) return true;
        if (selectedProgram !== 'Semua' && ref.paket !== selectedProgram) return false;
        return true;
      }
      return false;
    });
  }, [examSubmissions, teacherScopedExams, isTeacherRole, profileUid, examsById, selectedProgram]);

  // Count completed students per class for tab badges
  const classProgressMap = useMemo(() => {
    const map = new Map<string, { totalStudents: number; completedStudents: number }>();
    const allowedExamIds = new Set(
      (effectiveExamId === 'ALL'
        ? typeFilteredExams
        : typeFilteredExams.filter((e) => e.id === effectiveExamId)
      ).map((e) => e.id)
    );

    relevantClasses.forEach((cls) => {
      const classStudents = getStudentsForClassroom(cls, students, classes).filter(
        (s) => s.status === 'Aktif'
      );
      const completedSet = new Set<string>();
      classStudents.forEach((stu) => {
        const hasSub = scopedSubmissions.some(
          (sub) => allowedExamIds.has(sub.examId) && doesSubmissionMatchStudent(sub, stu)
        );
        if (hasSub) completedSet.add(stu.id);
      });
      map.set(cls.id, {
        totalStudents: classStudents.length,
        completedStudents: completedSet.size,
      });
    });

    return map;
  }, [relevantClasses, students, classes, scopedSubmissions, typeFilteredExams, effectiveExamId]);

  // Build per-class student score rows — ALWAYS listing EVERY active student's name in each class!
  const tableRows = useMemo<StudentExamRow[]>(() => {
    const targetExams =
      effectiveExamId === 'ALL'
        ? examsForActiveClasses
        : examsForActiveClasses.filter((e) => e.id === effectiveExamId);
    const targetExamIds = new Set(targetExams.map((e) => e.id));
    const singleExam = effectiveExamId !== 'ALL' ? targetExams[0] || null : null;

    const rows: StudentExamRow[] = [];

    activeClasses.forEach((cls) => {
      const classStudents = getStudentsForClassroom(cls, students, classes)
        .filter((s) => s.status === 'Aktif')
        .sort((a, b) => a.fullName.localeCompare(b.fullName, 'id'));

      const shortClsName = stripPaketPrefixFromClassName(cls.name);

      classStudents.forEach((stu) => {
        const studentSubs = scopedSubmissions
          .filter((sub) => targetExamIds.has(sub.examId) && doesSubmissionMatchStudent(sub, stu))
          .sort(
            (a, b) =>
              new Date(b.submittedAt || 0).getTime() - new Date(a.submittedAt || 0).getTime()
          );

        if (studentSubs.length > 0) {
          studentSubs.forEach((sub) => {
            const refExam = examsById.get(sub.examId);
            rows.push({
              rowKey: `${cls.id}_${stu.id}_${sub.id}`,
              studentId: stu.id,
              studentName: stu.fullName,
              studentNis: stu.nis,
              classId: cls.id,
              className: cls.name,
              classShortName: shortClsName,
              paket: cls.paket,
              examId: sub.examId,
              examTitle: sub.examTitle || refExam?.title || 'Ujian Online',
              examType: refExam?.examType || null,
              mapel: refExam?.mapel || '-',
              authorName: refExam?.authorName || '-',
              status: sub.status,
              autoScore: sub.autoScore,
              essayScore: sub.essayScore,
              maxScore: sub.maxScore,
              finalScore: sub.finalScore,
              submittedAt: sub.submittedAt,
            });
          });
        } else {
          // Always show student name even if they have not submitted yet
          const fallbackExam =
            singleExam ||
            targetExams.find((ex) => doesExamMatchClass(ex, cls)) ||
            null;
          rows.push({
            rowKey: `${cls.id}_${stu.id}_pending`,
            studentId: stu.id,
            studentName: stu.fullName,
            studentNis: stu.nis,
            classId: cls.id,
            className: cls.name,
            classShortName: shortClsName,
            paket: cls.paket,
            examId: fallbackExam?.id || null,
            examTitle: fallbackExam?.title || 'Belum ada naskah ujian di kelas ini',
            examType: fallbackExam?.examType || null,
            mapel: fallbackExam?.mapel || '-',
            authorName: fallbackExam?.authorName || '-',
            status: 'Belum Mengerjakan',
            autoScore: null,
            essayScore: null,
            maxScore: null,
            finalScore: null,
            submittedAt: null,
          });
        }
      });
    });

    const q = searchQuery.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.studentName.toLowerCase().includes(q) ||
        r.studentNis.toLowerCase().includes(q) ||
        r.className.toLowerCase().includes(q) ||
        r.examTitle.toLowerCase().includes(q) ||
        r.mapel.toLowerCase().includes(q)
    );
  }, [
    activeClasses,
    students,
    classes,
    effectiveExamId,
    examsForActiveClasses,
    scopedSubmissions,
    examsById,
    searchQuery,
  ]);

  // Summary metrics
  const metrics = useMemo(() => {
    const uniqueStudents = new Set(tableRows.map((r) => r.studentId));
    const submittedStudents = new Set(
      tableRows.filter((r) => r.status !== 'Belum Mengerjakan').map((r) => r.studentId)
    );
    const gradedRows = tableRows.filter(
      (r) => r.status === 'Selesai Dinilai' && typeof r.finalScore === 'number'
    );
    const pendingEssayRows = tableRows.filter((r) => r.status === 'Menunggu Nilai Uraian');
    const avgScore =
      gradedRows.length > 0
        ? Math.round(
            (gradedRows.reduce((acc, r) => acc + (r.finalScore || 0), 0) / gradedRows.length) *
              10
          ) / 10
        : 0;
    const passedCount = gradedRows.filter((r) => (r.finalScore || 0) >= 75).length;

    return {
      totalStudents: uniqueStudents.size,
      submittedStudents: submittedStudents.size,
      gradedCount: gradedRows.length,
      pendingEssayCount: pendingEssayRows.length,
      avgScore,
      passedCount,
    };
  }, [tableRows]);

  // Teachers who have authored exams (for Admin/Kepala filter)
  const examTeachers = useMemo(() => {
    if (isTeacherRole) return [];
    return teachers.filter((t) => t.status === 'Aktif');
  }, [isTeacherRole, teachers]);

  const handleExportExcel = () => {
    if (tableRows.length === 0) {
      onToast('Belum ada data siswa/nilai ujian untuk diekspor', 'warning');
      return;
    }
    const exportRows = tableRows.map((r, idx) => ({
      No: idx + 1,
      NIS: r.studentNis,
      'Nama Warga Belajar': r.studentName,
      Paket: r.paket,
      'Kelas / Rombel': r.className,
      'Jenis Ujian': r.examType || '-',
      'Mata Pelajaran': r.mapel,
      'Judul Ujian / Ulangan': r.examTitle,
      'Guru Pelaksana': r.authorName,
      'Skor Objektif': r.autoScore ?? '-',
      'Skor Uraian': r.essayScore ?? '-',
      'Nilai Akhir': r.status === 'Selesai Dinilai' ? r.finalScore : '-',
      Status: r.status,
      'Waktu Pengumpulan': r.submittedAt
        ? new Date(r.submittedAt).toLocaleString('id-ID')
        : '-',
    }));
    const classSuffix =
      effectiveClassId === 'ALL'
        ? 'Semua_Kelas'
        : stripPaketPrefixFromClassName(activeClasses[0]?.name || 'Kelas').replace(/\s+/g, '_');
    exportRecordsToExcel(
      exportRows,
      `Rekap_Nilai_Ujian_${classSuffix}_${schoolSettings.academicYear.replace(/\//g, '-')}`,
      'Nilai Ujian Siswa'
    );
    onToast('Rekap nilai ujian siswa per kelas berhasil diunduh ke Excel', 'success');
  };

  const handleExportPdf = async () => {
    if (tableRows.length === 0) {
      onToast('Belum ada data siswa/nilai ujian untuk diunduh sebagai PDF', 'warning');
      return;
    }
    setIsExportingPdf(true);
    try {
      const classLabel =
        effectiveClassId === 'ALL'
          ? `Semua Kelas (${activeClasses.length} Rombel)`
          : activeClasses[0]?.name || 'Kelas Terpilih';
      const programLabel =
        effectiveClassId !== 'ALL' && activeClasses[0]?.paket
          ? activeClasses[0].paket
          : selectedProgram === 'Semua'
            ? 'Semua Program Kesetaraan (Paket A/B/C)'
            : selectedProgram;
      const examTypeLabel =
        selectedExamType === 'ALL' ? 'Semua Jenis (ASAT, ASTS, PAS, UH)' : selectedExamType;
      const pickedExam =
        effectiveExamId !== 'ALL'
          ? examsForActiveClasses.find((e) => e.id === effectiveExamId) || null
          : null;
      const examScopeLabel = pickedExam
        ? `[${pickedExam.examType}] ${pickedExam.mapel} — ${pickedExam.title}`
        : `Semua Naskah Terkait (${examsForActiveClasses.length} Naskah)`;

      const pickedTeacher =
        !isTeacherRole && selectedTeacherFilter !== 'ALL'
          ? teachers.find((t) => t.id === selectedTeacherFilter) || null
          : currentTeacher;
      const resolvedTeacherName = isTeacherRole
        ? currentTeacher?.fullName || profileName
        : pickedTeacher?.fullName || profileName || 'Admin / Koordinator Akademik';
      const resolvedTeacherNip = pickedTeacher?.nip || '';
      const resolvedTeacherLabel = isTeacherRole
        ? 'Guru / Tutor Pelaksana'
        : pickedTeacher
          ? 'Guru / Tutor Pelaksana'
          : 'Koordinator Akademik / Admin';

      const fileName = await generateTeacherExamScoresPdf({
        schoolSettings,
        classLabel,
        programLabel,
        examTypeLabel,
        examScopeLabel,
        teacherName: resolvedTeacherName,
        teacherNip: resolvedTeacherNip,
        teacherLabel: resolvedTeacherLabel,
        rows: tableRows,
        metrics,
      });
      onToast(`Laporan PDF nilai per kelas berhasil diunduh (${fileName})`, 'success');
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'Gagal menyusun laporan PDF nilai per kelas',
        'error'
      );
    } finally {
      setIsExportingPdf(false);
    }
  };

  return (
    <section
      aria-label="Rekap nilai ujian dan ulangan siswa per kelas"
      className="rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-sm space-y-5"
    >
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-emerald-700 via-teal-600 to-amber-500 text-white flex items-center justify-center shrink-0 shadow-sm">
            <Award className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-display font-extrabold text-lg text-slate-900 dark:text-white tracking-tight">
              {isTeacherRole
                ? `Nilai Ujian & Ulangan Siswa per Kelas — ${currentTeacher?.fullName || profileName}`
                : 'Rekap Nilai Ujian & Ulangan Siswa per Kelas'}
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              {isTeacherRole
                ? 'Daftar lengkap nama siswa dan perolehan nilai ASAT, ASTS, PAS, serta Ulangan Harian di setiap kelas yang Anda laksanakan.'
                : 'Pantau nilai ASAT, ASTS, PAS, dan Ulangan Harian seluruh siswa per kelas dan per guru pelaksana.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isExportingPdf}
            onClick={() => void handleExportPdf()}
            className="min-h-[40px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition-colors whitespace-nowrap"
          >
            {isExportingPdf ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <FileDown className="w-4 h-4" />
            )}
            <span>{isExportingPdf ? 'Menyusun PDF...' : 'Unduh PDF Nilai'}</span>
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            className="min-h-[40px] px-3.5 rounded-xl border border-emerald-700/30 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            <span>Unduh Excel Nilai</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('exam-generator')}
            className="min-h-[40px] px-3.5 rounded-xl bg-gradient-to-r from-emerald-700 to-amber-600 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm hover:brightness-105 whitespace-nowrap"
          >
            <FileQuestion className="w-4 h-4" />
            <span>Kelola &amp; Koreksi Ujian</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-[#FAFAF7] dark:bg-slate-800/50 p-3.5">
          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
            <span>Siswa di Kelas Terpilih</span>
          </p>
          <p className="mt-1 font-display font-extrabold text-2xl text-slate-900 dark:text-white tabular-nums">
            {metrics.totalStudents}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {activeClasses.length} Rombel · {examsForActiveClasses.length} Naskah Ujian
          </p>
        </div>

        <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-[#FAFAF7] dark:bg-slate-800/50 p-3.5">
          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <ClipboardCheck className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
            <span>Sudah Mengerjakan</span>
          </p>
          <p className="mt-1 font-display font-extrabold text-2xl text-emerald-700 dark:text-emerald-400 tabular-nums">
            {metrics.submittedStudents}
            <span className="text-sm font-bold text-slate-400"> / {metrics.totalStudents}</span>
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {metrics.totalStudents > 0
              ? `${Math.round((metrics.submittedStudents / metrics.totalStudents) * 100)}% partisipasi`
              : 'Belum ada siswa'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-[#FAFAF7] dark:bg-slate-800/50 p-3.5">
          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <Award className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            <span>Rata-Rata Nilai</span>
          </p>
          <p className="mt-1 font-display font-extrabold text-2xl text-amber-600 dark:text-amber-400 tabular-nums">
            {metrics.gradedCount > 0 ? metrics.avgScore : '—'}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Dari {metrics.gradedCount} hasil selesai dinilai
          </p>
        </div>

        <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-[#FAFAF7] dark:bg-slate-800/50 p-3.5">
          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            {metrics.pendingEssayCount > 0 ? (
              <Clock className="w-3.5 h-3.5 text-amber-600" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            )}
            <span>Ketuntasan (≥ 75)</span>
          </p>
          <p className="mt-1 font-display font-extrabold text-2xl text-slate-900 dark:text-white tabular-nums">
            {metrics.passedCount}
            <span className="text-sm font-bold text-slate-400"> / {metrics.gradedCount}</span>
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {metrics.pendingEssayCount > 0
              ? `${metrics.pendingEssayCount} menunggu koreksi uraian`
              : 'Semua uraian telah dinilai'}
          </p>
        </div>
      </div>

      {/* Class / Rombel Tabs */}
      <div className="space-y-2">
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Pilih Kelas / Rombel:
        </p>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => {
              setSelectedClassId('ALL');
              setSelectedExamId('ALL');
            }}
            className={`min-h-[36px] px-3 rounded-xl text-xs font-bold border transition-all whitespace-nowrap ${
              effectiveClassId === 'ALL'
                ? 'bg-emerald-700 text-white border-emerald-700 shadow-sm'
                : 'bg-[#FAFAF7] dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-500/50'
            }`}
          >
            Semua Kelas ({relevantClasses.length})
          </button>

          {relevantClasses.map((cls) => {
            const prog = classProgressMap.get(cls.id) || { totalStudents: 0, completedStudents: 0 };
            const active = effectiveClassId === cls.id;
            return (
              <button
                key={cls.id}
                type="button"
                onClick={() => {
                  setSelectedClassId(cls.id);
                  setSelectedExamId('ALL');
                }}
                className={`min-h-[36px] px-3 rounded-xl text-xs font-bold border inline-flex items-center gap-1.5 transition-all whitespace-nowrap ${
                  active
                    ? 'bg-emerald-700 text-white border-emerald-700 shadow-sm'
                    : 'bg-[#FAFAF7] dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-500/50'
                }`}
              >
                <span>{stripPaketPrefixFromClassName(cls.name)}</span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                    active
                      ? 'bg-white/20 text-white'
                      : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                  }`}
                >
                  {prog.completedStudents}/{prog.totalStudents}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Filters Row: Exam Type, Specific Exam, Teacher (Admin/Kepsek), Student Search */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['ALL', 'ASAT', 'UH', 'ASTS', 'PAS'] as const).map((et) => (
            <button
              key={et}
              type="button"
              onClick={() => {
                setSelectedExamType(et);
                setSelectedExamId('ALL');
              }}
              className={`min-h-[36px] px-3 rounded-xl text-xs font-bold border transition-colors ${
                selectedExamType === et
                  ? et === 'ASAT'
                    ? 'bg-indigo-700 text-white border-indigo-700'
                    : 'bg-emerald-700 text-white border-emerald-700'
                  : 'bg-[#FAFAF7] dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-500/50'
              }`}
            >
              {et === 'ALL' ? 'Semua Jenis' : et}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isTeacherRole && examTeachers.length > 0 && (
            <select
              value={selectedTeacherFilter}
              onChange={(e) => {
                setSelectedTeacherFilter(e.target.value);
                setSelectedExamId('ALL');
              }}
              aria-label="Filter guru pelaksana ujian"
              className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200 max-w-[200px]"
            >
              <option value="ALL">Semua Guru Pelaksana</option>
              {examTeachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.fullName}
                </option>
              ))}
            </select>
          )}

          <select
            value={effectiveExamId}
            onChange={(e) => setSelectedExamId(e.target.value)}
            aria-label="Pilih naskah ujian atau ulangan"
            className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200 max-w-[260px]"
          >
            <option value="ALL">Semua Ujian / Ulangan ({examsForActiveClasses.length})</option>
            {examsForActiveClasses.map((ex) => (
              <option key={ex.id} value={ex.id}>
                [{ex.examType}] {ex.mapel} — {ex.title}
              </option>
            ))}
          </select>

          <div className="relative flex-1 sm:flex-initial min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama siswa / NIS..."
              className="w-full min-h-[38px] pl-8 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
            />
          </div>
        </div>
      </div>

      {/* Per-Class Student Names & Exam Scores Table */}
      <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
        <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="sticky top-0 z-10 bg-[#FAFAF7] dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700">
              <tr>
                <th className="px-3.5 py-3 font-bold text-slate-700 dark:text-slate-200 w-10 text-center">
                  No
                </th>
                <th className="px-3.5 py-3 font-bold text-slate-700 dark:text-slate-200 min-w-[180px]">
                  Nama Siswa &amp; NIS
                </th>
                <th className="px-3.5 py-3 font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                  Kelas / Rombel
                </th>
                <th className="px-3.5 py-3 font-bold text-slate-700 dark:text-slate-200 min-w-[200px]">
                  Ujian / Ulangan
                </th>
                <th className="px-3.5 py-3 font-bold text-slate-700 dark:text-slate-200 text-center whitespace-nowrap">
                  Obj / Uraian
                </th>
                <th className="px-3.5 py-3 font-bold text-slate-700 dark:text-slate-200 text-center whitespace-nowrap">
                  Nilai Akhir
                </th>
                <th className="px-3.5 py-3 font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                  Status
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900">
              {tableRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-10 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400"
                  >
                    Tidak ada data siswa yang cocok dengan filter saat ini.
                  </td>
                </tr>
              ) : (
                tableRows.map((row, idx) => {
                  const isGraded = row.status === 'Selesai Dinilai';
                  const isWaiting = row.status === 'Menunggu Nilai Uraian';
                  const isPassed = isGraded && (row.finalScore || 0) >= 75;
                  return (
                    <tr
                      key={row.rowKey}
                      className="hover:bg-emerald-50/35 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      <td className="px-3.5 py-3 text-center font-mono text-xs text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="px-3.5 py-3">
                        <p className="font-bold text-slate-900 dark:text-white leading-snug">
                          {row.studentName}
                        </p>
                        <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          NIS {row.studentNis}
                        </p>
                      </td>
                      <td className="px-3.5 py-3 whitespace-nowrap">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-bold">
                          {row.classShortName}
                        </span>
                        <p className="text-[10px] text-slate-400 mt-0.5">{row.paket}</p>
                      </td>
                      <td className="px-3.5 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {row.examType && (
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${EXAM_TYPE_BADGE[row.examType]}`}
                            >
                              {row.examType}
                            </span>
                          )}
                          <span className="font-semibold text-xs text-slate-800 dark:text-slate-200 line-clamp-1">
                            {row.examTitle}
                          </span>
                        </div>
                        {row.mapel !== '-' && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {row.mapel}
                            {!isTeacherRole && row.authorName !== '-' ? ` · ${row.authorName}` : ''}
                          </p>
                        )}
                      </td>
                      <td className="px-3.5 py-3 text-center font-mono text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {row.autoScore !== null ? (
                          <span>
                            {row.autoScore} / {row.essayScore ?? 0}
                            <span className="text-[10px] text-slate-400"> (maks {row.maxScore})</span>
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-3.5 py-3 text-center whitespace-nowrap">
                        {isGraded && row.finalScore !== null ? (
                          <span
                            className={`font-display font-extrabold text-base tabular-nums ${
                              isPassed
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {row.finalScore}
                          </span>
                        ) : isWaiting ? (
                          <span className="text-xs font-mono font-bold text-amber-600 dark:text-amber-400">
                            Obj: {row.autoScore}
                          </span>
                        ) : (
                          <span className="text-xs font-mono text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-3.5 py-3 whitespace-nowrap">
                        {isGraded ? (
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                              isPassed
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                            }`}
                          >
                            {isPassed ? 'Tuntas' : 'Perlu Remedial'}
                          </span>
                        ) : isWaiting ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300 text-[11px] font-bold">
                            Menunggu Uraian
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 text-[11px] font-semibold">
                            Belum Mengerjakan
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
};
