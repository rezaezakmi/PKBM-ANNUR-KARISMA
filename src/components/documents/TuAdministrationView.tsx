import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  FolderPlus,
  Inbox,
  Link2,
  Loader2,
  Paperclip,
  Plus,
  Search,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import {
  AdminTuTab,
  TuArchiveCategoryType,
  TuArchiveDocument,
  TuArchiveStatus,
} from '../../types/siakad';
import { exportRecordsToExcel } from '../../utils/excelUtils';

interface BuiltInTabDef {
  id: 'all' | 'surat_masuk' | 'surat_keluar' | 'arsip_lainnya';
  name: string;
  description: string;
  codePrefix: string;
  isBuiltIn: true;
}

const BUILT_IN_TABS: BuiltInTabDef[] = [
  {
    id: 'surat_masuk',
    name: 'Surat Masuk',
    description: 'Agenda & unggahan scan surat masuk dari Dinas Pendidikan, instansi mitra, atau wali murid.',
    codePrefix: 'SM',
    isBuiltIn: true,
  },
  {
    id: 'surat_keluar',
    name: 'Surat Keluar',
    description: 'Arsip salinan scan / PDF surat keluar resmi yang telah ditandatangani & distempel lembaga.',
    codePrefix: 'SKL',
    isBuiltIn: true,
  },
  {
    id: 'arsip_lainnya',
    name: 'Arsip Lainnya',
    description: 'SK Pendirian, Izin Operasional, Akreditasi, MoU, Notulen Rapat, Inventaris & dokumen TU lainnya.',
    codePrefix: 'ARS',
    isBuiltIn: true,
  },
];

const CLASSIFICATIONS = [
  'Biasa',
  'Penting',
  'Segera',
  'Rahasia',
  'SK / Legalitas',
  'Akreditasi',
  'Keuangan & BOS',
  'Arsip Umum',
];

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDisplayDate(isoDate: string): string {
  if (!isoDate) return '-';
  try {
    const parsed = new Date(isoDate.length === 10 ? `${isoDate}T00:00:00` : isoDate);
    if (Number.isNaN(parsed.getTime())) return isoDate;
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(parsed);
  } catch {
    return isoDate;
  }
}

function isSafeExternalUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  return /^https?:\/\/.+/i.test(trimmed);
}

