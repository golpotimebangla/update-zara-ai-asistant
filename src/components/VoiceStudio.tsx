import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Mic, MicOff, PhoneCall, PhoneOff, Radio, Send, Volume2 } from 'lucide-react';
import VoiceVisualizer, { type VoiceVisualizerPhase } from './VoiceVisualizer';
import { authFetch, getSession } from '../security/session';
import { speakWithBrowserVoice } from '../utils/bengaliSpeech';
import type { LanguageMode, SelfDesignTestReport, VoiceName, ChatMessage, ChatThread } from '../types';

interface VoiceStudioProps {
  activeThreadId: string;
  defaultVoice: VoiceName;
  languageMode: LanguageMode;
  autoListen: boolean;
  onToggleAutoListen: (next: boolean) => Promise<void>;
  onChangeVoice: (voice: VoiceName) => Promise<void>;
  onStreamCompleted: (payload: {
    userMessage: ChatMessage;
    assistantMessage: ChatMessage;
    thread: ChatThread;
    memories?: unknown[];
    tasks?: unknown[];
    settings?: unknown;
    brains?: unknown[];
    agents?: unknown[];
    remoteStatus?: unknown;
    selfUpdates?: unknown[];
    replyMode?: 'voice' | 'text';
    selfDesignReport?: SelfDesignTestReport;
  }) => void;
  onNotify: (msg: string) => void;
}

interface StudioTurn {
  id: string;
  speaker: 'you' | 'zara';
  text: string;
  at: string;
}

