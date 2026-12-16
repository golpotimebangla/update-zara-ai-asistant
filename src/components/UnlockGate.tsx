import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Globe, KeyRound, Loader2, Lock, ShieldCheck } from 'lucide-react';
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

export default function UnlockGate({ children }: UnlockGateProps) {
  const [checking, setChecking] = useState(true);
  const [unlocked, setUnlocked] = useState(false);
  const [requiresClaim, setRequiresClaim] = useState(false);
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
      if (pairCode) {
        const pairRes = await authFetch('/api/remote/auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pairingCode: pairCode, role: 'android' }),
        });
        const pairData = (await pairRes.json()) as { token?: string; role?: 'host' | 'android' };
        if (pairRes.ok && pairData.token) {
          saveSession({ token: pairData.token, role: pairData.role || 'android' });
          window.history.replaceState({}, '', `${window.location.pathname}?remote=1`);
          setUnlocked(true);
          return;
        }
      }

      const statusRes = await authFetch('/api/remote/status');
      const statusData = (await statusRes.json()) as { remoteStatus?: RemoteAccessStatus };
      setRequiresClaim(Boolean(statusData.remoteStatus?.requiresClaim));
      setUnlocked(false);
    } catch {
      if (isCapacitorNative()) {
        setShowServerUrlField(true);
      }
      setError('Could not reach ZARA server. Check Server URL or retry.');
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void checkAccess();
  }, [checkAccess]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (showServerUrlField || serverUrl.trim()) {
      const normalized = setApiBaseUrl(serverUrl);
      if (showServerUrlField && !normalized) {
        setError('Valid ZARA Server URL দিন (যেমন https://... অথবা http://192.168.1.10:3000)।');
        return;
      }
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
            {requiresClaim ? <ShieldCheck className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
          </div>
          <div>
            <h1 className="font-display text-lg font-semibold text-white">
              {requiresClaim ? 'Set ZARA Workspace Passcode' : 'Unlock ZARA Workspace'}
            </h1>
            <p className="text-xs text-slate-400">
              {requiresClaim
                ? 'First-time remote access setup — claim an owner passcode to protect your instance.'
                : 'Enter your remote access passcode to continue.'}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
          {showServerUrlField && (
            <div>
              <label className="block text-xs font-medium text-slate-300">ZARA Server URL</label>
              <div className="relative mt-1">
                <Globe className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                <input
                  type="url"
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  placeholder="https://your-zara-server.run.app"
                  className="w-full rounded-xl border border-white/10 bg-[#040914] py-2 pl-9 pr-3 text-sm text-white focus:border-cyan-400 focus:outline-none"
                />
              </div>
            </div>
          )}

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
              <label className="block text-xs font-medium text-slate-300">Confirm Passcode</label>
              <input
                type="password"
                value={confirmPasscode}
                onChange={(e) => setConfirmPasscode(e.target.value)}
                placeholder="Repeat passcode"
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#040914] px-3 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>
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
                disabled={submitting || !passcode.trim()}
                className="inline-flex items-center gap-2 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-45"
              >
                {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{requiresClaim ? 'Claim & Enter' : 'Unlock'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

