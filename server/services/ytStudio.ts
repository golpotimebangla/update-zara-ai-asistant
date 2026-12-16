import { getStore, makeId, saveStore } from '../store.js';
import {
  completeTextWithFailover,
  generateImageWithFailover,
  generateVideoWithFailover,
} from './brainManager.js';
import { synthesizeFemaleSpeech } from './femaleTts.js';
import type {
  BrainProviderId,
  VoiceName,
  YtCharacter,
  YtProject,
  YtScene,
  YtSeoPack,
  YtUploadStatus,
} from '../../src/types.js';

function parseAiJson<T>(raw: string): T {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as T;
    }
    throw new Error('AI returned malformed JSON structure.');
  }
}

export function listYtProjects(): YtProject[] {
  return getStore().ytProjects;
}

export function getYtProject(id: string): YtProject | undefined {
  return getStore().ytProjects.find((p) => p.id === id);
}

export function deleteYtProject(id: string): boolean {
  const db = getStore();
  const prevLen = db.ytProjects.length;
  db.ytProjects = db.ytProjects.filter((p) => p.id !== id);
  if (db.ytProjects.length === prevLen) return false;
  saveStore();
  return true;
}

export async function createYtProjectFromAi(input: {
  topic: string;
  language?: 'bn' | 'en';
  format?: '16:9' | '9:16';
  tone?: string;
  sceneCount?: number;
  preferredBrain?: BrainProviderId;
}): Promise<{ project: YtProject; brainUsed: BrainProviderId }> {
  const topic = String(input.topic || '').trim().slice(0, 400);
  if (!topic) {
    throw new Error('Please enter a video topic or story idea.');
  }
  const language: 'bn' | 'en' = input.language === 'en' ? 'en' : 'bn';
  const format: '16:9' | '9:16' = input.format === '9:16' ? '9:16' : '16:9';
  const tone = String(input.tone || 'cinematic storytelling').trim().slice(0, 80);
  const sceneCount = Math.min(8, Math.max(3, Math.round(Number(input.sceneCount) || 4)));

  const systemInstruction = [
    'You are YT Agent, an expert YouTube Showrunner, Scriptwriter, Art Director, and YouTube SEO Strategist.',
    'Always return STRICT valid JSON ONLY (no markdown fences, no commentary).',
    `Write storyTitle, hook, fullScript, scene titles, scene narrations, and YouTube SEO titles/description/thumbnailOverlayText in ${
      language === 'bn' ? 'natural, engaging Bengali (বাংলা script)' : 'crisp, engaging English'
    }.`,
    'Write character appearancePrompt, scene visualPrompt, and thumbnailPrompt in rich, descriptive English for AI image/video generation, keeping character appearance consistent across every scene.',
  ].join(' ');

  const prompt = [
    `Create a complete ${format === '9:16' ? 'YouTube Shorts' : 'YouTube Video'} production blueprint.`,
    `Topic: "${topic}"`,
    `Tone: ${tone}`,
    `Number of scenes: ${sceneCount}`,
    '',
    'Return JSON matching this exact structure:',
    '{',
    '  "storyTitle": "Compelling story/video title",',
    '  "hook": "Opening 3-second viewer hook line",',
    '  "fullScript": "Complete narration script with clear flow",',
    '  "characters": [',
    '    {',
    '      "name": "Character Name",',
    '      "role": "Protagonist / Narrator / Antagonist",',
    '      "appearancePrompt": "Detailed visual appearance (age, outfit, colors, lighting, cinematic style) kept consistent across scenes",',
    '      "voiceStyle": "Calm warm / dramatic / energetic"',
    '    }',
    '  ],',
    '  "scenes": [',
    '    {',
    '      "title": "Scene title",',
    '      "narration": "Voiceover lines for this scene (1-3 punchy sentences)",',
    '      "visualPrompt": "Detailed visual prompt referencing character appearance, camera framing, lighting, mood",',
    '      "durationSec": 6,',
    '      "characterNames": ["Character Name"]',
    '    }',
    '  ],',
    '  "seo": {',
    '    "titles": ["High-CTR Title 1", "Curiosity Title 2", "Search-Optimized Title 3"],',
    '    "description": "Engaging YouTube description with chapter overview and CTA",',
    '    "tags": ["tag1", "tag2", "tag3", "tag4", "tag5", "tag6", "tag7", "tag8"],',
    '    "hashtags": ["#tag1", "#tag2", "#tag3", "#tag4"],',
    '    "targetKeywords": ["keyword 1", "keyword 2", "keyword 3"],',
    '    "thumbnailPrompt": "Dramatic high-contrast YouTube thumbnail visual prompt without text",',
    '    "thumbnailOverlayText": "2 TO 4 WORD HOOK"',
    '  }',
    '}',
  ].join('\n');

  const completion = await completeTextWithFailover({
    userPrompt: prompt,
    systemInstruction,
    preferredBrain: input.preferredBrain,
  });

  const parsed = parseAiJson<{
    storyTitle?: string;
    hook?: string;
    fullScript?: string;
    characters?: Array<{
      name?: string;
      role?: string;
      appearancePrompt?: string;
      voiceStyle?: string;
    }>;
    scenes?: Array<{
      title?: string;
      narration?: string;
      visualPrompt?: string;
      durationSec?: number;
      characterNames?: string[];
    }>;
    seo?: {
      titles?: string[];
      description?: string;
      tags?: string[];
      hashtags?: string[];
      targetKeywords?: string[];
      thumbnailPrompt?: string;
      thumbnailOverlayText?: string;
    };
  }>(completion.text);

  const characters: YtCharacter[] = (Array.isArray(parsed.characters) ? parsed.characters : [])
    .slice(0, 6)
    .map((c, idx) => ({
      id: makeId('char'),
      name: String(c.name || `Character ${idx + 1}`).trim(),
      role: String(c.role || 'Lead').trim(),
      appearancePrompt: String(c.appearancePrompt || `${topic}, cinematic portrait`).trim(),
      voiceStyle: String(c.voiceStyle || 'Natural expressive narration').trim(),
    }));

  const rawScenes = Array.isArray(parsed.scenes) && parsed.scenes.length > 0
    ? parsed.scenes
    : [
        {
          title: 'Opening Hook',
          narration: parsed.hook || topic,
          visualPrompt: `Cinematic wide opening shot illustrating ${topic}`,
          durationSec: 6,
          characterNames: characters.map((c) => c.name),
        },
      ];

  const scenes: YtScene[] = rawScenes.slice(0, 10).map((s, idx) => {
    const matchedIds = (s.characterNames || [])
      .map((cn) =>
        characters.find((c) => c.name.toLowerCase() === String(cn).trim().toLowerCase())?.id,
      )
      .filter((x): x is string => Boolean(x));
    return {
      id: makeId('scene'),
      index: idx + 1,
      title: String(s.title || `Scene ${idx + 1}`).trim(),
      narration: String(s.narration || '').trim(),
      visualPrompt: String(s.visualPrompt || `Cinematic scene for ${topic}`).trim(),
      durationSec: Math.min(20, Math.max(3, Math.round(Number(s.durationSec) || 6))),
      characterIds: matchedIds,
    };
  });

  const titles = Array.isArray(parsed.seo?.titles) && parsed.seo.titles.length > 0
    ? parsed.seo.titles.map((t) => String(t).trim()).filter(Boolean).slice(0, 5)
    : [String(parsed.storyTitle || topic).trim()];

  const seo: YtSeoPack = {
    titles,
    selectedTitle: titles[0] || String(parsed.storyTitle || topic).trim(),
    description: String(parsed.seo?.description || parsed.fullScript || topic).trim(),
    tags: Array.isArray(parsed.seo?.tags)
      ? parsed.seo.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 20)
      : [],
    hashtags: Array.isArray(parsed.seo?.hashtags)
      ? parsed.seo.hashtags.map((h) => String(h).trim()).filter(Boolean).slice(0, 8)
      : [],
    targetKeywords: Array.isArray(parsed.seo?.targetKeywords)
      ? parsed.seo.targetKeywords.map((k) => String(k).trim()).filter(Boolean).slice(0, 10)
      : [],
    thumbnailPrompt: String(
      parsed.seo?.thumbnailPrompt || `Dramatic high-contrast YouTube thumbnail for ${topic}`,
    ).trim(),
    thumbnailOverlayText: String(parsed.seo?.thumbnailOverlayText || titles[0] || topic)
      .trim()
      .slice(0, 48),
  };

  const now = new Date().toISOString();
  const project: YtProject = {
    id: makeId('ytproj'),
    topic,
    language,
    format,
    tone,
    storyTitle: String(parsed.storyTitle || titles[0] || topic).trim(),
    hook: String(parsed.hook || scenes[0]?.narration || '').trim(),
    fullScript:
      String(parsed.fullScript || '').trim() ||
      scenes.map((s) => `${s.title}: ${s.narration}`).join('\n\n'),
    characters,
    scenes,
    seo,
    uploadStatus: {
      status: 'draft',
      privacyStatus: 'private',
      updatedAt: now,
    },
    createdAt: now,
    updatedAt: now,
  };

  const db = getStore();
  db.ytProjects.unshift(project);
  db.ytProjects = db.ytProjects.slice(0, 12);
  saveStore();
  return { project, brainUsed: completion.brainUsed };
}

