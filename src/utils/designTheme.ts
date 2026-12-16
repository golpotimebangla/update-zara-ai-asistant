import type { UiDesignConfig } from '../types';

export const DEFAULT_CLIENT_UI_DESIGN: UiDesignConfig = {
  accentColor: '#22d3ee',
  secondaryColor: '#2dd4bf',
  surfaceColor: '#060e1c',
  canvasColor: '#040914',
  accentPreset: 'cyan',
  glowIntensity: 1.0,
  panelRadiusPx: 12,
  fontScale: 1.0,
  avatarStyle: 'smoke',
  avatarHeightPx: 250,
  layoutPreset: 'cockpit',
  showGlobe: true,
  showCircuitRail: true,
  showGlobalHub: true,
  brandTitle: 'ZARA',
  panelCaption: 'SYSTEM READY',
  revision: 1,
};

export function applyUiDesignVars(design?: UiDesignConfig): void {
  if (typeof document === 'undefined') return;
  const merged = { ...DEFAULT_CLIENT_UI_DESIGN, ...(design ?? {}) };
  const style = document.documentElement.style;
  style.setProperty('--zara-accent', merged.accentColor);
  style.setProperty('--zara-secondary', merged.secondaryColor);
  style.setProperty('--zara-surface', merged.surfaceColor);
  style.setProperty('--zara-canvas', merged.canvasColor);
  style.setProperty('--zara-glow', String(merged.glowIntensity));
  style.setProperty('--zara-radius', `${merged.panelRadiusPx}px`);
  style.setProperty('--zara-font-scale', String(merged.fontScale));
}

const TEXT_ANSWER_PATTERNS: RegExp[] = [
  /\b(in\s+text|reply\s+in\s+text|answer\s+in\s+text|text\s+ans(?:wer)?|write\s+(?:it\s+)?in\s+text|write\s+it\s+down|show\s+text|text\s+output|text\s+mode)\b/i,
  /\b(text[\s-]*e\s*(?:ans(?:wer)?|uttor|reply|dao|dibe|bol|bolo)|tekste\s*(?:ans|uttor|dao)|likhe\s*(?:dao|de|uttor|bolo|pathao))\b/i,
  /(লিখে\s*দাও|লিখে\s*দেন|লিখে\s*উত্তর|লিখে\s*বলো|টেক্সটে\s*(?:উত্তর|দাও|বলো|আনসার)|টেক্সট\s*(?:আনসার|উত্তর|দাও|মোড|রিপ্লাই))/,
];

const VOICE_ANSWER_PATTERNS: RegExp[] = [
  /\b(in\s+voice|reply\s+in\s+voice|voice\s+ans(?:wer)?|voice\s+output|speak\s+it|voice\s+mode)\b/i,
  /\b(voice[\s-]*e\s*(?:ans(?:wer)?|uttor|reply|dao|bolo)|mukhe\s*(?:bolo|uttor))\b/i,
  /(ভয়েসে\s*(?:উত্তর|বলো|দাও)|শুধু\s*ভয়েস|মুখে\s*(?:বলো|উত্তর))/,
];

export function detectClientReplyMode(
  content: string,
  defaultOutputMode: 'voice' | 'text' = 'voice',
): 'voice' | 'text' {
  const text = (content || '').trim();
  if (!text) return defaultOutputMode;
  if (TEXT_ANSWER_PATTERNS.some((rx) => rx.test(text))) return 'text';
  if (VOICE_ANSWER_PATTERNS.some((rx) => rx.test(text))) return 'voice';
  return defaultOutputMode;
}
