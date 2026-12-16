import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Clapperboard,
  Crown,
  Loader2,
  Pause,
  Play,
  Plus,
  Send,
  Share2,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { AgentProfile, ThinkingMode, ToolActionLog, VoiceName } from '../types';

export interface DelegationOutcome {
  agent: AgentProfile;
  reply: string;
  threadId?: string;
  toolActions?: ToolActionLog[];
}

interface AgentHubProps {
  agents: AgentProfile[];
  onStartAgentChat: (agentId: string) => void;
  onOpenYtStudio: (projectId?: string) => void;
  onOpenSocialHub: () => void;
  onOpenConference: () => void;
  onToggleAgentEnabled: (id: string, enabled: boolean) => Promise<void>;
  onDelegateTask: (agentId: string, task: string) => Promise<DelegationOutcome | null>;
  onCreateAgent: (agent: {
    name: string;
    role: string;
    description: string;
    systemPrompt: string;
    defaultSearch: boolean;
    defaultThinking: ThinkingMode;
    voiceName: VoiceName;
    toolkits?: string[];
  }) => Promise<void>;
  onDeleteAgent: (id: string) => Promise<void>;
}

export default function AgentHub({
  agents,
  onStartAgentChat,
  onOpenYtStudio,
  onOpenSocialHub,
  onOpenConference,
  onToggleAgentEnabled,
  onDelegateTask,
  onCreateAgent,
  onDeleteAgent,
}: AgentHubProps) {
  const [showBuilder, setShowBuilder] = useState(false);
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [description, setDescription] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [defaultSearch, setDefaultSearch] = useState(true);
  const [defaultThinking, setDefaultThinking] = useState<ThinkingMode>('high');
  const [saving, setSaving] = useState(false);
  const [useYoutube, setUseYoutube] = useState(false);
  const [useYtStudio, setUseYtStudio] = useState(false);
  const [useSocialMedia, setUseSocialMedia] = useState(false);

  const specialists = useMemo(
    () => agents.filter((a) => a.id !== 'zara-core'),
    [agents],
  );
  const [delegateTargetId, setDelegateTargetId] = useState<string>('yt-agent');
  const [delegatePrompt, setDelegatePrompt] = useState('');
  const [delegating, setDelegating] = useState(false);
  const [togglingId, setTogglingId] = useState<string>('');
  const [lastOutcome, setLastOutcome] = useState<DelegationOutcome | null>(null);

  const resolvedTargetId = useMemo(() => {
    if (specialists.some((a) => a.id === delegateTargetId)) return delegateTargetId;
    return specialists[0]?.id || agents[0]?.id || 'zara-core';
  }, [agents, delegateTargetId, specialists]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || (!systemPrompt.trim() && !useYoutube && !useYtStudio && !useSocialMedia) || saving) return;
    setSaving(true);
    try {
      const toolkits: string[] = [];
      if (useYoutube) toolkits.push('youtube');
      if (useYtStudio) toolkits.push('yt_studio');
      if (useSocialMedia) toolkits.push('social_media');
      await onCreateAgent({
        name: name.trim(),
        role: role.trim() || 'Custom Specialist',
        description: description.trim() || 'Custom configured AI assistant persona.',
        systemPrompt: systemPrompt.trim(),
        defaultSearch,
        defaultThinking,
        voiceName: 'Aoede',
        toolkits,
      });
      setUseYoutube(false);
      setUseYtStudio(false);
      setUseSocialMedia(false);
      setName('');
      setRole('');
      setDescription('');
      setSystemPrompt('');
      setShowBuilder(false);
    } finally {
      setSaving(false);
    }
  };

  const handleDelegate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!delegatePrompt.trim() || delegating) return;
    setDelegating(true);
    try {
      const result = await onDelegateTask(resolvedTargetId, delegatePrompt.trim());
      if (result) {
        setLastOutcome(result);
        setDelegatePrompt('');
      }
    } finally {
      setDelegating(false);
    }
  };

  const handleToggle = async (agent: AgentProfile) => {
    if (agent.id === 'zara-core' || togglingId) return;
    setTogglingId(agent.id);
    try {
      const currentlyEnabled = agent.enabled !== false;
      await onToggleAgentEnabled(agent.id, !currentlyEnabled);
    } finally {
      setTogglingId('');
    }
  };

  const enabledCount = agents.filter((a) => a.enabled !== false).length;

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
            ZARA Master Orchestrator &amp; Agents
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            ZARA commands {enabledCount}/{agents.length} active agents, delegates specialist tasks,
            and runs the full 5-stage YT Agent pipeline.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenConference}
            className="inline-flex items-center gap-2 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-4 py-2 text-sm font-medium text-cyan-700 transition-colors hover:bg-cyan-500/20 dark:text-cyan-200 whitespace-nowrap shrink-0"
          >
            <Users className="h-4 w-4" />
            <span>Open Conference</span>
          </button>
          <button
            type="button"
            onClick={onOpenSocialHub}
            className="inline-flex items-center gap-2 rounded-lg border border-blue-500/40 bg-blue-500/10 px-4 py-2 text-sm font-medium text-blue-700 transition-colors hover:bg-blue-500/20 dark:text-blue-200 whitespace-nowrap shrink-0"
          >
            <Share2 className="h-4 w-4" />
            <span>Open Social Hub</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenYtStudio()}
            className="inline-flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-sm font-medium text-rose-700 transition-colors hover:bg-rose-500/20 dark:text-rose-200 whitespace-nowrap shrink-0"
          >
            <Clapperboard className="h-4 w-4" />
            <span>Open YT Studio</span>
          </button>
          <button
            type="button"
            onClick={() => setShowBuilder((prev) => !prev)}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-500 whitespace-nowrap shrink-0"
          >
            {showBuilder ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            <span>{showBuilder ? 'Close Builder' : 'New Custom Agent'}</span>
          </button>
        </div>
      </div>

      {/* ZARA Master Orchestrator Delegation Panel */}
      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 dark:border-cyan-500/25 dark:bg-[#0D1320]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Crown className="h-4 w-4 text-cyan-500 dark:text-cyan-400" />
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              ZARA Master Delegation Console
            </h2>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            জারাকে বলুন কোন এজেন্ট দিয়ে কী কাজ করাতে হবে
          </span>
        </div>

        <form onSubmit={handleDelegate} className="mt-3.5 flex flex-col gap-3 sm:flex-row">
          <select
            value={resolvedTargetId}
            onChange={(e) => setDelegateTargetId(e.target.value)}
            aria-label="Target specialist agent"
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-white/10 dark:bg-[#080C15] dark:text-white sm:w-56"
          >
            {specialists.map((ag) => (
              <option key={ag.id} value={ag.id} disabled={ag.enabled === false}>
                {ag.name} {ag.enabled === false ? '(Paused)' : ''}
              </option>
            ))}
          </select>

          <input
            type="text"
            value={delegatePrompt}
            onChange={(e) => setDelegatePrompt(e.target.value)}
            placeholder="e.g., AI ও রোবোটিক্স নিয়ে ১ মিনিটের বাংলা ইউটিউব ভিডিও প্ল্যান ও স্ক্রিপ্ট বানাও..."
            className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-cyan-500 focus:outline-none dark:border-white/10 dark:bg-[#080C15] dark:text-white"
          />

          <button
            type="submit"
            disabled={delegating || !delegatePrompt.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-cyan-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-cyan-500 disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            {delegating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            <span>{delegating ? 'Dispatching…' : 'Dispatch via ZARA'}</span>
          </button>
        </form>

        {lastOutcome && (
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-white/10 dark:bg-[#080C15]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-cyan-600 dark:text-cyan-300">
                Delegated to {lastOutcome.agent.name} ({lastOutcome.agent.role})
              </p>
              <div className="flex items-center gap-3">
                {(lastOutcome.agent.id === 'yt-agent' ||
                  lastOutcome.agent.toolkits?.includes('yt_studio')) && (
                  <button
                    type="button"
                    onClick={() => {
                      const ytAct = (lastOutcome.toolActions || []).find(
                        (t) =>
                          t.data &&
                          typeof t.data === 'object' &&
                          typeof (t.data as { projectId?: unknown }).projectId === 'string',
                      );
                      const pid = ytAct
                        ? String((ytAct.data as { projectId: string }).projectId)
                        : undefined;
                      onOpenYtStudio(pid);
                    }}
                    className="text-xs font-medium text-rose-600 hover:underline dark:text-rose-300 whitespace-nowrap"
                  >
                    Open in YT Studio
                  </button>
                )}
                {(lastOutcome.agent.id === 'social-agent' ||
                  lastOutcome.agent.toolkits?.includes('social_media')) && (
                  <button
                    type="button"
                    onClick={onOpenSocialHub}
                    className="text-xs font-medium text-cyan-600 hover:underline dark:text-cyan-300 whitespace-nowrap"
                  >
                    Open Social Hub
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onStartAgentChat(lastOutcome.agent.id)}
                  className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-300 whitespace-nowrap"
                >
                  Open Agent Chat
                </button>
              </div>
            </div>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-700 dark:text-slate-200">
              {lastOutcome.reply}
            </p>
          </div>
        )}
      </section>

      {showBuilder && (
        <form
          onSubmit={handleSubmit}
          className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 dark:border-white/10 dark:bg-[#10141F]"
        >
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Create Custom Agent
          </h2>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Agent Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Business Strategist"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Role Title
              </label>
              <input
                type="text"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                placeholder="e.g., Startup Advisor"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
              />
            </div>
          </div>

          <div className="mt-4">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              Short Description
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What does this specialist help with?"
              className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
            />
          </div>

          <div className="mt-4">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              System Instructions
            </label>
            <textarea
              rows={3}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              placeholder="Define tone, expertise, constraints, and preferred output format..."
              className="mt-1 w-full resize-none rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
            />
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={defaultSearch}
                  onChange={(e) => setDefaultSearch(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                <span>Enable Web Search by default</span>
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={useYoutube}
                  onChange={(e) => setUseYoutube(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                <span>YouTube Research toolkit</span>
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={useYtStudio}
                  onChange={(e) => setUseYtStudio(e.target.checked)}
                  className="rounded border-slate-300 text-rose-600"
                />
                <span>YT Creator Studio (Story, Scenes, Video+Voice, SEO, Upload)</span>
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={useSocialMedia}
                  onChange={(e) => setUseSocialMedia(e.target.checked)}
                  className="rounded border-slate-300 text-cyan-600"
                />
                <span>Social Media Hub (Multi-Account Connect &amp; Publish)</span>
              </label>

              <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <span>Reasoning:</span>
                <select
                  value={defaultThinking}
                  onChange={(e) => setDefaultThinking(e.target.value as ThinkingMode)}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs dark:border-white/10 dark:bg-[#090B10]"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="xhigh">Deep</option>
                </select>
              </div>
            </div>

            <button
              type="submit"
              disabled={!name.trim() || (!systemPrompt.trim() && !useYoutube && !useYtStudio && !useSocialMedia) || saving}
              className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              Save Agent
            </button>
          </div>
        </form>
      )}

      <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-2">
        {agents.map((agent) => {
          const isMaster = agent.id === 'zara-core';
          const isEnabled = agent.enabled !== false;
          const isYtAgent =
            agent.id === 'yt-agent' || Boolean(agent.toolkits?.includes('yt_studio'));
          const isSocialAgent =
            agent.id === 'social-agent' || Boolean(agent.toolkits?.includes('social_media'));

          return (
            <article
              key={agent.id}
              className={`flex flex-col justify-between rounded-2xl border p-6 transition-opacity ${
                isMaster
                  ? 'border-cyan-500/40 bg-white dark:bg-[#0F1728]'
                  : isYtAgent
                    ? 'border-rose-500/35 bg-white dark:bg-[#14101A]'
                    : isSocialAgent
                      ? 'border-blue-500/35 bg-white dark:bg-[#0F1422]'
                      : 'border-slate-200 bg-white dark:border-white/10 dark:bg-[#10141F]'
              } ${!isEnabled ? 'opacity-65' : ''}`}
            >
              <div>
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div
                      className={`h-14 w-14 shrink-0 overflow-hidden rounded-xl ${
                        isYtAgent
                          ? 'bg-rose-950'
                          : isSocialAgent
                            ? 'bg-blue-950'
                            : 'bg-slate-900'
                      }`}
                    >
                      {agent.emblem ? (
                        <img
                          src={agent.emblem}
                          alt={agent.name}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div
                          className={`flex h-full w-full items-center justify-center font-display text-lg font-semibold ${
                            isYtAgent
                              ? 'text-rose-400'
                              : isSocialAgent
                                ? 'text-cyan-400'
                                : 'text-blue-400'
                          }`}
                        >
                          {agent.name.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                    </div>
                    <div>
                      <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                        {agent.name}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {agent.role} ·{' '}
                        {agent.defaultThinking === 'xhigh'
                          ? 'Deep reasoning'
                          : `${agent.defaultThinking} reasoning`}
                        {agent.defaultSearch ? ' · Web Search' : ''}
                        {agent.toolkits?.includes('youtube') ? ' · YouTube' : ''}
                        {agent.toolkits?.includes('yt_studio') ? ' · YT Studio' : ''}
                        {agent.toolkits?.includes('social_media') ? ' · Social Hub' : ''}
                        {agent.toolkits?.includes('pc_control') ? ' · PC Control' : ''}
                        {!isEnabled ? ' · Paused' : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isMaster ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-cyan-600 dark:text-cyan-300">
                        <Crown className="h-3.5 w-3.5" />
                        <span>Master</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleToggle(agent)}
                        disabled={togglingId === agent.id}
                        title={
                          isEnabled
                            ? 'Pause this agent under ZARA control'
                            : 'Activate this agent under ZARA control'
                        }
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          isEnabled
                            ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300'
                            : 'border-slate-300 bg-slate-100 text-slate-600 hover:bg-slate-200 dark:border-white/15 dark:bg-white/5 dark:text-slate-300'
                        }`}
                      >
                        {isEnabled ? (
                          <>
                            <Pause className="h-3 w-3" />
                            <span>Active</span>
                          </>
                        ) : (
                          <>
                            <Play className="h-3 w-3" />
                            <span>Paused</span>
                          </>
                        )}
                      </button>
                    )}

                    {agent.isCustom && (
                      <button
                        type="button"
                        onClick={() => void onDeleteAgent(agent.id)}
                        title="Delete custom agent"
                        className="rounded-lg p-2 text-slate-400 hover:text-rose-500"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                <p className="mt-4 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  {agent.description}
                </p>
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-white/[0.06]">
                {isYtAgent && (
                  <button
                    type="button"
                    disabled={!isEnabled}
                    onClick={() => onOpenYtStudio()}
                    className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-rose-500 disabled:opacity-40 whitespace-nowrap shrink-0"
                  >
                    <Clapperboard className="h-3.5 w-3.5" />
                    <span>Open YT Studio</span>
                  </button>
                )}

                {isSocialAgent && (
                  <button
                    type="button"
                    disabled={!isEnabled}
                    onClick={onOpenSocialHub}
                    className="inline-flex items-center gap-2 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-cyan-500 disabled:opacity-40 whitespace-nowrap shrink-0"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    <span>Open Social Hub</span>
                  </button>
                )}

                {isMaster && (
                  <button
                    type="button"
                    onClick={onOpenConference}
                    className="inline-flex items-center gap-2 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3.5 py-2 text-xs font-medium text-cyan-700 transition-colors hover:bg-cyan-500/20 dark:text-cyan-200 whitespace-nowrap shrink-0"
                  >
                    <Users className="h-3.5 w-3.5" />
                    <span>Call Conference</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={!isEnabled}
                  onClick={() => onStartAgentChat(agent.id)}
                  className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-40 dark:bg-blue-600 dark:hover:bg-blue-500 whitespace-nowrap shrink-0"
                >
                  <span>Start Session</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