export const TuAdministrationView: React.FC = () => {
  const { profile } = useAuth();
  const {
    schoolSettings,
    adminTuTabs,
    tuArchives,
    uploadTuArchiveFile,
    saveAdminTuTab,
    deleteAdminTuTab,
    saveTuArchiveDocument,
    deleteTuArchiveDocument,
  } = useData();
  const { showToast } = useToast();

  // Active tab: 'all' | 'surat_masuk' | 'surat_keluar' | 'arsip_lainnya' | custom tab id
  const [activeTabId, setActiveTabId] = useState<string>('surat_masuk');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | TuArchiveStatus>('ALL');
  const [yearFilter, setYearFilter] = useState<string>('ALL');

  // Upload / Edit Archive Modal State
  const [archiveModalOpen, setArchiveModalOpen] = useState(false);
  const [editingArchive, setEditingArchive] = useState<TuArchiveDocument | null>(null);
  const [savingArchive, setSavingArchive] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [formTabId, setFormTabId] = useState<string>('surat_masuk');
  const [formDocNumber, setFormDocNumber] = useState('');
  const [formTitle, setFormTitle] = useState('');
  const [formDocDate, setFormDocDate] = useState(getTodayIsoDate);
  const [formReceivedDate, setFormReceivedDate] = useState(getTodayIsoDate);
  const [formCounterparty, setFormCounterparty] = useState('');
  const [formClassification, setFormClassification] = useState('Biasa');
  const [formStatus, setFormStatus] = useState<TuArchiveStatus>('Tersimpan');
  const [formDisposition, setFormDisposition] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formExternalLink, setFormExternalLink] = useState('');
  const [formFileMeta, setFormFileMeta] = useState<{
    fileName: string;
    fileMimeType: string;
    fileSizeBytes: number;
    fileUrl: string;
  }>({
    fileName: '',
    fileMimeType: '',
    fileSizeBytes: 0,
    fileUrl: '',
  });
  const [formError, setFormError] = useState<string | null>(null);

  // Add / Edit Custom Tab Modal State
  const [tabModalOpen, setTabModalOpen] = useState(false);
  const [editingTab, setEditingTab] = useState<AdminTuTab | null>(null);
  const [tabName, setTabName] = useState('');
  const [tabCodePrefix, setTabCodePrefix] = useState('');
  const [tabDescription, setTabDescription] = useState('');
  const [savingTab, setSavingTab] = useState(false);
  const [tabError, setTabError] = useState<string | null>(null);

  // Confirm delete custom tab
  const [confirmDeleteTab, setConfirmDeleteTab] = useState<AdminTuTab | null>(null);
  const [deletingTab, setDeletingTab] = useState(false);

  // Inline confirm delete archive row
  const [confirmDeleteArchiveId, setConfirmDeleteArchiveId] = useState<string | null>(null);
  const [deletingArchiveId, setDeletingArchiveId] = useState<string | null>(null);

  // Preview attachment modal
  const [previewDoc, setPreviewDoc] = useState<TuArchiveDocument | null>(null);

  const allCategoryTabs = useMemo(() => {
    const builtIns = BUILT_IN_TABS.map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      codePrefix: t.codePrefix,
      archiveType: t.id as TuArchiveCategoryType,
      isCustom: false,
      customTabObj: undefined as AdminTuTab | undefined,
    }));
    const customs = adminTuTabs.map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description || `Tab kustom Administrasi TU (${t.name}).`,
      codePrefix: t.codePrefix || '',
      archiveType: 'custom' as TuArchiveCategoryType,
      isCustom: true,
      customTabObj: t,
    }));
    return [...builtIns, ...customs];
  }, [adminTuTabs]);

  const activeCategoryMeta = useMemo(() => {
    if (activeTabId === 'all') return null;
    return allCategoryTabs.find((t) => t.id === activeTabId) || null;
  }, [activeTabId, allCategoryTabs]);

  const countsByTab = useMemo(() => {
    const map: Record<string, number> = {
      all: tuArchives.length,
      surat_masuk: 0,
      surat_keluar: 0,
      arsip_lainnya: 0,
    };
    for (const item of tuArchives) {
      map[item.tabId] = (map[item.tabId] || 0) + 1;
    }
    return map;
  }, [tuArchives]);

  const availableYears = useMemo(() => {
    const set = new Set<string>();
    for (const item of tuArchives) {
      const y = (item.documentDate || item.createdAt || '').slice(0, 4);
      if (/^\d{4}$/.test(y)) set.add(y);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [tuArchives]);

  const filteredArchives = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tuArchives.filter((item) => {
      if (activeTabId !== 'all' && item.tabId !== activeTabId) return false;
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (yearFilter !== 'ALL') {
        const y = (item.documentDate || item.createdAt || '').slice(0, 4);
        if (y !== yearFilter) return false;
      }
      if (!q) return true;
      return (
        item.documentNumber.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.counterparty.toLowerCase().includes(q) ||
        item.classification.toLowerCase().includes(q) ||
        item.disposition.toLowerCase().includes(q) ||
        item.notes.toLowerCase().includes(q) ||
        item.fileName.toLowerCase().includes(q) ||
        item.tabLabel.toLowerCase().includes(q)
      );
    });
  }, [tuArchives, activeTabId, statusFilter, yearFilter, searchQuery]);

  const kpiStats = useMemo(() => {
    const masuk = countsByTab.surat_masuk || 0;
    const keluar = countsByTab.surat_keluar || 0;
    const lainnyaDanKustom = tuArchives.length - masuk - keluar;
    const needFollowUp = tuArchives.filter((d) => d.status === 'Perlu Tindak Lanjut').length;
    return {
      total: tuArchives.length,
      masuk,
      keluar,
      lainnyaDanKustom,
      needFollowUp,
    };
  }, [tuArchives, countsByTab]);

  // Open Upload Modal (create or edit)
  const openCreateArchiveModal = () => {
    const targetTabId = activeTabId === 'all' ? 'surat_masuk' : activeTabId;
    const tabInfo = allCategoryTabs.find((t) => t.id === targetTabId);
    const nextSeq = String((countsByTab[targetTabId] || 0) + 1).padStart(3, '0');
    const year = new Date().getFullYear();
    const suggestedNumber = tabInfo?.codePrefix ? `${tabInfo.codePrefix}/${nextSeq}/${year}` : '';

    setEditingArchive(null);
    setFormTabId(targetTabId);
    setFormDocNumber(suggestedNumber);
    setFormTitle('');
    setFormDocDate(getTodayIsoDate());
    setFormReceivedDate(getTodayIsoDate());
    setFormCounterparty('');
    setFormClassification('Biasa');
    setFormStatus('Tersimpan');
    setFormDisposition('');
    setFormNotes('');
    setFormExternalLink('');
    setFormFileMeta({ fileName: '', fileMimeType: '', fileSizeBytes: 0, fileUrl: '' });
    setFormError(null);
    setUploadProgress(0);
    setArchiveModalOpen(true);
  };

  const openEditArchiveModal = (doc: TuArchiveDocument) => {
    setEditingArchive(doc);
    setFormTabId(doc.tabId);
    setFormDocNumber(doc.documentNumber);
    setFormTitle(doc.title);
    setFormDocDate(doc.documentDate || getTodayIsoDate());
    setFormReceivedDate(doc.receivedDate || '');
    setFormCounterparty(doc.counterparty);
    setFormClassification(doc.classification || 'Biasa');
    setFormStatus(doc.status || 'Tersimpan');
    setFormDisposition(doc.disposition);
    setFormNotes(doc.notes);
    setFormExternalLink(doc.externalLink);
    setFormFileMeta({
      fileName: doc.fileName,
      fileMimeType: doc.fileMimeType,
      fileSizeBytes: doc.fileSizeBytes,
      fileUrl: doc.fileUrl,
    });
    setFormError(null);
    setUploadProgress(0);
    setArchiveModalOpen(true);
  };

  const handleSelectedFile = async (file: File) => {
    setFormError(null);
    setUploadingFile(true);
    setUploadProgress(5);
    try {
      const uploaded = await uploadTuArchiveFile(file, (pct) => setUploadProgress(pct));
      setFormFileMeta(uploaded);
      if (!formTitle.trim()) {
        const cleanTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
        setFormTitle(cleanTitle.slice(0, 180));
      }
      showToast('Berkas berhasil diunggah dan siap disimpan', 'success', uploaded.fileName);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengunggah file arsip.';
      setFormError(msg);
      showToast(msg, 'error');
    } finally {
      setUploadingFile(false);
    }
  };

  const handleSaveArchive = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = formTitle.trim();
    if (cleanTitle.length < 2) {
      setFormError('Judul / Perihal dokumen wajib diisi (minimal 2 karakter).');
      return;
    }
    if (formExternalLink.trim() && !isSafeExternalUrl(formExternalLink)) {
      setFormError('Tautan eksternal harus diawali dengan https:// atau http://');
      return;
    }

    const chosenTab = allCategoryTabs.find((t) => t.id === formTabId) || allCategoryTabs[2];
    setSavingArchive(true);
    setFormError(null);
    try {
      await saveTuArchiveDocument({
        id: editingArchive?.id,
        tabId: chosenTab.id,
        tabLabel: chosenTab.name,
        archiveType: chosenTab.archiveType,
        documentNumber: formDocNumber.trim(),
        title: cleanTitle,
        documentDate: formDocDate.trim(),
        receivedDate: chosenTab.id === 'surat_masuk' ? formReceivedDate.trim() : '',
        counterparty: formCounterparty.trim(),
        classification: formClassification.trim() || 'Biasa',
        disposition: formDisposition.trim(),
        notes: formNotes.trim(),
        fileName: formFileMeta.fileName,
        fileMimeType: formFileMeta.fileMimeType,
        fileSizeBytes: formFileMeta.fileSizeBytes,
        fileUrl: formFileMeta.fileUrl,
        externalLink: formExternalLink.trim(),
        status: formStatus,
        uploadedByName: profile?.name || 'Admin TU',
      });
      setArchiveModalOpen(false);
      if (activeTabId !== 'all' && activeTabId !== chosenTab.id) {
        setActiveTabId(chosenTab.id);
      }
      showToast(
        editingArchive ? 'Arsip TU berhasil diperbarui' : 'Dokumen berhasil diunggah ke arsip TU',
        'success',
        cleanTitle
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan arsip TU.';
      setFormError(msg);
      showToast(msg, 'error');
    } finally {
      setSavingArchive(false);
    }
  };

  // Custom Tab Create / Edit / Delete
  const openCreateTabModal = () => {
    setEditingTab(null);
    setTabName('');
    setTabCodePrefix('');
    setTabDescription('');
    setTabError(null);
    setTabModalOpen(true);
  };

  const openEditTabModal = (tab: AdminTuTab) => {
    setEditingTab(tab);
    setTabName(tab.name);
    setTabCodePrefix(tab.codePrefix);
    setTabDescription(tab.description);
    setTabError(null);
    setTabModalOpen(true);
  };

  const handleSaveCustomTab = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = tabName.trim();
    if (cleanName.length < 2) {
      setTabError('Nama tab minimal 2 karakter.');
      return;
    }
    const duplicate = allCategoryTabs.some(
      (t) =>
        t.name.trim().toLowerCase() === cleanName.toLowerCase() &&
        t.id !== editingTab?.id
    );
    if (duplicate) {
      setTabError('Nama tab tersebut sudah ada di menu Administrasi TU.');
      return;
    }

    setSavingTab(true);
    setTabError(null);
    try {
      const saved = await saveAdminTuTab({
        id: editingTab?.id,
        name: cleanName,
        codePrefix: tabCodePrefix.trim().toUpperCase(),
        description: tabDescription.trim(),
      });
      setTabModalOpen(false);
      setActiveTabId(saved.id);
      showToast(
        editingTab ? 'Tab Administrasi TU diperbarui' : `Tab "${saved.name}" berhasil ditambahkan`,
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan tab kustom TU.';
      setTabError(msg);
      showToast(msg, 'error');
    } finally {
      setSavingTab(false);
    }
  };

  const handleConfirmedDeleteTab = async () => {
    if (!confirmDeleteTab) return;
    setDeletingTab(true);
    try {
      await deleteAdminTuTab(confirmDeleteTab.id);
      if (activeTabId === confirmDeleteTab.id) {
        setActiveTabId('arsip_lainnya');
      }
      showToast(
        `Tab "${confirmDeleteTab.name}" dihapus (arsip di dalamnya dipindahkan aman ke Arsip Lainnya)`,
        'info'
      );
      setConfirmDeleteTab(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus tab TU.', 'error');
    } finally {
      setDeletingTab(false);
    }
  };

  const handleExportExcel = () => {
    if (filteredArchives.length === 0) {
      showToast('Tidak ada data arsip pada tampilan ini untuk diekspor', 'warning');
      return;
    }
    const rows = filteredArchives.map((item, idx) => ({
      No: idx + 1,
      'Tab / Kategori': item.tabLabel,
      'Nomor Surat / Dokumen': item.documentNumber || '-',
      'Tanggal Surat': item.documentDate || '-',
      'Tanggal Diterima': item.receivedDate || '-',
      'Perihal / Judul': item.title,
      'Pengirim / Tujuan / Sumber': item.counterparty || '-',
      'Klasifikasi / Sifat': item.classification || '-',
      Status: item.status,
      Disposisi: item.disposition || '-',
      'Nama File': item.fileName || '-',
      'Tautan Eksternal': item.externalLink || '-',
      Catatan: item.notes || '-',
      'Diunggah Oleh': item.uploadedByName || '-',
    }));
    const suffix = activeCategoryMeta ? activeCategoryMeta.name.replace(/\s+/g, '_') : 'Semua_Arsip';
    exportRecordsToExcel(rows, `Administrasi_TU_${suffix}_${schoolSettings.schoolName.replace(/\s+/g, '_')}`, 'Arsip_TU');
    showToast('Rekap buku agenda Administrasi TU (.xlsx) berhasil diunduh', 'success');
  };

  const counterpartyLabelForTab = (tabId: string) => {
    if (tabId === 'surat_masuk') return 'Pengirim / Instansi Asal';
    if (tabId === 'surat_keluar') return 'Tujuan / Penerima Surat';
    return 'Instansi / Unit Terkait';
  };

  const canPreviewInApp = (doc: TuArchiveDocument) => {
    if (!doc.fileUrl) return false;
    return (
      doc.fileMimeType.startsWith('image/') ||
      doc.fileMimeType === 'application/pdf' ||
      /\.(png|jpe?g|webp|pdf)$/i.test(doc.fileName)
    );
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="font-display font-extrabold text-xl sm:text-2xl text-slate-900 dark:text-white tracking-tight flex items-center gap-2.5">
              <FolderArchive className="w-6 h-6 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <span>Administrasi TU &amp; Upload Arsip Surat</span>
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
              Kelola unggahan Surat Masuk, Surat Keluar, Arsip Lainnya, dan buat tab kustom sendiri sesuai kebutuhan Tata Usaha {schoolSettings.schoolName}.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={openCreateTabModal}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-emerald-600/35 bg-emerald-50 dark:bg-emerald-950/40 text-xs sm:text-sm font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 inline-flex items-center gap-2 transition-colors"
            >
              <FolderPlus className="w-4 h-4" />
              <span>Tambah Tab TU</span>
            </button>
            <button
              type="button"
              onClick={openCreateArchiveModal}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-700 via-emerald-600 to-amber-600 text-white text-xs sm:text-sm font-bold shadow-sm hover:brightness-105 inline-flex items-center gap-2"
            >
              <Upload className="w-4 h-4" />
              <span>Upload Surat / Arsip</span>
            </button>
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Total Arsip TU
            </span>
            <FolderArchive className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <p className="mt-2 text-2xl font-display font-extrabold text-slate-900 dark:text-white tabular-nums">
            {kpiStats.total}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {kpiStats.needFollowUp > 0
              ? `${kpiStats.needFollowUp} perlu tindak lanjut`
              : 'Seluruh arsip tersimpan rapi'}
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Surat Masuk
            </span>
            <Inbox className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          </div>
          <p className="mt-2 text-2xl font-display font-extrabold text-blue-700 dark:text-blue-400 tabular-nums">
            {kpiStats.masuk}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Agenda surat diterima
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Surat Keluar
            </span>
            <Send className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <p className="mt-2 text-2xl font-display font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
            {kpiStats.keluar}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Salinan surat keluar resmi
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Arsip Lainnya &amp; Tab Kustom
            </span>
            <FileText className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          </div>
          <p className="mt-2 text-2xl font-display font-extrabold text-slate-900 dark:text-white tabular-nums">
            {kpiStats.lainnyaDanKustom}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {adminTuTabs.length} tab kustom aktif
          </p>
        </div>
      </div>

      {/* Dynamic Underline Tab Navigation */}
      <div className="rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
        <div className="border-b border-slate-200 dark:border-slate-800 px-3 sm:px-5 pt-2 flex items-center justify-between gap-2 overflow-x-auto">
          <div className="flex items-center gap-1 min-w-max" role="tablist" aria-label="Tab Administrasi TU">
            <button
              type="button"
              role="tab"
              aria-selected={activeTabId === 'all'}
              onClick={() => setActiveTabId('all')}
              className={`px-3.5 py-3 text-xs sm:text-sm font-bold border-b-2 transition-colors whitespace-nowrap inline-flex items-center gap-2 ${
                activeTabId === 'all'
                  ? 'border-emerald-700 dark:border-emerald-400 text-emerald-800 dark:text-emerald-300'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <span>Semua Arsip</span>
              <span className="text-[11px] font-semibold text-slate-400 tabular-nums">
                {countsByTab.all || 0}
              </span>
            </button>

            {allCategoryTabs.map((tab) => {
              const isActive = activeTabId === tab.id;
              const TabIcon =
                tab.id === 'surat_masuk'
                  ? Inbox
                  : tab.id === 'surat_keluar'
                    ? Send
                    : FolderArchive;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveTabId(tab.id)}
                  className={`px-3.5 py-3 text-xs sm:text-sm font-bold border-b-2 transition-colors whitespace-nowrap inline-flex items-center gap-2 ${
                    isActive
                      ? 'border-emerald-700 dark:border-emerald-400 text-emerald-800 dark:text-emerald-300'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <TabIcon className="w-4 h-4 shrink-0" />
                  <span>{tab.name}</span>
                  <span className="text-[11px] font-semibold text-slate-400 tabular-nums">
                    {countsByTab[tab.id] || 0}
                  </span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={openCreateTabModal}
              title="Tambahkan tab kategori baru di menu Administrasi TU"
              className="ml-1 mb-1.5 px-3 py-1.5 rounded-lg border border-dashed border-emerald-600/45 text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 whitespace-nowrap inline-flex items-center gap-1 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Tab</span>
            </button>
          </div>
        </div>

        {/* Active Tab Subheader & Search/Filters */}
        <div className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-display font-bold text-base text-slate-900 dark:text-white flex items-center gap-2">
                <span>{activeCategoryMeta ? activeCategoryMeta.name : 'Semua Arsip Administrasi TU'}</span>
                {activeCategoryMeta?.codePrefix && (
                  <span className="font-mono text-xs font-semibold text-slate-500 dark:text-slate-400">
                    · Kode {activeCategoryMeta.codePrefix}
                  </span>
                )}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {activeCategoryMeta
                  ? activeCategoryMeta.description
                  : 'Menampilkan seluruh arsip Surat Masuk, Surat Keluar, Arsip Lainnya, dan seluruh tab kustom TU.'}
              </p>
            </div>

            {activeCategoryMeta?.isCustom && activeCategoryMeta.customTabObj && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => openEditTabModal(activeCategoryMeta.customTabObj!)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Edit Tab</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteTab(activeCategoryMeta.customTabObj!)}
                  className="px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900/50 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Hapus Tab</span>
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nomor surat, perihal, pengirim/tujuan, disposisi, atau nama file..."
                className="w-full min-h-[44px] pl-10 pr-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Bersihkan pencarian"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'ALL' | TuArchiveStatus)}
                aria-label="Filter status arsip"
                className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100"
              >
                <option value="ALL">Semua Status</option>
                <option value="Tersimpan">Tersimpan</option>
                <option value="Perlu Tindak Lanjut">Perlu Tindak Lanjut</option>
                <option value="Selesai">Selesai</option>
              </select>

              <select
                value={yearFilter}
                onChange={(e) => setYearFilter(e.target.value)}
                aria-label="Filter tahun arsip"
                className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100"
              >
                <option value="ALL">Semua Tahun</option>
                {availableYears.map((y) => (
                  <option key={y} value={y}>
                    Tahun {y}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={handleExportExcel}
                className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 inline-flex items-center gap-2"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>Ekspor Excel</span>
              </button>
            </div>
          </div>

          {/* Archive Table / Empty State */}
          {filteredArchives.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/30 p-10 text-center space-y-3">
              <div className="w-12 h-12 mx-auto rounded-xl bg-emerald-50 dark:bg-emerald-950/50 flex items-center justify-center">
                <Upload className="w-6 h-6 text-emerald-700 dark:text-emerald-400" />
              </div>
              <h4 className="font-display font-bold text-base text-slate-900 dark:text-white">
                Belum Ada Dokumen di Tab {activeCategoryMeta ? activeCategoryMeta.name : 'Ini'}
              </h4>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Unggah file scan PDF, gambar JPG/PNG, Word, Excel, atau tempel tautan Google Drive / Google Docs agar seluruh arsip TU tercatat rapi dan mudah dicari kapan saja.
              </p>
              <div className="pt-1">
                <button
                  type="button"
                  onClick={openCreateArchiveModal}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2"
                >
                  <Upload className="w-4 h-4" />
                  <span>Upload Dokumen Pertama</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/50 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <th className="px-4 py-3">Nomor &amp; Tanggal</th>
                      <th className="px-4 py-3">Perihal &amp; Ringkasan</th>
                      <th className="px-4 py-3">{counterpartyLabelForTab(activeTabId)}</th>
                      <th className="px-4 py-3">Lampiran &amp; Status</th>
                      <th className="px-4 py-3 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                    {filteredArchives.map((item) => {
                      const isConfirming = confirmDeleteArchiveId === item.id;
                      return (
                        <tr
                          key={item.id}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="px-4 py-3.5 align-top whitespace-nowrap">
                            <p className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                              {item.documentNumber || 'Tanpa Nomor'}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                              Tgl: {formatDisplayDate(item.documentDate)}
                            </p>
                            {item.receivedDate && (
                              <p className="text-[11px] text-slate-400 mt-0.5">
                                Diterima: {formatDisplayDate(item.receivedDate)}
                              </p>
                            )}
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {item.classification || 'Biasa'}
                            </p>
                          </td>

                          <td className="px-4 py-3.5 align-top min-w-[230px]">
                            <p className="font-bold text-slate-900 dark:text-white leading-snug">
                              {item.title}
                            </p>
                            {activeTabId === 'all' && (
                              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                                {item.tabLabel}
                              </p>
                            )}
                            {item.disposition && (
                              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                                <span className="font-semibold">Disposisi:</span> {item.disposition}
                              </p>
                            )}
                            {item.notes && (
                              <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1 mt-0.5">
                                {item.notes}
                              </p>
                            )}
                          </td>

                          <td className="px-4 py-3.5 align-top min-w-[160px]">
                            <p className="font-semibold text-slate-800 dark:text-slate-100">
                              {item.counterparty || '-'}
                            </p>
                            <p className="text-[11px] text-slate-400 mt-1">
                              Oleh: {item.uploadedByName || 'Admin TU'}
                            </p>
                          </td>

                          <td className="px-4 py-3.5 align-top min-w-[180px]">
                            <div className="space-y-1.5">
                              <span
                                className={`inline-flex items-center gap-1 text-xs font-bold ${
                                  item.status === 'Selesai'
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : item.status === 'Perlu Tindak Lanjut'
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : 'text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                {item.status === 'Selesai' ? (
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                ) : (
                                  <Clock className="w-3.5 h-3.5" />
                                )}
                                <span>{item.status}</span>
                              </span>

                              {item.fileUrl && (
                                <p className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1.5 truncate max-w-[210px]">
                                  <Paperclip className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                  <span className="truncate" title={item.fileName}>
                                    {item.fileName || 'Lampiran'}
                                  </span>
                                  {item.fileSizeBytes > 0 && (
                                    <span className="text-[10px] text-slate-400 shrink-0">
                                      ({formatBytes(item.fileSizeBytes)})
                                    </span>
                                  )}
                                </p>
                              )}

                              {isSafeExternalUrl(item.externalLink) && (
                                <a
                                  href={item.externalLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  <span>Buka Tautan Drive / Docs</span>
                                </a>
                              )}

                              {!item.fileUrl && !isSafeExternalUrl(item.externalLink) && (
                                <p className="text-[11px] text-slate-400">Tanpa berkas lampiran</p>
                              )}
                            </div>
                          </td>

                          <td className="px-4 py-3.5 align-top text-right whitespace-nowrap">
                            {isConfirming ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={deletingArchiveId === item.id}
                                  onClick={async () => {
                                    setDeletingArchiveId(item.id);
                                    try {
                                      await deleteTuArchiveDocument(item.id);
                                      showToast('Arsip TU berhasil dihapus', 'info', item.title);
                                    } catch (err) {
                                      showToast(
                                        err instanceof Error ? err.message : 'Gagal menghapus arsip TU.',
                                        'error'
                                      );
                                    } finally {
                                      setDeletingArchiveId(null);
                                      setConfirmDeleteArchiveId(null);
                                    }
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 disabled:opacity-50 inline-flex items-center gap-1"
                                >
                                  {deletingArchiveId === item.id ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Trash2 className="w-3.5 h-3.5" />
                                  )}
                                  <span>Hapus</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteArchiveId(null)}
                                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300"
                                >
                                  Batal
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1.5">
                                {canPreviewInApp(item) && (
                                  <button
                                    type="button"
                                    onClick={() => setPreviewDoc(item)}
                                    title="Pratinjau lampiran"
                                    className="px-2.5 py-1.5 rounded-lg border border-emerald-500/35 bg-emerald-50 dark:bg-emerald-950/40 text-xs font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 inline-flex items-center gap-1"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                    <span>Lihat</span>
                                  </button>
                                )}
                                {item.fileUrl && (
                                  <a
                                    href={item.fileUrl}
                                    download={item.fileName || 'arsip_tu'}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title="Unduh file lampiran"
                                    className="px-2.5 py-1.5 rounded-lg border border-sky-500/35 bg-sky-50 dark:bg-sky-950/40 text-xs font-bold text-sky-800 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/50 inline-flex items-center gap-1"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                    <span>Unduh</span>
                                  </a>
                                )}
                                <button
                                  type="button"
                                  onClick={() => openEditArchiveModal(item)}
                                  title="Edit arsip"
                                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteArchiveId(item.id)}
                                  title="Hapus arsip"
                                  className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Modal Upload / Edit Surat & Arsip TU */}
      {archiveModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tu-archive-modal-title"
        >
          <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div>
                <h3
                  id="tu-archive-modal-title"
                  className="font-display font-bold text-lg text-slate-900 dark:text-white"
                >
                  {editingArchive ? 'Edit Arsip Administrasi TU' : 'Upload Surat / Arsip TU Baru'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Catat agenda surat &amp; unggah berkas PDF, gambar, Word, Excel, atau tautan Drive/Docs.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setArchiveModalOpen(false)}
                aria-label="Tutup modal upload"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveArchive} className="px-6 py-5 space-y-4 overflow-y-auto">
              {formError && (
                <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs font-medium text-rose-800 dark:text-rose-200">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Tab / Kategori Arsip <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={formTabId}
                    onChange={(e) => setFormTabId(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                  >
                    {allCategoryTabs.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                        {t.isCustom ? ' (Tab Kustom)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Nomor Surat / Kode Arsip
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    placeholder="Contoh: 421.9/012/PKBM/2026"
                    value={formDocNumber}
                    onChange={(e) => setFormDocNumber(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-sm font-mono text-slate-900 dark:text-white"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Perihal / Judul Dokumen <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={200}
                    placeholder="Contoh: Undangan Rapat Koordinasi Dinas Pendidikan / SK Pengangkatan Tutor"
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Tanggal Surat / Dokumen
                  </label>
                  <input
                    type="date"
                    value={formDocDate}
                    onChange={(e) => setFormDocDate(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                  />
                </div>

                {formTabId === 'surat_masuk' ? (
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Tanggal Diterima TU
                    </label>
                    <input
                      type="date"
                      value={formReceivedDate}
                      onChange={(e) => setFormReceivedDate(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Klasifikasi / Sifat
                    </label>
                    <select
                      value={formClassification}
                      onChange={(e) => setFormClassification(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                    >
                      {CLASSIFICATIONS.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {counterpartyLabelForTab(formTabId)}
                  </label>
                  <input
                    type="text"
                    maxLength={180}
                    placeholder={
                      formTabId === 'surat_masuk'
                        ? 'Contoh: Dinas Pendidikan Kab. Cianjur'
                        : formTabId === 'surat_keluar'
                          ? 'Contoh: Wali Murid Paket C / Korwil'
                          : 'Contoh: Yayasan / Kemendikdasmen'
                    }
                    value={formCounterparty}
                    onChange={(e) => setFormCounterparty(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Status Arsip
                  </label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as TuArchiveStatus)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                  >
                    <option value="Tersimpan">Tersimpan</option>
                    <option value="Perlu Tindak Lanjut">Perlu Tindak Lanjut</option>
                    <option value="Selesai">Selesai</option>
                  </select>
                </div>

                {formTabId === 'surat_masuk' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Klasifikasi / Sifat Surat
                    </label>
                    <select
                      value={formClassification}
                      onChange={(e) => setFormClassification(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                    >
                      {CLASSIFICATIONS.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className={formTabId === 'surat_masuk' ? '' : 'sm:col-span-2'}>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Disposisi / Tindak Lanjut (Opsional)
                  </label>
                  <input
                    type="text"
                    maxLength={300}
                    placeholder="Contoh: Diteruskan ke Kepala PKBM / Wali Kelas"
                    value={formDisposition}
                    onChange={(e) => setFormDisposition(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {/* File Drop Zone */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Unggah Berkas Surat / Scan Arsip (PDF, JPG, PNG, DOCX, XLSX)
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) handleSelectedFile(f);
                  }}
                />
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDraggingFile(true);
                  }}
                  onDragLeave={() => setIsDraggingFile(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDraggingFile(false);
                    const f = e.dataTransfer.files?.[0];
                    if (f) handleSelectedFile(f);
                  }}
                  className={`rounded-xl border-2 border-dashed p-4 transition-colors ${
                    isDraggingFile
                      ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40'
                      : 'border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40'
                  }`}
                >
                  {uploadingFile ? (
                    <div className="py-3 text-center space-y-2">
                      <Loader2 className="w-6 h-6 mx-auto animate-spin text-emerald-600" />
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Mengunggah berkas... {uploadProgress}%
                      </p>
                      <div className="w-48 h-1.5 mx-auto rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                        <div
                          className="h-full bg-emerald-600 transition-all"
                          style={{ width: `${uploadProgress}%` }}
                        />
                      </div>
                    </div>
                  ) : formFileMeta.fileUrl ? (
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-emerald-100 dark:bg-emerald-900/50 flex items-center justify-center shrink-0">
                          <Paperclip className="w-4 h-4 text-emerald-700 dark:text-emerald-300" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {formFileMeta.fileName || 'Berkas terlampir'}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {formatBytes(formFileMeta.fileSizeBytes)} · Siap disimpan
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800"
                        >
                          Ganti File
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setFormFileMeta({
                              fileName: '',
                              fileMimeType: '',
                              fileSizeBytes: 0,
                              fileUrl: '',
                            })
                          }
                          aria-label="Hapus lampiran file"
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="text-center py-2 space-y-2">
                      <Upload className="w-6 h-6 mx-auto text-slate-400" />
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        Tarik &amp; lepas file surat di sini, atau{' '}
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="font-bold text-emerald-700 dark:text-emerald-400 underline"
                        >
                          pilih dari perangkat
                        </button>
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Mendukung PDF, JPG, PNG, WebP, Word (.docx), dan Excel (.xlsx)
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Optional Google Drive / Docs External Link */}
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Tautan Google Drive / Google Docs (Opsional)
                </label>
                <div className="relative">
                  <Link2 className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="url"
                    maxLength={500}
                    placeholder="https://docs.google.com/document/d/... atau tautan Google Drive"
                    value={formExternalLink}
                    onChange={(e) => setFormExternalLink(e.target.value)}
                    className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Catatan Tambahan (Opsional)
                </label>
                <textarea
                  rows={2}
                  maxLength={2000}
                  placeholder="Lokasi map fisik, ringkasan isi surat, atau keterangan tambahan..."
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  disabled={savingArchive || uploadingFile}
                  onClick={() => setArchiveModalOpen(false)}
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingArchive || uploadingFile}
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-bold shadow-sm disabled:opacity-60 inline-flex items-center gap-2"
                >
                  {savingArchive ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Upload className="w-4 h-4" />
                  )}
                  <span>{editingArchive ? 'Simpan Perubahan' : 'Simpan ke Arsip TU'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Tambah / Edit Tab Kustom TU */}
      {tabModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tu-tab-modal-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <h3
                id="tu-tab-modal-title"
                className="font-display font-bold text-base sm:text-lg text-slate-900 dark:text-white"
              >
                {editingTab ? 'Edit Tab Administrasi TU' : 'Tambah Tab Baru di Administrasi TU'}
              </h3>
              <button
                type="button"
                onClick={() => setTabModalOpen(false)}
                aria-label="Tutup modal tab"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCustomTab} className="px-6 py-5 space-y-4">
              {tabError && (
                <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs font-medium text-rose-800 dark:text-rose-200">
                  {tabError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Nama Tab Baru <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={60}
                  placeholder="Contoh: SK & Legalitas, Akreditasi, Keuangan BOS, Notulen"
                  value={tabName}
                  onChange={(e) => setTabName(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Kode / Prefiks Nomor Arsip (Opsional)
                </label>
                <input
                  type="text"
                  maxLength={20}
                  placeholder="Contoh: SK, AKR, KEU, MOU"
                  value={tabCodePrefix}
                  onChange={(e) => setTabCodePrefix(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-sm font-mono uppercase text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Deskripsi Singkat Tab (Opsional)
                </label>
                <textarea
                  rows={2}
                  maxLength={240}
                  placeholder="Penjelasan jenis dokumen yang disimpan di tab ini..."
                  value={tabDescription}
                  onChange={(e) => setTabDescription(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={savingTab}
                  onClick={() => setTabModalOpen(false)}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingTab}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 disabled:opacity-60"
                >
                  {savingTab ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                  <span>{editingTab ? 'Simpan Tab' : 'Tambahkan Tab'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Hapus Tab Kustom */}
      {confirmDeleteTab && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl p-6 space-y-4">
            <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
              Hapus Tab &ldquo;{confirmDeleteTab.name}&rdquo;?
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Tab ini akan dihapus dari daftar Administrasi TU. Seluruh dokumen yang sudah diunggah di dalam tab ini akan{' '}
              <strong>dipindahkan secara otomatis dan aman ke tab Arsip Lainnya</strong> sehingga tidak ada berkas yang hilang.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deletingTab}
                onClick={() => setConfirmDeleteTab(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingTab}
                onClick={handleConfirmedDeleteTab}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                {deletingTab ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                <span>Ya, Hapus Tab</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Pratinjau Lampiran In-App */}
      {previewDoc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-4xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-bold text-sm text-slate-900 dark:text-white truncate">
                  {previewDoc.title}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {previewDoc.fileName} · {formatBytes(previewDoc.fileSizeBytes)}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={previewDoc.fileUrl}
                  download={previewDoc.fileName || 'arsip_tu'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh</span>
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewDoc(null)}
                  aria-label="Tutup pratinjau"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 bg-slate-100 dark:bg-slate-950 p-4 overflow-auto flex items-center justify-center min-h-[60vh]">
              {previewDoc.fileMimeType.startsWith('image/') ||
              /\.(png|jpe?g|webp)$/i.test(previewDoc.fileName) ? (
                <img
                  src={previewDoc.fileUrl}
                  alt={previewDoc.title}
                  className="max-w-full max-h-[75vh] object-contain rounded-lg shadow"
                />
              ) : (
                <iframe
                  src={previewDoc.fileUrl}
                  title={previewDoc.title}
                  className="w-full h-[75vh] rounded-lg bg-white border border-slate-200"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
