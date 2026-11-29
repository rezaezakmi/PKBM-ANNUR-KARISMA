/**
 * SIAKAD Studio-Grade Musical UI Sound Engine
 * Pure Web Audio API (zero external audio files, 100% offline-ready, low latency)
 * Features:
 * - 4 selectable musical themes: Kristal Harmoni, Kalimba Hangat, Modern Pop, Gamelan Lembut
 * - Soft dynamics compressor + delicate harmonic shimmer echo for rich notification & login chimes
 * - Persistent volume & mute preference in localStorage
 * - Automatic browser autoplay-unlock on first pointer/keyboard gesture
 * - Global click detector for menus, tabs, segmented controls, and filter strips
 */

export type SoundThemeId = 'kristal' | 'kalimba' | 'modern' | 'nusantara';

export interface SoundThemeMeta {
  id: SoundThemeId;
  name: string;
  tagline: string;
}

export const SOUND_THEMES: SoundThemeMeta[] = [
  {
    id: 'kristal',
    name: 'Kristal Harmoni',
    tagline: 'Dentingan celesta jernih & gemerlap lembut',
  },
  {
    id: 'kalimba',
    name: 'Kalimba Hangat',
    tagline: 'Petikan kayu marimba pentatonis yang ramah',
  },
  {
    id: 'modern',
    name: 'Modern Pop',
    tagline: 'Klik kaca modern & lonceng digital ceria',
  },
  {
    id: 'nusantara',
    name: 'Gamelan Lembut',
    tagline: 'Nuansa pelog halus khas edukasi Nusantara',
  },
];

const SOUND_ENABLED_KEY = 'siakad_ui_sound_enabled_v1';
const SOUND_THEME_KEY = 'siakad_ui_sound_theme_v1';
const SOUND_VOLUME_KEY = 'siakad_ui_sound_volume_v1';

export interface SoundSettings {
  enabled: boolean;
  theme: SoundThemeId;
  volume: number; // 0.0 - 1.0
}

let sharedAudioCtx: AudioContext | null = null;
let sharedMasterBus: {
  input: GainNode;
  compressor: DynamicsCompressorNode;
  echoSend: GainNode;
  echoDelay: DelayNode;
  echoFeedback: GainNode;
  echoFilter: BiquadFilterNode;
  echoWet: GainNode;
} | null = null;

let cachedSettings: SoundSettings | null = null;
let lastTapSoundAt = 0;
let lastNotifSoundAt = 0;

const enabledListeners = new Set<(enabled: boolean) => void>();
const settingsListeners = new Set<(settings: SoundSettings) => void>();

function isValidTheme(val: unknown): val is SoundThemeId {
  return val === 'kristal' || val === 'kalimba' || val === 'modern' || val === 'nusantara';
}

export function getSoundSettings(): SoundSettings {
  if (cachedSettings) return cachedSettings;
  if (typeof window === 'undefined') {
    return { enabled: true, theme: 'kristal', volume: 0.78 };
  }

  let enabled = true;
  let theme: SoundThemeId = 'kristal';
  let volume = 0.78;

  try {
    const rawEnabled = window.localStorage.getItem(SOUND_ENABLED_KEY);
    if (rawEnabled !== null) enabled = rawEnabled === 'true';

    const rawTheme = window.localStorage.getItem(SOUND_THEME_KEY);
    if (isValidTheme(rawTheme)) theme = rawTheme;

    const rawVol = window.localStorage.getItem(SOUND_VOLUME_KEY);
    if (rawVol !== null) {
      const parsed = Number(rawVol);
      if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) {
        volume = parsed;
      }
    }
  } catch {
    // Ignore storage read errors
  }

  cachedSettings = { enabled, theme, volume };
  return cachedSettings;
}

function emitSettings(next: SoundSettings): void {
  cachedSettings = next;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SOUND_ENABLED_KEY, next.enabled ? 'true' : 'false');
      window.localStorage.setItem(SOUND_THEME_KEY, next.theme);
      window.localStorage.setItem(SOUND_VOLUME_KEY, String(next.volume));
    } catch {
      // Ignore storage quota errors
    }
  }

  if (sharedMasterBus && sharedAudioCtx) {
    try {
      sharedMasterBus.input.gain.setTargetAtTime(
        Math.max(0.0001, next.volume),
        sharedAudioCtx.currentTime,
        0.02
      );
    } catch {
      // Ignore audio param errors
    }
  }

  enabledListeners.forEach((cb) => {
    try {
      cb(next.enabled);
    } catch {
      // Ignore listener errors
    }
  });
  settingsListeners.forEach((cb) => {
    try {
      cb(next);
    } catch {
      // Ignore listener errors
    }
  });
}

