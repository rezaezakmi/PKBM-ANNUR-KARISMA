import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Database,
  Download,
  ExternalLink,
  FileCheck2,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  Loader2,
  PenLine,
  Printer,
  RotateCcw,
  Save,
  Search,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import {
  IssuedDocument,
  IssuedDocumentTemplateId,
  KopLineStyle,
  SchoolSettings,
} from '../../types/siakad';
import {
  ExportAdminDocumentParams,
  exportAdministrativeDocumentToExcel,
  exportAdministrativeDocumentToWord,
} from '../../utils/documentExportUtils';
import { generateAdminDocumentPdf } from '../../utils/academicPdfUtils';
import {
  getStudentsForClassroom,
  resolveStudentPlacement,
} from '../../utils/excelUtils';
import { PkbmKopSuratHeader } from './PkbmKopSuratHeader';
import { IssuedDocumentsDatabasePanel } from './IssuedDocumentsDatabasePanel';
import { GoogleDocsModal } from './GoogleDocsModal';

interface InlinePaperInputProps {
  value: string;
  onChange?: (val: string) => void;
  editable?: boolean;
  className?: string;
  placeholder?: string;
  ariaLabel?: string;
  prefix?: string;
}

const InlinePaperInput: React.FC<InlinePaperInputProps> = ({
  value,
  onChange,
  editable = false,
  className = '',
  placeholder = '',
  ariaLabel,
  prefix = '',
}) => {
  if (!editable || !onChange) {
    return (
      <span className={className}>
        {prefix}
        {value}
      </span>
    );
  }

  return (
    <>
      <span className="print:hidden inline-flex items-baseline max-w-full">
        {prefix && <span>{prefix}</span>}
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          aria-label={ariaLabel}
          style={{
            width: `${Math.max(8, (value || placeholder || '').length + 2)}ch`,
          }}
          className={`max-w-full bg-transparent border-b border-dashed border-emerald-600/45 hover:border-emerald-700 focus:border-emerald-700 focus:bg-emerald-50/45 focus:outline-none px-0.5 transition-colors ${className}`}
        />
      </span>
      <span className={`hidden print:inline ${className}`}>
        {prefix}
        {value}
      </span>
    </>
  );
};

interface InlinePaperTextareaProps {
  value: string;
  onChange?: (val: string) => void;
  editable?: boolean;
  className?: string;
  placeholder?: string;
  ariaLabel?: string;
  indentedParagraphs?: boolean;
}

const InlinePaperTextarea: React.FC<InlinePaperTextareaProps> = ({
  value,
  onChange,
  editable = false,
  className = '',
  placeholder = '',
  ariaLabel,
  indentedParagraphs = true,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value, editable]);

  const paragraphs = useMemo(
    () =>
      value
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean),
    [value]
  );

  const staticBlocks = (
    <div className="space-y-3">
      {paragraphs.length === 0 ? (
        placeholder ? <p className="italic text-slate-400">{placeholder}</p> : null
      ) : (
        paragraphs.map((para, idx) => (
          <p
            key={idx}
            className={`${indentedParagraphs ? 'text-justify indent-8' : ''} ${className}`}
          >
            {para}
          </p>
        ))
      )}
    </div>
  );

  if (!editable || !onChange) {
    return staticBlocks;
  }

  return (
    <div>
      <textarea
        ref={textareaRef}
        rows={1}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className={`print:hidden w-full bg-transparent resize-none overflow-hidden rounded-sm border border-dashed border-emerald-600/35 hover:border-emerald-700/70 focus:border-emerald-700 focus:bg-emerald-50/35 focus:outline-none px-1.5 py-1 -mx-1.5 transition-colors ${
          indentedParagraphs ? 'text-justify' : ''
        } ${className}`}
      />
      <div className="hidden print:block">{staticBlocks}</div>
    </div>
  );
};

export interface A4DocumentSheetProps {
  schoolSettings: SchoolSettings;
  documentTitle: string;
  documentNumber?: string;
  city?: string;
  dateLabel?: string;
  kopLineStyle?: KopLineStyle;
  signatureScale?: number;
  showTeacherSignature?: boolean;
  teacherLabel?: string;
  teacherName?: string;
  teacherNip?: string;
  headmasterTitle?: string;
  headmasterName?: string;
  headmasterNip?: string;
  editable?: boolean;
  onChangeTitle?: (val: string) => void;
  onChangeDocumentNumber?: (val: string) => void;
  onChangeCity?: (val: string) => void;
  onChangeDateLabel?: (val: string) => void;
  onChangeTeacherLabel?: (val: string) => void;
  onChangeTeacherName?: (val: string) => void;
  onChangeTeacherNip?: (val: string) => void;
  onChangeHeadmasterTitle?: (val: string) => void;
  onChangeHeadmasterName?: (val: string) => void;
  onChangeHeadmasterNip?: (val: string) => void;
  children: React.ReactNode;
}

/**
 * Komponen Kertas A4 Resmi SIAKAD PKBM.
 * Menggunakan standar tata naskah dinas: Times New Roman 12pt, spasi 1.5, tinta hitam pekat.
 */
