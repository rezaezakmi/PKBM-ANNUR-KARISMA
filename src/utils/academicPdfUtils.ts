import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  Classroom,
  GradeRecord,
  KopLineStyle,
  SchoolSettings,
  Student,
  Subject,
  Teacher,
  TeachingAssignment,
} from '../types/siakad';
import { AttendanceRecapRow } from '../components/presensi/AttendancePrintSheet';
import {
  addPageNumbersFooter,
  drawOfficialSignatureBlock,
  drawPkbmDocumentTitle,
  drawPkbmKopSuratHeader,
  inferInstitutionIdFromSchool,
  loadPkbmPdfAssets,
} from './pdfKopSuratUtils';

type JsPdfWithAutoTable = jsPDF & {
  lastAutoTable?: {
    finalY: number;
  };
};

function sanitizeFileSlug(raw: string): string {
  return (raw || 'Dokumen')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

// =====================================================================
// 1. DOKUMEN ADMINISTRASI RESMI (Surat Aktif, Biodata, Daftar Rombel, Surat Tugas)
// =====================================================================
export type AdminPdfTemplateId =
  | 'surat_aktif'
  | 'daftar_rombel'
  | 'surat_tugas'
  | 'biodata_murid'
  | 'lainnya';

export interface GenerateAdminDocumentPdfParams {
  templateId: AdminPdfTemplateId;
  documentTitle: string;
  documentNumber: string;
  city: string;
  dateLabel?: string;
  schoolSettings: SchoolSettings;
  kopLineStyle?: KopLineStyle;
  signatureScale?: number;
  activeStudent?: Student;
  activeClass?: Classroom;
  studentsInActiveClass?: Student[];
  activeTeacher?: Teacher;
  assignmentsForTeacher?: TeachingAssignment[];
  showTeacherSignature?: boolean;
  teacherLabel?: string;
  teacherName?: string;
  teacherNip?: string;
  headmasterTitle?: string;
  headmasterName?: string;
  headmasterNip?: string;
  openingText?: string;
  customBodyText?: string;
  closingText?: string;
  includeStudentData?: boolean;
}

export async function generateAdminDocumentPdf({
  templateId,
  documentTitle,
  documentNumber,
  city,
  dateLabel,
  schoolSettings,
  kopLineStyle = 'classic_double',
  signatureScale = 1.25,
  activeStudent,
  activeClass,
  studentsInActiveClass = [],
  activeTeacher,
  assignmentsForTeacher = [],
  showTeacherSignature = false,
  teacherLabel = 'Wali Kelas / Pembimbing',
  teacherName = '',
  teacherNip = '',
  headmasterTitle,
  headmasterName,
  headmasterNip,
  openingText,
  customBodyText = '',
  closingText,
  includeStudentData = false,
}: GenerateAdminDocumentPdfParams): Promise<string> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  }) as JsPdfWithAutoTable;

  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 20;
  const contentWidth = pageWidth - marginX * 2;
  const assets = await loadPkbmPdfAssets(schoolSettings);

  let cursorY = drawPkbmKopSuratHeader(doc, schoolSettings, assets, { marginX, kopLineStyle });
  cursorY = drawPkbmDocumentTitle(doc, documentTitle, {
    startY: cursorY,
    documentNumber,
    marginX,
  });

  doc.setFont('times', 'normal');
  doc.setFontSize(12);
  doc.setTextColor(0, 0, 0);

  const renderParagraphs = (raw: string, extraBottom = 4) => {
    const paragraphs = raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    doc.setFont('times', 'normal');
    doc.setFontSize(12);
    paragraphs.forEach((para, idx) => {
      const lines = doc.splitTextToSize(`        ${para}`, contentWidth);
      if (cursorY + lines.length * 6 > 258) {
        doc.addPage();
        cursorY = 22;
      }
      doc.text(lines, marginX, cursorY);
      cursorY += lines.length * 6 + (idx === paragraphs.length - 1 ? extraBottom : 3.5);
    });
  };

  if (templateId === 'surat_aktif' && activeStudent) {
    const resolvedOpening =
      openingText?.trim() ||
      `Yang bertanda tangan di bawah ini, Kepala ${schoolSettings.schoolName} (NPSN ${schoolSettings.npsn}), menerangkan dengan sesungguhnya bahwa:`;
    renderParagraphs(resolvedOpening, 3);

    const infoRows: Array<[string, string]> = [
      ['Nama Lengkap', activeStudent.fullName],
      ['NIS / NISN', `${activeStudent.nis} / ${activeStudent.nisn || '-'}`],
      ['Jenis Kelamin', activeStudent.gender === 'L' ? 'Laki-laki' : 'Perempuan'],
      ['Program Kesetaraan', activeStudent.paket],
      ['Kelas / Rombel', activeStudent.className || '-'],
      ['Nama Orang Tua / Wali', activeStudent.guardianName || '-'],
      ['Alamat', activeStudent.address || '-'],
    ];

    autoTable(doc, {
      startY: cursorY,
      margin: { left: marginX + 4, right: marginX },
      theme: 'plain',
      styles: {
        font: 'times',
        fontSize: 12,
        textColor: [0, 0, 0],
        cellPadding: { top: 1.4, bottom: 1.4, left: 1, right: 1 },
        valign: 'top',
      },
      columnStyles: {
        0: { cellWidth: 48 },
        1: { cellWidth: 5, halign: 'center' },
        2: { cellWidth: contentWidth - 57 },
      },
      body: infoRows.map(([label, val], idx) => [
        label,
        ':',
        {
          content: val,
          styles: idx === 0 || idx === 3 ? { fontStyle: 'bold' } : {},
        },
      ]),
    });

    cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 42) + 6;

    const resolvedBody =
      customBodyText?.trim() ||
      `Adalah benar tercatat sebagai Warga Belajar berstatus ${activeStudent.status} pada ${schoolSettings.schoolName} Tahun Ajaran ${schoolSettings.academicYear} Semester ${schoolSettings.semester}.`;
    renderParagraphs(resolvedBody, 4);

    const resolvedClosing =
      closingText?.trim() ||
      'Demikian surat keterangan ini dibuat dengan sebenarnya agar dapat dipergunakan sebagaimana mestinya.';
    renderParagraphs(resolvedClosing, 6);
  } else if (templateId === 'biodata_murid' && activeStudent) {
    const bioSubtitle =
      openingText?.trim() ||
      `Data Pokok Warga Belajar Pendidikan Kesetaraan — Tahun Ajaran ${schoolSettings.academicYear}`;
    doc.setFont('times', 'italic');
    doc.setFontSize(11.5);
    const bioLines = doc.splitTextToSize(bioSubtitle, contentWidth);
    doc.text(bioLines, marginX, cursorY);
    cursorY += bioLines.length * 5.2 + 2;

    const rows: Array<[string, string]> = [
      ['Nomor Induk Siswa (NIS)', activeStudent.nis],
      ['NISN', activeStudent.nisn || '-'],
      ['Nama Lengkap', activeStudent.fullName],
      ['Jenis Kelamin', activeStudent.gender === 'L' ? 'Laki-laki' : 'Perempuan'],
      ['Program Kesetaraan', activeStudent.paket],
      ['Rombongan Belajar', activeStudent.className || '-'],
      ['Email Terdaftar', activeStudent.email || '-'],
      ['Nomor Telepon', activeStudent.phone || '-'],
      ['Alamat Tempat Tinggal', activeStudent.address || '-'],
      ['Nama Orang Tua / Wali', activeStudent.guardianName || '-'],
      ['Status Kepesertaan', activeStudent.status],
    ];

    autoTable(doc, {
      startY: cursorY,
      margin: { left: marginX, right: marginX },
      theme: 'grid',
      styles: {
        font: 'times',
        fontSize: 11.5,
        textColor: [0, 0, 0],
        lineColor: [0, 0, 0],
        lineWidth: 0.25,
        cellPadding: 2.5,
        valign: 'top',
      },
      columnStyles: {
        0: { cellWidth: 62, fontStyle: 'bold', fillColor: [241, 245, 249] },
        1: { cellWidth: contentWidth - 62 },
      },
      body: rows,
    });
    cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 80) + 8;
  } else if (templateId === 'daftar_rombel' && activeClass) {
    autoTable(doc, {
      startY: cursorY,
      margin: { left: marginX, right: marginX },
      theme: 'plain',
      styles: {
        font: 'times',
        fontSize: 11.5,
        textColor: [0, 0, 0],
        cellPadding: { top: 1, bottom: 1, left: 0.5, right: 1 },
      },
      columnStyles: {
        0: { cellWidth: 28 },
        1: { cellWidth: 4 },
        2: { cellWidth: 56, fontStyle: 'bold' },
        3: { cellWidth: 28 },
        4: { cellWidth: 4 },
        5: { cellWidth: contentWidth - 120, fontStyle: 'bold' },
      },
      body: [
        ['Rombel', ':', activeClass.name, 'Program', ':', activeClass.paket],
        [
          'Wali Kelas',
          ':',
          activeClass.homeroomTeacherName || '-',
          'Tahun Ajaran',
          ':',
          `${schoolSettings.academicYear} (${schoolSettings.semester})`,
        ],
        ['Jumlah Murid', ':', `${studentsInActiveClass.length} Warga Belajar`, '', '', ''],
      ],
    });
    cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 18) + 4;

    autoTable(doc, {
      startY: cursorY,
      margin: { left: marginX, right: marginX },
      theme: 'grid',
      styles: {
        font: 'times',
        fontSize: 10.5,
        textColor: [0, 0, 0],
        lineColor: [0, 0, 0],
        lineWidth: 0.25,
        cellPadding: 2.2,
      },
      headStyles: {
        fillColor: [241, 245, 249],
        textColor: [0, 0, 0],
        fontStyle: 'bold',
      },
      columnStyles: {
        0: { cellWidth: 10, halign: 'center' },
        1: { cellWidth: 28 },
        2: { cellWidth: 64, fontStyle: 'bold' },
        3: { cellWidth: 12, halign: 'center' },
        4: { cellWidth: 24 },
        5: { cellWidth: contentWidth - 138, halign: 'center' },
      },
      head: [['No', 'NIS', 'Nama Lengkap', 'L/P', 'Status', 'Paraf']],
      body:
        studentsInActiveClass.length > 0
          ? studentsInActiveClass.map((st, idx) => [
              String(idx + 1),
              st.nis,
              st.fullName,
              st.gender,
              st.status,
              '',
            ])
          : [['', '', 'Belum ada murid terdaftar di rombel ini.', '', '', '']],
    });
    cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 40) + 8;
  } else if (templateId === 'surat_tugas' && activeTeacher) {
    const resolvedIntro =
      openingText?.trim() ||
      `Kepala ${schoolSettings.schoolName} menugaskan kepada pendidik / tutor di bawah ini untuk melaksanakan kegiatan pembelajaran tutorial pada Tahun Ajaran ${schoolSettings.academicYear} Semester ${schoolSettings.semester}:`;
    renderParagraphs(resolvedIntro, 3);

    autoTable(doc, {
      startY: cursorY,
      margin: { left: marginX + 4, right: marginX },
      theme: 'plain',
      styles: {
        font: 'times',
        fontSize: 12,
        textColor: [0, 0, 0],
        cellPadding: { top: 1.2, bottom: 1.2, left: 1, right: 1 },
      },
      columnStyles: {
        0: { cellWidth: 42 },
        1: { cellWidth: 5, halign: 'center' },
        2: { cellWidth: contentWidth - 51 },
      },
      body: [
        ['Nama Tutor', ':', { content: activeTeacher.fullName, styles: { fontStyle: 'bold' } }],
        ['NIP / NUPTK', ':', activeTeacher.nip || '-'],
        ['Bidang Keahlian', ':', activeTeacher.specialization || '-'],
      ],
    });
    cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 20) + 4;

    autoTable(doc, {
      startY: cursorY,
      margin: { left: marginX, right: marginX },
      theme: 'grid',
      styles: {
        font: 'times',
        fontSize: 10.5,
        textColor: [0, 0, 0],
        lineColor: [0, 0, 0],
        lineWidth: 0.25,
        cellPadding: 2.2,
      },
      headStyles: {
        fillColor: [241, 245, 249],
        textColor: [0, 0, 0],
        fontStyle: 'bold',
      },
      columnStyles: {
        0: { cellWidth: 10, halign: 'center' },
        1: { cellWidth: 54, fontStyle: 'bold' },
        2: { cellWidth: 54 },
        3: { cellWidth: contentWidth - 118 },
      },
      head: [['No', 'Mata Pelajaran', 'Kelas / Rombel', 'Jadwal']],
      body:
        assignmentsForTeacher.length > 0
          ? assignmentsForTeacher.map((asg, idx) => [
              String(idx + 1),
              asg.subjectName,
              asg.className,
              `${asg.scheduleDay}, ${asg.scheduleTime}`,
            ])
          : [['', 'Belum ada penugasan kelas untuk tutor ini.', '', '']],
    });
    cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 32) + 6;

    const resolvedClosing =
      closingText?.trim() ||
      'Demikian surat tugas ini ditetapkan agar dilaksanakan dengan penuh tanggung jawab.';
    renderParagraphs(resolvedClosing, 6);
  } else if (templateId === 'lainnya') {
    if (includeStudentData && activeStudent) {
      const resolvedOpening =
        openingText?.trim() ||
        `Yang bertanda tangan di bawah ini, Kepala ${schoolSettings.schoolName} (NPSN ${schoolSettings.npsn}), menerangkan dengan sesungguhnya bahwa:`;
      renderParagraphs(resolvedOpening, 3);

      const infoRows: Array<[string, string]> = [
        ['Nama Lengkap', activeStudent.fullName],
        ['NIS / NISN', `${activeStudent.nis} / ${activeStudent.nisn || '-'}`],
        ['Jenis Kelamin', activeStudent.gender === 'L' ? 'Laki-laki' : 'Perempuan'],
        ['Program Kesetaraan', activeStudent.paket],
        ['Kelas / Rombel', activeStudent.className || '-'],
        ['Nama Orang Tua / Wali', activeStudent.guardianName || '-'],
        ['Alamat', activeStudent.address || '-'],
      ];

      autoTable(doc, {
        startY: cursorY,
        margin: { left: marginX + 4, right: marginX },
        theme: 'plain',
        styles: {
          font: 'times',
          fontSize: 12,
          textColor: [0, 0, 0],
          cellPadding: { top: 1.4, bottom: 1.4, left: 1, right: 1 },
          valign: 'top',
        },
        columnStyles: {
          0: { cellWidth: 48 },
          1: { cellWidth: 5, halign: 'center' },
          2: { cellWidth: contentWidth - 57 },
        },
        body: infoRows.map(([label, val], idx) => [
          label,
          ':',
          {
            content: val,
            styles: idx === 0 || idx === 3 ? { fontStyle: 'bold' } : {},
          },
        ]),
      });

      cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 42) + 6;
    }

    if (customBodyText?.trim()) {
      renderParagraphs(customBodyText, 4);
    }
    if (closingText?.trim()) {
      renderParagraphs(closingText, 4);
    }
    cursorY += 2;
  }

  if (templateId === 'biodata_murid' && closingText?.trim()) {
    renderParagraphs(closingText, 4);
  }
  if (templateId === 'daftar_rombel' && closingText?.trim()) {
    renderParagraphs(closingText, 4);
  }

  drawOfficialSignatureBlock(doc, schoolSettings, assets, {
    startY: cursorY + 4,
    marginX,
    showTeacherSignature,
    teacherLabel,
    teacherName,
    teacherNip,
    headmasterTitle,
    headmasterName,
    headmasterNip,
    city,
    dateLabel,
    signatureScale,
  });

  addPageNumbersFooter(
    doc,
    `${schoolSettings.schoolName || 'PKBM ANNUR KARISMA'} · ${documentTitle}`,
    marginX
  );

  const prefixSlug =
    templateId === 'lainnya' ? sanitizeFileSlug(documentTitle) : sanitizeFileSlug(templateId);
  const entitySlug =
    templateId === 'lainnya' && !includeStudentData
      ? schoolSettings.schoolName
      : activeStudent?.fullName ||
        activeClass?.name ||
        activeTeacher?.fullName ||
        schoolSettings.schoolName;
  const fileName = `${prefixSlug}_${sanitizeFileSlug(entitySlug)}.pdf`;
  doc.save(fileName);
  return fileName;
}