function resampleTo16k(input: Float32Array, fromRate: number): Float32Array {
  if (!fromRate || fromRate === 16000) return input;
  const ratio = fromRate / 16000;
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = input[idx] ?? 0;
    const s1 = input[Math.min(idx + 1, input.length - 1)] ?? s0;
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

function pcm16ToBase64(float32: Float32Array, sampleRate = 16000): string {
  const resampled = resampleTo16k(float32, sampleRate);
  const buf = new ArrayBuffer(resampled.length * 2);
  const view = new DataView(buf);
  for (let i = 0; i < resampled.length; i++) {
    const s = Math.max(-1, Math.min(1, resampled[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToFloat32Pcm(b64: string): Float32Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const view = new DataView(bytes.buffer);
  const samples = Math.floor(bytes.length / 2);
  const out = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    out[i] = view.getInt16(i * 2, true) / 32768;
  }
  return out;
}

export default function VoiceStudio({
  activeThreadId,
  defaultVoice,
  languageMode,
  autoListen,
  onToggleAutoListen,
  onChangeVoice,
  onStreamCompleted,
  onNotify,
}: VoiceStudioProps) {
  const [liveConnected, setLiveConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [phase, setPhase] = useState<VoiceVisualizerPhase>('idle');
  const [micLevel, setMicLevel] = useState(0);
  const [muted, setMuted] = useState(false);
  const [promptInput, setPromptInput] = useState('');
  const [turns, setTurns] = useState<StudioTurn[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const captureCtxRef = useRef<AudioContext | null>(null);
  const playCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const nextPlayTimeRef = useRef(0);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  const appendTurn = useCallback((speaker: 'you' | 'zara', text: string) => {
    const clean = text.trim();
    if (!clean) return;
    setTurns((prev) => [
      { id: `${Date.now()}-${Math.random()}`, speaker, text: clean, at: new Date().toLocaleTimeString() },
      ...prev,
    ].slice(0, 30));
  }, []);

  const stopLiveSession = useCallback(() => {
    wsRef.current?.close();
    wsRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (captureCtxRef.current) {
      void captureCtxRef.current.close().catch(() => {});
      captureCtxRef.current = null;
    }
    if (playCtxRef.current) {
      void playCtxRef.current.close().catch(() => {});
      playCtxRef.current = null;
    }
    setLiveConnected(false);
    setConnecting(false);
    setPhase('idle');
    setMicLevel(0);
  }, []);

  useEffect(() => () => stopLiveSession(), [stopLiveSession]);

  const playPcmChunk = useCallback((b64: string) => {
    try {
      if (!playCtxRef.current) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        playCtxRef.current = new AudioCtx({ sampleRate: 24000 });
        nextPlayTimeRef.current = playCtxRef.current.currentTime;
      }
      const ctx = playCtxRef.current;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      const samples = base64ToFloat32Pcm(b64);
      const buffer = ctx.createBuffer(1, samples.length, 24000);
      buffer.getChannelData(0).set(samples);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(ctx.destination);
      const when = Math.max(ctx.currentTime, nextPlayTimeRef.current);
      src.start(when);
      nextPlayTimeRef.current = when + buffer.duration;
      setPhase('speaking');
    } catch {
      // Ignore transient playback decode error
    }
  }, []);

  const startLiveSession = async () => {
    if (liveConnected || connecting) return;
    setConnecting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      streamRef.current = stream;

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const qs = new URLSearchParams({ voice: defaultVoice });
      const tok = getSession()?.token;
      if (tok) qs.set('token', tok);

      const ws = new WebSocket(`${proto}//${window.location.host}/ws/voice?${qs.toString()}`);
      wsRef.current = ws;

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as {
            type?: string;
            data?: string;
            text?: string;
            message?: string;
            action?: { summary?: string };
          };
          if (msg.type === 'ready') {
            setConnecting(false);
            setLiveConnected(true);
            setPhase('listening');
          } else if (msg.type === 'audio' && msg.data) {
            playPcmChunk(msg.data);
          } else if (msg.type === 'input_transcript' && msg.text) {
            appendTurn('you', msg.text);
          } else if ((msg.type === 'output_transcript' || msg.type === 'text') && msg.text) {
            appendTurn('zara', msg.text);
          } else if (msg.type === 'turn_complete') {
            setPhase('listening');
          } else if (msg.type === 'interrupted') {
            nextPlayTimeRef.current = 0;
            setPhase('listening');
          } else if (msg.type === 'tool' && msg.action?.summary) {
            onNotify(msg.action.summary);
          } else if (msg.type === 'error' && msg.message) {
            onNotify(msg.message);
            stopLiveSession();
          }
        } catch {
          // Ignore malformed WS message
        }
      };

      ws.onopen = async () => {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const capCtx = new AudioCtx();
        if (capCtx.state === 'suspended') {
          await Promise.race([
            capCtx.resume().catch(() => {}),
            new Promise<void>((resolve) => window.setTimeout(resolve, 200)),
          ]);
        }
        captureCtxRef.current = capCtx;
        const source = capCtx.createMediaStreamSource(stream);
        const proc = capCtx.createScriptProcessor(2048, 1, 1);
        const silentGain = capCtx.createGain();
        silentGain.gain.value = 0;
        source.connect(proc);
        proc.connect(silentGain);
        silentGain.connect(capCtx.destination);
        proc.onaudioprocess = (e) => {
          if (mutedRef.current || ws.readyState !== WebSocket.OPEN) return;
          const samples = e.inputBuffer.getChannelData(0);
          let peak = 0;
          for (let i = 0; i < samples.length; i++) {
            const abs = Math.abs(samples[i]);
            if (abs > peak) peak = abs;
          }
          setMicLevel(Math.min(1, peak * 4));
          ws.send(
            JSON.stringify({
              type: 'audio',
              mimeType: 'audio/pcm;rate=16000',
              data: pcm16ToBase64(samples, capCtx.sampleRate),
            }),
          );
        };
      };

      ws.onerror = () => {
        onNotify('Live Voice WebSocket connection failed.');
        stopLiveSession();
      };

      ws.onclose = () => {
        stopLiveSession();
      };
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Microphone permission required for Voice Studio.');
      stopLiveSession();
    }
  };

  const sendPromptInStudio = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = promptInput.trim();
    if (!text) return;
    setPromptInput('');
    appendTurn('you', text);

    if (liveConnected && wsRef.current?.readyState === WebSocket.OPEN) {
      setPhase('thinking');
      wsRef.current.send(JSON.stringify({ type: 'text', text }));
      return;
    }

    // Standard streaming + TTS fallback if Live session isn't running
    setPhase('thinking');
    try {
      const res = await authFetch('/api/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          threadId: activeThreadId || 'thread-welcome',
          content: text,
          replyMode: 'voice',
        }),
      });
      if (!res.body) throw new Error('Stream unavailable');
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      let evName = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() ?? '';
        for (const l of lines) {
          const line = l.trimEnd();
          if (line.startsWith('event:')) evName = line.slice(6).trim();
          else if (line.startsWith('data:')) {
            const payload = JSON.parse(line.slice(5).trim());
            if (evName === 'done' && payload?.assistantMessage?.content) {
              onStreamCompleted(payload);
              const reply = String(payload.assistantMessage.content);
              appendTurn('zara', reply);
              setPhase('speaking');
              speakWithBrowserVoice({
                text: reply,
                languageMode,
                onEnd: () => setPhase('idle'),
                onError: () => setPhase('idle'),
              });
            }
          }
        }
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Voice reply failed.');
      setPhase('idle');
    }
  };

  return (
    <div className="mx-auto max-w-[1000px] px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
            Gemini Live Voice Studio
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Bidirectional low-latency voice conversation with ZARA in natural Bengali or English.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={defaultVoice}
            onChange={(e) => void onChangeVoice(e.target.value as VoiceName)}
            aria-label="Female voice persona"
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 dark:border-white/10 dark:bg-[#10141F] dark:text-white"
          >
            <option value="Aoede">Aoede (Sweet Bengali)</option>
            <option value="Zephyr">Zephyr (Soft &amp; Gentle)</option>
            <option value="Kore">Kore (Warm &amp; Composed)</option>
            <option value="Leda">Leda (Youthful &amp; Clear)</option>
          </select>

          <button
            type="button"
            onClick={() => void onToggleAutoListen(!autoListen)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium whitespace-nowrap ${
              autoListen
                ? 'border-teal-400/40 bg-teal-500/15 text-teal-600 dark:text-teal-300'
                : 'border-slate-200 text-slate-600 dark:border-white/10 dark:text-slate-300'
            }`}
          >
            <Volume2 className="h-3.5 w-3.5" />
            <span>Auto-Mic {autoListen ? 'On' : 'Off'}</span>
          </button>
        </div>
      </div>

      <div className="mt-6 rounded-2xl border border-cyan-400/25 bg-[#060E1C] p-6 text-white shadow-xl">
        <VoiceVisualizer
          variant="compact"
          phase={phase}
          fallbackLevel={micLevel}
          voiceLabel={defaultVoice}
          heightPx={240}
        />

        <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
          {!liveConnected ? (
            <button
              type="button"
              disabled={connecting}
              onClick={() => void startLiveSession()}
              className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-6 py-2.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
            >
              {connecting ? <Loader2 className="h-4 w-4 animate-spin" /> : <PhoneCall className="h-4 w-4" />}
              <span>{connecting ? 'Connecting Live Voice...' : 'Start Live Voice Session'}</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium ${
                  muted
                    ? 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                    : 'border-cyan-400/35 bg-cyan-500/15 text-cyan-200'
                }`}
              >
                {muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                <span>{muted ? 'Unmute Mic' : 'Mute Mic'}</span>
              </button>
              <button
                type="button"
                onClick={stopLiveSession}
                className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-rose-500"
              >
                <PhoneOff className="h-4 w-4" />
                <span>End Session</span>
              </button>
            </>
          )}
        </div>

        <form onSubmit={sendPromptInStudio} className="mt-6 flex items-center gap-2">
          <input
            type="text"
            value={promptInput}
            onChange={(e) => setPromptInput(e.target.value)}
            placeholder="Or type a message for ZARA to answer aloud..."
            className="flex-1 rounded-xl border border-white/10 bg-[#040914] px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!promptInput.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-4 py-2.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-45"
          >
            <Send className="h-3.5 w-3.5" />
            <span>Send</span>
          </button>
        </form>
      </div>

      {turns.length > 0 && (
        <div className="mt-6 space-y-2 rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#10141F]">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
            <Radio className="h-3.5 w-3.5 text-cyan-500" />
            <span>Recent Voice Transcript</span>
          </div>
          <div className="space-y-2 pt-2">
            {turns.map((t) => (
              <div
                key={t.id}
                className="flex items-start justify-between gap-3 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs dark:bg-[#090B10]"
              >
                <div>
                  <span className="font-semibold text-cyan-600 dark:text-cyan-400">
                    {t.speaker === 'you' ? 'You' : 'ZARA'}:{' '}
                  </span>
                  <span className="text-slate-800 dark:text-slate-200">{t.text}</span>
                </div>
                <span className="shrink-0 text-[10px] text-slate-400 tabular-nums">{t.at}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
