import { jsPDF } from 'jspdf';
import autoTable, { RowInput } from 'jspdf-autotable';
import {
  Classroom,
  ExamType,
  GradeRecord,
  SchoolSettings,
  Student,
  Subject,
} from '../types/siakad';
import {
  addPageNumbersFooter,
  drawOfficialSignatureBlock,
  drawPkbmDocumentTitle,
  drawPkbmKopSuratHeader,
  extractCityFromAddress,
  inferInstitutionIdFromSchool,
  loadPkbmPdfAssets,
} from './pdfKopSuratUtils';

type JsPdfWithAutoTable = jsPDF & {
  lastAutoTable?: {
    finalY: number;
  };
};

function sanitizeFileSlug(raw: string): string {
  return (raw || 'Laporan')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

function getInstitutionDocCode(schoolSettings: SchoolSettings): string {
  return inferInstitutionIdFromSchool(schoolSettings) === 'an_naila' ? 'PKBM-AN' : 'PKBM-AK';
}

function abbreviateSubjectName(subject: Subject): string {
  if (subject.code && subject.code.trim().length <= 6) {
    return subject.code.trim().toUpperCase();
  }
  const words = subject.name
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 1) return words[0].slice(0, 5).toUpperCase();
  return words
    .map((w) => w[0])
    .join('')
    .slice(0, 5)
    .toUpperCase();
}

// =====================================================================
// 1. LAPORAN NILAI UJIAN & ULANGAN SISWA PER KELAS A4 (PDF)
//    Digunakan di Dashboard Guru/Admin & Tab Hasil Ujian Online
// =====================================================================
export interface TeacherExamScorePdfRow {
  studentNis: string;
  studentName: string;
  className: string;
  classShortName: string;
  paket: string;
  examType: ExamType | null;
  examTitle: string;
  mapel: string;
  authorName: string;
  autoScore: number | null;
  essayScore: number | null;
  maxScore: number | null;
  finalScore: number | null;
  status: 'Selesai Dinilai' | 'Menunggu Nilai Uraian' | 'Belum Mengerjakan';
  submittedAt: string | null;
}

export interface GenerateTeacherExamScoresPdfParams {
  schoolSettings: SchoolSettings;
  classLabel: string;
  programLabel: string;
  examTypeLabel: string;
  examScopeLabel: string;
  teacherName: string;
  teacherNip?: string;
  teacherLabel?: string;
  rows: TeacherExamScorePdfRow[];
  metrics: {
    totalStudents: number;
    submittedStudents: number;
    gradedCount: number;
    pendingEssayCount: number;
    avgScore: number;
    passedCount: number;
  };
}

