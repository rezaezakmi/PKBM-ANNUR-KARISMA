import React, { useMemo, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Printer,
  Table2,
  Users,
  X,
} from 'lucide-react';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { DEFAULT_GRADE_WEIGHTS } from '../../data/seedData';
import {
  AttendanceSession,
  Classroom,
  GradeRecord,
  GradeWeightConfig,
  SchoolSettings,
  Student,
  Subject,
  Teacher,
  TeachingAssignment,
} from '../../types/siakad';
import {
  ClassGradeLedgerRow,
  GenerateRaporPdfParams,
  generateBatchClassRaporPdf,
  generateClassGradeLedgerPdf,
  generateRaporPdf,
} from '../../utils/academicPdfUtils';
import { generateClassAllSubjectsReportPdf } from '../../utils/classGradesPdfUtils';
import { extractCityFromAddress } from '../../utils/pdfKopSuratUtils';
import { A4DocumentSheet } from '../documents/A4DocumentPrinter';
import {
  computeFinalScore,
  computePredicate,
  computeStudentAttendanceSummary,
  getPredicateMeta,
} from './gradeHelpers';

export type PenilaianPrintJob =
  | {
      kind: 'class-rapor';
      className: string;
      semester: 'Ganjil' | 'Genap';
      city: string;
      items: GenerateRaporPdfParams[];
    }
  | {
      kind: 'ledger';
      className: string;
      paket: string;
      subjectName: string;
      kkm: number;
      semester: 'Ganjil' | 'Genap';
      teacherName: string;
      teacherNip?: string;
      city: string;
      weightsLabel: string;
      rows: ClassGradeLedgerRow[];
    };

export function buildStudentRaporPdfParams(args: {
  student: Student;
  semester: 'Ganjil' | 'Genap';
  city: string;
  schoolSettings: SchoolSettings;
  classes: Classroom[];
  teachers: Teacher[];
  subjects: Subject[];
  gradeRecords: GradeRecord[];
  attendanceSessions: AttendanceSession[];
}): GenerateRaporPdfParams {
  const {
    student,
    semester,
    city,
    schoolSettings,
    classes,
    teachers,
    subjects,
    gradeRecords,
    attendanceSessions,
  } = args;

  const studentClass = classes.find((c) => c.id === student.classId) || null;
  const homeroomTeacher =
    (studentClass &&
      teachers.find(
        (t) =>
          t.id === studentClass.homeroomTeacherId ||
          t.fullName === studentClass.homeroomTeacherName
      )) ||
    teachers[0] ||
    null;

  const paketSubjects = subjects.filter(
    (s) => s.paket === student.paket && s.status === 'Aktif'
  );

  const subjectRows = paketSubjects.map((sub) => {
    const rec = gradeRecords.find(
      (g) =>
        (g.studentId === student.id ||
          g.studentNis === student.nis ||
          g.studentUid === student.ownerUid) &&
        g.subjectId === sub.id &&
        g.semester === semester
    );
    return {
      subject: sub,
      record: rec,
      predicateShort: rec ? getPredicateMeta(rec.predicate, rec.isPassed).short : undefined,
    };
  });

  const graded = subjectRows.filter((r) => Boolean(r.record));
  const averageScore =
    graded.length > 0
      ? Math.round(
          graded.reduce((acc, r) => acc + (r.record?.finalScore || 0), 0) / graded.length
        )
      : 0;
  const allPassed = graded.length > 0 && graded.every((r) => Boolean(r.record?.isPassed));

  const existingHomeroomNote =
    subjectRows.find((r) => Boolean(r.record?.homeroomNote?.trim()))?.record?.homeroomNote ||
    `${student.fullName} menunjukkan kesungguhan dalam mengikuti program tutorial ${student.paket} dan aktif berpartisipasi dalam kegiatan belajar.`;

  const attendance = computeStudentAttendanceSummary(student, attendanceSessions, semester);

  return {
    schoolSettings,
    student,
    semester,
    reportNumber: `421.9/RPR-${student.nis}/PKBM-AK/${semester === 'Ganjil' ? 'I' : 'II'}/2026`,
    city,
    teacherName:
      studentClass?.homeroomTeacherName || homeroomTeacher?.fullName || 'Wali Kelas / Tutor',
    teacherNip: homeroomTeacher?.nip || '',
    subjectRows,
    averageScore,
    allPassed,
    attendance,
    homeroomNote: existingHomeroomNote,
  };
}

