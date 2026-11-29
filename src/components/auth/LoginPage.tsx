import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { getDoc } from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Building2,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Headphones,
  KeyRound,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
  User,
  UserCog,
} from 'lucide-react';
import {
  DEFAULT_PKBM_LOGIN_BANNER,
  getDefaultInstitutionLogo,
  resolveSchoolLogo,
} from '../../assets/branding';
import {
  ANIMATION_EASE,
  ANIMATION_SPRINGS,
  ERROR_SHAKE_VARIANTS,
  scaledDuration,
  useAdaptiveMotion,
} from '../../config/animations';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { db, normalizeUsername } from '../../lib/firebase';
import {
  getTenantStorageKey,
  INSTITUTION_CONFIGS,
  INSTITUTION_LIST,
  InstitutionId,
  isDemoPlaceholderSchoolName,
  tenantDoc,
} from '../../lib/institution';
import {
  GALLERY_SLOT_IDS,
  mergeGalleryPhotosWithDefaults,
  readCachedPublicGalleryPhotos,
  writeCachedPublicGalleryPhotos,
} from '../../data/activityGalleryDefaults';
import { ActivityGalleryPhoto } from '../../types/siakad';
import { ActivityPhotoShowcase } from '../gallery/ActivityPhotoShowcase';
import { LoginAuthSkeleton } from '../ui/SkeletonLoader';
import { PWAInstallButton } from '../pwa/PWAInstallButton';
import {
  buildSupportWhatsAppUrl,
  SUPPORT_WHATSAPP_DISPLAY,
} from '../../utils/supportWhatsApp';
import { SoundControlMenu } from '../ui/SoundControlMenu';
import {
  playError,
  playLoginClick,
  playTabClick,
} from '../../utils/soundEffects';

const PUBLIC_BRANDING_CACHE_BASE = 'siakad_public_branding_v1';

interface PublicInstitutionBranding {
  logoUrl: string;
  schoolName: string;
  slogan: string;
}

function readCachedInstitutionBranding(instId: InstitutionId): PublicInstitutionBranding {
  const fallback = INSTITUTION_CONFIGS[instId];
  const defaultLogo = getDefaultInstitutionLogo(instId);
  try {
    const cached = localStorage.getItem(getTenantStorageKey(PUBLIC_BRANDING_CACHE_BASE, instId));
    if (cached) {
      const parsed = JSON.parse(cached) as {
        logoUrl?: string;
        schoolName?: string;
        slogan?: string;
      };
      const cachedName =
        typeof parsed.schoolName === 'string' &&
        parsed.schoolName.trim() &&
        !(instId === 'annur_karisma' && isDemoPlaceholderSchoolName(parsed.schoolName))
          ? parsed.schoolName.trim()
          : fallback.name;
      return {
        logoUrl: resolveSchoolLogo(parsed.logoUrl, instId),
        schoolName: cachedName,
        slogan: parsed.slogan || fallback.slogan,
      };
    }
  } catch {
    // Ignore cache error
  }
  return {
    logoUrl: defaultLogo,
    schoolName: fallback.name,
    slogan: fallback.slogan,
  };
}