export async function generateTeacherExamScoresPdf({
  schoolSettings,
  classLabel,
  programLabel,
  examTypeLabel,
  examScopeLabel,
  teacherName,
  teacherNip = '',
  teacherLabel = 'Guru / Tutor Pelaksana',
  rows,
  metrics,
}: GenerateTeacherExamScoresPdfParams): Promise<string> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  }) as JsPdfWithAutoTable;

  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;
  const assets = await loadPkbmPdfAssets(schoolSettings);
  const instCode = getInstitutionDocCode(schoolSettings);
  const yearNow = new Date().getFullYear();

  let cursorY = drawPkbmKopSuratHeader(doc, schoolSettings, assets, { marginX });
  cursorY = drawPkbmDocumentTitle(doc, 'LAPORAN NILAI UJIAN & ULANGAN SISWA PER KELAS', {
    startY: cursorY,
    documentNumber: `421.9/NIL-UJN/${instCode}/${schoolSettings.semester === 'Ganjil' ? 'I' : 'II'}/${yearNow}`,
    subtitle: `${classLabel} · ${programLabel} · Tahun Ajaran ${schoolSettings.academicYear} (Semester ${schoolSettings.semester})`,
    marginX,
  });

  // Kotak Metadata Laporan
  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'times',
      fontSize: 9.5,
      textColor: [0, 0, 0],
      lineColor: [71, 85, 105],
      lineWidth: 0.25,
      cellPadding: 2,
    },
    columnStyles: {
      0: { cellWidth: 32, fillColor: [248, 250, 252] },
      1: { cellWidth: 59, fontStyle: 'bold' },
      2: { cellWidth: 32, fillColor: [248, 250, 252] },
      3: { cellWidth: contentWidth - 123, fontStyle: 'bold' },
    },
    body: [
      ['Kelas / Rombel', classLabel, 'Jenis Penilaian', examTypeLabel],
      ['Program / Paket', programLabel, 'Semester / TA', `${schoolSettings.semester} · ${schoolSettings.academicYear}`],
      ['Guru Pelaksana', teacherName || '-', 'Cakupan Naskah', examScopeLabel],
    ],
  });

  cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 22) + 4;

  // Ringkasan KPI Kelas
  const participationPct =
    metrics.totalStudents > 0
      ? Math.round((metrics.submittedStudents / metrics.totalStudents) * 100)
      : 0;
  const passPct =
    metrics.gradedCount > 0 ? Math.round((metrics.passedCount / metrics.gradedCount) * 100) : 0;

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'times',
      fontSize: 9,
      textColor: [15, 23, 42],
      lineColor: [148, 163, 184],
      lineWidth: 0.25,
      cellPadding: 2,
      halign: 'center',
    },
    headStyles: {
      fillColor: [6, 95, 70],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    head: [
      [
        'Jumlah Siswa',
        'Sudah Mengerjakan',
        'Rata-Rata Nilai',
        'Tuntas (Nilai >= 75)',
        'Menunggu Uraian',
      ],
    ],
    body: [
      [
        `${metrics.totalStudents} Warga Belajar`,
        `${metrics.submittedStudents}/${metrics.totalStudents} (${participationPct}%)`,
        metrics.gradedCount > 0 ? `${metrics.avgScore}` : '-',
        `${metrics.passedCount}/${metrics.gradedCount} (${passPct}%)`,
        `${metrics.pendingEssayCount} Lembar`,
      ],
    ],
  });

  cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 18) + 5;

  // Tabel Daftar Nilai Siswa Per Kelas
  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'times',
      fontSize: 8.8,
      textColor: [15, 23, 42],
      lineColor: [100, 116, 139],
      lineWidth: 0.22,
      cellPadding: 1.9,
      valign: 'middle',
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      halign: 'center',
    },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 20, halign: 'center' },
      2: { cellWidth: 38, fontStyle: 'bold' },
      3: { cellWidth: 22, halign: 'center' },
      4: { cellWidth: contentWidth - 135 },
      5: { cellWidth: 16, halign: 'center' },
      6: { cellWidth: 14, halign: 'center', fontStyle: 'bold' },
      7: { cellWidth: 17, halign: 'center' },
    },
    head: [
      [
        'No',
        'NIS',
        'Nama Warga Belajar',
        'Kelas',
        'Ujian / Ulangan & Mapel',
        'Obj/Ur.',
        'Nilai',
        'Status',
      ],
    ],
    body:
      rows.length > 0
        ? [
            ...rows.map((r, idx) => {
              const isGraded = r.status === 'Selesai Dinilai' && r.finalScore !== null;
              const isWaiting = r.status === 'Menunggu Nilai Uraian';
              const isPassed = isGraded && (r.finalScore ?? 0) >= 75;

              const examDesc = [
                r.examType ? `[${r.examType}] ${r.examTitle}` : r.examTitle,
                r.mapel && r.mapel !== '-' ? r.mapel : '',
              ]
                .filter(Boolean)
                .join('\n');

              const objEssayStr =
                r.autoScore !== null ? `${r.autoScore} / ${r.essayScore ?? 0}` : '-';

              const scoreCell = isGraded
                ? {
                    content: String(r.finalScore),
                    styles: isPassed
                      ? {
                          fontStyle: 'bold' as const,
                          textColor: [6, 95, 70] as [number, number, number],
                        }
                      : {
                          fontStyle: 'bold' as const,
                          textColor: [185, 28, 28] as [number, number, number],
                          fillColor: [254, 242, 242] as [number, number, number],
                        },
                  }
                : isWaiting
                  ? {
                      content: `Obj ${r.autoScore ?? 0}`,
                      styles: {
                        fontStyle: 'bold' as const,
                        textColor: [180, 83, 9] as [number, number, number],
                      },
                    }
                  : {
                      content: '-',
                      styles: { textColor: [148, 163, 184] as [number, number, number] },
                    };

              const statusCell = isGraded
                ? {
                    content: isPassed ? 'Tuntas' : 'Remedial',
                    styles: isPassed
                      ? {
                          fontStyle: 'bold' as const,
                          textColor: [6, 95, 70] as [number, number, number],
                        }
                      : {
                          fontStyle: 'bold' as const,
                          textColor: [185, 28, 28] as [number, number, number],
                          fillColor: [254, 242, 242] as [number, number, number],
                        },
                  }
                : isWaiting
                  ? {
                      content: 'Tunggu Uraian',
                      styles: {
                        textColor: [180, 83, 9] as [number, number, number],
                        fillColor: [255, 251, 235] as [number, number, number],
                      },
                    }
                  : {
                      content: 'Belum',
                      styles: { textColor: [100, 116, 139] as [number, number, number] },
                    };

              return [
                String(idx + 1),
                r.studentNis || '-',
                r.studentName,
                `${r.classShortName}\n(${r.paket})`,
                examDesc,
                objEssayStr,
                scoreCell,
                statusCell,
              ];
            }),
            [
              {
                content: `Rata-Rata Nilai Terkoreksi (${metrics.gradedCount} lembar) · Ketuntasan >= 75: ${metrics.passedCount}/${metrics.gradedCount} (${passPct}%)`,
                colSpan: 6,
                styles: { halign: 'right', fontStyle: 'bold', fillColor: [241, 245, 249] },
              },
              {
                content: metrics.gradedCount > 0 ? String(metrics.avgScore) : '-',
                styles: { halign: 'center', fontStyle: 'bold', fillColor: [241, 245, 249] },
              },
              {
                content: `${passPct}%`,
                styles: { halign: 'center', fontStyle: 'bold', fillColor: [241, 245, 249] },
              },
            ],
          ]
        : [['-', '-', 'Belum ada data warga belajar / nilai ujian pada filter ini.', '-', '-', '-', '-', '-']],
  });

  cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 45) + 5;

  doc.setFont('times', 'italic');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  const note =
    'Catatan: Kolom Obj/Ur. menampilkan perolehan skor soal objektif / skor uraian. Batas ketuntasan minimal ujian ditetapkan >= 75. Dokumen ini dapat dibagikan kepada Orang Tua/Wali Warga Belajar dan Admin Akademik.';
  const noteLines = doc.splitTextToSize(note, contentWidth);
  doc.text(noteLines, marginX, cursorY);
  cursorY += noteLines.length * 4 + 5;

  drawOfficialSignatureBlock(doc, schoolSettings, assets, {
    startY: cursorY,
    marginX,
    showTeacherSignature: true,
    teacherLabel,
    teacherName: teacherName || 'Guru / Tutor PKBM',
    teacherNip,
    city: extractCityFromAddress(schoolSettings.address),
  });

  addPageNumbersFooter(
    doc,
    `${schoolSettings.schoolName || 'PKBM ANNUR KARISMA'} · Laporan Nilai Ujian ${classLabel} · Semester ${schoolSettings.semester} TA ${schoolSettings.academicYear}`,
    marginX
  );

  const safeYear = (schoolSettings.academicYear || '2026-2027').replace(/[/\\]/g, '-');
  const fileName = `Laporan_Nilai_Ujian_${sanitizeFileSlug(classLabel)}_${sanitizeFileSlug(examTypeLabel)}_${safeYear}.pdf`;
  doc.save(fileName);
  return fileName;
}