export function buildClassLedgerData(args: {
  classroom: Classroom;
  subject: Subject;
  semester: 'Ganjil' | 'Genap';
  students: Student[];
  gradeRecords: GradeRecord[];
  gradeWeights: GradeWeightConfig[];
  assignments: TeachingAssignment[];
  teachers: Teacher[];
}) {
  const {
    classroom,
    subject,
    semester,
    students,
    gradeRecords,
    gradeWeights,
    assignments,
    teachers,
  } = args;

  const weightCfg =
    gradeWeights.find((w) => w.classId === classroom.id && w.subjectId === subject.id) ||
    DEFAULT_GRADE_WEIGHTS;

  const weightsLabel = `Tugas ${weightCfg.tugas}% · UH ${weightCfg.uh}% · ASTS ${weightCfg.asts}% · ASAT ${weightCfg.asat}% · Praktik ${weightCfg.praktik}% · Sikap ${weightCfg.sikap}%`;

  const assignment = assignments.find(
    (a) => a.classId === classroom.id && a.subjectId === subject.id
  );
  const teacher =
    (assignment &&
      teachers.find((t) => t.id === assignment.teacherId || t.fullName === assignment.teacherName)) ||
    teachers.find((t) => t.id === classroom.homeroomTeacherId) ||
    teachers[0] ||
    null;

  const studentsInClass = students
    .filter((s) => s.classId === classroom.id && s.status === 'Aktif')
    .sort((a, b) => a.fullName.localeCompare(b.fullName, 'id'));

  const kkm = subject.kkm ?? 75;

  const rows: ClassGradeLedgerRow[] = studentsInClass.map((st) => {
    const rec = gradeRecords.find(
      (g) =>
        (g.studentId === st.id || g.studentNis === st.nis || g.studentUid === st.ownerUid) &&
        g.subjectId === subject.id &&
        g.semester === semester
    );
    const tugas = rec?.tugas ?? 0;
    const uh = rec?.uh ?? 0;
    const asts = rec?.asts ?? 0;
    const asat = rec?.asat ?? 0;
    const praktik = rec?.praktik ?? 0;
    const sikap = rec?.sikap ?? 0;
    const finalScore =
      rec?.finalScore ??
      computeFinalScore({ tugas, uh, asts, asat, praktik, sikap }, weightCfg);
    const isPassed = rec ? rec.isPassed : finalScore >= kkm;
    const predicate = rec?.predicate ?? computePredicate(finalScore, kkm);

    return {
      nis: st.nis,
      studentName: st.fullName,
      tugas,
      uh,
      asts,
      asat,
      praktik,
      sikap,
      finalScore,
      predicate,
      isPassed,
    };
  });

  return {
    weightsLabel,
    teacherName: assignment?.teacherName || teacher?.fullName || 'Guru / Tutor Pengampu',
    teacherNip: teacher?.nip || '',
    kkm,
    rows,
  };
}

/**
 * Dedicated Print-Only A4 Sheets rendered outside .no-print whenever a batch or ledger print job is active.
 */