export const LoginPage: React.FC = () => {
  const {
    institutionId,
    institutionConfig,
    setInstitutionId,
    loginWithUsername,
    setupFirstAdmin,
    setupCompleted,
    setupStatusByInstitution,
    checkingSetup,
    cooldownSeconds,
  } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { showToast } = useToast();
  const motionProfile = useAdaptiveMotion();

  // Login Form States
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Branding & Logo terpisah untuk KEDUA lembaga (PKBM ANNUR KARISMA & PKBM AN-NAILA)
  const [brandingMap, setBrandingMap] = useState<
    Record<InstitutionId, PublicInstitutionBranding>
  >(() => ({
    annur_karisma: readCachedInstitutionBranding('annur_karisma'),
    an_naila: readCachedInstitutionBranding('an_naila'),
  }));
  const activeBranding = brandingMap[institutionId];
  const logoUrl = activeBranding.logoUrl;
  const schoolName = activeBranding.schoolName;
  const schoolSlogan = activeBranding.slogan;

  const [galleryPhotos, setGalleryPhotos] = useState<ActivityGalleryPhoto[]>(() =>
    readCachedPublicGalleryPhotos(institutionId)
  );

  // First-time Admin Setup States
  const [adminName, setAdminName] = useState('');
  const [adminUsername, setAdminUsername] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');
  const [showSetupPassword, setShowSetupPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [needsEmailProviderHint, setNeedsEmailProviderHint] = useState(false);

  const handleSelectInstitution = (nextInst: InstitutionId) => {
    if (nextInst === institutionId || submitting) return;
    playTabClick();
    setInstitutionId(nextInst);
    setUsername('');
    setPassword('');
    setAdminName('');
    setAdminUsername('');
    setAdminPassword('');
    setAdminConfirmPassword('');
    setErrorMessage(null);
    setNeedsEmailProviderHint(false);
  };

  useEffect(() => {
    try {
      document.title = `SIAKAD ${schoolName}`;
      let link = document.querySelector<HTMLLinkElement>("link[rel='icon']");
      if (!link) {
        link = document.createElement('link');
        link.rel = 'icon';
        document.head.appendChild(link);
      }
      link.href = logoUrl || getDefaultInstitutionLogo(institutionId);
    } catch {
      // Ignore DOM favicon error
    }
  }, [logoUrl, institutionId, schoolName]);

  // Muat logo & identitas publik KEDUA lembaga secara paralel agar logo masing-masing tampil terpisah di laman depan
  useEffect(() => {
    let active = true;
    const institutions: InstitutionId[] = ['annur_karisma', 'an_naila'];

    Promise.all(
      institutions.map(async (inst) => {
        const fallbackCfg = INSTITUTION_CONFIGS[inst];
        try {
          const snap = await getDoc(tenantDoc(db, inst, 'school_branding', 'main'));
          if (!snap.exists()) return null;
          const d = snap.data();
          const nextLogo = resolveSchoolLogo(
            typeof d.logoUrl === 'string' ? d.logoUrl : '',
            inst
          );
          const rawName = typeof d.schoolName === 'string' ? d.schoolName.trim() : '';
          const nextName =
            rawName && !(inst === 'annur_karisma' && isDemoPlaceholderSchoolName(rawName))
              ? rawName
              : fallbackCfg.name;
          const nextSlogan =
            typeof d.slogan === 'string' && d.slogan.trim()
              ? d.slogan.trim()
              : fallbackCfg.slogan;
          const resolvedBranding: PublicInstitutionBranding = {
            logoUrl: nextLogo,
            schoolName: nextName,
            slogan: nextSlogan,
          };
          try {
            localStorage.setItem(
              getTenantStorageKey(PUBLIC_BRANDING_CACHE_BASE, inst),
              JSON.stringify(resolvedBranding)
            );
          } catch {
            // Ignore quota
          }
          return { inst, branding: resolvedBranding };
        } catch {
          return null;
        }
      })
    ).then((results) => {
      if (!active) return;
      setBrandingMap((prev) => {
        const next = { ...prev };
        for (const item of results) {
          if (item) {
            next[item.inst] = item.branding;
          }
        }
        return next;
      });
    });

    return () => {
      active = false;
    };
  }, []);

  // Muat galeri foto kegiatan belajar khusus lembaga yang sedang dipilih
  useEffect(() => {
    let active = true;
    setGalleryPhotos(readCachedPublicGalleryPhotos(institutionId));

    Promise.all(
      GALLERY_SLOT_IDS.map((slotId) =>
        getDoc(tenantDoc(db, institutionId, 'gallery_photos', slotId))
          .then((snap) => {
            if (!snap.exists()) return null;
            const data = snap.data();
            return {
              id: snap.id,
              slotIndex: Number(data.slotIndex || 1) as 1 | 2 | 3 | 4 | 5,
              title: typeof data.title === 'string' ? data.title : '',
              caption: typeof data.caption === 'string' ? data.caption : '',
              paketLabel: typeof data.paketLabel === 'string' ? data.paketLabel : '',
              imageUrl: typeof data.imageUrl === 'string' ? data.imageUrl : '',
              updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : undefined,
            };
          })
          .catch(() => null)
      )
    )
      .then((results) => {
        if (!active) return;
        const validRemote = results.filter(
          (item): item is NonNullable<typeof item> => item !== null
        );
        const merged = mergeGalleryPhotosWithDefaults(validRemote);
        setGalleryPhotos(merged);
        writeCachedPublicGalleryPhotos(merged, institutionId);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [institutionId]);

  const isLocked = cooldownSeconds > 0;
  const isAnNaila = institutionId === 'an_naila';

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLocked || submitting) return;

    playLoginClick();
    setErrorMessage(null);
    setNeedsEmailProviderHint(false);
    setSubmitting(true);

    const res = await loginWithUsername(username, password, institutionId);
    setSubmitting(false);

    if (!res.ok) {
      playError();
      setErrorMessage(res.error || 'Username atau password salah.');
      if (res.needsEmailProviderEnable) {
        setNeedsEmailProviderHint(true);
      }
      return;
    }

    showToast(`Berhasil masuk ke SIAKAD ${schoolName}`, 'success', undefined, { silent: true });
  };

  const handleSetupAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    playLoginClick();
    setErrorMessage(null);
    setNeedsEmailProviderHint(false);

    if (adminPassword !== adminConfirmPassword) {
      playError();
      setErrorMessage('Konfirmasi password tidak cocok.');
      return;
    }

    setSubmitting(true);
    const res = await setupFirstAdmin({
      name: adminName,
      username: adminUsername,
      password: adminPassword,
      institutionId,
    });
    setSubmitting(false);

    if (!res.ok) {
      playError();
      setErrorMessage(res.error || 'Gagal membuat akun Admin pertama.');
      if (res.needsEmailProviderEnable) {
        setNeedsEmailProviderHint(true);
      }
      return;
    }

    showToast(
      `Akun Admin pertama ${institutionConfig.name} berhasil dibuat dan sistem setup telah dikunci.`,
      'success',
      undefined,
      { silent: true }
    );
  };

  return (
    <div className="min-h-screen w-full grid grid-cols-1 lg:grid-cols-12 bg-[#FAFAF7] dark:bg-[#0B1110]">
      {/* Kiri: Gradien Hijau-Emas dengan Logo, Identitas Lembaga Aktif & Galeri KBM */}
      <div className="relative lg:col-span-6 xl:col-span-7 overflow-hidden min-h-[280px] lg:min-h-screen flex flex-col justify-between p-7 sm:p-10 xl:p-14 text-white">
        <img
          src={DEFAULT_PKBM_LOGIN_BANNER}
          alt={`Suasana ruang belajar ${schoolName}`}
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div
          aria-hidden="true"
          className={`absolute -inset-6 bg-gradient-to-br ${
            isAnNaila
              ? 'from-teal-950/95 via-emerald-900/88 to-amber-700/80'
              : 'from-emerald-950/95 via-emerald-900/85 to-amber-700/80'
          } transition-colors duration-500 ${
            motionProfile.reducedMotion ? '' : 'animate-gradient-drift'
          }`}
        />

        {/* Logo & Nama Lembaga Aktif (Terpisah: PKBM ANNUR KARISMA / PKBM AN-NAILA) */}
        <motion.div
          key={`hero-brand-${institutionId}`}
          initial={motionProfile.reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
          animate={motionProfile.reducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1 }}
          transition={{ duration: scaledDuration(0.32), ease: ANIMATION_EASE.smoothOut }}
          className="relative z-10 flex items-center gap-3.5 sm:gap-4"
        >
          <div className="w-15 h-15 sm:w-16 sm:h-16 rounded-2xl overflow-hidden bg-white p-1.5 shadow-lg shrink-0 flex items-center justify-center border-2 border-amber-300 ring-2 ring-amber-300/35">
            <img
              src={resolveSchoolLogo(logoUrl, institutionId)}
              alt={`Lambang ${schoolName}`}
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain rounded-xl"
            />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold tracking-wider text-amber-300 uppercase">
              {institutionConfig.locationBadge}
            </p>
            <h2 className="font-display font-extrabold text-xl sm:text-2xl xl:text-[26px] tracking-tight text-white leading-snug">
              {schoolName}
            </h2>
          </div>
        </motion.div>

        {/* Slogan, Portal Akademik 2 Lembaga (Logo Terpisah), Galeri KBM & Program Pendidikan */}
        <div className="relative z-10 max-w-2xl mt-6 lg:mt-5 space-y-5">
          <div>
            <h1 className="font-display font-extrabold text-2xl sm:text-3xl xl:text-[34px] leading-[1.16] tracking-tight text-balance">
              {schoolSlogan}
            </h1>
            <p className="mt-2 text-xs sm:text-sm text-emerald-50/90 leading-relaxed max-w-xl">
              Portal akademik resmi {schoolName} untuk pengelolaan data warga belajar, tutor,
              rombel, presensi, kelas online, tugas AI, ujian daring, hingga rapor Kurikulum Merdeka.
            </p>
          </div>

          {/* Kartu Portal Akademik 2 Lembaga dengan Logo Terpisah di Laman Depan */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px] font-bold tracking-wider uppercase text-amber-200/95">
              <span>Portal Akademik Lembaga</span>
              <span className="font-medium normal-case text-emerald-100/80">
                Klik lembaga untuk masuk portal
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {INSTITUTION_LIST.map((inst) => {
                const isSelected = inst.id === institutionId;
                const instBrand = brandingMap[inst.id];
                const instLogo = resolveSchoolLogo(instBrand.logoUrl, inst.id);
                return (
                  <button
                    key={`hero-portal-${inst.id}`}
                    type="button"
                    disabled={submitting}
                    onClick={() => handleSelectInstitution(inst.id)}
                    className={`group text-left rounded-2xl p-3.5 border backdrop-blur-md transition-all flex items-center gap-3.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                      isSelected
                        ? 'bg-white/20 border-amber-300/80 shadow-lg shadow-black/20 ring-1 ring-amber-300/40'
                        : 'bg-black/20 border-white/15 hover:bg-white/15 hover:border-white/35'
                    }`}
                  >
                    <div className="w-13 h-13 rounded-xl bg-white p-1.5 shadow-md border border-white/60 shrink-0 flex items-center justify-center overflow-hidden">
                      <img
                        src={instLogo}
                        alt={`Logo ${instBrand.schoolName}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                          Portal Akademik
                        </span>
                        {isSelected ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-950 bg-amber-300 px-2 py-0.5 rounded-md shrink-0">
                            <CheckCircle2 className="w-3 h-3" />
                            Aktif
                          </span>
                        ) : (
                          <ArrowRight className="w-3.5 h-3.5 text-white/60 group-hover:text-amber-300 group-hover:translate-x-0.5 transition-all shrink-0" />
                        )}
                      </div>
                      <p className="mt-0.5 font-display font-extrabold text-sm text-white leading-tight truncate">
                        {instBrand.schoolName}
                      </p>
                      <p className="mt-0.5 text-[11px] text-emerald-100/80 truncate">
                        {inst.accentTagline}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <ActivityPhotoShowcase
            photos={galleryPhotos}
            variant="login"
            schoolName={schoolName}
          />

          <div className="pt-4 border-t border-white/20 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs sm:text-sm font-medium text-amber-200">
            <span className="inline-flex items-center gap-1.5">
              <BookOpen className="w-4 h-4" />
              Paket A (Setara SD)
            </span>
            <span aria-hidden="true" className="text-white/40">
              ·
            </span>
            <span>Paket B (Setara SMP)</span>
            <span aria-hidden="true" className="text-white/40">
              ·
            </span>
            <span>Paket C (Setara SMA)</span>
          </div>
        </div>
      </div>

      {/* Kanan: Pemilih Portal 2 Lembaga + Form Login / Setup Admin Pertama */}
      <div className="lg:col-span-6 xl:col-span-5 flex flex-col justify-center px-5 py-8 sm:px-10 lg:px-12 xl:px-14 relative">
        <div className="absolute top-5 right-5 flex items-center gap-2 z-30">
          <SoundControlMenu variant="login" />

          <motion.button
            type="button"
            data-no-lift
            onClick={() => {
              playTabClick();
              toggleTheme();
            }}
            whileTap={motionProfile.reducedMotion ? undefined : { scale: 0.93 }}
            aria-label={theme === 'dark' ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
            className="min-h-[44px] min-w-[44px] rounded-xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 flex items-center justify-center text-slate-700 dark:text-amber-300 shadow-sm hover:bg-emerald-50 dark:hover:bg-slate-800 transition-colors overflow-hidden"
          >
          <AnimatePresence mode="wait" initial={false}>
            {theme === 'dark' ? (
              <motion.span
                key="login-sun"
                initial={
                  motionProfile.reducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, rotate: -90, scale: 0.6 }
                }
                animate={
                  motionProfile.reducedMotion
                    ? { opacity: 1 }
                    : { opacity: 1, rotate: 0, scale: 1 }
                }
                exit={
                  motionProfile.reducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, rotate: 90, scale: 0.6 }
                }
                transition={ANIMATION_SPRINGS.tactile}
                className="inline-flex"
              >
                <Sun className="w-5 h-5" />
              </motion.span>
            ) : (
              <motion.span
                key="login-moon"
                initial={
                  motionProfile.reducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, rotate: 90, scale: 0.6 }
                }
                animate={
                  motionProfile.reducedMotion
                    ? { opacity: 1 }
                    : { opacity: 1, rotate: 0, scale: 1 }
                }
                exit={
                  motionProfile.reducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, rotate: -90, scale: 0.6 }
                }
                transition={ANIMATION_SPRINGS.tactile}
                className="inline-flex"
              >
                <Moon className="w-5 h-5" />
              </motion.span>
            )}
          </AnimatePresence>
          </motion.button>
        </div>

        <div className="w-full max-w-md mx-auto space-y-4">
          {/* Menu Pilihan Portal Akademik 2 Lembaga (Logo Terpisah) */}
          <div className="rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 p-3 shadow-sm">
            <div className="flex items-center justify-between gap-2 px-1 mb-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                <Building2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>Pilih Portal Akademik &amp; Login</span>
              </div>
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Logo &amp; Data Terpisah
              </span>
            </div>

            <div
              role="tablist"
              aria-label="Pilih Portal Akademik Lembaga PKBM"
              className="grid grid-cols-2 gap-2.5"
            >
              {INSTITUTION_LIST.map((inst) => {
                const isSelected = inst.id === institutionId;
                const isReady = setupStatusByInstitution[inst.id];
                const instBrand = brandingMap[inst.id];
                const instLogo = resolveSchoolLogo(instBrand.logoUrl, inst.id);
                return (
                  <button
                    key={inst.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    disabled={submitting}
                    onClick={() => handleSelectInstitution(inst.id)}
                    className={`group relative text-left rounded-xl p-2.5 border transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                      isSelected
                        ? 'border-emerald-600 dark:border-emerald-500 bg-emerald-50/90 dark:bg-emerald-950/50 shadow-sm'
                        : 'border-slate-200 dark:border-slate-800 bg-[#FAFAF7] dark:bg-slate-800/40 hover:border-emerald-300 dark:hover:border-emerald-700'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="w-10 h-10 rounded-lg bg-white border border-slate-200 dark:border-slate-700 p-1 shrink-0 flex items-center justify-center overflow-hidden shadow-xs">
                        <img
                          src={instLogo}
                          alt={`Logo ${instBrand.schoolName}`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-contain"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[10px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-400 truncate">
                            Portal Akademik
                          </span>
                          {isSelected && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          )}
                        </div>
                        <span
                          className={`block text-xs font-extrabold tracking-tight leading-snug truncate ${
                            isSelected
                              ? 'text-emerald-900 dark:text-emerald-200'
                              : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {instBrand.schoolName}
                        </span>
                        <p
                          className={`mt-0.5 text-[10px] leading-tight truncate ${
                            isSelected
                              ? 'text-emerald-700/90 dark:text-emerald-300/80'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {!checkingSetup && !isReady
                            ? 'Perlu Setup Admin Awal'
                            : inst.subtitle}
                        </p>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <motion.div
            key={`${institutionId}-${checkingSetup ? 'loading' : setupCompleted ? 'login' : 'setup'}`}
            initial={motionProfile.reducedMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
            animate={motionProfile.reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
            transition={{ duration: scaledDuration(0.28), ease: ANIMATION_EASE.smoothOut }}
          >
            {checkingSetup ? (
              <LoginAuthSkeleton />
            ) : !setupCompleted ? (
              /* Halaman Setup Admin Pertama khusus Lembaga yang dipilih */
              <div className="rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 p-6 sm:p-7 shadow-sm">
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-12 h-12 rounded-xl bg-white border border-emerald-200 dark:border-emerald-800 p-1.5 flex items-center justify-center shrink-0 shadow-xs overflow-hidden">
                    <img
                      src={resolveSchoolLogo(logoUrl, institutionId)}
                      alt={`Logo ${schoolName}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="min-w-0">
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold tracking-wider text-amber-700 dark:text-amber-400">
                      <UserCog className="w-3.5 h-3.5 shrink-0" />
                      INISIALISASI SATU KALI · {schoolName}
                    </span>
                    <h2 className="font-display font-extrabold text-xl text-slate-900 dark:text-white tracking-tight truncate">
                      Setup Admin {schoolName}
                    </h2>
                  </div>
                </div>

                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed mb-5">
                  Belum ada akun Administrator terdaftar untuk{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {schoolName}
                  </strong>
                  . Buat akun Admin utama untuk mengelola data siswa, tutor, dan rombel lembaga ini.
                </p>

                <form onSubmit={handleSetupAdminSubmit} className="space-y-4">
                  <div>
                    <label
                      htmlFor="setup-admin-name"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Nama Lengkap Admin {schoolName}
                    </label>
                    <input
                      id="setup-admin-name"
                      type="text"
                      required
                      value={adminName}
                      onChange={(e) => setAdminName(e.target.value)}
                      placeholder={
                        isAnNaila
                          ? 'Contoh: Admin PKBM An-Naila'
                          : 'Contoh: Rizky Pratama, S.Kom.'
                      }
                      className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="setup-admin-username"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Username Admin (huruf kecil, tanpa spasi)
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="setup-admin-username"
                        type="text"
                        required
                        autoComplete="username"
                        value={adminUsername}
                        onChange={(e) => setAdminUsername(normalizeUsername(e.target.value))}
                        placeholder={isAnNaila ? 'contoh: admin.annaila' : 'contoh: admin.pkbm'}
                        className="w-full min-h-[46px] pl-10 pr-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-sm font-mono text-slate-900 dark:text-white placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="setup-admin-password"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Password Awal (minimal 6 karakter)
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="setup-admin-password"
                        type={showSetupPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        autoComplete="new-password"
                        value={adminPassword}
                        onChange={(e) => setAdminPassword(e.target.value)}
                        placeholder="Masukkan password admin"
                        className="w-full min-h-[46px] pl-10 pr-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowSetupPassword((p) => !p)}
                        aria-label={showSetupPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      >
                        {showSetupPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="setup-admin-confirm"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Ulangi Password
                    </label>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="setup-admin-confirm"
                        type={showSetupPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        autoComplete="new-password"
                        value={adminConfirmPassword}
                        onChange={(e) => setAdminConfirmPassword(e.target.value)}
                        placeholder="Ulangi password admin"
                        className="w-full min-h-[46px] pl-10 pr-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                      />
                    </div>
                  </div>

                  <AnimatePresence>
                    {errorMessage && (
                      <motion.div
                        key={errorMessage}
                        role="alert"
                        variants={motionProfile.reducedMotion ? undefined : ERROR_SHAKE_VARIANTS}
                        initial="initial"
                        animate="animate"
                        exit="exit"
                        className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 p-3.5 text-xs text-rose-800 dark:text-rose-200 leading-relaxed space-y-1"
                      >
                        <p className="font-semibold flex items-center gap-1.5">
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          <span>{errorMessage}</span>
                        </p>
                        {needsEmailProviderHint && (
                          <p className="text-[11px] opacity-90">
                            Pastikan provider <strong>Email/Password</strong> sudah diaktifkan pada
                            Firebase Console → Authentication → Sign-in method.
                          </p>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-emerald-700 via-emerald-600 to-amber-600 text-white text-sm font-bold shadow-md shadow-emerald-900/15 hover:brightness-105 active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-60 whitespace-nowrap"
                  >
                    <span>
                      {submitting
                        ? 'Membuat Akun Admin...'
                        : `Aktifkan Admin ${schoolName}`}
                    </span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </button>
                </form>
              </div>
            ) : (
              /* Form Login Standar khusus Lembaga Terpilih */
              <div className="rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 p-6 sm:p-7 shadow-sm">
                <div className="mb-5">
                  <div className="flex items-center gap-3.5 mb-3">
                    <div className="w-12 h-12 rounded-xl bg-white border border-emerald-200 dark:border-emerald-800 p-1.5 shrink-0 flex items-center justify-center overflow-hidden shadow-xs">
                      <img
                        src={resolveSchoolLogo(logoUrl, institutionId)}
                        alt={`Logo ${schoolName}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[11px] font-semibold">
                        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">Portal Akademik · {schoolName}</span>
                      </div>
                      <h2 className="mt-1 font-display font-extrabold text-xl sm:text-2xl text-slate-900 dark:text-white tracking-tight leading-tight truncate">
                        Masuk ke {schoolName}
                      </h2>
                    </div>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                    Masukkan username dan password akun{' '}
                    <strong className="text-slate-800 dark:text-slate-200">{schoolName}</strong>{' '}
                    yang diberikan oleh admin lembaga.
                  </p>
                </div>

                <form onSubmit={handleLoginSubmit} className="space-y-4">
                  <div className="floating-field">
                    <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
                    <input
                      id="siakad-username"
                      type="text"
                      required
                      autoComplete="username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/\s+/g, ''))}
                      placeholder=" "
                      disabled={isLocked}
                      className="w-full min-h-[54px] pt-4 pb-1.5 pl-10 pr-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-sm font-mono text-slate-900 dark:text-white focus-visible:outline-none disabled:opacity-60 transition-all"
                    />
                    <label htmlFor="siakad-username" className="floating-field-label">
                      Username (NIS / nama.tutor)
                    </label>
                  </div>

                  <div className="floating-field">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
                    <input
                      id="siakad-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder=" "
                      disabled={isLocked}
                      className="w-full min-h-[54px] pt-4 pb-1.5 pl-10 pr-12 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus-visible:outline-none disabled:opacity-60 transition-all"
                    />
                    <label htmlFor="siakad-password" className="floating-field-label">
                      Password
                    </label>
                    <button
                      type="button"
                      data-no-lift
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {isLocked && (
                    <div
                      role="alert"
                      className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 p-3.5 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2.5"
                    >
                      <Clock className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                      <div>
                        <p className="font-bold">Jeda Keamanan Aktif</p>
                        <p className="tabular-nums">
                          Terlalu banyak percobaan gagal. Silakan coba lagi dalam{' '}
                          <span className="font-bold">{cooldownSeconds}</span> detik.
                        </p>
                      </div>
                    </div>
                  )}

                  <AnimatePresence>
                    {errorMessage && !isLocked && (
                      <motion.div
                        key={errorMessage}
                        role="alert"
                        variants={motionProfile.reducedMotion ? undefined : ERROR_SHAKE_VARIANTS}
                        initial="initial"
                        animate="animate"
                        exit="exit"
                        className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 p-3.5 text-xs text-rose-800 dark:text-rose-200 leading-relaxed"
                      >
                        <p className="font-semibold flex items-center gap-1.5">
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          <span>{errorMessage}</span>
                        </p>
                        {needsEmailProviderHint && (
                          <p className="mt-1.5 text-[11px] opacity-90">
                            Aktifkan sign-in method <strong>Email/Password</strong> di Firebase
                            Console → Authentication.
                          </p>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <button
                    type="submit"
                    disabled={submitting || isLocked}
                    className="siakad-btn-interactive btn-ripple w-full min-h-[48px] rounded-xl bg-gradient-to-r from-emerald-700 via-emerald-600 to-amber-600 text-white text-sm font-bold shadow-md shadow-emerald-900/15 hover:brightness-105 flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap"
                  >
                    <span>
                      {submitting
                        ? 'Memverifikasi...'
                        : isLocked
                          ? `Tunggu (${cooldownSeconds} dtk)`
                          : `Masuk ke ${schoolName}`}
                    </span>
                    {!isLocked && <ArrowRight className="w-4 h-4 shrink-0" />}
                  </button>
                </form>

                <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                  <PWAInstallButton
                    variant="banner"
                    logoUrl={logoUrl}
                    schoolName={schoolName}
                    institutionId={institutionId}
                  />
                  <a
                    href={buildSupportWhatsAppUrl({
                      institutionName: schoolName,
                      context: 'Halaman Login / Kendala Akun',
                    })}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/45 border border-emerald-200 dark:border-emerald-800/70 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-emerald-900 dark:text-emerald-200 transition-colors flex items-center justify-center gap-2.5 text-xs font-bold"
                  >
                    <Headphones className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>
                      Ada gangguan / lupa password? Hubungi WA{' '}
                      <strong className="underline">{SUPPORT_WHATSAPP_DISPLAY}</strong>
                    </span>
                  </a>
                </div>
              </div>
            )}
          </motion.div>
        </div>
      </div>
    </div>
  );
};
