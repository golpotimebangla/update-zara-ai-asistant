import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Crown,
  Loader2,
  Mic,
  MicOff,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Send,
  Share2,
  Square,
  UserCheck,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { authFetch } from '../security/session';
import { useGeminiVoiceInput } from '../hooks/useGeminiVoiceInput';
import { speakWithBrowserVoice } from '../utils/bengaliSpeech';
import type {
  AgentProfile,
  BrainProviderId,
  ConferenceSession,
  ConferenceTurn,
  LanguageMode,
  NavTab,
  SocialPost,
  VoiceName,
  WorkspaceTask,
  YtProject,
} from '../types';

interface ConferenceRoomProps {
  agents: AgentProfile[];
  conferences: ConferenceSession[];
  activeConferenceId: string | null;
  languageMode: LanguageMode;
  primaryBrain: BrainProviderId;
  defaultVoice: VoiceName;
  onSelectConference: (id: string | null) => void;
  onConferencesChange: (conferences: ConferenceSession[]) => void;
  onToggleAgentEnabled: (id: string, enabled: boolean) => Promise<void>;
  onSyncTasks?: (tasks: WorkspaceTask[]) => void;
  onSyncYtProjects?: (projects: YtProject[]) => void;
  onSyncSocialPosts?: (posts: SocialPost[]) => void;
  onNavigate?: (tab: NavTab) => void;
  onNotify: (msg: string) => void;
}

