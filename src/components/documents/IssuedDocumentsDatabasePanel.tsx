import React, { useMemo, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Clock,
  Database,
  Download,
  ExternalLink,
  FileEdit,
  FilePlus2,
  FileText,
  Loader2,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { IssuedDocument, IssuedDocumentTemplateId, UserRole } from '../../types/siakad';

const TEMPLATE_LABELS: Record<IssuedDocumentTemplateId, string> = {
  surat_aktif: 'Surat Keterangan Aktif',
  biodata_murid: 'Biodata Induk Murid',
  daftar_rombel: 'Daftar Rombel & Murid',
  surat_tugas: 'Surat Tugas Tutor',
  lainnya: 'Dokumen Lainnya',
};

const KOP_STYLE_LABELS: Record<IssuedDocument['kopLineStyle'], string> = {
  classic_double: 'Kop 3-Lapis',
  modern_accent: 'Kop Hijau-Emas',
  single_bold: 'Kop Tunggal',
  double_slim: 'Kop Ganda Tipis',
  none: 'Tanpa Garis Kop',
};

export interface IssuedDocumentsDatabasePanelProps {
  documents: IssuedDocument[];
  currentUserUid: string;
  effectiveRole: UserRole;
  activeEditingId: string | null;
  onCreateNew: () => void;
  onOpenInEditor: (doc: IssuedDocument) => void;
  onOpenGoogleDocs?: (doc: IssuedDocument) => void;
  onDownloadPdf: (doc: IssuedDocument) => Promise<void>;
  onDelete: (doc: IssuedDocument) => Promise<void>;
}

export const IssuedDocumentsDatabasePanel: React.FC<IssuedDocumentsDatabasePanelProps> = ({
  documents,
  currentUserUid,
  effectiveRole,
  activeEditingId,
  onCreateNew,
  onOpenInEditor,
  onOpenGoogleDocs,
  onDownloadPdf,
  onDelete,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [templateFilter, setTemplateFilter] = useState<'ALL' | IssuedDocumentTemplateId>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'Terbit' | 'Draft'>('ALL');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const stats = useMemo(() => {
    const now = new Date();
    const monthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const issuedCount = documents.filter((d) => d.status === 'Terbit').length;
    const draftCount = documents.filter((d) => d.status === 'Draft').length;
    const thisMonthCount = documents.filter((d) => (d.createdAt || '').startsWith(monthPrefix)).length;
    return {
      total: documents.length,
      issuedCount,
      draftCount,
      thisMonthCount,
    };
  }, [documents]);

  const filteredDocuments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return documents.filter((doc) => {
      if (templateFilter !== 'ALL' && doc.templateId !== templateFilter) return false;
      if (statusFilter !== 'ALL' && doc.status !== statusFilter) return false;
      if (!q) return true;
      return (
        doc.documentNumber.toLowerCase().includes(q) ||
        doc.documentTitle.toLowerCase().includes(q) ||
        doc.recipientName.toLowerCase().includes(q) ||
        doc.recipientMeta.toLowerCase().includes(q) ||
        doc.issuedByName.toLowerCase().includes(q) ||
        doc.bodyText.toLowerCase().includes(q) ||
        doc.openingText.toLowerCase().includes(q)
      );
    });
  }, [documents, searchQuery, templateFilter, statusFilter]);

  const canDeleteDoc = (doc: IssuedDocument) =>
    effectiveRole === 'admin' ||
    effectiveRole === 'kepala_pkbm' ||
    doc.ownerUid === currentUserUid;

  const formatTimestamp = (iso: string) => {
    try {
      return new Intl.DateTimeFormat('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(iso));
    } catch {
      return iso;
    }
  };

  return (
    <div className="space-y-5">
      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Total Arsip Surat
            </span>
            <Database className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <p className="mt-2 text-2xl font-display font-extrabold text-slate-900 dark:text-white tabular-nums">
            {stats.total}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Tersimpan di database lembaga
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Surat Sudah Terbit
            </span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <p className="mt-2 text-2xl font-display font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
            {stats.issuedCount}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Resmi dicetak / diterbitkan
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Draft Tersimpan
            </span>
            <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          </div>
          <p className="mt-2 text-2xl font-display font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">
            {stats.draftCount}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Siap dilanjutkan penyuntingan
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Terbit Bulan Ini
            </span>
            <Archive className="w-4 h-4 text-sky-600 dark:text-sky-400" />
          </div>
          <p className="mt-2 text-2xl font-display font-extrabold text-slate-900 dark:text-white tabular-nums">
            {stats.thisMonthCount}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Arsip periode berjalan
          </p>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 p-4 shadow-sm space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nomor surat, judul, nama warga belajar/tutor, atau isi surat..."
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
              value={templateFilter}
              onChange={(e) =>
                setTemplateFilter(e.target.value as 'ALL' | IssuedDocumentTemplateId)
              }
              aria-label="Filter jenis dokumen"
              className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100"
            >
              <option value="ALL">Semua Jenis Surat</option>
              <option value="surat_aktif">Surat Keterangan Aktif</option>
              <option value="biodata_murid">Biodata Induk Murid</option>
              <option value="daftar_rombel">Daftar Rombel &amp; Murid</option>
              <option value="surat_tugas">Surat Tugas Tutor</option>
              <option value="lainnya">Dokumen Lainnya</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'Terbit' | 'Draft')}
              aria-label="Filter status surat"
              className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100"
            >
              <option value="ALL">Semua Status</option>
              <option value="Terbit">Sudah Terbit</option>
              <option value="Draft">Draft</option>
            </select>

            <button
              type="button"
              onClick={onCreateNew}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-700 via-emerald-600 to-amber-600 text-white text-xs sm:text-sm font-bold shadow-sm hover:brightness-105 inline-flex items-center gap-2"
            >
              <FilePlus2 className="w-4 h-4" />
              <span>Buat Surat Baru</span>
            </button>
          </div>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          Menampilkan <strong className="text-slate-800 dark:text-slate-200">{filteredDocuments.length}</strong> dari{' '}
          <strong className="text-slate-800 dark:text-slate-200">{documents.length}</strong> surat tersimpan di database.
        </p>
      </div>

      {/* Table / Empty State */}
      {filteredDocuments.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 flex items-center justify-center">
            <FileText className="w-7 h-7 text-emerald-700 dark:text-emerald-400" />
          </div>
          <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
            {documents.length === 0
              ? 'Belum Ada Surat Tersimpan di Database'
              : 'Surat Tidak Ditemukan'}
          </h3>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {documents.length === 0
              ? 'Setiap surat yang Anda simpan, cetak, atau unduh dari menu Cetak Dokumen A4 akan tercatat otomatis di database arsip ini agar mudah dicari, diedit ulang, dan dicetak kembali.'
              : 'Coba ubah kata kunci pencarian atau filter jenis dan status surat di atas.'}
          </p>
          <div className="pt-1">
            <button
              type="button"
              onClick={onCreateNew}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-700 text-white text-xs sm:text-sm font-bold hover:bg-emerald-800 inline-flex items-center gap-2"
            >
              <FilePlus2 className="w-4 h-4" />
              <span>Mulai Buat Surat Pertama</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/50 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="px-4 py-3">Nomor &amp; Status</th>
                  <th className="px-4 py-3">Judul &amp; Jenis Surat</th>
                  <th className="px-4 py-3">Penerima / Subjek</th>
                  <th className="px-4 py-3">Tanggal &amp; Penerbit</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {filteredDocuments.map((doc) => {
                  const isActiveEditing = activeEditingId === doc.id;
                  const isConfirmingDelete = confirmDeleteId === doc.id;
                  return (
                    <tr
                      key={doc.id}
                      className={`transition-colors ${
                        isActiveEditing
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/30'
                          : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="px-4 py-3.5 align-top whitespace-nowrap">
                        <p className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                          {doc.documentNumber || 'Tanpa Nomor'}
                        </p>
                        <div className="mt-1.5 flex items-center gap-1.5">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold ${
                              doc.status === 'Terbit'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300'
                            }`}
                          >
                            {doc.status}
                          </span>
                          <span className="text-[10px] text-slate-400 font-medium">
                            {KOP_STYLE_LABELS[doc.kopLineStyle] || 'Kop 3-Lapis'}
                          </span>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top min-w-[220px]">
                        <p className="font-bold text-slate-900 dark:text-white leading-snug">
                          {doc.documentTitle}
                        </p>
                        <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium mt-0.5">
                          {TEMPLATE_LABELS[doc.templateId] || 'Dokumen Resmi'}
                          {doc.googleDocUrl && (
                            <span className="text-blue-600 dark:text-blue-400">
                              {' '}
                              · Google Docs tertaut
                            </span>
                          )}
                        </p>
                        {doc.bodyText && (
                          <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1 mt-1">
                            {doc.bodyText}
                          </p>
                        )}
                      </td>

                      <td className="px-4 py-3.5 align-top min-w-[180px]">
                        <p className="font-semibold text-slate-800 dark:text-slate-100">
                          {doc.recipientName || 'Umum / Lembaga'}
                        </p>
                        {doc.recipientMeta && (
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {doc.recipientMeta}
                          </p>
                        )}
                      </td>

                      <td className="px-4 py-3.5 align-top whitespace-nowrap">
                        <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                          {doc.city ? `${doc.city}, ` : ''}
                          {doc.dateLabel || '-'}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Oleh: {doc.issuedByName || '-'}
                        </p>
                        <p className="text-[10px] text-slate-400 mt-0.5">
                          Diperbarui: {formatTimestamp(doc.updatedAt)}
                        </p>
                      </td>

                      <td className="px-4 py-3.5 align-top text-right whitespace-nowrap">
                        {isConfirmingDelete ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={deletingId === doc.id}
                              onClick={async () => {
                                setDeletingId(doc.id);
                                try {
                                  await onDelete(doc);
                                } finally {
                                  setDeletingId(null);
                                  setConfirmDeleteId(null);
                                }
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 disabled:opacity-50 inline-flex items-center gap-1"
                            >
                              {deletingId === doc.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                              <span>Hapus</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onOpenInEditor(doc)}
                              className="px-3 py-1.5 rounded-lg border border-emerald-500/35 bg-emerald-50 dark:bg-emerald-950/40 text-xs font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 inline-flex items-center gap-1.5"
                            >
                              <FileEdit className="w-3.5 h-3.5" />
                              <span>Buka &amp; Edit</span>
                            </button>
                            {effectiveRole !== 'murid' && onOpenGoogleDocs && (
                              <button
                                type="button"
                                onClick={() => onOpenGoogleDocs(doc)}
                                title={
                                  doc.googleDocUrl
                                    ? 'Buka atau kelola tautan Google Docs'
                                    : 'Edit surat ini di Google Docs dengan format A4 rapi'
                                }
                                className="px-2.5 py-1.5 rounded-lg border border-blue-500/35 bg-blue-50 dark:bg-blue-950/40 text-xs font-bold text-blue-800 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 inline-flex items-center gap-1"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                <span>Google Docs</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={downloadingId === doc.id}
                              onClick={async () => {
                                setDownloadingId(doc.id);
                                try {
                                  await onDownloadPdf(doc);
                                } finally {
                                  setDownloadingId(null);
                                }
                              }}
                              title="Unduh PDF Resmi"
                              className="px-2.5 py-1.5 rounded-lg border border-sky-500/35 bg-sky-50 dark:bg-sky-950/40 text-xs font-bold text-sky-800 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/50 disabled:opacity-50 inline-flex items-center gap-1"
                            >
                              {downloadingId === doc.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Download className="w-3.5 h-3.5" />
                              )}
                              <span>PDF</span>
                            </button>
                            {canDeleteDoc(doc) && (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(doc.id)}
                                title="Hapus dari Database"
                                aria-label={`Hapus surat ${doc.documentNumber || doc.documentTitle}`}
                                className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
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
  );
};