export function updateYtProject(
  projectId: string,
  patch: Partial<{
    storyTitle: string;
    hook: string;
    fullScript: string;
    characters: YtCharacter[];
    scenes: YtScene[];
    seo: Partial<YtSeoPack>;
    uploadStatus: Partial<YtUploadStatus>;
  }>,
): YtProject {
  const project = getYtProject(projectId);
  if (!project) {
    throw new Error('YT Studio project not found.');
  }
  if (typeof patch.storyTitle === 'string') project.storyTitle = patch.storyTitle;
  if (typeof patch.hook === 'string') project.hook = patch.hook;
  if (typeof patch.fullScript === 'string') project.fullScript = patch.fullScript;
  if (Array.isArray(patch.characters)) project.characters = patch.characters;
  if (Array.isArray(patch.scenes)) project.scenes = patch.scenes;
  if (patch.seo && typeof patch.seo === 'object') {
    project.seo = { ...project.seo, ...patch.seo };
  }
  if (patch.uploadStatus && typeof patch.uploadStatus === 'object') {
    project.uploadStatus = {
      status: project.uploadStatus?.status || 'draft',
      ...project.uploadStatus,
      ...patch.uploadStatus,
      updatedAt: new Date().toISOString(),
    };
  }
  project.updatedAt = new Date().toISOString();
  saveStore();
  return project;
}

