import ApiKeysPanel from './ApiKeysPanel';
import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type { BrainProviderId, BrainProviderInfo } from '../types';

interface BrainSetupModalProps {
  open: boolean;
  brains: BrainProviderInfo[];
  primaryBrain: BrainProviderId;
  secondaryBrain: BrainProviderId;
  onVerifyBrain: (id: BrainProviderId) => Promise<void>;
  onToggleBrainEnabled: (id: BrainProviderId, enabled: boolean) => Promise<void>;
  onSaveRouting: (
    primary: BrainProviderId,
    secondary: BrainProviderId,
    modelOverrides?: Partial<Record<BrainProviderId, string>>,
  ) => Promise<void>;
  onClose: () => void;
}

export default function BrainSetupModal({
  open,
  brains,
  primaryBrain,
  secondaryBrain,
  onVerifyBrain,
  onToggleBrainEnabled,
  onSaveRouting,
  onClose,
}: BrainSetupModalProps) {
  const [selectedPrimary, setSelectedPrimary] = useState<BrainProviderId>(primaryBrain);
  const [selectedSecondary, setSelectedSecondary] = useState<BrainProviderId>(secondaryBrain);
  const [verifyingId, setVerifyingId] = useState<BrainProviderId | null>(null);
  const [saving, setSaving] = useState(false);
  const [copiedEnv, setCopiedEnv] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSelectedPrimary(primaryBrain);
    setSelectedSecondary(secondaryBrain);
  }, [open, primaryBrain, secondaryBrain]);

  if (!open) return null;

  const handleVerify = async (id: BrainProviderId) => {
    setVerifyingId(id);
    try {
      await onVerifyBrain(id);
    } finally {
      setVerifyingId(null);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveRouting(selectedPrimary, selectedSecondary);
    } finally {
      setSaving(false);
    }
  };

  const getSecretEnvName = (id: BrainProviderId) =>
    id === 'omniroute'
      ? 'OMNIROUTE_API_KEY'
      : id === 'freellmapi'
        ? 'FREELLMAPI_API_KEY'
        : id === 'ollama'
          ? 'OLLAMA_API_KEY'
          : id === 'openai'
            ? 'OPENAI_API_KEY'
            : 'GEMINI_API_KEY';

  const getKeyOnlyEnvTemplate = () =>
    [
      `# ZARA API Keys & Optional Custom Gateway Base URLs`,
      `FREELLMAPI_API_KEY=`,
      `FREELLMAPI_BASE_URL=https://apifreellm.com/v1`,
      `OMNIROUTE_API_KEY=`,
      `OMNIROUTE_BASE_URL=http://127.0.0.1:20128/v1`,
      `OPENAI_API_KEY=`,
      `OPENAI_BASE_URL=https://api.openai.com/v1`,
      `OLLAMA_API_KEY=`,
      `OLLAMA_BASE_URL=http://127.0.0.1:11434/v1`,
      `GEMINI_API_KEY=`,
    ].join('\n');

  const handleCopyEnvTemplate = async () => {
    try {
      await navigator.clipboard.writeText(getKeyOnlyEnvTemplate());
      setCopiedEnv(true);
      setTimeout(() => setCopiedEnv(false), 2000);
    } catch {
      setCopiedEnv(false);
    }
  };

  const labelFor = (id: BrainProviderId) =>
    brains.find((b) => b.id === id)?.name || id;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/85 p-3 backdrop-blur-xl sm:p-6">
      <div className="mx-auto flex min-h-full max-w-4xl items-center justify-center">
        <div className="animate-zara-msg relative w-full rounded-2xl border border-cyan-400/30 bg-white/95 p-5 shadow-[0_0_80px_rgba(6,182,212,0.22)] backdrop-blur-2xl dark:bg-[#070D1B]/95 sm:p-7">
          {/* Header */}
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-cyan-400/35 bg-cyan-500/15 text-cyan-500 dark:text-cyan-300">
                <Cpu className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
                    ZARA First-Run Brain Setup
                  </h2>
                  <span className="rounded-md bg-cyan-500/15 px-2 py-0.5 text-[11px] font-semibold text-cyan-600 dark:text-cyan-300">
                    Welcome · স্বাগতম
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  নিচে আপনার পছন্দের ব্রেইনের <strong>Base URL</strong> (প্রয়োজনে <strong>FreeLLMAPI</strong> /{' '}
                  <strong>OmniRoute</strong> / <strong>OpenAI</strong> / <strong>Ollama</strong>) এবং{' '}
                  <strong>API Key</strong> একসাথে বসিয়ে <strong>Add</strong> চাপুন। কী সেভ হলে ব্রেইনটি নিজে থেকে চেক হবে। পরে{' '}
                  <strong>Settings &gt; API Keys</strong> থেকেও পরিবর্তন করতে পারবেন।
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close brain setup"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/[0.06] dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Add API keys right here */}
          <div className="mt-5">
            <ApiKeysPanel
              onChanged={(id, isBrain) => {
                if (isBrain) void handleVerify(id as BrainProviderId);
              }}
            />
          </div>

          {/* Primary -> Secondary Routing Selectors */}
          <div className="mt-5 grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-slate-50/80 p-4 dark:border-cyan-400/20 dark:bg-[#0B1326]/75 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-cyan-200">
                1. Primary Brain (প্রধান ব্রেইন)
              </label>
              <select
                value={selectedPrimary}
                onChange={(e) => {
                  const next = e.target.value as BrainProviderId;
                  setSelectedPrimary(next);
                  if (next === selectedSecondary) {
                    setSelectedSecondary(
                      next === 'freellmapi' ? 'omniroute' : 'freellmapi',
                    );
                  }
                }}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-cyan-400 focus:outline-none dark:border-cyan-400/25 dark:bg-[#060B16] dark:text-white"
              >
                {brains.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} {b.secretConfigured ? '· Key Active' : '· Needs API Key'}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-emerald-200">
                2. Secondary Failover Brain (ব্যাকআপ ব্রেইন)
              </label>
              <select
                value={selectedSecondary}
                onChange={(e) => setSelectedSecondary(e.target.value as BrainProviderId)}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-cyan-400 focus:outline-none dark:border-cyan-400/25 dark:bg-[#060B16] dark:text-white"
              >
                {brains.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} {b.secretConfigured ? '· Key Active' : '· Needs API Key'}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300 sm:col-span-2">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
              <span>
                Active Failover Pipeline:{' '}
                <strong className="text-slate-900 dark:text-white">
                  {labelFor(selectedPrimary)}
                </strong>
                <ArrowRight className="mx-1 inline h-3 w-3 text-cyan-400" />
                <strong className="text-slate-900 dark:text-white">
                  {labelFor(selectedSecondary)}
                </strong>
                <span className="ml-1.5 text-slate-400">
                  (Primary ব্যর্থ হলে স্বয়ংক্রিয়ভাবে পরের সক্রিয় ব্রেইনে সুইচ করবে)
                </span>
              </span>
            </div>
          </div>

          {/* Brain Provider Cards (Key-Only Focus — Base URL Pre-Configured) */}
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {brains.map((brain) => {
              const isVerifying = verifyingId === brain.id;
              const isPrimary = selectedPrimary === brain.id;
              const isSecondary = selectedSecondary === brain.id;
              const secretName = brain.envVarName || getSecretEnvName(brain.id);

              return (
                <div
                  key={brain.id}
                  className={`flex flex-col justify-between gap-3 rounded-xl border p-4 transition-colors ${
                    isPrimary
                      ? 'border-cyan-400/60 bg-cyan-500/[0.06] dark:border-cyan-400/50 dark:bg-cyan-500/[0.08]'
                      : isSecondary
                        ? 'border-emerald-400/40 bg-emerald-500/[0.04] dark:border-emerald-400/35'
                        : 'border-slate-200 bg-white/75 dark:border-white/10 dark:bg-[#0B1222]/65'
                  }`}
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                          {brain.name}
                        </span>
                        {isPrimary && (
                          <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-700 dark:text-cyan-300">
                            Primary
                          </span>
                        )}
                        {!isPrimary && isSecondary && (
                          <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                            Backup
                          </span>
                        )}
                      </div>

                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-medium ${
                          brain.status === 'ready'
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                            : brain.status === 'disabled'
                              ? 'bg-slate-200 text-slate-600 dark:bg-white/10 dark:text-slate-400'
                              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {brain.status === 'ready' && <CheckCircle2 className="h-3 w-3" />}
                        <span>
                          {brain.status === 'ready'
                            ? 'Ready'
                            : brain.status === 'pending_verification'
                              ? 'Verify Key'
                              : brain.status === 'disabled'
                                ? 'Disabled'
                                : 'Needs Key'}
                        </span>
                      </span>
                    </div>

                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      {brain.roleLabel}
                    </p>

                    <div className="mt-2.5 rounded-lg border border-slate-200/80 bg-slate-50/90 px-2.5 py-2 text-[11px] dark:border-white/10 dark:bg-[#060B16]">
                      <div className="flex items-center gap-1.5 font-semibold text-cyan-700 dark:text-cyan-300">
                        <KeyRound className="h-3 w-3 shrink-0" />
                        <code>{secretName}</code>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                        <span className="shrink-0">
                          {(brain.keyCount ?? 0) > 0
                            ? `${brain.keyCount} key${brain.keyCount === 1 ? '' : 's'} detected`
                            : 'No key yet — add one above'}
                        </span>
                        <span
                          title={brain.baseUrlConfigured || 'Default URL'}
                          className="truncate text-right font-mono text-emerald-600 dark:text-emerald-400"
                        >
                          {brain.baseUrlConfigured || 'URL Ready'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-200/70 pt-2.5 dark:border-white/[0.07]">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPrimary(brain.id);
                        if (selectedSecondary === brain.id) {
                          setSelectedSecondary(
                            brain.id === 'freellmapi' ? 'omniroute' : 'freellmapi',
                          );
                        }
                      }}
                      className={`rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                        isPrimary
                          ? 'bg-cyan-500 text-slate-950'
                          : 'border border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/[0.06]'
                      }`}
                    >
                      {isPrimary ? 'Primary' : 'Set Primary'}
                    </button>

                    <button
                      type="button"
                      disabled={isVerifying}
                      onClick={() => void handleVerify(brain.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] font-medium text-cyan-700 hover:bg-cyan-500/20 disabled:opacity-50 dark:text-cyan-200 whitespace-nowrap"
                    >
                      {isVerifying ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3 w-3" />
                      )}
                      <span>Verify</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void onToggleBrainEnabled(brain.id, !brain.enabled)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/[0.05] whitespace-nowrap"
                    >
                      {brain.enabled ? 'Disable' : 'Enable'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Gateway Base URL & Server Secret Guide */}
          <div className="mt-4 rounded-xl border border-cyan-400/25 bg-cyan-500/[0.07] p-4 text-xs text-slate-700 dark:text-cyan-100">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                <ShieldCheck className="h-4 w-4 shrink-0 text-cyan-500" />
                <span>API Key + Custom Gateway Base URL Setup</span>
              </div>
              <button
                type="button"
                onClick={() => void handleCopyEnvTemplate()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/30 bg-white/80 px-2.5 py-1 text-[11px] font-medium text-cyan-700 hover:bg-white dark:bg-[#060B16] dark:text-cyan-300 whitespace-nowrap shrink-0"
              >
                {copiedEnv ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                <span>{copiedEnv ? 'Copied Keys Template' : 'Copy .env template (for hosting)'}</span>
              </button>
            </div>
            <p className="mt-1.5 leading-relaxed text-slate-600 dark:text-cyan-100/85">
              <strong>FreeLLMAPI</strong>, <strong>OmniRoute</strong>, <strong>OpenAI</strong> বা <strong>Ollama</strong>-এর জন্য ডিফল্ট Base URL দেওয়া আছে — তবে প্রয়োজনে API Key বসানোর সময়ই নিজের <strong>Base URL</strong> লিখে <strong>Add</strong> বা <strong>Save URL</strong> চাপতে পারবেন। একই ব্রেইনে একাধিক key দিলে একটা শেষ হলে পরেরটা নিজে চলবে। নিরাপত্তার জন্য সব কী কেবল সার্ভারেই সংরক্ষিত থাকে।
            </p>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/[0.05]"
            >
              Skip for Now
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-2 rounded-lg bg-cyan-500 px-5 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Save Brain Setup &amp; Continue</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