export function isSoundEnabled(): boolean {
  return getSoundSettings().enabled;
}

export function setSoundEnabled(enabled: boolean): void {
  const prev = getSoundSettings();
  emitSettings({ ...prev, enabled });
  if (enabled) {
    playNotification(true);
  }
}

export function toggleSoundEnabled(): boolean {
  const next = !isSoundEnabled();
  setSoundEnabled(next);
  return next;
}

export function setSoundTheme(theme: SoundThemeId, preview = true): void {
  const prev = getSoundSettings();
  emitSettings({ ...prev, theme, enabled: true });
  if (preview) {
    playNotification(true);
  }
}

export function setSoundVolume(volume: number): void {
  const clamped = Math.max(0, Math.min(1, volume));
  const prev = getSoundSettings();
  emitSettings({ ...prev, volume: clamped, enabled: clamped > 0 ? true : prev.enabled });
}

export function subscribeSoundPreference(listener: (enabled: boolean) => void): () => void {
  enabledListeners.add(listener);
  return () => {
    enabledListeners.delete(listener);
  };
}

export function subscribeSoundSettings(listener: (settings: SoundSettings) => void): () => void {
  settingsListeners.add(listener);
  return () => {
    settingsListeners.delete(listener);
  };
}

function getAudioEngine(): { ctx: AudioContext; bus: NonNullable<typeof sharedMasterBus> } | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new AudioCtx();
    } catch {
      return null;
    }
  }

  if (!sharedMasterBus) {
    const ctx = sharedAudioCtx;
    const input = ctx.createGain();
    input.gain.value = Math.max(0.05, getSoundSettings().volume);

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 18;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.14;

    // Gentle airy echo send for shimmering chimes
    const echoSend = ctx.createGain();
    echoSend.gain.value = 1.0;

    const echoDelay = ctx.createDelay(0.5);
    echoDelay.delayTime.value = 0.145;

    const echoFilter = ctx.createBiquadFilter();
    echoFilter.type = 'lowpass';
    echoFilter.frequency.value = 3400;

    const echoFeedback = ctx.createGain();
    echoFeedback.gain.value = 0.24;

    const echoWet = ctx.createGain();
    echoWet.gain.value = 0.22;

    // Dry path
    input.connect(compressor);
    compressor.connect(ctx.destination);

    // Wet shimmer path
    echoSend.connect(echoDelay);
    echoDelay.connect(echoFilter);
    echoFilter.connect(echoFeedback);
    echoFeedback.connect(echoDelay);
    echoFilter.connect(echoWet);
    echoWet.connect(compressor);

    sharedMasterBus = {
      input,
      compressor,
      echoSend,
      echoDelay,
      echoFeedback,
      echoFilter,
      echoWet,
    };
  }

  return { ctx: sharedAudioCtx, bus: sharedMasterBus };
}

/** Silently wakes up AudioContext on first user touch/click/key */
export function unlockAudioEngine(): void {
  const engine = getAudioEngine();
  if (!engine) return;
  if (engine.ctx.state === 'suspended') {
    engine.ctx.resume().catch(() => {});
  }
}

interface ToneSpec {
  freq: number;
  endFreq?: number;
  startOffset?: number;
  duration: number;
  gain: number;
  type?: OscillatorType;
  attack?: number;
  harmonicRatio?: number;
  harmonicType?: OscillatorType;
  harmonicGain?: number;
  shimmer?: boolean; // Sends a light sparkle to the airy echo bus
  filterFreq?: number;
}

