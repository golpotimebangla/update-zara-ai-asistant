export interface RemoteSession {
  token: string;
  role: 'host' | 'android';
  relayRoomId?: string;
  deviceName?: string;
}

const SERVER_URL_STORAGE_KEY = 'zara_server_url';

let inMemorySession: RemoteSession | null = null;
let fetchInstalled = false;

const nativeFetch: typeof fetch | null =
  typeof window !== 'undefined' && typeof window.fetch === 'function'
    ? window.fetch.bind(window)
    : typeof globalThis !== 'undefined' && typeof globalThis.fetch === 'function'
      ? globalThis.fetch.bind(globalThis)
      : null;

export function isCapacitorNative(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } };
  if (w.Capacitor?.isNativePlatform?.()) return true;
  if (w.Capacitor) return true;
  return window.location.protocol === 'capacitor:';
}

export function normalizeServerBaseUrl(raw: string): string {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

export function getApiBaseUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    const saved = localStorage.getItem(SERVER_URL_STORAGE_KEY) || '';
    const norm = normalizeServerBaseUrl(saved);
    if (norm) return norm;
  } catch {
    // Ignore storage access errors
  }
  const envUrl =
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      ?.VITE_ZARA_SERVER_URL || '';
  return normalizeServerBaseUrl(envUrl);
}

export function setApiBaseUrl(rawUrl: string): string {
  const normalized = normalizeServerBaseUrl(rawUrl);
  try {
    if (normalized) {
      localStorage.setItem(SERVER_URL_STORAGE_KEY, normalized);
    } else {
      localStorage.removeItem(SERVER_URL_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors
  }
  return normalized;
}

export function getSession(): RemoteSession | null {
  return inMemorySession;
}

export function saveSession(session: RemoteSession | null): void {
  inMemorySession = session;
}

export function authFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const baseFetch =
    nativeFetch ||
    (typeof window !== 'undefined' ? window.fetch.bind(window) : globalThis.fetch.bind(globalThis));

  let urlStr = '';
  if (typeof input === 'string') {
    urlStr = input;
  } else if (input instanceof URL) {
    urlStr = input.toString();
  } else if (typeof Request !== 'undefined' && input instanceof Request) {
    urlStr = input.url;
  }

  const configuredBase = getApiBaseUrl();
  let finalInput: RequestInfo | URL = input;
  let targetsApi = false;

  if (configuredBase && typeof input === 'string' && (urlStr.startsWith('/api/') || urlStr.startsWith('/auth/'))) {
    finalInput = `${configuredBase}${urlStr}`;
    targetsApi = urlStr.startsWith('/api/');
  } else {
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
      const resolved = new URL(urlStr, origin);
      targetsApi =
        (resolved.origin === origin || (Boolean(configuredBase) && resolved.origin === configuredBase)) &&
        resolved.pathname.startsWith('/api/');
    } catch {
      targetsApi = urlStr.startsWith('/api/');
    }
  }

  const token = inMemorySession?.token;
  if (!token || !targetsApi) {
    return baseFetch(finalInput, init);
  }

  const headers = new Headers(
    init?.headers || (typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined),
  );
  if (!headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  return baseFetch(finalInput, { ...(init || {}), headers });
}

export function installAuthFetch(): void {
  if (fetchInstalled || typeof window === 'undefined') return;
  fetchInstalled = true;
  // All app API requests call authFetch() directly, leaving window.fetch untouched
  // for browser sandboxes and preview runtimes.
}