// =====================================================================
// 2. LAPORAN REKAP NILAI LENGKAP 1 KELAS (SEMUA MAPEL) — A4 LANDSCAPE PDF
//    Cocok dibagikan ke Orang Tua / Wali & Admin Akademik PKBM
// =====================================================================
export interface GenerateClassAllSubjectsReportPdfParams {
  schoolSettings: SchoolSettings;
  classroom: Classroom;
  semester: 'Ganjil' | 'Genap';
  students: Student[];
  subjects: Subject[];
  gradeRecords: GradeRecord[];
  homeroomTeacherName: string;
  homeroomTeacherNip?: string;
  city?: string;
}

export async function generateClassAllSubjectsReportPdf({
  schoolSettings,
  classroom,
  semester,
  students,
  subjects,
  gradeRecords,
  homeroomTeacherName,
  homeroomTeacherNip = '',
  city,
}: GenerateClassAllSubjectsReportPdfParams): Promise<string> {
  const activeStudents = students
    .filter((s) => s.classId === classroom.id && s.status === 'Aktif')
    .sort((a, b) => a.fullName.localeCompare(b.fullName, 'id'));

  if (activeStudents.length === 0) {
    throw new Error('Belum ada warga belajar aktif pada kelas yang dipilih.');
  }

  const classSubjects = subjects.filter(
    (s) => s.status === 'Aktif' && s.paket === classroom.paket
  );
  const effectiveSubjects =
    classSubjects.length > 0 ? classSubjects : subjects.filter((s) => s.status === 'Aktif');

  // Limit columns gracefully if there are many subjects (still keeps all up to 12 cleanly on A4 landscape)
  const displaySubjects = effectiveSubjects.slice(0, 12);

  // Compute per-student scores and ranks
  interface ComputedStudentSummary {
    student: Student;
    scores: Array<{ subject: Subject; score: number | null; isPassed: boolean }>;
    totalScore: number;
    gradedSubjects: number;
    average: number;
    passedSubjects: number;
    rank: number;
  }

  const computedList: ComputedStudentSummary[] = activeStudents.map((st) => {
    const scores = displaySubjects.map((sub) => {
      const rec = gradeRecords.find(
        (g) =>
          (g.studentId === st.id ||
            g.studentNis === st.nis ||
            (Boolean(st.ownerUid) && g.studentUid === st.ownerUid)) &&
          g.subjectId === sub.id &&
          g.semester === semester
      );
      if (!rec) {
        return { subject: sub, score: null, isPassed: false };
      }
      return {
        subject: sub,
        score: rec.finalScore,
        isPassed: rec.isPassed ?? rec.finalScore >= (rec.kkm ?? sub.kkm ?? 75),
      };
    });

    const graded = scores.filter((s) => s.score !== null);
    const totalScore = graded.reduce((acc, s) => acc + (s.score || 0), 0);
    const average =
      graded.length > 0 ? Math.round((totalScore / graded.length) * 10) / 10 : 0;
    const passedSubjects = graded.filter((s) => s.isPassed).length;

    return {
      student: st,
      scores,
      totalScore,
      gradedSubjects: graded.length,
      average,
      passedSubjects,
      rank: 0,
    };
  });

  // Assign ranking based on average score (descending)
  const rankedOrder = [...computedList].sort((a, b) => {
    if (b.average !== a.average) return b.average - a.average;
    return b.totalScore - a.totalScore;
  });
  rankedOrder.forEach((item, idx) => {
    item.rank = item.gradedSubjects > 0 ? idx + 1 : 0;
  });

  // Subject averages & overall class stats
  const subjectAverages = displaySubjects.map((sub, sIdx) => {
    const valid = computedList
      .map((c) => c.scores[sIdx]?.score)
      .filter((v): v is number => typeof v === 'number');
    if (valid.length === 0) return '-';
    return String(Math.round((valid.reduce((a, b) => a + b, 0) / valid.length) * 10) / 10);
  });

  const studentsWithGrades = computedList.filter((c) => c.gradedSubjects > 0);
  const classAverage =
    studentsWithGrades.length > 0
      ? Math.round(
          (studentsWithGrades.reduce((acc, c) => acc + c.average, 0) / studentsWithGrades.length) *
            10
        ) / 10
      : 0;
  const highestAverage =
    studentsWithGrades.length > 0
      ? Math.max(...studentsWithGrades.map((c) => c.average))
      : 0;
  const lowestAverage =
    studentsWithGrades.length > 0
      ? Math.min(...studentsWithGrades.map((c) => c.average))
      : 0;
  const fullyPassedCount = studentsWithGrades.filter(
    (c) => c.passedSubjects === c.gradedSubjects
  ).length;
  const fullPassPct =
    studentsWithGrades.length > 0
      ? Math.round((fullyPassedCount / studentsWithGrades.length) * 100)
      : 0;

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  }) as JsPdfWithAutoTable;

  const pageWidth = doc.internal.pageSize.getWidth(); // 297mm
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2; // 269mm
  const assets = await loadPkbmPdfAssets(schoolSettings);
  const instCode = getInstitutionDocCode(schoolSettings);
  const yearNow = new Date().getFullYear();

  let cursorY = drawPkbmKopSuratHeader(doc, schoolSettings, assets, { marginX, topY: 10 });
  cursorY = drawPkbmDocumentTitle(
    doc,
    'LAPORAN REKAPITULASI NILAI HASIL BELAJAR PER KELAS (SEMUA MATA PELAJARAN)',
    {
      startY: cursorY,
      documentNumber: `421.9/REK-NIL/${instCode}/${semester === 'Ganjil' ? 'I' : 'II'}/${yearNow}`,
      marginX,
    }
  );

  // Metadata + Class Stats Strip
  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'times',
      fontSize: 9.2,
      textColor: [0, 0, 0],
      lineColor: [71, 85, 105],
      lineWidth: 0.25,
      cellPadding: 1.8,
    },
    columnStyles: {
      0: { cellWidth: 30, fillColor: [248, 250, 252] },
      1: { cellWidth: 62, fontStyle: 'bold' },
      2: { cellWidth: 32, fillColor: [248, 250, 252] },
      3: { cellWidth: 55, fontStyle: 'bold' },
      4: { cellWidth: 34, fillColor: [248, 250, 252] },
      5: { cellWidth: contentWidth - 213, fontStyle: 'bold' },
    },
    body: [
      [
        'Kelas / Rombel',
        classroom.name,
        'Program Kesetaraan',
        classroom.paket,
        'Jumlah Siswa Aktif',
        `${activeStudents.length} Warga Belajar`,
      ],
      [
        'Wali Kelas',
        homeroomTeacherName || '-',
        'Semester / TA',
        `${semester} · ${schoolSettings.academicYear}`,
        'Rata-Rata / Tuntas',
        `${classAverage} (Tertinggi ${highestAverage} · Terendah ${lowestAverage} · Tuntas ${fullPassPct}%)`,
      ],
    ],
  });

  cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 18) + 4;

  // Dynamic column widths for landscape matrix
  const fixedLeftW = 8 + 20 + 46; // No + NIS + Nama = 74mm
  const fixedRightW = 14 + 14 + 12 + 22; // Jml + Rata + Rank + Status = 62mm
  const availSubW = Math.max(40, contentWidth - fixedLeftW - fixedRightW);
  const subColW =
    displaySubjects.length > 0
      ? Math.min(18, Math.floor((availSubW / displaySubjects.length) * 10) / 10)
      : 16;
  const nameColW = Math.max(
    42,
    contentWidth - (8 + 20 + subColW * displaySubjects.length + fixedRightW)
  );

  const columnStyles: Record<number, Record<string, unknown>> = {
    0: { cellWidth: 8, halign: 'center' },
    1: { cellWidth: 20, halign: 'center' },
    2: { cellWidth: nameColW, fontStyle: 'bold' },
  };
  displaySubjects.forEach((_, idx) => {
    columnStyles[3 + idx] = { cellWidth: subColW, halign: 'center' };
  });
  const rightStart = 3 + displaySubjects.length;
  columnStyles[rightStart] = { cellWidth: 14, halign: 'center' };
  columnStyles[rightStart + 1] = { cellWidth: 14, halign: 'center', fontStyle: 'bold' };
  columnStyles[rightStart + 2] = { cellWidth: 12, halign: 'center', fontStyle: 'bold' };
  columnStyles[rightStart + 3] = { cellWidth: 22, halign: 'center' };

  const headers = [
    'No',
    'NIS',
    'Nama Warga Belajar',
    ...displaySubjects.map((sub) => abbreviateSubjectName(sub)),
    'Jml',
    'Rata2',
    'Rank',
    'Ketuntasan',
  ];

  const bodyRows: RowInput[] = computedList.map((item, idx) => {
    const scoreCells = item.scores.map((sc) => {
      if (sc.score === null) {
        return {
          content: '-',
          styles: { textColor: [148, 163, 184] as [number, number, number] },
        };
      }
      if (!sc.isPassed) {
        return {
          content: String(sc.score),
          styles: {
            fontStyle: 'bold' as const,
            textColor: [185, 28, 28] as [number, number, number],
            fillColor: [254, 242, 242] as [number, number, number],
          },
        };
      }
      return String(sc.score);
    });

    const isAllPassed = item.gradedSubjects > 0 && item.passedSubjects === item.gradedSubjects;
    const statusText =
      item.gradedSubjects === 0
        ? 'Belum Dinilai'
        : isAllPassed
          ? `Tuntas (${item.passedSubjects}/${item.gradedSubjects})`
          : `Remedial (${item.gradedSubjects - item.passedSubjects})`;

    return [
      String(idx + 1),
      item.student.nis || '-',
      item.student.fullName,
      ...scoreCells,
      item.gradedSubjects > 0 ? String(item.totalScore) : '-',
      item.gradedSubjects > 0 ? String(item.average) : '-',
      item.rank > 0 ? `#${item.rank}` : '-',
      {
        content: statusText,
        styles:
          item.gradedSubjects === 0
            ? { textColor: [100, 116, 139] as [number, number, number] }
            : isAllPassed
              ? {
                  fontStyle: 'bold' as const,
                  textColor: [6, 95, 70] as [number, number, number],
                }
              : {
                  fontStyle: 'bold' as const,
                  textColor: [185, 28, 28] as [number, number, number],
                  fillColor: [254, 242, 242] as [number, number, number],
                },
      },
    ];
  });

  // Footer Summary Row (Rata-Rata per Mapel)
  bodyRows.push([
    {
      content: 'Rata-Rata Kelas per Mata Pelajaran',
      colSpan: 3,
      styles: { halign: 'right', fontStyle: 'bold', fillColor: [241, 245, 249] },
    },
    ...subjectAverages.map((avg) => ({
      content: avg,
      styles: {
        halign: 'center' as const,
        fontStyle: 'bold' as const,
        fillColor: [241, 245, 249] as [number, number, number],
      },
    })),
    {
      content: '-',
      styles: {
        halign: 'center' as const,
        fontStyle: 'bold' as const,
        fillColor: [241, 245, 249] as [number, number, number],
      },
    },
    {
      content: String(classAverage),
      styles: {
        halign: 'center' as const,
        fontStyle: 'bold' as const,
        fillColor: [241, 245, 249] as [number, number, number],
      },
    },
    {
      content: '-',
      styles: {
        halign: 'center' as const,
        fontStyle: 'bold' as const,
        fillColor: [241, 245, 249] as [number, number, number],
      },
    },
    {
      content: `${fullPassPct}% Tuntas`,
      styles: {
        halign: 'center' as const,
        fontStyle: 'bold' as const,
        fillColor: [241, 245, 249] as [number, number, number],
      },
    },
  ]);

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'times',
      fontSize: 8.5,
      textColor: [15, 23, 42],
      lineColor: [100, 116, 139],
      lineWidth: 0.22,
      cellPadding: 1.7,
      valign: 'middle',
    },
    headStyles: {
      fillColor: [6, 95, 70],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center',
    },
    columnStyles,
    head: [headers],
    body: bodyRows,
  });

  cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 60) + 4;

  // Keterangan Singkatan Mata Pelajaran
  const legendText =
    'Keterangan Mapel: ' +
    displaySubjects
      .map((s) => `${abbreviateSubjectName(s)} = ${s.name} (KKTP ${s.kkm ?? 75})`)
      .join('  |  ');
  doc.setFont('times', 'italic');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  const legendLines = doc.splitTextToSize(legendText, contentWidth);
  doc.text(legendLines, marginX, cursorY);
  cursorY += legendLines.length * 3.6 + 4;

  drawOfficialSignatureBlock(doc, schoolSettings, assets, {
    startY: cursorY,
    marginX,
    showTeacherSignature: true,
    teacherLabel: 'Wali Kelas / Pembimbing',
    teacherName: homeroomTeacherName || 'Wali Kelas',
    teacherNip: homeroomTeacherNip,
    city: city || extractCityFromAddress(schoolSettings.address),
  });

  addPageNumbersFooter(
    doc,
    `${schoolSettings.schoolName || 'PKBM ANNUR KARISMA'} · Laporan Nilai Lengkap ${classroom.name} · Semester ${semester} TA ${schoolSettings.academicYear}`,
    marginX
  );

  const safeYear = (schoolSettings.academicYear || '2026-2027').replace(/[/\\]/g, '-');
  const fileName = `Laporan_Nilai_Kelas_${sanitizeFileSlug(classroom.name)}_${semester}_${safeYear}.pdf`;
  doc.save(fileName);
  return fileName;
}
