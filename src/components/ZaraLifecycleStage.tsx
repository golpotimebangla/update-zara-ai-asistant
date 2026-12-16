import { AnimatePresence, motion } from 'motion/react';
import { Power, Sparkles } from 'lucide-react';

export type ZaraLifecyclePhase = 'opening' | 'active' | 'closing' | 'standby';

interface ZaraLifecycleStageProps {
  phase: ZaraLifecyclePhase;
  brandTitle?: string;
  accentColor?: string;
  secondaryColor?: string;
  isElectronDesktop?: boolean;
  onSkipOpening: () => void;
  onWakeUp: () => void;
}

const WAVE_BARS = [0.42, 0.75, 1, 0.64, 0.88, 0.52, 0.95, 0.68, 0.4];

export default function ZaraLifecycleStage({
  phase,
  brandTitle = 'ZARA',
  accentColor = '#22d3ee',
  secondaryColor = '#2dd4bf',
  isElectronDesktop = false,
  onSkipOpening,
  onWakeUp,
}: ZaraLifecycleStageProps) {
  return (
    <AnimatePresence>
      {phase === 'opening' && (
        <motion.div
          key="zara-opening"
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={{
            opacity: 0,
            scale: 1.08,
            filter: 'blur(8px)',
            transition: { duration: 0.38, ease: [0.16, 1, 0.3, 1] },
          }}
          onClick={onSkipOpening}
          className="fixed inset-0 z-[95] flex cursor-pointer items-center justify-center overflow-hidden bg-[#030712] select-none"
        >
          {/* Ambient radial core aura */}
          <motion.div
            initial={{ opacity: 0, scale: 0.55 }}
            animate={{ opacity: [0.15, 0.55, 0.38], scale: [0.65, 1.12, 1] }}
            transition={{ duration: 1.0, ease: [0.16, 1, 0.3, 1] }}
            className="pointer-events-none absolute h-[420px] w-[420px] rounded-full blur-[95px]"
            style={{
              background: `radial-gradient(circle, ${accentColor}55 0%, ${secondaryColor}28 45%, transparent 72%)`,
            }}
          />

          {/* Subtle holographic scanline sweep */}
          <div
            className="animate-zara-scanline pointer-events-none absolute inset-x-0 top-0 h-24 opacity-45"
            style={{
              background: `linear-gradient(180deg, transparent, ${accentColor}26, transparent)`,
            }}
          />

          {/* Central reactor & monogram */}
          <motion.div
            initial={{ opacity: 0, scale: 0.78 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
            className="relative flex flex-col items-center"
          >
            <div className="relative flex h-44 w-44 items-center justify-center">
              {/* Outer segmented ring */}
              <motion.div
                initial={{ scale: 0.6, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
                className="animate-zara-ring absolute inset-0 rounded-full border border-dashed"
                style={{ borderColor: `${accentColor}66` }}
              />

              {/* Middle counter-rotating arc ring */}
              <motion.div
                initial={{ scale: 0.72, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ duration: 0.5, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
                className="animate-zara-ring-rev absolute inset-3 rounded-full border-2 border-t-transparent border-b-transparent"
                style={{ borderLeftColor: accentColor, borderRightColor: secondaryColor }}
              />

              {/* Inner pulse ring */}
              <motion.div
                initial={{ scale: 0.8, opacity: 0 }}
                animate={{ scale: [0.88, 1.03, 1], opacity: [0.35, 0.9, 0.7] }}
                transition={{ duration: 0.85, delay: 0.12 }}
                className="absolute inset-7 rounded-full border"
                style={{
                  borderColor: `${accentColor}88`,
                  boxShadow: `0 0 28px ${accentColor}44, inset 0 0 22px ${accentColor}22`,
                }}
              />

              {/* Center core badge */}
              <motion.div
                initial={{ scale: 0.4, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: 'spring', stiffness: 260, damping: 20, delay: 0.1 }}
                className="relative flex h-20 w-20 items-center justify-center rounded-full border bg-[#061124]/95 shadow-2xl"
                style={{
                  borderColor: `${accentColor}aa`,
                  boxShadow: `0 0 36px ${accentColor}48`,
                }}
              >
                <Sparkles className="h-8 w-8" style={{ color: accentColor }} />
              </motion.div>
            </div>

            {/* Brand Title Reveal */}
            <motion.div
              initial={{ opacity: 0, y: 12, letterSpacing: '0.55em' }}
              animate={{ opacity: 1, y: 0, letterSpacing: '0.32em' }}
              transition={{ duration: 0.5, delay: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="mt-5 font-display text-2xl font-bold text-white"
              style={{ textShadow: `0 0 24px ${accentColor}77` }}
            >
              {brandTitle}
            </motion.div>

            {/* Neural Voice Bars */}
            <div className="mt-3 flex h-4 items-center gap-1">
              {WAVE_BARS.map((h, i) => (
                <motion.span
                  key={i}
                  initial={{ scaleY: 0.2, opacity: 0 }}
                  animate={{
                    scaleY: [0.25, h, 0.4],
                    opacity: [0.3, 1, 0.7],
                  }}
                  transition={{
                    duration: 0.75,
                    delay: 0.15 + i * 0.04,
                    ease: 'easeInOut',
                  }}
                  className="h-4 w-1 origin-center rounded-full"
                  style={{
                    background: `linear-gradient(to top, ${accentColor}, ${secondaryColor})`,
                  }}
                />
              ))}
            </div>

            <motion.p
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.85 }}
              transition={{ duration: 0.4, delay: 0.28 }}
              className="mt-3 font-mono text-[11px] tracking-[0.22em] text-cyan-200/80 uppercase"
            >
              Neural Companion Ready
            </motion.p>
          </motion.div>
        </motion.div>
      )}

      {phase === 'closing' && (
        <motion.div
          key="zara-closing"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          className="fixed inset-0 z-[99] flex items-center justify-center overflow-hidden bg-[#02050c]/95 backdrop-blur-md select-none"
        >
          {/* Vertical-to-horizontal CRT / Holo Beam Collapse */}
          <motion.div
            initial={{ scaleY: 1, scaleX: 1, opacity: 0.9 }}
            animate={{
              scaleY: [1, 0.015, 0.015, 0],
              scaleX: [1, 1, 0.08, 0],
              opacity: [0.85, 1, 0.95, 0],
            }}
            transition={{ duration: 0.42, ease: [0.4, 0, 0.2, 1], times: [0, 0.45, 0.82, 1] }}
            className="pointer-events-none absolute inset-0"
            style={{
              background: `radial-gradient(circle at center, ${accentColor}66 0%, #0b182e 42%, #02050c 85%)`,
              boxShadow: `0 0 60px ${accentColor}88`,
            }}
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: [0, 1, 0.9, 0], scale: [0.95, 1, 0.92, 0.85] }}
            transition={{ duration: 0.42 }}
            className="relative flex flex-col items-center gap-2 text-center"
          >
            <div
              className="flex h-12 w-12 items-center justify-center rounded-full border"
              style={{
                borderColor: `${accentColor}99`,
                boxShadow: `0 0 24px ${accentColor}55`,
              }}
            >
              <Power className="h-5 w-5" style={{ color: accentColor }} />
            </div>
            <p className="font-mono text-xs tracking-[0.26em] text-cyan-200 uppercase">
              {isElectronDesktop ? 'Shutting Down Core' : 'Entering Standby'}
            </p>
          </motion.div>
        </motion.div>
      )}

      {phase === 'standby' && (
        <motion.div
          key="zara-standby"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, scale: 1.05 }}
          transition={{ duration: 0.3 }}
          className="fixed inset-0 z-[98] flex flex-col items-center justify-center bg-[#02050c] text-center select-none"
        >
          <motion.div
            animate={{ scale: [1, 1.04, 1], opacity: [0.7, 1, 0.7] }}
            transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
            className="mb-6 flex h-24 w-24 items-center justify-center rounded-full border bg-[#060f1f]"
            style={{
              borderColor: `${accentColor}55`,
              boxShadow: `0 0 40px ${accentColor}28`,
            }}
          >
            <Power className="h-8 w-8" style={{ color: accentColor }} />
          </motion.div>

          <h2 className="font-display text-xl font-bold tracking-[0.25em] text-white">
            {brandTitle} STANDBY
          </h2>
          <p className="mt-2 text-xs text-slate-400">
            জারা এখন স্ট্যান্ডবাই মোডে আছে — আবার চালু করতে নিচের বাটনে ট্যাপ করুন
          </p>

          <button
            type="button"
            onClick={onWakeUp}
            className="mt-6 inline-flex items-center gap-2 rounded-xl border px-5 py-2.5 text-xs font-semibold tracking-wider text-white transition-all hover:scale-[1.03] active:scale-[0.98]"
            style={{
              borderColor: `${accentColor}88`,
              background: `linear-gradient(135deg, ${accentColor}26, ${secondaryColor}1e)`,
              boxShadow: `0 0 24px ${accentColor}30`,
            }}
          >
            <Sparkles className="h-4 w-4" style={{ color: accentColor }} />
            <span>Wake {brandTitle}</span>
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