function scheduleTones(
  ctx: AudioContext,
  bus: NonNullable<typeof sharedMasterBus>,
  tones: ToneSpec[]
): void {
  const baseTime = ctx.currentTime + 0.004;

  for (const t of tones) {
    const start = baseTime + (t.startOffset || 0);
    const end = start + t.duration;
    const attack = Math.min(t.attack ?? 0.008, t.duration * 0.25);

    const osc = ctx.createOscillator();
    const env = ctx.createGain();

    osc.type = t.type || 'sine';
    osc.frequency.setValueAtTime(t.freq, start);
    if (t.endFreq && t.endFreq !== t.freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, t.endFreq), end);
    }

    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(t.gain, start + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, end);

    let outNode: AudioNode = env;
    if (t.filterFreq) {
      const lpf = ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.setValueAtTime(t.filterFreq, start);
      osc.connect(lpf);
      lpf.connect(env);
    } else {
      osc.connect(env);
    }

    outNode.connect(bus.input);
    if (t.shimmer) {
      const sendGain = ctx.createGain();
      sendGain.gain.value = 0.45 * Math.max(0.15, getSoundSettings().volume);
      outNode.connect(sendGain);
      sendGain.connect(bus.echoSend);
    }

    osc.start(start);
    osc.stop(end + 0.03);

    if (t.harmonicRatio) {
      const hOsc = ctx.createOscillator();
      const hEnv = ctx.createGain();
      const hFreq = t.freq * t.harmonicRatio;
      const hEnd = start + t.duration * 0.82;

      hOsc.type = t.harmonicType || 'triangle';
      hOsc.frequency.setValueAtTime(hFreq, start);
      if (t.endFreq && t.endFreq !== t.freq) {
        hOsc.frequency.exponentialRampToValueAtTime(
          Math.max(60, t.endFreq * t.harmonicRatio),
          hEnd
        );
      }

      hEnv.gain.setValueAtTime(0.0001, start);
      hEnv.gain.linearRampToValueAtTime(t.harmonicGain ?? t.gain * 0.36, start + attack * 0.8);
      hEnv.gain.exponentialRampToValueAtTime(0.0001, hEnd);

      hOsc.connect(hEnv);
      hEnv.connect(bus.input);
      hOsc.start(start);
      hOsc.stop(hEnd + 0.03);
    }
  }
}

function playTones(tones: ToneSpec[], force = false): void {
  const settings = getSoundSettings();
  if (!force && (!settings.enabled || settings.volume <= 0.005)) return;

  const engine = getAudioEngine();
  if (!engine) return;

  const { ctx, bus } = engine;
  const vol = force ? Math.max(0.55, settings.volume) : settings.volume;
  bus.input.gain.setValueAtTime(Math.max(0.05, vol), ctx.currentTime);

  if (ctx.state === 'suspended') {
    ctx
      .resume()
      .then(() => {
        scheduleTones(ctx, bus, tones);
      })
      .catch(() => {});
    return;
  }

  scheduleTones(ctx, bus, tones);
}

/** 1. Menu click (Sidebar, BottomNav, Drawer, quick nav) */
export function playMenuClick(force = false): void {
  const now = Date.now();
  if (!force && now - lastTapSoundAt < 50) return;
  lastTapSoundAt = now;

  const theme = getSoundSettings().theme;

  if (theme === 'kalimba') {
    playTones(
      [
        {
          freq: 440, // A4
          endFreq: 523.25, // C5
          duration: 0.11,
          gain: 0.25,
          type: 'triangle',
          harmonicRatio: 2,
          harmonicType: 'sine',
          harmonicGain: 0.09,
          filterFreq: 2400,
        },
        {
          freq: 659.25, // E5 soft accent
          startOffset: 0.035,
          duration: 0.12,
          gain: 0.18,
          type: 'sine',
          shimmer: true,
        },
      ],
      force
    );
    return;
  }

  if (theme === 'modern') {
    playTones(
      [
        {
          freq: 480,
          endFreq: 720,
          duration: 0.075,
          gain: 0.24,
          type: 'sine',
          harmonicRatio: 2.5,
          harmonicGain: 0.06,
        },
        {
          freq: 960,
          startOffset: 0.025,
          duration: 0.09,
          gain: 0.14,
          type: 'sine',
        },
      ],
      force
    );
    return;
  }

  if (theme === 'nusantara') {
    // Pelog soft bronze tap (C5 -> E5 -> G5 tint)
    playTones(
      [
        {
          freq: 528,
          duration: 0.15,
          gain: 0.22,
          type: 'sine',
          harmonicRatio: 2.756, // metallic bell overtone
          harmonicType: 'sine',
          harmonicGain: 0.065,
          shimmer: true,
        },
        {
          freq: 660,
          startOffset: 0.04,
          duration: 0.16,
          gain: 0.16,
          type: 'sine',
        },
      ],
      force
    );
    return;
  }

  // Default: 'kristal' — warm sparkling marimba-celesta rising interval
  playTones(
    [
      {
        freq: 523.25, // C5
        duration: 0.11,
        gain: 0.24,
        type: 'sine',
        harmonicRatio: 2,
        harmonicType: 'triangle',
        harmonicGain: 0.08,
      },
      {
        freq: 659.25, // E5
        startOffset: 0.038,
        duration: 0.14,
        gain: 0.2,
        type: 'sine',
        harmonicRatio: 2,
        harmonicGain: 0.06,
        shimmer: true,
      },
    ],
    force
  );
}