export async function generateYtCharacterVisual(
  projectId: string,
  characterId: string,
): Promise<{ project: YtProject; imageDataUrl?: string; note?: string }> {
  const project = getYtProject(projectId);
  if (!project) throw new Error('YT Studio project not found.');
  const character = project.characters.find((c) => c.id === characterId);
  if (!character) throw new Error('Character not found.');

  try {
    const out = await generateImageWithFailover({
      prompt: `Character concept sheet portrait: ${character.name} (${character.role}). ${character.appearancePrompt}. Clean studio rim lighting, sharp facial details, consistent character reference.`,
      aspectRatio: '1:1',
    });
    character.previewDataUrl = out.imageDataUrl;
    project.updatedAt = new Date().toISOString();
    saveStore();
    return { project, imageDataUrl: out.imageDataUrl };
  } catch (err) {
    return {
      project,
      note: err instanceof Error ? err.message : 'External image brain not configured.',
    };
  }
}

export async function generateYtSceneVisual(
  projectId: string,
  sceneId: string,
): Promise<{ project: YtProject; imageDataUrl?: string; note?: string }> {
  const project = getYtProject(projectId);
  if (!project) throw new Error('YT Studio project not found.');
  const scene = project.scenes.find((s) => s.id === sceneId);
  if (!scene) throw new Error('Scene not found.');

  const charConsistency = project.characters
    .filter((c) => scene.characterIds.includes(c.id))
    .map((c) => `${c.name}: ${c.appearancePrompt}`)
    .join('; ');

  const fullPrompt = [
    scene.visualPrompt,
    charConsistency ? `Consistent characters: ${charConsistency}` : '',
    `Style: ${project.tone}, ultra-detailed cinematic film frame.`,
  ]
    .filter(Boolean)
    .join('. ');

  try {
    const out = await generateImageWithFailover({
      prompt: fullPrompt,
      aspectRatio: project.format,
    });
    scene.imageDataUrl = out.imageDataUrl;
    project.updatedAt = new Date().toISOString();
    saveStore();
    return { project, imageDataUrl: out.imageDataUrl };
  } catch (err) {
    return {
      project,
      note: err instanceof Error ? err.message : 'External image brain not configured.',
    };
  }
}

