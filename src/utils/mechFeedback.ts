export type MechFeedbackKind = 'click' | 'toggle' | 'engage' | 'disengage';

export interface MechFeedbackOptions {
  sfxEnabled: boolean;
  hapticsEnabled: boolean;
}

const SFX_STORAGE_KEY = 'zara_mech_sfx_enabled';
const HAPTIC_STORAGE_KEY = 'zara_mech_haptics_enabled';

let sfxCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;

export function loadMechPreferences(): MechFeedbackOptions {
  if (typeof window === 'undefined') {
    return { sfxEnabled: true, hapticsEnabled: true };
  }
  try {
    const rawSfx = window.localStorage.getItem(SFX_STORAGE_KEY);
    const rawHaptics = window.localStorage.getItem(HAPTIC_STORAGE_KEY);
    return {
      sfxEnabled: rawSfx === null ? true : rawSfx === 'true',
      hapticsEnabled: rawHaptics === null ? true : rawHaptics === 'true',
    };
  } catch {
    return { sfxEnabled: true, hapticsEnabled: true };
  }
}

export function saveMechPreferences(prefs: MechFeedbackOptions): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SFX_STORAGE_KEY, String(prefs.sfxEnabled));
    window.localStorage.setItem(HAPTIC_STORAGE_KEY, String(prefs.hapticsEnabled));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function getSfxContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sfxCtx) {
    sfxCtx = new Ctor();
  }
  if (sfxCtx.state === 'suspended') {
    void sfxCtx.resume().catch(() => {});
  }
  return sfxCtx;
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }
  const length = Math.max(1, Math.floor(ctx.sampleRate * 0.03));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.35));
  }
  noiseBuffer = buffer;
  return buffer;
}

function playSynthTone(
  ctx: AudioContext,
  now: number,
  freqStart: number,
  freqEnd: number,
  duration: number,
  gainPeak: number,
  type: OscillatorType,
  delay = 0,
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const start = now + delay;

  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, start);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), start + duration);

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(gainPeak, start + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.005);
}

function playRelaySnap(ctx: AudioContext, now: number, cutoffHz: number, gainPeak: number): void {
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(cutoffHz, now);
  filter.Q.setValueAtTime(3.2, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(gainPeak, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.018);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.start(now);
}

function scheduleMechSfx(ctx: AudioContext, kind: MechFeedbackKind): void {
  const now = ctx.currentTime;

  switch (kind) {
    case 'engage':
      playRelaySnap(ctx, now, 2800, 0.055);
      playSynthTone(ctx, now, 420, 680, 0.05, 0.04, 'triangle');
      playSynthTone(ctx, now, 760, 1120, 0.055, 0.025, 'sine', 0.025);
      break;
    case 'disengage':
      playRelaySnap(ctx, now, 1800, 0.045);
      playSynthTone(ctx, now, 520, 210, 0.055, 0.038, 'triangle');
      break;
    case 'toggle':
      playRelaySnap(ctx, now, 2400, 0.045);
      playSynthTone(ctx, now, 620, 860, 0.026, 0.03, 'square');
      break;
    case 'click':
    default:
      playRelaySnap(ctx, now, 2200, 0.042);
      playSynthTone(ctx, now, 210, 95, 0.03, 0.035, 'triangle');
      break;
  }
}

export function playMechSfx(kind: MechFeedbackKind): void {
  try {
    const ctx = getSfxContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => {
          scheduleMechSfx(ctx, kind);
        })
        .catch(() => {});
      return;
    }
    scheduleMechSfx(ctx, kind);
  } catch {
    // Fail silently if Web Audio is blocked
  }
}

export function triggerHaptic(kind: MechFeedbackKind): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const bridge = (
      window as unknown as { AndroidBridge?: { vibrate?: (ms: number) => void } }
    ).AndroidBridge;
    const pattern =
      kind === 'engage'
        ? [12, 16, 18]
        : kind === 'disengage'
          ? [16, 12]
          : kind === 'toggle'
            ? 14
            : 10;

    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      return navigator.vibrate(pattern);
    }
    if (bridge?.vibrate) {
      bridge.vibrate(Array.isArray(pattern) ? pattern[0] : pattern);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function triggerMechFeedback(
  kind: MechFeedbackKind,
  options: MechFeedbackOptions,
): void {
  if (options.sfxEnabled) {
    playMechSfx(kind);
  }
  if (options.hapticsEnabled) {
    triggerHaptic(kind);
  }
}
