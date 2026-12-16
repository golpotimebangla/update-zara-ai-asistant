import type { LanguageMode } from '../types';

export interface SpeechCaptureController {
  stop: () => void;
  abort: () => void;
}

interface SpeechRecognitionAlternativeLike {
  transcript?: string;
}

interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex?: number;
  results?: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onsoundstart: (() => void) | null;
  onspeechstart: (() => void) | null;
  onspeechend: (() => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

type SpeechCtor = new () => SpeechRecognitionInstanceLike;

function getSpeechCtor(): SpeechCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechCtor;
    webkitSpeechRecognition?: SpeechCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function isBrowserSpeechRecognitionSupported(): boolean {
  return Boolean(getSpeechCtor());
}

export function startBrowserSpeechRecognition(opts: {
  languageMode: LanguageMode;
  continuous?: boolean;
  autoFinalizeMs?: number;
  onStart?: () => void;
  onSpeechActivity?: (active: boolean) => void;
  onInterim?: (text: string) => void;
  onFinal?: (text: string) => void;
  onError?: (err: string) => void;
  onEnd?: () => void;
}): SpeechCaptureController {
  const Ctor = getSpeechCtor();
  if (!Ctor) {
    opts.onError?.('not-supported');
    opts.onEnd?.();
    return { stop: () => undefined, abort: () => undefined };
  }

  const recognition = new Ctor();
  recognition.lang = opts.languageMode === 'en' ? 'en-US' : 'bn-BD';
  recognition.continuous = opts.continuous ?? true;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  let stopped = false;
  let finalized = false;
  let latestCombined = '';
  let lastCommittedIndex = -1;
  let silenceTimer: number | null = null;

  const clearSilenceTimer = () => {
    if (silenceTimer !== null) {
      window.clearTimeout(silenceTimer);
      silenceTimer = null;
    }
  };

  const commitAndStop = () => {
    clearSilenceTimer();
    if (finalized) return;
    const text = latestCombined.trim();
    if (text) {
      finalized = true;
      latestCombined = '';
      opts.onFinal?.(text);
    }
    if (!opts.continuous) {
      stopped = true;
      try {
        recognition.stop();
      } catch {
        // Ignore stop errors
      }
    }
  };

  recognition.onstart = () => {
    opts.onStart?.();
  };

  recognition.onsoundstart = () => {
    clearSilenceTimer();
    opts.onSpeechActivity?.(true);
  };

  recognition.onspeechstart = () => {
    clearSilenceTimer();
    opts.onSpeechActivity?.(true);
  };

  recognition.onspeechend = () => {
    opts.onSpeechActivity?.(false);
  };

  recognition.onresult = (ev) => {
    const results = ev.results;
    if (!results) return;

    const finalParts: string[] = [];
    const interimParts: string[] = [];

    for (let i = 0; i < results.length; i++) {
      if (i <= lastCommittedIndex) continue;
      const res = results[i];
      const chunk = (res?.[0]?.transcript || '').trim();
      if (!chunk) continue;
      if (res?.isFinal) {
        finalParts.push(chunk);
      } else {
        interimParts.push(chunk);
      }
    }

    const combined = [...finalParts, ...interimParts].join(' ').trim();
    if (!combined) return;

    latestCombined = combined;
    opts.onSpeechActivity?.(true);
    opts.onInterim?.(combined);

    clearSilenceTimer();

    // Always wait full pause threshold before committing so short mid-sentence breaths never cut off speech
    const delay = opts.autoFinalizeMs ?? 2250;

    silenceTimer = window.setTimeout(() => {
      if (stopped) return;
      if (opts.continuous) {
        // Advance committed pointer so continuous session emits clean separate utterances
        lastCommittedIndex = results.length - 1;
        const text = latestCombined.trim();
        latestCombined = '';
        if (text) {
          opts.onSpeechActivity?.(false);
          opts.onFinal?.(text);
        }
      } else {
        commitAndStop();
      }
    }, delay);
  };

  recognition.onerror = (ev) => {
    clearSilenceTimer();
    if (!stopped) {
      opts.onError?.(ev?.error || 'speech-error');
    }
  };

  recognition.onend = () => {
    clearSilenceTimer();
    opts.onSpeechActivity?.(false);
    if (!stopped) {
      const leftover = latestCombined.trim();
      if (leftover && !finalized) {
        finalized = true;
        latestCombined = '';
        opts.onFinal?.(leftover);
      }
      opts.onEnd?.();
    }
  };

  try {
    recognition.start();
  } catch (err) {
    clearSilenceTimer();
    opts.onError?.(err instanceof Error ? err.message : 'Unable to start speech recognition');
    opts.onEnd?.();
  }

  return {
    stop: () => {
      if (stopped) return;
      stopped = true;
      clearSilenceTimer();
      const leftover = latestCombined.trim();
      if (leftover && !finalized) {
        finalized = true;
        latestCombined = '';
        opts.onFinal?.(leftover);
      }
      try {
        recognition.stop();
      } catch {
        // Ignore already stopped
      }
    },
    abort: () => {
      if (stopped) return;
      stopped = true;
      finalized = true;
      latestCombined = '';
      clearSilenceTimer();
      try {
        recognition.abort?.() ?? recognition.stop();
      } catch {
        // Ignore abort errors
      }
    },
  };
}
