import { useCallback, useEffect, useRef, useState } from 'react';
import {
  isBrowserSpeechRecognitionSupported,
  startBrowserSpeechRecognition,
  type SpeechCaptureController,
} from '../utils/browserSpeechRecognition';
import { encodeWav16k, resampleTo16k } from '../utils/wavAudio';
import type { LanguageMode } from '../types';

export type AutoVoiceEngine = 'live-speech' | 'pcm-vad';

interface UseAutoVoiceInputOptions {
  enabled: boolean;
  isBusy: boolean;
  isSpeaking?: boolean;
  currentSpokenText?: string;
  onInterruptSpeaking?: () => void;
  languageMode: LanguageMode;
  onAudioCaptured: (blob: Blob) => Promise<void> | void;
  onTranscriptCaptured?: (text: string) => Promise<void> | void;
  onInterimTranscript?: (text: string) => void;
  onLevel?: (level: number) => void;
}

const STOP_COMMAND_RE =
  /(থামো|থামুন|থাম|থামাও|থামা|থেমে\s*যাও|থেমে\s*যা|থামতে\s*বলছি|থামতে\s*বল|চুপ\s*করো|চুপ\s*কর|চুপ|বন্ধ\s*করো|বন্ধ\s*কর|বন্ধ|রাখো|রাখ|স্টপ|কথা\s*বন্ধ|অনেক\s*হয়েছে|হয়েছে|হইছে|ব্যাস|বাস)|\b(stop|quiet|silence|pause|shut\s*up|enough|cancel|mute|hush|wait|hold\s*on|thamo|tham|thamao|theme|chup|bondo|bandho|rakho|rakh|hoise|hoyeche|bas|off)\b/i;

