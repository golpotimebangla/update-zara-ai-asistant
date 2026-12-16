import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

/**
 * API keys and optional custom Base URLs typed into the app (first-run setup or Settings) are kept here,
 * in data/secrets.json (owner-only file), and merged on top of .env / environment variables.
 */

export type VaultServiceId = 'gemini' | 'freellmapi' | 'omniroute' | 'openai' | 'ollama' | 'youtube';

interface ServiceDef {
  id: VaultServiceId;
  label: string;
  hint: string;
  keysEnv: string;
  baseUrlEnv?: string;
  defaultBaseUrl?: string;
  brain: boolean;
}

const BLOCKED_METADATA_HOSTS = new Set([
  '169.254.169.254',
  'metadata.google.internal',
  'metadata.goog',
]);

export const VAULT_SERVICES: ServiceDef[] = [
  { id: 'gemini', label: 'Gemini', hint: 'Google AI Studio key (aistudio.google.com/apikey)', keysEnv: 'GEMINI_API_KEYS', brain: true },
  { id: 'freellmapi', label: 'FreeLLMAPI', hint: 'FreeLLMAPI key & gateway Base URL', keysEnv: 'FREELLMAPI_API_KEYS', baseUrlEnv: 'FREELLMAPI_BASE_URL', defaultBaseUrl: 'https://apifreellm.com/v1', brain: true },
  { id: 'omniroute', label: 'OmniRoute', hint: 'OmniRoute key & gateway Base URL', keysEnv: 'OMNIROUTE_API_KEYS', baseUrlEnv: 'OMNIROUTE_BASE_URL', defaultBaseUrl: 'http://127.0.0.1:20128/v1', brain: true },
  { id: 'openai', label: 'OpenAI-compatible', hint: 'OpenAI, OpenRouter (sk-or-…), Groq (gsk_…), xAI (xai-…)', keysEnv: 'OPENAI_API_KEYS', baseUrlEnv: 'OPENAI_BASE_URL', defaultBaseUrl: 'https://api.openai.com/v1', brain: true },
  { id: 'ollama', label: 'Ollama', hint: 'Ollama Cloud key or local Ollama Base URL', keysEnv: 'OLLAMA_API_KEYS', baseUrlEnv: 'OLLAMA_BASE_URL', defaultBaseUrl: 'http://127.0.0.1:11434/v1', brain: true },
  { id: 'youtube', label: 'YouTube Data API', hint: 'For the YouTube agent (Google Cloud → YouTube Data API v3 key)', keysEnv: 'YOUTUBE_API_KEYS', brain: false },
];

interface VaultFile {
  services: Partial<Record<VaultServiceId, { keys: { id: string; value: string }[]; baseUrl?: string }>>;
  meshTokens?: Record<string, string>;
  socialTokens?: Record<string, { accessToken: string; refreshToken?: string; extra?: Record<string, string> }>;
}

const DATA_DIR = process.env.ZARA_DATA_DIR?.trim()
  ? path.resolve(process.env.ZARA_DATA_DIR.trim())
  : path.resolve(process.cwd(), 'data');
const FILE = path.join(DATA_DIR, 'secrets.json');

// What the user already put in .env stays untouched; saved keys are added on top of it.
const BASE_KEYS = new Map<string, string>();
const BASE_URL = new Map<string, string | undefined>();
for (const s of VAULT_SERVICES) {
  BASE_KEYS.set(s.id, process.env[s.keysEnv] || '');
  if (s.baseUrlEnv) BASE_URL.set(s.id, process.env[s.baseUrlEnv]);
}

function read(): VaultFile {
  try {
    const parsed = JSON.parse(fs.readFileSync(FILE, 'utf-8')) as VaultFile;
    return parsed && typeof parsed === 'object' && parsed.services ? parsed : { services: {} };
  } catch {
    return { services: {} };
  }
}

function write(v: VaultFile): void {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(v, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
}

export function normalizeGatewayBaseUrl(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Enter a full http(s) Base URL, e.g. https://apifreellm.com/v1 or http://127.0.0.1:20128/v1');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Base URL must start with http:// or https://');
  }
  const host = parsed.hostname.toLowerCase();
  if (BLOCKED_METADATA_HOSTS.has(host) || host.startsWith('169.254.')) {
    throw new Error('Blocked metadata host in Base URL.');
  }
  return parsed
    .toString()
    .replace(/\/+$/, '')
    .replace(/\/(chat\/completions|completions|models)$/i, '');
}

export function applyVaultToEnv(): void {
  const v = read();
  for (const s of VAULT_SERVICES) {
    const saved = (v.services[s.id]?.keys ?? []).map((k) => k.value);
    process.env[s.keysEnv] = [BASE_KEYS.get(s.id) || '', ...saved].filter(Boolean).join(',');
    if (s.baseUrlEnv) {
      const url = v.services[s.id]?.baseUrl;
      const original = BASE_URL.get(s.id);
      if (url) process.env[s.baseUrlEnv] = url;
      else if (original === undefined) delete process.env[s.baseUrlEnv];
      else process.env[s.baseUrlEnv] = original;
    }
  }
}

