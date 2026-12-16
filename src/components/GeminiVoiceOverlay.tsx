import { Loader2, Mic, Send, X } from 'lucide-react';
import type { GeminiVoiceEngine, GeminiVoicePhase } from '../hooks/useGeminiVoiceInput';

interface GeminiVoiceOverlayProps {
  phase: GeminiVoicePhase;
  engine: GeminiVoiceEngine;
  liveTranscript?: string;
  audioLevel: number;
  speechDetected: boolean;
  onSendNow: () => void;
  onCancel: () => void;
}

const BAR_WEIGHTS = [0.45, 0.72, 1, 0.85, 0.6, 0.92, 0.68, 0.42];

export default function GeminiVoiceOverlay({
  phase,
  engine,
  audioLevel,
  speechDetected,
  onSendNow,
  onCancel,
}: GeminiVoiceOverlayProps) {
  if (phase === 'idle') return null;

  const isTranscribing = phase === 'transcribing';

  return (
    <div className="mb-2.5 overflow-hidden rounded-2xl border border-cyan-400/45 bg-gradient-to-r from-[#071426]/95 via-[#0b1c36]/95 to-[#081b2a]/95 p-3 text-white shadow-[0_0_28px_rgba(34,211,238,0.18)] backdrop-blur-xl">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {/* Glowing Gemini Mic Core */}
          <div className="relative flex h-10 w-10 shrink-0 items-center justify-center">
            <span
              className="absolute inset-0 rounded-full bg-gradient-to-tr from-cyan-400 via-blue-500 to-teal-400 opacity-35 blur-sm transition-transform duration-150"
              style={{ transform: `scale(${1 + audioLevel * 0.45})` }}
            />
            <span className="relative flex h-9 w-9 items-center justify-center rounded-full border border-cyan-300/60 bg-gradient-to-br from-cyan-500/30 to-blue-600/30 text-cyan-200">
              {isTranscribing ? (
                <Loader2 className="h-4 w-4 animate-spin text-cyan-300" />
              ) : (
                <Mic className="h-4 w-4 text-cyan-200" />
              )}
            </span>
          </div>

          {/* Pure Voice-Wave Listening Indicator (No Premature Text Box Output) */}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <div className="flex h-5 items-center gap-0.5" aria-hidden="true">
                {BAR_WEIGHTS.map((w, idx) => {
                  const pct = isTranscribing
                    ? 35
                    : Math.max(22, Math.min(100, (0.2 + audioLevel * w) * 100));
                  return (
                    <span
                      key={idx}
                      className="w-1 rounded-full bg-gradient-to-t from-cyan-400 via-sky-400 to-teal-300 transition-[height] duration-75"
                      style={{ height: `${pct}%` }}
                    />
                  );
                })}
              </div>
              <span className="text-xs font-semibold text-cyan-200">
                {isTranscribing
                  ? 'ভয়েস প্রসেস হচ্ছে...'
                  : speechDetected
                    ? 'শুনছি... পুরো কথা শেষ করুন'
                    : engine === 'live-speech'
                      ? 'কথা বলুন (সরাসরি ভয়েস মোড)...'
                      : 'কথা বলুন (Gemini Voice)...'}
              </span>
            </div>

            <p className="mt-1 truncate text-[11px] text-slate-300">
              {isTranscribing
                ? 'আপনার সম্পূর্ণ কথা শেষ হয়েছে — জারা উত্তর প্রস্তুত করছে...'
                : speechDetected
                  ? 'কথা শেষ করে একটু থামলেই স্বয়ংক্রিয়ভাবে পাঠানো হবে (টেক্সট বক্সে লেখা হবে না)'
                  : 'ট্যাপ ছাড়াই আপনার কথা পুরোপুরি শেষ হওয়া পর্যন্ত শুনছে'}
            </p>
          </div>
        </div>

        {/* Actions */}
        {!isTranscribing && (
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={onSendNow}
              title="এখনই পাঠান"
              className="inline-flex h-8 items-center gap-1 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 px-3 text-xs font-semibold text-slate-950 hover:brightness-110"
            >
              <Send className="h-3.5 w-3.5" />
              <span>পাঠান</span>
            </button>

            <button
              type="button"
              onClick={onCancel}
              aria-label="Cancel voice input"
              title="বাতিল করুন"
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-slate-300 hover:bg-rose-500/20 hover:text-rose-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