// =====================================================================
// 2. RAPOR RESMI WARGA BELAJAR A4 (PDF)
// =====================================================================
export interface GenerateRaporPdfParams {
  schoolSettings: SchoolSettings;
  student: Student;
  semester: 'Ganjil' | 'Genap';
  reportNumber: string;
  city: string;
  teacherName: string;
  teacherNip?: string;
  subjectRows: Array<{
    subject: Subject;
    record?: GradeRecord;
    predicateShort?: string;
  }>;
  averageScore: number;
  allPassed: boolean;
  attendance: {
    hadir: number;
    sakit: number;
    izin: number;
    alpa: number;
  };
  homeroomNote: string;
}

function drawStudentRaporContent(
  doc: JsPdfWithAutoTable,
  assets: Awaited<ReturnType<typeof loadPkbmPdfAssets>>,
  params: GenerateRaporPdfParams
): void {
  const {
    schoolSettings,
    student,
    semester,
    reportNumber,
    city,
    teacherName,
    teacherNip,
    subjectRows,
    averageScore,
    allPassed,
    attendance,
    homeroomNote,
  } = params;

  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 16;
  const contentWidth = pageWidth - marginX * 2;

  let cursorY = drawPkbmKopSuratHeader(doc, schoolSettings, assets, { marginX });
  cursorY = drawPkbmDocumentTitle(doc, 'LAPORAN HASIL BELAJAR WARGA BELAJAR (RAPOR)', {
    startY: cursorY,
    documentNumber: reportNumber,
    marginX,
  });

  // Kotak Identitas Warga Belajar
  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'times',
      fontSize: 10,
      textColor: [0, 0, 0],
      lineColor: [40, 40, 40],
      lineWidth: 0.25,
      cellPadding: 2,
    },
    columnStyles: {
      0: { cellWidth: 34, fillColor: [248, 250, 252] },
      1: { cellWidth: 55, fontStyle: 'bold' },
      2: { cellWidth: 34, fillColor: [248, 250, 252] },
      3: { cellWidth: contentWidth - 123, fontStyle: 'bold' },
    },
    body: [
      ['Nama Warga Belajar', student.fullName, 'Program Kesetaraan', student.paket],
      [
        'NIS / NISN',
        `${student.nis} / ${student.nisn || '-'}`,
        'Kelas / Rombel',
        student.className || '-',
      ],
      ['Tahun Ajaran', schoolSettings.academicYear, 'Semester', semester],
    ],
  });

  cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 24) + 6;

  // Bagian A: Capaian Kompetensi Mata Pelajaran
  doc.setFont('times', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(0, 0, 0);
  doc.text('A. CAPAIAN KOMPETENSI MATA PELAJARAN', marginX, cursorY);
  cursorY += 3;

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'times',
      fontSize: 9.5,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
      cellPadding: 2.2,
      valign: 'top',
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      halign: 'center',
    },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 40 },
      2: { cellWidth: 13, halign: 'center' },
      3: { cellWidth: 14, halign: 'center', fontStyle: 'bold' },
      4: { cellWidth: 18, halign: 'center', fontStyle: 'bold' },
      5: { cellWidth: contentWidth - 94 },
    },
    head: [['No', 'Mata Pelajaran', 'KKTP', 'Nilai', 'Predikat', 'Deskripsi Capaian Kompetensi']],
    body: [
      ...subjectRows.map(({ subject, record, predicateShort }, idx) => [
        String(idx + 1),
        `${subject.name}\n(${subject.category})`,
        String(record?.kkm ?? subject.kkm),
        record ? String(record.finalScore) : '-',
        record ? `${record.predicate}${predicateShort ? `\n(${predicateShort})` : ''}` : '-',
        record?.achievementDescription ||
          'Nilai capaian mata pelajaran sedang dalam proses rekapitulasi tutor.',
      ]),
      [
        {
          content: 'Rata-Rata Capaian Akademik',
          colSpan: 3,
          styles: { halign: 'right', fontStyle: 'bold', fillColor: [241, 245, 249] },
        },
        {
          content: String(averageScore),
          styles: { halign: 'center', fontStyle: 'bold', fillColor: [241, 245, 249] },
        },
        {
          content: `Status Ketuntasan: ${
            allPassed
              ? 'Seluruh mata pelajaran ternilai telah memenuhi KKTP'
              : 'Memerlukan penguatan pada beberapa mata pelajaran'
          }`,
          colSpan: 2,
          styles: { fontStyle: 'bold', fillColor: [241, 245, 249] },
        },
      ],
    ],
  });

  cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 60) + 6;

  // Bagian B & C: Kehadiran + Catatan Wali Kelas
  const pageHeight = doc.internal.pageSize.getHeight();
  if (cursorY + 42 > pageHeight - 20) {
    doc.addPage();
    cursorY = 18;
  }

  doc.setFont('times', 'bold');
  doc.setFontSize(11);
  doc.text('B. REKAPITULASI KEHADIRAN & C. CATATAN WALI KELAS', marginX, cursorY);
  cursorY += 3;

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'times',
      fontSize: 10,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
      cellPadding: 2.5,
      valign: 'top',
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
    },
    columnStyles: {
      0: { cellWidth: 46, fillColor: [248, 250, 252] },
      1: { cellWidth: 24, halign: 'right', fontStyle: 'bold' },
      2: { cellWidth: contentWidth - 70 },
    },
    head: [['Rekap Kehadiran', 'Jumlah', 'Catatan Wali Kelas & Pembinaan']],
    body: [
      [
        'Hadir Mengikuti Tutorial',
        `${attendance.hadir} kali`,
        {
          content: homeroomNote || '-',
          rowSpan: 4,
          styles: { valign: 'top' },
        },
      ],
      ['Sakit', `${attendance.sakit} hari`],
      ['Izin', `${attendance.izin} hari`],
      ['Tanpa Keterangan (Alpa)', `${attendance.alpa} hari`],
    ],
  });

  cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 34) + 8;

  drawOfficialSignatureBlock(doc, schoolSettings, assets, {
    startY: cursorY,
    marginX,
    showTeacherSignature: true,
    teacherLabel: 'Wali Kelas / Pembimbing',
    teacherName,
    teacherNip,
    city,
  });
}