/** 2. Tab switch / Segmented filter / Institution pill tap */
export function playTabClick(force = false): void {
  const now = Date.now();
  if (!force && now - lastTapSoundAt < 45) return;
  lastTapSoundAt = now;

  const theme = getSoundSettings().theme;

  if (theme === 'kalimba') {
    playTones(
      [
        {
          freq: 659.25, // E5
          endFreq: 783.99, // G5
          duration: 0.09,
          gain: 0.22,
          type: 'triangle',
          harmonicRatio: 2,
          harmonicGain: 0.07,
          filterFreq: 2800,
        },
      ],
      force
    );
    return;
  }

  if (theme === 'modern') {
    playTones(
      [
        {
          freq: 760,
          endFreq: 1080,
          duration: 0.065,
          gain: 0.21,
          type: 'sine',
          harmonicRatio: 2,
          harmonicGain: 0.055,
        },
      ],
      force
    );
    return;
  }

  if (theme === 'nusantara') {
    playTones(
      [
        {
          freq: 784,
          duration: 0.12,
          gain: 0.2,
          type: 'sine',
          harmonicRatio: 2.756,
          harmonicGain: 0.055,
          shimmer: true,
        },
      ],
      force
    );
    return;
  }

  // Default: 'kristal' — crisp glass droplet tap
  playTones(
    [
      {
        freq: 783.99, // G5
        endFreq: 987.77, // B5 subtle bright lift
        duration: 0.085,
        gain: 0.21,
        type: 'sine',
        harmonicRatio: 2,
        harmonicType: 'sine',
        harmonicGain: 0.075,
        shimmer: true,
      },
    ],
    force
  );
}

/** 3. Pressing the Login submit button (instant responsive feedback before async auth completes) */
export function playLoginClick(force = false): void {
  playTones(
    [
      {
        freq: 587.33, // D5
        duration: 0.1,
        gain: 0.22,
        type: 'sine',
        harmonicRatio: 2,
        harmonicGain: 0.07,
      },
      {
        freq: 880, // A5
        startOffset: 0.045,
        duration: 0.14,
        gain: 0.18,
        type: 'sine',
        shimmer: true,
      },
    ],
    force
  );
}

