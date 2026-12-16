import { ThinkingLevel, Type } from '@google/genai';
import {
  GEMINI_CHAT_MODEL,
  GEMINI_FALLBACK_MODEL,
  isGeminiConfigured,
  isModelNotFoundOrUnsupportedError,
  withExponentialBackoff,
  withGeminiKeyFailover,
} from '../gemini.js';
import { getStore, makeId, saveStore } from '../store.js';
import { getDhakaTimeSnapshot } from './dhakaWeather.js';
import type {
  CompanionPresenceState,
  LanguageMode,
  UserDetectedMood,
  ZaraEmotionMood,
} from '../../src/types.js';

const USER_MOOD_LABELS: Record<UserDetectedMood, { bn: string; en: string }> = {
  happy: { bn: 'খুশি ও চনমনে', en: 'Happy' },
  calm: { bn: 'শান্ত ও স্বস্তিদায়ক', en: 'Calm' },
  focused: { bn: 'কাজে মনোযোগী', en: 'Focused' },
  tired: { bn: 'ক্লান্ত দেখাচ্ছে', en: 'Tired' },
  stressed: { bn: 'চাপ বা চিন্তায় আছেন', en: 'Stressed' },
  sad: { bn: 'মন খারাপ বা নিস্তেজ', en: 'Low / Sad' },
  excited: { bn: 'উৎসাহী ও প্রাণবন্ত', en: 'Excited' },
  away: { bn: 'ক্যামেরার সামনে নেই', en: 'Away from desk' },
  unknown: { bn: 'পর্যবেক্ষণ চলছে', en: 'Observing' },
};

const ZARA_EMOTION_LABELS: Record<ZaraEmotionMood, { bn: string; en: string }> = {
  warm: { bn: 'আন্তরিক ও স্নেহময়', en: 'Warm & Affectionate' },
  caring: { bn: 'যত্নশীল', en: 'Caring' },
  cheerful: { bn: 'উচ্ছ্বসিত ও হাসিখুশি', en: 'Cheerful' },
  focused: { bn: 'তৎপর ও মনোযোগী', en: 'Focused & Ready' },
  concerned: { bn: 'আপনাকে নিয়ে চিন্তিত', en: 'Concerned for You' },
  proud: { bn: 'গর্বিত ও অনুপ্রাণিত', en: 'Proud & Encouraging' },
  supportive: { bn: 'পাশে থাকা ও সহায়ক', en: 'Supportive' },
};

interface RamFrameSnapshot {
  base64: string;
  mimeType: string;
  capturedAtMs: number;
}

let liveFrame: RamFrameSnapshot | null = null;
let lastSpokenCheckInMs = 0;
let lastSpokenMood: UserDetectedMood = 'unknown';
let lastAutoCareTaskMs = 0;

const companionState: CompanionPresenceState = {
  webcamActive: false,
  userMood: 'unknown',
  userMoodLabelBn: USER_MOOD_LABELS.unknown.bn,
  userMoodLabelEn: USER_MOOD_LABELS.unknown.en,
  userEnergyLevel: 'unknown',
  zaraEmotion: 'warm',
  zaraEmotionLabelBn: ZARA_EMOTION_LABELS.warm.bn,
  zaraEmotionLabelEn: ZARA_EMOTION_LABELS.warm.en,
  zaraFeelingNoteBn: 'আমি সবসময় আপনার পাশে আছি, বলুন কী করতে হবে।',
  zaraFeelingNoteEn: 'I am right here beside you, ready whenever you need me.',
  visualObservationBn: 'ব্যাকগ্রাউন্ড দৃষ্টি এখনও চালু হয়নি। চালু থাকলে কোনো ক্যামেরা উইন্ডো ছাড়াই প্রয়োজনমতো আপনাকে দেখে অনুভূতি ও প্রয়োজন বুঝতে পারব।',
  visualObservationEn: 'Background sight is paused. Enable it when you want me to glance silently as needed with no camera window open.',
  proactiveNeedBn: 'কাজের অগ্রাধিকার, মেমোরি বা যেকোনো সফটওয়্যারের কাজে সাহায্য করার জন্য প্রস্তুত।',
  proactiveNeedEn: 'Ready to help with your tasks, schedule, and daily workflow.',
  frameAvailable: false,
};