export const A4DocumentSheet: React.FC<A4DocumentSheetProps> = ({
  schoolSettings,
  documentTitle,
  documentNumber = '421.9/048/PKBM-AK/XI/2026',
  city = 'Cianjur',
  dateLabel,
  kopLineStyle = 'classic_double',
  signatureScale = 1.25,
  showTeacherSignature = false,
  teacherLabel = 'Wali Kelas / Tutor',
  teacherName = '',
  teacherNip = '',
  headmasterTitle,
  headmasterName,
  headmasterNip,
  editable = false,
  onChangeTitle,
  onChangeDocumentNumber,
  onChangeCity,
  onChangeDateLabel,
  onChangeTeacherLabel,
  onChangeTeacherName,
  onChangeTeacherNip,
  onChangeHeadmasterTitle,
  onChangeHeadmasterName,
  onChangeHeadmasterNip,
  children,
}) => {
  const formattedToday =
    dateLabel ||
    new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(new Date());

  const resolvedHmTitle = headmasterTitle?.trim() || `Kepala ${schoolSettings.schoolName}`;
  const resolvedHmName = headmasterName?.trim() || schoolSettings.headmasterName;
  const resolvedHmNip =
    headmasterNip !== undefined ? headmasterNip : schoolSettings.headmasterNip || '';

  const clampedScale = Math.min(1.6, Math.max(0.85, signatureScale));
  const sigContainerHeightPx = Math.round(92 * clampedScale); // default 1.25 => 115px (lebih besar & jelas)
  const sigImgHeightPx = Math.round(86 * clampedScale); // default 1.25 => 108px
  const sigImgMaxWidthPx = Math.round(195 * clampedScale); // default 1.25 => 244px
  const stampSizePx = Math.round(84 * clampedScale); // default 1.25 => 105px

  return (
    <div className="print-only-sheet formal-doc-sheet w-full max-w-[794px] min-h-[1122px] mx-auto bg-white text-black px-10 py-10 sm:px-[25mm] sm:py-[20mm] shadow-2xl border border-slate-300 rounded-sm flex flex-col justify-between">
      <div>
        {/* KOP SURAT RESMI PKBM (Komponen Konsisten dengan Garis Kop Terbaru) */}
        <PkbmKopSuratHeader schoolSettings={schoolSettings} kopLineStyle={kopLineStyle} />

        {/* JUDUL & NOMOR SURAT */}
        <div className="text-center mb-6">
          {editable && onChangeTitle ? (
            <>
              <input
                type="text"
                value={documentTitle}
                onChange={(e) => onChangeTitle(e.target.value)}
                aria-label="Edit judul dokumen langsung"
                className="print:hidden w-full text-center !text-[12pt] !leading-snug font-bold uppercase underline underline-offset-4 tracking-wide text-black bg-transparent border-b border-dashed border-emerald-600/45 focus:border-emerald-700 focus:bg-emerald-50/40 focus:outline-none py-0.5"
              />
              <h3 className="hidden print:block !text-[12pt] !leading-snug font-bold uppercase underline underline-offset-4 tracking-wide text-black">
                {documentTitle}
              </h3>
            </>
          ) : (
            <h3 className="!text-[12pt] !leading-snug font-bold uppercase underline underline-offset-4 tracking-wide text-black">
              {documentTitle}
            </h3>
          )}

          {(documentNumber || (editable && onChangeDocumentNumber)) && (
            <p className="mt-1 !text-[12pt] !leading-snug text-black">
              <InlinePaperInput
                value={documentNumber}
                onChange={onChangeDocumentNumber}
                editable={editable}
                prefix="Nomor: "
                placeholder="421.9/..."
                ariaLabel="Edit nomor surat langsung"
                className="text-center !text-[12pt] text-black"
              />
            </p>
          )}
        </div>

        {/* ISI DOKUMEN (Times New Roman 12pt, Spasi 1.5) */}
        <div className="text-[12pt] leading-[1.5] text-black">{children}</div>
      </div>

      {/* BLOK TANDA TANGAN RESMI */}
      <footer className="mt-10 pt-4 text-[12pt] leading-[1.45] text-black">
        <div className="grid grid-cols-2 gap-8 items-end">
          {/* Kolom Kiri: TTD Wali Kelas / Tutor (jika aktif) atau Keterangan TA */}
          {showTeacherSignature ? (
            <div className="text-left">
              <p className="!text-[12pt] !leading-[1.4]">Mengetahui,</p>
              <p className="!text-[12pt] !leading-[1.4] font-bold">
                <InlinePaperInput
                  value={teacherLabel}
                  onChange={onChangeTeacherLabel}
                  editable={editable}
                  ariaLabel="Edit jabatan tutor"
                  className="font-bold text-black"
                />
              </p>
              <div
                style={{ height: `${sigContainerHeightPx}px` }}
                className="relative my-1.5 flex items-center justify-start"
              >
                {schoolSettings.teacherSignatureUrl && (
                  <img
                    src={schoolSettings.teacherSignatureUrl}
                    alt="Tanda Tangan Guru"
                    referrerPolicy="no-referrer"
                    style={{
                      height: `${sigImgHeightPx}px`,
                      maxWidth: `${sigImgMaxWidthPx}px`,
                    }}
                    className="object-contain object-left"
                  />
                )}
              </div>
              <p className="!text-[12pt] !leading-[1.35] font-bold underline underline-offset-2">
                <InlinePaperInput
                  value={teacherName || 'Tutor Pengampu'}
                  onChange={onChangeTeacherName}
                  editable={editable}
                  ariaLabel="Edit nama tutor"
                  className="font-bold underline underline-offset-2 text-black"
                />
              </p>
              {(teacherNip && teacherNip !== '—') || (editable && onChangeTeacherNip) ? (
                <p className="!text-[11pt] !leading-[1.35]">
                  <InlinePaperInput
                    value={teacherNip === '—' ? '' : teacherNip}
                    onChange={onChangeTeacherNip}
                    editable={editable}
                    prefix="NIP. "
                    placeholder="-"
                    ariaLabel="Edit NIP tutor"
                    className="!text-[11pt] text-black"
                  />
                </p>
              ) : null}
            </div>
          ) : (
            <div className="text-left">
              <p className="!text-[11pt] !leading-[1.4]">
                Tahun Ajaran {schoolSettings.academicYear}
              </p>
              <p className="!text-[11pt] !leading-[1.4]">Semester {schoolSettings.semester}</p>
            </div>
          )}

          {/* Kolom Kanan: TTD Kepala PKBM */}
          <div className="text-left pl-4 sm:pl-8">
            <p className="!text-[12pt] !leading-[1.4] flex flex-wrap items-baseline gap-0.5">
              <InlinePaperInput
                value={city}
                onChange={onChangeCity}
                editable={editable}
                ariaLabel="Edit kota penerbitan"
                className="text-black"
              />
              <span>,</span>
              <InlinePaperInput
                value={formattedToday}
                onChange={onChangeDateLabel}
                editable={editable}
                ariaLabel="Edit tanggal penerbitan"
                className="text-black"
              />
            </p>
            <p className="!text-[12pt] !leading-[1.4] font-bold">
              <InlinePaperInput
                value={resolvedHmTitle}
                onChange={onChangeHeadmasterTitle}
                editable={editable}
                ariaLabel="Edit jabatan kepala PKBM"
                className="font-bold text-black"
              />
            </p>
            <div
              style={{ height: `${sigContainerHeightPx}px` }}
              className="relative my-1.5 flex items-center justify-start"
            >
              {schoolSettings.stampUrl && (
                <img
                  src={schoolSettings.stampUrl}
                  alt="Stempel Lembaga"
                  referrerPolicy="no-referrer"
                  style={{
                    height: `${stampSizePx}px`,
                    width: `${stampSizePx}px`,
                  }}
                  className="absolute -left-7 top-1/2 -translate-y-1/2 object-contain opacity-85 pointer-events-none"
                />
              )}
              {schoolSettings.headmasterSignatureUrl && (
                <img
                  src={schoolSettings.headmasterSignatureUrl}
                  alt="Tanda Tangan Kepala PKBM"
                  referrerPolicy="no-referrer"
                  style={{
                    height: `${sigImgHeightPx}px`,
                    maxWidth: `${sigImgMaxWidthPx}px`,
                  }}
                  className="relative z-10 object-contain object-left"
                />
              )}
            </div>
            <p className="!text-[12pt] !leading-[1.35] font-bold underline underline-offset-2">
              <InlinePaperInput
                value={resolvedHmName}
                onChange={onChangeHeadmasterName}
                editable={editable}
                ariaLabel="Edit nama kepala PKBM"
                className="font-bold underline underline-offset-2 text-black"
              />
            </p>
            {(resolvedHmNip && resolvedHmNip !== '—') || (editable && onChangeHeadmasterNip) ? (
              <p className="!text-[11pt] !leading-[1.35]">
                <InlinePaperInput
                  value={resolvedHmNip === '—' ? '' : resolvedHmNip}
                  onChange={onChangeHeadmasterNip}
                  editable={editable}
                  prefix="NIP. "
                  placeholder="-"
                  ariaLabel="Edit NIP kepala PKBM"
                  className="!text-[11pt] text-black"
                />
              </p>
            ) : null}
          </div>
        </div>
      </footer>
    </div>
  );
};

const CUSTOM_DOC_PRESETS: Array<{
  label: string;
  title: string;
  includeStudent: boolean;
  body: string;
  closing: string;
}> = [
  {
    label: 'Kelakuan Baik',
    title: 'SURAT KETERANGAN KELAKUAN BAIK',
    includeStudent: true,
    body: 'Adalah benar tercatat sebagai Warga Belajar yang berkelakuan baik, disiplin, dan aktif mengikuti kegiatan pembelajaran pada lembaga kami serta tidak pernah melakukan pelanggaran tata tertib.',
    closing:
      'Demikian surat keterangan ini dibuat dengan sebenarnya agar dapat dipergunakan sebagaimana mestinya.',
  },
  {
    label: 'Rekomendasi',
    title: 'SURAT REKOMENDASI',
    includeStudent: true,
    body: 'Dengan ini memberikan rekomendasi kepada Warga Belajar tersebut di atas untuk mengikuti kegiatan / keperluan administrasi yang dimaksud sesuai ketentuan yang berlaku.',
    closing:
      'Demikian surat rekomendasi ini dibuat untuk dapat dipergunakan sebagaimana mestinya.',
  },
  {
    label: 'Pindah / Mutasi',
    title: 'SURAT KETERANGAN PINDAH / MUTASI',
    includeStudent: true,
    body: 'Bahwa Warga Belajar tersebut di atas mengajukan pindah / mutasi belajar dari satuan pendidikan kami atas permintaan orang tua/wali dan telah menyelesaikan seluruh kewajiban administrasi akademik.',
    closing:
      'Demikian surat keterangan pindah ini dibuat untuk dapat dipergunakan sebagaimana mestinya.',
  },
  {
    label: 'Surat Edaran / Undangan',
    title: 'SURAT UNDANGAN',
    includeStudent: false,
    body: 'Dengan hormat, kami mengundang Bapak/Ibu Orang Tua/Wali Warga Belajar untuk menghadiri rapat koordinasi dan evaluasi pembelajaran semester berjalan di sekretariat PKBM.',
    closing: 'Atas perhatian dan kehadiran Bapak/Ibu, kami ucapkan terima kasih.',
  },
];

function formatIndonesianDateToday(): string {
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());
}

function generateDefaultDocumentNumber(
  institutionId: 'annur_karisma' | 'an_naila',
  sequenceNumber: number
): string {
  const now = new Date();
  const romanMonths = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
  const roman = romanMonths[now.getMonth()] || 'XI';
  const code = institutionId === 'an_naila' ? 'PKBM-AN' : 'PKBM-AK';
  const seq = String(Math.max(1, sequenceNumber)).padStart(3, '0');
  return `421.9/${seq}/${code}/${roman}/${now.getFullYear()}`;
}

export interface DocumentsViewProps {
  initialView?: 'editor' | 'database';
}