export async function generateRaporPdf(params: GenerateRaporPdfParams): Promise<string> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  }) as JsPdfWithAutoTable;

  const marginX = 16;
  const assets = await loadPkbmPdfAssets(params.schoolSettings);
  drawStudentRaporContent(doc, assets, params);

  addPageNumbersFooter(
    doc,
    `${params.schoolSettings.schoolName || 'PKBM ANNUR KARISMA'} · Rapor ${params.student.fullName} · Semester ${params.semester} TA ${params.schoolSettings.academicYear}`,
    marginX
  );

  const safeYear = (params.schoolSettings.academicYear || '2026-2027').replace(/[/\\]/g, '-');
  const fileName = `Rapor_${sanitizeFileSlug(params.student.fullName)}_${params.semester}_${safeYear}.pdf`;
  doc.save(fileName);
  return fileName;
}

export interface GenerateBatchClassRaporPdfParams {
  schoolSettings: SchoolSettings;
  className: string;
  semester: 'Ganjil' | 'Genap';
  city: string;
  items: GenerateRaporPdfParams[];
}

export async function generateBatchClassRaporPdf({
  schoolSettings,
  className,
  semester,
  items,
}: GenerateBatchClassRaporPdfParams): Promise<string> {
  if (items.length === 0) {
    throw new Error('Tidak ada warga belajar aktif pada kelas ini untuk diekspor.');
  }

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  }) as JsPdfWithAutoTable;

  const marginX = 16;
  const assets = await loadPkbmPdfAssets(schoolSettings);

  items.forEach((item, idx) => {
    if (idx > 0) {
      doc.addPage('a4', 'portrait');
    }
    drawStudentRaporContent(doc, assets, item);
  });

  addPageNumbersFooter(
    doc,
    `${schoolSettings.schoolName || 'PKBM ANNUR KARISMA'} · Rapor Kolektif ${className} · Semester ${semester} TA ${schoolSettings.academicYear}`,
    marginX
  );

  const safeYear = (schoolSettings.academicYear || '2026-2027').replace(/[/\\]/g, '-');
  const fileName = `Rapor_Kolektif_${sanitizeFileSlug(className)}_${semester}_${safeYear}.pdf`;
  doc.save(fileName);
  return fileName;
}

// =====================================================================
// 2B. REKAPITULASI / LEGER NILAI KELAS PER MATA PELAJARAN A4 (PDF)
// =====================================================================
export interface ClassGradeLedgerRow {
  nis: string;
  studentName: string;
  tugas: number;
  uh: number;
  asts: number;
  asat: number;
  praktik: number;
  sikap: number;
  finalScore: number;
  predicate: string;
  isPassed: boolean;
}

export interface GenerateClassGradeLedgerPdfParams {
  schoolSettings: SchoolSettings;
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
}

