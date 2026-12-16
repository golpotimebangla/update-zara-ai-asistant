import { useCallback, useEffect, useRef, useState } from 'react';
import { authFetch } from '../security/session';
import { blobToBase64, encodeWav16k, resampleTo16k } from '../utils/wavAudio';
import type { LanguageMode } from '../types';

export type GeminiVoicePhase = 'idle' | 'listening' | 'transcribing';
export type GeminiVoiceEngine = 'live-speech' | 'gemini-audio';

interface UseGeminiVoiceInputOptions {
  languageMode: LanguageMode;
  onTranscriptReady: (text: string, autoSend: boolean) => Promise<void> | void;
  onError?: (message: string) => void;
}

function pickSupportedRecorderMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  return candidates.find((t) => MediaRecorder.isTypeSupported(t));
}

function createWarmedAudioContext(): AudioContext | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    return ctx;
  } catch {
    return null;
  }
}

export function useGeminiVoiceInput({
  languageMode,
  onTranscriptReady,
  onError,
}: UseGeminiVoiceInputOptions) {
  const [phase, setPhase] = useState<GeminiVoicePhase>('idle');
  const [engine] = useState<GeminiVoiceEngine>('gemini-audio');
  const [liveTranscript, setLiveTranscript] = useState('');
  const [audioLevel, setAudioLevel] = useState(0);
  const [speechDetected, setSpeechDetected] = useState(false);

  const phaseRef = useRef<GeminiVoicePhase>('idle');
  phaseRef.current = phase;
  const languageModeRef = useRef<LanguageMode>(languageMode);
  languageModeRef.current = languageMode;
  const autoSendOnFinishRef = useRef(true);
  const onTranscriptReadyRef = useRef(onTranscriptReady);
  onTranscriptReadyRef.current = onTranscriptReady;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const procRef = useRef<ScriptProcessorNode | null>(null);
  const analyserTimerRef = useRef<number | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedPartsRef = useRef<BlobPart[]>([]);
  const recorderMimeRef = useRef<string>('audio/webm');
  const pcmChunksRef = useRef<Float32Array[]>([]);
  const totalSamplesRef = useRef(0);
  const peakAmplitudeRef = useRef(0);
  const startedAtRef = useRef(0);
  const cancelledRef = useRef(false);
  const finishingRef = useRef(false);

  const releaseAudioResources = useCallback(() => {
    if (analyserTimerRef.current !== null) {
      window.clearInterval(analyserTimerRef.current);
      analyserTimerRef.current = null;
    }
    if (procRef.current) {
      procRef.current.onaudioprocess = null;
      try {
        procRef.current.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      procRef.current = null;
    }
    if (mediaRecorderRef.current) {
      const rec = mediaRecorderRef.current;
      mediaRecorderRef.current = null;
      rec.ondataavailable = null;
      rec.onstop = null;
      if (rec.state !== 'inactive') {
        try {
          rec.stop();
        } catch {
          // Ignore stop errors
        }
      }
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setAudioLevel((prev) => (prev === 0 ? prev : 0));
    setSpeechDetected((prev) => (prev ? false : prev));
  }, []);

  const releaseRef = useRef(releaseAudioResources);
  releaseRef.current = releaseAudioResources;

  useEffect(() => () => releaseRef.current(), []);

  const cancel = useCallback(() => {
    cancelledRef.current = true;
    finishingRef.current = false;
    pcmChunksRef.current = [];
    recordedPartsRef.current = [];
    totalSamplesRef.current = 0;
    peakAmplitudeRef.current = 0;
    setLiveTranscript('');
    setPhase('idle');
    releaseAudioResources();
  }, [releaseAudioResources]);

  const stopRecorderAndCollectBlob = useCallback(async (): Promise<Blob | null> => {
    const rec = mediaRecorderRef.current;
    const mime = recorderMimeRef.current || 'audio/webm';
    if (!rec || rec.state === 'inactive') {
      const parts = recordedPartsRef.current;
      recordedPartsRef.current = [];
      return parts.length > 0 ? new Blob(parts, { type: mime }) : null;
    }

    return new Promise<Blob | null>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        const parts = recordedPartsRef.current;
        recordedPartsRef.current = [];
        mediaRecorderRef.current = null;
        resolve(parts.length > 0 ? new Blob(parts, { type: rec.mimeType || mime }) : null);
      };

      const fallbackTimer = window.setTimeout(done, 450);
      rec.onstop = () => {
        window.clearTimeout(fallbackTimer);
        done();
      };
      try {
        rec.stop();
      } catch {
        window.clearTimeout(fallbackTimer);
        done();
      }
    });
  }, []);

  const transcribePayload = useCallback(
    async (payload: { blob: Blob; mimeType: string }) => {
      setPhase('transcribing');
      try {
        const audioBase64 = await blobToBase64(payload.blob);
        const res = await authFetch('/api/voice/transcribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64,
            mimeType: payload.mimeType,
            languageMode: languageModeRef.current,
          }),
        });
        const data = (await res.json()) as { transcript?: string; error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Voice transcription failed.');
        }
        const clean = (data.transcript || '').trim();
        setPhase('idle');
        setLiveTranscript('');
        if (!clean) {
          onErrorRef.current?.('স্পষ্ট কথা শোনা যায়নি, অনুগ্রহ করে আবার বলুন।');
          return;
        }
        await onTranscriptReadyRef.current(clean, autoSendOnFinishRef.current);
      } catch (err) {
        setPhase('idle');
        setLiveTranscript('');
        onErrorRef.current?.(err instanceof Error ? err.message : 'Voice transcription failed.');
      }
    },
    [],
  );

  const finishNow = useCallback(
    (autoSend = true) => {
      autoSendOnFinishRef.current = autoSend;
      if (phaseRef.current !== 'listening' || finishingRef.current) return;
      finishingRef.current = true;

      void (async () => {
        const durationMs = Date.now() - startedAtRef.current;
        const pcmChunks = pcmChunksRef.current;
        const samples = totalSamplesRef.current;
        const peak = peakAmplitudeRef.current;
        pcmChunksRef.current = [];
        totalSamplesRef.current = 0;
        peakAmplitudeRef.current = 0;

        const recordedBlob = await stopRecorderAndCollectBlob();
        releaseAudioResources();

        if (cancelledRef.current) {
          setPhase('idle');
          return;
        }

        if (durationMs < 250) {
          setPhase('idle');
          onErrorRef.current?.('খুব ছোট অডিও — একটু স্পষ্ট করে আবার বলুন।');
          return;
        }

        if (samples >= 4000 && peak >= 0.0008) {
          const wavBlob = encodeWav16k(pcmChunks);
          await transcribePayload({ blob: wavBlob, mimeType: 'audio/wav' });
          return;
        }

        if (recordedBlob && recordedBlob.size >= 400) {
          await transcribePayload({
            blob: recordedBlob,
            mimeType: recordedBlob.type || recorderMimeRef.current || 'audio/webm',
          });
          return;
        }

        setPhase('idle');
        onErrorRef.current?.('কোনো কথা শোনা যায়নি, আবার মাইকে ট্যাপ করে বলুন।');
      })();
    },
    [releaseAudioResources, stopRecorderAndCollectBlob, transcribePayload],
  );

  const startGeminiAudioCapture = useCallback(
    async (preWarmedCtx: AudioContext | null) => {
      releaseAudioResources();
      cancelledRef.current = false;
      finishingRef.current = false;
      pcmChunksRef.current = [];
      recordedPartsRef.current = [];
      totalSamplesRef.current = 0;
      peakAmplitudeRef.current = 0;
      setLiveTranscript('');
      setPhase('listening');

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        if (preWarmedCtx) void preWarmedCtx.close().catch(() => {});
        setPhase('idle');
        onErrorRef.current?.('এই ব্রাউজারে মাইক্রোফোন অ্যাক্সেস পাওয়া যায়নি।');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        if (cancelledRef.current || finishingRef.current || phaseRef.current !== 'listening') {
          stream.getTracks().forEach((t) => t.stop());
          if (preWarmedCtx) void preWarmedCtx.close().catch(() => {});
          return;
        }
        streamRef.current = stream;
        startedAtRef.current = Date.now();

        // 1. Always start native MediaRecorder as reliable capture backbone
        if (typeof MediaRecorder !== 'undefined') {
          try {
            const preferredMime = pickSupportedRecorderMime();
            const rec = preferredMime
              ? new MediaRecorder(stream, { mimeType: preferredMime })
              : new MediaRecorder(stream);
            recorderMimeRef.current = rec.mimeType || preferredMime || 'audio/webm';
            rec.ondataavailable = (ev) => {
              if (ev.data && ev.data.size > 0) {
                recordedPartsRef.current.push(ev.data);
              }
            };
            rec.start(200);
            mediaRecorderRef.current = rec;
          } catch {
            mediaRecorderRef.current = null;
          }
        }

        // 2. Wire pre-warmed AudioContext (never hang indefinitely on resume)
        const ctx = preWarmedCtx || createWarmedAudioContext();
        if (ctx) {
          audioCtxRef.current = ctx;
          if (ctx.state === 'suspended') {
            await Promise.race([
              ctx.resume().catch(() => {}),
              new Promise<void>((resolve) => window.setTimeout(resolve, 200)),
            ]);
          }

          if (cancelledRef.current || finishingRef.current || phaseRef.current !== 'listening') {
            releaseAudioResources();
            return;
          }

          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 1024;
          source.connect(analyser);

          // 16kHz PCM collector
          const proc = ctx.createScriptProcessor(2048, 1, 1);
          const silentGain = ctx.createGain();
          silentGain.gain.value = 0;
          source.connect(proc);
          proc.connect(silentGain);
          silentGain.connect(ctx.destination);
          procRef.current = proc;

          let hasSpoken = false;
          let speechFrames = 0;
          let lastVoiceAt = startedAtRef.current;
          let noiseFloor = 0.0035;

          const timeBuf = new Float32Array(analyser.fftSize);
          analyserTimerRef.current = window.setInterval(() => {
            if (cancelledRef.current || finishingRef.current || phaseRef.current !== 'listening') {
              return;
            }
            const now = Date.now();
            analyser.getFloatTimeDomainData(timeBuf);
            let sum = 0;
            for (let i = 0; i < timeBuf.length; i++) {
              const v = timeBuf[i];
              sum += v * v;
            }
            const rms = Math.sqrt(sum / timeBuf.length);
            setAudioLevel(Math.min(1, rms * 7.5));

            if (!hasSpoken && rms > 0.00025) {
              noiseFloor = noiseFloor * 0.92 + Math.min(rms, 0.015) * 0.08;
            }
            const threshold = Math.max(0.0045, Math.min(0.028, noiseFloor * 2.0));
            const pastClickSettle = now - startedAtRef.current > 180;

            if (pastClickSettle && rms > threshold) {
              speechFrames += 1;
              lastVoiceAt = now;
              if (speechFrames >= 2) {
                hasSpoken = true;
                setSpeechDetected(true);
              }
            } else {
              speechFrames = 0;
              setSpeechDetected(false);
              if (hasSpoken && now - lastVoiceAt > 1650) {
                finishNow(autoSendOnFinishRef.current);
                return;
              }
            }

            if (now - startedAtRef.current >= 25_000) {
              finishNow(autoSendOnFinishRef.current);
            }
          }, 65);

          proc.onaudioprocess = (ev) => {
            if (cancelledRef.current || finishingRef.current || phaseRef.current !== 'listening') {
              return;
            }
            const raw = ev.inputBuffer.getChannelData(0);
            for (let i = 0; i < raw.length; i++) {
              const abs = Math.abs(raw[i]);
              if (abs > peakAmplitudeRef.current) peakAmplitudeRef.current = abs;
            }
            const chunk16k = new Float32Array(resampleTo16k(raw, ctx.sampleRate));
            pcmChunksRef.current.push(chunk16k);
            totalSamplesRef.current += chunk16k.length;
          };
        }
      } catch (err) {
        if (preWarmedCtx && audioCtxRef.current !== preWarmedCtx) {
          void preWarmedCtx.close().catch(() => {});
        }
        releaseAudioResources();
        setPhase('idle');
        onErrorRef.current?.(
          err instanceof Error && err.name === 'NotAllowedError'
            ? 'মাইক্রোফোন পারমিশন ব্লক করা আছে। ব্রাউজার থেকে Mic Allow করে দিন।'
            : 'মাইক্রোফোন চালু করা যায়নি।',
        );
      }
    },
    [finishNow, releaseAudioResources],
  );

  const start = useCallback(
    (autoSend = true) => {
      autoSendOnFinishRef.current = autoSend;
      if (phaseRef.current === 'listening') {
        finishNow(autoSend);
        return;
      }
      if (phaseRef.current === 'transcribing') return;
      // Create & resume AudioContext synchronously inside user click before any await
      const preWarmedCtx = createWarmedAudioContext();
      void startGeminiAudioCapture(preWarmedCtx);
    },
    [finishNow, startGeminiAudioCapture],
  );

  return {
    phase,
    engine,
    liveTranscript,
    audioLevel,
    speechDetected,
    isListening: phase === 'listening',
    isTranscribing: phase === 'transcribing',
    start,
    finishNow,
    cancel,
  };
}
