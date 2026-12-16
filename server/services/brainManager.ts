import {
  GEMINI_CHAT_MODEL,
  GEMINI_FALLBACK_MODEL,
  getGeminiApiKeys,
  isGeminiConfigured,
  isQuotaOrRateLimitError,
  isTransientGeminiError,
  withExponentialBackoff,
  withGeminiKeyFailover,
} from '../gemini.js';
import { getStore, saveStore } from '../store.js';
import {
  BrainRequestError,
  OpenAICompatibleAdapter,
  type OpenAIMessage,
  type OpenAIToolDef,
} from './openAICompatibleAdapter.js';
import type { BrainProviderId, BrainProviderInfo, BrainStatus } from '../../src/types.js';

type ExternalBrainId = Exclude<BrainProviderId, 'gemini'>;

interface ExternalBrainMeta {
  id: ExternalBrainId;
  name: string;
  roleLabel: string;
  envKeys: string[];
  baseUrlEnv: string;
  defaultBaseUrl: string;
  modelEnv: string;
  defaultModel: string;
  envVarName: string;
  allowLoopback: boolean;
}

const EXTERNAL_BRAIN_METAS: Record<ExternalBrainId, ExternalBrainMeta> = {
  omniroute: {
    id: 'omniroute',
    name: 'OmniRoute',
    roleLabel: 'Multi-Provider Gateway & Model Router',
    envKeys: ['OMNIROUTE_API_KEYS', 'OMNIROUTE_API_KEY'],
    baseUrlEnv: 'OMNIROUTE_BASE_URL',
    defaultBaseUrl: 'http://127.0.0.1:20128/v1',
    modelEnv: 'OMNIROUTE_MODEL',
    defaultModel: 'gpt-4o-mini',
    envVarName: 'OMNIROUTE_API_KEY',
    allowLoopback: true,
  },
  freellmapi: {
    id: 'freellmapi',
    name: 'FreeLLMAPI',
    roleLabel: 'Fast OpenAI-Compatible Free & Pro Gateway',
    envKeys: ['FREELLMAPI_API_KEYS', 'FREELLMAPI_API_KEY'],
    baseUrlEnv: 'FREELLMAPI_BASE_URL',
    defaultBaseUrl: 'https://apifreellm.com/v1',
    modelEnv: 'FREELLMAPI_MODEL',
    defaultModel: 'apifreellm',
    envVarName: 'FREELLMAPI_API_KEY',
    allowLoopback: true,
  },
  openai: {
    id: 'openai',
    name: 'OpenAI Compatible',
    roleLabel: 'OpenAI, OpenRouter, Groq & xAI',
    envKeys: ['OPENAI_API_KEYS', 'OPENAI_API_KEY'],
    baseUrlEnv: 'OPENAI_BASE_URL',
    defaultBaseUrl: 'https://api.openai.com/v1',
    modelEnv: 'OPENAI_MODEL',
    defaultModel: 'gpt-4o-mini',
    envVarName: 'OPENAI_API_KEY',
    allowLoopback: false,
  },
  ollama: {
    id: 'ollama',
    name: 'Ollama',
    roleLabel: 'Local or Ollama Cloud Open-Weight Models',
    envKeys: ['OLLAMA_API_KEYS', 'OLLAMA_API_KEY'],
    baseUrlEnv: 'OLLAMA_BASE_URL',
    defaultBaseUrl: 'http://127.0.0.1:11434/v1',
    modelEnv: 'OLLAMA_MODEL',
    defaultModel: 'llama3.2',
    envVarName: 'OLLAMA_API_KEY',
    allowLoopback: true,
  },
};

const ALL_BRAINS_ORDER: BrainProviderId[] = ['omniroute', 'freellmapi', 'openai', 'ollama', 'gemini'];

export function isExternalBrainId(id: string): id is ExternalBrainId {
  return id === 'omniroute' || id === 'freellmapi' || id === 'openai' || id === 'ollama';
}

