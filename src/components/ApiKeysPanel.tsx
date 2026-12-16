import { useCallback, useEffect, useState } from 'react';
import { KeyRound, Loader2, Plus, Trash2 } from 'lucide-react';
import { authFetch } from '../security/session';

interface KeyService {
  id: string;
  label: string;
  hint: string;
  brain: boolean;
  hasBaseUrl: boolean;
  baseUrl: string;
  defaultBaseUrl?: string;
  keys: { id: string; masked: string }[];
  envKeyCount: number;
}

interface ApiKeysPanelProps {
  /** Called after a key or address was saved/removed (e.g. to verify the brain). */
  onChanged?: (serviceId: string, isBrain: boolean) => void | Promise<void>;
}

const inputClass =
  'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-cyan-400 focus:outline-none dark:border-white/10 dark:bg-[#060B16] dark:text-white';

/** Add, replace and remove API keys (and gateway Base URLs) inside the app. Keys are stored on the server and shown only in masked form. */
export default function ApiKeysPanel({ onChanged }: ApiKeysPanelProps) {
  const [services, setServices] = useState<KeyService[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [urlDrafts, setUrlDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  const apply = (list: KeyService[], targetServiceId?: string) => {
    setServices(list);
    setUrlDrafts((prev) => {
      if (!targetServiceId) {
        return Object.fromEntries(list.map((s) => [s.id, s.baseUrl || '']));
      }
      const next = { ...prev };
      const updated = list.find((s) => s.id === targetServiceId);
      if (updated) {
        next[targetServiceId] = updated.baseUrl || '';
      }
      return next;
    });
  };

  const load = useCallback(async () => {
    try {
      const res = await authFetch('/api/brain-keys');
      const data = (await res.json()) as { services?: KeyService[] };
      apply(data.services || []);
    } catch {
      setError('Could not load the key list.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (
    svc: KeyService,
    tag: string,
    request: () => Promise<Response>,
  ): Promise<boolean> => {
    setBusy(`${svc.id}:${tag}`);
    setError('');
    setNote('');
    try {
      const res = await request();
      const data = (await res.json()) as { services?: KeyService[]; error?: string };
      if (!res.ok) throw new Error(data.error || 'Request failed.');
      apply(data.services || [], svc.id);
      window.dispatchEvent(new CustomEvent('zara-keys-changed'));
      await onChanged?.(svc.id, svc.brain);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Request failed.');
      return false;
    } finally {
      setBusy('');
    }
  };

  const addKey = async (svc: KeyService) => {
    const key = (drafts[svc.id] || '').trim();
    if (!key) return;
    const baseUrl = (urlDrafts[svc.id] ?? '').trim();
    const ok = await run(svc, 'add', () =>
      authFetch(`/api/brain-keys/${svc.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(svc.hasBaseUrl ? { key, baseUrl } : { key }),
      }),
    );
    if (ok) {
      setDrafts((d) => ({ ...d, [svc.id]: '' }));
      setNote(
        svc.hasBaseUrl && baseUrl
          ? `${svc.label}: API key & Base URL saved. কী এবং Base URL সেভ হয়েছে।`
          : `${svc.label}: key saved. কী সেভ হয়েছে।`,
      );
    }
  };

  const removeKey = (svc: KeyService, keyId: string) =>
    run(svc, `rm-${keyId}`, () => authFetch(`/api/brain-keys/${svc.id}/${keyId}`, { method: 'DELETE' }));

  const saveUrl = async (svc: KeyService, overrideUrl?: string) => {
    const nextUrl = (overrideUrl !== undefined ? overrideUrl : urlDrafts[svc.id] || '').trim();
    const ok = await run(svc, 'url', () =>
      authFetch(`/api/brain-keys/${svc.id}/base-url`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl: nextUrl }),
      }),
    );
    if (ok) {
      setNote(
        nextUrl
          ? `${svc.label}: Base URL saved (${nextUrl}).`
          : `${svc.label}: Base URL reset to default (${svc.defaultBaseUrl || 'default'}).`,
      );
    }
  };

  return (
    <div className="space-y-3">
      {services.map((svc) => {
        const total = svc.keys.length + svc.envKeyCount;
        const urlDraft = urlDrafts[svc.id] ?? '';
        const urlDirty = urlDraft.trim() !== (svc.baseUrl || '').trim();
        const activeUrlLabel = svc.baseUrl || svc.defaultBaseUrl || '';
        return (
          <div
            key={svc.id}
            className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 dark:border-white/10 dark:bg-[#0B1326]/75"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-cyan-500" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{svc.label}</h3>
                <span
                  className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                    total > 0
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                      : 'bg-slate-500/15 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {total > 0 ? `${total} key${total > 1 ? 's' : ''}` : 'No key'}
                </span>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">{svc.hint}</span>
            </div>

            {svc.keys.length > 0 && (
              <ul className="mt-3 space-y-1.5">
                {svc.keys.map((k) => (
                  <li
                    key={k.id}
                    className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-white/10 dark:bg-[#060B16]"
                  >
                    <code className="text-slate-700 dark:text-slate-200">{k.masked}</code>
                    <button
                      type="button"
                      onClick={() => void removeKey(svc, k.id)}
                      disabled={busy !== ''}
                      title="Remove this key"
                      className="rounded p-1 text-slate-400 hover:text-rose-500 disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {svc.envKeyCount > 0 && (
              <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                + {svc.envKeyCount} key(s) from the server environment (.env)
              </p>
            )}

            {svc.hasBaseUrl && (
              <div className="mt-3 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-medium text-slate-700 dark:text-slate-300">
                    Gateway Base URL
                  </span>
                  {activeUrlLabel && (
                    <span className="truncate font-mono text-[10px] text-slate-500 dark:text-slate-400">
                      {svc.baseUrl ? 'Custom: ' : 'Default: '}
                      {activeUrlLabel}
                    </span>
                  )}
                </div>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={urlDraft}
                    onChange={(e) => setUrlDrafts((d) => ({ ...d, [svc.id]: e.target.value }))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        if ((drafts[svc.id] || '').trim()) {
                          void addKey(svc);
                        } else if (urlDirty) {
                          void saveUrl(svc);
                        }
                      }
                    }}
                    placeholder={
                      svc.defaultBaseUrl
                        ? `Base URL (default: ${svc.defaultBaseUrl})`
                        : 'Base URL (e.g. https://your-gateway/v1)'
                    }
                    className={inputClass}
                  />
                  <button
                    type="button"
                    onClick={() => void saveUrl(svc)}
                    disabled={busy !== '' || !urlDirty}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-white/15 dark:text-slate-200 dark:hover:bg-white/5 whitespace-nowrap"
                  >
                    {busy === `${svc.id}:url` && <Loader2 className="h-3 w-3 animate-spin" />}
                    <span>Save URL</span>
                  </button>
                  {svc.baseUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setUrlDrafts((d) => ({ ...d, [svc.id]: '' }));
                        void saveUrl(svc, '');
                      }}
                      disabled={busy !== ''}
                      title="Reset to default Base URL"
                      className="shrink-0 rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40 dark:border-white/15 dark:text-slate-400 dark:hover:bg-white/5 dark:hover:text-white whitespace-nowrap"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="mt-2.5 flex gap-2">
              <input
                type="password"
                autoComplete="off"
                value={drafts[svc.id] || ''}
                onChange={(e) => setDrafts((d) => ({ ...d, [svc.id]: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void addKey(svc);
                }}
                placeholder={
                  svc.hasBaseUrl
                    ? total > 0
                      ? 'Add another API key (saves with Base URL above)'
                      : 'Paste API key (saves with Base URL above)'
                    : total > 0
                      ? 'Add another API key'
                      : 'Paste your API key'
                }
                className={inputClass}
              />
              <button
                type="button"
                onClick={() => void addKey(svc)}
                disabled={!(drafts[svc.id] || '').trim() || busy !== ''}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-cyan-600 px-3 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-40 whitespace-nowrap"
              >
                {busy === `${svc.id}:add` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                <span>Add</span>
              </button>
            </div>
          </div>
        );
      })}
      {error && <p className="text-xs text-rose-500">{error}</p>}
      {note && <p className="text-xs text-emerald-600 dark:text-emerald-300">{note}</p>}
    </div>
  );
}