export const DocumentsView: React.FC<DocumentsViewProps> = ({ initialView = 'editor' }) => {
  const { profile, effectiveRole, institutionId } = useAuth();
  const {
    schoolSettings,
    students,
    teachers,
    classes,
    assignments,
    selectedProgram,
    issuedDocuments,
    saveIssuedDocument,
    deleteIssuedDocument,
  } = useData();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<'editor' | 'database'>(initialView);
  useEffect(() => {
    setActiveTab(initialView);
  }, [initialView]);

  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [templateId, setTemplateId] = useState<IssuedDocumentTemplateId>(
    effectiveRole === 'guru' ? 'surat_tugas' : 'surat_aktif'
  );
  const [selectedStudentId, setSelectedStudentId] = useState<string>(students[0]?.id || '');
  const [selectedClassId, setSelectedClassId] = useState<string>(classes[0]?.id || '');
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>(teachers[0]?.id || '');

  const [docNumber, setDocNumber] = useState(() =>
    generateDefaultDocumentNumber(institutionId, issuedDocuments.length + 1)
  );
  const [city, setCity] = useState('Cianjur');
  const [dateLabel, setDateLabel] = useState<string>(formatIndonesianDateToday);
  const [kopLineStyle, setKopLineStyle] = useState<KopLineStyle>('classic_double');
  const [signatureScale, setSignatureScale] = useState<number>(1.25);
  const [directEditMode, setDirectEditMode] = useState<boolean>(true);
  const [includeStudentData, setIncludeStudentData] = useState(true);

  const [savingDb, setSavingDb] = useState(false);
  const [exportingWord, setExportingWord] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const [linkedGoogleDocId, setLinkedGoogleDocId] = useState<string>('');
  const [linkedGoogleDocUrl, setLinkedGoogleDocUrl] = useState<string>('');
  const [editorGoogleDocsOpen, setEditorGoogleDocsOpen] = useState(false);
  const [googleDocsArchiveTarget, setGoogleDocsArchiveTarget] =
    useState<IssuedDocument | null>(null);

  // State pencarian pada "Pilih Warga Belajar"
  const [studentSearchQuery, setStudentSearchQuery] = useState('');
  const [studentDropdownOpen, setStudentDropdownOpen] = useState(false);
  const studentPickerRef = useRef<HTMLDivElement | null>(null);
  const studentSearchInputRef = useRef<HTMLInputElement | null>(null);

  // Flag untuk mencegah reset teks saat baru saja membuka surat dari Database
  const skipNextAutoTemplateSyncRef = useRef(false);

  const selectableStudents = useMemo(() => {
    if (selectedProgram === 'Semua') return students;
    const filtered = students.filter(
      (s) => resolveStudentPlacement(s, classes).paket === selectedProgram
    );
    return filtered.length > 0 ? filtered : students;
  }, [students, classes, selectedProgram]);

  const selectableClasses = useMemo(() => {
    if (selectedProgram === 'Semua') return classes;
    const filtered = classes.filter((c) => c.paket === selectedProgram);
    return filtered.length > 0 ? filtered : classes;
  }, [classes, selectedProgram]);

  const selectableStudentsWithPlacement = useMemo(
    () =>
      selectableStudents.map((student) => ({
        student,
        placed: resolveStudentPlacement(student, classes),
      })),
    [selectableStudents, classes]
  );

  const filteredSelectableStudents = useMemo(() => {
    const q = studentSearchQuery.trim().toLowerCase();
    if (!q) return selectableStudentsWithPlacement;
    return selectableStudentsWithPlacement.filter(({ student, placed }) => {
      return (
        student.fullName.toLowerCase().includes(q) ||
        (student.nis || '').toLowerCase().includes(q) ||
        (student.nisn || '').toLowerCase().includes(q) ||
        (student.className || '').toLowerCase().includes(q) ||
        placed.paket.toLowerCase().includes(q) ||
        placed.shortClassLabel.toLowerCase().includes(q) ||
        placed.fullClassLabel.toLowerCase().includes(q)
      );
    });
  }, [selectableStudentsWithPlacement, studentSearchQuery]);

  useEffect(() => {
    if (!studentDropdownOpen) return;
    const focusTimer = window.setTimeout(() => {
      studentSearchInputRef.current?.focus();
    }, 10);

    const handleClickOutside = (event: MouseEvent) => {
      if (
        studentPickerRef.current &&
        !studentPickerRef.current.contains(event.target as Node)
      ) {
        setStudentDropdownOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setStudentDropdownOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [studentDropdownOpen]);

  useEffect(() => {
    if (
      selectableStudents.length > 0 &&
      !selectableStudents.some((s) => s.id === selectedStudentId)
    ) {
      setSelectedStudentId(selectableStudents[0].id);
    }
  }, [selectableStudents, selectedStudentId]);

  useEffect(() => {
    if (
      selectableClasses.length > 0 &&
      !selectableClasses.some((c) => c.id === selectedClassId)
    ) {
      setSelectedClassId(selectableClasses[0].id);
    }
  }, [selectableClasses, selectedClassId]);

  const activeStudent = useMemo(() => {
    if (effectiveRole === 'murid') {
      return (
        students.find(
          (s) =>
            s.id === profile?.linkedEntityId ||
            s.ownerUid === profile?.uid ||
            (Boolean(profile?.nis) && s.nis === profile?.nis)
        ) || students[0]
      );
    }
    return selectableStudents.find((s) => s.id === selectedStudentId) || selectableStudents[0];
  }, [effectiveRole, students, selectableStudents, selectedStudentId, profile]);

  const activeStudentPlacement = useMemo(
    () => (activeStudent ? resolveStudentPlacement(activeStudent, classes) : null),
    [activeStudent, classes]
  );

  const resolvedActiveStudent = useMemo(() => {
    if (!activeStudent || !activeStudentPlacement) return activeStudent;
    return {
      ...activeStudent,
      paket: activeStudentPlacement.paket,
      classId: activeStudentPlacement.classId || activeStudent.classId,
      className: activeStudentPlacement.fullClassLabel || activeStudent.className,
    };
  }, [activeStudent, activeStudentPlacement]);

  const activeClass = useMemo(
    () => selectableClasses.find((c) => c.id === selectedClassId) || selectableClasses[0],
    [selectableClasses, selectedClassId]
  );

  const activeTeacher = useMemo(() => {
    if (effectiveRole === 'guru') {
      return (
        teachers.find(
          (t) =>
            t.id === profile?.linkedEntityId ||
            t.ownerUid === profile?.uid ||
            (Boolean(profile?.nip) && t.nip === profile?.nip) ||
            (Boolean(profile?.email) && t.email === profile?.email)
        ) || teachers[0]
      );
    }
    return teachers.find((t) => t.id === selectedTeacherId) || teachers[0];
  }, [effectiveRole, teachers, selectedTeacherId, profile]);

  const studentsInActiveClass = useMemo(() => {
    if (!activeClass) return [];
    return getStudentsForClassroom(activeClass, students, classes).sort((a, b) =>
      a.fullName.localeCompare(b.fullName, 'id-ID')
    );
  }, [students, activeClass, classes]);

  const assignmentsForTeacher = useMemo(
    () => assignments.filter((a) => a.teacherId === activeTeacher?.id),
    [assignments, activeTeacher]
  );

  const activeClassHomeroomTeacher = useMemo(() => {
    if (!activeClass) return teachers[0];
    return (
      teachers.find(
        (t) =>
          t.id === activeClass.homeroomTeacherId ||
          t.fullName.trim().toLowerCase() ===
            (activeClass.homeroomTeacherName || '').trim().toLowerCase()
      ) || teachers[0]
    );
  }, [activeClass, teachers]);

  // Helper pembuat teks default per template agar bisa diedit langsung dan di-reset kapan saja
  const computeDefaultTexts = useCallback(
    (tpl: IssuedDocumentTemplateId) => {
      const studentStatus = resolvedActiveStudent?.status || 'Aktif';
      const hmTitle = `Kepala ${schoolSettings.schoolName}`;
      const hmName = schoolSettings.headmasterName || 'Kepala PKBM';
      const hmNip = schoolSettings.headmasterNip || '';
      const tLabel = tpl === 'daftar_rombel' ? 'Wali Kelas / Pembimbing' : 'Tutor Pengampu';
      const tName =
        tpl === 'daftar_rombel'
          ? activeClass?.homeroomTeacherName || activeClassHomeroomTeacher?.fullName || 'Wali Kelas'
          : activeClassHomeroomTeacher?.fullName || teachers[0]?.fullName || '';
      const tNip =
        tpl === 'daftar_rombel'
          ? activeClassHomeroomTeacher?.nip || ''
          : activeClassHomeroomTeacher?.nip || teachers[0]?.nip || '';

      if (tpl === 'surat_aktif') {
        return {
          title: 'SURAT KETERANGAN AKTIF BELAJAR',
          opening: `Yang bertanda tangan di bawah ini, Kepala ${schoolSettings.schoolName} (NPSN ${schoolSettings.npsn}), menerangkan dengan sesungguhnya bahwa:`,
          body: `Adalah benar tercatat sebagai Warga Belajar berstatus ${studentStatus} pada ${schoolSettings.schoolName} Tahun Ajaran ${schoolSettings.academicYear} Semester ${schoolSettings.semester}.`,
          closing:
            'Demikian surat keterangan ini dibuat dengan sebenarnya agar dapat dipergunakan sebagaimana mestinya.',
          hmTitle,
          hmName,
          hmNip,
          tLabel,
          tName,
          tNip,
        };
      }

      if (tpl === 'biodata_murid') {
        return {
          title: 'LEMBAR BIODATA INDUK WARGA BELAJAR',
          opening: `Data Pokok Warga Belajar Pendidikan Kesetaraan — Tahun Ajaran ${schoolSettings.academicYear}`,
          body: '',
          closing: '',
          hmTitle,
          hmName,
          hmNip,
          tLabel,
          tName,
          tNip,
        };
      }

      if (tpl === 'daftar_rombel') {
        return {
          title: 'DAFTAR PESERTA DIDIK ROMBONGAN BELAJAR',
          opening: '',
          body: '',
          closing: '',
          hmTitle,
          hmName,
          hmNip,
          tLabel,
          tName,
          tNip,
        };
      }

      if (tpl === 'surat_tugas') {
        return {
          title: 'SURAT TUGAS MENGAJAR TUTOR KESETARAAN',
          opening: `Kepala ${schoolSettings.schoolName} menugaskan kepada pendidik / tutor di bawah ini untuk melaksanakan kegiatan pembelajaran tutorial pada Tahun Ajaran ${schoolSettings.academicYear} Semester ${schoolSettings.semester}:`,
          body: '',
          closing:
            'Demikian surat tugas ini ditetapkan agar dilaksanakan dengan penuh tanggung jawab.',
          hmTitle,
          hmName,
          hmNip,
          tLabel,
          tName,
          tNip,
        };
      }

      return {
        title: CUSTOM_DOC_PRESETS[0].title,
        opening: `Yang bertanda tangan di bawah ini, Kepala ${schoolSettings.schoolName} (NPSN ${schoolSettings.npsn}), menerangkan dengan sesungguhnya bahwa:`,
        body: CUSTOM_DOC_PRESETS[0].body,
        closing: CUSTOM_DOC_PRESETS[0].closing,
        hmTitle,
        hmName,
        hmNip,
        tLabel,
        tName,
        tNip,
      };
    },
    [
      resolvedActiveStudent?.status,
      schoolSettings.schoolName,
      schoolSettings.npsn,
      schoolSettings.academicYear,
      schoolSettings.semester,
      schoolSettings.headmasterName,
      schoolSettings.headmasterNip,
      activeClass?.homeroomTeacherName,
      activeClassHomeroomTeacher?.fullName,
      activeClassHomeroomTeacher?.nip,
      teachers,
    ]
  );

  // State teks langsung yang bisa diedit di atas kertas A4
  const [editableTitle, setEditableTitle] = useState<string>(
    () => computeDefaultTexts(templateId).title
  );
  const [editableOpening, setEditableOpening] = useState<string>(
    () => computeDefaultTexts(templateId).opening
  );
  const [editableBody, setEditableBody] = useState<string>(
    () => computeDefaultTexts(templateId).body
  );
  const [editableClosing, setEditableClosing] = useState<string>(
    () => computeDefaultTexts(templateId).closing
  );
  const [editableHeadmasterTitle, setEditableHeadmasterTitle] = useState<string>(
    () => `Kepala ${schoolSettings.schoolName}`
  );
  const [editableHeadmasterName, setEditableHeadmasterName] = useState<string>(
    () => schoolSettings.headmasterName
  );
  const [editableHeadmasterNip, setEditableHeadmasterNip] = useState<string>(
    () => schoolSettings.headmasterNip || ''
  );
  const [editableTeacherLabel, setEditableTeacherLabel] = useState<string>('Tutor Pengampu');
  const [editableTeacherName, setEditableTeacherName] = useState<string>('');
  const [editableTeacherNip, setEditableTeacherNip] = useState<string>('');

  // Sinkronkan default teks saat ganti jenis template atau entitas (kecuali saat memuat dari Database Surat)
  useEffect(() => {
    if (skipNextAutoTemplateSyncRef.current) {
      skipNextAutoTemplateSyncRef.current = false;
      return;
    }
    if (editingDocId) return;
    const defaults = computeDefaultTexts(templateId);
    setEditableTitle(defaults.title);
    setEditableOpening(defaults.opening);
    setEditableBody(defaults.body);
    setEditableClosing(defaults.closing);
    setEditableHeadmasterTitle(defaults.hmTitle);
    setEditableHeadmasterName(defaults.hmName);
    setEditableHeadmasterNip(defaults.hmNip);
    setEditableTeacherLabel(defaults.tLabel);
    setEditableTeacherName(defaults.tName);
    setEditableTeacherNip(defaults.tNip);
  }, [templateId, editingDocId, computeDefaultTexts]);

  const handleResetToTemplateDefaults = () => {
    const defaults = computeDefaultTexts(templateId);
    setEditableTitle(defaults.title);
    setEditableOpening(defaults.opening);
    setEditableBody(defaults.body);
    setEditableClosing(defaults.closing);
    setEditableHeadmasterTitle(defaults.hmTitle);
    setEditableHeadmasterName(defaults.hmName);
    setEditableHeadmasterNip(defaults.hmNip);
    setEditableTeacherLabel(defaults.tLabel);
    setEditableTeacherName(defaults.tName);
    setEditableTeacherNip(defaults.tNip);
    setDateLabel(formatIndonesianDateToday());
    showToast('Teks surat dikembalikan ke format bawaan template', 'info');
  };

  const handleStartNewDocument = () => {
    setEditingDocId(null);
    setLinkedGoogleDocId('');
    setLinkedGoogleDocUrl('');
    const nextNum = generateDefaultDocumentNumber(institutionId, issuedDocuments.length + 1);
    setDocNumber(nextNum);
    setDateLabel(formatIndonesianDateToday());
    const defaults = computeDefaultTexts(templateId);
    setEditableTitle(defaults.title);
    setEditableOpening(defaults.opening);
    setEditableBody(defaults.body);
    setEditableClosing(defaults.closing);
    setEditableHeadmasterTitle(defaults.hmTitle);
    setEditableHeadmasterName(defaults.hmName);
    setEditableHeadmasterNip(defaults.hmNip);
    setEditableTeacherLabel(defaults.tLabel);
    setEditableTeacherName(defaults.tName);
    setEditableTeacherNip(defaults.tNip);
    setActiveTab('editor');
  };

  const showStudentPicker =
    (templateId === 'surat_aktif' ||
      templateId === 'biodata_murid' ||
      (templateId === 'lainnya' && includeStudentData)) &&
    effectiveRole !== 'murid';

  const resolveRecipientSummary = () => {
    if (
      (templateId === 'surat_aktif' ||
        templateId === 'biodata_murid' ||
        (templateId === 'lainnya' && includeStudentData)) &&
      resolvedActiveStudent
    ) {
      return {
        name: resolvedActiveStudent.fullName,
        meta: `NIS ${resolvedActiveStudent.nis} · ${resolvedActiveStudent.paket} · ${resolvedActiveStudent.className}`,
        studentId: resolvedActiveStudent.id,
        classId: resolvedActiveStudent.classId || '',
        teacherId: '',
      };
    }
    if (templateId === 'daftar_rombel' && activeClass) {
      return {
        name: activeClass.name,
        meta: `${activeClass.paket} · ${studentsInActiveClass.length} Warga Belajar`,
        studentId: '',
        classId: activeClass.id,
        teacherId: '',
      };
    }
    if (templateId === 'surat_tugas' && activeTeacher) {
      return {
        name: activeTeacher.fullName,
        meta: `NIP/NUPTK ${activeTeacher.nip || '-'} · ${assignmentsForTeacher.length} Penugasan`,
        studentId: '',
        classId: '',
        teacherId: activeTeacher.id,
      };
    }
    return {
      name: 'Umum / Lembaga',
      meta: `${schoolSettings.schoolName} · TA ${schoolSettings.academicYear}`,
      studentId: '',
      classId: '',
      teacherId: '',
    };
  };

  const persistCurrentDocumentToDb = async (
    status: 'Terbit' | 'Draft',
    silent = false,
    overrides?: { googleDocId?: string; googleDocUrl?: string }
  ): Promise<IssuedDocument | null> => {
    setSavingDb(true);
    try {
      const recipient = resolveRecipientSummary();
      const resolvedGDocId = overrides?.googleDocId ?? (linkedGoogleDocId || undefined);
      const resolvedGDocUrl = overrides?.googleDocUrl ?? (linkedGoogleDocUrl || undefined);
      const saved = await saveIssuedDocument({
        id: editingDocId || undefined,
        templateId,
        documentTitle: (editableTitle || 'SURAT RESMI').trim().toUpperCase(),
        documentNumber: docNumber.trim(),
        city: city.trim() || 'Cianjur',
        dateLabel: dateLabel.trim() || formatIndonesianDateToday(),
        recipientName: recipient.name,
        recipientMeta: recipient.meta,
        studentId: recipient.studentId,
        classId: recipient.classId,
        teacherId: recipient.teacherId,
        includeStudentData,
        kopLineStyle,
        signatureScale,
        openingText: editableOpening,
        bodyText: editableBody,
        closingText: editableClosing,
        teacherLabel: editableTeacherLabel,
        teacherName: editableTeacherName,
        teacherNip: editableTeacherNip,
        headmasterTitle: editableHeadmasterTitle,
        headmasterName: editableHeadmasterName,
        headmasterNip: editableHeadmasterNip,
        status,
        issuedByName: profile?.name || 'Admin PKBM',
        googleDocId: resolvedGDocId,
        googleDocUrl: resolvedGDocUrl,
      });
      setEditingDocId(saved.id);
      if (!silent) {
        showToast(
          status === 'Terbit'
            ? 'Surat berhasil disimpan ke Database Surat Terbit'
            : 'Draft surat berhasil disimpan ke Database',
          'success',
          `${saved.documentNumber || saved.documentTitle}`
        );
      }
      return saved;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan surat ke database.';
      showToast(msg, 'error');
      return null;
    } finally {
      setSavingDb(false);
    }
  };

  const buildExportPayload = () => ({
    templateId,
    documentTitle: (editableTitle || 'SURAT RESMI').trim().toUpperCase(),
    documentNumber: docNumber,
    city,
    dateLabel,
    schoolSettings,
    kopLineStyle,
    signatureScale,
    activeStudent: resolvedActiveStudent,
    activeClass,
    studentsInActiveClass,
    activeTeacher,
    assignmentsForTeacher,
    showTeacherSignature: templateId === 'daftar_rombel' || templateId === 'biodata_murid',
    teacherLabel: editableTeacherLabel,
    teacherName: editableTeacherName,
    teacherNip: editableTeacherNip,
    headmasterTitle: editableHeadmasterTitle,
    headmasterName: editableHeadmasterName,
    headmasterNip: editableHeadmasterNip,
    openingText: editableOpening,
    customBodyText: editableBody,
    closingText: editableClosing,
    includeStudentData,
  });

  const handlePrint = async () => {
    await persistCurrentDocumentToDb('Terbit', true);
    window.print();
  };

  const handleDownloadPdf = async () => {
    setExportingPdf(true);
    try {
      await persistCurrentDocumentToDb('Terbit', true);
      const fileName = await generateAdminDocumentPdf(buildExportPayload());
      showToast('Dokumen PDF diunduh & otomatis tersimpan ke Database Surat', 'success', fileName);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membuat berkas PDF resmi.';
      showToast(msg, 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleDownloadWord = async () => {
    setExportingWord(true);
    try {
      await persistCurrentDocumentToDb('Terbit', true);
      await exportAdministrativeDocumentToWord(buildExportPayload());
      showToast(
        'Dokumen Word (.docx) diunduh & otomatis tersimpan ke Database Surat',
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membuat file Word.';
      showToast(msg, 'error');
    } finally {
      setExportingWord(false);
    }
  };

  const handleDownloadExcel = () => {
    try {
      exportAdministrativeDocumentToExcel(buildExportPayload());
      showToast('Dokumen Excel (.xlsx) siap diedit berhasil diunduh', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membuat file Excel.';
      showToast(msg, 'error');
    }
  };

  const handleOpenSavedDocumentInEditor = (doc: IssuedDocument) => {
    skipNextAutoTemplateSyncRef.current = true;
    setEditingDocId(doc.id);
    setLinkedGoogleDocId(doc.googleDocId || '');
    setLinkedGoogleDocUrl(doc.googleDocUrl || '');
    setTemplateId(doc.templateId);
    if (doc.studentId) setSelectedStudentId(doc.studentId);
    if (doc.classId) setSelectedClassId(doc.classId);
    if (doc.teacherId) setSelectedTeacherId(doc.teacherId);
    setIncludeStudentData(doc.includeStudentData);
    setDocNumber(doc.documentNumber);
    setCity(doc.city || 'Cianjur');
    setDateLabel(doc.dateLabel || formatIndonesianDateToday());
    setKopLineStyle(doc.kopLineStyle || 'classic_double');
    setSignatureScale(doc.signatureScale || 1.25);
    setEditableTitle(doc.documentTitle);
    setEditableOpening(doc.openingText);
    setEditableBody(doc.bodyText);
    setEditableClosing(doc.closingText);
    setEditableTeacherLabel(doc.teacherLabel || 'Tutor Pengampu');
    setEditableTeacherName(doc.teacherName || '');
    setEditableTeacherNip(doc.teacherNip || '');
    setEditableHeadmasterTitle(doc.headmasterTitle || `Kepala ${schoolSettings.schoolName}`);
    setEditableHeadmasterName(doc.headmasterName || schoolSettings.headmasterName);
    setEditableHeadmasterNip(doc.headmasterNip || schoolSettings.headmasterNip || '');
    setDirectEditMode(true);
    setActiveTab('editor');
    showToast('Arsip surat dibuka di Editor A4', 'info', doc.documentNumber || doc.documentTitle);
  };

  const buildExportPayloadForSavedDoc = (doc: IssuedDocument): ExportAdminDocumentParams => {
    const studentObj = doc.studentId
      ? students.find((s) => s.id === doc.studentId)
      : undefined;
    const placedStudent = studentObj
      ? (() => {
          const p = resolveStudentPlacement(studentObj, classes);
          return {
            ...studentObj,
            paket: p.paket,
            classId: p.classId || studentObj.classId,
            className: p.fullClassLabel || studentObj.className,
          };
        })()
      : undefined;
    const classObj = doc.classId ? classes.find((c) => c.id === doc.classId) : undefined;
    const classStudents = classObj
      ? getStudentsForClassroom(classObj, students, classes).sort((a, b) =>
          a.fullName.localeCompare(b.fullName, 'id-ID')
        )
      : [];
    const teacherObj = doc.teacherId
      ? teachers.find((t) => t.id === doc.teacherId)
      : undefined;
    const teacherAsgs = teacherObj
      ? assignments.filter((a) => a.teacherId === teacherObj.id)
      : [];

    return {
      templateId: doc.templateId,
      documentTitle: doc.documentTitle,
      documentNumber: doc.documentNumber,
      city: doc.city || 'Cianjur',
      dateLabel: doc.dateLabel,
      schoolSettings,
      kopLineStyle: doc.kopLineStyle || 'classic_double',
      signatureScale: doc.signatureScale || 1.25,
      activeStudent: placedStudent,
      activeClass: classObj,
      studentsInActiveClass: classStudents,
      activeTeacher: teacherObj,
      assignmentsForTeacher: teacherAsgs,
      showTeacherSignature: doc.templateId === 'daftar_rombel' || doc.templateId === 'biodata_murid',
      teacherLabel: doc.teacherLabel,
      teacherName: doc.teacherName,
      teacherNip: doc.teacherNip,
      headmasterTitle: doc.headmasterTitle,
      headmasterName: doc.headmasterName,
      headmasterNip: doc.headmasterNip,
      openingText: doc.openingText,
      customBodyText: doc.bodyText,
      closingText: doc.closingText,
      includeStudentData: doc.includeStudentData,
    };
  };

  const handleDownloadPdfFromArchive = async (doc: IssuedDocument) => {
    try {
      const fileName = await generateAdminDocumentPdf(buildExportPayloadForSavedDoc(doc));
      showToast('Arsip surat PDF berhasil diunduh', 'success', fileName);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengunduh PDF dari arsip.';
      showToast(msg, 'error');
    }
  };

  const handleLinkGoogleDocForEditor = async (googleDocId: string, googleDocUrl: string) => {
    setLinkedGoogleDocId(googleDocId);
    setLinkedGoogleDocUrl(googleDocUrl);
    await persistCurrentDocumentToDb('Terbit', true, { googleDocId, googleDocUrl });
    showToast('Dokumen Google Docs ditautkan ke Database Surat', 'success');
  };

  const handleLinkGoogleDocForArchive = async (
    targetDoc: IssuedDocument,
    googleDocId: string,
    googleDocUrl: string
  ) => {
    const saved = await saveIssuedDocument({
      id: targetDoc.id,
      templateId: targetDoc.templateId,
      documentTitle: targetDoc.documentTitle,
      documentNumber: targetDoc.documentNumber,
      city: targetDoc.city,
      dateLabel: targetDoc.dateLabel,
      recipientName: targetDoc.recipientName,
      recipientMeta: targetDoc.recipientMeta,
      studentId: targetDoc.studentId,
      classId: targetDoc.classId,
      teacherId: targetDoc.teacherId,
      includeStudentData: targetDoc.includeStudentData,
      kopLineStyle: targetDoc.kopLineStyle,
      signatureScale: targetDoc.signatureScale,
      openingText: targetDoc.openingText,
      bodyText: targetDoc.bodyText,
      closingText: targetDoc.closingText,
      teacherLabel: targetDoc.teacherLabel,
      teacherName: targetDoc.teacherName,
      teacherNip: targetDoc.teacherNip,
      headmasterTitle: targetDoc.headmasterTitle,
      headmasterName: targetDoc.headmasterName,
      headmasterNip: targetDoc.headmasterNip,
      status: targetDoc.status,
      issuedByName: targetDoc.issuedByName,
      googleDocId,
      googleDocUrl,
    });
    setGoogleDocsArchiveTarget(saved);
    if (editingDocId === targetDoc.id) {
      setLinkedGoogleDocId(googleDocId);
      setLinkedGoogleDocUrl(googleDocUrl);
    }
    showToast('Tautan Google Docs berhasil disimpan ke Arsip Surat', 'success');
  };

  const handleDeleteArchiveDoc = async (doc: IssuedDocument) => {
    try {
      await deleteIssuedDocument(doc.id);
      if (editingDocId === doc.id) {
        setEditingDocId(null);
        setLinkedGoogleDocId('');
        setLinkedGoogleDocUrl('');
      }
      showToast('Surat berhasil dihapus dari Database', 'info', doc.documentNumber || doc.documentTitle);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menghapus surat dari database.';
      showToast(msg, 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Mode Switcher: Editor & Cetak Surat vs Database Surat Terbit */}
      <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 p-3 shadow-sm">
        <div className="inline-flex items-center gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setActiveTab('editor')}
            className={`flex-1 sm:flex-none min-h-[40px] px-4 py-2 rounded-lg text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-all ${
              activeTab === 'editor'
                ? 'bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-300 shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <FileCheck2 className="w-4 h-4" />
            <span>Editor &amp; Cetak Surat</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('database')}
            className={`flex-1 sm:flex-none min-h-[40px] px-4 py-2 rounded-lg text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-all ${
              activeTab === 'database'
                ? 'bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-300 shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Database className="w-4 h-4" />
            <span>Database Surat</span>
            <span className="ml-0.5 px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 tabular-nums">
              {issuedDocuments.length}
            </span>
          </button>
        </div>

        {activeTab === 'editor' && (
          <div className="flex flex-wrap items-center gap-2">
            {editingDocId && (
              <span className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 inline-flex items-center gap-2">
                <span>Arsip Aktif</span>
                <button
                  type="button"
                  onClick={handleStartNewDocument}
                  className="underline font-bold hover:text-emerald-950 dark:hover:text-white inline-flex items-center gap-1"
                >
                  <FilePlus2 className="w-3.5 h-3.5" />
                  <span>Surat Baru</span>
                </button>
              </span>
            )}
            <button
              type="button"
              onClick={() => setDirectEditMode((v) => !v)}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
                directEditMode
                  ? 'border-emerald-500/50 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              <PenLine className="w-3.5 h-3.5" />
              <span>Edit Langsung: {directEditMode ? 'Aktif' : 'Nonaktif'}</span>
            </button>
            <button
              type="button"
              onClick={handleResetToTemplateDefaults}
              title="Kembalikan teks ke template asli"
              className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Teks</span>
            </button>
          </div>
        )}
      </div>

      {activeTab === 'database' ? (
        <IssuedDocumentsDatabasePanel
          documents={issuedDocuments}
          currentUserUid={profile?.uid || ''}
          effectiveRole={effectiveRole}
          activeEditingId={editingDocId}
          onCreateNew={handleStartNewDocument}
          onOpenInEditor={handleOpenSavedDocumentInEditor}
          onOpenGoogleDocs={(doc) => setGoogleDocsArchiveTarget(doc)}
          onDownloadPdf={handleDownloadPdfFromArchive}
          onDelete={handleDeleteArchiveDoc}
        />
      ) : (
        <>
          {/* Control Toolbar (Hidden when printing) */}
          <div className="no-print rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-4">
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
              <div>
                <h2 className="font-display font-extrabold text-xl text-slate-900 dark:text-white flex items-center gap-2">
                  <FileCheck2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
                  <span>Pusat Cetak &amp; Ekspor Dokumen Resmi</span>
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                  Klik langsung teks di kertas A4 untuk mengedit judul, nomor, isi, tanggal, atau penanda tangan. Surat yang dicetak/diunduh otomatis masuk Database Surat.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => persistCurrentDocumentToDb('Terbit', false)}
                  disabled={savingDb}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl border border-emerald-600/40 bg-emerald-50 dark:bg-emerald-950/40 text-xs sm:text-sm font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 disabled:opacity-50 inline-flex items-center gap-2"
                >
                  {savingDb ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  <span>{editingDocId ? 'Perbarui Database' : 'Simpan ke Database'}</span>
                </button>

                <button
                  type="button"
                  onClick={handlePrint}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 inline-flex items-center gap-2"
                >
                  <Printer className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                  <span>Cetak</span>
                </button>
                {effectiveRole !== 'murid' && (
                  <button
                    type="button"
                    onClick={() => setEditorGoogleDocsOpen(true)}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl border border-blue-500/40 bg-blue-50 dark:bg-blue-950/40 text-xs sm:text-sm font-bold text-blue-800 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-950/60 inline-flex items-center gap-2"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>{linkedGoogleDocUrl ? 'Google Docs (Tertaut)' : 'Edit di Google Docs'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleDownloadWord}
                  disabled={exportingWord}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl border border-sky-500/35 bg-sky-50 dark:bg-sky-950/40 text-xs sm:text-sm font-bold text-sky-800 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-950/60 disabled:opacity-50 inline-flex items-center gap-2"
                >
                  {exportingWord ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <FileText className="w-4 h-4" />
                  )}
                  <span>Word (.docx)</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadExcel}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl border border-emerald-500/35 bg-emerald-50 dark:bg-emerald-950/40 text-xs sm:text-sm font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/60 inline-flex items-center gap-2"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>Excel</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  disabled={exportingPdf}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-700 via-emerald-600 to-amber-600 text-white text-xs sm:text-sm font-bold shadow-sm hover:brightness-105 disabled:opacity-60 inline-flex items-center gap-2"
                >
                  {exportingPdf ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  <span>{exportingPdf ? 'Menyusun PDF...' : 'Unduh PDF'}</span>
                </button>
              </div>
            </div>

            {/* Template & Parameter Selectors */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Jenis Dokumen
                </label>
                <select
                  value={templateId}
                  onChange={(e) => {
                    setEditingDocId(null);
                    setLinkedGoogleDocId('');
                    setLinkedGoogleDocUrl('');
                    setTemplateId(e.target.value as IssuedDocumentTemplateId);
                  }}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                >
                  <option value="surat_aktif">Surat Keterangan Aktif</option>
                  <option value="biodata_murid">Biodata Induk Murid</option>
                  {effectiveRole !== 'murid' && (
                    <>
                      <option value="daftar_rombel">Daftar Rombel &amp; Murid</option>
                      <option value="surat_tugas">Surat Tugas Tutor</option>
                    </>
                  )}
                  <option value="lainnya">Lainnya (Input Sendiri)</option>
                </select>
              </div>

              {showStudentPicker && (
                <div ref={studentPickerRef} className="relative lg:col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Pilih Warga Belajar
                  </label>
                  <button
                    type="button"
                    onClick={() => setStudentDropdownOpen((prev) => !prev)}
                    aria-expanded={studentDropdownOpen}
                    aria-haspopup="listbox"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-sm text-slate-900 dark:text-white flex items-center justify-between gap-2 text-left hover:border-emerald-500/60 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                  >
                    <span className="truncate">
                      {activeStudent && activeStudentPlacement
                        ? `${activeStudent.nis} — ${activeStudent.fullName} (${activeStudentPlacement.paket} · ${activeStudentPlacement.shortClassLabel})`
                        : 'Pilih warga belajar...'}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 shrink-0 text-slate-400 transition-transform ${
                        studentDropdownOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {studentDropdownOpen && (
                    <div className="absolute z-30 left-0 right-0 mt-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl overflow-hidden">
                      <div className="p-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60">
                        <div className="relative">
                          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            ref={studentSearchInputRef}
                            type="text"
                            value={studentSearchQuery}
                            onChange={(e) => setStudentSearchQuery(e.target.value)}
                            placeholder="Cari nama, NIS, NISN, atau kelas..."
                            className="w-full pl-9 pr-8 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                          />
                          {studentSearchQuery && (
                            <button
                              type="button"
                              onClick={() => {
                                setStudentSearchQuery('');
                                studentSearchInputRef.current?.focus();
                              }}
                              aria-label="Hapus pencarian siswa"
                              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        <p className="mt-1.5 px-1 text-[11px] text-slate-500 dark:text-slate-400">
                          Menampilkan {filteredSelectableStudents.length} dari{' '}
                          {selectableStudents.length} warga belajar
                        </p>
                      </div>

                      <div
                        role="listbox"
                        className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70"
                      >
                        {filteredSelectableStudents.length === 0 ? (
                          <div className="px-3 py-5 text-center text-xs text-slate-500 dark:text-slate-400">
                            Warga belajar &ldquo;{studentSearchQuery}&rdquo; tidak ditemukan.
                          </div>
                        ) : (
                          filteredSelectableStudents.map(({ student, placed }) => {
                            const isSelected = student.id === activeStudent?.id;
                            return (
                              <button
                                key={student.id}
                                type="button"
                                role="option"
                                aria-selected={isSelected}
                                onClick={() => {
                                  setSelectedStudentId(student.id);
                                  setStudentDropdownOpen(false);
                                }}
                                className={`w-full px-3 py-2.5 text-left flex items-start justify-between gap-2 transition-colors ${
                                  isSelected
                                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200'
                                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-800 dark:text-slate-100'
                                }`}
                              >
                                <div className="min-w-0">
                                  <p className="text-xs sm:text-sm font-semibold truncate">
                                    {student.fullName}
                                  </p>
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                    NIS: {student.nis}
                                    {student.nisn ? ` · NISN: ${student.nisn}` : ''} ·{' '}
                                    {placed.paket} ({placed.shortClassLabel})
                                  </p>
                                </div>
                                {isSelected && (
                                  <Check className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
                                )}
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {templateId === 'daftar_rombel' && (
                <div className="lg:col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Pilih Rombel
                  </label>
                  <select
                    value={activeClass?.id || ''}
                    onChange={(e) => setSelectedClassId(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                  >
                    {selectableClasses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.studentCount} murid)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {templateId === 'surat_tugas' && effectiveRole !== 'guru' && (
                <div className="lg:col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Pilih Guru / Tutor
                  </label>
                  <select
                    value={activeTeacher?.id || ''}
                    onChange={(e) => setSelectedTeacherId(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                  >
                    {teachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.fullName}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Nomor Surat
                </label>
                <input
                  type="text"
                  value={docNumber}
                  onChange={(e) => setDocNumber(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-xs sm:text-sm font-mono text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Gaya Garis Kop
                </label>
                <select
                  value={kopLineStyle}
                  onChange={(e) => setKopLineStyle(e.target.value as KopLineStyle)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white"
                >
                  <option value="classic_double">Resmi 3-Lapis (Baru)</option>
                  <option value="modern_accent">Hijau-Emas Lembaga</option>
                  <option value="single_bold">Garis Tunggal Tebal</option>
                  <option value="double_slim">Garis Ganda Sejajar</option>
                  <option value="none">Hapus Garis Kop (Tanpa Garis)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Ukuran TTD
                </label>
                <select
                  value={String(signatureScale)}
                  onChange={(e) => setSignatureScale(Number(e.target.value))}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white"
                >
                  <option value="1">Normal (100%)</option>
                  <option value="1.25">Besar — Disarankan (125%)</option>
                  <option value="1.45">Ekstra Besar (145%)</option>
                </select>
              </div>
            </div>

            {/* Form Input Khusus Jenis Dokumen "Lainnya" */}
            {templateId === 'lainnya' && (
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-400">
                    Pengaturan Dokumen Lainnya (Input Sendiri)
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 mr-1">
                      Template cepat:
                    </span>
                    {CUSTOM_DOC_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setEditableTitle(preset.title);
                          setEditableBody(preset.body);
                          setEditableClosing(preset.closing);
                          setIncludeStudentData(preset.includeStudent);
                        }}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-emerald-500/60 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Nama / Judul Dokumen
                    </label>
                    <input
                      type="text"
                      value={editableTitle}
                      onChange={(e) => setEditableTitle(e.target.value)}
                      placeholder="Contoh: SURAT KETERANGAN KELAKUAN BAIK"
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white"
                    />
                  </div>

                  <div className="flex items-end pb-1">
                    <label className="inline-flex items-center gap-2.5 cursor-pointer select-none px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 w-full min-h-[44px]">
                      <input
                        type="checkbox"
                        checked={includeStudentData}
                        onChange={(e) => setIncludeStudentData(e.target.checked)}
                        className="w-4 h-4 rounded accent-emerald-700"
                      />
                      <span className="text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200">
                        Sertakan data identitas warga belajar di dalam dokumen
                      </span>
                    </label>
                  </div>
                </div>
              </div>
            )}

            {directEditMode && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/40 text-xs text-emerald-900 dark:text-emerald-200">
                <span className="inline-flex items-center gap-2 font-medium">
                  <PenLine className="w-3.5 h-3.5 shrink-0 text-emerald-700 dark:text-emerald-400" />
                  <span>
                    <strong>Mode Edit Langsung aktif:</strong> klik bagian teks bergaris putus-putus di kertas A4 di bawah untuk mengedit langsung, atau klik <strong>Edit di Google Docs</strong> untuk menyunting format A4 resmi di Google Dokumen (otomatis tersimpan ke Database Surat).
                  </span>
                </span>
              </div>
            )}
          </div>

          {/* Authentic Paper Preview Backdrop */}
          <div className="rounded-2xl bg-slate-200/75 dark:bg-slate-950/75 p-3 sm:p-8 overflow-x-auto border border-emerald-950/10 dark:border-white/10">
            <A4DocumentSheet
              schoolSettings={schoolSettings}
              documentTitle={editableTitle}
              documentNumber={docNumber}
              city={city}
              dateLabel={dateLabel}
              kopLineStyle={kopLineStyle}
              signatureScale={signatureScale}
              showTeacherSignature={
                templateId === 'daftar_rombel' || templateId === 'biodata_murid'
              }
              teacherLabel={editableTeacherLabel}
              teacherName={editableTeacherName}
              teacherNip={editableTeacherNip}
              headmasterTitle={editableHeadmasterTitle}
              headmasterName={editableHeadmasterName}
              headmasterNip={editableHeadmasterNip}
              editable={directEditMode}
              onChangeTitle={setEditableTitle}
              onChangeDocumentNumber={setDocNumber}
              onChangeCity={setCity}
              onChangeDateLabel={setDateLabel}
              onChangeTeacherLabel={setEditableTeacherLabel}
              onChangeTeacherName={setEditableTeacherName}
              onChangeTeacherNip={setEditableTeacherNip}
              onChangeHeadmasterTitle={setEditableHeadmasterTitle}
              onChangeHeadmasterName={setEditableHeadmasterName}
              onChangeHeadmasterNip={setEditableHeadmasterNip}
            >
              {templateId === 'surat_aktif' && resolvedActiveStudent && (
                <div className="space-y-4 text-[12pt] leading-[1.5] text-black">
                  <InlinePaperTextarea
                    value={editableOpening}
                    onChange={setEditableOpening}
                    editable={directEditMode}
                    ariaLabel="Edit paragraf pembuka"
                    placeholder="Ketik paragraf pembuka surat..."
                  />

                  <table className="w-full my-3 text-[12pt] leading-[1.45] text-black">
                    <tbody>
                      <tr>
                        <td className="py-1 w-52 align-top">Nama Lengkap</td>
                        <td className="py-1 w-5 align-top">:</td>
                        <td className="py-1 font-bold align-top">
                          {resolvedActiveStudent.fullName}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-1 align-top">NIS / NISN</td>
                        <td className="py-1 align-top">:</td>
                        <td className="py-1 align-top">
                          {resolvedActiveStudent.nis} / {resolvedActiveStudent.nisn || '-'}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-1 align-top">Jenis Kelamin</td>
                        <td className="py-1 align-top">:</td>
                        <td className="py-1 align-top">
                          {resolvedActiveStudent.gender === 'L' ? 'Laki-laki' : 'Perempuan'}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-1 align-top">Program Kesetaraan</td>
                        <td className="py-1 align-top">:</td>
                        <td className="py-1 font-bold align-top">{resolvedActiveStudent.paket}</td>
                      </tr>
                      <tr>
                        <td className="py-1 align-top">Kelas / Rombel</td>
                        <td className="py-1 align-top">:</td>
                        <td className="py-1 align-top">{resolvedActiveStudent.className}</td>
                      </tr>
                      <tr>
                        <td className="py-1 align-top">Nama Orang Tua / Wali</td>
                        <td className="py-1 align-top">:</td>
                        <td className="py-1 align-top">
                          {resolvedActiveStudent.guardianName || '-'}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-1 align-top">Alamat</td>
                        <td className="py-1 align-top">:</td>
                        <td className="py-1 align-top">{resolvedActiveStudent.address || '-'}</td>
                      </tr>
                    </tbody>
                  </table>

                  <InlinePaperTextarea
                    value={editableBody}
                    onChange={setEditableBody}
                    editable={directEditMode}
                    ariaLabel="Edit isi surat"
                    placeholder="Ketik isi keterangan surat..."
                  />

                  <InlinePaperTextarea
                    value={editableClosing}
                    onChange={setEditableClosing}
                    editable={directEditMode}
                    ariaLabel="Edit paragraf penutup"
                    placeholder="Ketik paragraf penutup surat..."
                  />
                </div>
              )}

              {templateId === 'biodata_murid' && resolvedActiveStudent && (
                <div className="space-y-4 text-[12pt] leading-[1.5] text-black">
                  <InlinePaperTextarea
                    value={editableOpening}
                    onChange={setEditableOpening}
                    editable={directEditMode}
                    indentedParagraphs={false}
                    className="italic"
                    ariaLabel="Edit keterangan biodata"
                    placeholder="Ketik keterangan biodata..."
                  />
                  <table className="w-full border-collapse border border-black text-[12pt] leading-[1.4]">
                    <tbody>
                      {[
                        ['Nomor Induk Siswa (NIS)', resolvedActiveStudent.nis],
                        ['NISN', resolvedActiveStudent.nisn || '-'],
                        ['Nama Lengkap', resolvedActiveStudent.fullName],
                        [
                          'Jenis Kelamin',
                          resolvedActiveStudent.gender === 'L' ? 'Laki-laki' : 'Perempuan',
                        ],
                        ['Program Kesetaraan', resolvedActiveStudent.paket],
                        ['Rombongan Belajar', resolvedActiveStudent.className],
                        ['Email Terdaftar', resolvedActiveStudent.email || '-'],
                        ['Nomor Telepon', resolvedActiveStudent.phone || '-'],
                        ['Alamat Tempat Tinggal', resolvedActiveStudent.address || '-'],
                        ['Nama Orang Tua / Wali', resolvedActiveStudent.guardianName || '-'],
                        ['Status Kepesertaan', resolvedActiveStudent.status],
                      ].map(([k, v]) => (
                        <tr key={k}>
                          <td className="border border-black bg-slate-100 px-3 py-1.5 font-bold w-60 align-top">
                            {k}
                          </td>
                          <td className="border border-black px-3 py-1.5 align-top">{v}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {(directEditMode || editableClosing.trim()) && (
                    <InlinePaperTextarea
                      value={editableClosing}
                      onChange={setEditableClosing}
                      editable={directEditMode}
                      ariaLabel="Edit catatan tambahan biodata"
                      placeholder="Tambahkan catatan penutup (opsional)..."
                    />
                  )}
                </div>
              )}

              {templateId === 'daftar_rombel' && activeClass && (
                <div className="space-y-4 text-[12pt] leading-[1.45] text-black">
                  <table className="w-full text-[12pt] leading-[1.4]">
                    <tbody>
                      <tr>
                        <td className="py-0.5 w-36">Rombel</td>
                        <td className="py-0.5 w-4">:</td>
                        <td className="py-0.5 font-bold">{activeClass.name}</td>
                        <td className="py-0.5 w-32 pl-4">Program</td>
                        <td className="py-0.5 w-4">:</td>
                        <td className="py-0.5 font-bold">{activeClass.paket}</td>
                      </tr>
                      <tr>
                        <td className="py-0.5">Wali Kelas</td>
                        <td className="py-0.5">:</td>
                        <td className="py-0.5 font-bold">
                          {activeClass.homeroomTeacherName || '-'}
                        </td>
                        <td className="py-0.5 pl-4">Tahun Ajaran</td>
                        <td className="py-0.5">:</td>
                        <td className="py-0.5 font-bold">
                          {schoolSettings.academicYear} ({schoolSettings.semester})
                        </td>
                      </tr>
                      <tr>
                        <td className="py-0.5">Jumlah Murid</td>
                        <td className="py-0.5">:</td>
                        <td className="py-0.5 font-bold" colSpan={4}>
                          {studentsInActiveClass.length} Warga Belajar
                        </td>
                      </tr>
                    </tbody>
                  </table>

                  <table className="w-full border-collapse border border-black text-[11pt] leading-[1.35]">
                    <thead>
                      <tr className="bg-slate-100">
                        <th className="border border-black px-2 py-2 w-10 text-center font-bold">
                          No
                        </th>
                        <th className="border border-black px-2.5 py-2 text-left font-bold">NIS</th>
                        <th className="border border-black px-2.5 py-2 text-left font-bold">
                          Nama Lengkap
                        </th>
                        <th className="border border-black px-2 py-2 text-center w-12 font-bold">
                          L/P
                        </th>
                        <th className="border border-black px-2.5 py-2 text-left font-bold">
                          Status
                        </th>
                        <th className="border border-black px-2.5 py-2 text-center w-28 font-bold">
                          Paraf
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {studentsInActiveClass.length === 0 ? (
                        <tr>
                          <td
                            colSpan={6}
                            className="border border-black px-3 py-6 text-center italic"
                          >
                            Belum ada murid terdaftar di rombel ini.
                          </td>
                        </tr>
                      ) : (
                        studentsInActiveClass.map((st, idx) => (
                          <tr key={st.id}>
                            <td className="border border-black px-2 py-1.5 text-center">
                              {idx + 1}
                            </td>
                            <td className="border border-black px-2.5 py-1.5">{st.nis}</td>
                            <td className="border border-black px-2.5 py-1.5 font-bold">
                              {st.fullName}
                            </td>
                            <td className="border border-black px-2 py-1.5 text-center">
                              {st.gender}
                            </td>
                            <td className="border border-black px-2.5 py-1.5">{st.status}</td>
                            <td className="border border-black px-2.5 py-1.5" />
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>

                  {(directEditMode || editableClosing.trim()) && (
                    <InlinePaperTextarea
                      value={editableClosing}
                      onChange={setEditableClosing}
                      editable={directEditMode}
                      ariaLabel="Edit catatan daftar rombel"
                      placeholder="Tambahkan keterangan atau catatan daftar rombel (opsional)..."
                    />
                  )}
                </div>
              )}

              {templateId === 'surat_tugas' && activeTeacher && (
                <div className="space-y-4 text-[12pt] leading-[1.5] text-black">
                  <InlinePaperTextarea
                    value={editableOpening}
                    onChange={setEditableOpening}
                    editable={directEditMode}
                    ariaLabel="Edit paragraf pembuka surat tugas"
                    placeholder="Ketik paragraf pembuka surat tugas..."
                  />

                  <table className="w-full text-[12pt] leading-[1.45] my-3">
                    <tbody>
                      <tr>
                        <td className="py-1 w-48">Nama Tutor</td>
                        <td className="py-1 w-5">:</td>
                        <td className="py-1 font-bold">{activeTeacher.fullName}</td>
                      </tr>
                      <tr>
                        <td className="py-1">NIP / NUPTK</td>
                        <td className="py-1">:</td>
                        <td className="py-1">{activeTeacher.nip || '-'}</td>
                      </tr>
                      <tr>
                        <td className="py-1">Bidang Keahlian</td>
                        <td className="py-1">:</td>
                        <td className="py-1">{activeTeacher.specialization || '-'}</td>
                      </tr>
                    </tbody>
                  </table>

                  <table className="w-full border-collapse border border-black text-[11pt] leading-[1.35]">
                    <thead>
                      <tr className="bg-slate-100">
                        <th className="border border-black px-2 py-2 w-10 text-center font-bold">
                          No
                        </th>
                        <th className="border border-black px-2.5 py-2 text-left font-bold">
                          Mata Pelajaran
                        </th>
                        <th className="border border-black px-2.5 py-2 text-left font-bold">
                          Kelas / Rombel
                        </th>
                        <th className="border border-black px-2.5 py-2 text-left font-bold">
                          Jadwal
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {assignmentsForTeacher.length === 0 ? (
                        <tr>
                          <td
                            colSpan={4}
                            className="border border-black px-3 py-5 text-center italic"
                          >
                            Belum ada penugasan kelas untuk tutor ini.
                          </td>
                        </tr>
                      ) : (
                        assignmentsForTeacher.map((asg, idx) => (
                          <tr key={asg.id}>
                            <td className="border border-black px-2 py-1.5 text-center">
                              {idx + 1}
                            </td>
                            <td className="border border-black px-2.5 py-1.5 font-bold">
                              {asg.subjectName}
                            </td>
                            <td className="border border-black px-2.5 py-1.5">{asg.className}</td>
                            <td className="border border-black px-2.5 py-1.5">
                              {asg.scheduleDay}, {asg.scheduleTime}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>

                  <InlinePaperTextarea
                    value={editableClosing}
                    onChange={setEditableClosing}
                    editable={directEditMode}
                    ariaLabel="Edit paragraf penutup surat tugas"
                    placeholder="Ketik paragraf penutup surat tugas..."
                  />
                </div>
              )}

              {templateId === 'lainnya' && (
                <div className="space-y-4 text-[12pt] leading-[1.5] text-black">
                  {includeStudentData && resolvedActiveStudent && (
                    <>
                      <InlinePaperTextarea
                        value={editableOpening}
                        onChange={setEditableOpening}
                        editable={directEditMode}
                        ariaLabel="Edit paragraf pembuka"
                        placeholder="Ketik paragraf pembuka surat..."
                      />

                      <table className="w-full my-3 text-[12pt] leading-[1.45] text-black">
                        <tbody>
                          <tr>
                            <td className="py-1 w-52 align-top">Nama Lengkap</td>
                            <td className="py-1 w-5 align-top">:</td>
                            <td className="py-1 font-bold align-top">
                              {resolvedActiveStudent.fullName}
                            </td>
                          </tr>
                          <tr>
                            <td className="py-1 align-top">NIS / NISN</td>
                            <td className="py-1 align-top">:</td>
                            <td className="py-1 align-top">
                              {resolvedActiveStudent.nis} / {resolvedActiveStudent.nisn || '-'}
                            </td>
                          </tr>
                          <tr>
                            <td className="py-1 align-top">Jenis Kelamin</td>
                            <td className="py-1 align-top">:</td>
                            <td className="py-1 align-top">
                              {resolvedActiveStudent.gender === 'L' ? 'Laki-laki' : 'Perempuan'}
                            </td>
                          </tr>
                          <tr>
                            <td className="py-1 align-top">Program Kesetaraan</td>
                            <td className="py-1 align-top">:</td>
                            <td className="py-1 font-bold align-top">
                              {resolvedActiveStudent.paket}
                            </td>
                          </tr>
                          <tr>
                            <td className="py-1 align-top">Kelas / Rombel</td>
                            <td className="py-1 align-top">:</td>
                            <td className="py-1 align-top">{resolvedActiveStudent.className}</td>
                          </tr>
                          <tr>
                            <td className="py-1 align-top">Nama Orang Tua / Wali</td>
                            <td className="py-1 align-top">:</td>
                            <td className="py-1 align-top">
                              {resolvedActiveStudent.guardianName || '-'}
                            </td>
                          </tr>
                          <tr>
                            <td className="py-1 align-top">Alamat</td>
                            <td className="py-1 align-top">:</td>
                            <td className="py-1 align-top">
                              {resolvedActiveStudent.address || '-'}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </>
                  )}

                  <InlinePaperTextarea
                    value={editableBody}
                    onChange={setEditableBody}
                    editable={directEditMode}
                    ariaLabel="Edit isi uraian dokumen langsung"
                    placeholder="Klik di sini untuk mengetik isi uraian surat secara langsung (tekan Enter untuk paragraf baru)..."
                  />

                  <InlinePaperTextarea
                    value={editableClosing}
                    onChange={setEditableClosing}
                    editable={directEditMode}
                    ariaLabel="Edit paragraf penutup dokumen"
                    placeholder="Ketik paragraf penutup surat (opsional)..."
                  />
                </div>
              )}
            </A4DocumentSheet>
          </div>
        </>
      )}

      {/* Modal Edit di Google Docs (Editor Aktif) */}
      <GoogleDocsModal
        isOpen={editorGoogleDocsOpen}
        onClose={() => setEditorGoogleDocsOpen(false)}
        documentTitle={(editableTitle || 'SURAT RESMI').trim().toUpperCase()}
        documentNumber={docNumber}
        linkedGoogleDocId={linkedGoogleDocId}
        linkedGoogleDocUrl={linkedGoogleDocUrl}
        onBuildExportParams={buildExportPayload}
        onLinkGoogleDoc={handleLinkGoogleDocForEditor}
        onApplyPulledBodyText={(text) => {
          setEditableBody(text);
          showToast('Isi surat dari Google Docs diterapkan ke Editor SIAKAD', 'success');
        }}
      />

      {/* Modal Edit di Google Docs (Arsip dari Database Surat) */}
      {googleDocsArchiveTarget && (
        <GoogleDocsModal
          isOpen={Boolean(googleDocsArchiveTarget)}
          onClose={() => setGoogleDocsArchiveTarget(null)}
          documentTitle={googleDocsArchiveTarget.documentTitle}
          documentNumber={googleDocsArchiveTarget.documentNumber}
          linkedGoogleDocId={googleDocsArchiveTarget.googleDocId}
          linkedGoogleDocUrl={googleDocsArchiveTarget.googleDocUrl}
          onBuildExportParams={() => buildExportPayloadForSavedDoc(googleDocsArchiveTarget)}
          onLinkGoogleDoc={(docId, docUrl) =>
            handleLinkGoogleDocForArchive(googleDocsArchiveTarget, docId, docUrl)
          }
        />
      )}
    </div>
  );
};