export async function generateClassGradeLedgerPdf({
  schoolSettings,
  className,
  paket,
  subjectName,
  kkm,
  semester,
  teacherName,
  teacherNip,
  city,
  weightsLabel,
  rows,
}: GenerateClassGradeLedgerPdfParams): Promise<string> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  }) as JsPdfWithAutoTable;

  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;
  const assets = await loadPkbmPdfAssets(schoolSettings);

  const instCode =
    inferInstitutionIdFromSchool(schoolSettings) === 'an_naila' ? 'PKBM-AN' : 'PKBM-AK';
  let cursorY = drawPkbmKopSuratHeader(doc, schoolSettings, assets, { marginX });
  cursorY = drawPkbmDocumentTitle(
    doc,
    'DAFTAR REKAPITULASI NILAI HASIL BELAJAR (LEGER)',
    {
      startY: cursorY,
      documentNumber: `421.9/LGR-${sanitizeFileSlug(subjectName).slice(0, 10).toUpperCase()}/${instCode}/${semester === 'Ganjil' ? 'I' : 'II'}/${new Date().getFullYear()}`,
      marginX,
    }
  );

  // Metadata Box
  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'times',
      fontSize: 9.5,
      textColor: [0, 0, 0],
      lineColor: [40, 40, 40],
      lineWidth: 0.25,
      cellPadding: 2,
    },
    columnStyles: {
      0: { cellWidth: 32, fillColor: [248, 250, 252] },
      1: { cellWidth: 58, fontStyle: 'bold' },
      2: { cellWidth: 32, fillColor: [248, 250, 252] },
      3: { cellWidth: contentWidth - 122, fontStyle: 'bold' },
    },
    body: [
      ['Rombel / Kelas', className, 'Program', paket],
      ['Mata Pelajaran', subjectName, 'KKTP / KKM', String(kkm)],
      ['Guru / Tutor', teacherName, 'Semester / TA', `${semester} · ${schoolSettings.academicYear}`],
      [
        'Bobot Penilaian',
        { content: weightsLabel, colSpan: 3, styles: { fontStyle: 'normal' } },
      ],
    ],
  });

  cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 26) + 5;

  const totalStudents = rows.length;
  const avgScore =
    totalStudents > 0
      ? Math.round(rows.reduce((acc, r) => acc + r.finalScore, 0) / totalStudents)
      : 0;
  const passedCount = rows.filter((r) => r.isPassed).length;
  const passPct = totalStudents > 0 ? Math.round((passedCount / totalStudents) * 100) : 0;

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'times',
      fontSize: 9,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
      cellPadding: 1.8,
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
      1: { cellWidth: 19, halign: 'center' },
      2: { cellWidth: contentWidth - 119 },
      3: { cellWidth: 11, halign: 'center' },
      4: { cellWidth: 10, halign: 'center' },
      5: { cellWidth: 11, halign: 'center' },
      6: { cellWidth: 11, halign: 'center' },
      7: { cellWidth: 11, halign: 'center' },
      8: { cellWidth: 11, halign: 'center' },
      9: { cellWidth: 12, halign: 'center', fontStyle: 'bold' },
      10: { cellWidth: 10, halign: 'center', fontStyle: 'bold' },
      11: { cellWidth: 15, halign: 'center' },
    },
    head: [
      [
        'No',
        'NIS',
        'Nama Warga Belajar',
        'Tgs',
        'UH',
        'ASTS',
        'ASAT',
        'Prk',
        'Skp',
        'Akhir',
        'Pred',
        'Ket.',
      ],
    ],
    body: [
      ...rows.map((r, idx) => [
        String(idx + 1),
        r.nis || '-',
        r.studentName,
        String(r.tugas),
        String(r.uh),
        String(r.asts),
        String(r.asat),
        String(r.praktik),
        String(r.sikap),
        {
          content: String(r.finalScore),
          styles: r.isPassed
            ? { fontStyle: 'bold' as const }
            : { fontStyle: 'bold' as const, textColor: [185, 28, 28] as [number, number, number], fillColor: [254, 242, 242] as [number, number, number] },
        },
        r.predicate,
        r.isPassed ? 'Tuntas' : 'Remedial',
      ]),
      [
        {
          content: `Rata-Rata Kelas (${totalStudents} Warga Belajar) · Ketuntasan KKTP: ${passedCount}/${totalStudents} (${passPct}%)`,
          colSpan: 9,
          styles: { halign: 'right', fontStyle: 'bold', fillColor: [241, 245, 249] },
        },
        {
          content: String(avgScore),
          styles: { halign: 'center', fontStyle: 'bold', fillColor: [241, 245, 249] },
        },
        {
          content: `${passPct}%`,
          colSpan: 2,
          styles: { halign: 'center', fontStyle: 'bold', fillColor: [241, 245, 249] },
        },
      ],
    ],
  });

  cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 60) + 8;

  drawOfficialSignatureBlock(doc, schoolSettings, assets, {
    startY: cursorY,
    marginX,
    showTeacherSignature: true,
    teacherLabel: 'Guru / Tutor Pengampu',
    teacherName,
    teacherNip,
    city,
  });

  addPageNumbersFooter(
    doc,
    `${schoolSettings.schoolName || 'PKBM ANNUR KARISMA'} · Leger Nilai ${subjectName} (${className}) · Semester ${semester} TA ${schoolSettings.academicYear}`,
    marginX
  );

  const safeYear = (schoolSettings.academicYear || '2026-2027').replace(/[/\\]/g, '-');
  const fileName = `Leger_Nilai_${sanitizeFileSlug(className)}_${sanitizeFileSlug(subjectName)}_${semester}_${safeYear}.pdf`;
  doc.save(fileName);
  return fileName;
}

// =====================================================================
// 3. REKAPITULASI PRESENSI WARGA BELAJAR A4 (PDF)
// =====================================================================
export interface GenerateAttendanceRecapPdfParams {
  schoolSettings: SchoolSettings;
  recapScope: 'Bulanan' | 'Semester';
  periodLabel: string;
  classLabel: string;
  subjectLabel: string;
  teacherName: string;
  totalSessions: number;
  minThreshold: number;
  rows: AttendanceRecapRow[];
}

export async function generateAttendanceRecapPdf({
  schoolSettings,
  recapScope,
  periodLabel,
  classLabel,
  subjectLabel,
  teacherName,
  totalSessions,
  minThreshold,
  rows,
}: GenerateAttendanceRecapPdfParams): Promise<string> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  }) as JsPdfWithAutoTable;

  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 16;
  const contentWidth = pageWidth - marginX * 2;
  const assets = await loadPkbmPdfAssets(schoolSettings);

  let cursorY = drawPkbmKopSuratHeader(doc, schoolSettings, assets, { marginX });
  cursorY = drawPkbmDocumentTitle(
    doc,
    `REKAPITULASI PRESENSI WARGA BELAJAR (${recapScope.toUpperCase()})`,
    {
      startY: cursorY,
      documentNumber: `421.9/PRES/${schoolSettings.semester.toUpperCase()}/${new Date().getFullYear()}`,
      marginX,
    }
  );

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'times',
      fontSize: 10,
      textColor: [0, 0, 0],
      lineColor: [40, 40, 40],
      lineWidth: 0.25,
      cellPadding: 2,
    },
    columnStyles: {
      0: { cellWidth: 36, fillColor: [248, 250, 252] },
      1: { cellWidth: 53, fontStyle: 'bold' },
      2: { cellWidth: 38, fillColor: [248, 250, 252] },
      3: { cellWidth: contentWidth - 127, fontStyle: 'bold' },
    },
    body: [
      ['Kelas / Rombel', classLabel, 'Periode Rekap', periodLabel],
      [
        'Mata Pelajaran',
        subjectLabel,
        'Tahun Ajaran',
        `${schoolSettings.academicYear} (${schoolSettings.semester})`,
      ],
      ['Pertemuan Tercatat', `${totalSessions} Sesi`, 'Batas Minimal Hadir', `${minThreshold}%`],
    ],
  });

  cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 24) + 5;

  const totalHadir = rows.reduce((acc, r) => acc + r.hadir, 0);
  const totalIzin = rows.reduce((acc, r) => acc + r.izin, 0);
  const totalSakit = rows.reduce((acc, r) => acc + r.sakit, 0);
  const totalAlpa = rows.reduce((acc, r) => acc + r.alpa, 0);
  const totalEntries = totalHadir + totalIzin + totalSakit + totalAlpa;
  const overallRate = totalEntries > 0 ? Math.round((totalHadir / totalEntries) * 1000) / 10 : 0;

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'times',
      fontSize: 9.5,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
      cellPadding: 2,
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      halign: 'center',
    },
    footStyles: {
      fillColor: [241, 245, 249],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
    },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 23 },
      2: { cellWidth: 50, fontStyle: 'bold' },
      3: { cellWidth: 11, halign: 'center' },
      4: { cellWidth: 10, halign: 'center', fontStyle: 'bold' },
      5: { cellWidth: 10, halign: 'center' },
      6: { cellWidth: 10, halign: 'center' },
      7: { cellWidth: 10, halign: 'center', fontStyle: 'bold' },
      8: { cellWidth: 16, halign: 'center', fontStyle: 'bold' },
      9: { cellWidth: contentWidth - 149, halign: 'center' },
    },
    head: [['No', 'NIS', 'Nama Warga Belajar', 'Sesi', 'H', 'I', 'S', 'A', '% Hadir', 'Keterangan']],
    body:
      rows.length > 0
        ? rows.map((row, idx) => [
            String(idx + 1),
            row.studentNis,
            row.studentName,
            String(row.meetings),
            String(row.hadir),
            String(row.izin),
            String(row.sakit),
            String(row.alpa),
            `${row.percentage}%`,
            row.belowThreshold ? `Di Bawah ${minThreshold}%` : 'Memenuhi',
          ])
        : [['', '', 'Belum ada data presensi pada periode yang dipilih.', '', '', '', '', '', '', '']],
    foot:
      rows.length > 0
        ? [
            [
              { content: 'Total Akumulasi Kehadiran', colSpan: 4, styles: { halign: 'right' } },
              { content: String(totalHadir), styles: { halign: 'center' } },
              { content: String(totalIzin), styles: { halign: 'center' } },
              { content: String(totalSakit), styles: { halign: 'center' } },
              { content: String(totalAlpa), styles: { halign: 'center' } },
              { content: `${overallRate}%`, styles: { halign: 'center' } },
              {
                content: `${rows.filter((r) => r.belowThreshold).length} Pembinaan`,
                styles: { halign: 'center' },
              },
            ],
          ]
        : undefined,
  });

  cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 45) + 5;

  doc.setFont('times', 'italic');
  doc.setFontSize(9.5);
  doc.setTextColor(35, 35, 35);
  const noteText = `Keterangan: H = Hadir, I = Izin, S = Sakit, A = Alpa. Warga belajar dengan persentase kehadiran di bawah ${minThreshold}% direkomendasikan mendapat pembinaan atau tugas remedial tutorial sesuai tata tertib ${schoolSettings.schoolName}.`;
  const noteLines = doc.splitTextToSize(noteText, contentWidth);
  doc.text(noteLines, marginX, cursorY);
  cursorY += noteLines.length * 4.5 + 6;

  drawOfficialSignatureBlock(doc, schoolSettings, assets, {
    startY: cursorY,
    marginX,
    showTeacherSignature: true,
    teacherLabel: 'Tutor / Pengampu Mata Pelajaran',
    teacherName: teacherName || 'Tutor PKBM',
  });

  addPageNumbersFooter(
    doc,
    `${schoolSettings.schoolName || 'PKBM ANNUR KARISMA'} · Rekap Presensi ${recapScope} · ${classLabel}`,
    marginX
  );

  const fileName = `Rekap_Presensi_${recapScope}_${sanitizeFileSlug(classLabel)}.pdf`;
  doc.save(fileName);
  return fileName;
}

