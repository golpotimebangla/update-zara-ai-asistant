import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  AudioLines,
  Bot,
  Brain,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Cloud,
  CloudLightning,
  CloudRain,
  Cpu,
  Globe,
  GripVertical,
  Heart,
  Keyboard,
  LayoutGrid,
  ListTodo,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Moon,
  Play,
  Radio,
  RefreshCw,
  Send,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Square,
  Sun,
  Terminal,
  Trash2,
  Users,
  Vibrate,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import VoiceVisualizer, { type VoiceVisualizerPhase } from './VoiceVisualizer';
import GeminiVoiceOverlay from './GeminiVoiceOverlay';
import { useAutoVoiceInput } from '../hooks/useAutoVoiceInput';
import { useGeminiVoiceInput } from '../hooks/useGeminiVoiceInput';
import { authFetch } from '../security/session';
import { speakWithBrowserVoice } from '../utils/bengaliSpeech';
import { DEFAULT_CLIENT_UI_DESIGN, detectClientReplyMode } from '../utils/designTheme';
import {
  loadMechPreferences,
  saveMechPreferences,
  triggerMechFeedback,
  type MechFeedbackKind,
} from '../utils/mechFeedback';
import { detectVoiceUiCommand } from '../utils/voiceCommands';
import type { LiveToolActivityItem } from '../App';
import type {
  AgentProfile,
  AndroidDeviceActionType,
  BrainProviderId,
  BrainProviderInfo,
  ChatMessage,
  ChatThread,
  ConnectedRemoteDevice,
  DhakaDayPeriod,
  DhakaEnvironmentPayload,
  JarvisAutonomyConfig,
  JarvisLiveEvent,
  JarvisMission,
  JarvisProactivityLevel,
  JarvisRoutine,
  JarvisSystemTelemetry,
  LanguageMode,
  MemoryCategory,
  MemoryItem,
  NavTab,
  RemoteAccessStatus,
  SelfDesignTestReport,
  SelfUpdateRecord,
  ToolActionLog,
  UiDesignConfig,
  VoiceName,
  WorkspaceTask,
} from '../types';

interface CommandHomeProps {
  userName: string;
  activeThreadId: string;
  messages: ChatMessage[];
  agents: AgentProfile[];
  memories: MemoryItem[];
  tasks: WorkspaceTask[];
  filesCount: number;
  brains: BrainProviderInfo[];
  primaryBrain: BrainProviderId;
  secondaryBrain: BrainProviderId;
  selfUpdates: SelfUpdateRecord[];
  remoteStatus: RemoteAccessStatus;
  remoteToken: string | null;
  wsConnected: boolean;
  devices: ConnectedRemoteDevice[];
  onOpenBrainWizard: () => void;
  defaultVoice: VoiceName;
  languageMode: LanguageMode;
  outputMode: 'voice' | 'text';
  uiDesign?: UiDesignConfig;
  autoSpeak: boolean;
  autoListen: boolean;
  onToggleAutoSpeak: (next: boolean) => Promise<void>;
  onToggleAutoListen: (next: boolean) => Promise<void>;
  onChangeOutputMode: (next: 'voice' | 'text') => Promise<void>;
  onChangeLanguage: (next: LanguageMode) => Promise<void>;
  shouldPlayInitialEntrance: boolean;
  onInitialWelcomePlayed: () => void;
  onNavigate: (tab: NavTab) => void;
  onOpenConference?: (conferenceId?: string) => void;
  onCreateThread: (agentId?: string) => Promise<string>;
  onStreamCompleted: (payload: {
    userMessage: ChatMessage;
    assistantMessage: ChatMessage;
    thread: ChatThread;
    memories?: unknown[];
    tasks?: unknown[];
    settings?: unknown;
    brains?: unknown[];
    agents?: unknown[];
    remoteStatus?: unknown;
    selfUpdates?: unknown[];
    replyMode?: 'voice' | 'text';
    selfDesignReport?: SelfDesignTestReport;
  }) => void;
  onToggleTask: (taskId: string, nextStatus: 'todo' | 'done') => Promise<void>;
  onCreateTask: (title: string) => Promise<void>;
  onAddMemory: (item: {
    title: string;
    content: string;
    category: MemoryCategory;
    pinned: boolean;
  }) => Promise<void>;
  onUnlockRemote: (passcode: string, isClaim: boolean) => Promise<void>;
  onTriggerQuickRemoteAction: (
    action: AndroidDeviceActionType,
    params?: Record<string, unknown>,
  ) => Promise<void>;
  onTriggerQuickCall: () => Promise<void>;
  jarvisAutonomy?: JarvisAutonomyConfig;
  jarvisMissions?: JarvisMission[];
  jarvisRoutines?: JarvisRoutine[];
  jarvisEvents?: JarvisLiveEvent[];
  jarvisTelemetry?: JarvisSystemTelemetry | null;
  latestJarvisEvent?: JarvisLiveEvent | null;
  liveToolActivity?: LiveToolActivityItem | null;
  onUpdateJarvisAutonomy?: (patch: Partial<JarvisAutonomyConfig>) => Promise<void>;
  onStartJarvisMission?: (goal: string, title?: string) => Promise<void>;
  onCancelJarvisMission?: (missionId: string) => Promise<void>;
  onTriggerJarvisPulse?: () => Promise<void>;
  onToggleJarvisRoutine?: (id: string, enabled: boolean) => Promise<void>;
  onRunJarvisRoutine?: (id: string) => Promise<void>;
  onNotify: (msg: string) => void;
}

type LeftModule = 'memory' | 'brain' | 'agent';
type AnalysisKind = 'input' | 'brain' | 'tool' | 'output' | 'warning' | 'error';

interface AnalysisEntry {
  id: string;
  time: string;
  kind: AnalysisKind;
  stage: string;
  detail: string;
}

interface QuickCommandChip {
  id: string;
  label: string;
  prompt: string;
  accent: 'cyan' | 'teal' | 'emerald' | 'rose' | 'amber';
  icon:
    | 'zap'
    | 'brain'
    | 'globe'
    | 'todo'
    | 'cpu'
    | 'phone'
    | 'terminal'
    | 'shield'
    | 'video'
    | 'share'
    | 'users'
    | 'heart';
}