/** 4. Celebratory welcoming arpeggio when signing in to SIAKAD */
export function playLoginSuccess(force = false): void {
  const theme = getSoundSettings().theme;

  if (theme === 'nusantara') {
    // Pelog-inspired warm ceremonial welcome: C5 - E5 - F5 - B5 - C6
    playTones(
      [
        { freq: 523.25, startOffset: 0.0, duration: 0.28, gain: 0.24, type: 'sine', harmonicRatio: 2.756, harmonicGain: 0.06, shimmer: true },
        { freq: 659.25, startOffset: 0.09, duration: 0.28, gain: 0.23, type: 'sine', harmonicRatio: 2.756, harmonicGain: 0.055, shimmer: true },
        { freq: 698.46, startOffset: 0.18, duration: 0.3, gain: 0.22, type: 'sine', harmonicRatio: 2, harmonicGain: 0.06, shimmer: true },
        { freq: 987.77, startOffset: 0.27, duration: 0.36, gain: 0.24, type: 'sine', harmonicRatio: 2, harmonicGain: 0.06, shimmer: true },
        { freq: 1046.5, startOffset: 0.36, duration: 0.55, gain: 0.25, type: 'sine', harmonicRatio: 2, harmonicGain: 0.07, shimmer: true },
      ],
      force
    );
    return;
  }

  if (theme === 'kalimba') {
    // Warm wooden C-major pentatonic cascade
    playTones(
      [
        { freq: 392.0, startOffset: 0.0, duration: 0.24, gain: 0.25, type: 'triangle', harmonicRatio: 2, harmonicGain: 0.08, filterFreq: 2600 },
        { freq: 523.25, startOffset: 0.08, duration: 0.26, gain: 0.25, type: 'triangle', harmonicRatio: 2, harmonicGain: 0.08, filterFreq: 2800 },
        { freq: 659.25, startOffset: 0.16, duration: 0.28, gain: 0.24, type: 'triangle', harmonicRatio: 2, harmonicGain: 0.07, shimmer: true },
        { freq: 783.99, startOffset: 0.24, duration: 0.34, gain: 0.24, type: 'sine', harmonicRatio: 2, harmonicGain: 0.07, shimmer: true },
        { freq: 1046.5, startOffset: 0.32, duration: 0.52, gain: 0.23, type: 'sine', harmonicRatio: 2, harmonicGain: 0.06, shimmer: true },
      ],
      force
    );
    return;
  }

  if (theme === 'modern') {
    // Upbeat modern chord swell (Fmaj9 sparkle)
    playTones(
      [
        { freq: 523.25, startOffset: 0.0, duration: 0.22, gain: 0.23, type: 'sine', harmonicRatio: 2, harmonicGain: 0.06 },
        { freq: 659.25, startOffset: 0.065, duration: 0.26, gain: 0.23, type: 'sine', harmonicRatio: 2, harmonicGain: 0.06, shimmer: true },
        { freq: 783.99, startOffset: 0.13, duration: 0.32, gain: 0.24, type: 'sine', harmonicRatio: 2, harmonicGain: 0.07, shimmer: true },
        { freq: 1046.5, startOffset: 0.2, duration: 0.48, gain: 0.25, type: 'sine', harmonicRatio: 2, harmonicGain: 0.07, shimmer: true },
        { freq: 1318.51, startOffset: 0.27, duration: 0.52, gain: 0.19, type: 'sine', shimmer: true },
      ],
      force
    );
    return;
  }

  // Default: 'kristal' — Grand luminous Cmaj9 ascending celesta fanfare
  playTones(
    [
      { freq: 523.25, startOffset: 0.0, duration: 0.26, gain: 0.24, type: 'sine', harmonicRatio: 2, harmonicType: 'triangle', harmonicGain: 0.08, shimmer: true }, // C5
      { freq: 659.25, startOffset: 0.075, duration: 0.28, gain: 0.24, type: 'sine', harmonicRatio: 2, harmonicType: 'triangle', harmonicGain: 0.075, shimmer: true }, // E5
      { freq: 783.99, startOffset: 0.15, duration: 0.32, gain: 0.25, type: 'sine', harmonicRatio: 2, harmonicType: 'triangle', harmonicGain: 0.08, shimmer: true }, // G5
      { freq: 987.77, startOffset: 0.225, duration: 0.38, gain: 0.23, type: 'sine', harmonicRatio: 2, harmonicGain: 0.065, shimmer: true }, // B5
      { freq: 1174.66, startOffset: 0.3, duration: 0.54, gain: 0.22, type: 'sine', harmonicRatio: 2, harmonicGain: 0.05, shimmer: true }, // D6
      { freq: 1567.98, startOffset: 0.36, duration: 0.56, gain: 0.14, type: 'sine', shimmer: true }, // G6 sparkle
    ],
    force
  );
}

/** 5. Gentle descending cadence on sign out */
export function playLogout(force = false): void {
  playTones(
    [
      { freq: 783.99, startOffset: 0.0, duration: 0.18, gain: 0.2, type: 'sine', shimmer: true }, // G5
      { freq: 659.25, startOffset: 0.09, duration: 0.2, gain: 0.19, type: 'sine' }, // E5
      { freq: 440.0, startOffset: 0.18, duration: 0.32, gain: 0.18, type: 'sine', shimmer: true }, // A4
    ],
    force
  );
}

