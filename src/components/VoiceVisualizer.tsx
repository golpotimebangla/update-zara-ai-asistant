import { useEffect, useRef, useState, type RefObject } from 'react';
import type { AvatarVisualPreset } from '../types';

export type VoiceVisualizerPhase =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'interrupted';

interface VoiceVisualizerProps {
  variant?: 'stage' | 'compact';
  phase: VoiceVisualizerPhase;
  audioElement?: HTMLAudioElement | null;
  fallbackLevel?: number;
  voiceLabel?: string;
  stylePreset?: AvatarVisualPreset;
  heightPx?: number;
  accentColor?: string;
  secondaryColor?: string;
  /** Optional handler invoked when clicking/tapping the interactive core */
  onCoreClick?: () => void;
  /** Direct DOM ref for housing ambient glow so voice-synced pulse updates without React re-renders */
  housingGlowRef?: RefObject<HTMLDivElement | null>;
}

interface PulseWave {
  radiusFactor: number;
  alpha: number;
  speed: number;
  isManual: boolean;
}

const elementAnalyserMap = new WeakMap<
  HTMLAudioElement,
  { analyser: AnalyserNode; data: Uint8Array<ArrayBuffer> }
>();

let sharedAudioCtx: AudioContext | null = null;
let gestureHooked = false;

function ensureGestureUnlock() {
  if (gestureHooked || typeof window === 'undefined') return;
  gestureHooked = true;
  const resumeShared = () => {
    if (sharedAudioCtx && sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => {});
    }
  };
  window.addEventListener('pointerdown', resumeShared, { passive: true });
  window.addEventListener('keydown', resumeShared, { passive: true });
}

function getRunningSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  ensureGestureUnlock();
  if (!sharedAudioCtx) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx.state === 'running' ? sharedAudioCtx : null;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [34, 211, 238];
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [
    Number.isFinite(r) ? r : 34,
    Number.isFinite(g) ? g : 211,
    Number.isFinite(b) ? b : 238,
  ];
}