// =====================================================================
// 4. LAPORAN AKTIVITAS BULANAN WARGA BELAJAR A4 (PDF)
// =====================================================================
export interface MonthlyAttendancePdfItem {
  dateLabel: string;
  subjectName: string;
  teacherName: string;
  status: string;
  note?: string;
}

export interface MonthlyTaskPdfItem {
  title: string;
  subjectName: string;
  dueLabel: string;
  submittedLabel: string;
  status: string;
  scoreLabel: string;
  feedback?: string;
}

export interface GenerateStudentMonthlyActivityPdfParams {
  schoolSettings: SchoolSettings;
  student: Student;
  monthLabel: string;
  attendanceSummary: {
    totalSessions: number;
    hadir: number;
    izin: number;
    sakit: number;
    alpa: number;
    ratePercent: number;
  };
  taskSummary: {
    totalTasks: number;
    completedTasks: number;
    gradedTasks: number;
    pendingTasks: number;
    completionPercent: number;
    averageScore: number | null;
  };
  attendanceItems: MonthlyAttendancePdfItem[];
  taskItems: MonthlyTaskPdfItem[];
  homeroomTeacherName?: string;
  homeroomTeacherNip?: string;
  city?: string;
}

export async function generateStudentMonthlyActivityPdf({
  schoolSettings,
  student,
  monthLabel,
  attendanceSummary,
  taskSummary,
  attendanceItems,
  taskItems,
  homeroomTeacherName = 'Wali Kelas / Pembimbing',
  homeroomTeacherNip = '',
  city = 'Cianjur',
}: GenerateStudentMonthlyActivityPdfParams): Promise<string> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  }) as JsPdfWithAutoTable;

  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 16;
  const contentWidth = pageWidth - marginX * 2;
  const assets = await loadPkbmPdfAssets(schoolSettings);

  let cursorY = drawPkbmKopSuratHeader(doc, schoolSettings, assets, { marginX });
  cursorY = drawPkbmDocumentTitle(doc, 'LAPORAN AKTIVITAS BULANAN WARGA BELAJAR', {
    startY: cursorY,
    documentNumber: `Periode: ${monthLabel} · TA ${schoolSettings.academicYear} (${schoolSettings.semester})`,
    marginX,
  });

  // Identitas Warga Belajar
  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'times',
      fontSize: 10,
      textColor: [0, 0, 0],
      lineColor: [40, 40, 40],
      lineWidth: 0.25,
      cellPadding: 2,
    },
    columnStyles: {
      0: { cellWidth: 34, fillColor: [248, 250, 252] },
      1: { cellWidth: 56, fontStyle: 'bold' },
      2: { cellWidth: 36, fillColor: [248, 250, 252] },
      3: { cellWidth: contentWidth - 126, fontStyle: 'bold' },
    },
    body: [
      ['Nama Lengkap', student.fullName, 'Periode Laporan', monthLabel],
      ['NIS / NISN', `${student.nis} / ${student.nisn || '-'}`, 'Program Kesetaraan', student.paket],
      ['Kelas / Rombel', student.className || '-', 'Status Murid', student.status],
    ],
  });
  cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 24) + 5;

  // Ringkasan KPI Bulanan
  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'times',
      fontSize: 9.5,
      textColor: [0, 0, 0],
      lineColor: [40, 40, 40],
      lineWidth: 0.25,
      cellPadding: 2.2,
      halign: 'center',
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
    },
    head: [
      [
        'Persentase Kehadiran',
        'Rincian Presensi (H / I / S / A)',
        'Tugas Diselesaikan',
        'Rata-rata Nilai Tugas',
      ],
    ],
    body: [
      [
        `${attendanceSummary.ratePercent}% (${attendanceSummary.hadir}/${attendanceSummary.totalSessions} sesi)`,
        `${attendanceSummary.hadir} H · ${attendanceSummary.izin} I · ${attendanceSummary.sakit} S · ${attendanceSummary.alpa} A`,
        `${taskSummary.completedTasks}/${taskSummary.totalTasks} tugas (${taskSummary.completionPercent}%)`,
        taskSummary.averageScore !== null ? `${taskSummary.averageScore} / 100` : 'Belum ada nilai',
      ],
    ],
  });
  cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 20) + 6;

  // Bagian A: Rekapitulasi Kehadiran
  doc.setFont('times', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(0, 0, 0);
  doc.text('A. Rekapitulasi Kehadiran Bulan Ini', marginX, cursorY);
  cursorY += 3;

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'times',
      fontSize: 9.5,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
      cellPadding: 2,
      valign: 'top',
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
    },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 34 },
      2: { cellWidth: 44, fontStyle: 'bold' },
      3: { cellWidth: 36 },
      4: { cellWidth: 19, halign: 'center', fontStyle: 'bold' },
      5: { cellWidth: contentWidth - 142 },
    },
    head: [['No', 'Tanggal', 'Mata Pelajaran', 'Tutor / Guru', 'Status', 'Catatan']],
    body:
      attendanceItems.length > 0
        ? attendanceItems.map((item, idx) => [
            String(idx + 1),
            item.dateLabel,
            item.subjectName,
            item.teacherName,
            item.status,
            item.note || '-',
          ])
        : [['-', '-', 'Belum ada sesi presensi tercatat pada bulan ini.', '-', '-', '-']],
  });
  cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 28) + 7;

  // Bagian B: Rekapitulasi Tugas
  if (cursorY > 240) {
    doc.addPage();
    cursorY = 20;
  }
  doc.setFont('times', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(0, 0, 0);
  doc.text('B. Rekapitulasi Tugas yang Diselesaikan Bulan Ini', marginX, cursorY);
  cursorY += 3;

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'times',
      fontSize: 9.5,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
      cellPadding: 2,
      valign: 'top',
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
    },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 46, fontStyle: 'bold' },
      2: { cellWidth: 32 },
      3: { cellWidth: 26 },
      4: { cellWidth: 24, halign: 'center', fontStyle: 'bold' },
      5: { cellWidth: 16, halign: 'center', fontStyle: 'bold' },
      6: { cellWidth: contentWidth - 153 },
    },
    head: [['No', 'Judul Tugas', 'Mata Pelajaran', 'Waktu Kumpul', 'Status', 'Nilai', 'Catatan']],
    body:
      taskItems.length > 0
        ? taskItems.map((item, idx) => [
            String(idx + 1),
            item.title,
            item.subjectName,
            item.submittedLabel,
            item.status,
            item.scoreLabel,
            item.feedback || '-',
          ])
        : [['-', 'Belum ada penugasan tercatat pada bulan ini.', '-', '-', '-', '-', '-']],
  });
  cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 28) + 6;

  drawOfficialSignatureBlock(doc, schoolSettings, assets, {
    startY: cursorY,
    marginX,
    showTeacherSignature: true,
    teacherLabel: 'Wali Kelas / Pembimbing',
    teacherName: homeroomTeacherName,
    teacherNip: homeroomTeacherNip,
    city,
  });

  addPageNumbersFooter(
    doc,
    `${schoolSettings.schoolName || 'PKBM ANNUR KARISMA'} · Laporan Aktivitas Bulanan (${monthLabel}) · ${student.fullName}`,
    marginX
  );

  const fileName = `Laporan_Bulanan_${sanitizeFileSlug(student.fullName)}_${sanitizeFileSlug(monthLabel)}.pdf`;
  doc.save(fileName);
  return fileName;
}

