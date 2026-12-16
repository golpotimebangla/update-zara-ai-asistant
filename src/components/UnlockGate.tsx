import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Globe, KeyRound, Loader2, Lock, ShieldCheck, Smartphone } from 'lucide-react';
import {
  authFetch,
  getApiBaseUrl,
  getSession,
  isCapacitorNative,
  saveSession,
  setApiBaseUrl,
} from '../security/session';
import type { RemoteAccessStatus } from '../types';

interface UnlockGateProps {
  children: ReactNode;
}

async function pairUsingCode(opts: {
  pairingCode: string;
  deviceName: string;
  relayRoomId?: string;
}): Promise<{
  ok: boolean;
  token?: string;
  role?: 'host' | 'android';
  relayRoomId?: string;
  error?: string;
}> {
  const cleanCode = opts.pairingCode.replace(/\D/g, '').trim();
  if (cleanCode.length !== 6) {
    return { ok: false, error: '6-অঙ্কের বৈধ পেয়ারিং কোড দিন।' };
  }

  // If URL specifies a relayRoom, try the Public Relay broker first
  if (opts.relayRoomId) {
    const relayRes = await authFetch('/api/relay/pair', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pairingCode: cleanCode, deviceName: opts.deviceName }),
    });
    const relayData = (await relayRes.json()) as {
      token?: string;
      role?: 'android';
      relayRoomId?: string;
      error?: string;
    };
    if (relayRes.ok && relayData.token) {
      return {
        ok: true,
        token: relayData.token,
        role: relayData.role || 'android',
        relayRoomId: relayData.relayRoomId || opts.relayRoomId,
      };
    }
    return { ok: false, error: relayData.error || 'Invalid or expired relay pairing code.' };
  }

  // Try direct pairing first
  const directRes = await authFetch('/api/remote/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      pairingCode: cleanCode,
      role: 'android',
      deviceName: opts.deviceName,
    }),
  });
  const directData = (await directRes.json()) as {
    token?: string;
    role?: 'host' | 'android';
    error?: string;
  };
  if (directRes.ok && directData.token) {
    return { ok: true, token: directData.token, role: directData.role || 'android' };
  }

  // Fallback: check if the 6-digit code belongs to a Public Cloud Relay room on this server
  const relayRes = await authFetch('/api/relay/pair', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pairingCode: cleanCode, deviceName: opts.deviceName }),
  });
  const relayData = (await relayRes.json()) as {
    token?: string;
    role?: 'android';
    relayRoomId?: string;
    error?: string;
  };
  if (relayRes.ok && relayData.token) {
    return {
      ok: true,
      token: relayData.token,
      role: relayData.role || 'android',
      relayRoomId: relayData.relayRoomId,
    };
  }

  return { ok: false, error: directData.error || relayData.error || 'Invalid or expired 6-digit pairing code.' };
}