/** 6. Attractive sparkling notification chime (chat, bell alerts, info toasts, live classes) */
export function playNotification(force = false): void {
  const now = Date.now();
  if (!force && now - lastNotifSoundAt < 220) return;
  lastNotifSoundAt = now;

  const theme = getSoundSettings().theme;

  if (theme === 'nusantara') {
    playTones(
      [
        { freq: 659.25, startOffset: 0.0, duration: 0.22, gain: 0.24, type: 'sine', harmonicRatio: 2.756, harmonicGain: 0.065, shimmer: true },
        { freq: 987.77, startOffset: 0.1, duration: 0.28, gain: 0.24, type: 'sine', harmonicRatio: 2.756, harmonicGain: 0.06, shimmer: true },
        { freq: 1318.51, startOffset: 0.2, duration: 0.44, gain: 0.21, type: 'sine', shimmer: true },
      ],
      force
    );
    return;
  }

  if (theme === 'kalimba') {
    playTones(
      [
        { freq: 587.33, startOffset: 0.0, duration: 0.18, gain: 0.24, type: 'triangle', harmonicRatio: 2, harmonicGain: 0.08, filterFreq: 2800 },
        { freq: 880.0, startOffset: 0.09, duration: 0.24, gain: 0.24, type: 'triangle', harmonicRatio: 2, harmonicGain: 0.07, shimmer: true },
        { freq: 1174.66, startOffset: 0.18, duration: 0.38, gain: 0.22, type: 'sine', shimmer: true },
      ],
      force
    );
    return;
  }

  if (theme === 'modern') {
    playTones(
      [
        { freq: 783.99, startOffset: 0.0, duration: 0.15, gain: 0.23, type: 'sine', harmonicRatio: 2, harmonicGain: 0.06 },
        { freq: 1046.5, startOffset: 0.085, duration: 0.2, gain: 0.24, type: 'sine', harmonicRatio: 2, harmonicGain: 0.065, shimmer: true },
        { freq: 1567.98, startOffset: 0.17, duration: 0.36, gain: 0.21, type: 'sine', shimmer: true },
      ],
      force
    );
    return;
  }

  // Default: 'kristal' — Enchanting 3-note fairy bell / celesta triad (A5 -> C#6 -> E6)
  playTones(
    [
      { freq: 880.0, startOffset: 0.0, duration: 0.2, gain: 0.24, type: 'sine', harmonicRatio: 2, harmonicType: 'triangle', harmonicGain: 0.075, shimmer: true }, // A5
      { freq: 1108.73, startOffset: 0.095, duration: 0.24, gain: 0.24, type: 'sine', harmonicRatio: 2, harmonicType: 'triangle', harmonicGain: 0.07, shimmer: true }, // C#6
      { freq: 1318.51, startOffset: 0.19, duration: 0.42, gain: 0.25, type: 'sine', harmonicRatio: 2, harmonicGain: 0.06, shimmer: true }, // E6
    ],
    force
  );
}

/** 7. Bright harmonic confirmation chime for success toasts / saved actions */
export function playSuccess(force = false): void {
  const now = Date.now();
  if (!force && now - lastNotifSoundAt < 180) return;
  lastNotifSoundAt = now;

  playTones(
    [
      { freq: 659.25, startOffset: 0.0, duration: 0.17, gain: 0.22, type: 'sine', harmonicRatio: 2, harmonicGain: 0.065, shimmer: true }, // E5
      { freq: 987.77, startOffset: 0.09, duration: 0.22, gain: 0.23, type: 'sine', harmonicRatio: 2, harmonicGain: 0.065, shimmer: true }, // B5
      { freq: 1318.51, startOffset: 0.18, duration: 0.34, gain: 0.2, type: 'sine', shimmer: true }, // E6
    ],
    force
  );
}

/** 8. Warm attentive double-bell ping for warnings */
export function playWarning(force = false): void {
  const now = Date.now();
  if (!force && now - lastNotifSoundAt < 180) return;
  lastNotifSoundAt = now;

  playTones(
    [
      { freq: 659.25, startOffset: 0.0, duration: 0.18, gain: 0.22, type: 'triangle', harmonicRatio: 2, harmonicGain: 0.06, filterFreq: 2600 }, // E5
      { freq: 523.25, startOffset: 0.14, duration: 0.26, gain: 0.21, type: 'triangle', harmonicRatio: 2, harmonicGain: 0.05, shimmer: true }, // C5
    ],
    force
  );
}