// =====================================================================
// 6. LAPORAN EKSEKUTIF KEPALA SEKOLAH / KEPALA PKBM (PDF A4 BERKOP RESMI)
// =====================================================================
export interface PrincipalExecutivePdfParams {
  schoolSettings: SchoolSettings;
  periodLabel: string;
  programFilterLabel: string;
  principalName: string;
  summary: {
    totalStudents: number;
    totalTeachers: number;
    totalClasses: number;
    avgAttendanceRate: number;
    avgAcademicScore: number;
    kkmPassRate: number;
    atRiskStudentCount: number;
    draftExamCount: number;
    publishedExamCount: number;
    pendingEssayCount: number;
    teachingDocCount: number;
    issuedDocCount: number;
    monthlyProgressCount: number;
  };
  rombelRows: Array<{
    className: string;
    paket: string;
    homeroomTeacher: string;
    studentCount: number;
    attendanceRate: number | null;
    avgScore: number | null;
    kkmPassRate: number | null;
    statusLabel: string;
  }>;
  teacherRows: Array<{
    teacherName: string;
    specialization: string;
    classCount: number;
    attendanceCount: number;
    taskExamCount: number;
    docCount: number;
    pendingReviewCount: number;
    statusLabel: string;
  }>;
  atRiskRows: Array<{
    studentName: string;
    nis: string;
    className: string;
    attendanceLabel: string;
    scoreLabel: string;
    pendingTasksCount: number;
    riskReasons: string;
  }>;
}

export async function generatePrincipalExecutiveReportPdf({
  schoolSettings,
  periodLabel,
  programFilterLabel,
  principalName,
  summary,
  rombelRows,
  teacherRows,
  atRiskRows,
}: PrincipalExecutivePdfParams): Promise<string> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  }) as JsPdfWithAutoTable;

  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 16;
  const contentWidth = pageWidth - marginX * 2;
  const assets = await loadPkbmPdfAssets(schoolSettings);
  const city =
    inferInstitutionIdFromSchool(schoolSettings) === 'an_naila' ? 'Cipanas' : 'Cianjur';

  let cursorY = drawPkbmKopSuratHeader(doc, schoolSettings, assets, {
    marginX,
    kopLineStyle: 'classic_double',
  });

  cursorY = drawPkbmDocumentTitle(doc, 'LAPORAN EKSEKUTIF KEPALA PKBM', {
    startY: cursorY,
    subtitle: `Periode: ${periodLabel}  |  Cakupan: ${programFilterLabel}  |  TA ${schoolSettings.academicYear} (${schoolSettings.semester})`,
    marginX,
  });

  // Ringkasan KPI Eksekutif
  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'times',
      fontSize: 9.5,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
      cellPadding: 2.2,
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      halign: 'center',
    },
    head: [['Indikator Mutu Lembaga', 'Capaian', 'Indikator Pengawasan & Akademik', 'Capaian']],
    body: [
      [
        'Total Warga Belajar / Rombel',
        `${summary.totalStudents} murid / ${summary.totalClasses} rombel`,
        'Status Paket Ujian (Draft / Terbit)',
        `${summary.draftExamCount} draft / ${summary.publishedExamCount} terbit`,
      ],
      [
        'Total Guru / Tutor Aktif',
        `${summary.totalTeachers} tutor`,
        'Antrean Penilaian Uraian Ujian',
        `${summary.pendingEssayCount} lembar menunggu`,
      ],
      [
        'Rata-rata Kehadiran Lembaga',
        `${summary.avgAttendanceRate}%`,
        'Perangkat Ajar / Dokumen Resmi',
        `${summary.teachingDocCount} perangkat / ${summary.issuedDocCount} surat`,
      ],
      [
        'Rata-rata Nilai & Kelulusan KKM',
        `${summary.avgAcademicScore} (Tuntas ${summary.kkmPassRate}%)`,
        'Siswa Berisiko / Catatan Progres',
        `${summary.atRiskStudentCount} siswa / ${summary.monthlyProgressCount} catatan`,
      ],
    ],
  });
  cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 36) + 6;

  // Bagian 1: Perbandingan Capaian Antar Rombel
  doc.setFont('times', 'bold');
  doc.setFontSize(10.5);
  doc.text('A. PERBANDINGAN CAPAIAN ANTAR ROMBEL', marginX, cursorY);
  cursorY += 2.5;

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'times',
      fontSize: 8.8,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
      cellPadding: 2,
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
    },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 42, fontStyle: 'bold' },
      2: { cellWidth: 18, halign: 'center' },
      3: { cellWidth: 32 },
      4: { cellWidth: 14, halign: 'center' },
      5: { cellWidth: 18, halign: 'center' },
      6: { cellWidth: 16, halign: 'center' },
      7: { cellWidth: contentWidth - 148, halign: 'center', fontStyle: 'bold' },
    },
    head: [['No', 'Nama Rombel', 'Paket', 'Wali Kelas', 'Murid', 'Hadir', 'Nilai', 'Mutu']],
    body:
      rombelRows.length > 0
        ? rombelRows.map((row, idx) => [
            String(idx + 1),
            row.className,
            row.paket,
            row.homeroomTeacher || '-',
            String(row.studentCount),
            row.attendanceRate !== null ? `${row.attendanceRate}%` : '-',
            row.avgScore !== null ? String(row.avgScore) : '-',
            row.statusLabel,
          ])
        : [['-', 'Belum ada data rombel pada cakupan ini.', '-', '-', '-', '-', '-', '-']],
  });
  cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 26) + 6;

  // Bagian 2: Monitoring Kinerja Guru / Tutor
  if (cursorY > 235) {
    doc.addPage();
    cursorY = 20;
  }
  doc.setFont('times', 'bold');
  doc.setFontSize(10.5);
  doc.text('B. MONITORING KINERJA & AKTIVITAS GURU / TUTOR', marginX, cursorY);
  cursorY += 2.5;

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'times',
      fontSize: 8.8,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
      cellPadding: 2,
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
    },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 42, fontStyle: 'bold' },
      2: { cellWidth: 32 },
      3: { cellWidth: 14, halign: 'center' },
      4: { cellWidth: 16, halign: 'center' },
      5: { cellWidth: 18, halign: 'center' },
      6: { cellWidth: 18, halign: 'center' },
      7: { cellWidth: contentWidth - 148, halign: 'center', fontStyle: 'bold' },
    },
    head: [['No', 'Nama Tutor', 'Bidang / Mapel', 'Kelas', 'Presensi', 'Tugas/Ujian', 'Antrean', 'Status']],
    body:
      teacherRows.length > 0
        ? teacherRows.map((row, idx) => [
            String(idx + 1),
            row.teacherName,
            row.specialization || '-',
            String(row.classCount),
            String(row.attendanceCount),
            String(row.taskExamCount),
            String(row.pendingReviewCount),
            row.statusLabel,
          ])
        : [['-', 'Belum ada data tutor tercatat.', '-', '-', '-', '-', '-', '-']],
  });
  cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 26) + 6;

  // Bagian 3: Peringatan Dini Siswa Berisiko
  if (cursorY > 235) {
    doc.addPage();
    cursorY = 20;
  }
  doc.setFont('times', 'bold');
  doc.setFontSize(10.5);
  doc.text('C. DAFTAR PERINGATAN DINI WARGA BELAJAR PERLU PEMBINAAN', marginX, cursorY);
  cursorY += 2.5;

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'times',
      fontSize: 8.8,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
      cellPadding: 2,
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
    },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 38, fontStyle: 'bold' },
      2: { cellWidth: 30 },
      3: { cellWidth: 16, halign: 'center' },
      4: { cellWidth: 16, halign: 'center' },
      5: { cellWidth: 16, halign: 'center' },
      6: { cellWidth: contentWidth - 124 },
    },
    head: [['No', 'Nama Warga Belajar', 'Rombel', 'Hadir', 'Nilai', 'Tertunggak', 'Faktor Risiko']],
    body:
      atRiskRows.length > 0
        ? atRiskRows.slice(0, 25).map((row, idx) => [
            String(idx + 1),
            `${row.studentName} (${row.nis})`,
            row.className,
            row.attendanceLabel,
            row.scoreLabel,
            String(row.pendingTasksCount),
            row.riskReasons,
          ])
        : [['-', 'Seluruh warga belajar berada pada kategori aman/baik.', '-', '-', '-', '-', '-']],
  });
  cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 26) + 6;

  drawOfficialSignatureBlock(doc, schoolSettings, assets, {
    startY: cursorY,
    marginX,
    showTeacherSignature: false,
    headmasterName: principalName || schoolSettings.headmasterName,
    city,
  });

  addPageNumbersFooter(
    doc,
    `${schoolSettings.schoolName || 'PKBM ANNUR KARISMA'} · Laporan Eksekutif Kepala PKBM (${periodLabel})`,
    marginX
  );

  const fileName = `Laporan_Eksekutif_Kepala_PKBM_${sanitizeFileSlug(periodLabel)}.pdf`;
  doc.save(fileName);
  return fileName;
}