function parseKeysForEnvNames(names: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const name of names) {
    const raw = process.env[name] || '';
    for (const part of raw.split(/[,\n]/)) {
      const clean = part.trim().replace(/^["']|["']$/g, '');
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        out.push(clean);
      }
    }
  }
  return out;
}

function inferOpenAICompatibleEndpoint(apiKey: string): { baseUrl?: string; model?: string } | undefined {
  const k = apiKey.trim();
  if (k.startsWith('sk-or-')) {
    return { baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini' };
  }
  if (k.startsWith('gsk_')) {
    return { baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile' };
  }
  if (k.startsWith('xai-')) {
    return { baseUrl: 'https://api.x.ai/v1', model: 'grok-2-latest' };
  }
  return undefined;
}

function getBaseUrlForExternal(id: ExternalBrainId): string {
  const meta = EXTERNAL_BRAIN_METAS[id];
  const explicit = (process.env[meta.baseUrlEnv] || '').trim();
  if (explicit) return explicit;
  if (id === 'openai') {
    const firstKey = parseKeysForEnvNames(meta.envKeys)[0];
    const inferred = firstKey ? inferOpenAICompatibleEndpoint(firstKey)?.baseUrl : undefined;
    if (inferred) return inferred;
  }
  return meta.defaultBaseUrl;
}

function getModelForExternal(id: ExternalBrainId): string {
  const db = getStore();
  const meta = EXTERNAL_BRAIN_METAS[id];
  const override = db.brains[id]?.modelOverride?.trim();
  if (override) return override;
  const envModel = (process.env[meta.modelEnv] || '').trim();
  if (envModel) return envModel;
  if (id === 'openai' && !(process.env[meta.baseUrlEnv] || '').trim()) {
    const firstKey = parseKeysForEnvNames(meta.envKeys)[0];
    const inferred = firstKey ? inferOpenAICompatibleEndpoint(firstKey)?.model : undefined;
    if (inferred) return inferred;
  }
  return meta.defaultModel;
}

export function getExternalAdapter(id: ExternalBrainId): OpenAICompatibleAdapter | null {
  const meta = EXTERNAL_BRAIN_METAS[id];
  const keys = parseKeysForEnvNames(meta.envKeys);
  if (keys.length === 0 && id !== 'ollama') {
    return null;
  }
  const db = getStore();
  const hasCustomBaseUrl = Boolean((process.env[meta.baseUrlEnv] || '').trim());
  const hasCustomModel = Boolean(db.brains[id]?.modelOverride?.trim() || (process.env[meta.modelEnv] || '').trim());
  try {
    return new OpenAICompatibleAdapter({
      id,
      name: meta.name,
      baseUrl: getBaseUrlForExternal(id),
      apiKeys: keys,
      defaultModel: getModelForExternal(id),
      allowLoopback: meta.allowLoopback,
      resolveKeyEndpoint:
        id === 'openai' && !hasCustomBaseUrl
          ? (apiKey) => {
              const inferred = inferOpenAICompatibleEndpoint(apiKey);
              if (!inferred) return undefined;
              return {
                baseUrl: inferred.baseUrl,
                model: hasCustomModel ? undefined : inferred.model,
              };
            }
          : undefined,
    });
  } catch {
    return null;
  }
}

export function canTryExternalBrain(id: ExternalBrainId, forceIfSelected = false): boolean {
  const db = getStore();
  const entry = db.brains[id];
  if (!entry?.enabled && !forceIfSelected) return false;
  if (entry?.authInvalid && !forceIfSelected) return false;
  if (id === 'ollama') {
    return Boolean(process.env.OLLAMA_BASE_URL?.trim() || parseKeysForEnvNames(EXTERNAL_BRAIN_METAS.ollama.envKeys).length > 0);
  }
  return Boolean(getExternalAdapter(id));
}

export function markExternalBrainAuthInvalid(id: ExternalBrainId): void {
  const db = getStore();
  if (db.brains[id]) {
    db.brains[id].authInvalid = true;
    saveStore();
  }
}

export function clearExternalBrainAuthInvalid(id: ExternalBrainId): void {
  const db = getStore();
  if (db.brains[id]?.authInvalid) {
    db.brains[id].authInvalid = false;
    saveStore();
  }
}

export function getBrainExecutionOrder(preferredBrain?: BrainProviderId): BrainProviderId[] {
  const db = getStore();
  const order: BrainProviderId[] = [];
  const push = (id?: BrainProviderId) => {
    if (id && ALL_BRAINS_ORDER.includes(id) && !order.includes(id)) {
      order.push(id);
    }
  };
  push(preferredBrain);
  push(db.settings.primaryBrain);
  push(db.settings.secondaryBrain);
  push('gemini');
  for (const id of ALL_BRAINS_ORDER) push(id);
  return order;
}

export function getBrainProvidersInfo(): BrainProviderInfo[] {
  const db = getStore();
  const geminiKeys = getGeminiApiKeys();
  const geminiEntry = db.brains.gemini;
  const geminiStatus: BrainStatus = !geminiEntry.enabled
    ? 'disabled'
    : geminiKeys.length > 0
      ? 'ready'
      : 'unconfigured';

  const geminiInfo: BrainProviderInfo = {
    id: 'gemini',
    name: 'Google Gemini',
    roleLabel: 'Multimodal Native Voice, Live Search & Tools',
    status: geminiStatus,
    enabled: geminiEntry.enabled,
    secretConfigured: geminiKeys.length > 0,
    keyCount: geminiKeys.length,
    baseUrlConfigured: 'https://generativelanguage.googleapis.com',
    modelConfigured: GEMINI_CHAT_MODEL,
    envVarName: 'GEMINI_API_KEY',
    lastVerifiedAt: geminiEntry.lastVerifiedAt,
    availableModels: [GEMINI_CHAT_MODEL, GEMINI_FALLBACK_MODEL],
  };

  const externals: BrainProviderInfo[] = (Object.keys(EXTERNAL_BRAIN_METAS) as ExternalBrainId[]).map((id) => {
    const meta = EXTERNAL_BRAIN_METAS[id];
    const entry = db.brains[id];
    const keys = parseKeysForEnvNames(meta.envKeys);
    const hasSecret = keys.length > 0 || (id === 'ollama' && Boolean(process.env.OLLAMA_BASE_URL?.trim()));

    let status: BrainStatus = 'unconfigured';
    if (!entry.enabled) {
      status = 'disabled';
    } else if (!hasSecret) {
      status = 'unconfigured';
    } else if (entry.authInvalid) {
      status = 'pending_verification';
    } else if (entry.lastVerifiedAt || keys.length > 0) {
      status = 'ready';
    } else {
      status = 'pending_verification';
    }

    return {
      id,
      name: meta.name,
      roleLabel: meta.roleLabel,
      status,
      enabled: entry.enabled,
      secretConfigured: hasSecret,
      keyCount: keys.length,
      baseUrlConfigured: getBaseUrlForExternal(id),
      modelConfigured: getModelForExternal(id),
      envVarName: meta.envVarName,
      lastVerifiedAt: entry.lastVerifiedAt,
      availableModels: entry.availableModels || [getModelForExternal(id)],
    };
  });

  return [geminiInfo, ...externals];
}

export async function verifyBrainProvider(
  id: BrainProviderId,
): Promise<{ provider: BrainProviderInfo; models: string[] }> {
  const db = getStore();

  if (id === 'gemini') {
    if (!isGeminiConfigured()) {
      throw new Error('GEMINI_API_KEY is missing. Add a key in Settings > API Keys.');
    }
    const models = await withGeminiKeyFailover(async (ai) => {
      await ai.models.generateContent({
        model: GEMINI_FALLBACK_MODEL,
        contents: 'Respond with OK.',
      });
      return [GEMINI_CHAT_MODEL, GEMINI_FALLBACK_MODEL];
    });
    db.brains.gemini.lastVerifiedAt = new Date().toISOString();
    db.brains.gemini.authInvalid = false;
    db.brains.gemini.availableModels = models;
    saveStore();
    const provider = getBrainProvidersInfo().find((b) => b.id === 'gemini')!;
    return { provider, models };
  }

  const adapter = getExternalAdapter(id);
  if (!adapter) {
    throw new Error(`${EXTERNAL_BRAIN_METAS[id].name} API key is not configured.`);
  }
  const models = await adapter.listModels();
  db.brains[id].lastVerifiedAt = new Date().toISOString();
  db.brains[id].authInvalid = false;
  db.brains[id].availableModels = models;
  saveStore();
  const provider = getBrainProvidersInfo().find((b) => b.id === id)!;
  return { provider, models };
}

export async function runExternalBrainWithTools(
  id: ExternalBrainId,
  initialMessages: OpenAIMessage[],
  tools: OpenAIToolDef[],
  executeTool: (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>,
): Promise<{ content: string; model: string }> {
  const adapter = getExternalAdapter(id);
  if (!adapter) {
    throw new BrainRequestError(`${EXTERNAL_BRAIN_METAS[id].name} is not configured.`, 401, 'INVALID_API_KEY');
  }

  const working: OpenAIMessage[] = [...initialMessages];
  let finalModel = adapter.defaultModel;
  let toolsDisabledForCompat = tools.length === 0;
  let executedAnyTool = false;

  for (let round = 0; round < 5; round++) {
    let resp: { content: string; toolCalls: import('./openAICompatibleAdapter.js').OpenAIToolCall[]; model: string };
    try {
      resp = await adapter.completeChat({
        messages: working,
        tools: toolsDisabledForCompat ? undefined : tools,
      });
    } catch (err) {
      // If a gateway rejects function-calling schemas, check whether the message actually looks like an action/tool command.
      // Never strip tools silently for action commands — fail over to Gemini or another tool-capable brain instead!
      if (
        !toolsDisabledForCompat &&
        round === 0 &&
        err instanceof BrainRequestError &&
        (err.statusCode === 400 || err.statusCode === 422 || err.code === 'UNSUPPORTED_CAPABILITY')
      ) {
        const lastUserText = [...working]
          .reverse()
          .find((m) => m.role === 'user');
        const userStr = typeof lastUserText?.content === 'string' ? lastUserText.content : '';
        const needsTools = /\b(open|launch|start|close|find|search|read|dir|drive|run|click|type|screenshot|screen|explorer|cmd|powershell|terminal|file|folder|app|software|notepad|chrome|word|excel|powerpoint|photoshop|vscode|vlc|obs|pdf|doc|xls|ppt|desktop|downloads|documents|pictures|videos|music|create|write|save|delete|task|memory|design|theme|color|call|whatsapp|android|youtube|social|conference)\b|ওপেন|খোল|চালু|বন্ধ|খুঁজ|ফাইল|ফোল্ডার|ড্রাইভ|ডেস্কটপ|ডাউনলোড|ডকুমেন্ট|সফটওয়্যার|অ্যাপ|কম্পিউটার|স্ক্রিন|কনফারেন্স|লিখ|সেভ|বান|তৈরি/i.test(
          userStr,
        );
        if (needsTools) {
          throw new BrainRequestError(
            `${EXTERNAL_BRAIN_METAS[id].name} gateway rejected tool schemas; failing over to tool-capable brain.`,
            422,
            'UNSUPPORTED_CAPABILITY',
          );
        }
        toolsDisabledForCompat = true;
        resp = await adapter.completeChat({ messages: working });
      } else {
        throw err;
      }
    }

    finalModel = resp.model;

    if (!resp.toolCalls.length) {
      const trimmed = resp.content.trim();
      if (!trimmed && !executedAnyTool) {
        throw new BrainRequestError(
          `${EXTERNAL_BRAIN_METAS[id].name} returned an empty response.`,
          502,
          'PROVIDER_ERROR',
        );
      }
      return { content: trimmed, model: finalModel };
    }

    working.push({
      role: 'assistant',
      content: resp.content || '',
      tool_calls: resp.toolCalls,
    });

    for (const tc of resp.toolCalls) {
      let parsedArgs: Record<string, unknown> = {};
      try {
        parsedArgs = tc.function.arguments ? JSON.parse(tc.function.arguments) : {};
      } catch {
        parsedArgs = {};
      }
      executedAnyTool = true;
      const toolResult = await executeTool(tc.function.name, parsedArgs);
      working.push({
        role: 'tool',
        tool_call_id: tc.id,
        name: tc.function.name,
        content: JSON.stringify(toolResult),
      });
    }
  }

  const finalResp = await adapter.completeChat({ messages: working });
  const finalTrimmed = finalResp.content.trim();
  if (!finalTrimmed && !executedAnyTool) {
    throw new BrainRequestError(
      `${EXTERNAL_BRAIN_METAS[id].name} returned an empty response.`,
      502,
      'PROVIDER_ERROR',
    );
  }
  return { content: finalTrimmed, model: finalResp.model || finalModel };
}

export async function completeTextWithFailover(opts: {
  systemInstruction?: string;
  userPrompt: string;
  preferredBrain?: BrainProviderId;
}): Promise<{ text: string; brainUsed: BrainProviderId; failoverFrom?: BrainProviderId }> {
  const order = getBrainExecutionOrder(opts.preferredBrain);
  const deferredAuthInvalid: ExternalBrainId[] = [];
  let failedPrimary: BrainProviderId | undefined;
  let lastError: unknown;

  const tryCandidate = async (
    candidate: BrainProviderId,
    forceExternal = false,
  ): Promise<{ text: string; brainUsed: BrainProviderId; failoverFrom?: BrainProviderId } | null> => {
    if (isExternalBrainId(candidate)) {
      const db = getStore();
      if (!forceExternal && db.brains[candidate]?.enabled && db.brains[candidate]?.authInvalid && getExternalAdapter(candidate)) {
        if (!deferredAuthInvalid.includes(candidate)) deferredAuthInvalid.push(candidate);
        if (!failedPrimary) failedPrimary = candidate;
        return null;
      }
      if (!canTryExternalBrain(candidate, forceExternal || opts.preferredBrain === candidate)) {
        if (!failedPrimary) failedPrimary = candidate;
        return null;
      }
      const adapter = getExternalAdapter(candidate)!;
      const msgs: OpenAIMessage[] = [];
      if (opts.systemInstruction) {
        msgs.push({ role: 'system', content: opts.systemInstruction });
      }
      msgs.push({ role: 'user', content: opts.userPrompt });
      const resp = await adapter.completeChat({ messages: msgs });
      const trimmed = resp.content.trim();
      if (!trimmed) {
        throw new BrainRequestError(`${EXTERNAL_BRAIN_METAS[candidate].name} returned an empty response.`, 502, 'PROVIDER_ERROR');
      }
      clearExternalBrainAuthInvalid(candidate);
      return {
        text: trimmed,
        brainUsed: candidate,
        failoverFrom: failedPrimary && failedPrimary !== candidate ? failedPrimary : undefined,
      };
    }

    if (!isGeminiConfigured()) {
      if (!failedPrimary) failedPrimary = 'gemini';
      return null;
    }

    const text = await withGeminiKeyFailover(async (ai) => {
      const call = (model: string) =>
        ai.models.generateContent({
          model,
          contents: opts.userPrompt,
          ...(opts.systemInstruction
            ? { config: { systemInstruction: opts.systemInstruction } }
            : {}),
        });
      try {
        const resp = await withExponentialBackoff(() => call(GEMINI_CHAT_MODEL), 1, 600);
        return resp.text || '';
      } catch (err) {
        if (isQuotaOrRateLimitError(err) || isTransientGeminiError(err)) {
          const resp = await call(GEMINI_FALLBACK_MODEL);
          return resp.text || '';
        }
        throw err;
      }
    });

    const trimmed = text.trim();
    if (!trimmed) {
      throw new Error('Gemini returned an empty response.');
    }

    return {
      text: trimmed,
      brainUsed: 'gemini',
      failoverFrom: failedPrimary && failedPrimary !== 'gemini' ? failedPrimary : undefined,
    };
  };

  for (const candidate of order) {
    try {
      const res = await tryCandidate(candidate, false);
      if (res) return res;
    } catch (err) {
      lastError = err;
      if (!failedPrimary) failedPrimary = candidate;
      if (
        isExternalBrainId(candidate) &&
        err instanceof BrainRequestError &&
        (err.code === 'INVALID_API_KEY' || err.code === 'PROVIDER_PAYMENT_REQUIRED')
      ) {
        markExternalBrainAuthInvalid(candidate);
      }
      continue;
    }
  }

  for (const candidate of deferredAuthInvalid) {
    try {
      const res = await tryCandidate(candidate, true);
      if (res) return res;
    } catch (err) {
      lastError = err;
      continue;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('No configured AI brain was able to answer.');
}

export async function generateImageWithFailover(opts: {
  prompt: string;
  aspectRatio?: string;
  preferredBrain?: ExternalBrainId;
}): Promise<{
  imageDataUrl: string;
  mimeType: string;
  revisedPrompt?: string;
  brainUsed: ExternalBrainId;
  model: string;
}> {
  const candidates: ExternalBrainId[] = [];
  if (opts.preferredBrain && isExternalBrainId(opts.preferredBrain)) {
    candidates.push(opts.preferredBrain);
  }
  for (const id of ['openai', 'omniroute', 'freellmapi'] as ExternalBrainId[]) {
    if (!candidates.includes(id)) candidates.push(id);
  }

  let lastError: unknown;
  for (const id of candidates) {
    if (!canTryExternalBrain(id, opts.preferredBrain === id)) continue;
    const adapter = getExternalAdapter(id);
    if (!adapter) continue;
    try {
      const out = await adapter.generateImage({
        prompt: opts.prompt,
        aspectRatio: opts.aspectRatio,
      });
      return { ...out, brainUsed: id };
    } catch (err) {
      lastError = err;
      continue;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new BrainRequestError(
        'No external image-capable brain (OpenAI / OmniRoute / FreeLLMAPI) is configured.',
        400,
        'UNSUPPORTED_CAPABILITY',
      );
}

export async function generateVideoWithFailover(opts: {
  prompt: string;
  aspectRatio?: string;
  duration?: string;
  preferredBrain?: ExternalBrainId;
}): Promise<{
  videoUrl: string;
  mimeType: string;
  brainUsed: ExternalBrainId;
  model: string;
}> {
  const candidates: ExternalBrainId[] = [];
  if (opts.preferredBrain && isExternalBrainId(opts.preferredBrain)) {
    candidates.push(opts.preferredBrain);
  }
  for (const id of ['omniroute', 'openai', 'freellmapi'] as ExternalBrainId[]) {
    if (!candidates.includes(id)) candidates.push(id);
  }

  let lastError: unknown;
  for (const id of candidates) {
    if (!canTryExternalBrain(id, opts.preferredBrain === id)) continue;
    const adapter = getExternalAdapter(id);
    if (!adapter) continue;
    try {
      const out = await adapter.generateVideo({
        prompt: opts.prompt,
        aspectRatio: opts.aspectRatio,
        duration: opts.duration,
      });
      return { ...out, brainUsed: id };
    } catch (err) {
      lastError = err;
      continue;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new BrainRequestError(
        'No configured external brain supports video generation on this route.',
        502,
        'UNSUPPORTED_CAPABILITY',
      );
}
