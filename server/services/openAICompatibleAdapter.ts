import type { BrainProviderId } from '../../src/types.js';

export type BrainErrorCode =
  | 'INVALID_API_KEY'
  | 'PROVIDER_PAYMENT_REQUIRED'
  | 'RATE_LIMITED'
  | 'UNSUPPORTED_CAPABILITY'
  | 'PROVIDER_ERROR';

export class BrainRequestError extends Error {
  statusCode: number;
  code: BrainErrorCode;

  constructor(message: string, statusCode = 502, code: BrainErrorCode = 'PROVIDER_ERROR') {
    super(message);
    this.name = 'BrainRequestError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export type OpenAIMessageContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export interface OpenAIToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface OpenAIMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | OpenAIMessageContentPart[];
  tool_calls?: OpenAIToolCall[];
  tool_call_id?: string;
  name?: string;
}

export interface OpenAIToolDef {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

const BLOCKED_METADATA_HOSTS = new Set([
  '169.254.169.254',
  'metadata.google.internal',
  'metadata.goog',
]);

function validateGatewayBaseUrl(rawUrl: string, allowLoopback: boolean): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new BrainRequestError('Invalid gateway base URL.', 400, 'PROVIDER_ERROR');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new BrainRequestError('Gateway base URL must use http or https.', 400, 'PROVIDER_ERROR');
  }
  const host = parsed.hostname.toLowerCase();
  if (BLOCKED_METADATA_HOSTS.has(host)) {
    throw new BrainRequestError('Blocked gateway host.', 403, 'PROVIDER_ERROR');
  }
  const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '::1';
  if (!allowLoopback && (isLoopback || host.startsWith('169.254.'))) {
    throw new BrainRequestError('Loopback gateway URL not permitted for this provider.', 403, 'PROVIDER_ERROR');
  }
  return parsed
    .toString()
    .replace(/\/+$/, '')
    .replace(/\/(chat\/completions|completions|models)$/i, '');
}

function classifyHttpError(status: number, bodyText: string, providerName: string): BrainRequestError {
  let detail = bodyText.slice(0, 300);
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: string } | string; message?: string };
    if (typeof parsed.error === 'object' && parsed.error?.message) {
      detail = parsed.error.message;
    } else if (typeof parsed.error === 'string') {
      detail = parsed.error;
    } else if (parsed.message) {
      detail = parsed.message;
    }
  } catch {
    // Keep raw text snippet
  }

  if (status === 401 || status === 403) {
    return new BrainRequestError(
      `${providerName}: API key rejected (${status}). ${detail}`,
      status,
      'INVALID_API_KEY',
    );
  }
  if (status === 402) {
    return new BrainRequestError(
      `${providerName}: Billing or credits required (402). ${detail}`,
      402,
      'PROVIDER_PAYMENT_REQUIRED',
    );
  }
  if (status === 429) {
    return new BrainRequestError(
      `${providerName}: Rate limit or quota exceeded (429). ${detail}`,
      429,
      'RATE_LIMITED',
    );
  }
  return new BrainRequestError(`${providerName} error (${status}): ${detail}`, status || 502, 'PROVIDER_ERROR');
}

export class OpenAICompatibleAdapter {
  readonly id: Exclude<BrainProviderId, 'gemini'>;
  readonly name: string;
  readonly baseUrl: string;
  readonly apiKeys: string[];
  readonly defaultModel: string;
  readonly allowLoopback: boolean;
  private readonly resolveKeyEndpoint?: (
    apiKey: string,
  ) => { baseUrl?: string; model?: string } | undefined;

  constructor(opts: {
    id: Exclude<BrainProviderId, 'gemini'>;
    name: string;
    baseUrl: string;
    apiKeys: string[];
    defaultModel: string;
    allowLoopback?: boolean;
    resolveKeyEndpoint?: (apiKey: string) => { baseUrl?: string; model?: string } | undefined;
  }) {
    this.id = opts.id;
    this.name = opts.name;
    this.allowLoopback = opts.allowLoopback ?? true;
    this.baseUrl = validateGatewayBaseUrl(opts.baseUrl, this.allowLoopback);
    this.apiKeys = opts.apiKeys;
    this.defaultModel = opts.defaultModel;
    this.resolveKeyEndpoint = opts.resolveKeyEndpoint;
  }