const mask = (value: string) => (value.length >= 12 ? `${value.slice(0, 3)}…${value.slice(-4)}` : '••••');
const countKeys = (list?: string) => (list || '').split(/[,\n]/).filter((x) => x.trim()).length;

function def(id: string): ServiceDef {
  const s = VAULT_SERVICES.find((x) => x.id === id);
  if (!s) throw new Error('Unknown service.');
  return s;
}

export function listServices() {
  const v = read();
  return VAULT_SERVICES.map((s) => {
    const entry = v.services[s.id];
    const envBaseUrl = s.baseUrlEnv ? (BASE_URL.get(s.id) || '').trim() : '';
    return {
      id: s.id,
      label: s.label,
      hint: s.hint,
      brain: s.brain,
      hasBaseUrl: Boolean(s.baseUrlEnv),
      baseUrl: entry?.baseUrl || '',
      defaultBaseUrl: envBaseUrl || s.defaultBaseUrl || '',
      keys: (entry?.keys ?? []).map((k) => ({ id: k.id, masked: mask(k.value) })),
      envKeyCount: countKeys(BASE_KEYS.get(s.id)),
    };
  });
}

export function addKey(id: string, raw: string, rawBaseUrl?: string): void {
  const s = def(id);
  const value = String(raw || '').trim().replace(/^["']|["']$/g, '');
  if (!/^[^\s,]{8,400}$/.test(value)) {
    throw new Error('That does not look like an API key (8–400 characters, no spaces or commas).');
  }
  const normalizedUrl =
    s.baseUrlEnv && typeof rawBaseUrl === 'string' && rawBaseUrl.trim()
      ? normalizeGatewayBaseUrl(rawBaseUrl)
      : undefined;

  const v = read();
  const entry = (v.services[s.id] ??= { keys: [] });
  const existing = [...entry.keys.map((k) => k.value), ...(BASE_KEYS.get(s.id) || '').split(/[,\n]/).map((x) => x.trim())];
  if (existing.includes(value)) throw new Error('This key is already added.');
  entry.keys.push({ id: crypto.randomUUID().slice(0, 8), value });
  if (normalizedUrl !== undefined) {
    entry.baseUrl = normalizedUrl;
  }
  write(v);
  applyVaultToEnv();
}

export function removeKey(id: string, keyId: string): void {
  const s = def(id);
  const v = read();
  const entry = v.services[s.id];
  if (!entry) return;
  entry.keys = entry.keys.filter((k) => k.id !== keyId);
  write(v);
  applyVaultToEnv();
}

export function setBaseUrl(id: string, raw: string): void {
  const s = def(id);
  if (!s.baseUrlEnv) throw new Error('This service has no base URL.');
  const normalized = normalizeGatewayBaseUrl(raw);
  const v = read();
  const entry = (v.services[s.id] ??= { keys: [] });
  if (normalized) entry.baseUrl = normalized;
  else delete entry.baseUrl;
  write(v);
  applyVaultToEnv();
}

export function saveMeshNodeToken(nodeId: string, rawToken: string): void {
  const token = String(rawToken || '').trim();
  const v = read();
  const map = (v.meshTokens ??= {});
  if (!token) {
    delete map[nodeId];
  } else {
    map[nodeId] = token.slice(0, 500);
  }
  write(v);
}

export function getMeshNodeToken(nodeId: string): string | undefined {
  const v = read();
  return v.meshTokens?.[nodeId];
}

export function deleteMeshNodeToken(nodeId: string): void {
  const v = read();
  if (v.meshTokens && nodeId in v.meshTokens) {
    delete v.meshTokens[nodeId];
    write(v);
  }
}

export function saveSocialToken(
  accountId: string,
  payload: { accessToken: string; refreshToken?: string; extra?: Record<string, string> },
): void {
  const token = String(payload.accessToken || '').trim();
  const v = read();
  const map = (v.socialTokens ??= {});
  if (!token) {
    delete map[accountId];
  } else {
    map[accountId] = {
      accessToken: token.slice(0, 4000),
      ...(payload.refreshToken ? { refreshToken: String(payload.refreshToken).slice(0, 4000) } : {}),
      ...(payload.extra ? { extra: payload.extra } : {}),
    };
  }
  write(v);
}

export function getSocialToken(
  accountId: string,
): { accessToken: string; refreshToken?: string; extra?: Record<string, string> } | undefined {
  const v = read();
  return v.socialTokens?.[accountId];
}

export function deleteSocialToken(accountId: string): void {
  const v = read();
  if (v.socialTokens && accountId in v.socialTokens) {
    delete v.socialTokens[accountId];
    write(v);
  }
}

applyVaultToEnv();
