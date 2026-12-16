import {
  GEMINI_CHAT_MODEL,
  GEMINI_FALLBACK_MODEL,
  GEMINI_TRANSCRIBE_MODEL,
  GEMINI_TTS_DESIGN_MODEL,
  GEMINI_TTS_MODEL,
  createGeminiClientForKey,
  getGeminiApiKeys,
  isModelNotFoundOrUnsupportedError,
  isTransientGeminiError,
  withExponentialBackoff,
} from '../gemini.js';
import { getExternalAdapter } from './brainManager.js';
import type { LanguageMode, VoiceName } from '../../src/types.js';

export type FemaleVoiceName = 'Aoede' | 'Zephyr' | 'Kore' | 'Leda';

const FEMALE_VOICES: FemaleVoiceName[] = ['Aoede', 'Zephyr', 'Kore', 'Leda'];

export function resolveFemaleTtsVoice(
  requested?: string,
  fallback: string = 'Aoede',
): FemaleVoiceName {
  const pick = (raw?: string): FemaleVoiceName | undefined => {
    const clean = (raw || '').trim().toLowerCase();
    return FEMALE_VOICES.find((v) => v.toLowerCase() === clean);
  };
  return pick(requested) ?? pick(fallback) ?? 'Aoede';
}

function normalizeAudioMime(rawMime?: string): string {
  const base = (rawMime || 'audio/webm').split(';')[0].trim().toLowerCase();
  if (base === 'audio/x-wav' || base === 'audio/wave') return 'audio/wav';
  if (base === 'audio/x-m4a' || base === 'audio/m4a') return 'audio/mp4';
  if (
    base === 'audio/webm' ||
    base === 'audio/ogg' ||
    base === 'audio/mp4' ||
    base === 'audio/mpeg' ||
    base === 'audio/mp3' ||
    base === 'audio/wav' ||
    base === 'audio/aac' ||
    base === 'audio/flac'
  ) {
    return base;
  }
  return 'audio/webm';
}

function extensionForMime(mime: string): string {
  if (mime.includes('wav')) return 'wav';
  if (mime.includes('mp3') || mime.includes('mpeg')) return 'mp3';
  if (mime.includes('mp4')) return 'm4a';
  if (mime.includes('ogg')) return 'ogg';
  if (mime.includes('flac')) return 'flac';
  return 'webm';
}

function wrapPcm16AsWav(pcmBytes: Buffer, sampleRate = 24000, channels = 1): Buffer {
  const byteRate = sampleRate * channels * 2;
  const blockAlign = channels * 2;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmBytes.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmBytes.length, 40);
  return Buffer.concat([header, pcmBytes]);
}

function cleanSpeechText(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_#>~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1400);
}