function formatClock(isoOrNow?: string): string {
  const d = isoOrNow ? new Date(isoOrNow) : new Date();
  if (Number.isNaN(d.getTime())) return '--:--:--';
  return d.toLocaleTimeString('en-US', {
    timeZone: 'Asia/Dhaka',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function buildClientDhakaFallback(userName: string, now = new Date()): DhakaEnvironmentPayload {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Dhaka',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const rawHour = Number(parts.find((p) => p.type === 'hour')?.value || '12');
  const hour24 = Number.isFinite(rawHour) ? rawHour % 24 : 12;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value || '0') || 0;
  const clock12En = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Dhaka',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(now);
  const clockBn = new Intl.DateTimeFormat('bn-BD', {
    timeZone: 'Asia/Dhaka',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(now);
  const dateEn = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Dhaka',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(now);
  const dateBn = new Intl.DateTimeFormat('bn-BD', {
    timeZone: 'Asia/Dhaka',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(now);

  let period: DhakaDayPeriod = 'night';
  if (hour24 >= 5 && hour24 < 12) period = 'morning';
  else if (hour24 >= 12 && hour24 < 16) period = 'noon';
  else if (hour24 >= 16 && hour24 < 18) period = 'afternoon';
  else if (hour24 >= 18 && hour24 < 20) period = 'evening';

  const periodLabels: Record<
    DhakaDayPeriod,
    { labelBn: string; labelEn: string; greetingBn: string; greetingEn: string }
  > = {
    morning: { labelBn: 'সকাল', labelEn: 'Morning', greetingBn: 'শুভ সকাল', greetingEn: 'Good morning' },
    noon: { labelBn: 'দুপুর', labelEn: 'Noon', greetingBn: 'শুভ দুপুর', greetingEn: 'Good afternoon' },
    afternoon: { labelBn: 'বিকাল', labelEn: 'Afternoon', greetingBn: 'শুভ বিকাল', greetingEn: 'Good afternoon' },
    evening: { labelBn: 'সন্ধ্যা', labelEn: 'Evening', greetingBn: 'শুভ সন্ধ্যা', greetingEn: 'Good evening' },
    night: { labelBn: 'রাত', labelEn: 'Night', greetingBn: 'শুভ রাত', greetingEn: 'Good evening' },
  };
  const meta = periodLabels[period];
  const isDay = hour24 >= 6 && hour24 < 18;
  const cleanName = userName.trim();
  const welcomeMessageBn =
    period === 'night'
      ? `স্বাগতম${cleanName ? ` ${cleanName}` : ''}! এখন ঢাকার রাত ${clockBn}। আপনার সব সিস্টেম প্রস্তুত, বলুন কীভাবে সাহায্য করতে পারি?`
      : `স্বাগতম${cleanName ? ` ${cleanName}` : ''}! ${meta.greetingBn}। ঢাকার সময় এখন ${clockBn}। আপনার সব সিস্টেম প্রস্তুত, বলুন কীভাবে সাহায্য করতে পারি?`;
  const welcomeMessageEn =
    period === 'night'
      ? `Welcome${cleanName ? ` ${cleanName}` : ''}! It is night in Dhaka (${clock12En}). All systems are ready.`
      : `Welcome${cleanName ? ` ${cleanName}` : ''}! ${meta.greetingEn}. Current Dhaka time is ${clock12En}.`;

  return {
    timezone: 'Asia/Dhaka',
    time: {
      timezone: 'Asia/Dhaka',
      iso: now.toISOString(),
      hour24,
      minute,
      clock12En,
      clockBn,
      dateEn,
      dateBn,
      period,
      periodLabelBn: meta.labelBn,
      periodLabelEn: meta.labelEn,
      greetingBn: meta.greetingBn,
      greetingEn: meta.greetingEn,
    },
    weather: {
      available: false,
      city: 'Dhaka',
      isDay,
      conditionBn: isDay ? 'স্বাভাবিক আবহাওয়া' : 'শান্ত রাতের আবহাওয়া',
      conditionEn: isDay ? 'Fair weather' : 'Calm night',
      adviceBn: 'আপনার সব কাজ ও ডিভাইস প্রস্তুত আছে।',
      adviceEn: 'All systems and devices are ready.',
      updatedAt: now.toISOString(),
    },
    welcomeMessageBn,
    welcomeMessageEn,
  };
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = String(reader.result || '');
      const idx = s.indexOf(',');
      resolve(idx >= 0 ? s.slice(idx + 1) : s);
    };
    reader.onerror = () => reject(new Error('Audio encoding failed'));
    reader.readAsDataURL(blob);
  });
}

export default function CommandHome({
  userName,
  activeThreadId,
  messages,
  agents,
  memories,
  brains,
  primaryBrain,
  secondaryBrain,
  selfUpdates,
  onOpenBrainWizard,
  defaultVoice,
  languageMode,
  outputMode,
  uiDesign,
  autoSpeak,
  autoListen,
  onToggleAutoSpeak,
  onToggleAutoListen,
  onChangeOutputMode,
  onChangeLanguage,
  shouldPlayInitialEntrance,
  onInitialWelcomePlayed,
  onNavigate,
  onOpenConference,
  onCreateThread,
  onStreamCompleted,
  jarvisAutonomy,
  jarvisMissions = [],
  jarvisRoutines = [],
  jarvisTelemetry,
  latestJarvisEvent,
  liveToolActivity,
  onUpdateJarvisAutonomy,
  onStartJarvisMission,
  onCancelJarvisMission,
  onTriggerJarvisPulse,
  onToggleJarvisRoutine,
  onRunJarvisRoutine,
  onNotify,
}: CommandHomeProps) {
  const design = { ...DEFAULT_CLIENT_UI_DESIGN, ...(uiDesign ?? {}) };
  const [openModule, setOpenModule] = useState<LeftModule | null>(null);
  const [jarvisPanelOpen, setJarvisPanelOpen] = useState(false);
  const [missionGoalInput, setMissionGoalInput] = useState('');
  const [pulsingJarvis, setPulsingJarvis] = useState(false);
  const [textBoxOpen, setTextBoxOpen] = useState(false);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [deckScale, setDeckScale] = useState<'compact' | 'standard' | 'expanded'>(() => {
    try {
      const saved = window.localStorage.getItem('zara_dashboard_scale');
      return saved === 'compact' || saved === 'expanded' ? saved : 'standard';
    } catch {
      return 'standard';
    }
  });
  const [customWidthPx, setCustomWidthPx] = useState<number | null>(null);
  const [analysisCollapsed, setAnalysisCollapsed] = useState(false);
  const [analysisHeightPx, setAnalysisHeightPx] = useState(440);
  const [chatHeightPx, setChatHeightPx] = useState(210);
  const [leftSplitPct, setLeftSplitPct] = useState<number>(() => {
    try {
      const saved = Number(window.localStorage.getItem('zara_dashboard_split_pct'));
      return Number.isFinite(saved) && saved >= 42 && saved <= 78 ? saved : 65;
    } catch {
      return 65;
    }
  });
  const [resizingSplit, setResizingSplit] = useState(false);
  const [resizingAnalysisHeight, setResizingAnalysisHeight] = useState(false);
  const [resizingFrameWidth, setResizingFrameWidth] = useState(false);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const outerFrameRef = useRef<HTMLDivElement | null>(null);
  const [activeAgentId, setActiveAgentId] = useState<string>('zara-core');
  const [prompt, setPrompt] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamPreview, setStreamPreview] = useState('');
  const [speaking, setSpeaking] = useState(false);
  const [speakingText, setSpeakingText] = useState('');
  const [activeAudioEl, setActiveAudioEl] = useState<HTMLAudioElement | null>(null);
  const [fallbackLevel, setFallbackLevel] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [transcribingAuto, setTranscribingAuto] = useState(false);
  const [liveStageLabel, setLiveStageLabel] = useState<string>('SYSTEM READY');
  const [analysisLog, setAnalysisLog] = useState<AnalysisEntry[]>([]);
  const [mechPrefs, setMechPrefs] = useState(loadMechPreferences);
  const [dhakaEnv, setDhakaEnv] = useState<DhakaEnvironmentPayload>(() =>
    buildClientDhakaFallback(userName),
  );
  const [dhakaWeatherReady, setDhakaWeatherReady] = useState(false);
  const [refreshingDhakaEnv, setRefreshingDhakaEnv] = useState(false);
  const [webcamActive, setWebcamActive] = useState(false);

  const feedback = useCallback(
    (kind: MechFeedbackKind = 'click') => {
      triggerMechFeedback(kind, mechPrefs);
    },
    [mechPrefs],
  );

  const toggleMechSfx = useCallback(() => {
    setMechPrefs((prev) => {
      const next = { ...prev, sfxEnabled: !prev.sfxEnabled };
      saveMechPreferences(next);
      triggerMechFeedback('toggle', next);
      return next;
    });
  }, []);

  const toggleMechHaptics = useCallback(() => {
    setMechPrefs((prev) => {
      const next = { ...prev, hapticsEnabled: !prev.hapticsEnabled };
      saveMechPreferences(next);
      triggerMechFeedback('toggle', next);
      return next;
    });
  }, []);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const browserSpeechCancelRef = useRef<(() => void) | null>(null);
  const speechSessionRef = useRef(0);
  const sendCommandRef = useRef<((customText?: string) => Promise<void>) | null>(null);
  const handleVoiceTranscriptRef = useRef<(text: string) => Promise<void>>(async () => undefined);
  const analysisScrollRef = useRef<HTMLDivElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const coreGlowRef = useRef<HTMLDivElement | null>(null);
  const quickCarouselRef = useRef<HTMLDivElement | null>(null);
  const activeCaptureStreamRef = useRef<MediaStream | null>(null);
  const capturePromiseRef = useRef<
    Promise<{ mimeType: string; dataBase64: string; capturedAtMs: number } | null> | null
  >(null);
  const lastCapturedFrameRef = useRef<{
    mimeType: string;
    dataBase64: string;
    capturedAtMs: number;
  } | null>(null);
  const webcamActiveRef = useRef(false);
  webcamActiveRef.current = webcamActive;
  const speakingRef = useRef(false);
  speakingRef.current = speaking;
  const streamingRef = useRef(false);
  streamingRef.current = streaming;
  const observingWebcamRef = useRef(false);
  const lastObservedAtRef = useRef(0);
  const autoWebcamAttemptedRef = useRef(false);
  const seededHistoryRef = useRef(false);
  const welcomeTriggeredRef = useRef(false);
  const pendingGestureWelcomeRef = useRef<string | null>(null);
  const onInitialWelcomePlayedRef = useRef(onInitialWelcomePlayed);
  onInitialWelcomePlayedRef.current = onInitialWelcomePlayed;
  const lastLiveSpeakAtRef = useRef(0);
  const handledJarvisEventIdRef = useRef<string | null>(null);
  const lastLiveToolKeyRef = useRef<string>('');
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);

  const pushAnalysis = useCallback((kind: AnalysisKind, stage: string, detail: string, time?: string) => {
    const entry: AnalysisEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      time: formatClock(time),
      kind,
      stage,
      detail,
    };
    setAnalysisLog((prev) => [...prev.slice(-79), entry]);
  }, []);

  useEffect(() => {
    if (seededHistoryRef.current) return;
    const initial: AnalysisEntry[] = [];
    for (const msg of messages.slice(-4)) {
      if (msg.role === 'assistant') {
        if (msg.toolActions && msg.toolActions.length > 0) {
          msg.toolActions.forEach((act, idx) => {
            initial.push({
              id: `seed-tool-${msg.id}-${idx}`,
              time: formatClock(msg.createdAt),
              kind: 'tool',
              stage: `Tool · ${act.name}`,
              detail: act.summary,
            });
          });
        }
        initial.push({
          id: `seed-msg-${msg.id}`,
          time: formatClock(msg.createdAt),
          kind: 'output',
          stage: msg.brainUsed ? `Reply · ${msg.brainUsed}` : 'Reply',
          detail: msg.content.length > 140 ? `${msg.content.slice(0, 140)}…` : msg.content,
        });
      }
    }
    if (initial.length === 0 && selfUpdates[0]) {
      initial.push({
        id: `seed-self-${selfUpdates[0].id}`,
        time: formatClock(selfUpdates[0].createdAt),
        kind: 'tool',
        stage: `Self-Update · ${selfUpdates[0].category}`,
        detail: selfUpdates[0].summary,
      });
    }
    if (initial.length > 0) {
      seededHistoryRef.current = true;
      setAnalysisLog(initial.slice(-40));
    }
  }, [messages, selfUpdates]);

  useEffect(() => {
    if (agents.length > 0 && !agents.some((a) => a.id === activeAgentId)) {
      setActiveAgentId(agents[0].id);
    }
  }, [agents, activeAgentId]);

  // Load live Dhaka weather + time (Asia/Dhaka) and refresh clock every 30s
  useEffect(() => {
    let cancelled = false;
    const loadDhakaEnv = async () => {
      try {
        const res = await authFetch('/api/environment/dhaka');
        if (!res.ok) throw new Error('Weather unavailable');
        const data = (await res.json()) as DhakaEnvironmentPayload;
        if (!cancelled && data?.time && data?.weather) {
          setDhakaEnv(data);
        }
      } catch {
        if (!cancelled) {
          setDhakaEnv((prev) => ({
            ...buildClientDhakaFallback(userName),
            weather: prev.weather.available ? prev.weather : buildClientDhakaFallback(userName).weather,
          }));
        }
      } finally {
        if (!cancelled) setDhakaWeatherReady(true);
      }
    };

    void loadDhakaEnv();
    const weatherTimer = window.setInterval(() => void loadDhakaEnv(), 5 * 60 * 1000);
    const clockTimer = window.setInterval(() => {
      setDhakaEnv((prev) => {
        const freshTime = buildClientDhakaFallback(userName).time;
        return { ...prev, time: freshTime };
      });
    }, 30_000);

    return () => {
      cancelled = true;
      window.clearInterval(weatherTimer);
      window.clearInterval(clockTimer);
    };
  }, [userName]);

  useEffect(() => {
    return () => {
      if (activeCaptureStreamRef.current) {
        activeCaptureStreamRef.current.getTracks().forEach((t) => t.stop());
        activeCaptureStreamRef.current = null;
      }
      if (webcamActiveRef.current) {
        void authFetch('/api/companion/toggle', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ active: false }),
        }).catch(() => undefined);
      }
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      browserSpeechCancelRef.current?.();
      browserSpeechCancelRef.current = null;
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Auto-scroll Analysis Box to end
  useEffect(() => {
    const el = analysisScrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [analysisLog, liveStageLabel, streamPreview]);

  // Auto-scroll Chat Box to end
  useEffect(() => {
    if (!textBoxOpen) return;
    const el = chatScrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [textBoxOpen, messages, streamPreview, streaming]);

  const stopSpeaking = useCallback(() => {
    speechSessionRef.current += 1;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    browserSpeechCancelRef.current?.();
    browserSpeechCancelRef.current = null;
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setActiveAudioEl(null);
    setFallbackLevel(0);
    setSpeaking(false);
    setSpeakingText('');
    setLiveStageLabel('SYSTEM READY');
  }, []);

  const speakReply = useCallback(
    async (text: string, opts?: { quietAutoplayBlock?: boolean }): Promise<'played' | 'blocked'> => {
      if (!text.trim()) return 'played';
      const sessionId = ++speechSessionRef.current;
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      browserSpeechCancelRef.current?.();
      browserSpeechCancelRef.current = null;
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      setSpeaking(true);
      setSpeakingText(text);
      setLiveStageLabel(`Speaking (${defaultVoice})`);
      pushAnalysis('output', `Voice · ${defaultVoice}`, 'Generating female vocal output...');

      try {
        const res = await authFetch('/api/voice/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, voiceName: defaultVoice }),
        });
        if (speechSessionRef.current !== sessionId) return 'played';
        const data = (await res.json()) as { audioBase64?: string; mimeType?: string };
        if (speechSessionRef.current !== sessionId) return 'played';
        if (res.ok && data.audioBase64) {
          const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
          audio.volume = 1.0;
          audio.muted = false;
          audioRef.current = audio;
          setActiveAudioEl(audio);

          let settled = false;
          let watchdog: number | null = null;
          const finish = () => {
            if (settled) return;
            settled = true;
            if (watchdog !== null) window.clearTimeout(watchdog);
            if (speechSessionRef.current !== sessionId) return;
            setActiveAudioEl(null);
            setSpeaking(false);
            setSpeakingText('');
            setLiveStageLabel('SYSTEM READY');
          };

          audio.onended = finish;
          audio.onerror = () => {
            if (settled) return;
            settled = true;
            if (watchdog !== null) window.clearTimeout(watchdog);
            if (speechSessionRef.current !== sessionId) return;
            setActiveAudioEl(null);
            browserSpeechCancelRef.current = speakWithBrowserVoice({
              text,
              languageMode,
              onStart: () => {
                if (speechSessionRef.current === sessionId) setFallbackLevel(0.45);
              },
              onBoundary: () => {
                if (speechSessionRef.current === sessionId) setFallbackLevel(0.65);
              },
              onEnd: () => {
                if (speechSessionRef.current !== sessionId) return;
                browserSpeechCancelRef.current = null;
                setFallbackLevel(0);
                setSpeaking(false);
                setSpeakingText('');
                setLiveStageLabel('SYSTEM READY');
              },
              onError: () => {
                if (speechSessionRef.current !== sessionId) return;
                browserSpeechCancelRef.current = null;
                setFallbackLevel(0);
                setSpeaking(false);
                setSpeakingText('');
                setLiveStageLabel('SYSTEM READY');
              },
            });
          };
          audio.onloadedmetadata = () => {
            if (Number.isFinite(audio.duration) && audio.duration > 0 && !settled) {
              if (watchdog !== null) window.clearTimeout(watchdog);
              watchdog = window.setTimeout(finish, Math.ceil(audio.duration * 1000) + 2500);
            }
          };
          watchdog = window.setTimeout(finish, 45000);

          try {
            await audio.play();
            if (speechSessionRef.current !== sessionId) {
              audio.pause();
            }
            return 'played';
          } catch (playErr) {
            if (watchdog !== null) window.clearTimeout(watchdog);
            settled = true;
            if (speechSessionRef.current !== sessionId) return 'played';
            setActiveAudioEl(null);
            if (playErr instanceof Error && playErr.name === 'NotAllowedError') {
              setSpeaking(false);
              setSpeakingText('');
              setLiveStageLabel('SYSTEM READY');
              if (!opts?.quietAutoplayBlock) {
                onNotify('ব্রাউজার সাউন্ড চালু করতে স্ক্রিনে ১ বার ট্যাপ করুন।');
              }
              return 'blocked';
            }
          }
        }
      } catch {
        // Fallback to browser synthesis
      }
      if (speechSessionRef.current !== sessionId) return 'played';
      browserSpeechCancelRef.current = speakWithBrowserVoice({
        text,
        languageMode,
        onStart: () => {
          if (speechSessionRef.current === sessionId) setFallbackLevel(0.45);
        },
        onBoundary: () => {
          if (speechSessionRef.current === sessionId) setFallbackLevel(0.65);
        },
        onEnd: () => {
          if (speechSessionRef.current !== sessionId) return;
          browserSpeechCancelRef.current = null;
          setFallbackLevel(0);
          setSpeaking(false);
          setSpeakingText('');
          setLiveStageLabel('SYSTEM READY');
        },
        onError: () => {
          if (speechSessionRef.current !== sessionId) return;
          browserSpeechCancelRef.current = null;
          setFallbackLevel(0);
          setSpeaking(false);
          setSpeakingText('');
          setLiveStageLabel('SYSTEM READY');
        },
      });
      return 'played';
    },
    [defaultVoice, languageMode, onNotify, pushAnalysis],
  );

  const recheckDhakaSystem = useCallback(
    async (speakResult = false) => {
      setRefreshingDhakaEnv(true);
      feedback('click');
      try {
        const res = await authFetch('/api/environment/dhaka?refresh=1');
        if (!res.ok) throw new Error('System check failed');
        const data = (await res.json()) as DhakaEnvironmentPayload;
        if (data?.time && data?.weather) {
          setDhakaEnv(data);
        }
        const readiness = data?.systemCheck;
        if (readiness) {
          const breakdown = readiness.checks
            .map(
              (c) =>
                `${c.ok ? '✓' : '!'} ${languageMode === 'en' ? c.labelEn : c.labelBn}: ${
                  languageMode === 'en' ? c.detailEn : c.detailBn
                }`,
            )
            .join(' | ');
          pushAnalysis(
            readiness.readyForWork ? 'brain' : 'warning',
            readiness.readyForWork
              ? 'System Check · Ready'
              : 'System Check · Attention Needed',
            breakdown,
          );
          setLiveStageLabel(
            readiness.readyForWork ? 'SYSTEM READY' : 'SETUP REQUIRED',
          );
          const spoken =
            languageMode === 'en' ? readiness.summaryEn : readiness.summaryBn;
          if (speakResult && autoSpeak) {
            void speakReply(spoken);
          } else {
            onNotify(spoken);
          }
        }
      } catch {
        onNotify(
          languageMode === 'en'
            ? 'Could not refresh system readiness check.'
            : 'সিস্টেম চেক রিফ্রেশ করা যায়নি।',
        );
      } finally {
        setRefreshingDhakaEnv(false);
      }
    },
    [autoSpeak, feedback, languageMode, onNotify, pushAnalysis, speakReply],
  );

  // Automatic Dhaka-Time & Weather-Aware Welcome + Live System Check immediately when ZARA opens
  useEffect(() => {
    if (!shouldPlayInitialEntrance || welcomeTriggeredRef.current) return;
    if (!dhakaWeatherReady) return;

    welcomeTriggeredRef.current = true;
    onInitialWelcomePlayedRef.current();

    const readiness = dhakaEnv.systemCheck;
    if (readiness) {
      const breakdown = readiness.checks
        .map(
          (c) =>
            `${c.ok ? '✓' : '!'} ${languageMode === 'en' ? c.labelEn : c.labelBn}: ${
              languageMode === 'en' ? c.detailEn : c.detailBn
            }`,
        )
        .join(' | ');
      pushAnalysis(
        readiness.readyForWork ? 'brain' : 'warning',
        readiness.readyForWork
          ? 'System Check · Ready'
          : 'System Check · Attention Needed',
        breakdown,
      );
      setLiveStageLabel(readiness.readyForWork ? 'SYSTEM READY' : 'SETUP REQUIRED');
    }

    const welcomeText =
      languageMode === 'en' ? dhakaEnv.welcomeMessageEn : dhakaEnv.welcomeMessageBn;

    pushAnalysis(
      'output',
      `Welcome · Dhaka (${dhakaEnv.time.periodLabelBn})`,
      welcomeText,
    );

    if (!autoSpeak) return;

    void speakReply(welcomeText, { quietAutoplayBlock: true }).then((outcome) => {
      if (outcome !== 'blocked') return;
      pendingGestureWelcomeRef.current = welcomeText;
      const resumeOnGesture = () => {
        const queued = pendingGestureWelcomeRef.current;
        pendingGestureWelcomeRef.current = null;
        window.removeEventListener('pointerdown', resumeOnGesture);
        window.removeEventListener('keydown', resumeOnGesture);
        if (queued) {
          void speakReply(queued);
        }
      };
      window.addEventListener('pointerdown', resumeOnGesture, { once: true });
      window.addEventListener('keydown', resumeOnGesture, { once: true });
    });
  }, [
    autoSpeak,
    dhakaEnv.systemCheck,
    dhakaEnv.time.periodLabelBn,
    dhakaEnv.welcomeMessageBn,
    dhakaEnv.welcomeMessageEn,
    dhakaWeatherReady,
    languageMode,
    pushAnalysis,
    shouldPlayInitialEntrance,
    speakReply,
  ]);

  const captureBackgroundWebcamFrame = useCallback(
    async (opts?: {
      forceFresh?: boolean;
      quietError?: boolean;
      maxWaitMs?: number;
    }): Promise<{ mimeType: string; dataBase64: string } | null> => {
      if (!webcamActiveRef.current && !opts?.forceFresh) {
        return null;
      }
      const cached = lastCapturedFrameRef.current;
      if (!opts?.forceFresh && cached && Date.now() - cached.capturedAtMs < 15_000) {
        return { mimeType: cached.mimeType, dataBase64: cached.dataBase64 };
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        const msg =
          languageMode === 'en'
            ? 'Camera access is unavailable in this browser context.'
            : 'এই ব্রাউজারে ব্যাকগ্রাউন্ড ক্যামেরা সাপোর্ট করে না।';
        if (!opts?.quietError) {
          onNotify(msg);
        }
        return null;
      }
      if (capturePromiseRef.current) {
        const pending = await capturePromiseRef.current;
        return pending ? { mimeType: pending.mimeType, dataBase64: pending.dataBase64 } : null;
      }

      const task = (async () => {
        let stream: MediaStream | null = null;
        let video: HTMLVideoElement | null = null;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
            audio: false,
          });
          activeCaptureStreamRef.current = stream;

          // Offscreen unmounted video element: never opens any camera window on screen
          video = document.createElement('video');
          video.muted = true;
          video.playsInline = true;
          video.srcObject = stream;

          await new Promise<void>((resolve) => {
            let done = false;
            const finish = () => {
              if (done) return;
              done = true;
              resolve();
            };
            const timeout = window.setTimeout(finish, opts?.maxWaitMs ?? 2000);
            const onReady = () => {
              window.clearTimeout(timeout);
              // Brief warm-up so auto-exposure adjusts before snapping one frame
              window.setTimeout(finish, 320);
            };
            video!.addEventListener('loadeddata', onReady, { once: true });
            void video!.play().catch(() => {
              window.clearTimeout(timeout);
              finish();
            });
          });

          if (!video || video.readyState < 2 || video.videoWidth === 0) {
            return null;
          }
          const maxW = 480;
          const scale = Math.min(1, maxW / video.videoWidth);
          const w = Math.max(160, Math.round(video.videoWidth * scale));
          const h = Math.max(120, Math.round(video.videoHeight * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) return null;
          ctx.drawImage(video, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
          const idx = dataUrl.indexOf(',');
          if (idx < 0) return null;
          const snap = {
            mimeType: 'image/jpeg',
            dataBase64: dataUrl.slice(idx + 1),
            capturedAtMs: Date.now(),
          };
          lastCapturedFrameRef.current = snap;
          return snap;
        } catch (err) {
          const isDenied = err instanceof Error && err.name === 'NotAllowedError';
          const msg = isDenied
            ? languageMode === 'en'
              ? 'Camera permission is needed so ZARA can glance silently in the background when needed.'
              : 'জারা যেন প্রয়োজনমতো ব্যাকগ্রাউন্ডে দেখে বুঝতে পারে, সেজন্য ব্রাউজারে ক্যামেরার অনুমতি দিন।'
            : languageMode === 'en'
              ? 'Background glance unavailable.'
              : 'ব্যাকগ্রাউন্ড ক্যামেরা পাওয়া যায়নি।';
          if (isDenied) {
            setWebcamActive(false);
            webcamActiveRef.current = false;
          }
          if (!opts?.quietError) {
            onNotify(msg);
          }
          return null;
        } finally {
          // Immediately close camera tracks after capturing one background frame
          if (stream) {
            stream.getTracks().forEach((t) => t.stop());
          }
          if (activeCaptureStreamRef.current === stream) {
            activeCaptureStreamRef.current = null;
          }
          if (video) {
            video.srcObject = null;
          }
        }
      })();

      capturePromiseRef.current = task;
      try {
        const snap = await task;
        return snap ? { mimeType: snap.mimeType, dataBase64: snap.dataBase64 } : null;
      } finally {
        if (capturePromiseRef.current === task) {
          capturePromiseRef.current = null;
        }
      }
    },
    [languageMode, onNotify],
  );

  const observeWebcamNow = useCallback(
    async (
      trigger: 'auto' | 'manual' | 'greeting' = 'auto',
      opts?: { suppressSpeech?: boolean; forceFresh?: boolean; quietError?: boolean },
    ) => {
      if (observingWebcamRef.current) return false;
      observingWebcamRef.current = true;
      try {
        const snap = await captureBackgroundWebcamFrame({
          forceFresh: opts?.forceFresh,
          quietError: opts?.quietError ?? trigger === 'auto',
        });
        if (!snap) return false;

        lastObservedAtRef.current = Date.now();
        const res = await authFetch('/api/companion/observe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: snap.dataBase64,
            mimeType: snap.mimeType,
            trigger,
            languageMode,
          }),
        });
        if (!res.ok) {
          return false;
        }
        const data = (await res.json()) as {
          state?: {
            visualObservationEn: string;
            visualObservationBn: string;
            userMoodLabelEn: string;
            userMoodLabelBn: string;
            zaraEmotionLabelEn: string;
            zaraEmotionLabelBn: string;
          };
          shouldSpeakCheckIn?: boolean;
          checkInTextBn?: string;
          checkInTextEn?: string;
          autonomousActions?: string[];
        };
        if (data.state) {
          const obsText =
            languageMode === 'en' ? data.state.visualObservationEn : data.state.visualObservationBn;
          const moodLabel =
            languageMode === 'en' ? data.state.userMoodLabelEn : data.state.userMoodLabelBn;
          const zaraMoodLabel =
            languageMode === 'en' ? data.state.zaraEmotionLabelEn : data.state.zaraEmotionLabelBn;
          if (trigger !== 'auto' || data.shouldSpeakCheckIn) {
            pushAnalysis(
              'brain',
              `Background Sight · ${moodLabel} (ZARA: ${zaraMoodLabel})`,
              obsText,
            );
          }
        }
        if (Array.isArray(data.autonomousActions)) {
          for (const actSummary of data.autonomousActions) {
            pushAnalysis('tool', 'Autonomous Care', actSummary);
          }
        }
        const checkIn =
          languageMode === 'en' ? data.checkInTextEn : data.checkInTextBn;
        if (
          !opts?.suppressSpeech &&
          data.shouldSpeakCheckIn &&
          checkIn &&
          autoSpeak &&
          !speakingRef.current &&
          !streamingRef.current
        ) {
          void speakReply(checkIn);
        }
        return true;
      } catch {
        // Silent for background sight
        return false;
      } finally {
        observingWebcamRef.current = false;
      }
    },
    [autoSpeak, captureBackgroundWebcamFrame, languageMode, pushAnalysis, speakReply],
  );

  const stopWebcamSight = useCallback(() => {
    feedback('disengage');
    try {
      window.localStorage.setItem('zara_webcam_sight_pref', 'off');
    } catch {
      // Ignore storage errors
    }
    if (activeCaptureStreamRef.current) {
      activeCaptureStreamRef.current.getTracks().forEach((t) => t.stop());
      activeCaptureStreamRef.current = null;
    }
    lastCapturedFrameRef.current = null;
    setWebcamActive(false);
    webcamActiveRef.current = false;
    void authFetch('/api/companion/toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: false }),
    }).catch(() => undefined);
    pushAnalysis('output', 'Background Sight Off', 'ব্যাকগ্রাউন্ড দৃষ্টি বন্ধ করা হয়েছে।');
  }, [feedback, pushAnalysis]);

  const startWebcamSight = useCallback(
    async (opts?: { quietError?: boolean; suppressInitialSpeech?: boolean }) => {
      if (webcamActiveRef.current) return;
      if (!opts?.quietError) feedback('engage');
      try {
        window.localStorage.setItem('zara_webcam_sight_pref', 'on');
      } catch {
        // Ignore storage errors
      }
      setWebcamActive(true);
      webcamActiveRef.current = true;

      const captured = await observeWebcamNow('greeting', {
        forceFresh: true,
        quietError: opts?.quietError,
        suppressSpeech: Boolean(opts?.suppressInitialSpeech || speakingRef.current),
      });
      if (!captured) {
        return;
      }
      await authFetch('/api/companion/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: true }),
      }).catch(() => undefined);
      pushAnalysis(
        'brain',
        'Background Sight Ready',
        'জারা কোনো ক্যামেরা উইন্ডো ছাড়াই প্রয়োজনমতো ব্যাকগ্রাউন্ডে দেখে আপনার অনুভূতি ও প্রয়োজন বুঝতে পারবে।',
      );
    },
    [feedback, observeWebcamNow, pushAnalysis],
  );

  // Automatically enable silent background sight on launch unless user turned it off
  useEffect(() => {
    if (autoWebcamAttemptedRef.current) return;
    autoWebcamAttemptedRef.current = true;
    let pref = 'on';
    try {
      pref = window.localStorage.getItem('zara_webcam_sight_pref') || 'on';
    } catch {
      pref = 'on';
    }
    if (pref === 'off') return;

    const tryAutoOpen = async () => {
      try {
        if (navigator.permissions?.query) {
          const perm = await navigator.permissions.query({
            name: 'camera' as PermissionName,
          });
          if (perm.state === 'denied') {
            return;
          }
        }
      } catch {
        // Permissions API unsupported — try capture directly
      }
      await startWebcamSight({
        quietError: true,
        suppressInitialSpeech: shouldPlayInitialEntrance,
      });
    };

    const timer = window.setTimeout(() => {
      void tryAutoOpen();
    }, 900);
    return () => window.clearTimeout(timer);
  }, [languageMode, shouldPlayInitialEntrance, startWebcamSight]);

  // Periodic silent background check-in only when needed (~every 50s while tab is active; camera opens <1s then stops)
  useEffect(() => {
    if (!webcamActive) return;
    const timer = window.setInterval(() => {
      if (
        document.visibilityState !== 'visible' ||
        speakingRef.current ||
        streamingRef.current ||
        observingWebcamRef.current
      ) {
        return;
      }
      if (Date.now() - lastObservedAtRef.current >= 50_000) {
        void observeWebcamNow('auto', { forceFresh: true, quietError: true });
      }
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [observeWebcamNow, webcamActive]);

  const selectedAgent = useMemo(
    () => agents.find((a) => a.id === activeAgentId) || agents[0],
    [agents, activeAgentId],
  );

  const sendCommand = useCallback(
    async (customText?: string) => {
      const text = (customText ?? prompt).trim();
      if (!text || streaming) return;
      if (detectVoiceUiCommand(text) === 'open-conference') {
        if (!customText) setPrompt('');
        pushAnalysis('tool', 'UI Action', 'Opening Multi-Agent Conference Room');
        onNotify('সকল এজেন্ট নিয়ে কনফারেন্স রুম খোলা হচ্ছে।');
        if (onOpenConference) onOpenConference();
        else onNavigate('conference');
        if (autoSpeak) {
          void speakReply('ঠিক আছে, সকল এজেন্ট নিয়ে কনফারেন্স রুম খুলে দিয়েছি।');
        }
        return;
      }
      if (!customText) setPrompt('');
      setStreaming(true);
      setStreamPreview('');
      const targetAgentId = selectedAgent?.id || 'zara-core';
      const targetAgentName = selectedAgent?.name || 'ZARA Core';
      setLiveStageLabel(`Routing · ${targetAgentName}`);
      pushAnalysis('input', `Command · ${targetAgentName}`, text);

      try {
        const threadId = activeThreadId || (await onCreateThread(targetAgentId));
        const replyMode = detectClientReplyMode(text, outputMode);
        const liveWebcam = webcamActiveRef.current
          ? await Promise.race([
              captureBackgroundWebcamFrame({ quietError: true, maxWaitMs: 1200 }),
              new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1500)),
            ])
          : null;
        const res = await authFetch('/api/chat/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            threadId,
            content: text,
            agentId: targetAgentId,
            replyMode,
            ...(liveWebcam ? { liveWebcam } : {}),
          }),
        });
        if (!res.ok || !res.body) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error((errJson as { error?: string }).error || `HTTP ${res.status}`);
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let eventName = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const rawLine of lines) {
            const line = rawLine.trimEnd();
            if (line.startsWith('event:')) eventName = line.slice(6).trim();
            else if (line.startsWith('data:')) {
              const raw = line.slice(5).trim();
              if (!raw) continue;
              const payload = JSON.parse(raw);

              if (eventName === 'status') {
                const detail = String(payload.detail || payload.stage || 'Running');
                const isFail = payload.stage === 'brain_failed';
                setLiveStageLabel(
                  isFail ? `Failover from ${payload.brain || 'brain'}` : `Running · ${payload.brain || targetAgentName}`,
                );
                pushAnalysis(
                  isFail ? 'warning' : 'brain',
                  isFail ? 'Brain Failover' : `Brain · ${payload.brain || 'active'}`,
                  detail,
                );
              } else if (eventName === 'tool_start') {
                const toolName = String(payload.name || 'tool');
                const detail = String(payload.detail || `Running ${toolName}...`);
                setLiveStageLabel(detail);
                pushAnalysis('tool', `Live · ${toolName}`, detail);
              } else if (eventName === 'tool_progress') {
                const stage = String(payload.stage || payload.name || 'Progress');
                const detail = String(payload.detail || 'Working...');
                const pct =
                  typeof payload.progressPct === 'number' ? ` (${payload.progressPct}%)` : '';
                setLiveStageLabel(`${stage}${pct}`);
                pushAnalysis('tool', `${stage}${pct}`, detail);
                const speakHint = typeof payload.speakHint === 'string' ? payload.speakHint.trim() : '';
                if (
                  speakHint &&
                  autoSpeak &&
                  (jarvisAutonomy?.liveVoiceUpdates ?? true) &&
                  !speakingRef.current &&
                  Date.now() - lastLiveSpeakAtRef.current >= 16_000
                ) {
                  lastLiveSpeakAtRef.current = Date.now();
                  void speakReply(speakHint, { quietAutoplayBlock: true });
                }
              } else if (eventName === 'tool') {
                const actions = (payload.actions || []) as ToolActionLog[];
                for (const act of actions) {
                  setLiveStageLabel(`Tool · ${act.name}`);
                  pushAnalysis('tool', `Tool · ${act.name}`, act.summary || 'Executed action');
                  const dataObj =
                    act.data && typeof act.data === 'object'
                      ? (act.data as { tab?: string; conferenceId?: string })
                      : undefined;
                  if (
                    act.name === 'open_agent_conference' ||
                    act.name === 'assign_in_conference' ||
                    dataObj?.tab === 'conference'
                  ) {
                    if (onOpenConference) onOpenConference(dataObj?.conferenceId);
                    else onNavigate('conference');
                  }
                }
              } else if (eventName === 'token' && payload.text) {
                setLiveStageLabel('Generating Response');
                setStreamPreview((prev) => prev + String(payload.text));
              } else if (eventName === 'approval') {
                pushAnalysis(
                  'warning',
                  'Approval Required',
                  String(payload.summary || payload.toolName || 'Waiting for confirmation'),
                );
                window.dispatchEvent(new CustomEvent('zara-approval', { detail: payload }));
              } else if (eventName === 'error') {
                throw new Error(payload.message || 'ZARA response error');
              } else if (eventName === 'done') {
                onStreamCompleted(payload);
                const usedBrain = payload.brainUsed || payload.assistantMessage?.brainUsed || primaryBrain;
                const failoverFrom = payload.failoverFrom || payload.assistantMessage?.failoverFrom;
                if (failoverFrom) {
                  pushAnalysis('warning', 'Failover Active', `Switched ${failoverFrom} -> ${usedBrain}`);
                }
                const sources = payload.assistantMessage?.sources as
                  | Array<{ title?: string; uri?: string }>
                  | undefined;
                if (sources && sources.length > 0) {
                  pushAnalysis(
                    'brain',
                    `Web Sources (${sources.length})`,
                    sources.map((s) => s.title || s.uri).filter(Boolean).slice(0, 3).join(' · '),
                  );
                }
                const replyContent = String(payload?.assistantMessage?.content || '');
                pushAnalysis(
                  'output',
                  `Completed · ${usedBrain}`,
                  replyContent.length > 160 ? `${replyContent.slice(0, 160)}…` : replyContent,
                );
                if (replyContent && (replyMode === 'voice' || autoSpeak)) {
                  void speakReply(replyContent);
                } else {
                  setLiveStageLabel('SYSTEM READY');
                }
              }
            }
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to reach ZARA.';
        pushAnalysis('error', 'Execution Error', msg);
        setLiveStageLabel('SYSTEM READY');
        onNotify(msg);
      } finally {
        setStreaming(false);
        setStreamPreview('');
      }
    },
    [
      activeThreadId,
      autoSpeak,
      captureBackgroundWebcamFrame,
      jarvisAutonomy?.liveVoiceUpdates,
      onCreateThread,
      onNavigate,
      onNotify,
      onOpenConference,
      onStreamCompleted,
      outputMode,
      primaryBrain,
      prompt,
      pushAnalysis,
      selectedAgent,
      speakReply,
      streaming,
    ],
  );

  sendCommandRef.current = sendCommand;
  handleVoiceTranscriptRef.current = async (rawText: string) => {
    const clean = rawText.trim();
    if (!clean) return;
    const uiCmd = detectVoiceUiCommand(clean);
    if (uiCmd === 'open-textbox') {
      setTextBoxOpen(true);
      pushAnalysis('tool', 'UI Action', 'Opened Chat Box via voice command');
      onNotify('টেক্সট বক্স ওপেন করা হয়েছে।');
      if (autoSpeak) {
        void speakReply('ঠিক আছে, টেক্সট বক্স খুলে দিয়েছি।');
      }
      return;
    }
    if (uiCmd === 'hide-textbox') {
      setTextBoxOpen(false);
      pushAnalysis('tool', 'UI Action', 'Closed Chat Box via voice command');
      onNotify('টেক্সট বক্স হাইড করা হয়েছে।');
      if (autoSpeak) {
        void speakReply('টেক্সট বক্স হাইড করে দিয়েছি।');
      }
      return;
    }
    if (uiCmd === 'open-conference') {
      pushAnalysis('tool', 'UI Action', 'Opened Conference Room via voice command');
      onNotify('সকল এজেন্ট নিয়ে কনফারেন্স রুম খোলা হচ্ছে।');
      if (onOpenConference) onOpenConference();
      else onNavigate('conference');
      if (autoSpeak) {
        void speakReply('ঠিক আছে, সকল এজেন্ট নিয়ে কনফারেন্স রুম খুলে দিয়েছি।');
      }
      return;
    }
    await sendCommandRef.current?.(clean);
  };

  const geminiVoice = useGeminiVoiceInput({
    languageMode,
    onTranscriptReady: async (text) => {
      pushAnalysis('input', 'Voice Transcript', text);
      await handleVoiceTranscriptRef.current(text);
    },
    onError: (msg) => {
      pushAnalysis('error', 'Voice Input Error', msg);
      onNotify(msg);
    },
  });

  const transcribeCaptured = useCallback(
    async (blob: Blob) => {
      setTranscribingAuto(true);
      setLiveStageLabel('Transcribing Audio');
      pushAnalysis('input', 'Auto Voice', 'Capturing & transcribing spoken input...');
      try {
        const audioBase64 = await blobToBase64(blob);
        const res = await authFetch('/api/voice/transcribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64,
            mimeType: blob.type || 'audio/wav',
            languageMode,
          }),
        });
        const data = (await res.json()) as { transcript?: string; error?: string };
        if (!res.ok) throw new Error(data.error || 'Voice transcription failed');
        if (data.transcript?.trim()) {
          await handleVoiceTranscriptRef.current(data.transcript.trim());
        } else {
          setLiveStageLabel('SYSTEM READY');
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'ভয়েস ট্রান্সক্রাইব ব্যর্থ হয়েছে।';
        pushAnalysis('error', 'Transcription Error', msg);
        setLiveStageLabel('SYSTEM READY');
        onNotify(msg);
      } finally {
        setTranscribingAuto(false);
      }
    },
    [languageMode, onNotify, pushAnalysis],
  );

  const handleInterruptSpeaking = useCallback(() => {
    pushAnalysis('warning', 'Voice Interrupted', 'Stopped speech output on user interruption');
    stopSpeaking();
  }, [pushAnalysis, stopSpeaking]);

  const handleAutoTranscript = useCallback(
    (txt: string) => handleVoiceTranscriptRef.current(txt),
    [],
  );

  const autoVoice = useAutoVoiceInput({
    enabled: autoListen,
    isBusy: streaming || transcribingAuto || geminiVoice.phase !== 'idle',
    isSpeaking: speaking,
    currentSpokenText: speakingText,
    onInterruptSpeaking: handleInterruptSpeaking,
    languageMode,
    onAudioCaptured: transcribeCaptured,
    onTranscriptCaptured: handleAutoTranscript,
    onLevel: setMicLevel,
  });

  const autoVoiceOverlayActive =
    geminiVoice.phase === 'idle' &&
    autoListen &&
    !speaking &&
    (autoVoice.isSpeechDetected || Boolean(autoVoice.interimTranscript.trim()) || transcribingAuto);

  // React immediately to proactive Jarvis events & live background/remote tool activity
  useEffect(() => {
    if (!latestJarvisEvent || handledJarvisEventIdRef.current === latestJarvisEvent.id) return;
    handledJarvisEventIdRef.current = latestJarvisEvent.id;
    const isWarn = latestJarvisEvent.kind === 'system_alert';
    pushAnalysis(
      isWarn ? 'warning' : latestJarvisEvent.kind === 'mission_done' ? 'output' : 'brain',
      `Jarvis · ${latestJarvisEvent.title}`,
      latestJarvisEvent.message,
      latestJarvisEvent.createdAt,
    );
    if (latestJarvisEvent.kind === 'mission_done' || latestJarvisEvent.kind === 'system_alert') {
      onNotify(latestJarvisEvent.title);
    }
    const textToSpeak = (latestJarvisEvent.speakText || latestJarvisEvent.message || '').trim();
    if (
      latestJarvisEvent.shouldSpeak &&
      textToSpeak &&
      autoSpeak &&
      !streamingRef.current &&
      !speakingRef.current &&
      !autoVoice.isSpeechDetected &&
      geminiVoice.phase === 'idle'
    ) {
      void speakReply(textToSpeak, { quietAutoplayBlock: true });
    }
  }, [
    autoSpeak,
    autoVoice.isSpeechDetected,
    geminiVoice.phase,
    latestJarvisEvent,
    onNotify,
    pushAnalysis,
    speakReply,
  ]);

  useEffect(() => {
    if (!liveToolActivity || liveToolActivity.source === 'web') return;
    const key = `${liveToolActivity.timestamp || ''}-${liveToolActivity.phase}-${liveToolActivity.stage}-${liveToolActivity.detail}`;
    if (lastLiveToolKeyRef.current === key) return;
    lastLiveToolKeyRef.current = key;
    const pct =
      typeof liveToolActivity.progressPct === 'number' ? ` (${liveToolActivity.progressPct}%)` : '';
    setLiveStageLabel(
      liveToolActivity.phase === 'done'
        ? 'SYSTEM READY'
        : `${liveToolActivity.stage}${pct}`,
    );
    pushAnalysis('tool', `${liveToolActivity.stage}${pct}`, liveToolActivity.detail);
  }, [liveToolActivity, pushAnalysis]);

  const activeMissions = useMemo(
    () => jarvisMissions.filter((m) => m.status === 'running' || m.status === 'queued'),
    [jarvisMissions],
  );

  const readyBrainsCount = brains.filter((b) => b.status === 'ready').length;
  const activeBrainLabel = brains.find((b) => b.id === primaryBrain)?.name || primaryBrain;
  const visualPhase: VoiceVisualizerPhase = speaking
    ? 'speaking'
    : geminiVoice.isListening || autoVoice.isSpeechDetected || autoVoice.isListening
      ? 'listening'
      : streaming || transcribingAuto || geminiVoice.isTranscribing
        ? 'thinking'
        : 'idle';

  const corePhaseText = speaking
    ? 'Zara is speaking'
    : geminiVoice.isListening || autoVoice.isSpeechDetected
      ? 'Zara is listening'
      : streaming || transcribingAuto || geminiVoice.isTranscribing
        ? 'Zara is processing'
        : autoListen
          ? 'Zara is ready'
          : 'Voice standby';

  const recentMessages = messages.slice(-16);

  const quickCommands = useMemo<QuickCommandChip[]>(() => {
    const isBn = languageMode === 'bn';
    return [
      {
        id: 'companion-care',
        label: isBn ? 'অনুভূতি ও পাশের কাজ' : 'Companion Check',
        prompt: isBn
          ? 'আমাকে ও আমার কাজের অবস্থা দেখে বলো এখন আমার কী কী প্রয়োজন, আর জরুরি কিছু থাকলে সেটা নিজেই গুছিয়ে দাও।'
          : 'Look at how I am doing and my open tasks, share how you feel, and proactively organize what I need next.',
        accent: 'rose',
        icon: 'heart',
      },
      {
        id: 'sys-diag',
        label: isBn ? 'সিস্টেম চেক' : 'System Check',
        prompt: isBn
          ? 'অ্যাক্টিভ ব্রেইন, মেমোরি এবং পেন্ডিং কাজের সংক্ষিপ্ত স্ট্যাটাস রিপোর্ট দাও।'
          : 'Give me a concise status summary of my active brains, saved memories, and open tasks.',
        accent: 'cyan',
        icon: 'cpu',
      },
      {
        id: 'recall-mem',
        label: isBn ? 'মেমোরি রিকল' : 'Recall Memory',
        prompt: isBn
          ? 'আমার সেভ করা মেমোরি ও গুরুত্বপূর্ণ নোটগুলো সংক্ষেপে বলো।'
          : 'Summarize my pinned and recently saved memories.',
        accent: 'teal',
        icon: 'brain',
      },
      {
        id: 'web-brief',
        label: isBn ? 'লাইভ ওয়েব ব্রিফ' : 'Live Web Brief',
        prompt: isBn
          ? 'আজকের গুরুত্বপূর্ণ টেক ও এআই আপডেট ওয়েব থেকে সার্চ করে সংক্ষেপে জানাও।'
          : 'Search the web for today’s notable technology and AI updates in a brief summary.',
        accent: 'cyan',
        icon: 'globe',
      },
      {
        id: 'next-tasks',
        label: isBn ? 'কাজের তালিকা' : 'Priority Tasks',
        prompt: isBn
          ? 'আমার আজকের অগ্রাধিকার কাজগুলো দেখো এবং পরবর্তী ৩টি ধাপ সাজিয়ে দাও।'
          : 'Review my tasks and organize the next 3 immediate priority steps.',
        accent: 'emerald',
        icon: 'todo',
      },
      {
        id: 'device-ping',
        label: isBn ? 'ডিভাইস লিংক' : 'Device Link',
        prompt: isBn
          ? 'রিমোট ডিভাইস ও অ্যান্ড্রয়েড কানেকশনের বর্তমান অবস্থা চেক করো।'
          : 'Check the current status of connected remote devices and quick actions.',
        accent: 'amber',
        icon: 'phone',
      },
      {
        id: 'quick-code',
        label: isBn ? 'ওয়ার্কফ্লো টিপ' : 'Agent Routing',
        prompt: isBn
          ? 'এই কাজের জন্য কোন এজেন্ট ও ব্রেইন কম্বিনেশন সবচেয়ে ভালো হবে তা বলো।'
          : 'Recommend the best agent and brain pairing for rapid productivity right now.',
        accent: 'rose',
        icon: 'terminal',
      },
      {
        id: 'focus-reset',
        label: isBn ? 'দ্রুত অ্যাকশন প্ল্যান' : 'Rapid Action Plan',
        prompt: isBn
          ? 'আমার বর্তমান লক্ষ্য অনুযায়ী ৩০ সেকেন্ডের একটি দ্রুত অ্যাকশন প্ল্যান তৈরি করো।'
          : 'Create a tight 3-step rapid action plan for my current session.',
        accent: 'cyan',
        icon: 'zap',
      },
      {
        id: 'net-diag',
        label: isBn ? 'নেট ও মেশ চেক' : 'Net & Mesh Check',
        prompt: isBn
          ? 'আমার রেজিস্টার করা অথোরাইজড মেশ নোডগুলোর অবস্থা দেখাও এবং ডোমেইন ডায়াগনস্টিকস কীভাবে চালাব তা সংক্ষেপে বলো।'
          : 'Check my registered authorized mesh nodes and summarize available public network diagnostics.',
        accent: 'teal',
        icon: 'shield',
      },
      {
        id: 'yt-studio-create',
        label: isBn ? 'YT এজেন্ট স্টুডিও' : 'YT Agent Studio',
        prompt: isBn
          ? 'YT Agent-এর মাধ্যমে YT Studio ওপেন করো অথবা ইউটিউব ভিডিও বানানোর ৫টি স্টেজ কীভাবে ব্যবহার করব দেখাও।'
          : 'Open YT Studio via YT Agent and prepare the 5-stage YouTube creator pipeline.',
        accent: 'rose',
        icon: 'video',
      },
      {
        id: 'social-agent-hub',
        label: isBn ? 'Social Hub ওপেন' : 'Social Media Hub',
        prompt: isBn
          ? 'Social Agent-এর মাধ্যমে Social Media Hub ওপেন করো এবং সংযুক্ত সব সোশ্যাল অ্যাকাউন্টের অবস্থা দেখাও।'
          : 'Open Social Media Hub via Social Agent and check connected social media accounts.',
        accent: 'cyan',
        icon: 'share',
      },
      {
        id: 'agent-conference',
        label: isBn ? 'সকল এজেন্ট কনফারেন্স' : 'Agent Conference',
        prompt: isBn
          ? 'সকল এজেন্টকে কনফারেন্সে অ্যাড করো এবং সবার কাজের বিবরণ নিয়ে লাইভ কনফারেন্স শুরু করো।'
          : 'Add all agents to the conference room and start a live briefing chaired by Boss ZARA.',
        accent: 'teal',
        icon: 'users',
      },
    ];
  }, [languageMode]);

  const syncCarouselBounds = useCallback(() => {
    const el = quickCarouselRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    syncCarouselBounds();
    window.addEventListener('resize', syncCarouselBounds);
    return () => window.removeEventListener('resize', syncCarouselBounds);
  }, [syncCarouselBounds, quickCommands, controlsOpen]);

  // Smooth horizontal drag splitter between Main Command Deck & Analysis Box
  useEffect(() => {
    if (!resizingSplit) return;
    const onMove = (ev: PointerEvent) => {
      const container = splitContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pct = ((ev.clientX - rect.left) / rect.width) * 100;
      const clamped = Math.min(76, Math.max(42, Math.round(pct * 10) / 10));
      setLeftSplitPct(clamped);
    };
    const onUp = () => {
      setResizingSplit(false);
      try {
        window.localStorage.setItem('zara_dashboard_split_pct', String(leftSplitPct));
      } catch {
        // Ignore storage error
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp, { once: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [leftSplitPct, resizingSplit]);

  // Drag bottom edge of Analysis Box to shrink or grow vertically
  useEffect(() => {
    if (!resizingAnalysisHeight) return;
    const onMove = (ev: PointerEvent) => {
      const container = splitContainerRef.current;
      if (!container) return;
      const top = container.getBoundingClientRect().top;
      const next = Math.min(760, Math.max(180, Math.round(ev.clientY - top - 56)));
      setAnalysisHeightPx(next);
    };
    const onUp = () => setResizingAnalysisHeight(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp, { once: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [resizingAnalysisHeight]);

  // Drag right edge of workspace frame to freely shrink/expand the dashboard window width
  useEffect(() => {
    if (!resizingFrameWidth) return;
    const onMove = (ev: PointerEvent) => {
      const el = outerFrameRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const nextWidth = Math.min(1540, Math.max(640, Math.round(Math.abs(ev.clientX - centerX) * 2)));
      setCustomWidthPx(nextWidth);
    };
    const onUp = () => setResizingFrameWidth(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp, { once: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [resizingFrameWidth]);

  const applyWindowScaleMode = useCallback(
    (mode: 'compact' | 'standard' | 'expanded') => {
      feedback('click');
      setDeckScale(mode);
      setCustomWidthPx(null);
      try {
        window.localStorage.setItem('zara_dashboard_scale', mode);
      } catch {
        // Ignore storage errors
      }
      const bridge = (
        window as unknown as {
          zaraDesktop?: { setWindowSize?: (m: 'compact' | 'standard' | 'expanded') => void };
        }
      ).zaraDesktop;
      bridge?.setWindowSize?.(mode);
    },
    [feedback],
  );

  const cycleDeckScale = useCallback(() => {
    const next =
      deckScale === 'standard'
        ? 'compact'
        : deckScale === 'compact'
          ? 'expanded'
          : 'standard';
    applyWindowScaleMode(next);
  }, [applyWindowScaleMode, deckScale]);

  const scrollQuickCarousel = useCallback((direction: -1 | 1) => {
    const el = quickCarouselRef.current;
    if (!el) return;
    feedback('click');
    el.scrollBy({ left: direction * 220, behavior: 'smooth' });
  }, [feedback]);

  const analysisKindStyle: Record<AnalysisKind, string> = {
    input: 'border-slate-800 bg-[#08101C] text-slate-200',
    brain: 'border-cyan-500/35 bg-cyan-950/25 text-cyan-100',
    tool: 'border-teal-500/35 bg-teal-950/25 text-teal-100',
    output: 'border-blue-500/35 bg-blue-950/20 text-slate-100',
    warning: 'border-amber-500/40 bg-amber-950/25 text-amber-100',
    error: 'border-rose-500/45 bg-rose-950/30 text-rose-100',
  };

  const activeFrameMaxWidth =
    customWidthPx !== null
      ? `${customWidthPx}px`
      : deckScale === 'compact'
        ? '860px'
        : deckScale === 'expanded'
          ? '1540px'
          : '1280px';
  const effectiveScale =
    customWidthPx !== null
      ? customWidthPx < 960
        ? 'compact'
        : customWidthPx > 1380
          ? 'expanded'
          : 'standard'
      : deckScale;
  const coreHeightPx = effectiveScale === 'compact' ? 175 : effectiveScale === 'expanded' ? 295 : 235;
  const maxCoreWidth =
    effectiveScale === 'compact'
      ? 'max-w-[290px]'
      : effectiveScale === 'expanded'
        ? 'max-w-[430px]'
        : 'max-w-[360px]';

  return (
    <div
      ref={outerFrameRef}
      style={{ maxWidth: activeFrameMaxWidth }}
      className="relative mx-auto w-full px-3 py-3 transition-[max-width] duration-200 sm:px-5 sm:py-4"
    >
      <div
        ref={splitContainerRef}
        className="flex flex-col gap-3 lg:flex-row lg:items-stretch lg:gap-0"
      >
        {/* LEFT + CENTER MECHANICAL CIRCUIT DECK */}
        <div
          className="flex min-w-0 flex-col gap-3 transition-[flex-basis] duration-150 lg:pr-2"
          style={{
            flex: analysisCollapsed ? '1 1 100%' : `0 0 ${leftSplitPct}%`,
          }}
        >
          <div className="relative flex flex-col gap-3 rounded-lg border border-slate-800/90 bg-[#050A13] p-3.5 sm:p-5">
            {/* Clean Unboxed Top Strip + Window Size Control */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
              <div className="flex items-center gap-2 font-mono">
                <span className="text-slate-200">{userName}</span>
                <span aria-hidden="true">·</span>
                <span className="text-cyan-300">{selectedAgent?.name || 'ZARA Core'}</span>
              </div>
              <div className="flex items-center gap-2.5 font-mono">
                <span className="hidden text-slate-400 sm:inline">
                  {activeBrainLabel} · {liveStageLabel}
                </span>
                <button
                  type="button"
                  onClick={cycleDeckScale}
                  title={`Resize window (${effectiveScale} — click to cycle Small / Medium / Large)`}
                  aria-label="Resize dashboard window"
                  className="inline-flex h-7 w-7 items-center justify-center rounded border border-slate-800 bg-[#08101C] text-cyan-300 transition-colors hover:border-cyan-400/60 hover:text-cyan-200"
                >
                  {effectiveScale === 'expanded' ? (
                    <Minimize2 className="h-3.5 w-3.5" />
                  ) : (
                    <Maximize2 className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-start justify-between gap-2 border-y border-slate-800/75 py-2 text-xs">
              <div className="flex min-w-0 flex-1 items-start gap-2.5">
                {(() => {
                  const code = dhakaEnv.weather.weatherCode;
                  if (code !== undefined && code >= 95) {
                    return <CloudLightning className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />;
                  }
                  if (
                    code !== undefined &&
                    ((code >= 51 && code <= 67) || (code >= 80 && code <= 82))
                  ) {
                    return <CloudRain className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" />;
                  }
                  if (code !== undefined && code >= 1 && code <= 48) {
                    return <Cloud className="mt-0.5 h-4 w-4 shrink-0 text-slate-300" />;
                  }
                  return dhakaEnv.weather.isDay ? (
                    <Sun className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                  ) : (
                    <Moon className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" />
                  );
                })()}
                <div className="min-w-0">
                  <p className="font-medium leading-snug text-slate-100">
                    {languageMode === 'en' ? dhakaEnv.welcomeMessageEn : dhakaEnv.welcomeMessageBn}
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
                    Dhaka (Asia/Dhaka) · {languageMode === 'en' ? dhakaEnv.time.clock12En : dhakaEnv.time.clockBn} · {languageMode === 'en' ? dhakaEnv.time.periodLabelEn : dhakaEnv.time.periodLabelBn}
                    {dhakaEnv.weather.available && dhakaEnv.weather.temperatureC !== undefined
                      ? ` · ${dhakaEnv.weather.temperatureC}°C · ${
                          languageMode === 'en'
                            ? dhakaEnv.weather.conditionEn
                            : dhakaEnv.weather.conditionBn
                        }`
                      : ''}
                  </p>
                  {dhakaEnv.systemCheck ? (
                    <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px]">
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          dhakaEnv.systemCheck.readyForWork
                            ? 'text-emerald-300'
                            : 'text-amber-300'
                        }`}
                      >
                        {dhakaEnv.systemCheck.readyForWork ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>
                          {dhakaEnv.systemCheck.readyForWork
                            ? languageMode === 'en'
                              ? 'System Ready for Work'
                              : 'সিস্টেম কাজের জন্য প্রস্তুত'
                            : languageMode === 'en'
                              ? 'Setup Needed'
                              : 'সেটআপ প্রয়োজন'}
                        </span>
                      </span>
                      {dhakaEnv.systemCheck.checks.map((item) => (
                        <span
                          key={item.id}
                          title={languageMode === 'en' ? item.detailEn : item.detailBn}
                          className={`font-mono tabular-nums ${
                            item.ok ? 'text-slate-300' : 'text-amber-300'
                          }`}
                        >
                          · {item.ok ? '✓' : '!'} {languageMode === 'en' ? item.labelEn : item.labelBn}
                        </span>
                      ))}
                    </div>
                  ) : null}

                  {/* Jarvis Real-Time Autonomous Strip */}
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                    <button
                      type="button"
                      onClick={() => {
                        feedback('click');
                        setJarvisPanelOpen((prev) => !prev);
                      }}
                      className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 transition-colors ${
                        jarvisAutonomy?.enabled
                          ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
                          : 'border-slate-700 bg-[#08101C] text-slate-400 hover:border-slate-600'
                      }`}
                    >
                      <Radio className={`h-3 w-3 ${jarvisAutonomy?.enabled ? 'animate-pulse text-cyan-300' : 'text-slate-500'}`} />
                      <span>
                        {jarvisAutonomy?.enabled
                          ? `JARVIS ${jarvisAutonomy.proactivityLevel === 'jarvis_full' ? 'FULL' : jarvisAutonomy.proactivityLevel === 'balanced' ? 'BALANCED' : 'QUIET'}`
                          : 'JARVIS PAUSED'}
                      </span>
                    </button>

                    {jarvisTelemetry && (
                      <span className="rounded border border-slate-800 bg-[#08101C] px-2 py-0.5 text-slate-300 tabular-nums">
                        CPU {jarvisTelemetry.cpuLoadPct}% · RAM {jarvisTelemetry.ramUsedPct}%
                        {jarvisTelemetry.activeProcessName ? ` · App: ${jarvisTelemetry.activeProcessName}` : ''}
                      </span>
                    )}

                    <button
                      type="button"
                      disabled={pulsingJarvis}
                      onClick={() => {
                        feedback('engage');
                        setPulsingJarvis(true);
                        void onTriggerJarvisPulse?.().finally(() => setPulsingJarvis(false));
                      }}
                      title={languageMode === 'en' ? 'Ask Jarvis for proactive check-in right now' : 'জারাকে নিজে থেকে এখনই চেক-ইন করতে বলুন'}
                      className="inline-flex items-center gap-1 rounded border border-teal-500/40 bg-teal-500/10 px-2 py-0.5 text-teal-200 transition-colors hover:bg-teal-500/20 disabled:opacity-50"
                    >
                      {pulsingJarvis ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                      <span>{languageMode === 'en' ? 'Pulse' : 'চেক-ইন'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        feedback('click');
                        setJarvisPanelOpen((prev) => !prev);
                      }}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 transition-colors ${
                        jarvisPanelOpen || activeMissions.length > 0
                          ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                          : 'border-slate-700 bg-[#08101C] text-slate-300 hover:border-cyan-400/45'
                      }`}
                    >
                      <Zap className="h-3 w-3" />
                      <span>
                        {activeMissions.length > 0
                          ? `${activeMissions.length} Active Mission`
                          : `Missions (${jarvisMissions.length}) · Routines (${jarvisRoutines.filter((r) => r.enabled).length})`}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Live Active Mission Progress Tracker (auto-appears while Jarvis runs tasks autonomously) */}
            {activeMissions.length > 0 && (
              <div className="space-y-2 rounded border border-cyan-500/40 bg-[#071324] p-2.5 text-xs">
                {activeMissions.slice(0, 2).map((m) => (
                  <div key={m.id} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-cyan-300" />
                        <span className="truncate font-mono text-[11px] font-semibold text-cyan-100">
                          {m.title}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono text-[10px] text-cyan-300 tabular-nums">
                          {m.progressPct}%
                        </span>
                        <button
                          type="button"
                          onClick={() => void onCancelJarvisMission?.(m.id)}
                          className="rounded border border-rose-500/40 px-1.5 py-0.5 text-[10px] text-rose-200 hover:bg-rose-500/15"
                        >
                          Stop
                        </button>
                      </div>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full bg-gradient-to-r from-cyan-400 to-teal-400 transition-all duration-300"
                        style={{ width: `${Math.max(4, Math.min(100, m.progressPct))}%` }}
                      />
                    </div>
                    <p className="truncate font-mono text-[10px] text-slate-300">
                      {m.currentStepLabel}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {/* Circuit Nodes (Left) -> Animated PCB Traces -> Center Smoke Core */}
            <div className="flex flex-col items-stretch justify-center gap-3 md:flex-row md:items-center md:gap-0">
              {/* LEFT SIDE: 3 Animated Chamfered Nodes (Memory, Brain, Agent) */}
              <div className="flex flex-col justify-center gap-3.5 md:w-[218px] md:shrink-0">
                {/* Node 1: MEMORY */}
                <motion.button
                  type="button"
                  initial={{ opacity: 0, x: -16 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.35, delay: 0.04, ease: [0.16, 1, 0.3, 1] }}
                  whileHover={{ x: 5, scale: 1.02 }}
                  whileTap={{ scale: 0.985 }}
                  onClick={() => {
                    feedback(openModule === 'memory' ? 'disengage' : 'engage');
                    setOpenModule((prev) => (prev === 'memory' ? null : 'memory'));
                  }}
                  className={`animate-zara-node-breathe mech-chamfer-sm group relative overflow-hidden p-[1px] text-left transition-colors ${
                    openModule === 'memory' ? 'bg-cyan-400' : 'bg-cyan-500/55 hover:bg-cyan-400/90'
                  }`}
                >
                  <div className="mech-chamfer-sm relative flex items-center justify-between gap-2 overflow-hidden bg-[#071120] px-3.5 py-2.5">
                    <span
                      aria-hidden="true"
                      className="animate-zara-module-sweep pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-cyan-400/35 to-transparent"
                    />
                    <div className="relative flex min-w-0 items-center gap-2.5">
                      <Brain className="h-4 w-4 shrink-0 text-cyan-400 transition-transform duration-300 group-hover:scale-110" />
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-semibold tracking-wider text-slate-100">
                          MEMORY
                        </p>
                        <p className="truncate font-mono text-[10px] text-cyan-300/80 tabular-nums">
                          {memories.length} stored
                        </p>
                      </div>
                    </div>
                    <ChevronRight
                      className={`relative h-3.5 w-3.5 shrink-0 text-cyan-400/75 transition-transform ${
                        openModule === 'memory' ? 'rotate-90' : 'group-hover:translate-x-0.5'
                      }`}
                    />
                  </div>
                </motion.button>

                {/* Node 2: BRAIN */}
                <motion.button
                  type="button"
                  initial={{ opacity: 0, x: -16 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.35, delay: 0.11, ease: [0.16, 1, 0.3, 1] }}
                  whileHover={{ x: 5, scale: 1.02 }}
                  whileTap={{ scale: 0.985 }}
                  style={{ animationDelay: '0.6s' }}
                  onClick={() => {
                    feedback(openModule === 'brain' ? 'disengage' : 'engage');
                    setOpenModule((prev) => (prev === 'brain' ? null : 'brain'));
                  }}
                  className={`animate-zara-node-breathe mech-chamfer-sm group relative overflow-hidden p-[1px] text-left transition-colors ${
                    openModule === 'brain' ? 'bg-emerald-400' : 'bg-emerald-500/55 hover:bg-emerald-400/90'
                  }`}
                >
                  <div className="mech-chamfer-sm relative flex items-center justify-between gap-2 overflow-hidden bg-[#071120] px-3.5 py-2.5">
                    <span
                      aria-hidden="true"
                      style={{ animationDelay: '0.8s' }}
                      className="animate-zara-module-sweep pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-emerald-400/35 to-transparent"
                    />
                    <div className="relative flex min-w-0 items-center gap-2.5">
                      <Cpu className="h-4 w-4 shrink-0 text-emerald-400 transition-transform duration-300 group-hover:rotate-12" />
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-semibold tracking-wider text-slate-100">
                          BRAIN
                        </p>
                        <p className="truncate font-mono text-[10px] text-emerald-300/80 tabular-nums">
                          {activeBrainLabel} · {readyBrainsCount}/{brains.length || 5}
                        </p>
                      </div>
                    </div>
                    <ChevronRight
                      className={`relative h-3.5 w-3.5 shrink-0 text-emerald-400/75 transition-transform ${
                        openModule === 'brain' ? 'rotate-90' : 'group-hover:translate-x-0.5'
                      }`}
                    />
                  </div>
                </motion.button>

                {/* Node 3: AGENT */}
                <motion.button
                  type="button"
                  initial={{ opacity: 0, x: -16 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.35, delay: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  whileHover={{ x: 5, scale: 1.02 }}
                  whileTap={{ scale: 0.985 }}
                  style={{ animationDelay: '1.2s' }}
                  onClick={() => {
                    feedback(openModule === 'agent' ? 'disengage' : 'engage');
                    setOpenModule((prev) => (prev === 'agent' ? null : 'agent'));
                  }}
                  className={`animate-zara-node-breathe mech-chamfer-sm group relative overflow-hidden p-[1px] text-left transition-colors ${
                    openModule === 'agent' ? 'bg-rose-400' : 'bg-rose-500/55 hover:bg-rose-400/90'
                  }`}
                >
                  <div className="mech-chamfer-sm relative flex items-center justify-between gap-2 overflow-hidden bg-[#071120] px-3.5 py-2.5">
                    <span
                      aria-hidden="true"
                      style={{ animationDelay: '1.6s' }}
                      className="animate-zara-module-sweep pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-rose-400/35 to-transparent"
                    />
                    <div className="relative flex min-w-0 items-center gap-2.5">
                      <Bot className="h-4 w-4 shrink-0 text-rose-400 transition-transform duration-300 group-hover:scale-110" />
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-semibold tracking-wider text-slate-100">
                          AGENT
                        </p>
                        <p className="truncate font-mono text-[10px] text-rose-300/80">
                          {selectedAgent?.name || 'ZARA Core'}
                        </p>
                      </div>
                    </div>
                    <ChevronRight
                      className={`relative h-3.5 w-3.5 shrink-0 text-rose-400/75 transition-transform ${
                        openModule === 'agent' ? 'rotate-90' : 'group-hover:translate-x-0.5'
                      }`}
                    />
                  </div>
                </motion.button>
              </div>

              {/* SVG ANIMATED PCB CIRCUIT BUS LINES + FLOWING SIGNAL PACKETS TO CENTER CORE */}
              <div className="hidden h-[230px] w-16 shrink-0 md:block lg:w-24" aria-hidden="true">
                <svg viewBox="0 0 96 230" className="h-full w-full" preserveAspectRatio="none">
                  {/* Memory -> Center Top Port (Cyan) */}
                  <path
                    id="zara-pcb-mem"
                    d="M 0 38 L 36 38 L 56 78 L 96 78"
                    fill="none"
                    stroke="rgba(34, 211, 238, 0.24)"
                    strokeWidth="1.5"
                  />
                  <path
                    d="M 0 38 L 36 38 L 56 78 L 96 78"
                    fill="none"
                    stroke={openModule === 'memory' ? '#22d3ee' : 'rgba(34, 211, 238, 0.85)'}
                    strokeWidth={openModule === 'memory' ? '2.2' : '1.6'}
                    className="animate-zara-pcb-flow"
                  />
                  <circle r="3" fill="#67e8f9">
                    <animateMotion dur="2.1s" repeatCount="indefinite" path="M 0 38 L 36 38 L 56 78 L 96 78" />
                  </circle>
                  <circle cx="0" cy="38" r="3" fill="#22d3ee" />
                  <circle cx="96" cy="78" r="3" fill="#22d3ee" />

                  {/* Brain -> Center Middle Port (Emerald) */}
                  <path
                    id="zara-pcb-brain"
                    d="M 0 115 L 96 115"
                    fill="none"
                    stroke="rgba(52, 211, 153, 0.24)"
                    strokeWidth="1.5"
                  />
                  <path
                    d="M 0 115 L 96 115"
                    fill="none"
                    stroke={openModule === 'brain' ? '#34d399' : 'rgba(52, 211, 153, 0.85)'}
                    strokeWidth={openModule === 'brain' ? '2.2' : '1.6'}
                    className="animate-zara-pcb-flow"
                  />
                  <circle r="3" fill="#6ee7b7">
                    <animateMotion dur="1.8s" begin="0.4s" repeatCount="indefinite" path="M 0 115 L 96 115" />
                  </circle>
                  <circle cx="0" cy="115" r="3" fill="#34d399" />
                  <circle cx="96" cy="115" r="3" fill="#34d399" />

                  {/* Agent -> Center Bottom Port (Crimson/Rose) */}
                  <path
                    id="zara-pcb-agent"
                    d="M 0 192 L 36 192 L 56 152 L 96 152"
                    fill="none"
                    stroke="rgba(251, 113, 133, 0.24)"
                    strokeWidth="1.5"
                  />
                  <path
                    d="M 0 192 L 36 192 L 56 152 L 96 152"
                    fill="none"
                    stroke={openModule === 'agent' ? '#fb7185' : 'rgba(251, 113, 133, 0.85)'}
                    strokeWidth={openModule === 'agent' ? '2.2' : '1.6'}
                    className="animate-zara-pcb-flow"
                  />
                  <circle r="3" fill="#fda4af">
                    <animateMotion dur="2.3s" begin="0.9s" repeatCount="indefinite" path="M 0 192 L 36 192 L 56 152 L 96 152" />
                  </circle>
                  <circle cx="0" cy="192" r="3" fill="#fb7185" />
                  <circle cx="96" cy="152" r="3" fill="#fb7185" />
                </svg>
              </div>

              {/* CENTER STAGE: Chamfered Mechanical Smoke Core with Voice-Synced Pulse Glow */}
              <div className="relative flex flex-1 justify-center">
                <div
                  ref={coreGlowRef}
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-0 mx-auto ${maxCoreWidth} rounded-2xl transition-opacity duration-150`}
                  style={{
                    background: `radial-gradient(circle at 50% 45%, ${design.accentColor}44, transparent 70%)`,
                    opacity: 0.08,
                  }}
                />
                <div
                  className={`mech-chamfer relative w-full ${maxCoreWidth} p-[1px] transition-all duration-200`}
                  style={{
                    backgroundColor: speaking
                      ? design.accentColor
                      : visualPhase === 'listening'
                        ? design.secondaryColor
                        : 'rgba(34, 211, 238, 0.42)',
                  }}
                >
                  <div className="mech-chamfer relative flex flex-col items-center justify-between bg-[#050B16] px-4 py-4">
                    <div className="w-full">
                      <VoiceVisualizer
                        variant="stage"
                        phase={visualPhase}
                        audioElement={activeAudioEl}
                        fallbackLevel={
                          speaking
                            ? fallbackLevel
                            : geminiVoice.isListening
                              ? geminiVoice.audioLevel
                              : micLevel
                        }
                        voiceLabel={defaultVoice}
                        stylePreset="smoke"
                        heightPx={coreHeightPx}
                        accentColor={design.accentColor}
                        secondaryColor={design.secondaryColor}
                        housingGlowRef={coreGlowRef}
                        onCoreClick={() => {
                          feedback(speaking ? 'disengage' : 'engage');
                          if (speaking) {
                            stopSpeaking();
                            return;
                          }
                          if (autoListen && autoVoice.permissionBlocked) {
                            void autoVoice.activate();
                            return;
                          }
                          if (autoListen && autoVoice.isSpeechDetected) {
                            autoVoice.flushNow();
                            return;
                          }
                          autoVoice.pauseForManual();
                          geminiVoice.start(true);
                        }}
                      />
                    </div>

                    <p className="mt-1 font-mono text-xs text-cyan-200">{corePhaseText}</p>

                    <div className="mt-3 flex w-full items-center justify-center gap-2">
                      {speaking ? (
                        <button
                          type="button"
                          onClick={() => {
                            feedback('disengage');
                            stopSpeaking();
                            if (!autoListen) {
                              autoVoice.pauseForManual();
                              geminiVoice.start(true);
                            }
                          }}
                          className="mech-chamfer-sm bg-rose-500/85 p-[1px] transition-colors hover:bg-rose-400"
                        >
                          <span className="mech-chamfer-sm inline-flex items-center gap-2 bg-[#1B0A10] px-5 py-1.5 font-mono text-xs font-semibold tracking-wider text-rose-200 whitespace-nowrap">
                            <Square className="h-3 w-3" />
                            <span>TERMINATE</span>
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            feedback('engage');
                            if (autoListen && autoVoice.permissionBlocked) {
                              void autoVoice.activate();
                              return;
                            }
                            if (autoListen && autoVoice.isSpeechDetected) {
                              autoVoice.flushNow();
                              return;
                            }
                            autoVoice.pauseForManual();
                            geminiVoice.start(true);
                          }}
                          disabled={streaming || geminiVoice.isTranscribing || transcribingAuto}
                          className="mech-chamfer-sm bg-cyan-400/60 p-[1px] transition-colors hover:bg-cyan-300 disabled:opacity-45"
                        >
                          <span className="mech-chamfer-sm inline-flex items-center gap-2 bg-[#071526] px-5 py-1.5 font-mono text-xs font-semibold tracking-wider text-cyan-100 whitespace-nowrap">
                            {geminiVoice.isTranscribing || transcribingAuto ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-300" />
                            ) : (
                              <Mic className="h-3.5 w-3.5 text-cyan-300" />
                            )}
                            <span>VOICE LINK</span>
                          </span>
                        </button>
                      )}

                      {/* Single Toggle Icon Button that reveals/hides ALL Dashboard Controls & Shortcut Buttons */}
                      <button
                        type="button"
                        onClick={() => {
                          feedback('toggle');
                          setControlsOpen((prev) => !prev);
                        }}
                        aria-expanded={controlsOpen}
                        aria-label={controlsOpen ? 'Hide dashboard buttons' : 'Show dashboard buttons'}
                        title={
                          controlsOpen
                            ? languageMode === 'en'
                              ? 'Hide controls & shortcuts'
                              : 'বাটনগুলো লুকান'
                            : languageMode === 'en'
                              ? 'Open controls, keyboard & quick actions'
                              : 'ড্যাশবোর্ড বাটন ও শর্টকাট দেখুন'
                        }
                        className={`mech-chamfer-sm p-[1px] transition-colors ${
                          controlsOpen
                            ? 'bg-cyan-400'
                            : 'bg-slate-600/70 hover:bg-cyan-400/80'
                        }`}
                      >
                        <span
                          className={`mech-chamfer-sm inline-flex h-8 w-9 items-center justify-center transition-colors ${
                            controlsOpen
                              ? 'bg-cyan-500/20 text-cyan-200'
                              : 'bg-[#071526] text-slate-300 hover:text-cyan-200'
                          }`}
                        >
                          <LayoutGrid className="h-4 w-4" />
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Collapsible Controls & Quick Commands Dock (Hidden by default inside the single Grid icon above) */}
            <AnimatePresence initial={false}>
              {controlsOpen && (
                <motion.div
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-3 border-t border-slate-800/75 pt-3"
                >
                  {/* Quick-Action Prompt Chips Carousel */}
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => scrollQuickCarousel(-1)}
                      disabled={!canScrollLeft}
                      aria-label="Scroll quick commands left"
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded border border-slate-800 bg-[#08101C] text-slate-300 transition-colors hover:border-cyan-400/50 hover:text-cyan-200 disabled:opacity-30"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>

                    <div
                      ref={quickCarouselRef}
                      onScroll={syncCarouselBounds}
                      role="region"
                      aria-label="Quick mechanical commands"
                      className="no-scrollbar flex min-w-0 flex-1 items-center gap-2 overflow-x-auto scroll-smooth py-0.5"
                    >
                      {quickCommands.map((cmd) => {
                        const busy = streaming || geminiVoice.isTranscribing || transcribingAuto;
                        const borderBg =
                          cmd.accent === 'emerald'
                            ? 'bg-emerald-500/40 hover:bg-emerald-400/75'
                            : cmd.accent === 'teal'
                              ? 'bg-teal-500/40 hover:bg-teal-400/75'
                              : cmd.accent === 'rose'
                                ? 'bg-rose-500/40 hover:bg-rose-400/75'
                                : cmd.accent === 'amber'
                                  ? 'bg-amber-500/40 hover:bg-amber-400/75'
                                  : 'bg-cyan-500/40 hover:bg-cyan-400/75';
                        const iconTone =
                          cmd.accent === 'emerald'
                            ? 'text-emerald-300'
                            : cmd.accent === 'teal'
                              ? 'text-teal-300'
                              : cmd.accent === 'rose'
                                ? 'text-rose-300'
                                : cmd.accent === 'amber'
                                  ? 'text-amber-300'
                                  : 'text-cyan-300';
                        const IconComp =
                          cmd.icon === 'brain'
                            ? Brain
                            : cmd.icon === 'globe'
                              ? Globe
                              : cmd.icon === 'todo'
                                ? ListTodo
                                : cmd.icon === 'cpu'
                                  ? Cpu
                                  : cmd.icon === 'phone'
                                    ? Smartphone
                                    : cmd.icon === 'terminal'
                                      ? Terminal
                                      : cmd.icon === 'shield'
                                        ? ShieldCheck
                                        : cmd.icon === 'video'
                                          ? Clapperboard
                                          : cmd.icon === 'share'
                                            ? Share2
                                            : cmd.icon === 'users'
                                              ? Users
                                              : cmd.icon === 'heart'
                                                ? Heart
                                                : Zap;

                        return (
                          <button
                            key={cmd.id}
                            type="button"
                            disabled={busy}
                            title={cmd.prompt}
                            onClick={() => {
                              feedback('engage');
                              void sendCommand(cmd.prompt);
                            }}
                            className={`mech-chamfer-sm shrink-0 p-[1px] transition-colors disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-cyan-400 ${borderBg}`}
                          >
                            <span className="mech-chamfer-sm inline-flex items-center gap-1.5 bg-[#071120] px-3.5 py-2 font-mono text-[11px] font-medium text-slate-100 whitespace-nowrap">
                              <IconComp className={`h-3.5 w-3.5 shrink-0 ${iconTone}`} />
                              <span>{cmd.label}</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => scrollQuickCarousel(1)}
                      disabled={!canScrollRight}
                      aria-label="Scroll quick commands right"
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded border border-slate-800 bg-[#08101C] text-slate-300 transition-colors hover:border-cyan-400/50 hover:text-cyan-200 disabled:opacity-30"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>

                  {/* All Dashboard Control Buttons (Mic, Voice, Sight, Output Mode, SFX, Haptic, System Check, Welcome Voice, Language, Window Presets, Keyboard) */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/75 pt-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          feedback('toggle');
                          void onToggleAutoListen(!autoListen);
                        }}
                        className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                          autoListen
                            ? 'border-teal-500/45 bg-teal-500/15 text-teal-200'
                            : 'border-slate-700 bg-[#0A111D] text-slate-300'
                        }`}
                      >
                        {autoListen ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
                        <span>{autoListen ? 'Mic On' : 'Mic Off'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          feedback('toggle');
                          void onToggleAutoSpeak(!autoSpeak);
                        }}
                        className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                          autoSpeak
                            ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200'
                            : 'border-slate-700 bg-[#0A111D] text-slate-300'
                        }`}
                      >
                        {autoSpeak ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                        <span>{autoSpeak ? 'Voice On' : 'Muted'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (webcamActive) stopWebcamSight();
                          else void startWebcamSight();
                        }}
                        className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                          webcamActive
                            ? 'border-rose-500/45 bg-rose-500/15 text-rose-200'
                            : 'border-slate-700 bg-[#0A111D] text-slate-300 hover:border-slate-600'
                        }`}
                      >
                        {webcamActive ? <Video className="h-3.5 w-3.5" /> : <VideoOff className="h-3.5 w-3.5" />}
                        <span>{webcamActive ? 'Sight On' : 'Sight Off'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          feedback('toggle');
                          void onChangeOutputMode(outputMode === 'voice' ? 'text' : 'voice');
                        }}
                        className="rounded border border-slate-700 bg-[#0A111D] px-2.5 py-1.5 text-xs text-slate-300 hover:border-slate-600 whitespace-nowrap shrink-0"
                      >
                        {outputMode === 'voice' ? 'Voice Mode' : 'Text Mode'}
                      </button>

                      <button
                        type="button"
                        onClick={toggleMechSfx}
                        aria-pressed={mechPrefs.sfxEnabled}
                        title="Toggle mechanical sci-fi button sound effects"
                        className={`inline-flex min-h-[34px] items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          mechPrefs.sfxEnabled
                            ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200'
                            : 'border-slate-700 bg-[#0A111D] text-slate-400'
                        }`}
                      >
                        <AudioLines className="h-3.5 w-3.5" />
                        <span>{mechPrefs.sfxEnabled ? 'SFX On' : 'SFX Off'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={toggleMechHaptics}
                        aria-pressed={mechPrefs.hapticsEnabled}
                        title="Toggle tactile haptic feedback"
                        className={`inline-flex min-h-[34px] items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          mechPrefs.hapticsEnabled
                            ? 'border-teal-500/45 bg-teal-500/15 text-teal-200'
                            : 'border-slate-700 bg-[#0A111D] text-slate-400'
                        }`}
                      >
                        <Vibrate className="h-3.5 w-3.5" />
                        <span>{mechPrefs.hapticsEnabled ? 'Haptic On' : 'Haptic Off'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={refreshingDhakaEnv}
                        onClick={() => void recheckDhakaSystem(true)}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded border border-slate-700 bg-[#08101C] px-2.5 py-1.5 text-xs font-medium text-emerald-200 transition-colors hover:border-emerald-400/50 disabled:opacity-60 whitespace-nowrap shrink-0"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${refreshingDhakaEnv ? 'animate-spin' : ''}`} />
                        <span>{languageMode === 'en' ? 'System Check' : 'সিস্টেম চেক'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          feedback('click');
                          const text =
                            languageMode === 'en'
                              ? dhakaEnv.welcomeMessageEn
                              : dhakaEnv.welcomeMessageBn;
                          void speakReply(text);
                        }}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded border border-slate-700 bg-[#08101C] px-2.5 py-1.5 text-xs font-medium text-cyan-200 transition-colors hover:border-cyan-400/50 whitespace-nowrap shrink-0"
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                        <span>{languageMode === 'en' ? 'Welcome Voice' : 'স্বাগতম শুনুন'}</span>
                      </button>

                      <select
                        value={languageMode}
                        onChange={(e) => {
                          feedback('toggle');
                          void onChangeLanguage(e.target.value as LanguageMode);
                        }}
                        aria-label="Language"
                        className="min-h-[34px] rounded border border-slate-700 bg-[#0A111D] px-2 py-1.5 text-xs text-slate-200"
                      >
                        <option value="bn">বাংলা</option>
                        <option value="auto">Auto</option>
                        <option value="en">EN</option>
                      </select>

                      <div className="inline-flex items-center rounded border border-slate-700 bg-[#08101C] p-0.5 text-[11px]">
                        {(['compact', 'standard', 'expanded'] as const).map((sz) => (
                          <button
                            key={sz}
                            type="button"
                            onClick={() => applyWindowScaleMode(sz)}
                            className={`rounded px-2 py-1 capitalize transition-colors whitespace-nowrap ${
                              effectiveScale === sz
                                ? 'bg-cyan-500/20 text-cyan-200'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {sz === 'compact' ? 'Small' : sz === 'expanded' ? 'Large' : 'Medium'}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Keyboard Icon Toggle */}
                    <button
                      type="button"
                      onClick={() => {
                        feedback(textBoxOpen ? 'disengage' : 'engage');
                        setTextBoxOpen((prev) => !prev);
                      }}
                      aria-expanded={textBoxOpen}
                      aria-label={textBoxOpen ? 'Close chat box' : 'Open chat box'}
                      title={textBoxOpen ? 'Hide chat box' : 'Open chat box'}
                      className={`inline-flex min-h-[34px] items-center gap-2 rounded border px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        textBoxOpen
                          ? 'border-cyan-400 bg-cyan-500/15 text-cyan-200'
                          : 'border-slate-700 bg-[#0A111D] text-slate-200 hover:border-cyan-400/50'
                      }`}
                    >
                      <Keyboard className="h-4 w-4 text-cyan-400" />
                      <span>{textBoxOpen ? 'Hide Chat' : 'Keyboard'}</span>
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {(autoVoice.permissionBlocked || autoVoice.needsGesture) && autoListen && (
              <button
                type="button"
                onClick={() => {
                  feedback('engage');
                  void autoVoice.activate();
                }}
                className="flex w-full items-center justify-center gap-2 rounded border border-cyan-500/45 bg-cyan-500/10 px-3 py-2 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20"
              >
                <Mic className="h-3.5 w-3.5" />
                <span>Hands-Free Voice চালু করতে ১ বার ক্লিক করুন</span>
              </button>
            )}

            <GeminiVoiceOverlay
              phase={
                geminiVoice.phase !== 'idle'
                  ? geminiVoice.phase
                  : autoVoiceOverlayActive
                    ? transcribingAuto
                      ? 'transcribing'
                      : 'listening'
                    : 'idle'
              }
              engine={
                geminiVoice.phase !== 'idle'
                  ? geminiVoice.engine
                  : autoVoice.engine === 'live-speech'
                    ? 'live-speech'
                    : 'gemini-audio'
              }
              audioLevel={geminiVoice.phase !== 'idle' ? geminiVoice.audioLevel : micLevel}
              speechDetected={
                geminiVoice.phase !== 'idle'
                  ? geminiVoice.speechDetected
                  : autoVoice.isSpeechDetected
              }
              onSendNow={() => {
                feedback('engage');
                if (geminiVoice.phase !== 'idle') geminiVoice.finishNow(true);
                else autoVoice.flushNow();
              }}
              onCancel={() => {
                feedback('disengage');
                if (geminiVoice.phase !== 'idle') geminiVoice.cancel();
                else autoVoice.cancelCurrent();
              }}
            />
          </div>

          {/* Expandable Jarvis Autonomy, Background Missions & Scheduled Routines Panel */}
          {jarvisPanelOpen && (
            <div className="animate-zara-panel space-y-3 rounded-lg border border-cyan-500/40 bg-[#050A13] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                <div className="flex items-center gap-2">
                  <Radio className="h-4 w-4 text-cyan-400" />
                  <span className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-100">
                    JARVIS AUTONOMOUS ENGINE
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  {(['jarvis_full', 'balanced', 'quiet'] as JarvisProactivityLevel[]).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => {
                        feedback('toggle');
                        void onUpdateJarvisAutonomy?.({ enabled: true, proactivityLevel: lvl });
                      }}
                      className={`rounded border px-2 py-1 font-mono transition-colors ${
                        jarvisAutonomy?.enabled && jarvisAutonomy.proactivityLevel === lvl
                          ? 'border-cyan-400 bg-cyan-500/20 text-cyan-100'
                          : 'border-slate-700 bg-[#08101C] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lvl === 'jarvis_full' ? 'Jarvis Full' : lvl === 'balanced' ? 'Balanced' : 'Quiet'}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      feedback('toggle');
                      void onUpdateJarvisAutonomy?.({
                        liveVoiceUpdates: !(jarvisAutonomy?.liveVoiceUpdates ?? true),
                      });
                    }}
                    className={`rounded border px-2 py-1 font-mono ${
                      jarvisAutonomy?.liveVoiceUpdates
                        ? 'border-teal-400/55 bg-teal-500/15 text-teal-200'
                        : 'border-slate-700 bg-[#08101C] text-slate-400'
                    }`}
                  >
                    {jarvisAutonomy?.liveVoiceUpdates ? 'Live Voice: ON' : 'Live Voice: OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setJarvisPanelOpen(false)}
                    aria-label="Close Jarvis panel"
                    className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Start Autonomous Background Mission */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const g = missionGoalInput.trim();
                  if (!g) return;
                  feedback('engage');
                  setMissionGoalInput('');
                  void onStartJarvisMission?.(g);
                }}
                className="flex flex-col gap-2 sm:flex-row"
              >
                <input
                  type="text"
                  value={missionGoalInput}
                  onChange={(e) => setMissionGoalInput(e.target.value)}
                  placeholder={
                    languageMode === 'en'
                      ? 'Assign autonomous mission (ZARA plans, executes & reports live)...'
                      : 'স্বয়ংক্রিয় মিশন দিন (জারা নিজে পরিকল্পনা করে ধাপে ধাপে সম্পন্ন করবে)...'
                  }
                  className="min-w-0 flex-1 rounded border border-slate-700 bg-[#08101C] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!missionGoalInput.trim()}
                  className="inline-flex items-center justify-center gap-1.5 rounded bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-45 whitespace-nowrap"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{languageMode === 'en' ? 'Launch Mission' : 'মিশন চালু'}</span>
                </button>
              </form>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {/* Recent Autonomous Missions */}
                <div className="space-y-1.5">
                  <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Autonomous Missions ({jarvisMissions.length})
                  </p>
                  {jarvisMissions.length === 0 ? (
                    <p className="rounded border border-slate-800 bg-[#08101C] px-3 py-2 text-[11px] text-slate-500">
                      {languageMode === 'en'
                        ? 'No missions launched yet.'
                        : 'এখনও কোনো স্বয়ংক্রিয় মিশন চালানো হয়নি।'}
                    </p>
                  ) : (
                    <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
                      {jarvisMissions.slice(0, 5).map((m) => (
                        <div
                          key={m.id}
                          className="rounded border border-slate-800 bg-[#08101C] px-2.5 py-2 text-[11px]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-medium text-slate-100">{m.title}</span>
                            <span
                              className={`font-mono text-[10px] shrink-0 ${
                                m.status === 'completed'
                                  ? 'text-emerald-400'
                                  : m.status === 'failed' || m.status === 'cancelled'
                                    ? 'text-rose-400'
                                    : 'text-cyan-300'
                              }`}
                            >
                              {m.status === 'running' ? `${m.progressPct}%` : m.status}
                            </span>
                          </div>
                          <p className="mt-0.5 line-clamp-2 text-[10px] text-slate-400">
                            {m.resultSummary || m.error || m.currentStepLabel}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Scheduled & Event Routines */}
                <div className="space-y-1.5">
                  <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Scheduled Routines ({jarvisRoutines.length})
                  </p>
                  <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
                    {jarvisRoutines.map((rt) => (
                      <div
                        key={rt.id}
                        className="flex items-center justify-between gap-2 rounded border border-slate-800 bg-[#08101C] px-2.5 py-2 text-[11px]"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-slate-100">{rt.name}</p>
                          <p className="truncate text-[10px] text-slate-400">
                            {rt.triggerType === 'daily_time'
                              ? `Daily @ ${rt.dailyTime || '09:00'} Dhaka`
                              : rt.triggerType === 'interval'
                                ? `Every ${rt.intervalMinutes || 60}m`
                                : rt.eventType || 'Event'}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => void onRunJarvisRoutine?.(rt.id)}
                            title="Run routine now"
                            className="rounded border border-cyan-500/40 px-2 py-0.5 font-mono text-[10px] text-cyan-200 hover:bg-cyan-500/15"
                          >
                            Run
                          </button>
                          <button
                            type="button"
                            onClick={() => void onToggleJarvisRoutine?.(rt.id, !rt.enabled)}
                            className={`rounded border px-2 py-0.5 font-mono text-[10px] ${
                              rt.enabled
                                ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200'
                                : 'border-slate-700 text-slate-400'
                            }`}
                          >
                            {rt.enabled ? 'ON' : 'OFF'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Expandable Inspector Deck for Left Module (Memory / Brain / Agent) */}
          {openModule && (
            <div className="animate-zara-panel rounded-lg border border-slate-800 bg-[#050A13] p-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                <span className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-100">
                  {openModule === 'memory'
                    ? `Memory (${memories.length})`
                    : openModule === 'brain'
                      ? `Brain Routing (${readyBrainsCount}/${brains.length || 5} Ready)`
                      : `Agent Selector (${agents.length})`}
                </span>
                <div className="flex items-center gap-2">
                  {openModule === 'brain' && (
                    <button
                      type="button"
                      onClick={() => {
                        feedback('click');
                        onOpenBrainWizard();
                      }}
                      className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/20 whitespace-nowrap"
                    >
                      <SlidersHorizontal className="h-3 w-3" />
                      <span>Configure</span>
                    </button>
                  )}
                  {openModule === 'memory' && (
                    <button
                      type="button"
                      onClick={() => {
                        feedback('click');
                        onNavigate('memory');
                      }}
                      className="text-[11px] font-medium text-cyan-300 hover:underline whitespace-nowrap"
                    >
                      Open Memory Core
                    </button>
                  )}
                  {openModule === 'agent' && (
                    <button
                      type="button"
                      onClick={() => {
                        feedback('click');
                        onNavigate('agents');
                      }}
                      className="text-[11px] font-medium text-cyan-300 hover:underline whitespace-nowrap"
                    >
                      Manage Agents
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      feedback('disengage');
                      setOpenModule(null);
                    }}
                    aria-label="Close panel"
                    className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {openModule === 'memory' && (
                <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {memories.length === 0 ? (
                    <p className="text-xs text-slate-400">No saved memories yet.</p>
                  ) : (
                    memories.slice(0, 4).map((m) => (
                      <div key={m.id} className="rounded border border-slate-800 bg-[#08101C] px-3 py-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-medium text-slate-100">{m.title}</span>
                          <span className="font-mono text-[10px] text-cyan-400 shrink-0">{m.category}</span>
                        </div>
                        <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-400">{m.content}</p>
                      </div>
                    ))
                  )}
                </div>
              )}

              {openModule === 'brain' && (
                <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {brains.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => {
                        feedback('click');
                        onOpenBrainWizard();
                      }}
                      className={`flex items-center justify-between rounded border px-3 py-2 text-left text-xs ${
                        b.id === primaryBrain
                          ? 'border-emerald-500/45 bg-emerald-500/10 text-emerald-100'
                          : 'border-slate-800 bg-[#08101C] text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <span className="truncate font-medium">{b.name}</span>
                      <span
                        className={`font-mono text-[10px] shrink-0 ${
                          b.status === 'ready'
                            ? 'text-emerald-400'
                            : b.status === 'disabled'
                              ? 'text-slate-500'
                              : 'text-amber-400'
                        }`}
                      >
                        {b.status === 'ready' ? 'Ready' : b.status === 'disabled' ? 'Off' : 'Key'}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {openModule === 'agent' && (
                <div className="mt-2.5 space-y-2.5">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {agents.map((ag) => {
                      const active = (selectedAgent?.id || 'zara-core') === ag.id;
                      const paused = ag.enabled === false;
                      return (
                        <button
                          key={ag.id}
                          type="button"
                          disabled={paused}
                          onClick={() => {
                            feedback('click');
                            setActiveAgentId(ag.id);
                            pushAnalysis('brain', 'Agent Selected', `Active agent: ${ag.name} (${ag.role})`);
                          }}
                          className={`flex items-center justify-between gap-2 rounded border px-3 py-2 text-left text-xs disabled:opacity-45 ${
                            active
                              ? 'border-rose-400/50 bg-rose-500/10 text-rose-100'
                              : 'border-slate-800 bg-[#08101C] text-slate-300 hover:border-slate-700'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium">
                              {ag.name}
                              {paused ? ' (Paused)' : ''}
                            </p>
                            <p className="truncate text-[10px] text-slate-400">{ag.role}</p>
                          </div>
                          {active && <Check className="h-3.5 w-3.5 shrink-0 text-rose-400" />}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        feedback('click');
                        if (onOpenConference) onOpenConference();
                        else onNavigate('conference');
                      }}
                      className="inline-flex items-center gap-1.5 rounded border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/20"
                    >
                      <Users className="h-3.5 w-3.5" />
                      <span>Open Conference</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        feedback('click');
                        onNavigate('social-hub');
                      }}
                      className="inline-flex items-center gap-1.5 rounded border border-blue-500/40 bg-blue-500/10 px-3 py-1.5 text-[11px] font-medium text-blue-200 hover:bg-blue-500/20"
                    >
                      <Share2 className="h-3.5 w-3.5" />
                      <span>Social Media Hub</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        feedback('click');
                        onNavigate('yt-studio');
                      }}
                      className="inline-flex items-center gap-1.5 rounded border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-[11px] font-medium text-rose-200 hover:bg-rose-500/20"
                    >
                      <Clapperboard className="h-3.5 w-3.5" />
                      <span>Launch YT Agent Studio</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Collapsible & Resizable Chat Box (Opened via Controls -> Keyboard or Voice Command) */}
          {textBoxOpen && (
            <div className="animate-zara-panel rounded-lg border border-cyan-500/40 bg-[#050A13] p-3.5">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <span className="font-mono text-xs font-semibold text-cyan-200">
                  CHAT BOX · {selectedAgent?.name || 'ZARA'}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      feedback('click');
                      setChatHeightPx((prev) => (prev <= 180 ? 280 : prev >= 280 ? 380 : 150));
                    }}
                    title="Resize chat box height"
                    aria-label="Resize chat box"
                    className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-cyan-200"
                  >
                    {chatHeightPx >= 280 ? (
                      <Minimize2 className="h-3.5 w-3.5" />
                    ) : (
                      <Maximize2 className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      feedback('disengage');
                      setTextBoxOpen(false);
                    }}
                    aria-label="Close chat box"
                    className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div
                ref={chatScrollRef}
                style={{ maxHeight: `${chatHeightPx}px` }}
                className="mt-2.5 space-y-2 overflow-y-auto pr-1 transition-[max-height] duration-150"
              >
                {recentMessages.length === 0 && !streamPreview ? (
                  <p className="py-4 text-center text-xs text-slate-500">
                    Type a message or speak to ZARA.
                  </p>
                ) : (
                  recentMessages.map((m) => (
                    <div
                      key={m.id}
                      className={`rounded border px-3 py-2 text-xs leading-relaxed ${
                        m.role === 'user'
                          ? 'ml-8 border-cyan-500/30 bg-cyan-500/10 text-cyan-50'
                          : 'mr-6 border-slate-800 bg-[#08101C] text-slate-200'
                      }`}
                    >
                      <p className="mb-0.5 font-mono text-[10px] text-slate-400">
                        {m.role === 'user' ? userName : 'ZARA'}
                      </p>
                      <p className="whitespace-pre-wrap">{m.content}</p>
                    </div>
                  ))
                )}

                {streaming && (
                  <div className="mr-6 rounded border border-cyan-500/35 bg-[#08101C] px-3 py-2 text-xs text-cyan-100">
                    <div className="flex items-center gap-2 text-cyan-300">
                      <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                      <span className="whitespace-pre-wrap">{streamPreview || 'Thinking...'}</span>
                    </div>
                  </div>
                )}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  feedback('engage');
                  void sendCommand();
                }}
                className="mt-2.5 flex items-center gap-2"
              >
                <input
                  type="text"
                  autoFocus
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="Type a message or command..."
                  className="min-w-0 flex-1 rounded border border-slate-700 bg-[#08101C] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={streaming || !prompt.trim()}
                  aria-label="Send message"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-45"
                >
                  {streaming ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                </button>
              </form>
            </div>
          )}
        </div>

        {/* DRAGGABLE HORIZONTAL SPLITTER (Desktop) */}
        {!analysisCollapsed && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize dashboard panels"
            onPointerDown={(e) => {
              e.preventDefault();
              setResizingSplit(true);
            }}
            title="Drag left or right to resize panels"
            className={`hidden w-3 shrink-0 cursor-col-resize items-center justify-center transition-colors lg:flex ${
              resizingSplit ? 'text-cyan-300' : 'text-slate-600 hover:text-cyan-300'
            }`}
          >
            <div className="flex h-16 w-2 items-center justify-center rounded-full border border-slate-800/90 bg-[#08101C]">
              <GripVertical className="h-3.5 w-3.5" />
            </div>
          </div>
        )}

        {/* RIGHT COLUMN: Resizable Analysis Box (Shrink, Expand & Auto-Scroll) */}
        <aside
          className="flex min-w-0 flex-col rounded-lg border border-slate-800/90 bg-[#050A13] p-4 lg:flex-1"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-cyan-400" />
              <h2 className="font-mono text-xs font-semibold tracking-wider text-slate-100">
                ANALYSIS BOX
              </h2>
              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                {analysisLog.length}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              {analysisLog.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    feedback('disengage');
                    setAnalysisLog([]);
                  }}
                  title="Clear analysis box"
                  className="inline-flex items-center gap-1 rounded border border-slate-800 px-2 py-1 text-[11px] text-slate-400 hover:border-slate-700 hover:text-slate-200 whitespace-nowrap shrink-0"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Clear</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  feedback('click');
                  if (analysisCollapsed) {
                    setAnalysisCollapsed(false);
                    setAnalysisHeightPx(440);
                  } else if (analysisHeightPx < 560) {
                    setAnalysisHeightPx(620);
                  } else {
                    setAnalysisHeightPx(260);
                  }
                }}
                title="Resize analysis height"
                aria-label="Resize analysis box height"
                className="rounded border border-slate-800 p-1 text-slate-400 hover:border-cyan-400/50 hover:text-cyan-200"
              >
                {analysisHeightPx >= 560 ? (
                  <Minimize2 className="h-3.5 w-3.5" />
                ) : (
                  <Maximize2 className="h-3.5 w-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  feedback('toggle');
                  setAnalysisCollapsed((prev) => !prev);
                }}
                title={analysisCollapsed ? 'Expand analysis box' : 'Minimize analysis box'}
                aria-label={analysisCollapsed ? 'Expand analysis box' : 'Minimize analysis box'}
                className="rounded border border-slate-800 p-1 text-slate-400 hover:border-cyan-400/50 hover:text-cyan-200"
              >
                {analysisCollapsed ? (
                  <ChevronLeft className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>

          {!analysisCollapsed && (
            <div
              ref={analysisScrollRef}
              style={{ maxHeight: `${analysisHeightPx}px`, minHeight: '200px' }}
              className="mt-3 flex-1 space-y-2 overflow-y-auto pr-1 transition-[max-height] duration-150"
            >
              {analysisLog.length === 0 ? (
                <div className="flex h-full min-h-[200px] flex-col items-center justify-center rounded border border-dashed border-slate-800/80 p-5 text-center">
                  <Wrench className="h-5 w-5 text-slate-600" />
                  <p className="mt-2 font-mono text-xs font-semibold tracking-wide text-slate-300">
                    SYSTEM READY
                  </p>
                  <p className="mt-1 max-w-[260px] text-[11px] text-slate-500">
                    জারা যখন যে কাজ করবে — ব্রেইন রাউটিং, টুল ব্যবহার, বা ভয়েস প্রসেসিং — সব এখানে লাইভ দেখা যাবে।
                  </p>
                </div>
              ) : (
                analysisLog.map((item) => (
                  <div
                    key={item.id}
                    className={`rounded border px-3 py-2 text-xs ${analysisKindStyle[item.kind]}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold">
                        {item.stage}
                      </span>
                      <span className="font-mono text-[10px] text-slate-400 tabular-nums shrink-0">
                        {item.time}
                      </span>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-[11px] leading-relaxed text-slate-300">
                      {item.detail}
                    </p>
                  </div>
                ))
              )}

              {(streaming || transcribingAuto || geminiVoice.isTranscribing) && (
                <div className="rounded border border-cyan-500/40 bg-cyan-950/20 px-3 py-2 text-xs text-cyan-200">
                  <div className="flex items-center gap-2 font-mono text-[11px]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                    <span>{liveStageLabel}</span>
                  </div>
                  {streamPreview && (
                    <p className="mt-1 line-clamp-3 text-[11px] text-slate-300">
                      {streamPreview}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Drag Bottom Edge of Analysis Box to Resize Vertically */}
          {!analysisCollapsed && (
            <div
              role="separator"
              aria-orientation="horizontal"
              aria-label="Resize analysis box height"
              onPointerDown={(e) => {
                e.preventDefault();
                setResizingAnalysisHeight(true);
              }}
              title="Drag up or down to resize Analysis Box height"
              className={`mt-2 flex h-3 cursor-row-resize items-center justify-center rounded transition-colors ${
                resizingAnalysisHeight ? 'bg-cyan-500/20' : 'hover:bg-slate-800/70'
              }`}
            >
              <span className="h-1 w-10 rounded-full bg-slate-700" />
            </div>
          )}
        </aside>
      </div>

      {/* Right Edge Drag Handle to Resize Entire Dashboard Width */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize dashboard width"
        onPointerDown={(e) => {
          e.preventDefault();
          setResizingFrameWidth(true);
        }}
        title="Drag left or right to shrink or widen window"
        className={`hidden xl:flex absolute right-1 top-6 bottom-6 w-2 cursor-ew-resize items-center justify-center rounded transition-colors ${
          resizingFrameWidth ? 'bg-cyan-500/30' : 'hover:bg-cyan-500/15'
        }`}
      >
        <span className="h-12 w-1 rounded-full bg-slate-700/80" />
      </div>
    </div>
  );
}
