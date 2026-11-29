import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CopyPlus,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  LogOut,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  connectGoogleWorkspaceAccount,
  createFormattedGoogleDocFromLetter,
  disconnectGoogleWorkspaceAccount,
  GoogleWorkspaceStatus,
  readGoogleDocParagraphs,
  subscribeGoogleWorkspaceAuth,
  updateExistingGoogleDocFromLetter,
} from '../../services/googleDocsService';
import { ExportAdminDocumentParams } from '../../utils/documentExportUtils';

export interface GoogleDocsModalProps {
  isOpen: boolean;
  onClose: () => void;
  documentTitle: string;
  documentNumber: string;
  linkedGoogleDocId?: string;
  linkedGoogleDocUrl?: string;
  onBuildExportParams: () => ExportAdminDocumentParams;
  onLinkGoogleDoc: (docId: string, docUrl: string) => Promise<void>;
  onApplyPulledBodyText?: (text: string) => void;
}

const GoogleLogoSvg: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
    />
  </svg>
);

export const GoogleDocsModal: React.FC<GoogleDocsModalProps> = ({
  isOpen,
  onClose,
  documentTitle,
  documentNumber,
  linkedGoogleDocId,
  linkedGoogleDocUrl,
  onBuildExportParams,
  onLinkGoogleDoc,
  onApplyPulledBodyText,
}) => {
  const [wsStatus, setWsStatus] = useState<GoogleWorkspaceStatus>({
    connected: false,
    account: null,
  });
  const [connecting, setConnecting] = useState(false);
  const [busyAction, setBusyAction] = useState<'create' | 'update' | 'pull' | null>(null);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [activeDocId, setActiveDocId] = useState<string>(linkedGoogleDocId || '');
  const [activeDocUrl, setActiveDocUrl] = useState<string>(linkedGoogleDocUrl || '');

  const [pulledPreview, setPulledPreview] = useState<{
    title: string;
    paragraphs: string[];
  } | null>(null);

  useEffect(() => {
    return subscribeGoogleWorkspaceAuth(setWsStatus);
  }, []);

  useEffect(() => {
    if (isOpen) {
      setActiveDocId(linkedGoogleDocId || '');
      setActiveDocUrl(
        linkedGoogleDocUrl ||
          (linkedGoogleDocId ? `https://docs.google.com/document/d/${linkedGoogleDocId}/edit` : '')
      );
      setConfirmOverwrite(false);
      setErrorMsg(null);
      setSuccessMsg(null);
      setPulledPreview(null);
    }
  }, [isOpen, linkedGoogleDocId, linkedGoogleDocUrl]);

  if (!isOpen) return null;

  const hasLinkedDoc = Boolean(activeDocId && activeDocUrl);

  const handleConnectGoogle = async () => {
    setConnecting(true);
    setErrorMsg(null);
    try {
      await connectGoogleWorkspaceAccount();
      setSuccessMsg('Akun Google berhasil terhubung. Anda siap membuat dan mengedit surat di Google Docs.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghubungkan akun Google.');
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnectGoogle = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    await disconnectGoogleWorkspaceAccount();
  };

  const handleCreateGoogleDoc = async () => {
    setBusyAction('create');
    setErrorMsg(null);
    setSuccessMsg(null);
    setConfirmOverwrite(false);
    try {
      const exportParams = onBuildExportParams();
      const created = await createFormattedGoogleDocFromLetter(exportParams);
      setActiveDocId(created.docId);
      setActiveDocUrl(created.docUrl);
      await onLinkGoogleDoc(created.docId, created.docUrl);
      setSuccessMsg(
        'Dokumen Google Docs berformat A4 resmi berhasil dibuat & ditautkan ke Database Surat. Klik tombol "Buka & Edit di Google Docs" di bawah.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat dokumen di Google Docs.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmedOverwriteGoogleDoc = async () => {
    if (!activeDocId) return;
    setBusyAction('update');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const exportParams = onBuildExportParams();
      const updated = await updateExistingGoogleDocFromLetter(activeDocId, exportParams);
      setActiveDocUrl(updated.docUrl);
      await onLinkGoogleDoc(updated.docId, updated.docUrl);
      setConfirmOverwrite(false);
      setSuccessMsg(
        'Isi dokumen Google Docs berhasil diperbarui sesuai format terbaru dari SIAKAD.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui dokumen Google Docs.');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePullTextFromGoogleDoc = async () => {
    if (!activeDocId) return;
    setBusyAction('pull');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await readGoogleDocParagraphs(activeDocId);
      if (res.paragraphs.length === 0) {
        setErrorMsg('Tidak ditemukan paragraf teks pada dokumen Google Docs yang tertaut.');
      } else {
        setPulledPreview(res);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal membaca isi teks dari Google Docs.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleApplyPulledText = () => {
    if (!pulledPreview || !onApplyPulledBodyText) return;
    onApplyPulledBodyText(pulledPreview.paragraphs.join('\n\n'));
    setSuccessMsg('Teks dari Google Docs berhasil diterapkan ke isi surat di Editor SIAKAD.');
    setPulledPreview(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="google-docs-modal-title"
    >
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200/80 dark:border-blue-800/60 flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            </div>
            <div className="min-w-0">
              <h3
                id="google-docs-modal-title"
                className="font-display font-bold text-base sm:text-lg text-slate-900 dark:text-white leading-tight"
              >
                Edit Surat di Google Docs
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                {documentTitle || 'Surat Resmi PKBM'}
                {documentNumber ? ` · No. ${documentNumber}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup jendela Google Docs"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-5 overflow-y-auto">
          {/* Format summary */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/40 p-3.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Surat akan dikonversi otomatis ke format <strong className="text-slate-900 dark:text-white">Google Docs A4 resmi</strong> lengkap dengan Kop Surat, logo lembaga, garis kop, font Times New Roman 12pt, tabel rapi, margin tata naskah dinas (kiri 2,5 cm · atas/kanan/bawah 2 cm), dan blok tanda tangan.
          </div>

          {/* Account connection section */}
          {!wsStatus.connected ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 text-center space-y-3.5">
              <div className="space-y-1">
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  Hubungkan Akun Google Anda
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  Masuk dengan akun Google untuk menyimpan dan mengedit surat resmi langsung di Google Docs. Sesi login Admin SIAKAD Anda tetap aman dan tidak akan keluar.
                </p>
              </div>
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={handleConnectGoogle}
                  disabled={connecting}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold shadow-sm transition-colors disabled:opacity-60 inline-flex items-center gap-3"
                >
                  {connecting ? (
                    <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
                  ) : (
                    <GoogleLogoSvg className="w-5 h-5" />
                  )}
                  <span>{connecting ? 'Menghubungkan...' : 'Sign in with Google'}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Connected Google Account Bar */}
              <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/30 px-4 py-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200 truncate">
                      Terhubung ke Google Docs
                    </p>
                    <p className="text-[11px] text-emerald-700 dark:text-emerald-400 truncate">
                      {wsStatus.account?.email}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleDisconnectGoogle}
                  disabled={busyAction !== null}
                  className="px-2.5 py-1.5 rounded-lg border border-emerald-300/80 dark:border-emerald-800 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/50 inline-flex items-center gap-1 shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Ganti Akun</span>
                </button>
              </div>

              {/* Action panel depending on linked state */}
              {!hasLinkedDoc ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Surat ini belum memiliki tautan Google Docs. Klik tombol di bawah untuk membuat dokumen Google Docs baru yang langsung rapi dan tersimpan ke Database Surat.
                  </p>
                  <button
                    type="button"
                    onClick={handleCreateGoogleDoc}
                    disabled={busyAction !== null}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold shadow-sm disabled:opacity-60 inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    {busyAction === 'create' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <FileText className="w-4 h-4" />
                    )}
                    <span>
                      {busyAction === 'create'
                        ? 'Menyiapkan Google Docs Format A4...'
                        : 'Buat & Siapkan di Google Docs'}
                    </span>
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Primary Open in Google Docs Link (Standard <a>, no window.open) */}
                  <div className="rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/50 dark:bg-blue-950/30 p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-slate-900 dark:text-white">
                          Dokumen Google Docs Siap Diedit
                        </p>
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                          Tautan dokumen sudah tersimpan otomatis di Database Surat sehingga Anda dapat membukanya kembali kapan saja.
                        </p>
                      </div>
                    </div>

                    <a
                      href={activeDocUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold shadow-sm inline-flex items-center justify-center gap-2 transition-colors"
                    >
                      <ExternalLink className="w-4 h-4" />
                      <span>Buka &amp; Edit di Google Docs</span>
                    </a>
                  </div>

                  {/* Secondary Sync Actions */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg(null);
                        setConfirmOverwrite(true);
                      }}
                      disabled={busyAction !== null}
                      className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                      <span>Perbarui Google Docs dari SIAKAD</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleCreateGoogleDoc}
                      disabled={busyAction !== null}
                      className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                    >
                      {busyAction === 'create' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CopyPlus className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      )}
                      <span>Buat Salinan Google Docs Baru</span>
                    </button>
                  </div>

                  {onApplyPulledBodyText && (
                    <button
                      type="button"
                      onClick={handlePullTextFromGoogleDoc}
                      disabled={busyAction !== null}
                      className="w-full min-h-[40px] px-3.5 py-2 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/30 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/50 text-xs font-semibold text-emerald-800 dark:text-emerald-300 disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                    >
                      {busyAction === 'pull' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      <span>Tarik Perubahan Teks dari Google Docs ke Editor SIAKAD</span>
                    </button>
                  )}

                  {/* Explicit Confirmation Dialog before Overwriting Existing Google Doc */}
                  {confirmOverwrite && (
                    <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 p-4 space-y-3">
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                        <div className="text-xs text-amber-950 dark:text-amber-200 space-y-1">
                          <p className="font-bold">Konfirmasi Pembaruan Google Docs</p>
                          <p>
                            Tindakan ini akan menimpa seluruh isi dokumen Google Docs yang tertaut dengan versi surat terbaru dari Editor SIAKAD. Perubahan manual yang belum disalin dari Google Docs akan tergantikan. Lanjutkan?
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmOverwrite(false)}
                          disabled={busyAction === 'update'}
                          className="px-3.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 text-xs font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100/70 dark:hover:bg-amber-900/50"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          onClick={handleConfirmedOverwriteGoogleDoc}
                          disabled={busyAction === 'update'}
                          className="px-4 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60"
                        >
                          {busyAction === 'update' ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <RefreshCw className="w-3.5 h-3.5" />
                          )}
                          <span>Ya, Timpa Google Docs</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Pulled Text Preview */}
                  {pulledPreview && (
                    <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold text-slate-900 dark:text-white">
                          Pratinjau Teks dari Google Docs ({pulledPreview.paragraphs.length} paragraf)
                        </p>
                        <button
                          type="button"
                          onClick={() => setPulledPreview(null)}
                          className="text-xs text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                        >
                          Tutup
                        </button>
                      </div>
                      <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-3 text-xs text-slate-700 dark:text-slate-200 space-y-2">
                        {pulledPreview.paragraphs.map((p, idx) => (
                          <p key={idx}>{p}</p>
                        ))}
                      </div>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setPulledPreview(null)}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          onClick={handleApplyPulledText}
                          className="px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold"
                        >
                          Terapkan ke Isi Surat SIAKAD
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Feedback banners */}
          {errorMsg && (
            <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs text-rose-800 dark:text-rose-200">
              {errorMsg}
            </div>
          )}
          {successMsg && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-200">
              {successMsg}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Selesai
          </button>
        </div>
      </div>
    </div>
  );
};
