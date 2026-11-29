import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Download,
  FileDown,
  FileSpreadsheet,
  FileText,
  Loader2,
  Printer,
  Radar,
  Wand2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { generateRaporPdf } from '../../utils/academicPdfUtils';
import { generateClassAllSubjectsReportPdf } from '../../utils/classGradesPdfUtils';
import { extractCityFromAddress } from '../../utils/pdfKopSuratUtils';
import { BulkGradingAssistantPanel } from './BulkGradingAssistantPanel';
import { GradeSpreadsheetPanel } from './GradeSpreadsheetPanel';
import {
  PenilaianA4PrintLayer,
  PenilaianExportModal,
  PenilaianPrintJob,
  buildStudentRaporPdfParams,
} from './PenilaianExportModal';
import { RaporA4Preview } from './RaporA4Preview';
import { StudentRadarProfile } from './StudentRadarProfile';

type StaffTab = 'spreadsheet' | 'asisten-tugas' | 'radar' | 'rapor';
type StudentTab = 'radar' | 'rapor';

export const PenilaianRaporView: React.FC = () => {
  const { profile, effectiveRole } = useAuth();
  const {
    schoolSettings,
    classes,
    students,
    teachers,
    subjects,
    gradeRecords,
    attendanceSessions,
    taskSubmissions,
  } = useData();
  const { showToast } = useToast();

  const isStudentRole = effectiveRole === 'murid';

  const currentStudent = useMemo(() => {
    if (!isStudentRole) return null;
    return (
      students.find(
        (s) =>
          s.id === profile?.linkedEntityId ||
          s.nis === profile?.nis ||
          s.ownerUid === profile?.uid
      ) ||
      students[0] ||
      null
    );
  }, [isStudentRole, students, profile]);

  // Guru mengajar di seluruh Paket (A, B, C) & semua kelas/rombel aktif
  const selectableStudents = useMemo(() => {
    return students.filter((s) => s.status === 'Aktif');
  }, [students]);

  const pendingTaskSubmissionsCount = useMemo(
    () =>
      taskSubmissions.filter(
        (s) => s.status === 'Terkumpul' || s.status === 'Terlambat'
      ).length,
    [taskSubmissions]
  );

  const [selectedClassId, setSelectedClassId] = useState<string>(classes[0]?.id || 'cls_c12');
  const [selectedStudentId, setSelectedStudentId] = useState<string>(
    selectableStudents[0]?.id || 'mrd_01'
  );
  const [semester, setSemester] = useState<'Ganjil' | 'Genap'>(schoolSettings.semester);
  const [staffTab, setStaffTab] = useState<StaffTab>('spreadsheet');
  const [studentTab, setStudentTab] = useState<StudentTab>('radar');
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [activePrintJob, setActivePrintJob] = useState<PenilaianPrintJob | null>(null);
  const [studentExportingPdf, setStudentExportingPdf] = useState(false);
  const [classExportingPdf, setClassExportingPdf] = useState(false);

  const activeInspectStudent = useMemo(() => {
    if (isStudentRole) return currentStudent;
    return (
      selectableStudents.find((s) => s.id === selectedStudentId) ||
      selectableStudents[0] ||
      null
    );
  }, [isStudentRole, currentStudent, selectableStudents, selectedStudentId]);

  useEffect(() => {
    const handleAfterPrint = () => {
      setActivePrintJob(null);
    };
    window.addEventListener('afterprint', handleAfterPrint);
    return () => window.removeEventListener('afterprint', handleAfterPrint);
  }, []);

  const triggerPrintJob = (job: PenilaianPrintJob) => {
    setActivePrintJob(job);
    window.setTimeout(() => {
      window.print();
    }, 160);
  };

  const handleOpenStudentRaporPrint = (sid: string) => {
    setSelectedStudentId(sid);
    setStaffTab('rapor');
    window.setTimeout(() => {
      window.print();
    }, 220);
  };

  const handleStudentQuickExportPdf = async () => {
    if (!currentStudent) return;
    setStudentExportingPdf(true);
    try {
      const params = buildStudentRaporPdfParams({
        student: currentStudent,
        semester,
        city: extractCityFromAddress(schoolSettings.address),
        schoolSettings,
        classes,
        teachers,
        subjects,
        gradeRecords,
        attendanceSessions,
      });
      const fileName = await generateRaporPdf(params);
      showToast('Rapor PDF (A4) berhasil diunduh', 'success', fileName);
    } catch (err) {
      showToast(
        'Gagal mengunduh PDF Rapor',
        'error',
        err instanceof Error ? err.message : 'Silakan coba kembali.'
      );
    } finally {
      setStudentExportingPdf(false);
    }
  };

  const handleStudentQuickPrint = () => {
    setStudentTab('rapor');
    window.setTimeout(() => {
      window.print();
    }, 220);
  };

  const handleQuickClassGradesPdf = async () => {
    const targetClass = classes.find((c) => c.id === selectedClassId) || classes[0] || null;
    if (!targetClass) {
      showToast('Pilih kelas terlebih dahulu', 'warning');
      return;
    }
    setClassExportingPdf(true);
    try {
      const homeroomTeacher =
        teachers.find(
          (t) =>
            t.id === targetClass.homeroomTeacherId ||
            t.fullName === targetClass.homeroomTeacherName
        ) || null;
      const fileName = await generateClassAllSubjectsReportPdf({
        schoolSettings,
        classroom: targetClass,
        semester,
        students,
        subjects,
        gradeRecords,
        homeroomTeacherName:
          targetClass.homeroomTeacherName || homeroomTeacher?.fullName || 'Wali Kelas',
        homeroomTeacherNip: homeroomTeacher?.nip || '',
        city: extractCityFromAddress(schoolSettings.address),
      });
      showToast(
        `Laporan Nilai Kelas ${targetClass.name} (PDF) berhasil diunduh`,
        'success',
        fileName
      );
    } catch (err) {
      showToast(
        'Gagal mengunduh PDF Laporan Nilai Kelas',
        'error',
        err instanceof Error ? err.message : 'Silakan coba kembali.'
      );
    } finally {
      setClassExportingPdf(false);
    }
  };

  return (
    <>
      <div className={activePrintJob ? 'no-print space-y-6' : 'space-y-6'}>
        {/* Header Banner */}
        <section className="no-print rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-sm space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-700 to-amber-600 text-white flex items-center justify-center shadow-md shrink-0">
                <Award className="w-6 h-6" />
              </div>
              <div>
                <h2 className="font-display font-extrabold text-xl sm:text-2xl text-slate-900 dark:text-white tracking-tight">
                  {isStudentRole ? 'Nilai & Rapor Saya' : 'Penilaian & Rapor Akademik'}
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                  {isStudentRole
                    ? 'Pantau grafik capaian kompetensi per mata pelajaran dan cetak atau unduh rapor resmi A4.'
                    : 'Kelola nilai berbasis bobot & KKTP, nilai banyak tugas dengan Asisten AI, serta cetak atau ekspor PDF format A4.'}
                </p>
              </div>
            </div>

            {/* Quick A4 Print & Export Actions */}
            <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto shrink-0">
              {isStudentRole ? (
                <>
                  <button
                    type="button"
                    onClick={handleStudentQuickPrint}
                    disabled={!currentStudent}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Printer className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                    <span>Cetak A4</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleStudentQuickExportPdf()}
                    disabled={studentExportingPdf || !currentStudent}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-sm whitespace-nowrap"
                  >
                    {studentExportingPdf ? (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    ) : (
                      <Download className="w-4 h-4 shrink-0" />
                    )}
                    <span>{studentExportingPdf ? 'Menyusun PDF...' : 'Ekspor PDF A4'}</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => void handleQuickClassGradesPdf()}
                    disabled={classExportingPdf || classes.length === 0}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl border border-emerald-700/30 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 disabled:opacity-50 text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    {classExportingPdf ? (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    ) : (
                      <FileDown className="w-4 h-4 shrink-0" />
                    )}
                    <span>{classExportingPdf ? 'Menyusun PDF...' : 'Unduh PDF Nilai Kelas'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setExportModalOpen(true)}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 shadow-sm transition-colors whitespace-nowrap"
                  >
                    <Printer className="w-4 h-4 shrink-0" />
                    <span>Cetak / Ekspor PDF A4</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Navigation Tabs */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 overflow-x-auto">
            {isStudentRole ? (
              <div className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setStudentTab('radar')}
                  className={`min-h-[40px] px-4 py-2 rounded-lg text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-all whitespace-nowrap ${
                    studentTab === 'radar'
                      ? 'bg-gradient-to-r from-emerald-700 to-amber-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Radar className="w-4 h-4" />
                  <span>Profil Radar &amp; Nilai</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStudentTab('rapor')}
                  className={`min-h-[40px] px-4 py-2 rounded-lg text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-all whitespace-nowrap ${
                    studentTab === 'rapor'
                      ? 'bg-gradient-to-r from-emerald-700 to-amber-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <FileText className="w-4 h-4" />
                  <span>Rapor Resmi A4</span>
                </button>
              </div>
            ) : (
              <div className="inline-flex flex-wrap p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 gap-1">
                <button
                  type="button"
                  onClick={() => setStaffTab('spreadsheet')}
                  className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-all whitespace-nowrap ${
                    staffTab === 'spreadsheet'
                      ? 'bg-gradient-to-r from-emerald-700 to-amber-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>Spreadsheet Nilai</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStaffTab('asisten-tugas')}
                  className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-all whitespace-nowrap ${
                    staffTab === 'asisten-tugas'
                      ? 'bg-gradient-to-r from-emerald-700 to-amber-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Wand2 className="w-4 h-4" />
                  <span className="tabular-nums">
                    Asisten Nilai Massal
                    {pendingTaskSubmissionsCount > 0 ? ` (${pendingTaskSubmissionsCount})` : ''}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setStaffTab('radar')}
                  className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-all whitespace-nowrap ${
                    staffTab === 'radar'
                      ? 'bg-gradient-to-r from-emerald-700 to-amber-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Radar className="w-4 h-4" />
                  <span>Profil Radar Murid</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStaffTab('rapor')}
                  className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-all whitespace-nowrap ${
                    staffTab === 'rapor'
                      ? 'bg-gradient-to-r from-emerald-700 to-amber-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <FileText className="w-4 h-4" />
                  <span>Pratinjau Rapor A4</span>
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Active View Content */}
        {isStudentRole ? (
          studentTab === 'radar' ? (
            <StudentRadarProfile
              student={activeInspectStudent}
              semester={semester}
              isStudentRole
              onChangeSemester={setSemester}
              onOpenRapor={() => setStudentTab('rapor')}
            />
          ) : (
            <RaporA4Preview
              student={activeInspectStudent}
              semester={semester}
              isStudentRole
              onChangeSemester={setSemester}
            />
          )
        ) : staffTab === 'spreadsheet' ? (
          <GradeSpreadsheetPanel
            selectedClassId={selectedClassId}
            onSelectClassId={setSelectedClassId}
            semester={semester}
            onChangeSemester={setSemester}
            onInspectStudentRadar={(sid) => {
              setSelectedStudentId(sid);
              setStaffTab('radar');
            }}
            onOpenStudentRapor={(sid) => {
              setSelectedStudentId(sid);
              setStaffTab('rapor');
            }}
            onPrintLedgerA4={(job) => triggerPrintJob(job)}
          />
        ) : staffTab === 'asisten-tugas' ? (
          <BulkGradingAssistantPanel
            selectedClassId={selectedClassId}
            onSelectClassId={setSelectedClassId}
            onOpenSpreadsheet={() => setStaffTab('spreadsheet')}
          />
        ) : staffTab === 'radar' ? (
          <StudentRadarProfile
            student={activeInspectStudent}
            semester={semester}
            selectableStudents={selectableStudents}
            onSelectStudentId={setSelectedStudentId}
            onChangeSemester={setSemester}
            onOpenRapor={() => setStaffTab('rapor')}
          />
        ) : (
          <RaporA4Preview
            student={activeInspectStudent}
            semester={semester}
            selectableStudents={selectableStudents}
            onSelectStudentId={setSelectedStudentId}
            onChangeSemester={setSemester}
            onPrintClassRaporA4={(job) => triggerPrintJob(job)}
          />
        )}
      </div>

      {/* Modal Cetak & Ekspor Hasil Belajar Format A4 */}
      {!isStudentRole && (
        <PenilaianExportModal
          open={exportModalOpen}
          onClose={() => setExportModalOpen(false)}
          defaultClassId={selectedClassId}
          defaultStudentId={selectedStudentId}
          semester={semester}
          onChangeSemester={setSemester}
          onTriggerPrintJob={triggerPrintJob}
          onOpenStudentRaporPrint={handleOpenStudentRaporPrint}
        />
      )}

      {/* Dedicated Standard A4 Print Layer (Batch Rapor 1 Kelas / Leger Nilai) */}
      <PenilaianA4PrintLayer job={activePrintJob} schoolSettings={schoolSettings} />
    </>
  );
};