export async function generateYtThumbnailVisual(
  projectId: string,
  customPrompt?: string,
): Promise<{ project: YtProject; imageDataUrl?: string; note?: string }> {
  const project = getYtProject(projectId);
  if (!project) throw new Error('YT Studio project not found.');
  const prompt = (customPrompt || project.seo.thumbnailPrompt || project.storyTitle).trim();
  project.seo.thumbnailPrompt = prompt;

  try {
    const out = await generateImageWithFailover({
      prompt: `High-CTR YouTube thumbnail photography, dramatic lighting, vivid focal subject, clean negative space for bold title text: ${prompt}`,
      aspectRatio: '16:9',
    });
    project.seo.thumbnailDataUrl = out.imageDataUrl;
    project.updatedAt = new Date().toISOString();
    saveStore();
    return { project, imageDataUrl: out.imageDataUrl };
  } catch (err) {
    saveStore();
    return {
      project,
      note: err instanceof Error ? err.message : 'External image brain not configured.',
    };
  }
}

export async function generateYtSceneVideoClip(
  projectId: string,
  sceneId: string,
): Promise<{ project: YtProject; videoUrl?: string; note?: string }> {
  const project = getYtProject(projectId);
  if (!project) throw new Error('YT Studio project not found.');
  const scene = project.scenes.find((s) => s.id === sceneId);
  if (!scene) throw new Error('Scene not found.');

  try {
    const out = await generateVideoWithFailover({
      prompt: `${scene.visualPrompt}. Style: ${project.tone}`,
      aspectRatio: project.format,
      duration: scene.durationSec >= 8 ? '10s' : '5s',
    });
    scene.videoUrl = out.videoUrl;
    project.updatedAt = new Date().toISOString();
    saveStore();
    return { project, videoUrl: out.videoUrl };
  } catch (err) {
    return {
      project,
      note: err instanceof Error ? err.message : 'External video brain not configured.',
    };
  }
}

export async function generateYtProjectVoiceover(
  projectId: string,
  opts?: { sceneId?: string; voiceName?: VoiceName },
): Promise<{ project: YtProject; audioDataUrl: string; mimeType: string }> {
  const project = getYtProject(projectId);
  if (!project) throw new Error('YT Studio project not found.');

  const db = getStore();
  const voiceName = opts?.voiceName || db.settings.voiceName || 'Aoede';

  if (opts?.sceneId) {
    const scene = project.scenes.find((s) => s.id === opts.sceneId);
    if (!scene) throw new Error('Scene not found.');
    const speech = await synthesizeFemaleSpeech({
      text: scene.narration || scene.title,
      voiceName,
      isBnDefault: project.language === 'bn',
    });
    const audioDataUrl = `data:${speech.mimeType};base64,${speech.audioBase64}`;
    scene.voiceAudioDataUrl = audioDataUrl;
    scene.voiceMimeType = speech.mimeType;
    project.updatedAt = new Date().toISOString();
    saveStore();
    return { project, audioDataUrl, mimeType: speech.mimeType };
  }

  const fullNarration =
    project.fullScript?.trim() ||
    project.scenes.map((s) => s.narration).filter(Boolean).join('. ');

  const speech = await synthesizeFemaleSpeech({
    text: fullNarration,
    voiceName,
    isBnDefault: project.language === 'bn',
  });
  const audioDataUrl = `data:${speech.mimeType};base64,${speech.audioBase64}`;
  project.fullVoiceAudioDataUrl = audioDataUrl;
  project.fullVoiceMimeType = speech.mimeType;
  project.updatedAt = new Date().toISOString();
  saveStore();
  return { project, audioDataUrl, mimeType: speech.mimeType };
}

