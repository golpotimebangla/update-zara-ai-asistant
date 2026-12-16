import { useEffect, useState } from 'react';
import { Check, ShieldAlert, X } from 'lucide-react';
import { authFetch } from '../security/session';

interface ApprovalPrompt {
  id: string;
  tool: string;
  summary: string;
}

export default function ApprovalDialog() {
  const [queue, setQueue] = useState<ApprovalPrompt[]>([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const onApproval = (ev: Event) => {
      const detail = (ev as CustomEvent<ApprovalPrompt>).detail;
      if (detail?.id && detail?.tool) {
        setQueue((prev) => [...prev.filter((item) => item.id !== detail.id), detail]);
      }
    };
    window.addEventListener('zara-approval', onApproval);
    return () => window.removeEventListener('zara-approval', onApproval);
  }, []);

  const current = queue[0];
  if (!current) return null;

  const respond = async (approve: boolean) => {
    setSubmitting(true);
    try {
      await authFetch(`/api/approvals/${current.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approve }),
      });
    } catch {
      // Ignore network error; server times out safely to deny
    } finally {
      setSubmitting(false);
      setQueue((prev) => prev.slice(1));
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-amber-400/35 bg-[#081022] p-5 text-slate-100 shadow-2xl">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-300">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">
              Action Permission Required
            </p>
            <h2 className="mt-0.5 font-display text-base font-semibold text-white">
              Allow ZARA to execute {current.tool}?
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-300">{current.summary}</p>
          </div>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={submitting}
            onClick={() => void respond(false)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-white/5 disabled:opacity-50"
          >
            <X className="h-3.5 w-3.5" />
            <span>Deny</span>
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void respond(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
          >
            <Check className="h-3.5 w-3.5" />
            <span>Approve Action</span>
          </button>
        </div>
      </div>
    </div>
  );
}