export const PenilaianA4PrintLayer: React.FC<{
  job: PenilaianPrintJob | null;
  schoolSettings: SchoolSettings;
}> = ({ job, schoolSettings }) => {
  if (!job) return null;

  if (job.kind === 'class-rapor') {
    return (
      <div className="hidden print:block">
        {job.items.map((item) => (
          <div key={item.student.id} className="print-page-break">
            <A4DocumentSheet
              schoolSettings={schoolSettings}
              documentTitle="LAPORAN HASIL BELAJAR WARGA BELAJAR (RAPOR)"
              documentNumber={item.reportNumber}
              city={item.city}
              showTeacherSignature
              teacherLabel="Wali Kelas / Pembimbing"
              teacherName={item.teacherName}
              teacherNip={item.teacherNip}
            >
              <div className="space-y-4 text-black text-[11pt] leading-[1.4]">
                <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-[10.5pt] border border-black p-2.5">
                  <div className="flex justify-between gap-2 border-b border-dotted border-black/40 pb-0.5">
                    <span>Nama Warga Belajar</span>
                    <strong className="text-right">{item.student.fullName}</strong>
                  </div>
                  <div className="flex justify-between gap-2 border-b border-dotted border-black/40 pb-0.5">
                    <span>Program Kesetaraan</span>
                    <strong className="text-right">{item.student.paket}</strong>
                  </div>
                  <div className="flex justify-between gap-2 border-b border-dotted border-black/40 pb-0.5">
                    <span>NIS / NISN</span>
                    <strong className="text-right">
                      {item.student.nis} / {item.student.nisn || '-'}
                    </strong>
                  </div>
                  <div className="flex justify-between gap-2 border-b border-dotted border-black/40 pb-0.5">
                    <span>Kelas / Rombel</span>
                    <strong className="text-right">{item.student.className}</strong>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>Tahun Ajaran</span>
                    <strong className="text-right">{schoolSettings.academicYear}</strong>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>Semester</span>
                    <strong className="text-right">{item.semester}</strong>
                  </div>
                </div>

                <div>
                  <h4 className="font-bold text-[11pt] uppercase text-black mb-1.5">
                    A. Capaian Kompetensi Mata Pelajaran
                  </h4>
                  <table className="w-full border-collapse border border-black text-[9.5pt] leading-[1.3]">
                    <thead>
                      <tr className="bg-slate-100 text-black">
                        <th className="border border-black px-1.5 py-1 w-7 text-center">No</th>
                        <th className="border border-black px-2 py-1 text-left w-40">Mata Pelajaran</th>
                        <th className="border border-black px-1.5 py-1 w-11 text-center">KKTP</th>
                        <th className="border border-black px-1.5 py-1 w-12 text-center">Nilai</th>
                        <th className="border border-black px-1.5 py-1 w-14 text-center">Pred.</th>
                        <th className="border border-black px-2 py-1 text-left">
                          Deskripsi Capaian Kompetensi
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {item.subjectRows.map(({ subject, record, predicateShort }, idx) => (
                        <tr key={subject.id}>
                          <td className="border border-black px-1.5 py-1 text-center align-top">
                            {idx + 1}
                          </td>
                          <td className="border border-black px-2 py-1 align-top">
                            <div className="font-bold">{subject.name}</div>
                            <div className="text-[8.5pt] italic">{subject.category}</div>
                          </td>
                          <td className="border border-black px-1.5 py-1 text-center align-top">
                            {record?.kkm ?? subject.kkm}
                          </td>
                          <td className="border border-black px-1.5 py-1 text-center font-bold align-top">
                            {record ? record.finalScore : '-'}
                          </td>
                          <td className="border border-black px-1.5 py-1 text-center font-bold align-top">
                            {record ? (
                              <div>
                                <span>{record.predicate}</span>
                                {predicateShort && (
                                  <div className="text-[8pt] font-normal">{predicateShort}</div>
                                )}
                              </div>
                            ) : (
                              '-'
                            )}
                          </td>
                          <td className="border border-black px-2 py-1 align-top">
                            {record?.achievementDescription ||
                              'Nilai capaian mata pelajaran sedang dalam proses rekapitulasi tutor.'}
                          </td>
                        </tr>
                      ))}
                      <tr className="bg-slate-100 font-bold">
                        <td colSpan={3} className="border border-black px-2 py-1 text-right">
                          Rata-Rata Capaian Akademik
                        </td>
                        <td className="border border-black px-1.5 py-1 text-center">
                          {item.averageScore}
                        </td>
                        <td colSpan={2} className="border border-black px-2 py-1">
                          Status Ketuntasan:{' '}
                          {item.allPassed
                            ? 'Seluruh mata pelajaran ternilai telah memenuhi KKTP'
                            : 'Memerlukan penguatan pada beberapa mata pelajaran'}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="grid grid-cols-12 gap-4">
                  <div className="col-span-5">
                    <h4 className="font-bold text-[11pt] uppercase text-black mb-1.5">
                      B. Rekapitulasi Kehadiran
                    </h4>
                    <table className="w-full border-collapse border border-black text-[10pt]">
                      <tbody>
                        <tr>
                          <td className="border border-black px-2 py-1 bg-slate-50">Hadir</td>
                          <td className="border border-black px-2 py-1 text-right font-bold">
                            {item.attendance.hadir} kali
                          </td>
                        </tr>
                        <tr>
                          <td className="border border-black px-2 py-1 bg-slate-50">Sakit</td>
                          <td className="border border-black px-2 py-1 text-right font-bold">
                            {item.attendance.sakit} hari
                          </td>
                        </tr>
                        <tr>
                          <td className="border border-black px-2 py-1 bg-slate-50">Izin</td>
                          <td className="border border-black px-2 py-1 text-right font-bold">
                            {item.attendance.izin} hari
                          </td>
                        </tr>
                        <tr>
                          <td className="border border-black px-2 py-1 bg-slate-50">Alpa</td>
                          <td className="border border-black px-2 py-1 text-right font-bold">
                            {item.attendance.alpa} hari
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <div className="col-span-7 flex flex-col">
                    <h4 className="font-bold text-[11pt] uppercase text-black mb-1.5">
                      C. Catatan Wali Kelas &amp; Pembinaan
                    </h4>
                    <div className="flex-1 border border-black p-2.5 text-[10.5pt] leading-[1.4] text-justify">
                      {item.homeroomNote}
                    </div>
                  </div>
                </div>
              </div>
            </A4DocumentSheet>
          </div>
        ))}
      </div>
    );
  }

  // Ledger Print Sheet
  const totalStudents = job.rows.length;
  const avgScore =
    totalStudents > 0
      ? Math.round(job.rows.reduce((acc, r) => acc + r.finalScore, 0) / totalStudents)
      : 0;
  const passedCount = job.rows.filter((r) => r.isPassed).length;
  const passPct = totalStudents > 0 ? Math.round((passedCount / totalStudents) * 100) : 0;

  return (
    <div className="hidden print:block">
      <A4DocumentSheet
        schoolSettings={schoolSettings}
        documentTitle="DAFTAR REKAPITULASI NILAI HASIL BELAJAR (LEGER)"
        documentNumber={`421.9/LGR/PKBM-AK/${job.semester === 'Ganjil' ? 'I' : 'II'}/2026`}
        city={job.city}
        showTeacherSignature
        teacherLabel="Guru / Tutor Pengampu"
        teacherName={job.teacherName}
        teacherNip={job.teacherNip}
      >
        <div className="space-y-4 text-black text-[10.5pt] leading-[1.4]">
          <div className="grid grid-cols-2 gap-x-6 gap-y-1 border border-black p-2.5 text-[10pt]">
            <div className="flex justify-between gap-2 border-b border-dotted border-black/40 pb-0.5">
              <span>Rombel / Kelas</span>
              <strong className="text-right">{job.className}</strong>
            </div>
            <div className="flex justify-between gap-2 border-b border-dotted border-black/40 pb-0.5">
              <span>Program</span>
              <strong className="text-right">{job.paket}</strong>
            </div>
            <div className="flex justify-between gap-2 border-b border-dotted border-black/40 pb-0.5">
              <span>Mata Pelajaran</span>
              <strong className="text-right">{job.subjectName}</strong>
            </div>
            <div className="flex justify-between gap-2 border-b border-dotted border-black/40 pb-0.5">
              <span>KKTP / KKM</span>
              <strong className="text-right">{job.kkm}</strong>
            </div>
            <div className="flex justify-between gap-2">
              <span>Semester / TA</span>
              <strong className="text-right">
                {job.semester} · {schoolSettings.academicYear}
              </strong>
            </div>
            <div className="flex justify-between gap-2">
              <span>Guru / Tutor</span>
              <strong className="text-right">{job.teacherName}</strong>
            </div>
            <div className="col-span-2 pt-1 text-[9.5pt] border-t border-dotted border-black/40">
              <strong>Bobot Penilaian:</strong> {job.weightsLabel}
            </div>
          </div>

          <table className="w-full border-collapse border border-black text-[9.5pt] leading-[1.3]">
            <thead>
              <tr className="bg-slate-100 text-black">
                <th className="border border-black px-1.5 py-1 text-center w-7">No</th>
                <th className="border border-black px-1.5 py-1 text-center w-20">NIS</th>
                <th className="border border-black px-2 py-1 text-left">Nama Warga Belajar</th>
                <th className="border border-black px-1 py-1 text-center w-10">Tgs</th>
                <th className="border border-black px-1 py-1 text-center w-10">UH</th>
                <th className="border border-black px-1 py-1 text-center w-10">ASTS</th>
                <th className="border border-black px-1 py-1 text-center w-10">ASAT</th>
                <th className="border border-black px-1 py-1 text-center w-10">Prk</th>
                <th className="border border-black px-1 py-1 text-center w-10">Skp</th>
                <th className="border border-black px-1.5 py-1 text-center w-12">Akhir</th>
                <th className="border border-black px-1 py-1 text-center w-10">Pred</th>
                <th className="border border-black px-1.5 py-1 text-center w-16">Ket.</th>
              </tr>
            </thead>
            <tbody>
              {job.rows.map((r, idx) => (
                <tr key={`${r.nis}-${idx}`}>
                  <td className="border border-black px-1.5 py-1 text-center">{idx + 1}</td>
                  <td className="border border-black px-1.5 py-1 text-center">{r.nis || '-'}</td>
                  <td className="border border-black px-2 py-1">{r.studentName}</td>
                  <td className="border border-black px-1 py-1 text-center">{r.tugas}</td>
                  <td className="border border-black px-1 py-1 text-center">{r.uh}</td>
                  <td className="border border-black px-1 py-1 text-center">{r.asts}</td>
                  <td className="border border-black px-1 py-1 text-center">{r.asat}</td>
                  <td className="border border-black px-1 py-1 text-center">{r.praktik}</td>
                  <td className="border border-black px-1 py-1 text-center">{r.sikap}</td>
                  <td className="border border-black px-1.5 py-1 text-center font-bold">
                    {r.finalScore}
                  </td>
                  <td className="border border-black px-1 py-1 text-center font-bold">
                    {r.predicate}
                  </td>
                  <td className="border border-black px-1.5 py-1 text-center">
                    {r.isPassed ? 'Tuntas' : 'Remedial'}
                  </td>
                </tr>
              ))}
              <tr className="bg-slate-100 font-bold">
                <td colSpan={9} className="border border-black px-2 py-1.5 text-right">
                  Rata-Rata Kelas ({totalStudents} Siswa) · Ketuntasan KKTP: {passedCount}/
                  {totalStudents} ({passPct}%)
                </td>
                <td className="border border-black px-1.5 py-1.5 text-center">{avgScore}</td>
                <td colSpan={2} className="border border-black px-1.5 py-1.5 text-center">
                  {passPct}%
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </A4DocumentSheet>
    </div>
  );
};