// =====================================================================
// 7. LAPORAN INDIKATOR KINERJA UTAMA (KPI) KEPALA SEKOLAH (PDF A4 RESMI)
// =====================================================================
export interface PrincipalKpiPdfPaketRow {
  paket: string;
  activeStudents: number;
  classCount: number;
  kelulusanRate: number;
  kehadiranRate: number;
  modulDigitalRate: number;
  prevKelulusanRate?: number;
  prevKehadiranRate?: number;
  prevModulDigitalRate?: number;
  prevHasKelulusanData?: boolean;
  prevHasKehadiranData?: boolean;
  prevHasModulData?: boolean;
  attendanceSessionCount: number;
  onlineClassCount: number;
  modulAjarCount: number;
  statusLabel: string;
}

export interface PrincipalKpiPdfParams {
  schoolSettings: SchoolSettings;
  principalName: string;
  periodLabel: string;
  programFilterLabel: string;
  targetThreshold: number;
  isYoYActive: boolean;
  previousAcademicYear?: string | null;
  summary: {
    avgKelulusan: number;
    avgKehadiran: number;
    avgModul: number;
    prevAvgKelulusan?: number;
    prevAvgKehadiran?: number;
    prevAvgModul?: number;
    prevHasKelulusanData?: boolean;
    prevHasKehadiranData?: boolean;
    prevHasModulData?: boolean;
    totalSessions: number;
    totalOnlineClasses: number;
    totalModulDocs: number;
    filteredGradeCount: number;
  };
  paketRows: PrincipalKpiPdfPaketRow[];
}

function formatKpiDeltaText(curr: number, prev?: number, prevHas?: boolean): string {
  if (!prevHas || typeof prev !== 'number') return 'TA lalu: -';
  const diff = curr - prev;
  const sign = diff > 0 ? '+' : '';
  return `TA lalu: ${prev}% (${sign}${diff}%)`;
}