export default function ConferenceRoom({
  agents,
  conferences,
  activeConferenceId,
  languageMode,
  primaryBrain,
  defaultVoice,
  onSelectConference,
  onConferencesChange,
  onToggleAgentEnabled,
  onSyncTasks,
  onSyncYtProjects,
  onSyncSocialPosts,
  onNavigate,
  onNotify,
}: ConferenceRoomProps) {
  const [confLang, setConfLang] = useState<'bn' | 'en'>(languageMode === 'en' ? 'en' : 'bn');
  const [newTopic, setNewTopic] = useState('');
  const [showNewTopic, setShowNewTopic] = useState(false);
  const [opening, setOpening] = useState(false);
  const [rollingCall, setRollingCall] = useState(false);
  const [sendingTurn, setSendingTurn] = useState(false);
  const [addingAll, setAddingAll] = useState(false);
  const [assigning, setAssigning] = useState(false);

  const [messageInput, setMessageInput] = useState('');
  const [targetAgentIds, setTargetAgentIds] = useState<string[]>([]);
  const [expandedWorkIds, setExpandedWorkIds] = useState<Record<string, boolean>>({});

  // Task Assignment form state
  const specialists = useMemo(
    () => agents.filter((a) => a.id !== 'zara-core'),
    [agents],
  );
  const [assignAgentId, setAssignAgentId] = useState<string>('');
  const [assignTitle, setAssignTitle] = useState('');
  const [assignDetails, setAssignDetails] = useState('');
  const [runImmediately, setRunImmediately] = useState(true);

  // Voice readout queue
  const [voiceAutoRead, setVoiceAutoRead] = useState(true);
  const [speakingTurnId, setSpeakingTurnId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const browserCancelRef = useRef<(() => void) | null>(null);
  const speechQueueRef = useRef<ConferenceTurn[]>([]);
  const processingQueueRef = useRef(false);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  const activeSession = useMemo(() => {
    if (activeConferenceId) {
      const found = conferences.find((c) => c.id === activeConferenceId);
      if (found) return found;
    }
    return conferences.find((c) => c.status === 'active') || conferences[0] || null;
  }, [activeConferenceId, conferences]);

  const resolvedAssignAgentId = useMemo(() => {
    const activeSpecialists = specialists.filter((a) => a.enabled !== false);
    if (activeSpecialists.some((a) => a.id === assignAgentId)) return assignAgentId;
    return activeSpecialists[0]?.id || specialists[0]?.id || '';
  }, [assignAgentId, specialists]);

  const bossAgent = useMemo(
    () => agents.find((a) => a.id === 'zara-core') || agents[0],
    [agents],
  );

  const stopAllSpeech = useCallback(() => {
    speechQueueRef.current = [];
    processingQueueRef.current = false;
    if (audioRef.current) {
      try {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      } catch {
        // Ignore pause error
      }
      audioRef.current = null;
    }
    browserCancelRef.current?.();
    browserCancelRef.current = null;
    setSpeakingTurnId(null);
  }, []);

  useEffect(() => () => stopAllSpeech(), [stopAllSpeech]);

  const playSingleTurn = useCallback(
    (turn: ConferenceTurn): Promise<void> => {
      return new Promise((resolve) => {
        setSpeakingTurnId(turn.id);
        const fallbackBrowser = () => {
          browserCancelRef.current = speakWithBrowserVoice({
            text: turn.content,
            languageMode: confLang,
            onEnd: () => {
              browserCancelRef.current = null;
              setSpeakingTurnId((prev) => (prev === turn.id ? null : prev));
              resolve();
            },
            onError: () => {
              browserCancelRef.current = null;
              setSpeakingTurnId((prev) => (prev === turn.id ? null : prev));
              resolve();
            },
          });
        };

        authFetch('/api/voice/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: turn.content.slice(0, 800),
            voiceName: turn.voiceName || defaultVoice,
          }),
        })
          .then((res) => (res.ok ? res.json() : Promise.reject(new Error('TTS unavailable'))))
          .then((data: { audioBase64?: string; mimeType?: string }) => {
            if (!data.audioBase64) {
              fallbackBrowser();
              return;
            }
            const audio = new Audio(
              `data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`,
            );
            audioRef.current = audio;
            audio.onended = () => {
              audioRef.current = null;
              setSpeakingTurnId((prev) => (prev === turn.id ? null : prev));
              resolve();
            };
            audio.onerror = () => {
              audioRef.current = null;
              fallbackBrowser();
            };
            audio.play().catch(() => {
              audioRef.current = null;
              fallbackBrowser();
            });
          })
          .catch(() => {
            fallbackBrowser();
          });
      });
    },
    [confLang, defaultVoice],
  );

  const enqueueTurnsForSpeech = useCallback(
    async (turns: ConferenceTurn[]) => {
      if (!voiceAutoRead || turns.length === 0) return;
      const speakable = turns.filter((t) => t.speakerType !== 'user' && t.content.trim());
      if (speakable.length === 0) return;
      speechQueueRef.current.push(...speakable);
      if (processingQueueRef.current) return;
      processingQueueRef.current = true;
      try {
        while (speechQueueRef.current.length > 0) {
          const next = speechQueueRef.current.shift()!;
          await playSingleTurn(next);
        }
      } finally {
        processingQueueRef.current = false;
      }
    },
    [playSingleTurn, voiceAutoRead],
  );

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeSession?.turns.length]);

  const handleOpenNewConference = async (customTopic?: string) => {
    if (opening) return;
    setOpening(true);
    try {
      const topic = (customTopic ?? newTopic).trim() || 'All-Agent Sync, Work Briefings & New Tasks';
      const res = await authFetch('/api/conference/open', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic,
          runRollCall: true,
          language: confLang,
          preferredBrain: primaryBrain,
        }),
      });
      const data = (await res.json()) as {
        session?: ConferenceSession;
        conferences?: ConferenceSession[];
        error?: string;
      };
      if (!res.ok || !data.session) throw new Error(data.error || 'Could not open conference.');
      if (Array.isArray(data.conferences)) onConferencesChange(data.conferences);
      onSelectConference(data.session.id);
      setNewTopic('');
      setShowNewTopic(false);
      onNotify(`কনফারেন্স শুরু হয়েছে: ${data.session.participantAgentIds.length} জন এজেন্ট যুক্ত!`);
      void enqueueTurnsForSpeech(data.session.turns);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Conference start failed.');
    } finally {
      setOpening(false);
    }
  };

  const handleAddAllAgents = async () => {
    if (!activeSession || addingAll) return;
    setAddingAll(true);
    try {
      const res = await authFetch(`/api/conference/${encodeURIComponent(activeSession.id)}/add-all`, {
        method: 'POST',
      });
      const data = (await res.json()) as {
        session?: ConferenceSession;
        conferences?: ConferenceSession[];
        error?: string;
      };
      if (!res.ok || !data.session) throw new Error(data.error || 'Failed to add all agents.');
      if (Array.isArray(data.conferences)) onConferencesChange(data.conferences);
      onNotify(`সকল সক্রিয় এজেন্ট (${data.session.participantAgentIds.length}) কনফারেন্সে যুক্ত হয়েছে।`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not add all agents.');
    } finally {
      setAddingAll(false);
    }
  };

  const handleToggleParticipant = async (agentId: string, present: boolean) => {
    if (!activeSession) return;
    try {
      const res = await authFetch(
        `/api/conference/${encodeURIComponent(activeSession.id)}/participant`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ agentId, present }),
        },
      );
      const data = (await res.json()) as { conferences?: ConferenceSession[]; error?: string };
      if (!res.ok) throw new Error(data.error || 'Participant update failed.');
      if (Array.isArray(data.conferences)) onConferencesChange(data.conferences);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update participant.');
    }
  };

  const handleRunRollCall = async () => {
    if (!activeSession || rollingCall) return;
    setRollingCall(true);
    try {
      const res = await authFetch(
        `/api/conference/${encodeURIComponent(activeSession.id)}/roll-call`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            language: confLang,
            preferredBrain: primaryBrain,
          }),
        },
      );
      const data = (await res.json()) as {
        session?: ConferenceSession;
        conferences?: ConferenceSession[];
        error?: string;
      };
      if (!res.ok || !data.session) throw new Error(data.error || 'Roll call failed.');
      const prevCount = activeSession.turns.length;
      if (Array.isArray(data.conferences)) onConferencesChange(data.conferences);
      const freshTurns = data.session.turns.slice(prevCount);
      onNotify('সব এজেন্ট তাদের কাজের বিবরণ দিয়েছে।');
      void enqueueTurnsForSpeech(freshTurns);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Roll call failed.');
    } finally {
      setRollingCall(false);
    }
  };

  const submitUserTurn = useCallback(
    async (rawText: string) => {
      if (!activeSession || !rawText.trim() || sendingTurn) return;
      setSendingTurn(true);
      try {
        const res = await authFetch(
          `/api/conference/${encodeURIComponent(activeSession.id)}/turn`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              content: rawText.trim(),
              targetAgentIds: targetAgentIds.length > 0 ? targetAgentIds : undefined,
              language: confLang,
              preferredBrain: primaryBrain,
            }),
          },
        );
        const data = (await res.json()) as {
          session?: ConferenceSession;
          newTurns?: ConferenceTurn[];
          conferences?: ConferenceSession[];
          error?: string;
        };
        if (!res.ok) throw new Error(data.error || 'Failed to send message.');
        if (Array.isArray(data.conferences)) onConferencesChange(data.conferences);
        setMessageInput('');
        if (Array.isArray(data.newTurns)) {
          void enqueueTurnsForSpeech(data.newTurns);
        }
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Could not send conference message.');
      } finally {
        setSendingTurn(false);
      }
    },
    [
      activeSession,
      confLang,
      enqueueTurnsForSpeech,
      onConferencesChange,
      onNotify,
      primaryBrain,
      sendingTurn,
      targetAgentIds,
    ],
  );

  const geminiVoice = useGeminiVoiceInput({
    languageMode: confLang,
    onTranscriptReady: async (text, autoSend) => {
      if (autoSend && activeSession) {
        await submitUserTurn(text);
      } else {
        setMessageInput((prev) => (prev ? `${prev} ${text}` : text));
      }
    },
    onError: (msg) => onNotify(msg),
  });

  const handleAssignTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession || !resolvedAssignAgentId || !assignTitle.trim() || assigning) return;
    setAssigning(true);
    try {
      const res = await authFetch(
        `/api/conference/${encodeURIComponent(activeSession.id)}/assign`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            agentId: resolvedAssignAgentId,
            taskTitle: assignTitle.trim(),
            details: assignDetails.trim() || assignTitle.trim(),
            runImmediately,
            language: confLang,
            preferredBrain: primaryBrain,
          }),
        },
      );
      const data = (await res.json()) as {
        conferences?: ConferenceSession[];
        newTurns?: ConferenceTurn[];
        tasks?: WorkspaceTask[];
        ytProjects?: YtProject[];
        socialPosts?: SocialPost[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Task assignment failed.');
      if (Array.isArray(data.conferences)) onConferencesChange(data.conferences);
      if (Array.isArray(data.tasks)) onSyncTasks?.(data.tasks);
      if (Array.isArray(data.ytProjects)) onSyncYtProjects?.(data.ytProjects);
      if (Array.isArray(data.socialPosts)) onSyncSocialPosts?.(data.socialPosts);
      setAssignTitle('');
      setAssignDetails('');
      onNotify('নতুন কাজ কনফারেন্স থেকে অ্যাসাইন করা হয়েছে!');
      if (Array.isArray(data.newTurns)) {
        void enqueueTurnsForSpeech(data.newTurns);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Assignment failed.');
    } finally {
      setAssigning(false);
    }
  };

  const handleEndSession = async () => {
    if (!activeSession) return;
    stopAllSpeech();
    try {
      const res = await authFetch(
        `/api/conference/${encodeURIComponent(activeSession.id)}/end`,
        { method: 'POST' },
      );
      const data = (await res.json()) as { conferences?: ConferenceSession[] };
      if (Array.isArray(data.conferences)) onConferencesChange(data.conferences);
      onNotify('কনফারেন্স সেশন সমাপ্ত হয়েছে।');
    } catch {
      onNotify('Could not end conference session.');
    }
  };

  const toggleTargetAgent = (id: string) => {
    setTargetAgentIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const participantSet = useMemo(
    () => new Set(activeSession?.participantAgentIds || []),
    [activeSession?.participantAgentIds],
  );

  return (
    <div className="mx-auto max-w-[1400px] px-4 py-5 sm:px-6">
      {/* Header & Meeting Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-cyan-500/25 dark:bg-[#0D1320]">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <Users className="h-5 w-5 text-cyan-500" />
            <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
              Multi-Agent Live Conference Room
            </h1>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Boss ZARA chairs the briefing — talk to all agents together, inspect live work reports, and assign new tasks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {conferences.length > 0 && (
            <select
              value={activeSession?.id || ''}
              onChange={(e) => {
                stopAllSpeech();
                onSelectConference(e.target.value || null);
              }}
              aria-label="Conference sessions"
              className="max-w-[220px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-white/10 dark:bg-[#080C15] dark:text-white"
            >
              {conferences.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title} ({c.status === 'ended' ? 'Ended' : 'Live'})
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => setShowNewTopic((p) => !p)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Conference</span>
          </button>

          {activeSession && (
            <>
              <button
                type="button"
                disabled={addingAll}
                onClick={() => void handleAddAllAgents()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-white/15 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10 whitespace-nowrap shrink-0"
              >
                {addingAll ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserPlus className="h-3.5 w-3.5" />}
                <span>Add All Agents</span>
              </button>

              <button
                type="button"
                disabled={rollingCall}
                onClick={() => void handleRunRollCall()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-500/10 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-500/20 disabled:opacity-50 dark:text-blue-200 whitespace-nowrap shrink-0"
              >
                {rollingCall ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                <span>Work Briefings</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (voiceAutoRead) stopAllSpeech();
                  setVoiceAutoRead((v) => !v);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                  voiceAutoRead
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-400'
                }`}
              >
                {voiceAutoRead ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                <span>{voiceAutoRead ? 'Voice On' : 'Voice Off'}</span>
              </button>

              <button
                type="button"
                onClick={() => setConfLang((l) => (l === 'bn' ? 'en' : 'bn'))}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:border-white/10 dark:bg-white/5 dark:text-slate-200 whitespace-nowrap shrink-0"
              >
                {confLang === 'bn' ? 'বাংলা' : 'EN'}
              </button>

              {activeSession.status === 'active' && (
                <button
                  type="button"
                  onClick={() => void handleEndSession()}
                  className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-500/20 dark:text-rose-300 whitespace-nowrap shrink-0"
                >
                  End Session
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {showNewTopic && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleOpenNewConference();
          }}
          className="mt-3 flex flex-col gap-2 rounded-xl border border-cyan-500/30 bg-white p-3.5 dark:bg-[#0D1320] sm:flex-row"
        >
          <input
            type="text"
            value={newTopic}
            onChange={(e) => setNewTopic(e.target.value)}
            placeholder="কনফারেন্সের আলোচনার বিষয় লিখুন (যেমন: আজকের ভিডিও ও সোশ্যাল ক্যাম্পেইন প্ল্যান)..."
            className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-white/10 dark:bg-[#080C15] dark:text-white"
          />
          <button
            type="submit"
            disabled={opening}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {opening ? <Loader2 className="h-4 w-4 animate-spin" /> : <Users className="h-4 w-4" />}
            <span>Start All-Agent Meeting</span>
          </button>
        </form>
      )}

      {!activeSession ? (
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-8 text-center dark:border-white/10 dark:bg-[#10141F]">
          <Crown className="mx-auto h-10 w-10 text-cyan-500" />
          <h2 className="mt-3 font-display text-lg font-semibold text-slate-900 dark:text-white">
            Start a Live Conference with ZARA &amp; All Agents
          </h2>
          <p className="mx-auto mt-1.5 max-w-lg text-sm text-slate-500 dark:text-slate-400">
            ZARA বস হিসেবে সব স্পেশালিস্ট এজেন্ট (YT Agent, Social Agent, Code Architect, Deep Researcher, Creative Studio)-কে মিটিংয়ে যুক্ত করবে এবং প্রত্যেকে নিজের কাজের রিপোর্ট দেবে।
          </p>
          <div className="mx-auto mt-5 flex max-w-md flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={newTopic}
              onChange={(e) => setNewTopic(e.target.value)}
              placeholder="Meeting topic (optional)..."
              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-white/10 dark:bg-[#080C15] dark:text-white"
            />
            <button
              type="button"
              disabled={opening}
              onClick={() => void handleOpenNewConference()}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-cyan-600 px-5 py-2 text-sm font-semibold text-white hover:bg-cyan-500 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {opening ? <Loader2 className="h-4 w-4 animate-spin" /> : <Users className="h-4 w-4" />}
              <span>{opening ? 'Starting…' : 'Open Conference'}</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
          {/* LEFT RAIL: Boss ZARA + All Participant Agents */}
          <aside className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#10141F] lg:col-span-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 dark:border-white/10">
              <h2 className="font-display text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                Meeting Roster
              </h2>
              <span className="font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                {activeSession.participantAgentIds.length}/{agents.length}
              </span>
            </div>

            {/* Boss ZARA Seat */}
            {bossAgent && (
              <div
                className={`rounded-xl border p-3 ${
                  targetAgentIds.includes(bossAgent.id)
                    ? 'border-cyan-500 bg-cyan-500/10'
                    : 'border-cyan-500/35 bg-cyan-500/[0.04] dark:bg-[#0A1424]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Crown className="h-4 w-4 shrink-0 text-cyan-500" />
                      <span className="truncate font-display text-sm font-semibold text-slate-900 dark:text-white">
                        {bossAgent.name}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] font-medium text-cyan-700 dark:text-cyan-300">
                      Boss · Master Orchestrator
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleTargetAgent(bossAgent.id)}
                    className={`rounded-md border px-2 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 ${
                      targetAgentIds.includes(bossAgent.id)
                        ? 'border-cyan-500 bg-cyan-600 text-white'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-white/15 dark:bg-white/5 dark:text-slate-300'
                    }`}
                  >
                    {targetAgentIds.includes(bossAgent.id) ? 'Targeted' : '@Address'}
                  </button>
                </div>
              </div>
            )}

            {/* Specialist Agents */}
            <div className="max-h-[540px] space-y-2 overflow-y-auto pr-0.5">
              {specialists.map((agent) => {
                const inRoom = participantSet.has(agent.id);
                const enabled = agent.enabled !== false;
                const targeted = targetAgentIds.includes(agent.id);
                return (
                  <div
                    key={agent.id}
                    className={`rounded-xl border p-3 transition-opacity ${
                      targeted
                        ? 'border-blue-500 bg-blue-500/10'
                        : inRoom
                          ? 'border-slate-200 bg-slate-50/70 dark:border-white/10 dark:bg-[#0B0F19]'
                          : 'border-slate-200/70 bg-white/50 opacity-65 dark:border-white/[0.06] dark:bg-[#080B12]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                          {agent.name}
                        </p>
                        <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {agent.role}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleToggleParticipant(agent.id, !inRoom)}
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap shrink-0 ${
                          inRoom
                            ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                            : 'border-slate-200 text-slate-500 dark:border-white/15 dark:text-slate-400'
                        }`}
                      >
                        <UserCheck className="h-3 w-3" />
                        <span>{inRoom ? 'In Room' : 'Add'}</span>
                      </button>
                    </div>

                    <div className="mt-2.5 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => void onToggleAgentEnabled(agent.id, !enabled)}
                        title="Boss ZARA power control"
                        className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${
                          enabled
                            ? 'border-slate-200 bg-white text-slate-700 dark:border-white/10 dark:bg-white/5 dark:text-slate-300'
                            : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {enabled ? <Pause className="h-2.5 w-2.5" /> : <Play className="h-2.5 w-2.5" />}
                        <span>{enabled ? 'Active' : 'Paused'}</span>
                      </button>

                      {inRoom && enabled && (
                        <button
                          type="button"
                          onClick={() => toggleTargetAgent(agent.id)}
                          className={`rounded border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${
                            targeted
                              ? 'border-blue-500 bg-blue-600 text-white'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-white/10 dark:bg-white/5 dark:text-slate-300'
                          }`}
                        >
                          {targeted ? 'Targeted' : '@Talk'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </aside>

          {/* CENTER STAGE: Live Conference Transcript + Voice/Text Input */}
          <section className="flex flex-col rounded-2xl border border-slate-200 bg-white dark:border-white/10 dark:bg-[#10141F] lg:col-span-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 dark:border-white/10">
              <div className="min-w-0">
                <p className="truncate font-display text-sm font-semibold text-slate-900 dark:text-white">
                  {activeSession.title}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {activeSession.turns.length} conference message(s) ·{' '}
                  {activeSession.status === 'active' ? 'Live Session' : 'Ended'}
                </p>
              </div>
              {speakingTurnId && (
                <button
                  type="button"
                  onClick={stopAllSpeech}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-700 dark:text-rose-300 whitespace-nowrap shrink-0"
                >
                  <Square className="h-3 w-3" />
                  <span>Stop Voice</span>
                </button>
              )}
            </div>

            <div className="max-h-[540px] min-h-[380px] flex-1 space-y-3 overflow-y-auto p-4">
              {activeSession.turns.length === 0 ? (
                <div className="flex h-64 flex-col items-center justify-center text-center">
                  <Users className="h-8 w-8 text-slate-400" />
                  <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-200">
                    Conference room is open
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Click &ldquo;Work Briefings&rdquo; so Boss ZARA and all agents deliver their reports, or speak/type below.
                  </p>
                </div>
              ) : (
                activeSession.turns.map((turn) => {
                  const isUser = turn.speakerType === 'user';
                  const isBoss = turn.speakerType === 'boss';
                  const isSpeaking = speakingTurnId === turn.id;
                  const workOpen = Boolean(expandedWorkIds[turn.id]);

                  return (
                    <div
                      key={turn.id}
                      className={`rounded-xl border p-3.5 ${
                        isUser
                          ? 'ml-8 border-blue-500/30 bg-blue-500/[0.08] dark:bg-blue-500/10'
                          : isBoss
                            ? 'mr-6 border-cyan-500/35 bg-cyan-500/[0.06] dark:bg-cyan-950/20'
                            : 'mr-6 border-slate-200 bg-slate-50/80 dark:border-white/10 dark:bg-[#0B0F19]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          {isBoss && <Crown className="h-3.5 w-3.5 shrink-0 text-cyan-500" />}
                          <span className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                            {turn.speakerName}
                          </span>
                          <span className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                            · {turn.speakerRole}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {turn.workSummaryUsed && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedWorkIds((p) => ({ ...p, [turn.id]: !p[turn.id] }))
                              }
                              className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-cyan-600 dark:text-slate-400 dark:hover:text-cyan-300"
                            >
                              <span>Work Data</span>
                              {workOpen ? (
                                <ChevronUp className="h-3 w-3" />
                              ) : (
                                <ChevronDown className="h-3 w-3" />
                              )}
                            </button>
                          )}
                          {!isUser && (
                            <button
                              type="button"
                              onClick={() => {
                                if (isSpeaking) {
                                  stopAllSpeech();
                                } else {
                                  stopAllSpeech();
                                  void playSingleTurn(turn);
                                }
                              }}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-cyan-600 hover:underline dark:text-cyan-300"
                            >
                              <Volume2 className="h-3 w-3" />
                              <span>{isSpeaking ? 'Stop' : 'Listen'}</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {turn.assignedTaskTitle && (
                        <p className="mt-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                          Task Directive: {turn.assignedTaskTitle}
                        </p>
                      )}

                      <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-slate-800 dark:text-slate-100">
                        {turn.content}
                      </p>

                      {workOpen && turn.workSummaryUsed && (
                        <p className="mt-2 border-t border-slate-200 pt-2 font-mono text-[11px] text-slate-500 dark:border-white/10 dark:text-slate-400">
                          Live Work State: {turn.workSummaryUsed}
                        </p>
                      )}
                    </div>
                  );
                })
              )}
              <div ref={transcriptEndRef} />
            </div>

            {/* Voice & Text Composer */}
            <div className="border-t border-slate-100 p-3.5 dark:border-white/10">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span>
                  {targetAgentIds.length === 0
                    ? 'Speaking to: All agents in conference + Boss ZARA'
                    : `Targeted: ${targetAgentIds
                        .map((id) => agents.find((a) => a.id === id)?.name || id)
                        .join(', ')}`}
                </span>
                {targetAgentIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setTargetAgentIds([])}
                    className="text-cyan-600 hover:underline dark:text-cyan-300"
                  >
                    Address All
                  </button>
                )}
              </div>

              {geminiVoice.liveTranscript && (
                <p className="mb-2 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 text-xs text-cyan-800 dark:text-cyan-200">
                  Listening: {geminiVoice.liveTranscript}
                </p>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void submitUserTurn(messageInput);
                }}
                className="flex items-center gap-2"
              >
                <button
                  type="button"
                  onClick={() => geminiVoice.start(true)}
                  disabled={geminiVoice.isTranscribing || activeSession.status === 'ended'}
                  title={geminiVoice.isListening ? 'Stop and send voice' : 'Speak to conference'}
                  className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                    geminiVoice.isListening
                      ? 'border-cyan-400 bg-cyan-500 text-slate-950'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-white/10 dark:bg-[#080C15] dark:text-slate-300'
                  }`}
                >
                  {geminiVoice.isTranscribing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : geminiVoice.isListening ? (
                    <MicOff className="h-4 w-4" />
                  ) : (
                    <Mic className="h-4 w-4" />
                  )}
                </button>

                <input
                  type="text"
                  value={messageInput}
                  disabled={activeSession.status === 'ended'}
                  onChange={(e) => setMessageInput(e.target.value)}
                  placeholder="কনফারেন্সে কথা বলুন অথবা যেকোনো এজেন্টকে নির্দেশ দিন..."
                  className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-cyan-500 focus:outline-none dark:border-white/10 dark:bg-[#080C15] dark:text-white"
                />

                <button
                  type="submit"
                  disabled={sendingTurn || !messageInput.trim() || activeSession.status === 'ended'}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-cyan-600 px-4 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-45 whitespace-nowrap shrink-0"
                >
                  {sendingTurn ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  <span>Send</span>
                </button>
              </form>
            </div>
          </section>

          {/* RIGHT RAIL: Assign New Work + Meeting Task Log */}
          <aside className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#10141F] lg:col-span-3">
            <div>
              <h2 className="font-display text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                Assign New Work
              </h2>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Boss ZARA routes the task to the chosen agent and records it on the workspace board.
              </p>

              <form onSubmit={handleAssignTask} className="mt-3 space-y-2.5">
                <select
                  value={resolvedAssignAgentId}
                  onChange={(e) => setAssignAgentId(e.target.value)}
                  aria-label="Assign to agent"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-white/10 dark:bg-[#080C15] dark:text-white"
                >
                  {specialists.map((ag) => (
                    <option key={ag.id} value={ag.id} disabled={ag.enabled === false}>
                      {ag.name} {ag.enabled === false ? '(Paused)' : ''}
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  value={assignTitle}
                  onChange={(e) => setAssignTitle(e.target.value)}
                  placeholder="নতুন কাজের শিরোনাম..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-white/10 dark:bg-[#080C15] dark:text-white"
                />

                <textarea
                  rows={2}
                  value={assignDetails}
                  onChange={(e) => setAssignDetails(e.target.value)}
                  placeholder="বিস্তারিত নির্দেশনা (ঐচ্ছিক)..."
                  className="w-full resize-none rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-white/10 dark:bg-[#080C15] dark:text-white"
                />

                <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={runImmediately}
                    onChange={(e) => setRunImmediately(e.target.checked)}
                    className="rounded border-slate-300 text-cyan-600"
                  />
                  <span>Run immediately during conference</span>
                </label>

                <button
                  type="submit"
                  disabled={assigning || !assignTitle.trim() || !resolvedAssignAgentId || activeSession.status === 'ended'}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-45"
                >
                  {assigning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                  <span>{assigning ? 'Dispatching…' : 'Assign Task'}</span>
                </button>
              </form>
            </div>

            <div className="border-t border-slate-100 pt-3 dark:border-white/10">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Assigned in Meeting
                </h3>
                <span className="font-mono text-xs text-slate-400 tabular-nums">
                  {activeSession.assignments.length}
                </span>
              </div>

              <div className="mt-2.5 max-h-[260px] space-y-2 overflow-y-auto">
                {activeSession.assignments.length === 0 ? (
                  <p className="text-xs text-slate-400">No tasks assigned yet in this session.</p>
                ) : (
                  activeSession.assignments.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs dark:border-white/10 dark:bg-[#080C15]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-800 dark:text-slate-100">
                          {item.agentName}
                        </span>
                        <span className="font-mono text-[10px] uppercase text-emerald-600 dark:text-emerald-400">
                          {item.status}
                        </span>
                      </div>
                      <p className="mt-1 font-medium text-slate-700 dark:text-slate-200">
                        {item.taskTitle}
                      </p>
                      {item.executionOutput && (
                        <p className="mt-1 line-clamp-3 text-[11px] text-slate-500 dark:text-slate-400">
                          {item.executionOutput}
                        </p>
                      )}
                      {onNavigate && item.agentId === 'yt-agent' && item.status === 'completed' && (
                        <button
                          type="button"
                          onClick={() => onNavigate('yt-studio')}
                          className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-rose-600 hover:underline dark:text-rose-300"
                        >
                          <Clapperboard className="h-3 w-3" />
                          <span>Open YT Studio</span>
                        </button>
                      )}
                      {onNavigate && item.agentId === 'social-agent' && item.status === 'completed' && (
                        <button
                          type="button"
                          onClick={() => onNavigate('social-hub')}
                          className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-cyan-600 hover:underline dark:text-cyan-300"
                        >
                          <Share2 className="h-3 w-3" />
                          <span>Open Social Hub</span>
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