interface PenilaianExportModalProps {
  open: boolean;
  onClose: () => void;
  defaultClassId: string;
  defaultStudentId: string;
  semester: 'Ganjil' | 'Genap';
  onChangeSemester: (sem: 'Ganjil' | 'Genap') => void;
  onTriggerPrintJob: (job: PenilaianPrintJob) => void;
  onOpenStudentRaporPrint: (studentId: string) => void;
}

type ExportDocMode = 'class-summary' | 'class-ledger' | 'class-rapor' | 'single-rapor';

export const PenilaianExportModal: React.FC<PenilaianExportModalProps> = ({
  open,
  onClose,
  defaultClassId,
  defaultStudentId,
  semester,
  onChangeSemester,
  onTriggerPrintJob,
  onOpenStudentRaporPrint,
}) => {
  const {
    schoolSettings,
    classes,
    students,
    teachers,
    subjects,
    assignments,
    gradeRecords,
    gradeWeights,
    attendanceSessions,
  } = useData();
  const { showToast } = useToast();

  const [docMode, setDocMode] = useState<ExportDocMode>('class-rapor');
  const [classId, setClassId] = useState<string>(defaultClassId || classes[0]?.id || '');
  const [studentId, setStudentId] = useState<string>(defaultStudentId || students[0]?.id || '');
  const [city, setCity] = useState<string>(() => extractCityFromAddress(schoolSettings.address));
  const [exporting, setExporting] = useState(false);

  const activeStudents = useMemo(
    () =>
      students
        .filter((s) => s.status === 'Aktif')
        .sort((a, b) => a.fullName.localeCompare(b.fullName, 'id')),
    [students]
  );

  const selectedClass = useMemo(
    () => classes.find((c) => c.id === classId) || classes[0] || null,
    [classes, classId]
  );

  const classSubjects = useMemo(() => {
    if (!selectedClass) return subjects.filter((s) => s.status === 'Aktif');
    const matched = subjects.filter(
      (s) => s.paket === selectedClass.paket && s.status === 'Aktif'
    );
    return matched.length > 0 ? matched : subjects.filter((s) => s.status === 'Aktif');
  }, [subjects, selectedClass]);

  const [subjectId, setSubjectId] = useState<string>(() => classSubjects[0]?.id || '');

  const selectedSubject = useMemo(
    () => classSubjects.find((s) => s.id === subjectId) || classSubjects[0] || null,
    [classSubjects, subjectId]
  );

  const selectedStudent = useMemo(
    () => activeStudents.find((s) => s.id === studentId) || activeStudents[0] || null,
    [activeStudents, studentId]
  );

  const studentsInSelectedClass = useMemo(() => {
    if (!selectedClass) return [];
    return activeStudents.filter((s) => s.classId === selectedClass.id);
  }, [activeStudents, selectedClass]);

  const ledgerPreviewStats = useMemo(() => {
    if (!selectedClass || !selectedSubject) {
      return { total: 0, passed: 0, average: 0 };
    }
    const { rows } = buildClassLedgerData({
      classroom: selectedClass,
      subject: selectedSubject,
      semester,
      students,
      gradeRecords,
      gradeWeights,
      assignments,
      teachers,
    });
    const total = rows.length;
    const passed = rows.filter((r) => r.isPassed).length;
    const average =
      total > 0 ? Math.round(rows.reduce((acc, r) => acc + r.finalScore, 0) / total) : 0;
    return { total, passed, average };
  }, [
    selectedClass,
    selectedSubject,
    semester,
    students,
    gradeRecords,
    gradeWeights,
    assignments,
    teachers,
  ]);

  if (!open) return null;

  const handleExportPdf = async () => {
    setExporting(true);
    try {
      if (docMode === 'single-rapor') {
        if (!selectedStudent) {
          throw new Error('Pilih warga belajar terlebih dahulu.');
        }
        const params = buildStudentRaporPdfParams({
          student: selectedStudent,
          semester,
          city: city.trim() || 'Cianjur',
          schoolSettings,
          classes,
          teachers,
          subjects,
          gradeRecords,
          attendanceSessions,
        });
        const fileName = await generateRaporPdf(params);
        showToast('Rapor PDF (A4) berhasil diunduh', 'success', fileName);
      } else if (docMode === 'class-rapor') {
        if (!selectedClass || studentsInSelectedClass.length === 0) {
          throw new Error('Belum ada warga belajar aktif pada kelas yang dipilih.');
        }
        const items = studentsInSelectedClass.map((st) =>
          buildStudentRaporPdfParams({
            student: st,
            semester,
            city: city.trim() || 'Cianjur',
            schoolSettings,
            classes,
            teachers,
            subjects,
            gradeRecords,
            attendanceSessions,
          })
        );
        const fileName = await generateBatchClassRaporPdf({
          schoolSettings,
          className: selectedClass.name,
          semester,
          city: city.trim() || 'Cianjur',
          items,
        });
        showToast(
          `Rapor PDF 1 Kelas (${items.length} siswa) berhasil diunduh`,
          'success',
          fileName
        );
      } else if (docMode === 'class-summary') {
        if (!selectedClass || studentsInSelectedClass.length === 0) {
          throw new Error('Belum ada warga belajar aktif pada kelas yang dipilih.');
        }
        const homeroomTeacher =
          teachers.find(
            (t) =>
              t.id === selectedClass.homeroomTeacherId ||
              t.fullName === selectedClass.homeroomTeacherName
          ) || null;
        const fileName = await generateClassAllSubjectsReportPdf({
          schoolSettings,
          classroom: selectedClass,
          semester,
          students,
          subjects,
          gradeRecords,
          homeroomTeacherName:
            selectedClass.homeroomTeacherName || homeroomTeacher?.fullName || 'Wali Kelas',
          homeroomTeacherNip: homeroomTeacher?.nip || '',
          city: city.trim() || 'Cianjur',
        });
        showToast(
          `Laporan Nilai Lengkap ${selectedClass.name} (PDF) berhasil diunduh`,
          'success',
          fileName
        );
      } else {
        if (!selectedClass || !selectedSubject) {
          throw new Error('Pilih kelas dan mata pelajaran terlebih dahulu.');
        }
        const ledger = buildClassLedgerData({
          classroom: selectedClass,
          subject: selectedSubject,
          semester,
          students,
          gradeRecords,
          gradeWeights,
          assignments,
          teachers,
        });
        if (ledger.rows.length === 0) {
          throw new Error('Belum ada warga belajar aktif pada kelas ini.');
        }
        const fileName = await generateClassGradeLedgerPdf({
          schoolSettings,
          className: selectedClass.name,
          paket: selectedClass.paket,
          subjectName: selectedSubject.name,
          kkm: ledger.kkm,
          semester,
          teacherName: ledger.teacherName,
          teacherNip: ledger.teacherNip,
          city: city.trim() || 'Cianjur',
          weightsLabel: ledger.weightsLabel,
          rows: ledger.rows,
        });
        showToast('Leger / Rekap Nilai PDF (A4) berhasil diunduh', 'success', fileName);
      }
      onClose();
    } catch (err) {
      showToast(
        'Gagal mengekspor PDF A4',
        'error',
        err instanceof Error ? err.message : 'Silakan coba kembali.'
      );
    } finally {
      setExporting(false);
    }
  };

  const handlePrintA4 = () => {
    if (docMode === 'single-rapor') {
      if (!selectedStudent) {
        showToast('Pilih warga belajar terlebih dahulu', 'warning');
        return;
      }
      onClose();
      onOpenStudentRaporPrint(selectedStudent.id);
      return;
    }

    if (docMode === 'class-rapor') {
      if (!selectedClass || studentsInSelectedClass.length === 0) {
        showToast('Belum ada warga belajar aktif pada kelas ini', 'warning');
        return;
      }
      const items = studentsInSelectedClass.map((st) =>
        buildStudentRaporPdfParams({
          student: st,
          semester,
          city: city.trim() || 'Cianjur',
          schoolSettings,
          classes,
          teachers,
          subjects,
          gradeRecords,
          attendanceSessions,
        })
      );
      onClose();
      onTriggerPrintJob({
        kind: 'class-rapor',
        className: selectedClass.name,
        semester,
        city: city.trim() || 'Cianjur',
        items,
      });
      return;
    }

    if (docMode === 'class-summary') {
      void handleExportPdf();
      return;
    }

    if (!selectedClass || !selectedSubject) {
      showToast('Pilih kelas dan mata pelajaran terlebih dahulu', 'warning');
      return;
    }
    const ledger = buildClassLedgerData({
      classroom: selectedClass,
      subject: selectedSubject,
      semester,
      students,
      gradeRecords,
      gradeWeights,
      assignments,
      teachers,
    });
    if (ledger.rows.length === 0) {
      showToast('Belum ada warga belajar aktif pada kelas ini', 'warning');
      return;
    }
    onClose();
    onTriggerPrintJob({
      kind: 'ledger',
      className: selectedClass.name,
      paket: selectedClass.paket,
      subjectName: selectedSubject.name,
      kkm: ledger.kkm,
      semester,
      teacherName: ledger.teacherName,
      teacherNip: ledger.teacherNip,
      city: city.trim() || 'Cianjur',
      weightsLabel: ledger.weightsLabel,
      rows: ledger.rows,
    });
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="penilaian-export-modal-title"
    >
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div>
            <h3
              id="penilaian-export-modal-title"
              className="font-display font-bold text-base sm:text-lg text-slate-900 dark:text-white"
            >
              Cetak &amp; Ekspor Hasil Belajar (Format A4)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Dokumen standar A4 portrait (210 × 297 mm) lengkap dengan kop surat dan tanda tangan resmi PKBM.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog cetak dan ekspor"
            className="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white inline-flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5">
          {/* Document Mode Selector */}
          <div className="space-y-1.5">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Pilih Jenis Dokumen A4
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setDocMode('class-summary')}
                className={`min-h-[40px] px-3 py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                  docMode === 'class-summary'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Table2 className="w-3.5 h-3.5 shrink-0" />
                <span>Laporan Nilai 1 Kelas</span>
              </button>
              <button
                type="button"
                onClick={() => setDocMode('class-ledger')}
                className={`min-h-[40px] px-3 py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                  docMode === 'class-ledger'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                <span>Leger per Mapel</span>
              </button>
              <button
                type="button"
                onClick={() => setDocMode('class-rapor')}
                className={`min-h-[40px] px-3 py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                  docMode === 'class-rapor'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Users className="w-3.5 h-3.5 shrink-0" />
                <span>Rapor 1 Kelas</span>
              </button>
              <button
                type="button"
                onClick={() => setDocMode('single-rapor')}
                className={`min-h-[40px] px-3 py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                  docMode === 'single-rapor'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <FileText className="w-3.5 h-3.5 shrink-0" />
                <span>Rapor Individu</span>
              </button>
            </div>
          </div>

          {/* Dynamic Scope Inputs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {docMode === 'single-rapor' ? (
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Warga Belajar
                </label>
                <select
                  value={selectedStudent?.id || ''}
                  onChange={(e) => setStudentId(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                >
                  {activeStudents.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.nis} — {st.fullName} ({st.className})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className={docMode === 'class-ledger' ? '' : 'sm:col-span-2'}>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Rombongan Belajar / Kelas
                </label>
                <select
                  value={selectedClass?.id || ''}
                  onChange={(e) => setClassId(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                >
                  {classes.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.name} ({cls.paket})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {docMode === 'class-ledger' && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Mata Pelajaran
                </label>
                <select
                  value={selectedSubject?.id || ''}
                  onChange={(e) => setSubjectId(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                >
                  {classSubjects.map((sub) => (
                    <option key={sub.id} value={sub.id}>
                      {sub.name} (KKTP {sub.kkm})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Semester
              </label>
              <select
                value={semester}
                onChange={(e) => onChangeSemester(e.target.value as 'Ganjil' | 'Genap')}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
              >
                <option value="Ganjil">Ganjil</option>
                <option value="Genap">Genap</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Kota Penerbitan
              </label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Cianjur"
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
              />
            </div>
          </div>

          {/* Quiet Summary Strip */}
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 px-4 py-3 text-xs text-slate-600 dark:text-slate-300 space-y-1">
            <div className="font-semibold text-slate-800 dark:text-slate-100">
              Ringkasan Dokumen A4
            </div>
            {docMode === 'class-summary' && (
              <p className="tabular-nums">
                {selectedClass?.name || '-'} · {studentsInSelectedClass.length} warga belajar aktif ·{' '}
                {classSubjects.length} mata pelajaran · Format A4 Landscape (lengkap dengan rata-rata, peringkat, dan status ketuntasan KKTP untuk dibagikan ke orang tua / admin).
              </p>
            )}
            {docMode === 'class-rapor' && (
              <p className="tabular-nums">
                {selectedClass?.name || '-'} · {studentsInSelectedClass.length} warga belajar aktif ·
                Semester {semester} TA {schoolSettings.academicYear} · Setiap siswa dipisahkan otomatis pada halaman A4 baru.
              </p>
            )}
            {docMode === 'single-rapor' && (
              <p className="tabular-nums">
                {selectedStudent?.fullName || '-'} (NIS {selectedStudent?.nis || '-'}) ·{' '}
                {selectedStudent?.className || '-'} · Semester {semester} TA{' '}
                {schoolSettings.academicYear}.
              </p>
            )}
            {docMode === 'class-ledger' && (
              <p className="tabular-nums">
                {selectedClass?.name || '-'} · {selectedSubject?.name || '-'} ·{' '}
                {ledgerPreviewStats.total} siswa · Rata-rata {ledgerPreviewStats.average} · Tuntas{' '}
                {ledgerPreviewStats.passed}/{ledgerPreviewStats.total}.
              </p>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={handlePrintA4}
            disabled={exporting}
            className="min-h-[40px] px-4 py-2 rounded-xl border border-emerald-700/30 dark:border-emerald-500/40 bg-white dark:bg-slate-800 text-xs sm:text-sm font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Printer className="w-4 h-4 shrink-0" />
            <span>Cetak A4</span>
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={exporting}
            className="min-h-[40px] px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap shadow-sm"
          >
            {exporting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>Menyusun PDF A4...</span>
              </>
            ) : (
              <>
                <Download className="w-4 h-4 shrink-0" />
                <span>Ekspor PDF A4</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