export async function generatePrincipalKpiReportPdf({
  schoolSettings,
  principalName,
  periodLabel,
  programFilterLabel,
  targetThreshold,
  isYoYActive,
  previousAcademicYear,
  summary,
  paketRows,
}: PrincipalKpiPdfParams): Promise<string> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  }) as JsPdfWithAutoTable;

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 16;
  const contentWidth = pageWidth - marginX * 2;
  const assets = await loadPkbmPdfAssets(schoolSettings);
  const city =
    inferInstitutionIdFromSchool(schoolSettings) === 'an_naila' ? 'Cipanas' : 'Cianjur';

  let cursorY = drawPkbmKopSuratHeader(doc, schoolSettings, assets, {
    marginX,
    kopLineStyle: 'classic_double',
  });

  const printedDate = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  cursorY = drawPkbmDocumentTitle(doc, 'LAPORAN INDIKATOR KINERJA UTAMA (KPI) SEKOLAH', {
    startY: cursorY,
    subtitle: `Periode: ${periodLabel}  |  Cakupan: ${programFilterLabel}  |  Dicetak: ${printedDate}`,
    marginX,
  });

  // 3-Column Executive KPI Summary Boxes
  const cardGap = 4;
  const cardW = (contentWidth - cardGap * 2) / 3;
  const cardH = isYoYActive ? 23 : 19;

  const kpiCards: Array<{
    title: string;
    value: string;
    sub: string;
    yoySub?: string;
    accent: [number, number, number];
  }> = [
    {
      title: 'TREN KELULUSAN / KETUNTASAN',
      value: `${summary.avgKelulusan}%`,
      sub: `${summary.filteredGradeCount} entri nilai terekam`,
      yoySub: isYoYActive
        ? formatKpiDeltaText(
            summary.avgKelulusan,
            summary.prevAvgKelulusan,
            summary.prevHasKelulusanData
          )
        : undefined,
      accent: [5, 150, 105],
    },
    {
      title: 'KEHADIRAN WARGA BELAJAR',
      value: `${summary.avgKehadiran}%`,
      sub: `${summary.totalSessions} sesi presensi`,
      yoySub: isYoYActive
        ? formatKpiDeltaText(
            summary.avgKehadiran,
            summary.prevAvgKehadiran,
            summary.prevHasKehadiranData
          )
        : undefined,
      accent: [2, 132, 199],
    },
    {
      title: 'PEMANFAATAN MODUL DIGITAL',
      value: `${summary.avgModul}%`,
      sub: `${summary.totalOnlineClasses} kelas daring · ${summary.totalModulDocs} dokumen`,
      yoySub: isYoYActive
        ? formatKpiDeltaText(summary.avgModul, summary.prevAvgModul, summary.prevHasModulData)
        : undefined,
      accent: [124, 58, 237],
    },
  ];

  kpiCards.forEach((card, index) => {
    const x = marginX + index * (cardW + cardGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, cursorY, cardW, cardH, 1.5, 1.5, 'FD');

    // Subtle top color bar (1.2mm)
    doc.setFillColor(card.accent[0], card.accent[1], card.accent[2]);
    doc.rect(x, cursorY, cardW, 1.2, 'F');

    doc.setFont('times', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(card.title, x + 3, cursorY + 5.2);

    doc.setFont('times', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(15, 23, 42);
    doc.text(card.value, x + 3, cursorY + 12.2);

    doc.setFont('times', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(71, 85, 105);
    doc.text(card.sub, x + 3, cursorY + 16.5);

    if (card.yoySub) {
      doc.setFont('times', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(card.accent[0], card.accent[1], card.accent[2]);
      doc.text(card.yoySub, x + 3, cursorY + 20.6);
    }
  });

  doc.setTextColor(0, 0, 0);
  cursorY += cardH + 7;

  // Section A: Vector Grouped Bar Chart per Paket (A, B, C)
  doc.setFont('times', 'bold');
  doc.setFontSize(10.5);
  doc.text('A. GRAFIK BATANG PERFORMA KPI PER PAKET (A, B, C)', marginX, cursorY);
  cursorY += 3;

  const chartBoxH = 54;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.roundedRect(marginX, cursorY, contentWidth, chartBoxH, 1.5, 1.5, 'FD');

  const plotLeft = marginX + 12;
  const plotRight = marginX + contentWidth - 6;
  const plotTop = cursorY + 7;
  const plotBottom = cursorY + chartBoxH - 13;
  const plotW = plotRight - plotLeft;
  const plotH = plotBottom - plotTop;

  // Horizontal grid lines & Y-axis ticks
  [0, 25, 50, 75, 100].forEach((tick) => {
    const y = plotBottom - (tick / 100) * plotH;
    if (tick === targetThreshold) {
      doc.setDrawColor(100, 116, 139);
      doc.setLineWidth(0.3);
      doc.setLineDashPattern([1.5, 1.5], 0);
    } else {
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.setLineDashPattern([], 0);
    }
    doc.line(plotLeft, y, plotRight, y);

    doc.setFont('times', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(`${tick}%`, plotLeft - 2, y + 1, { align: 'right' });
  });
  doc.setLineDashPattern([], 0);

  // Target label on right
  const targetY = plotBottom - (targetThreshold / 100) * plotH;
  doc.setFont('times', 'italic');
  doc.setFontSize(6.8);
  doc.setTextColor(71, 85, 105);
  doc.text(`Target ${targetThreshold}%`, plotRight, targetY - 1.2, { align: 'right' });

  // Draw grouped bars for each Paket
  const groupCount = Math.max(1, paketRows.length);
  const groupW = plotW / groupCount;
  const seriesColors: Array<[number, number, number]> = [
    [5, 150, 105], // Kelulusan
    [2, 132, 199], // Kehadiran
    [124, 58, 237], // Modul Digital
  ];
  const prevSeriesColors: Array<[number, number, number]> = [
    [167, 243, 208],
    [186, 230, 253],
    [221, 214, 254],
  ];

  paketRows.forEach((row, gIdx) => {
    const groupCenterX = plotLeft + groupW * gIdx + groupW / 2;
    const values = [row.kelulusanRate, row.kehadiranRate, row.modulDigitalRate];
    const prevValues = [
      row.prevKelulusanRate ?? 0,
      row.prevKehadiranRate ?? 0,
      row.prevModulDigitalRate ?? 0,
    ];

    if (isYoYActive) {
      const subBarW = 4.6;
      const pairGap = 0.8;
      const metricGap = 2.6;
      const totalClusterW = 3 * (subBarW * 2 + pairGap) + 2 * metricGap;
      let startX = groupCenterX - totalClusterW / 2;

      values.forEach((val, mIdx) => {
        const pVal = Math.max(0, Math.min(100, prevValues[mIdx]));
        const cVal = Math.max(0, Math.min(100, val));
        const pH = (pVal / 100) * plotH;
        const cH = (cVal / 100) * plotH;

        // Previous year bar
        doc.setFillColor(
          prevSeriesColors[mIdx][0],
          prevSeriesColors[mIdx][1],
          prevSeriesColors[mIdx][2]
        );
        if (pH > 0) {
          doc.rect(startX, plotBottom - pH, subBarW, pH, 'F');
        }

        // Current year bar
        const currX = startX + subBarW + pairGap;
        doc.setFillColor(seriesColors[mIdx][0], seriesColors[mIdx][1], seriesColors[mIdx][2]);
        if (cH > 0) {
          doc.rect(currX, plotBottom - cH, subBarW, cH, 'F');
        }

        doc.setFont('times', 'bold');
        doc.setFontSize(6.5);
        doc.setTextColor(30, 41, 59);
        doc.text(`${cVal}%`, currX + subBarW / 2, plotBottom - cH - 1.2, { align: 'center' });

        startX += subBarW * 2 + pairGap + metricGap;
      });
    } else {
      const barW = 9.5;
      const barGap = 2.5;
      const totalClusterW = 3 * barW + 2 * barGap;
      let startX = groupCenterX - totalClusterW / 2;

      values.forEach((val, mIdx) => {
        const cVal = Math.max(0, Math.min(100, val));
        const cH = (cVal / 100) * plotH;
        doc.setFillColor(seriesColors[mIdx][0], seriesColors[mIdx][1], seriesColors[mIdx][2]);
        if (cH > 0) {
          doc.rect(startX, plotBottom - cH, barW, cH, 'F');
        }
        doc.setFont('times', 'bold');
        doc.setFontSize(7);
        doc.setTextColor(30, 41, 59);
        doc.text(`${cVal}%`, startX + barW / 2, plotBottom - cH - 1.3, { align: 'center' });
        startX += barW + barGap;
      });
    }

    // X-axis Paket label
    doc.setFont('times', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text(row.paket, groupCenterX, plotBottom + 4.5, { align: 'center' });
  });

  // Legend inside bottom of chart box
  const legendY = cursorY + chartBoxH - 3.6;
  const legendItems: Array<{ label: string; color: [number, number, number] }> = [
    { label: 'Tren Kelulusan (%)', color: seriesColors[0] },
    { label: 'Kehadiran Warga Belajar (%)', color: seriesColors[1] },
    { label: 'Pemanfaatan Modul Digital (%)', color: seriesColors[2] },
  ];
  let legendX = plotLeft;
  legendItems.forEach((item) => {
    doc.setFillColor(item.color[0], item.color[1], item.color[2]);
    doc.rect(legendX, legendY - 2.2, 2.4, 2.4, 'F');
    doc.setFont('times', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(51, 65, 85);
    doc.text(item.label, legendX + 3.4, legendY);
    legendX += 46;
  });
  if (isYoYActive && previousAcademicYear) {
    doc.setFont('times', 'italic');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(`(Warna muda = TA ${previousAcademicYear})`, plotRight, legendY, { align: 'right' });
  }

  doc.setTextColor(0, 0, 0);
  cursorY += chartBoxH + 7;

  // Section B: Rincian Capaian KPI per Paket Table
  doc.setFont('times', 'bold');
  doc.setFontSize(10.5);
  doc.text('B. RINCIAN CAPAIAN INDIKATOR KINERJA UTAMA PER PAKET', marginX, cursorY);
  cursorY += 2.5;

  const formatCellWithOptionalYoY = (curr: number, prev?: number, prevHas?: boolean): string => {
    if (!isYoYActive) return `${curr}%`;
    if (!prevHas || typeof prev !== 'number') return `${curr}%\n(TA lalu: -)`;
    const diff = curr - prev;
    const sign = diff > 0 ? '+' : '';
    return `${curr}%\n(${sign}${diff}% vs ${prev}%)`;
  };

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'times',
      fontSize: 8.8,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
      cellPadding: 2.2,
      valign: 'middle',
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      halign: 'center',
    },
    columnStyles: {
      0: { cellWidth: 22, fontStyle: 'bold' },
      1: { cellWidth: 25, halign: 'center' },
      2: { cellWidth: 26, halign: 'center' },
      3: { cellWidth: 26, halign: 'center' },
      4: { cellWidth: 26, halign: 'center' },
      5: { cellWidth: 30, halign: 'center' },
      6: { cellWidth: 23, halign: 'center', fontStyle: 'bold' },
    },
    head: [
      [
        'Program',
        'Siswa / Rombel',
        'Tren Kelulusan',
        'Kehadiran',
        'Modul Digital',
        'Sesi & Aset Digital',
        'Status Mutu',
      ],
    ],
    body: paketRows.map((row) => [
      row.paket,
      `${row.activeStudents} siswa\n${row.classCount} rombel`,
      formatCellWithOptionalYoY(row.kelulusanRate, row.prevKelulusanRate, row.prevHasKelulusanData),
      formatCellWithOptionalYoY(row.kehadiranRate, row.prevKehadiranRate, row.prevHasKehadiranData),
      formatCellWithOptionalYoY(
        row.modulDigitalRate,
        row.prevModulDigitalRate,
        row.prevHasModulData
      ),
      `${row.attendanceSessionCount} presensi\n${row.onlineClassCount} daring · ${row.modulAjarCount} dok`,
      row.statusLabel,
    ]),
  });

  cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 34) + 6;

  // Section C: Catatan Evaluasi & Tindak Lanjut Otomatis
  const bestPaket = [...paketRows].sort(
    (a, b) =>
      b.kelulusanRate +
      b.kehadiranRate +
      b.modulDigitalRate -
      (a.kelulusanRate + a.kehadiranRate + a.modulDigitalRate)
  )[0];
  const lowMetrics: string[] = [];
  if (summary.avgKelulusan > 0 && summary.avgKelulusan < targetThreshold) {
    lowMetrics.push(`Tren Kelulusan (${summary.avgKelulusan}%)`);
  }
  if (summary.avgKehadiran > 0 && summary.avgKehadiran < targetThreshold) {
    lowMetrics.push(`Tingkat Kehadiran (${summary.avgKehadiran}%)`);
  }
  if (summary.avgModul > 0 && summary.avgModul < targetThreshold) {
    lowMetrics.push(`Pemanfaatan Modul Digital (${summary.avgModul}%)`);
  }

  const insightRows: string[][] = [
    [
      '1',
      'Program Kinerja Tertinggi',
      bestPaket
        ? `${bestPaket.paket} dengan capaian Kelulusan ${bestPaket.kelulusanRate}%, Kehadiran ${bestPaket.kehadiranRate}%, dan Modul Digital ${bestPaket.modulDigitalRate}%.`
        : 'Belum tersedia data capaian untuk periode ini.',
    ],
    [
      '2',
      'Fokus Penguatan Mutu',
      lowMetrics.length > 0
        ? `Indikator di bawah target mutu ${targetThreshold}%: ${lowMetrics.join(', ')}. Disarankan pendampingan tutor dan evaluasi rombel.`
        : `Seluruh indikator KPI yang telah tercatat berada pada atau melampaui batas target mutu minimal (${targetThreshold}%).`,
    ],
    [
      '3',
      'Cakupan Pembelajaran Digital',
      `Tercatat ${summary.totalOnlineClasses} kelas daring aktif, ${summary.totalModulDocs} modul & perangkat ajar, serta ${summary.totalSessions} sesi presensi pada periode ${periodLabel}.`,
    ],
  ];

  if (cursorY > pageHeight - 92) {
    doc.addPage();
    cursorY = 18;
  }

  doc.setFont('times', 'bold');
  doc.setFontSize(10.5);
  doc.text('C. RINGKASAN EVALUASI & REKOMENDASI KEPALA PKBM', marginX, cursorY);
  cursorY += 2.5;

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'times',
      fontSize: 8.8,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
      cellPadding: 2.2,
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      halign: 'center',
    },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 44, fontStyle: 'bold' },
      2: { cellWidth: contentWidth - 54 },
    },
    head: [['No', 'Aspek Evaluasi', 'Catatan & Rekomendasi Tindak Lanjut']],
    body: insightRows,
  });

  cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 26) + 6;
  if (cursorY > pageHeight - 54) {
    doc.addPage();
    cursorY = 20;
  }

  drawOfficialSignatureBlock(doc, schoolSettings, assets, {
    startY: cursorY,
    marginX,
    showTeacherSignature: false,
    headmasterName: principalName || schoolSettings.headmasterName,
    city,
  });

  addPageNumbersFooter(
    doc,
    `${schoolSettings.schoolName || 'PKBM ANNUR KARISMA'} · Laporan KPI Kepala PKBM (${periodLabel})`,
    marginX
  );

  const fileName = `Laporan_KPI_Kepala_PKBM_${sanitizeFileSlug(periodLabel)}.pdf`;
  doc.save(fileName);
  return fileName;
}