export default function UnlockGate({ children }: UnlockGateProps) {
  const initialParams =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const initialRelayRoom = initialParams?.get('relayRoom')?.trim() || '';
  const initialRemoteFlag =
    initialParams?.get('remote') === '1' ||
    Boolean(initialParams?.get('pair')) ||
    Boolean(initialRelayRoom) ||
    isCapacitorNative();

  const [checking, setChecking] = useState(true);
  const [unlocked, setUnlocked] = useState(false);
  const [requiresClaim, setRequiresClaim] = useState(false);
  const [authTab, setAuthTab] = useState<'pair' | 'passcode'>(
    initialRemoteFlag ? 'pair' : 'passcode',
  );
  const [pairingCodeInput, setPairingCodeInput] = useState(
    () => initialParams?.get('pair')?.trim() || '',
  );
  const [deviceNameInput, setDeviceNameInput] = useState('My Android Phone');
  const [relayRoomId] = useState(initialRelayRoom);
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [serverUrl, setServerUrl] = useState(() => getApiBaseUrl());
  const [showServerUrlField, setShowServerUrlField] = useState(
    () => isCapacitorNative() && !getApiBaseUrl(),
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const checkAccess = useCallback(async () => {
    setChecking(true);
    setError('');
    try {
      if (isCapacitorNative() && !getApiBaseUrl()) {
        setShowServerUrlField(true);
        setUnlocked(false);
        return;
      }

      const sessionRes = await authFetch('/api/session');
      if (sessionRes.ok) {
        const sessionData = (await sessionRes.json()) as { ok?: boolean; local?: boolean };
        if (sessionData.local || getSession()?.token) {
          setUnlocked(true);
          return;
        }
      }

      // Check URL ?pair=CODE automatically when opening from Android pairing link
      const params = new URLSearchParams(window.location.search);
      const pairCode = params.get('pair')?.trim();
      const urlRelayRoom = params.get('relayRoom')?.trim() || '';
      if (pairCode) {
        const result = await pairUsingCode({
          pairingCode: pairCode,
          deviceName: deviceNameInput,
          relayRoomId: urlRelayRoom,
        });
        if (result.ok && result.token) {
          saveSession({
            token: result.token,
            role: result.role || 'android',
            ...(result.relayRoomId ? { relayRoomId: result.relayRoomId } : {}),
            deviceName: deviceNameInput,
          });
          const nextSearch = result.relayRoomId
            ? `?remote=1&relayRoom=${encodeURIComponent(result.relayRoomId)}`
            : '?remote=1';
          window.history.replaceState({}, '', `${window.location.pathname}${nextSearch}`);
          setUnlocked(true);
          return;
        }
        setAuthTab('pair');
        setError(result.error || 'Pairing code invalid or expired. Generate a new code on Host PC.');
      }

      const statusRes = await authFetch('/api/remote/status');
      const statusData = (await statusRes.json()) as { remoteStatus?: RemoteAccessStatus };
      setRequiresClaim(Boolean(statusData.remoteStatus?.requiresClaim));
      setUnlocked(false);
    } catch {
      if (isCapacitorNative()) {
        setShowServerUrlField(true);
      }
      setError('Could not reach ZARA server. Check Server URL or Public Tunnel status.');
    } finally {
      setChecking(false);
    }
  }, [deviceNameInput]);

  useEffect(() => {
    void checkAccess();
  }, [checkAccess]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (showServerUrlField || serverUrl.trim()) {
      const normalized = setApiBaseUrl(serverUrl);
      if (showServerUrlField && !normalized) {
        setError('Valid Public ZARA Server URL দিন (যেমন https://...trycloudflare.com বা https://...run.app)।');
        return;
      }
    }

    if (authTab === 'pair') {
      setSubmitting(true);
      try {
        const result = await pairUsingCode({
          pairingCode: pairingCodeInput,
          deviceName: deviceNameInput.trim() || 'Android Phone',
          relayRoomId,
        });
        if (!result.ok || !result.token) {
          throw new Error(result.error || 'Pairing failed.');
        }
        saveSession({
          token: result.token,
          role: result.role || 'android',
          ...(result.relayRoomId ? { relayRoomId: result.relayRoomId } : {}),
          deviceName: deviceNameInput.trim() || 'Android Phone',
        });
        setUnlocked(true);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Pairing failed.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const trimmed = passcode.trim();
    if (!trimmed) return;

    if (requiresClaim) {
      if (trimmed.length < 4) {
        setError('Passcode must be at least 4 characters.');
        return;
      }
      if (trimmed !== confirmPasscode.trim()) {
        setError('Passcodes do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const endpoint = requiresClaim ? '/api/remote/claim' : '/api/remote/auth';
      const res = await authFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          passcode: trimmed,
          role: isCapacitorNative() ? 'android' : 'host',
        }),
      });
      const data = (await res.json()) as {
        token?: string;
        role?: 'host' | 'android';
        error?: string;
      };
      if (!res.ok || !data.token) {
        throw new Error(data.error || 'Authentication failed.');
      }
      saveSession({ token: data.token, role: data.role || 'host' });
      setUnlocked(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unlock failed.');
    } finally {
      setSubmitting(false);
    }
  };

  if (checking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#040914] text-slate-300">
        <div className="flex items-center gap-3 text-sm">
          <Loader2 className="h-5 w-5 animate-spin text-cyan-400" />
          <span>Initializing ZARA Security Gate...</span>
        </div>
      </div>
    );
  }

  if (unlocked) {
    return <>{children}</>;
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#040914] px-4 text-slate-100">
      <div className="w-full max-w-md rounded-2xl border border-cyan-400/25 bg-[#081022] p-6 shadow-2xl">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-cyan-400/35 bg-cyan-500/15 text-cyan-300">
            {authTab === 'pair' ? (
              <Smartphone className="h-5 w-5" />
            ) : requiresClaim ? (
              <ShieldCheck className="h-5 w-5" />
            ) : (
              <Lock className="h-5 w-5" />
            )}
          </div>
          <div>
            <h1 className="font-display text-lg font-semibold text-white">
              {authTab === 'pair'
                ? 'Pair Device with ZARA'
                : requiresClaim
                  ? 'Set ZARA Workspace Passcode'
                  : 'Unlock ZARA Workspace'}
            </h1>
            <p className="text-xs text-slate-400">
              {authTab === 'pair'
                ? 'Enter the 6-digit pairing code shown on your Host PC over public internet.'
                : requiresClaim
                  ? 'First-time remote access setup — claim an owner passcode to protect your instance.'
                  : 'Enter your remote access passcode or switch to 6-digit pairing.'}
            </p>
          </div>
        </div>

        {/* Mode Switcher */}
        <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-xl border border-white/10 bg-[#040914] p-1 text-xs">
          <button
            type="button"
            onClick={() => {
              setAuthTab('pair');
              setError('');
            }}
            className={`rounded-lg py-1.5 font-medium transition-colors ${
              authTab === 'pair'
                ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/35'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            6-Digit Pair Code
          </button>
          <button
            type="button"
            onClick={() => {
              setAuthTab('passcode');
              setError('');
            }}
            className={`rounded-lg py-1.5 font-medium transition-colors ${
              authTab === 'passcode'
                ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/35'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Owner Passcode
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          {showServerUrlField && (
            <div>
              <label className="block text-xs font-medium text-slate-300">Public ZARA Server URL</label>
              <div className="relative mt-1">
                <Globe className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                <input
                  type="url"
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  placeholder="https://xxxx.trycloudflare.com"
                  className="w-full rounded-xl border border-white/10 bg-[#040914] py-2 pl-9 pr-3 text-sm text-white focus:border-cyan-400 focus:outline-none"
                />
              </div>
            </div>
          )}

          {authTab === 'pair' ? (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  6-Digit Pairing Code
                </label>
                <div className="relative mt-1">
                  <Smartphone className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                  <input
                    type="text"
                    inputMode="numeric"
                    autoFocus={!showServerUrlField}
                    value={pairingCodeInput}
                    onChange={(e) => setPairingCodeInput(e.target.value)}
                    placeholder="123456"
                    className="w-full rounded-xl border border-white/10 bg-[#040914] py-2 pl-9 pr-3 font-mono text-base tracking-widest text-white focus:border-cyan-400 focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Device Name
                </label>
                <input
                  type="text"
                  value={deviceNameInput}
                  onChange={(e) => setDeviceNameInput(e.target.value)}
                  placeholder="My Android Phone"
                  className="mt-1 w-full rounded-xl border border-white/10 bg-[#040914] px-3 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none"
                />
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-300">Passcode</label>
                <div className="relative mt-1">
                  <KeyRound className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                  <input
                    type="password"
                    autoFocus={!showServerUrlField}
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="Enter 4–64 character passcode"
                    className="w-full rounded-xl border border-white/10 bg-[#040914] py-2 pl-9 pr-3 text-sm text-white focus:border-cyan-400 focus:outline-none"
                  />
                </div>
              </div>

              {requiresClaim && (
                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    Confirm Passcode
                  </label>
                  <input
                    type="password"
                    value={confirmPasscode}
                    onChange={(e) => setConfirmPasscode(e.target.value)}
                    placeholder="Repeat passcode"
                    className="mt-1 w-full rounded-xl border border-white/10 bg-[#040914] px-3 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none"
                  />
                </div>
              )}
            </>
          )}

          {error && <p className="text-xs text-rose-400">{error}</p>}

          <div className="flex items-center justify-between gap-2 pt-2">
            {isCapacitorNative() ? (
              <button
                type="button"
                onClick={() => setShowServerUrlField((v) => !v)}
                className="text-xs text-cyan-400 hover:underline"
              >
                {showServerUrlField ? 'Hide Server URL' : 'Server URL'}
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (showServerUrlField) setApiBaseUrl(serverUrl);
                  void checkAccess();
                }}
                className="rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-300 hover:bg-white/5"
              >
                Retry
              </button>
              <button
                type="submit"
                disabled={
                  submitting ||
                  (authTab === 'pair' ? !pairingCodeInput.trim() : !passcode.trim())
                }
                className="inline-flex items-center gap-2 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-45"
              >
                {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>
                  {authTab === 'pair'
                    ? 'Pair & Connect'
                    : requiresClaim
                      ? 'Claim & Enter'
                      : 'Unlock'}
                </span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