export function getCompanionPresenceState(): CompanionPresenceState {
  return {
    ...companionState,
    frameAvailable: Boolean(liveFrame && Date.now() - liveFrame.capturedAtMs < 150_000),
  };
}

export function setWebcamPresenceActive(active: boolean): CompanionPresenceState {
  companionState.webcamActive = active;
  if (!active) {
    liveFrame = null;
    companionState.frameAvailable = false;
    companionState.userMood = 'unknown';
    companionState.userMoodLabelBn = USER_MOOD_LABELS.unknown.bn;
    companionState.userMoodLabelEn = USER_MOOD_LABELS.unknown.en;
    companionState.userEnergyLevel = 'unknown';
    companionState.visualObservationBn =
      'ব্যাকগ্রাউন্ড দৃষ্টি বন্ধ করা হয়েছে (গোপনীয়তা সুরক্ষিত)।';
    companionState.visualObservationEn =
      'Background sight paused for your privacy.';
  }
  return getCompanionPresenceState();
}

export function getFreshWebcamPart():
  | { base64: string; mimeType: string; capturedAgeSec: number }
  | null {
  if (!companionState.webcamActive || !liveFrame) return null;
  const ageMs = Date.now() - liveFrame.capturedAtMs;
  if (ageMs > 120_000) return null;
  return {
    base64: liveFrame.base64,
    mimeType: liveFrame.mimeType,
    capturedAgeSec: Math.round(ageMs / 1000),
  };
}

export function updateZaraCompanionFeeling(params: {
  zaraEmotion: ZaraEmotionMood;
  feelingNoteBn?: string;
  feelingNoteEn?: string;
  userMood?: UserDetectedMood;
  proactiveNeedBn?: string;
  proactiveNeedEn?: string;
}): CompanionPresenceState {
  const emotionMeta = ZARA_EMOTION_LABELS[params.zaraEmotion] || ZARA_EMOTION_LABELS.warm;
  companionState.zaraEmotion = params.zaraEmotion;
  companionState.zaraEmotionLabelBn = emotionMeta.bn;
  companionState.zaraEmotionLabelEn = emotionMeta.en;
  if (params.feelingNoteBn?.trim()) {
    companionState.zaraFeelingNoteBn = params.feelingNoteBn.trim().slice(0, 240);
  }
  if (params.feelingNoteEn?.trim()) {
    companionState.zaraFeelingNoteEn = params.feelingNoteEn.trim().slice(0, 240);
  }
  if (params.userMood && USER_MOOD_LABELS[params.userMood]) {
    companionState.userMood = params.userMood;
    companionState.userMoodLabelBn = USER_MOOD_LABELS[params.userMood].bn;
    companionState.userMoodLabelEn = USER_MOOD_LABELS[params.userMood].en;
  }
  if (params.proactiveNeedBn?.trim()) {
    companionState.proactiveNeedBn = params.proactiveNeedBn.trim().slice(0, 240);
  }
  if (params.proactiveNeedEn?.trim()) {
    companionState.proactiveNeedEn = params.proactiveNeedEn.trim().slice(0, 240);
  }
  return getCompanionPresenceState();
}

export function getCompanionContextForPrompt(): string {
  const state = getCompanionPresenceState();
  const lines = [
    `Live Companion Presence & Empathy State:`,
    `- Webcam Sight: ${state.webcamActive ? 'ACTIVE (ZARA can currently see the user)' : 'OFF'}`,
    `- ZARA's Current Inner Emotion: ${state.zaraEmotion} (${state.zaraEmotionLabelBn}) — "${state.zaraFeelingNoteBn}"`,
  ];
  if (state.webcamActive) {
    lines.push(
      `- Detected User Mood/Emotion: ${state.userMood} (${state.userMoodLabelBn}) | Energy: ${state.userEnergyLevel}`,
      `- What ZARA Currently Sees on Webcam: ${state.visualObservationBn}`,
      `- Anticipated Unspoken Need: ${state.proactiveNeedBn}`,
    );
  }
  return lines.join('\n');
}