async function synthesizeWithOpenAIFemaleFallback(
  spokenText: string,
  voiceUsed: FemaleVoiceName,
): Promise<{ audioBase64: string; mimeType: string; voiceUsed: FemaleVoiceName } | null> {
  const openAIFemaleVoice = voiceUsed === 'Kore' || voiceUsed === 'Leda' ? 'shimmer' : 'nova';
  for (const brainId of ['openai', 'omniroute'] as const) {
    const adapter = getExternalAdapter(brainId);
    if (!adapter) continue;
    for (const ep of adapter.getResolvedEndpoints()) {
      if (
        ep.baseUrl.includes('openrouter.ai') ||
        ep.baseUrl.includes('api.groq.com') ||
        ep.baseUrl.includes('api.x.ai')
      ) {
        continue;
      }
      for (const model of ['gpt-4o-mini-tts', 'tts-1']) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 20_000);
        try {
          const resp = await fetch(`${ep.baseUrl}/audio/speech`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${ep.apiKey}`,
            },
            body: JSON.stringify({
              model,
              voice: openAIFemaleVoice,
              input: spokenText,
              response_format: 'mp3',
            }),
            signal: controller.signal,
          });
          if (!resp.ok) continue;
          const buf = Buffer.from(await resp.arrayBuffer());
          if (buf.length < 128) continue;
          return {
            audioBase64: buf.toString('base64'),
            mimeType: 'audio/mpeg',
            voiceUsed,
          };
        } catch {
          continue;
        } finally {
          clearTimeout(timeout);
        }
      }
    }
  }
  return null;
}

async function transcribeWithOpenAIOrGroqFallback(
  audioBase64: string,
  baseMime: string,
): Promise<{ transcript: string } | null> {
  const bytes = Buffer.from(audioBase64, 'base64');
  if (bytes.length < 32) return null;
  const ext = extensionForMime(baseMime);

  for (const brainId of ['openai', 'omniroute'] as const) {
    const adapter = getExternalAdapter(brainId);
    if (!adapter) continue;
    for (const ep of adapter.getResolvedEndpoints()) {
      if (ep.baseUrl.includes('openrouter.ai') || ep.baseUrl.includes('api.x.ai')) {
        continue;
      }
      const model = ep.baseUrl.includes('groq.com') ? 'whisper-large-v3-turbo' : 'whisper-1';
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 25_000);
      try {
        const form = new FormData();
        form.append('file', new Blob([bytes], { type: baseMime }), `voice.${ext}`);
        form.append('model', model);
        const resp = await fetch(`${ep.baseUrl}/audio/transcriptions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${ep.apiKey}`,
          },
          body: form,
          signal: controller.signal,
        });
        if (!resp.ok) continue;
        const json = (await resp.json()) as { text?: string };
        const text = (json.text || '').trim();
        return { transcript: text };
      } catch {
        continue;
      } finally {
        clearTimeout(timeout);
      }
    }
  }
  return null;
}

export async function synthesizeFemaleSpeech(opts: {
  text: string;
  voiceName?: VoiceName;
  defaultVoiceName?: VoiceName;
  style?: string;
  isBnDefault?: boolean;
}): Promise<{ audioBase64: string; mimeType: string; voiceUsed: FemaleVoiceName }> {
  const spokenText = cleanSpeechText(opts.text || '');
  if (!spokenText) {
    throw new Error('Speech text is empty.');
  }

  const voiceUsed = resolveFemaleTtsVoice(opts.voiceName, opts.defaultVoiceName || 'Aoede');
  const styleCue =
    opts.style?.trim() ||
    (opts.isBnDefault
      ? 'Speak in a warm, sweet, gentle young Bengali woman voice with natural phrasing.'
      : 'Speak in a warm, gentle young woman voice with calm natural cadence.');

  const keys = getGeminiApiKeys();
  let lastErr: unknown;

  for (const key of keys) {
    const ttsClient = createGeminiClientForKey(key, 'v1beta');
    for (const model of [GEMINI_TTS_MODEL, GEMINI_TTS_DESIGN_MODEL]) {
      try {
        const resp = await withExponentialBackoff(
          () =>
            ttsClient.models.generateContent({
              model,
              contents: `Voice direction: ${styleCue}\nSpeak naturally:\n${spokenText}`,
              config: {
                responseModalities: ['AUDIO'],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName: voiceUsed },
                  },
                },
              },
            }),
          1,
          500,
        );

        const parts = resp.candidates?.[0]?.content?.parts || [];
        const audioPart = parts.find((p) => p.inlineData?.data);
        if (!audioPart?.inlineData?.data) {
          throw new Error('Gemini TTS returned no audio stream.');
        }

        const rawMime = audioPart.inlineData.mimeType || 'audio/pcm;rate=24000';
        const rawBytes = Buffer.from(audioPart.inlineData.data, 'base64');

        if (rawMime.includes('wav')) {
          return {
            audioBase64: rawBytes.toString('base64'),
            mimeType: 'audio/wav',
            voiceUsed,
          };
        }

        const rateMatch = /rate=(\d+)/i.exec(rawMime);
        const rate = rateMatch ? Number(rateMatch[1]) || 24000 : 24000;
        const wavBytes = wrapPcm16AsWav(rawBytes, rate, 1);
        return {
          audioBase64: wavBytes.toString('base64'),
          mimeType: 'audio/wav',
          voiceUsed,
        };
      } catch (err) {
        lastErr = err;
        if (isTransientGeminiError(err) || isModelNotFoundOrUnsupportedError(err)) continue;
        break;
      }
    }
  }

  const openAiOut = await synthesizeWithOpenAIFemaleFallback(spokenText, voiceUsed);
  if (openAiOut) return openAiOut;

  if (keys.length === 0) {
    throw new Error('No TTS key available (browser female speech fallback active).');
  }

  throw lastErr instanceof Error ? lastErr : new Error('Speech synthesis failed.');
}

export async function transcribeAudioBase64(opts: {
  audioBase64: string;
  mimeType?: string;
  languageMode?: LanguageMode;
}): Promise<{ transcript: string }> {
  const cleanBase64 = opts.audioBase64.replace(/^data:[^;]+;base64,/, '').trim();
  const baseMime = normalizeAudioMime(opts.mimeType);
  const keys = getGeminiApiKeys();

  const candidateModels = Array.from(
    new Set([GEMINI_TRANSCRIBE_MODEL, GEMINI_FALLBACK_MODEL, GEMINI_CHAT_MODEL]),
  );

  const langHint =
    opts.languageMode === 'en'
      ? 'The speaker primarily uses English (preserve any Bengali words if spoken).'
      : 'The speaker primarily uses Bengali, Banglish, or English. Write Bengali speech in clean natural Bengali script (keeping English app/software/tech words in English), and English speech in English.';

  const promptText = `${langHint} Transcribe the spoken words verbatim and accurately. Return ONLY the clean spoken text with no labels, quotes, or commentary. If the audio is silent or background noise with no intelligible speech, return an empty string.`;

  let lastErr: unknown;
  for (const key of keys) {
    const ai = createGeminiClientForKey(key, 'v1beta');
    for (const model of candidateModels) {
      try {
        const resp = await withExponentialBackoff(
          () =>
            ai.models.generateContent({
              model,
              contents: {
                parts: [
                  {
                    inlineData: {
                      mimeType: baseMime,
                      data: cleanBase64,
                    },
                  },
                  {
                    text: promptText,
                  },
                ],
              },
            }),
          1,
          450,
        );
        const text = (resp.text || '').trim();
        if (/^(\[?(inaudible|silence|no speech|music|noise|blank_audio)\]?)$/i.test(text)) {
          return { transcript: '' };
        }
        return { transcript: text };
      } catch (err) {
        lastErr = err;
        const msg = err instanceof Error ? err.message : String(err);
        if (
          isModelNotFoundOrUnsupportedError(err) ||
          isTransientGeminiError(err) ||
          msg.includes('not found') ||
          msg.includes('404')
        ) {
          continue;
        }
        break;
      }
    }
  }

  const whisperOut = await transcribeWithOpenAIOrGroqFallback(cleanBase64, baseMime);
  if (whisperOut) return whisperOut;

  if (keys.length === 0) {
    throw new Error('No transcription API key configured.');
  }

  throw lastErr instanceof Error ? lastErr : new Error('Audio transcription failed.');
}
