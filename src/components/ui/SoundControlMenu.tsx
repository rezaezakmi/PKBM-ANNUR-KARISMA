import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  Check,
  LayoutGrid,
  LogIn,
  Music2,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { createDropdownVariants, useAdaptiveMotion } from '../../config/animations';
import {
  getSoundSettings,
  playLoginSuccess,
  playMenuClick,
  playNotification,
  playTabClick,
  setSoundEnabled,
  setSoundTheme,
  setSoundVolume,
  SOUND_THEMES,
  SoundSettings,
  SoundThemeId,
  subscribeSoundSettings,
} from '../../utils/soundEffects';

interface SoundControlMenuProps {
  /** Compact button style for Header or Login top-right toolbar */
  variant?: 'header' | 'login';
}

export const SoundControlMenu: React.FC<SoundControlMenuProps> = ({ variant = 'header' }) => {
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState<SoundSettings>(() => getSoundSettings());
  const containerRef = useRef<HTMLDivElement>(null);
  const motionProfile = useAdaptiveMotion();
  const dropdownVariants = createDropdownVariants(motionProfile);

  useEffect(() => {
    return subscribeSoundSettings(setSettings);
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const handleToggleOpen = () => {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen && settings.enabled) {
      playTabClick();
    }
  };

  const handleSelectTheme = (themeId: SoundThemeId) => {
    setSoundTheme(themeId, true);
  };

  const volumePercent = Math.round(settings.volume * 100);
  const activeThemeMeta =
    SOUND_THEMES.find((t) => t.id === settings.theme) || SOUND_THEMES[0];

  return (
    <div ref={containerRef} className="relative">
      <motion.button
        type="button"
        data-no-lift
        data-sound="none"
        onClick={handleToggleOpen}
        whileTap={motionProfile.reducedMotion ? undefined : { scale: 0.93 }}
        title={
          settings.enabled
            ? `Efek Suara Aktif (${activeThemeMeta.name}) — Klik untuk atur`
            : 'Efek Suara Nonaktif — Klik untuk aktifkan'
        }
        aria-label="Pengaturan efek suara dan notifikasi"
        aria-expanded={open}
        className={`relative min-h-[44px] min-w-[44px] rounded-xl border border-emerald-950/10 dark:border-white/10 ${
          variant === 'login'
            ? 'bg-white dark:bg-slate-900 shadow-sm'
            : 'bg-white/90 dark:bg-slate-900/80'
        } flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
          settings.enabled
            ? 'text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-slate-800'
            : 'text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
        }`}
      >
        {settings.enabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
        {settings.enabled && (
          <span
            aria-hidden="true"
            className="absolute top-2 right-2 w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900"
          />
        )}
      </motion.button>

      <AnimatePresence>
        {open && (
          <motion.div
            variants={dropdownVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            style={{ transformOrigin: 'top right' }}
            className="fixed sm:absolute left-4 right-4 sm:left-auto sm:right-0 top-[70px] sm:top-auto sm:mt-2 w-auto sm:w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md shadow-2xl p-4 z-50"
          >
            {/* Header + Master Toggle */}
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                  <Music2 className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="font-display font-bold text-sm text-slate-900 dark:text-white leading-tight truncate">
                    Efek Suara &amp; Notifikasi
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {settings.enabled ? `Tema: ${activeThemeMeta.name}` : 'Mode senyap aktif'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                data-sound="none"
                role="switch"
                aria-checked={settings.enabled}
                onClick={() => setSoundEnabled(!settings.enabled)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                  settings.enabled
                    ? 'bg-emerald-600'
                    : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
                    settings.enabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* Volume Slider */}
            <div className="mt-3">
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  Volume Suara
                </span>
                <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {settings.enabled ? `${volumePercent}%` : '0%'}
                </span>
              </div>
              <input
                type="range"
                min={10}
                max={100}
                step={5}
                value={volumePercent}
                onChange={(e) => setSoundVolume(Number(e.target.value) / 100)}
                onMouseUp={() => playTabClick(true)}
                onTouchEnd={() => playTabClick(true)}
                aria-label="Atur volume efek suara"
                className="w-full h-2 rounded-lg appearance-none cursor-pointer accent-emerald-600 bg-slate-200 dark:bg-slate-800"
              />
            </div>

            {/* 4 Pilihan Tema Suara */}
            <div className="mt-3.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                Pilih Tema Melodi
              </p>
              <div className="grid grid-cols-1 gap-1.5">
                {SOUND_THEMES.map((theme) => {
                  const isActive = settings.theme === theme.id;
                  return (
                    <button
                      key={theme.id}
                      type="button"
                      data-sound="none"
                      onClick={() => handleSelectTheme(theme.id)}
                      className={`w-full text-left px-3 py-2 rounded-xl border transition-all flex items-center justify-between gap-2 ${
                        isActive
                          ? 'border-emerald-500 bg-emerald-50/90 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200'
                          : 'border-slate-200/80 dark:border-slate-800 bg-[#FAFAF7] dark:bg-slate-800/50 text-slate-700 dark:text-slate-200 hover:border-emerald-300 dark:hover:border-emerald-700'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold leading-tight truncate">{theme.name}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {theme.tagline}
                        </p>
                      </div>
                      {isActive && (
                        <span className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                          <Check className="w-3 h-3" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Tombol Tes Efek Suara */}
            <div className="mt-3.5 pt-3 border-t border-slate-100 dark:border-slate-800">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                Pratinjau Efek Suara
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  data-sound="none"
                  onClick={() => playMenuClick(true)}
                  className="px-2.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 hover:border-emerald-300 flex items-center justify-center gap-1.5 transition-colors"
                >
                  <LayoutGrid className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Menu</span>
                </button>
                <button
                  type="button"
                  data-sound="none"
                  onClick={() => playTabClick(true)}
                  className="px-2.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 hover:border-emerald-300 flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  <span>Tab</span>
                </button>
                <button
                  type="button"
                  data-sound="none"
                  onClick={() => playLoginSuccess(true)}
                  className="px-2.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 hover:border-emerald-300 flex items-center justify-center gap-1.5 transition-colors"
                >
                  <LogIn className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                  <span>Login</span>
                </button>
                <button
                  type="button"
                  data-sound="none"
                  onClick={() => playNotification(true)}
                  className="px-2.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 hover:border-emerald-300 flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Bell className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Notifikasi</span>
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