function isStopVoiceCommand(transcript: string, spokenText?: string): boolean {
  const clean = transcript.trim();
  if (!clean) return false;

  const words = clean.split(/\s+/);
  const tail = words.slice(-4).join(' ');
  const tailMatch = tail.match(STOP_COMMAND_RE);
  const fullMatch = tailMatch || clean.match(STOP_COMMAND_RE);
  if (!fullMatch) return false;

  const addressedZara = /(জারা|\bzara\b)/i.test(clean);
  if (!addressedZara && spokenText && tail.length >= 3) {
    const normalizedSpoken = spokenText.toLowerCase();
    const normalizedTail = tail.toLowerCase();
    if (words.length > 3 && normalizedSpoken.includes(normalizedTail)) {
      return false;
    }
  }
  return true;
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

export function useAutoVoiceInput({
  enabled,
  isBusy,
  isSpeaking = false,
  currentSpokenText = '',
  onInterruptSpeaking,
  languageMode,
  onAudioCaptured,
  onTranscriptCaptured,
  onInterimTranscript,
  onLevel,
}: UseAutoVoiceInputOptions) {
  const [isListening, setIsListening] = useState(false);
  const [isSpeechDetected, setIsSpeechDetected] = useState(false);
  const [permissionBlocked, setPermissionBlocked] = useState(false);
  const [needsGesture, setNeedsGesture] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [engine, setEngine] = useState<AutoVoiceEngine>('pcm-vad');

  const preferPcmVadRef = useRef(true);
  const isBusyRef = useRef(isBusy);
  isBusyRef.current = isBusy;
  const isSpeakingRef = useRef(isSpeaking);
  isSpeakingRef.current = isSpeaking;
  const prevSpeakingRef = useRef(isSpeaking);
  const speakingStartedAtRef = useRef(0);
  const speakingEchoFloorRef = useRef(0.008);
  const currentSpokenTextRef = useRef(currentSpokenText);
  currentSpokenTextRef.current = currentSpokenText;
  const onInterruptSpeakingRef = useRef(onInterruptSpeaking);
  onInterruptSpeakingRef.current = onInterruptSpeaking;
  const lastInterruptAtRef = useRef(0);
  const loudSpeechStartRef = useRef(0);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const onAudioCapturedRef = useRef(onAudioCaptured);
  onAudioCapturedRef.current = onAudioCaptured;
  const onTranscriptCapturedRef = useRef(onTranscriptCaptured);
  onTranscriptCapturedRef.current = onTranscriptCaptured;
  const onInterimTranscriptRef = useRef(onInterimTranscript);
  onInterimTranscriptRef.current = onInterimTranscript;
  const onLevelRef = useRef(onLevel);
  onLevelRef.current = onLevel;
  const prevEnabledRef = useRef(enabled);
  const lastLevelEmitRef = useRef(0);
  const startingVadRef = useRef(false);

  // Live Browser Speech refs
  const speechCtrlRef = useRef<SpeechCaptureController | null>(null);
  const pulseRafRef = useRef<number | null>(null);
  const speechActiveRef = useRef(false);
  const latestInterimRef = useRef('');

  // PCM Ring-Buffer VAD refs
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const procRef = useRef<ScriptProcessorNode | null>(null);
  const wakeCleanupRef = useRef<(() => void) | null>(null);
  const preRollChunksRef = useRef<Float32Array[]>([]);
  const preRollSamplesRef = useRef(0);
  const utteranceChunksRef = useRef<Float32Array[]>([]);
  const utteranceSamplesRef = useRef(0);
  const vadRecordingRef = useRef(false);
  const lastVoiceAtRef = useRef(0);
  const noiseFloorRef = useRef(0.005);

  const stopSpeechOnly = useCallback(() => {
    if (pulseRafRef.current !== null) {
      cancelAnimationFrame(pulseRafRef.current);
      pulseRafRef.current = null;
    }
    speechCtrlRef.current?.abort();
    speechCtrlRef.current = null;
    speechActiveRef.current = false;
    if (latestInterimRef.current) {
      latestInterimRef.current = '';
      onInterimTranscriptRef.current?.('');
    }
    setInterimTranscript((prev) => (prev === '' ? prev : ''));
    setIsSpeechDetected((prev) => (prev ? false : prev));
    onLevelRef.current?.(0);
  }, []);

  const triggerSpeakInterrupt = useCallback(() => {
    const now = Date.now();
    if (now - lastInterruptAtRef.current < 750) return;
    lastInterruptAtRef.current = now;
    onInterruptSpeakingRef.current?.();
    if (speechCtrlRef.current) {
      stopSpeechOnly();
      setIsListening(false);
    }
  }, [stopSpeechOnly]);

  const stopAll = useCallback(() => {
    stopSpeechOnly();
    startingVadRef.current = false;
    wakeCleanupRef.current?.();
    wakeCleanupRef.current = null;

    if (procRef.current) {
      procRef.current.onaudioprocess = null;
      try {
        procRef.current.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      procRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.onstatechange = null;
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    preRollChunksRef.current = [];
    preRollSamplesRef.current = 0;
    utteranceChunksRef.current = [];
    utteranceSamplesRef.current = 0;
    vadRecordingRef.current = false;
    loudSpeechStartRef.current = 0;
    setIsSpeechDetected((prev) => (prev ? false : prev));
    setIsListening((prev) => (prev ? false : prev));
    onLevelRef.current?.(0);
  }, [stopSpeechOnly]);

  const pauseForManual = useCallback(() => {
    setNeedsGesture(false);
    stopAll();
  }, [stopAll]);

  const flushPcmUtterance = useCallback(() => {
    const activeChunks = vadRecordingRef.current
      ? utteranceChunksRef.current
      : preRollChunksRef.current;
    const totalSamples = vadRecordingRef.current
      ? utteranceSamplesRef.current
      : preRollSamplesRef.current;
    vadRecordingRef.current = false;
    setIsSpeechDetected(false);
    utteranceChunksRef.current = [];
    utteranceSamplesRef.current = 0;

    if (totalSamples >= 3500 && !isBusyRef.current && !isSpeakingRef.current) {
      const wavBlob = encodeWav16k(activeChunks);
      void onAudioCapturedRef.current(wavBlob);
    }
  }, []);

  const flushNow = useCallback(() => {
    if (engine === 'live-speech') {
      const text = latestInterimRef.current.trim();
      if (text) {
        stopSpeechOnly();
        setIsListening(false);
        void onTranscriptCapturedRef.current?.(text);
      }
      return;
    }
    flushPcmUtterance();
  }, [engine, flushPcmUtterance, stopSpeechOnly]);

  const cancelCurrent = useCallback(() => {
    if (engine === 'live-speech') {
      stopSpeechOnly();
      setIsListening(false);
      return;
    }
    vadRecordingRef.current = false;
    utteranceChunksRef.current = [];
    utteranceSamplesRef.current = 0;
    setIsSpeechDetected(false);
  }, [engine, stopSpeechOnly]);

  const startPcmVad = useCallback(
    async (preWarmedCtx: AudioContext | null = null) => {
      if (startingVadRef.current) {
        if (preWarmedCtx) void preWarmedCtx.close().catch(() => {});
        return;
      }
      stopAll();
      if (!enabledRef.current || isBusyRef.current) {
        if (preWarmedCtx) void preWarmedCtx.close().catch(() => {});
        return;
      }
      startingVadRef.current = true;
      preferPcmVadRef.current = true;
      setEngine('pcm-vad');

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        startingVadRef.current = false;
        if (preWarmedCtx) void preWarmedCtx.close().catch(() => {});
        setPermissionBlocked(true);
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        startingVadRef.current = false;
        if (!enabledRef.current || isBusyRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          if (preWarmedCtx) void preWarmedCtx.close().catch(() => {});
          return;
        }

        setPermissionBlocked(false);
        streamRef.current = stream;

        const ctx = preWarmedCtx || createWarmedAudioContext();
        if (!ctx) {
          stream.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
          setPermissionBlocked(true);
          return;
        }
        audioCtxRef.current = ctx;

        // NEVER await ctx.resume() indefinitely outside a gesture — race 180ms max!
        if (ctx.state === 'suspended') {
          await Promise.race([
            ctx.resume().catch(() => {}),
            new Promise<void>((resolve) => window.setTimeout(resolve, 180)),
          ]);
        }

        if (!enabledRef.current || isBusyRef.current) {
          stopAll();
          return;
        }

        // Attach audio graph immediately so once ctx resumes, frames flow without re-init
        const source = ctx.createMediaStreamSource(stream);
        const proc = ctx.createScriptProcessor(2048, 1, 1);
        const silentGain = ctx.createGain();
        silentGain.gain.value = 0;

        source.connect(proc);
        proc.connect(silentGain);
        silentGain.connect(ctx.destination);
        procRef.current = proc;

        noiseFloorRef.current = 0.0035;
        let vadSpeechFrames = 0;

        proc.onaudioprocess = (ev) => {
          if (!enabledRef.current) return;
          const raw = ev.inputBuffer.getChannelData(0);

          let sum = 0;
          for (let i = 0; i < raw.length; i++) {
            sum += raw[i] * raw[i];
          }
          const rms = Math.sqrt(sum / raw.length);
          const nowMs = Date.now();
          if (nowMs - lastLevelEmitRef.current > 65) {
            lastLevelEmitRef.current = nowMs;
            onLevelRef.current?.(Math.min(1, rms * 6.5));
          }

          if (isBusyRef.current) {
            vadRecordingRef.current = false;
            utteranceChunksRef.current = [];
            utteranceSamplesRef.current = 0;
            preRollChunksRef.current = [];
            preRollSamplesRef.current = 0;
            loudSpeechStartRef.current = 0;
            setIsSpeechDetected(false);
            return;
          }

          const now = Date.now();

          if (isSpeakingRef.current) {
            vadRecordingRef.current = false;
            utteranceChunksRef.current = [];
            utteranceSamplesRef.current = 0;
            preRollChunksRef.current = [];
            preRollSamplesRef.current = 0;
            setIsSpeechDetected(false);

            if (now - speakingStartedAtRef.current < 320) {
              speakingEchoFloorRef.current =
                speakingEchoFloorRef.current * 0.9 + Math.min(rms, 0.035) * 0.1;
              loudSpeechStartRef.current = 0;
              return;
            }

            if (rms < 0.032) {
              speakingEchoFloorRef.current = speakingEchoFloorRef.current * 0.96 + rms * 0.04;
            }
            const bargeThreshold = Math.max(0.022, Math.min(0.045, speakingEchoFloorRef.current * 2.2));
            if (rms > bargeThreshold) {
              if (!loudSpeechStartRef.current) {
                loudSpeechStartRef.current = now;
              } else if (now - loudSpeechStartRef.current >= 105) {
                loudSpeechStartRef.current = 0;
                triggerSpeakInterrupt();
              }
            } else {
              loudSpeechStartRef.current = 0;
            }
            return;
          }
          loudSpeechStartRef.current = 0;

          if (now - lastInterruptAtRef.current < 450) {
            preRollChunksRef.current = [];
            preRollSamplesRef.current = 0;
            return;
          }

          const chunk16k = new Float32Array(resampleTo16k(raw, ctx.sampleRate));

          if (!vadRecordingRef.current && rms > 0.00025) {
            noiseFloorRef.current = noiseFloorRef.current * 0.92 + Math.min(rms, 0.015) * 0.08;
          }
          const threshold = Math.max(0.0045, Math.min(0.028, noiseFloorRef.current * 2.0));

          if (rms > threshold) {
            lastVoiceAtRef.current = now;
            vadSpeechFrames += 1;
            if (!vadRecordingRef.current && vadSpeechFrames >= 2) {
              vadRecordingRef.current = true;
              setIsSpeechDetected(true);
              utteranceChunksRef.current = [...preRollChunksRef.current];
              utteranceSamplesRef.current = preRollSamplesRef.current;
              preRollChunksRef.current = [];
              preRollSamplesRef.current = 0;
            }
            if (vadRecordingRef.current) {
              utteranceChunksRef.current.push(chunk16k);
              utteranceSamplesRef.current += chunk16k.length;
              if (utteranceSamplesRef.current >= 16000 * 25) {
                flushPcmUtterance();
              }
            } else {
              preRollChunksRef.current.push(chunk16k);
              preRollSamplesRef.current += chunk16k.length;
            }
          } else if (vadRecordingRef.current) {
            vadSpeechFrames = 0;
            utteranceChunksRef.current.push(chunk16k);
            utteranceSamplesRef.current += chunk16k.length;
            if (now - lastVoiceAtRef.current > 1550) {
              flushPcmUtterance();
            }
          } else {
            vadSpeechFrames = 0;
            preRollChunksRef.current.push(chunk16k);
            preRollSamplesRef.current += chunk16k.length;
            while (preRollSamplesRef.current > 8000 && preRollChunksRef.current.length > 1) {
              const shifted = preRollChunksRef.current.shift();
              if (shifted) preRollSamplesRef.current -= shifted.length;
            }
          }
        };

        ctx.onstatechange = () => {
          if (audioCtxRef.current !== ctx) return;
          if (ctx.state === 'running' && enabledRef.current && !isBusyRef.current) {
            wakeCleanupRef.current?.();
            wakeCleanupRef.current = null;
            setNeedsGesture(false);
            setIsListening(true);
          }
        };

        if (ctx.state === 'suspended') {
          setNeedsGesture(true);
          setIsListening(false);
          const wake = () => {
            if (audioCtxRef.current === ctx) {
              void ctx.resume().catch(() => {});
            }
          };
          window.addEventListener('pointerdown', wake, { capture: true });
          window.addEventListener('keydown', wake, { capture: true });
          wakeCleanupRef.current = () => {
            window.removeEventListener('pointerdown', wake, { capture: true });
            window.removeEventListener('keydown', wake, { capture: true });
          };
        } else {
          setNeedsGesture(false);
          setIsListening(true);
        }
      } catch {
        startingVadRef.current = false;
        if (preWarmedCtx && audioCtxRef.current !== preWarmedCtx) {
          void preWarmedCtx.close().catch(() => {});
        }
        setPermissionBlocked(true);
        setIsListening(false);
      }
    },
    [flushPcmUtterance, stopAll, triggerSpeakInterrupt],
  );

  const startLiveSpeech = useCallback(() => {
    stopAll();
    if (!enabledRef.current || isBusyRef.current) return;
    if (!isBrowserSpeechRecognitionSupported()) {
      void startPcmVad();
      return;
    }

    preferPcmVadRef.current = false;
    setEngine('live-speech');
    setIsListening(true);

    const startMs = Date.now();
    const tickPulse = () => {
      if (!enabledRef.current || isBusyRef.current) return;
      const nowMs = Date.now();
      if (nowMs - lastLevelEmitRef.current > 75) {
        lastLevelEmitRef.current = nowMs;
        const t = (nowMs - startMs) * 0.008;
        const lvl =
          !isSpeakingRef.current && speechActiveRef.current
            ? 0.45 + Math.abs(Math.sin(t)) * 0.45
            : 0.08 + Math.abs(Math.sin(t * 0.45)) * 0.09;
        onLevelRef.current?.(lvl);
      }
      pulseRafRef.current = requestAnimationFrame(tickPulse);
    };
    pulseRafRef.current = requestAnimationFrame(tickPulse);

    let switchingToVad = false;
    speechCtrlRef.current = startBrowserSpeechRecognition({
      languageMode,
      continuous: true,
      autoFinalizeMs: 2250,
      onStart: () => {
        setPermissionBlocked(false);
      },
      onSpeechActivity: (active) => {
        if (!isBusyRef.current && !isSpeakingRef.current) {
          speechActiveRef.current = active;
          setIsSpeechDetected(active);
        }
      },
      onInterim: (txt) => {
        if (isBusyRef.current) return;
        if (isSpeakingRef.current) {
          if (isStopVoiceCommand(txt, currentSpokenTextRef.current)) {
            triggerSpeakInterrupt();
          }
          return;
        }
        latestInterimRef.current = txt;
        setInterimTranscript(txt);
        setIsSpeechDetected(true);
        onInterimTranscriptRef.current?.(txt);
      },
      onFinal: (txt) => {
        speechActiveRef.current = false;
        latestInterimRef.current = '';
        setInterimTranscript('');
        onInterimTranscriptRef.current?.('');
        setIsSpeechDetected(false);
        if (isBusyRef.current) return;
        if (isSpeakingRef.current) {
          if (isStopVoiceCommand(txt, currentSpokenTextRef.current)) {
            triggerSpeakInterrupt();
          }
          return;
        }
        if (txt.trim()) {
          void onTranscriptCapturedRef.current?.(txt.trim());
        }
      },
      onError: (err) => {
        if (err === 'not-allowed') {
          stopSpeechOnly();
          setPermissionBlocked(true);
          setIsListening(false);
          return;
        }
        if (
          err === 'network' ||
          err === 'service-not-allowed' ||
          err === 'audio-capture' ||
          err === 'not-supported'
        ) {
          switchingToVad = true;
          void startPcmVad();
        }
      },
      onEnd: () => {
        if (switchingToVad) return;
        stopSpeechOnly();
        setIsListening(false);
      },
    });
  }, [languageMode, startPcmVad, stopAll, stopSpeechOnly, triggerSpeakInterrupt]);

  const activate = useCallback(async () => {
    if (!enabledRef.current || isBusyRef.current) return;
    setPermissionBlocked(false);
    setNeedsGesture(false);
    // Warm & resume AudioContext synchronously inside user click before getUserMedia await
    const preWarmedCtx = createWarmedAudioContext();
    if (!preferPcmVadRef.current && isBrowserSpeechRecognitionSupported()) {
      if (preWarmedCtx) void preWarmedCtx.close().catch(() => {});
      startLiveSpeech();
    } else {
      await startPcmVad(preWarmedCtx);
    }
  }, [startLiveSpeech, startPcmVad]);

  const stopAllRef = useRef(stopAll);
  stopAllRef.current = stopAll;

  useEffect(() => {
    const wasSpeaking = prevSpeakingRef.current;
    prevSpeakingRef.current = isSpeaking;
    const wasEnabled = prevEnabledRef.current;
    prevEnabledRef.current = enabled;

    if (!wasSpeaking && isSpeaking) {
      speakingStartedAtRef.current = Date.now();
      speakingEchoFloorRef.current = Math.max(noiseFloorRef.current, 0.008);
      loudSpeechStartRef.current = 0;
    }

    if (!enabled) {
      if (
        wasEnabled ||
        speechCtrlRef.current ||
        streamRef.current ||
        audioCtxRef.current ||
        isListening
      ) {
        stopAll();
      }
      return;
    }

    if (isBusy) {
      if (speechCtrlRef.current || streamRef.current || audioCtxRef.current || isListening) {
        stopAll();
      }
      return;
    }

    if (wasSpeaking && !isSpeaking && !preferPcmVadRef.current && speechCtrlRef.current) {
      stopSpeechOnly();
      setIsListening((prev) => (prev ? false : prev));
      return;
    }

    if (!isListening && !permissionBlocked && !needsGesture && !startingVadRef.current) {
      const timer = window.setTimeout(() => {
        if (enabledRef.current && !isBusyRef.current && !startingVadRef.current) {
          void startPcmVad();
        }
      }, 180);
      return () => window.clearTimeout(timer);
    }
  }, [
    enabled,
    isBusy,
    isSpeaking,
    isListening,
    permissionBlocked,
    needsGesture,
    startPcmVad,
    stopAll,
    stopSpeechOnly,
  ]);

  useEffect(() => () => stopAllRef.current(), []);

  return {
    isListening,
    isSpeechDetected,
    permissionBlocked,
    needsGesture,
    interimTranscript,
    engine,
    speechFallbackActive: engine === 'live-speech',
    activate,
    flushNow,
    cancelCurrent,
    pauseForManual,
    switchToBrowserSpeechFallback: () => void startPcmVad(),
  };
}
