import type { LanguageMode } from '../types';

function cleanForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_#>~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const MALE_VOICE_RE =
  /(\bmale\b|\bman\b|\bboy\b|bashkar|bhaskar|pradeep|pradip|david|mark|daniel|alex|fred|rishi|thomas|james|george|arthur|oliver|ryan|guy|eric|jacob|andrew|brian|christopher|roger|steffan|madhur|hemant|prabhat|amit|rahul|arjun|vikram|rohan|aaron|albert|bruce|ralph|jorge|diego|carlos|luca|matteo|hans|stefan|paul|reed|rocko|eddy|grandpa|junior)/i;

const FEMALE_VOICE_RE =
  /(female|woman|girl|nabanita|tanishaa|tanisha|kalpana|lekha|swara|neerja|heera|priya|aditi|raveena|veena|shreya|aria|jenny|zira|samantha|victoria|karen|tessa|fiona|moira|ava|allison|susan|hazel|libby|sonia|natasha|catherine|claire|sara|emma|olivia|ellen|kathy|shelley|sandy|flo|grandma|google\s*বাংলা|google\s*bengali|google\s*uk\s*english\s*female)/i;

function pickBestFemaleVoice(
  voices: SpeechSynthesisVoice[],
  targetLang: string,
  hasBengali: boolean,
): { voice?: SpeechSynthesisVoice; pitch: number } {
  if (!voices.length) {
    return { pitch: 1.38 };
  }

  const langPrefix = targetLang.slice(0, 2).toLowerCase();
  const isNotMale = (v: SpeechSynthesisVoice) => !MALE_VOICE_RE.test(v.name);
  const isConfirmedFemale = (v: SpeechSynthesisVoice) =>
    FEMALE_VOICE_RE.test(v.name) && isNotMale(v);

  const langVoices = voices.filter((v) => v.lang.toLowerCase().startsWith(langPrefix));

  // 1. Confirmed female voice in target language (e.g., Nabanita, Tanishaa, Google বাংলা, Jenny, Aria, Samantha)
  const confirmedInLang = langVoices.find(isConfirmedFemale);
  if (confirmedInLang) {
    return { voice: confirmedInLang, pitch: 1.15 };
  }

  // 2. Non-male voice in target language (e.g., unlabeled regional voice)
  const nonMaleInLang = langVoices.find(isNotMale);
  if (nonMaleInLang) {
    return { voice: nonMaleInLang, pitch: 1.34 };
  }

  // 3. If non-Bengali text, prefer any confirmed English female voice
  if (!hasBengali) {
    const enFemale = voices.find(
      (v) => v.lang.toLowerCase().startsWith('en') && isConfirmedFemale(v),
    );
    if (enFemale) {
      return { voice: enFemale, pitch: 1.15 };
    }
    const enNonMale = voices.find(
      (v) => v.lang.toLowerCase().startsWith('en') && isNotMale(v),
    );
    if (enNonMale) {
      return { voice: enNonMale, pitch: 1.32 };
    }
  }

  // 4. For Bengali script where only a male bn voice exists on the device (e.g. Bashkar), raise pitch clearly into female register
  if (langVoices[0]) {
    return { voice: langVoices[0], pitch: 1.56 };
  }

  // 5. Ultimate fallback: any confirmed female voice
  const anyFemale = voices.find(isConfirmedFemale);
  if (anyFemale) {
    return { voice: anyFemale, pitch: 1.15 };
  }

  return { pitch: 1.42 };
}

function loadVoicesWithShortWait(): Promise<SpeechSynthesisVoice[]> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return Promise.resolve([]);
  }
  const existing = window.speechSynthesis.getVoices();
  if (existing.length > 0) {
    return Promise.resolve(existing);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.speechSynthesis.removeEventListener?.('voiceschanged', finish);
      resolve(window.speechSynthesis.getVoices());
    };
    window.speechSynthesis.addEventListener?.('voiceschanged', finish);
    window.setTimeout(finish, 280);
  });
}

export function speakWithBrowserVoice(opts: {
  text: string;
  languageMode?: LanguageMode;
  onStart?: () => void;
  onBoundary?: () => void;
  onEnd?: () => void;
  onError?: () => void;
}): () => void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    opts.onEnd?.();
    return () => undefined;
  }

  const text = cleanForSpeech(opts.text);
  if (!text) {
    opts.onEnd?.();
    return () => undefined;
  }

  let cancelled = false;
  let finished = false;
  let keepAliveTimer: number | null = null;
  let watchdogTimer: number | null = null;

  const cleanup = () => {
    if (keepAliveTimer !== null) {
      window.clearInterval(keepAliveTimer);
      keepAliveTimer = null;
    }
    if (watchdogTimer !== null) {
      window.clearTimeout(watchdogTimer);
      watchdogTimer = null;
    }
  };

  const finish = (isError = false) => {
    if (finished) return;
    finished = true;
    cleanup();
    if (isError) {
      opts.onError?.();
    } else {
      opts.onEnd?.();
    }
  };

  void (async () => {
    try {
      const voices = await loadVoicesWithShortWait();
      if (cancelled || finished) return;

      window.speechSynthesis.cancel();
      const spokenSlice = text.slice(0, 1200);
      const utterance = new SpeechSynthesisUtterance(spokenSlice);
      const hasBengali = /[\u0980-\u09FF]/.test(spokenSlice);
      const targetLang = hasBengali
        ? 'bn-BD'
        : opts.languageMode === 'en'
          ? 'en-US'
          : opts.languageMode === 'bn'
            ? 'bn-BD'
            : 'en-US';

      const selected = pickBestFemaleVoice(voices, targetLang, hasBengali);
      utterance.lang = selected.voice?.lang || targetLang;
      utterance.rate = 0.97;
      utterance.pitch = selected.pitch;
      if (selected.voice) {
        utterance.voice = selected.voice;
      }

      utterance.onstart = () => {
        if (!cancelled) opts.onStart?.();
      };
      utterance.onboundary = () => {
        if (!cancelled) opts.onBoundary?.();
      };
      utterance.onend = () => finish(false);
      utterance.onerror = () => finish(cancelled ? false : true);

      // Chrome pauses speechSynthesis utterances after ~15s unless resumed periodically
      keepAliveTimer = window.setInterval(() => {
        if (finished || cancelled) return;
        try {
          if (window.speechSynthesis.speaking && window.speechSynthesis.paused) {
            window.speechSynthesis.resume();
          }
        } catch {
          // Ignore resume errors
        }
      }, 8000);

      // Watchdog guarantees speaking state never deadlocks auto-listening
      const maxMs = Math.max(5000, Math.min(45000, spokenSlice.length * 140));
      watchdogTimer = window.setTimeout(() => {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore
        }
        finish(false);
      }, maxMs);

      window.speechSynthesis.speak(utterance);
    } catch {
      finish(true);
    }
  })();

  return () => {
    cancelled = true;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore
    }
    finish(false);
  };
}