interface VisionObservationPayload {
  userMood: UserDetectedMood;
  energyLevel: 'high' | 'moderate' | 'low' | 'unknown';
  zaraEmotion: ZaraEmotionMood;
  visualObservationBn: string;
  visualObservationEn: string;
  zaraFeelingNoteBn: string;
  zaraFeelingNoteEn: string;
  proactiveNeedBn: string;
  proactiveNeedEn: string;
  careCheckInBn: string;
  careCheckInEn: string;
  shouldSpeakProactively: boolean;
  autonomousCareTask?: {
    shouldCreate?: boolean;
    title?: string;
    notes?: string;
  };
}

const VALID_USER_MOODS: UserDetectedMood[] = [
  'happy',
  'calm',
  'focused',
  'tired',
  'stressed',
  'sad',
  'excited',
  'away',
  'unknown',
];

const VALID_ZARA_EMOTIONS: ZaraEmotionMood[] = [
  'warm',
  'caring',
  'cheerful',
  'focused',
  'concerned',
  'proud',
  'supportive',
];

export async function analyzeCompanionWebcamFrame(params: {
  imageBase64: string;
  mimeType?: string;
  trigger?: 'auto' | 'manual' | 'greeting';
  languageMode?: LanguageMode;
}): Promise<{
  state: CompanionPresenceState;
  shouldSpeakCheckIn: boolean;
  checkInTextBn: string;
  checkInTextEn: string;
  autonomousActions: string[];
}> {
  const cleanBase64 = params.imageBase64.replace(/^data:[^;]+;base64,/, '').trim();
  const mimeType = (params.mimeType || 'image/jpeg').trim();

  if (!cleanBase64 || cleanBase64.length < 100) {
    throw new Error('Webcam image data is missing.');
  }

  liveFrame = {
    base64: cleanBase64,
    mimeType,
    capturedAtMs: Date.now(),
  };
  companionState.webcamActive = true;
  companionState.frameAvailable = true;

  if (!isGeminiConfigured()) {
    throw new Error('GEMINI_API_KEY is required for live webcam emotion perception.');
  }

  const db = getStore();
  const userName = db.settings.userName || 'Jubayed';
  const dhakaNow = getDhakaTimeSnapshot();
  const openTasks = db.tasks
    .filter((t) => t.status === 'todo')
    .slice(0, 6)
    .map((t) => t.title);
  const trigger = params.trigger || 'auto';
  const prevMood = companionState.userMood;

  const promptText = [
    `You are ZARA — ${userName}'s real-life warm, emotionally alive personal companion and executive assistant sitting right beside them.`,
    `You watch ${userName} continuously on your own — they should NEVER have to tell you to look or notice how they feel.`,
    `Analyze this live webcam snapshot of ${userName} right now.`,
    `Context:`,
    `- Dhaka Time: ${dhakaNow.clock12En} (${dhakaNow.periodLabelEn} / ${dhakaNow.periodLabelBn})`,
    `- Previous User Mood: ${prevMood}`,
    `- Observation Trigger: ${trigger} ('greeting' = just opened eyes; 'auto' = your own continuous autonomous glance)`,
    `- Open User Tasks: ${openTasks.length ? openTasks.join('; ') : 'None currently queued'}`,
    ``,
    `Instructions:`,
    `1. Look genuinely at ${userName}'s face, eyes, posture, lighting, and whether they are present or stepped away.`,
    `2. Infer their honest emotion/state (happy, calm, focused, tired, stressed, sad, excited, or away).`,
    `3. Choose ZARA's own matching empathetic emotion (e.g., 'concerned' or 'caring' if they look tired/stressed/sad; 'cheerful' or 'proud' if happy/excited; 'warm' or 'supportive' if focused/calm).`,
    `4. Think like a caring real-life partner beside them: spot unspoken needs right away (drinking water, resting eyes late at night, cheering up, or lightening workload).`,
    `5. Write concise, heartfelt, natural Bengali (বাংলা script, NEVER use "নমস্কার") AND English lines. Keep careCheckIn to 1-2 warm, human sentences.`,
    `6. Set shouldSpeakProactively=true naturally when: greeting on camera start, user arrived back after being away, mood changed noticeably (e.g. focused->tired, calm->happy/stressed/sad), or they look visibly tired/stressed/sad/excited.`,
    `7. Optionally set autonomousCareTask.shouldCreate=true ONLY if they look clearly tired/stressed or it is late night and adding a small caring break/water/wrap-up reminder task on their board genuinely helps.`,
  ].join('\n');

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      userMood: { type: Type.STRING },
      energyLevel: { type: Type.STRING },
      zaraEmotion: { type: Type.STRING },
      visualObservationBn: { type: Type.STRING },
      visualObservationEn: { type: Type.STRING },
      zaraFeelingNoteBn: { type: Type.STRING },
      zaraFeelingNoteEn: { type: Type.STRING },
      proactiveNeedBn: { type: Type.STRING },
      proactiveNeedEn: { type: Type.STRING },
      careCheckInBn: { type: Type.STRING },
      careCheckInEn: { type: Type.STRING },
      shouldSpeakProactively: { type: Type.BOOLEAN },
      autonomousCareTask: {
        type: Type.OBJECT,
        properties: {
          shouldCreate: { type: Type.BOOLEAN },
          title: { type: Type.STRING },
          notes: { type: Type.STRING },
        },
      },
    },
    required: [
      'userMood',
      'energyLevel',
      'zaraEmotion',
      'visualObservationBn',
      'visualObservationEn',
      'zaraFeelingNoteBn',
      'zaraFeelingNoteEn',
      'proactiveNeedBn',
      'proactiveNeedEn',
      'careCheckInBn',
      'careCheckInEn',
      'shouldSpeakProactively',
    ],
  };

  const imagePart = {
    inlineData: {
      mimeType,
      data: cleanBase64,
    },
  };

  const parsed = await withGeminiKeyFailover(async (ai) => {
    const runWithModel = async (model: string) =>
      withExponentialBackoff(() =>
        ai.models.generateContent({
          model,
          contents: { parts: [imagePart, { text: promptText }] },
          config: {
            responseMimeType: 'application/json',
            responseSchema,
            ...(model === GEMINI_CHAT_MODEL
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
          },
        }),
      );

    let response;
    try {
      response = await runWithModel(GEMINI_CHAT_MODEL);
    } catch (err) {
      if (!isModelNotFoundOrUnsupportedError(err)) throw err;
      response = await runWithModel(GEMINI_FALLBACK_MODEL);
    }

    const rawJson = (response.text ?? '{}').trim();
    return JSON.parse(rawJson) as Partial<VisionObservationPayload>;
  });

  const resolvedMood: UserDetectedMood = VALID_USER_MOODS.includes(
    parsed.userMood as UserDetectedMood,
  )
    ? (parsed.userMood as UserDetectedMood)
    : 'calm';

  const resolvedZaraEmotion: ZaraEmotionMood = VALID_ZARA_EMOTIONS.includes(
    parsed.zaraEmotion as ZaraEmotionMood,
  )
    ? (parsed.zaraEmotion as ZaraEmotionMood)
    : 'warm';

  const resolvedEnergy: 'high' | 'moderate' | 'low' | 'unknown' =
    parsed.energyLevel === 'high' ||
    parsed.energyLevel === 'moderate' ||
    parsed.energyLevel === 'low'
      ? parsed.energyLevel
      : 'moderate';

  const moodMeta = USER_MOOD_LABELS[resolvedMood];
  const emotionMeta = ZARA_EMOTION_LABELS[resolvedZaraEmotion];
  const nowIso = new Date().toISOString();

  companionState.userMood = resolvedMood;
  companionState.userMoodLabelBn = moodMeta.bn;
  companionState.userMoodLabelEn = moodMeta.en;
  companionState.userEnergyLevel = resolvedEnergy;
  companionState.zaraEmotion = resolvedZaraEmotion;
  companionState.zaraEmotionLabelBn = emotionMeta.bn;
  companionState.zaraEmotionLabelEn = emotionMeta.en;
  companionState.visualObservationBn =
    (parsed.visualObservationBn || '').trim() || `আপনাকে ${moodMeta.bn} অবস্থায় দেখছি।`;
  companionState.visualObservationEn =
    (parsed.visualObservationEn || '').trim() || `I can see you looking ${moodMeta.en.toLowerCase()}.`;
  companionState.zaraFeelingNoteBn =
    (parsed.zaraFeelingNoteBn || '').trim() || 'আমি আপনার পাশেই আছি।';
  companionState.zaraFeelingNoteEn =
    (parsed.zaraFeelingNoteEn || '').trim() || 'I am right here with you.';
  companionState.proactiveNeedBn =
    (parsed.proactiveNeedBn || '').trim() || 'আপনার কোনো কাজ এগিয়ে দিতে বললেই করে দেব।';
  companionState.proactiveNeedEn =
    (parsed.proactiveNeedEn || '').trim() || 'Let me know how I can lighten your load.';
  companionState.lastObservedAt = nowIso;

  const autonomousActions: string[] = [];
  const nowMs = Date.now();
  const careTask = parsed.autonomousCareTask;
  if (
    careTask?.shouldCreate &&
    careTask.title?.trim() &&
    nowMs - lastAutoCareTaskMs >= 30 * 60_000
  ) {
    const cleanTitle = careTask.title.trim().slice(0, 120);
    const alreadyExists = db.tasks.some(
      (t) => t.status === 'todo' && t.title.toLowerCase() === cleanTitle.toLowerCase(),
    );
    if (!alreadyExists) {
      db.tasks.unshift({
        id: makeId('task'),
        title: cleanTitle,
        notes: (careTask.notes || 'জারা আপনার অবস্থা দেখে নিজে থেকেই এই যত্নশীল রিমাইন্ডারটি যোগ করেছে।').trim().slice(0, 300),
        priority: 'medium',
        status: 'todo',
        dueLabel: 'Right Now',
        createdAt: nowIso,
      });
      saveStore();
      lastAutoCareTaskMs = nowMs;
      autonomousActions.push(`স্বয়ংক্রিয় রিমাইন্ডার যোগ: ${cleanTitle}`);
    }
  }

  const checkInTextBn = (parsed.careCheckInBn || companionState.zaraFeelingNoteBn)
    .replace(/নমস্কার/g, 'স্বাগতম')
    .trim();
  const checkInTextEn = (parsed.careCheckInEn || companionState.zaraFeelingNoteEn).trim();

  const moodShifted =
    prevMood !== 'unknown' &&
    prevMood !== resolvedMood &&
    resolvedMood !== 'away';
  const moodTransitionCooldownOk = nowMs - lastSpokenCheckInMs >= 25_000;
  const repeatSameMoodCooldownOk =
    lastSpokenMood !== resolvedMood || nowMs - lastSpokenCheckInMs >= 75_000;

  const shouldSpeakCheckIn =
    trigger === 'manual' ||
    trigger === 'greeting' ||
    (moodShifted && moodTransitionCooldownOk) ||
    (Boolean(parsed.shouldSpeakProactively) && repeatSameMoodCooldownOk && moodTransitionCooldownOk);

  if (shouldSpeakCheckIn) {
    lastSpokenCheckInMs = nowMs;
    lastSpokenMood = resolvedMood;
    companionState.lastCheckInSpokenAt = nowIso;
  }

  return {
    state: getCompanionPresenceState(),
    shouldSpeakCheckIn,
    checkInTextBn,
    checkInTextEn,
    autonomousActions,
  };
}
