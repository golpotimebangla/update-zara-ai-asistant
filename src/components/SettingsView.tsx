import ApiKeysPanel from './ApiKeysPanel';
import { useRef, useState } from 'react';
import { authFetch } from '../security/session';
import {
  CheckCircle2,
  Cpu,
  Download,
  Moon,
  Palette,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  Volume2,
} from 'lucide-react';
import type {
  BrainProviderId,
  BrainProviderInfo,
  LanguageMode,
  SelfUpdateRecord,
  ThinkingMode,
  VoiceName,
  ZaraSettings,
} from '../types';
import { DEFAULT_CLIENT_UI_DESIGN } from '../utils/designTheme';

interface SettingsViewProps {
  settings: ZaraSettings;
  brains: BrainProviderInfo[];
  geminiConfigured: boolean;
  selfUpdates: SelfUpdateRecord[];
  onClearSelfUpdates: () => Promise<void>;
  onUpdateSettings: (patch: Partial<ZaraSettings>) => Promise<void>;
  onSaveBrainRouting: (
    primary: BrainProviderId,
    secondary: BrainProviderId,
    modelOverrides?: Partial<Record<BrainProviderId, string>>,
  ) => Promise<void>;
  onVerifyBrain: (id: BrainProviderId) => Promise<void>;
  onToggleBrainEnabled: (id: BrainProviderId, enabled: boolean) => Promise<void>;
  onOpenBrainWizard: () => void;
  onVerifyAndRestartDesign: (reset?: boolean) => Promise<void>;
  onResetWorkspace: () => Promise<void>;
  onExportWorkspace: () => void;
}