  private getKeyCandidates(): string[] {
    if (this.apiKeys.length > 0) return this.apiKeys;
    if (this.id === 'ollama') return ['ollama'];
    return [];
  }

  private resolveEndpointForKey(apiKey: string): { baseUrl: string; model: string } {
    const inferred = this.resolveKeyEndpoint?.(apiKey);
    const rawUrl = inferred?.baseUrl?.trim();
    const baseUrl = rawUrl
      ? validateGatewayBaseUrl(rawUrl, this.allowLoopback)
      : this.baseUrl;
    const model = inferred?.model?.trim() || this.defaultModel;
    return { baseUrl, model };
  }

  getResolvedEndpoints(): Array<{ apiKey: string; baseUrl: string; model: string }> {
    return this.getKeyCandidates().map((apiKey) => ({
      apiKey,
      ...this.resolveEndpointForKey(apiKey),
    }));
  }

  private async requestJson<T>(
    endpoint: string,
    initOrFactory: RequestInit | ((resolvedModel: string) => RequestInit),
  ): Promise<T> {
    const keys = this.getKeyCandidates();
    if (keys.length === 0) {
      throw new BrainRequestError(`${this.name} API key is missing.`, 401, 'INVALID_API_KEY');
    }

    let lastErr: unknown;
    for (const apiKey of keys) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 45_000);
      try {
        const { baseUrl, model } = this.resolveEndpointForKey(apiKey);
        const init =
          typeof initOrFactory === 'function' ? initOrFactory(model) : initOrFactory;
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          ...(init.headers as Record<string, string> | undefined),
        };
        if (apiKey && apiKey !== 'ollama') {
          headers.Authorization = `Bearer ${apiKey}`;
        }
        const resp = await fetch(`${baseUrl}${endpoint}`, {
          ...init,
          headers,
          signal: controller.signal,
        });
        const text = await resp.text();
        if (!resp.ok) {
          lastErr = classifyHttpError(resp.status, text, this.name);
          continue;
        }
        try {
          return JSON.parse(text) as T;
        } catch {
          lastErr = new BrainRequestError(
            `${this.name} returned non-JSON response.`,
            resp.status || 502,
            'PROVIDER_ERROR',
          );
          continue;
        }
      } catch (err) {
        if (err instanceof BrainRequestError) {
          lastErr = err;
          continue;
        }
        lastErr = new BrainRequestError(
          `${this.name} connection failed: ${err instanceof Error ? err.message : 'Network error'}`,
          502,
          'PROVIDER_ERROR',
        );
        continue;
      } finally {
        clearTimeout(timeout);
      }
    }

    throw lastErr instanceof Error
      ? lastErr
      : new BrainRequestError(`${this.name} request failed.`, 502, 'PROVIDER_ERROR');
  }

  async listModels(): Promise<string[]> {
    try {
      const data = await this.requestJson<{ data?: Array<{ id?: string }> }>('/models', {
        method: 'GET',
      });
      const ids = (data.data || [])
        .map((m) => (typeof m.id === 'string' ? m.id.trim() : ''))
        .filter(Boolean);
      return ids.length > 0 ? ids.slice(0, 30) : [this.defaultModel];
    } catch (err) {
      // Many OpenAI-compatible gateways only implement /chat/completions and return 404/405/501 for /models
      if (
        err instanceof BrainRequestError &&
        (err.statusCode === 404 || err.statusCode === 405 || err.statusCode === 501)
      ) {
        await this.completeChat({
          messages: [{ role: 'user', content: 'ping' }],
          maxTokens: 8,
        });
        return [this.defaultModel];
      }
      throw err;
    }
  }

  async completeChat(opts: {
    messages: OpenAIMessage[];
    tools?: OpenAIToolDef[];
    model?: string;
    temperature?: number;
    maxTokens?: number;
  }): Promise<{
    content: string;
    toolCalls: OpenAIToolCall[];
    model: string;
  }> {
    const sendWithModel = async (explicitModel?: string) => {
      let modelAttempted = explicitModel || this.defaultModel;
      const resp = await this.requestJson<{
        model?: string;
        choices?: Array<{
          message?: {
            content?: string | null;
            tool_calls?: OpenAIToolCall[];
          };
        }>;
      }>('/chat/completions', (resolvedModel) => {
        const chosenModel = explicitModel || resolvedModel;
        modelAttempted = chosenModel;
        const payload: Record<string, unknown> = {
          model: chosenModel,
          messages: opts.messages,
          temperature: opts.temperature ?? 0.6,
        };
        if (opts.maxTokens) payload.max_tokens = opts.maxTokens;
        if (opts.tools && opts.tools.length > 0) {
          payload.tools = opts.tools;
          payload.tool_choice = 'auto';
        }
        return {
          method: 'POST',
          body: JSON.stringify(payload),
        };
      });

      const msg = resp.choices?.[0]?.message;
      return {
        content: (msg?.content || '').trim(),
        toolCalls: Array.isArray(msg?.tool_calls) ? msg.tool_calls : [],
        model: resp.model || modelAttempted,
      };
    };

    try {
      return await sendWithModel(opts.model);
    } catch (err) {
      if (!opts.model && err instanceof BrainRequestError && err.statusCode === 404) {
        try {
          const models = await this.listModels();
          const fallbackModel = models.find(
            (m) =>
              m &&
              m !== this.defaultModel &&
              !/embed|whisper|tts|dall-e|moderation|image/i.test(m),
          );
          if (fallbackModel) {
            return await sendWithModel(fallbackModel);
          }
        } catch {
          // Fall through and throw original 404 error
        }
      }
      throw err;
    }
  }

  async generateImage(opts: {
    prompt: string;
    aspectRatio?: string;
  }): Promise<{
    imageDataUrl: string;
    mimeType: string;
    revisedPrompt?: string;
    model: string;
  }> {
    const size =
      opts.aspectRatio === '16:9'
        ? '1792x1024'
        : opts.aspectRatio === '9:16'
          ? '1024x1792'
          : '1024x1024';

    const resp = await this.requestJson<{
      data?: Array<{ b64_json?: string; url?: string; revised_prompt?: string }>;
    }>('/images/generations', {
      method: 'POST',
      body: JSON.stringify({
        model: this.defaultModel.includes('image') ? this.defaultModel : 'gpt-image-1',
        prompt: opts.prompt,
        size,
        n: 1,
      }),
    });

    const first = resp.data?.[0];
    if (first?.b64_json) {
      return {
        imageDataUrl: `data:image/png;base64,${first.b64_json}`,
        mimeType: 'image/png',
        revisedPrompt: first.revised_prompt,
        model: this.defaultModel,
      };
    }
    if (first?.url) {
      return {
        imageDataUrl: first.url,
        mimeType: 'image/png',
        revisedPrompt: first.revised_prompt,
        model: this.defaultModel,
      };
    }
    throw new BrainRequestError(
      `${this.name} did not return an image payload.`,
      502,
      'UNSUPPORTED_CAPABILITY',
    );
  }

  async generateVideo(opts: {
    prompt: string;
    aspectRatio?: string;
    duration?: string;
  }): Promise<{
    videoUrl: string;
    mimeType: string;
    model: string;
  }> {
    const resp = await this.requestJson<{
      data?: Array<{ url?: string; b64_json?: string }>;
      url?: string;
    }>('/videos/generations', {
      method: 'POST',
      body: JSON.stringify({
        model: this.defaultModel,
        prompt: opts.prompt,
        aspect_ratio: opts.aspectRatio || '16:9',
        duration: opts.duration || '5s',
      }),
    });

    const url = resp.url || resp.data?.[0]?.url;
    const b64 = resp.data?.[0]?.b64_json;
    if (b64) {
      return {
        videoUrl: `data:video/mp4;base64,${b64}`,
        mimeType: 'video/mp4',
        model: this.defaultModel,
      };
    }
    if (url) {
      return {
        videoUrl: url,
        mimeType: 'video/mp4',
        model: this.defaultModel,
      };
    }
    throw new BrainRequestError(
      `${this.name} does not support video generation on this endpoint.`,
      502,
      'UNSUPPORTED_CAPABILITY',
    );
  }
}