export async function optimizeYtProjectSeo(
  projectId: string,
  focus?: string,
  preferredBrain?: BrainProviderId,
): Promise<{ project: YtProject; brainUsed: BrainProviderId }> {
  const project = getYtProject(projectId);
  if (!project) throw new Error('YT Studio project not found.');

  const prompt = [
    `Optimize YouTube SEO & Thumbnail Hooks for this video project (${project.language === 'bn' ? 'Bengali' : 'English'}):`,
    `Title: ${project.storyTitle}`,
    `Topic: ${project.topic}`,
    `Summary: ${project.fullScript.slice(0, 900)}`,
    focus ? `Extra Focus: ${focus}` : '',
    '',
    'Return STRICT JSON ONLY:',
    '{',
    '  "titles": ["Title option 1", "Title option 2", "Title option 3"],',
    '  "description": "Full SEO description with hooks, chapter cues, and CTA",',
    '  "tags": ["tag1", "... up to 14 tags"],',
    '  "hashtags": ["#tag1", "#tag2", "#tag3", "#tag4"],',
    '  "targetKeywords": ["kw1", "kw2", "kw3", "kw4"],',
    '  "thumbnailPrompt": "Improved dramatic visual prompt for thumbnail",',
    '  "thumbnailOverlayText": "2 TO 4 WORD HOOK"',
    '}',
  ].join('\n');

  const completion = await completeTextWithFailover({
    userPrompt: prompt,
    systemInstruction: 'Return strict valid JSON only for YouTube SEO optimization.',
    preferredBrain,
  });

  const parsed = parseAiJson<Partial<YtSeoPack>>(completion.text);
  const nextTitles =
    Array.isArray(parsed.titles) && parsed.titles.length > 0
      ? parsed.titles.map((t) => String(t).trim()).filter(Boolean)
      : project.seo.titles;

  project.seo = {
    ...project.seo,
    titles: nextTitles,
    selectedTitle: nextTitles[0] || project.seo.selectedTitle,
    description: typeof parsed.description === 'string' && parsed.description.trim()
      ? parsed.description.trim()
      : project.seo.description,
    tags: Array.isArray(parsed.tags)
      ? parsed.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 20)
      : project.seo.tags,
    hashtags: Array.isArray(parsed.hashtags)
      ? parsed.hashtags.map((t) => String(t).trim()).filter(Boolean).slice(0, 8)
      : project.seo.hashtags,
    targetKeywords: Array.isArray(parsed.targetKeywords)
      ? parsed.targetKeywords.map((t) => String(t).trim()).filter(Boolean).slice(0, 12)
      : project.seo.targetKeywords,
    thumbnailPrompt: typeof parsed.thumbnailPrompt === 'string' && parsed.thumbnailPrompt.trim()
      ? parsed.thumbnailPrompt.trim()
      : project.seo.thumbnailPrompt,
    thumbnailOverlayText: typeof parsed.thumbnailOverlayText === 'string' && parsed.thumbnailOverlayText.trim()
      ? parsed.thumbnailOverlayText.trim().slice(0, 48)
      : project.seo.thumbnailOverlayText,
  };
  project.updatedAt = new Date().toISOString();
  saveStore();
  return { project, brainUsed: completion.brainUsed };
}