/** 9. Gentle low soft-mallet double tone for errors (never harsh) */
export function playError(force = false): void {
  const now = Date.now();
  if (!force && now - lastNotifSoundAt < 180) return;
  lastNotifSoundAt = now;

  playTones(
    [
      { freq: 329.63, endFreq: 277.18, startOffset: 0.0, duration: 0.16, gain: 0.24, type: 'triangle', filterFreq: 1400 },
      { freq: 246.94, endFreq: 207.65, startOffset: 0.13, duration: 0.24, gain: 0.23, type: 'triangle', filterFreq: 1200 },
    ],
    force
  );
}

/** 10. Silky upward bubble pop when sending a chat message */
export function playMessageSent(force = false): void {
  playTones(
    [
      {
        freq: 523.25,
        endFreq: 880.0,
        duration: 0.11,
        gain: 0.22,
        type: 'sine',
        harmonicRatio: 2,
        harmonicGain: 0.06,
        shimmer: true,
      },
    ],
    force
  );
}

/**
 * Installs lightweight global listeners so:
 * 1) The Web Audio engine unlocks immediately on the user's very first pointer/key interaction.
 * 2) Every menu press, tab switch, segmented pill, filter strip, and navigation button
 *    across the entire SIAKAD application plays a distinctive musical sound automatically.
 */
export function installGlobalUiSoundListener(): () => void {
  if (typeof document === 'undefined') return () => {};

  const handleFirstGesture = () => {
    unlockAudioEngine();
  };

  const handleClick = (event: MouseEvent) => {
    unlockAudioEngine();
    if (!isSoundEnabled()) return;

    const target = event.target as HTMLElement | null;
    if (!target) return;

    const btn = target.closest('button, [role="tab"], [role="menuitem"]') as HTMLElement | null;
    if (!btn || (btn as HTMLButtonElement).disabled) return;

    const explicit = btn.getAttribute('data-sound');
    if (explicit === 'none') return;
    if (explicit === 'menu') {
      playMenuClick();
      return;
    }
    if (explicit === 'tab') {
      playTabClick();
      return;
    }
    if (explicit === 'notif') {
      playNotification();
      return;
    }
    if (explicit === 'login') {
      playLoginClick();
      return;
    }

    // 1. Explicit ARIA tabs, tablists, or menu items
    if (
      btn.getAttribute('role') === 'tab' ||
      btn.hasAttribute('aria-selected') ||
      btn.closest('[role="tablist"]')
    ) {
      playTabClick();
      return;
    }

    if (btn.getAttribute('role') === 'menuitem' || btn.closest('nav')) {
      playMenuClick();
      return;
    }

    // 2. Automatically detect segmented tab bars, underline tabs, and pill filter strips
    const parent = btn.parentElement;
    if (parent) {
      const siblingButtons = Array.from(parent.children).filter(
        (el) => el.tagName === 'BUTTON' || el.getAttribute('role') === 'tab'
      );
      if (siblingButtons.length >= 2 && siblingButtons.length <= 10) {
        const parentClasses = typeof parent.className === 'string' ? parent.className : '';
        const btnClasses = typeof btn.className === 'string' ? btn.className : '';

        const isSegmentedOrTabStrip =
          // Segmented container (bg-slate-100 p-1 rounded-xl / inline-flex / grid)
          ((parentClasses.includes('p-1') ||
            parentClasses.includes('p-1.5') ||
            parentClasses.includes('gap-1') ||
            parentClasses.includes('gap-1.5') ||
            parentClasses.includes('gap-2')) &&
            (parentClasses.includes('inline-flex') ||
              parentClasses.includes('flex') ||
              parentClasses.includes('grid')) &&
            (parentClasses.includes('rounded-') ||
              parentClasses.includes('border-b') ||
              parentClasses.includes('bg-slate-100') ||
              parentClasses.includes('bg-emerald-'))) ||
          // Underline tab buttons
          btnClasses.includes('border-b-2');

        if (isSegmentedOrTabStrip) {
          playTabClick();
          return;
        }
      }
    }
  };

  document.addEventListener('pointerdown', handleFirstGesture, { capture: true, passive: true });
  document.addEventListener('keydown', handleFirstGesture, { capture: true, passive: true });
  document.addEventListener('click', handleClick, { capture: true, passive: true });

  return () => {
    document.removeEventListener('pointerdown', handleFirstGesture, { capture: true });
    document.removeEventListener('keydown', handleFirstGesture, { capture: true });
    document.removeEventListener('click', handleClick, { capture: true });
  };
}