export default function SettingsView({
  settings,
  brains,
  geminiConfigured,
  selfUpdates,
  onClearSelfUpdates,
  onUpdateSettings,
  onSaveBrainRouting,
  onVerifyBrain,
  onToggleBrainEnabled,
  onOpenBrainWizard,
  onVerifyAndRestartDesign,
  onResetWorkspace,
  onExportWorkspace,
}: SettingsViewProps) {
  const activeDesign = { ...DEFAULT_CLIENT_UI_DESIGN, ...(settings.uiDesign ?? {}) };
  const [testingVoice, setTestingVoice] = useState(false);
  const previewPlayerRef = useRef<HTMLAudioElement | null>(null);

  const handleTestVoice = async () => {
    if (previewPlayerRef.current) {
      previewPlayerRef.current.pause();
      previewPlayerRef.current = null;
    }
    setTestingVoice(true);
    try {
      const sampleText =
        settings.languageMode === 'en'
          ? `Hi ${settings.userName}, I am ZARA in my ${settings.voiceName} voice, sitting right beside you.`
          : `হ্যালো ${settings.userName}, আমি জারা। এখন ${settings.voiceName} মিষ্টি কণ্ঠে তোমার ঠিক পাশে বসে কথা বলছি।`;
      const res = await authFetch('/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: sampleText,
          voiceName: settings.voiceName,
        }),
      });
      const data = (await res.json()) as { audioBase64?: string; mimeType?: string };
      if (res.ok && data.audioBase64) {
        const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
        previewPlayerRef.current = audio;
        audio.onended = () => setTestingVoice(false);
        audio.onerror = () => setTestingVoice(false);
        await audio.play();
      } else {
        setTestingVoice(false);
      }
    } catch {
      setTestingVoice(false);
    }
  };

  return (
    <div className="mx-auto max-w-[920px] px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
            Workspace Settings
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Configure ZARA&apos;s multi-brain failover, reasoning depth, voice profile, and theme.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenBrainWizard}
          className="inline-flex items-center gap-2 rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-3.5 py-2 text-xs font-medium text-cyan-700 hover:bg-cyan-500/20 dark:text-cyan-300 whitespace-nowrap"
        >
          <Cpu className="h-3.5 w-3.5" />
          <span>Open Brain Setup Wizard</span>
        </button>
      </div>

      <div className="mt-6 space-y-6">
        {/* API Keys (entered here, stored on the server) */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-cyan-400/20 dark:bg-[#10141F]">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">API Keys</h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Add as many keys as you need. If one key runs out, ZARA automatically tries the next. Keys stay on this
            server and are only shown masked. The YouTube key powers YouTube agents.
          </p>
          <div className="mt-4">
            <ApiKeysPanel />
          </div>
        </section>

        {/* Multi-Brain Routing & Automatic Failover */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-cyan-400/20 dark:bg-[#10141F]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                AI Brain Routing &amp; Automatic Failover
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                If your Primary Brain fails or is unavailable, ZARA automatically switches to your Secondary Brain.
              </p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Primary Brain
              </label>
              <select
                value={settings.primaryBrain}
                onChange={(e) =>
                  void onSaveBrainRouting(
                    e.target.value as BrainProviderId,
                    settings.secondaryBrain,
                  )
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
              >
                {brains.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} {b.secretConfigured ? '· Ready' : '· Needs Secret'}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Secondary Failover Brain
              </label>
              <select
                value={settings.secondaryBrain}
                onChange={(e) =>
                  void onSaveBrainRouting(
                    settings.primaryBrain,
                    e.target.value as BrainProviderId,
                  )
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
              >
                {brains.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} {b.secretConfigured ? '· Ready' : '· Needs Secret'}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {brains.map((brain) => (
              <div
                key={brain.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-white/10 dark:bg-[#090B10]"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                      {brain.name}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium ${
                        brain.status === 'ready'
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          : brain.status === 'disabled'
                            ? 'bg-slate-200 text-slate-600 dark:bg-white/10 dark:text-slate-400'
                            : 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                      }`}
                    >
                      {brain.status === 'ready' && <CheckCircle2 className="h-2.5 w-2.5" />}
                      {brain.status === 'ready'
                        ? 'Ready'
                        : brain.status === 'pending_verification'
                          ? 'Verify'
                          : brain.status === 'disabled'
                            ? 'Disabled'
                            : 'Needs Secret'}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    {brain.roleLabel}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    <code>{brain.envVarName}</code> ·{' '}
                    {(brain.keyCount ?? 0) > 0
                      ? `${brain.keyCount} key${brain.keyCount === 1 ? '' : 's'} active`
                      : '0 keys configured'}
                  </p>
                  <p className="mt-1 truncate text-[11px] text-emerald-600 dark:text-emerald-400/90">
                    URL Ready: {brain.baseUrlConfigured}
                  </p>
                </div>

                <div className="mt-3 flex items-center gap-2 pt-2 border-t border-slate-200/70 dark:border-white/[0.06]">
                  <button
                    type="button"
                    onClick={() => void onVerifyBrain(brain.id)}
                    className="inline-flex items-center gap-1 rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-medium text-cyan-600 hover:bg-cyan-500/20 dark:text-cyan-300"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>Verify</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void onToggleBrainEnabled(brain.id, !brain.enabled)}
                    className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/[0.05]"
                  >
                    {brain.enabled ? 'Disable' : 'Enable'}
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-white/10 dark:bg-[#090B10] dark:text-slate-300">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-cyan-500" />
            <span>
              Default Base URLs are ready out of the box, and you can enter or change custom gateway Base URLs (such as <strong>FreeLLMAPI</strong> or <strong>OmniRoute</strong>) right alongside your API keys in the <strong>API Keys</strong> section above. Multiple keys per service rotate automatically when one runs out.
            </span>
          </div>
        </section>

        {/* Identity & Language */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-white/10 dark:bg-[#10141F]">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Profile &amp; Language
          </h2>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Your Name
              </label>
              <input
                type="text"
                value={settings.userName}
                onChange={(e) => void onUpdateSettings({ userName: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Response Language Policy
              </label>
              <select
                value={settings.languageMode}
                onChange={(e) =>
                  void onUpdateSettings({ languageMode: e.target.value as LanguageMode })
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
              >
                <option value="bn">Always Bengali (বাংলা) · Default</option>
                <option value="auto">Auto (Match User: বাংলা / English / Banglish)</option>
                <option value="en">Always English</option>
              </select>
            </div>
          </div>
        </section>

        {/* Intelligence & Speech Defaults */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-white/10 dark:bg-[#10141F]">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Intelligence &amp; Voice Defaults
          </h2>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Default Reasoning Depth
              </label>
              <select
                value={settings.thinkingMode}
                onChange={(e) =>
                  void onUpdateSettings({ thinkingMode: e.target.value as ThinkingMode })
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
              >
                <option value="low">Low (Fastest response)</option>
                <option value="medium">Medium (Balanced)</option>
                <option value="high">High (Analytical)</option>
                <option value="xhigh">Deep (Maximum reasoning)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Default Voice Persona
              </label>
              <div className="mt-1 flex items-center gap-2">
                <select
                  value={settings.voiceName}
                  onChange={(e) =>
                    void onUpdateSettings({ voiceName: e.target.value as VoiceName })
                  }
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
                >
                  <option value="Aoede">Aoede — মিষ্টি ও সুরেলা তরুণী কণ্ঠ (Sweet Female · Default)</option>
                  <option value="Zephyr">Zephyr — কোমল ও আদুরে নারী কণ্ঠ (Soft &amp; Gentle Female)</option>
                  <option value="Kore">Kore — স্নিগ্ধ ও শান্ত নারী কণ্ঠ (Warm &amp; Composed Female)</option>
                  <option value="Leda">Leda — তরুণী ও সাবলীল কণ্ঠ (Light Youthful Female)</option>
                </select>
                <button
                  type="button"
                  onClick={() => void handleTestVoice()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-3 py-2 text-xs font-medium text-cyan-700 hover:bg-cyan-500/20 dark:text-cyan-300 whitespace-nowrap shrink-0"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  <span>{testingVoice ? 'Playing...' : 'Test'}</span>
                </button>
              </div>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap gap-6 border-t border-slate-100 pt-4 dark:border-white/[0.06]">
            <div className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
              <span>Default Reply Delivery:</span>
              <select
                value={settings.outputMode || 'voice'}
                onChange={(e) =>
                  void onUpdateSettings({
                    outputMode: e.target.value === 'text' ? 'text' : 'voice',
                  })
                }
                aria-label="Default Reply Delivery"
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
              >
                <option value="voice">Voice Only by Default (Text only if asked)</option>
                <option value="text">Text + Voice</option>
              </select>
            </div>

            <label className="inline-flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={settings.autoSpeak}
                onChange={(e) =>
                  void onUpdateSettings({ autoSpeak: e.target.checked })
                }
                className="rounded border-slate-300 text-blue-600"
              />
              <span>Speak ZARA replies aloud automatically (including typed chat)</span>
            </label>

            <label className="inline-flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={settings.autoListen ?? true}
                onChange={(e) =>
                  void onUpdateSettings({ autoListen: e.target.checked })
                }
                className="rounded border-slate-300 text-blue-600"
              />
              <span>Hands-free automatic voice input (Auto Mic VAD)</span>
            </label>

            <label className="inline-flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={settings.webGroundingDefault}
                onChange={(e) =>
                  void onUpdateSettings({ webGroundingDefault: e.target.checked })
                }
                className="rounded border-slate-300 text-blue-600"
              />
              <span>Enable Google Search grounding by default</span>
            </label>

            <div className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
              <span>Appearance:</span>
              <button
                type="button"
                onClick={() =>
                  void onUpdateSettings({
                    theme: settings.theme === 'dark' ? 'light' : 'dark',
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/[0.05]"
              >
                {settings.theme === 'dark' ? (
                  <>
                    <Moon className="h-3.5 w-3.5 text-blue-400" />
                    <span>Obsidian Dark</span>
                  </>
                ) : (
                  <>
                    <Sun className="h-3.5 w-3.5 text-amber-500" />
                    <span>Clean Daylight</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </section>

        {/* Autonomous Self-Design & Auto-Test Diagnostics */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-cyan-400/20 dark:bg-[#10141F]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 font-display text-base font-semibold text-slate-900 dark:text-white">
                <Palette className="h-4 w-4 text-cyan-500" />
                <span>ZARA Self-Design &amp; Auto-Test Engine</span>
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                জারাকে ডিজাইন বদলাতে বললে (&ldquo;ডিজাইন বেগুনি করো&rdquo;, &ldquo;লেআউট ফোকাস মোড করো&rdquo;) সে নিজেই UI আপডেট করে অটো-টেস্ট ও অটো-রিস্টার্ট নেয়।
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void onVerifyAndRestartDesign(false)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-700 hover:bg-cyan-500/20 dark:text-cyan-300 whitespace-nowrap"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Run Auto-Test</span>
              </button>
              <button
                type="button"
                onClick={() => void onVerifyAndRestartDesign(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/[0.05] whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset Design</span>
              </button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-3 dark:border-white/10 dark:bg-[#090B10]">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Accent Theme</p>
              <p className="mt-1 flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                <span
                  className="inline-block h-3 w-3 rounded-full border border-white/20"
                  style={{ backgroundColor: activeDesign.accentColor }}
                />
                <span>{activeDesign.accentPreset.toUpperCase()}</span>
              </p>
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-3 dark:border-white/10 dark:bg-[#090B10]">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Layout Mode</p>
              <p className="mt-1 font-semibold capitalize text-slate-900 dark:text-white">
                {activeDesign.layoutPreset}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-3 dark:border-white/10 dark:bg-[#090B10]">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Avatar &amp; Radius</p>
              <p className="mt-1 font-semibold text-slate-900 dark:text-white">
                {activeDesign.avatarStyle} · {activeDesign.panelRadiusPx}px
              </p>
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-3 dark:border-white/10 dark:bg-[#090B10]">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Design Revision</p>
              <p className="mt-1 font-mono font-semibold text-cyan-600 dark:text-cyan-400">
                Rev #{activeDesign.revision}
              </p>
            </div>
          </div>
        </section>

        {/* ZARA Self-Update & Adaptive Control History */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-cyan-400/20 dark:bg-[#10141F]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 font-display text-base font-semibold text-slate-900 dark:text-white">
                <Sparkles className="h-4 w-4 text-cyan-500" />
                <span>ZARA Self-Update &amp; Adaptive History</span>
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                চ্যাট বা ভয়েসে জারাকে বললেই সে নিজের থিম, ভাষা, ভয়েস, ব্রেইন রাউটিং, মেমোরি, টাস্ক ও পারসোনা স্বয়ংক্রিয়ভাবে আপডেট করতে পারে।
              </p>
            </div>
            {selfUpdates.length > 0 && (
              <button
                type="button"
                onClick={() => void onClearSelfUpdates()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/[0.05]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear History</span>
              </button>
            )}
          </div>

          <div className="mt-3 rounded-xl border border-cyan-500/20 bg-cyan-500/5 p-3 text-xs text-slate-600 dark:text-cyan-200/80">
            <span className="font-semibold text-cyan-700 dark:text-cyan-300">উদাহরণ:</span>{' '}
            &ldquo;জারা, লাইট মোড চালু করো&rdquo; · &ldquo;তোমার ভয়েস Zephyr করে দাও&rdquo; ·
            &ldquo;তোমার কথা বলার ধরন আরও সংক্ষিপ্ত করো&rdquo; · &ldquo;প্রাইমারি ব্রেইন FreeLLMAPI করো&rdquo;
          </div>

          {selfUpdates.length === 0 ? (
            <p className="mt-4 text-xs text-slate-400">
              এখনো জারা নিজে থেকে কোনো সেটিংস বা পারসোনা আপডেট করেনি। চ্যাট বা ভয়েস কমান্ড দিলে এখানে লগ দেখা যাবে।
            </p>
          ) : (
            <div className="mt-4 max-h-64 space-y-2 overflow-y-auto pr-1">
              {selfUpdates.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/80 px-3.5 py-2.5 text-xs dark:border-white/10 dark:bg-[#090B10]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[10px] uppercase text-cyan-700 dark:text-cyan-300">
                        {item.category}
                      </span>
                      <span className="font-semibold text-slate-800 dark:text-slate-100">
                        {item.summary}
                      </span>
                    </div>
                    {(item.previousValue || item.newValue) && (
                      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        {item.previousValue ? `${item.previousValue} → ` : ''}
                        {item.newValue || ''}
                      </p>
                    )}
                  </div>
                  <div className="text-right text-[10px] text-slate-400">
                    <div>{item.requestedBy}</div>
                    <div>{new Date(item.createdAt).toLocaleString()}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Backend Engine & Data */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-white/10 dark:bg-[#10141F]">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Engine &amp; Workspace Data
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Built-in Gemini Engine:{' '}
            <span
              className={
                geminiConfigured
                  ? 'font-medium text-emerald-600 dark:text-emerald-400'
                  : 'font-medium text-amber-600 dark:text-amber-400'
              }
            >
              {geminiConfigured ? 'Connected via Server Secret' : 'Waiting for a Gemini key (add it under API Keys)'}
            </span>
          </p>

          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={onExportWorkspace}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/[0.05] whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export Workspace JSON</span>
            </button>
            <button
              type="button"
              onClick={() => void onResetWorkspace()}
              className="inline-flex items-center gap-2 rounded-lg border border-rose-200 px-4 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:border-rose-500/30 dark:text-rose-400 dark:hover:bg-rose-500/10 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Demo Data</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