export default function VoiceVisualizer({
  variant = 'compact',
  phase,
  audioElement,
  fallbackLevel = 0,
  voiceLabel,
  stylePreset = 'smoke',
  heightPx,
  accentColor = '#22d3ee',
  secondaryColor = '#2dd4bf',
  onCoreClick,
  housingGlowRef,
}: VoiceVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseRef = useRef(phase);
  const fallbackRef = useRef(fallbackLevel);
  const styleRef = useRef(stylePreset);
  const accentRef = useRef(accentColor);
  const secondaryRef = useRef(secondaryColor);
  const onCoreClickRef = useRef(onCoreClick);
  const housingGlowRefProp = useRef(housingGlowRef);
  const pulseWavesRef = useRef<PulseWave[]>([]);
  const hoverTargetRef = useRef(0);
  const [isHovered, setIsHovered] = useState(false);

  phaseRef.current = phase;
  fallbackRef.current = fallbackLevel;
  styleRef.current = stylePreset;
  accentRef.current = accentColor;
  secondaryRef.current = secondaryColor;
  onCoreClickRef.current = onCoreClick;
  housingGlowRefProp.current = housingGlowRef;
  hoverTargetRef.current = isHovered ? 1 : 0;

  useEffect(() => {
    ensureGestureUnlock();
  }, []);

  useEffect(() => {
    if (!audioElement) return;
    if (elementAnalyserMap.has(audioElement)) return;
    try {
      const ctx = getRunningSharedAudioContext();
      if (!ctx) {
        return;
      }
      const src = ctx.createMediaElementSource(audioElement);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      src.connect(analyser);
      analyser.connect(ctx.destination);
      const data = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      elementAnalyserMap.set(audioElement, { analyser, data });
    } catch {
      // Fallback level animation continues safely if browser forbids duplicate media capture
    }
  }, [audioElement]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let time = 0;
    let smoothedEnergy = 0.08;
    let prevEnergy = 0.08;
    let lastWaveAt = 0;
    let hoverLevel = 0;

    const render = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(120, Math.round(rect.width * dpr));
      const targetH = Math.max(120, Math.round(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const w = canvas.width;
      const h = canvas.height;
      const cx = w / 2;
      const cy = h / 2;
      const baseR = Math.min(w, h) * 0.255;

      const curPhase = phaseRef.current;
      let audioEnergy = fallbackRef.current;
      let lowBandEnergy = 0;

      if (audioElement) {
        const linked = elementAnalyserMap.get(audioElement);
        if (linked) {
          linked.analyser.getByteFrequencyData(linked.data);
          let sum = 0;
          let lowSum = 0;
          const lowEnd = Math.max(4, Math.floor(linked.data.length * 0.28));
          for (let i = 0; i < linked.data.length; i++) {
            sum += linked.data[i];
            if (i < lowEnd) lowSum += linked.data[i];
          }
          audioEnergy = Math.max(audioEnergy, sum / (linked.data.length * 255));
          lowBandEnergy = lowSum / (lowEnd * 255);
        } else if (curPhase === 'speaking') {
          const cadence =
            0.34 +
            Math.abs(Math.sin(time * 2.4)) * 0.26 +
            Math.abs(Math.cos(time * 4.7)) * 0.14;
          audioEnergy = Math.max(audioEnergy, cadence);
          lowBandEnergy = cadence * 0.9;
        }
      } else if (curPhase === 'speaking') {
        const cadence =
          0.26 +
          Math.abs(Math.sin(time * 2.5)) * 0.22 +
          Math.max(0, fallbackRef.current * 0.65);
        audioEnergy = Math.max(audioEnergy, cadence);
        lowBandEnergy = cadence * 0.85;
      }

      const speed = reducedMotion
        ? 0.008
        : curPhase === 'speaking'
          ? 0.068
          : curPhase === 'listening'
            ? 0.045
            : curPhase === 'thinking'
              ? 0.055
              : 0.018;
      time += speed;

      const targetEnergy =
        curPhase === 'speaking'
          ? Math.min(1, Math.max(0.26, audioEnergy * 1.48 + lowBandEnergy * 0.25))
          : curPhase === 'listening'
            ? Math.min(0.85, Math.max(0.18, audioEnergy * 1.25))
            : curPhase === 'thinking'
              ? 0.28
              : 0.07;

      smoothedEnergy += (targetEnergy - smoothedEnergy) * 0.22;
      hoverLevel += (hoverTargetRef.current - hoverLevel) * 0.15;

      const nowMs = performance.now();
      if (
        !reducedMotion &&
        curPhase === 'speaking' &&
        smoothedEnergy - prevEnergy > 0.065 &&
        smoothedEnergy > 0.34 &&
        nowMs - lastWaveAt > 260 &&
        pulseWavesRef.current.length < 8
      ) {
        lastWaveAt = nowMs;
        pulseWavesRef.current.push({
          radiusFactor: 0.72,
          alpha: Math.min(0.75, 0.32 + smoothedEnergy * 0.45),
          speed: 0.022 + smoothedEnergy * 0.018,
          isManual: false,
        });
      }
      prevEnergy = smoothedEnergy;

      const glowEl = housingGlowRefProp.current?.current;
      if (glowEl) {
        const clamped = Math.min(1, Math.max(0, smoothedEnergy));
        const glowOpacity =
          curPhase === 'speaking'
            ? 0.35 + clamped * 0.65
            : curPhase !== 'idle'
              ? 0.25 + clamped * 0.35
              : 0.08;
        const glowScale = !reducedMotion && curPhase === 'speaking' ? 1 + clamped * 0.08 : 1;
        glowEl.style.opacity = glowOpacity.toFixed(3);
        glowEl.style.transform = `scale(${glowScale.toFixed(3)})`;
      }

      const energy = smoothedEnergy;
      ctx.clearRect(0, 0, w, h);

      const [r1, g1, b1] = hexToRgb(accentRef.current);
      const [r2, g2, b2] = hexToRgb(secondaryRef.current);

      // 1. Voice-synced outer ambient smoke aura
      const auraR = baseR * (1.72 + energy * 0.95 + hoverLevel * 0.14);
      const aura = ctx.createRadialGradient(cx, cy, baseR * 0.12, cx, cy, auraR);
      aura.addColorStop(0, `rgba(${r1}, ${g1}, ${b1}, ${0.22 + energy * 0.34 + hoverLevel * 0.08})`);
      aura.addColorStop(0.5, `rgba(${r2}, ${g2}, ${b2}, ${0.09 + energy * 0.18})`);
      aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, cy, auraR, 0, Math.PI * 2);
      ctx.fill();

      // 2. Mechanical segmented stator ring synced to vocal pulse energy
      const ringRadius = baseR * (1.28 + energy * 0.24 + hoverLevel * 0.06);
      const segments = 12;
      const arcSpan = (Math.PI * 2) / segments;
      const rotationOffset = time * (curPhase === 'speaking' ? 0.38 : 0.16);
      ctx.save();
      ctx.shadowColor = `rgba(${r1}, ${g1}, ${b1}, ${0.35 + energy * 0.55})`;
      ctx.shadowBlur = (4 + energy * 14 + hoverLevel * 6) * dpr;
      for (let s = 0; s < segments; s++) {
        const startA = rotationOffset + s * arcSpan + 0.06;
        const endA = rotationOffset + (s + 1) * arcSpan - 0.06;
        const isMajor = s % 3 === 0;
        const segAlpha =
          (isMajor ? 0.42 : 0.2) +
          energy * (curPhase === 'speaking' ? 0.52 : 0.28) +
          hoverLevel * 0.15;
        ctx.beginPath();
        ctx.arc(cx, cy, ringRadius, startA, endA);
        ctx.strokeStyle =
          s % 2 === 0
            ? `rgba(${r1}, ${g1}, ${b1}, ${Math.min(0.95, segAlpha)})`
            : `rgba(${r2}, ${g2}, ${b2}, ${Math.min(0.9, segAlpha)})`;
        ctx.lineWidth = Math.max(1, dpr * (isMajor ? 2.1 : 1.15) * (1 + energy * 0.35));
        ctx.stroke();
      }
      ctx.restore();

      // 3. Expanding mechanical pulse shockwaves (vocal peaks + click ripple)
      if (pulseWavesRef.current.length > 0) {
        const nextWaves: PulseWave[] = [];
        ctx.save();
        for (const wave of pulseWavesRef.current) {
          wave.radiusFactor += wave.speed;
          wave.alpha *= wave.isManual ? 0.94 : 0.93;
          if (wave.alpha > 0.025 && wave.radiusFactor < 2.25) {
            const wr = baseR * wave.radiusFactor;
            ctx.beginPath();
            ctx.arc(cx, cy, wr, 0, Math.PI * 2);
            ctx.strokeStyle = wave.isManual
              ? `rgba(255, 255, 255, ${wave.alpha * 0.85})`
              : `rgba(${r1}, ${g1}, ${b1}, ${wave.alpha})`;
            ctx.lineWidth = Math.max(1, dpr * (wave.isManual ? 2.2 : 1.6));
            ctx.shadowColor = `rgba(${r1}, ${g1}, ${b1}, ${wave.alpha})`;
            ctx.shadowBlur = 10 * dpr;
            ctx.stroke();
            nextWaves.push(wave);
          }
        }
        ctx.restore();
        pulseWavesRef.current = nextWaves;
      }

      // 4. Smoke plasma filaments
      const layers = styleRef.current === 'vortex' ? 4 : 3;
      ctx.save();
      if (curPhase === 'speaking' || hoverLevel > 0.1) {
        ctx.shadowColor = `rgba(${r1}, ${g1}, ${b1}, ${0.28 + energy * 0.45})`;
        ctx.shadowBlur = (6 + energy * 14) * dpr;
      }
      for (let layer = 0; layer < layers; layer++) {
        ctx.beginPath();
        const points = 72;
        for (let i = 0; i <= points; i++) {
          const theta = (i / points) * Math.PI * 2;
          const wave1 = Math.sin(theta * (3 + layer) + time * (1.4 + layer * 0.35));
          const wave2 = Math.cos(theta * (5 - layer) - time * 1.1);
          const radius =
            baseR * (0.76 + layer * 0.17) +
            (wave1 * 0.65 + wave2 * 0.35) * baseR * (0.09 + energy * 0.34);
          const x = cx + Math.cos(theta) * radius;
          const y = cy + Math.sin(theta) * radius;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        const alpha = Math.min(0.9, 0.52 - layer * 0.11 + energy * 0.24 + hoverLevel * 0.12);
        ctx.strokeStyle =
          layer % 2 === 0
            ? `rgba(${r1}, ${g1}, ${b1}, ${alpha})`
            : `rgba(${r2}, ${g2}, ${b2}, ${alpha})`;
        ctx.lineWidth = Math.max(1.2, dpr * (2.1 - layer * 0.35));
        ctx.stroke();
      }
      ctx.restore();

      // 5. Luminous core sphere pulsing with vocal energy
      const coreRadius = baseR * (0.46 + energy * 0.22 + hoverLevel * 0.05);
      const coreGrad = ctx.createRadialGradient(
        cx - baseR * 0.14,
        cy - baseR * 0.14,
        baseR * 0.04,
        cx,
        cy,
        coreRadius,
      );
      coreGrad.addColorStop(0, `rgba(255, 255, 255, ${Math.min(0.98, 0.8 + energy * 0.18)})`);
      coreGrad.addColorStop(0.45, `rgba(${r1}, ${g1}, ${b1}, ${Math.min(0.95, 0.68 + energy * 0.25)})`);
      coreGrad.addColorStop(1, `rgba(${r2}, ${g2}, ${b2}, ${0.08 + energy * 0.12})`);
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, coreRadius, 0, Math.PI * 2);
      ctx.fill();

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [audioElement]);

  const spawnManualPulse = () => {
    pulseWavesRef.current.push({
      radiusFactor: 0.55,
      alpha: 0.9,
      speed: 0.036,
      isManual: true,
    });
  };

  const handleInteract = () => {
    spawnManualPulse();
    onCoreClickRef.current?.();
  };

  const resolvedHeight = heightPx ?? (variant === 'stage' ? 320 : 210);
  const interactive = Boolean(onCoreClick);

  return (
    <div
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      aria-label={interactive ? `ZARA acoustic core (${phase})` : undefined}
      onPointerEnter={() => setIsHovered(true)}
      onPointerLeave={() => setIsHovered(false)}
      onClick={interactive ? handleInteract : undefined}
      onKeyDown={
        interactive
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleInteract();
              }
            }
          : undefined
      }
      className={`relative flex w-full items-center justify-center select-none ${
        interactive
          ? 'cursor-pointer rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400'
          : ''
      }`}
      style={{ height: `${resolvedHeight}px` }}
    >
      <canvas ref={canvasRef} className="h-full w-full" />
      {voiceLabel && variant !== 'stage' && (
        <span className="pointer-events-none absolute bottom-2 rounded-md border border-white/10 bg-[#050C19]/80 px-2 py-0.5 font-mono text-[10px] tracking-wide text-cyan-200">
          {voiceLabel} · {phase.toUpperCase()}
        </span>
      )}
    </div>
  );
}
