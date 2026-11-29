import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Headphones,
  Home,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  WifiOff,
  Wrench,
} from 'lucide-react';
import {
  buildSupportWhatsAppUrl,
  SUPPORT_WHATSAPP_DISPLAY,
} from '../../utils/supportWhatsApp';

interface AutoDiagnosisResult {
  rootCause: string;
  autoFixAction: string;
  steps: string[];
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  stack: string;
  showDetails: boolean;
  diagnosing: boolean;
  diagnosis: AutoDiagnosisResult | null;
  autoHealedMessage: string;
}

interface ParsedFriendlyError {
  title: string;
  description: string;
  category: 'permission' | 'network' | 'quota' | 'general';
  detailText: string;
}

function classifyFriendlyError(rawMessage: string): ParsedFriendlyError {
  let detailText = rawMessage;
  let coreMsg = rawMessage;

  try {
    const parsed = JSON.parse(rawMessage);
    if (parsed?.error) {
      coreMsg = String(parsed.error);
      detailText = `Operasi: ${parsed.operationType || '-'}\nPath: ${parsed.path || '-'}\nPesan: ${parsed.error}`;
    }
  } catch {
    // plain string
  }

  const lower = coreMsg.toLowerCase();

  if (
    lower.includes('permission_denied') ||
    lower.includes('missing or insufficient permissions') ||
    lower.includes('permission-denied')
  ) {
    return {
      title: 'Akses Data Dibatasi',
      description:
        'Akun Anda hanya diizinkan mengakses data milik sendiri atau kelas yang Anda ampu. Jika memerlukan akses tambahan, silakan hubungi Admin PKBM.',
      category: 'permission',
      detailText,
    };
  }

  if (
    lower.includes('offline') ||
    lower.includes('network') ||
    lower.includes('failed to fetch') ||
    lower.includes('unavailable')
  ) {
    return {
      title: 'Gangguan Koneksi Jaringan',
      description:
        'Sistem kesulitan terhubung ke server SIAKAD. Pastikan koneksi internet Anda stabil, lalu coba pulihkan kembali.',
      category: 'network',
      detailText,
    };
  }

  if (lower.includes('quota') || lower.includes('429') || lower.includes('rate limit')) {
    return {
      title: 'Layanan AI Sedang Padat',
      description:
        'Batas permintaan layanan kecerdasan buatan sedang tercapai sementara. Tunggu beberapa saat lalu coba kembali.',
      category: 'quota',
      detailText,
    };
  }

  return {
    title: 'Terjadi Kendala Sementara',
    description:
      'Maaf, sistem mengalami kendala tak terduga saat memuat halaman ini. Data Anda tetap aman tersimpan. Anda dapat menjalankan pemulihan otomatis atau menghubungi dukungan WhatsApp.',
    category: 'general',
    detailText,
  };
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      message: '',
      stack: '',
      showDetails: false,
      diagnosing: false,
      diagnosis: null,
      autoHealedMessage: '',
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      message: error?.message || 'Terjadi kesalahan pada aplikasi.',
      stack: error?.stack || '',
      diagnosis: null,
      autoHealedMessage: '',
    };
  }

  componentDidCatch(error: Error) {
    console.error('ErrorBoundary menangkap kesalahan:', error);
    void this.runAutoDiagnose(error?.message || '', error?.stack || '');
  }

  private runAutoDiagnose = async (errorMessage: string, stackTrace: string) => {
    this.setState({ diagnosing: true });
    try {
      const resp = await fetch('/api/system/auto-diagnose', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          errorMessage,
          stackTrace,
          currentPath: typeof window !== 'undefined' ? window.location.pathname : '/',
          userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
        }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as AutoDiagnosisResult;
        if (data?.rootCause) {
          this.setState({ diagnosis: data, diagnosing: false });
          return;
        }
      }
    } catch {
      // Fall back to local diagnostic guidance if offline
    }
    this.setState({ diagnosing: false });
  };

  private handleAutoRepairAndRecover = () => {
    try {
      // Clear potentially corrupted transient UI caches without touching auth/offline queue
      const keysToClear = [
        'siakad_pkbm_local_cache_v1',
        'siakad_global_program_filter_v1',
      ];
      keysToClear.forEach((k) => {
        try {
          window.localStorage.removeItem(k);
        } catch {
          // Ignore storage error
        }
      });
    } catch {
      // Ignore storage error
    }
    this.setState({
      hasError: false,
      message: '',
      stack: '',
      showDetails: false,
      diagnosis: null,
      autoHealedMessage: 'Cache tampilan disegarkan otomatis.',
    });
  };

  private handleGoHome = () => {
    try {
      window.history.pushState({}, '', '/');
    } catch {
      // Ignore history error
    }
    window.location.href = '/';
  };

  render() {
    if (this.state.hasError) {
      const info = classifyFriendlyError(this.state.message);
      const waReportUrl = buildSupportWhatsAppUrl({
        context: `Gangguan Aplikasi (${typeof window !== 'undefined' ? window.location.pathname : '/'})`,
        customMessage: `Halo Admin Support SIAKAD, aplikasi mengalami kendala pada halaman ${
          typeof window !== 'undefined' ? window.location.pathname : '/'
        }.\nRingkasan Error: ${info.detailText.slice(0, 260)}\nMohon bantuannya.`,
      });

      return (
        <div className="min-h-screen flex items-center justify-center p-4 sm:p-6 bg-[#FAFAF7] dark:bg-[#0B1110]">
          <div className="max-w-lg w-full rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-2xl">
            <div
              className={`w-14 h-14 rounded-2xl flex items-center justify-center mb-5 ${
                info.category === 'permission'
                  ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                  : info.category === 'network'
                    ? 'bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300'
                    : 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-400'
              }`}
            >
              {info.category === 'permission' ? (
                <ShieldAlert className="w-7 h-7" />
              ) : info.category === 'network' ? (
                <WifiOff className="w-7 h-7" />
              ) : (
                <AlertTriangle className="w-7 h-7" />
              )}
            </div>

            <h2 className="font-display font-extrabold text-xl text-slate-900 dark:text-white">
              {info.title}
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {info.description}
            </p>

            {/* Auto-Diagnosis Panel */}
            <div className="mt-4 rounded-xl border border-emerald-200/80 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5 space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                {this.state.diagnosing ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : (
                  <Sparkles className="w-4 h-4 shrink-0" />
                )}
                <span>
                  {this.state.diagnosing
                    ? 'Menganalisis penyebab gangguan secara otomatis...'
                    : 'Hasil Diagnosa & Pemulihan Otomatis'}
                </span>
              </div>

              {this.state.diagnosis ? (
                <div className="space-y-1.5 text-xs text-slate-700 dark:text-slate-200">
                  <p className="font-semibold">{this.state.diagnosis.rootCause}</p>
                  <ul className="space-y-1 pl-1">
                    {this.state.diagnosis.steps.map((step, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                        <span>{step}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                !this.state.diagnosing && (
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Klik <strong>Pulihkan Otomatis</strong> untuk menyegarkan cache tampilan dan
                    memulihkan sesi Anda dengan aman.
                  </p>
                )
              )}
            </div>

            {/* Collapsible technical details */}
            <div className="mt-3">
              <button
                type="button"
                onClick={() => this.setState((prev) => ({ showDetails: !prev.showDetails }))}
                className="min-h-[36px] inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400 transition-colors"
              >
                {this.state.showDetails ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
                <span>
                  {this.state.showDetails ? 'Sembunyikan Detail Teknis' : 'Lihat Detail Teknis'}
                </span>
              </button>

              {this.state.showDetails && (
                <pre className="mt-2 p-3 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-[11px] font-mono text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
                  {info.detailText}
                </pre>
              )}
            </div>

            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={this.handleAutoRepairAndRecover}
                className="min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-emerald-700 via-emerald-600 to-amber-600 text-white text-sm font-bold shadow-sm hover:brightness-105 inline-flex items-center justify-center gap-2 transition-all"
              >
                <Wrench className="w-4 h-4 shrink-0" />
                <span>Pulihkan Otomatis</span>
              </button>

              <button
                type="button"
                onClick={this.handleGoHome}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Home className="w-4 h-4 shrink-0" />
                <span>Kembali ke Dasbor</span>
              </button>
            </div>

            {/* Direct WhatsApp Support */}
            <a
              href={waReportUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 w-full min-h-[44px] px-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300/80 dark:border-emerald-700/70 text-emerald-900 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
            >
              <Headphones className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Ada Gangguan? Hubungi WhatsApp {SUPPORT_WHATSAPP_DISPLAY}</span>
            </a>

            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-2 w-full min-h-[40px] px-4 rounded-xl text-xs font-semibold text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Muat Ulang Penuh Browser</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
