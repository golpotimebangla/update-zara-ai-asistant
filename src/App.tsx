import { authFetch, getSession, saveSession } from './security/session';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  Bot,
  Brain,
  CheckCircle2,
  Clapperboard,
  FolderOpen,
  LayoutDashboard,
  Loader2,
  Menu,
  MessageSquare,
  Mic,
  MonitorSmartphone,
  Moon,
  PhoneCall,
  PhoneOff,
  Plus,
  Power,
  RotateCw,
  Search,
  Settings,
  Share2,
  Sparkles,
  Sun,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import CommandHome from './components/CommandHome';
import ZaraLifecycleStage, { type ZaraLifecyclePhase } from './components/ZaraLifecycleStage';
import type { DelegationOutcome } from './components/AgentHub';
const ChatWorkspace = lazy(() => import('./components/ChatWorkspace'));
const VoiceStudio = lazy(() => import('./components/VoiceStudio'));
const RemoteAccessHub = lazy(() => import('./components/RemoteAccessHub'));
const ConnectedDevicesHub = lazy(() => import('./components/ConnectedDevicesHub'));
const MemoryCore = lazy(() => import('./components/MemoryCore'));
const AgentHub = lazy(() => import('./components/AgentHub'));
const YtAgentStudio = lazy(() => import('./components/YtAgentStudio'));
const SocialMediaHub = lazy(() => import('./components/SocialMediaHub'));
const ConferenceRoom = lazy(() => import('./components/ConferenceRoom'));
const ToolsSuite = lazy(() => import('./components/ToolsSuite'));
const VaultFiles = lazy(() => import('./components/VaultFiles'));
const SettingsView = lazy(() => import('./components/SettingsView'));
import BrainSetupModal from './components/BrainSetupModal';
import { OfflineIndicator, PWAInstallButton } from './hooks/usePWAInstall';
import { useRemoteSocket } from './hooks/useRemoteSocket';
import { useAndroidBridge } from './hooks/useAndroidBridge';
import { applyUiDesignVars, DEFAULT_CLIENT_UI_DESIGN } from './utils/designTheme';
import type {
  AgentProfile,
  AndroidDeviceActionRecord,
  AndroidDeviceActionType,
  BootstrapPayload,
  BrainProviderId,
  BrainProviderInfo,
  ChatMessage,
  ChatThread,
  ConferenceSession,
  JarvisAutonomyConfig,
  JarvisLiveEvent,
  JarvisMission,
  JarvisRoutine,
  JarvisSystemTelemetry,
  MemoryCategory,
  MemoryItem,
  NavTab,
  RemoteAccessStatus,
  SelfDesignTestReport,
  SelfUpdateRecord,
  SocialAccount,
  SocialPost,
  ThinkingMode,
  ToolActionLog,
  UiDesignConfig,
  VaultFile,
  VoiceName,
  WhatsAppCallRecord,
  WorkspaceTask,
  YtProject,
  ZaraSettings,
} from './types';

export interface LiveToolActivityItem {
  phase: 'start' | 'progress' | 'done';
  name: string;
  stage: string;
  detail: string;
  progressPct?: number;
  speakHint?: string;
  source?: string;
  timestamp?: string;
}

const DEFAULT_JARVIS_AUTONOMY: JarvisAutonomyConfig = {
  enabled: true,
  proactivityLevel: 'jarvis_full',
  liveVoiceUpdates: true,
  proactiveCheckInMinutes: 3,
  systemMonitorEnabled: true,
  autoExecuteTasks: true,
  announceForegroundAppChanges: true,
};

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'home', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'voice', label: 'Voice Studio', icon: Mic },
  { id: 'remote', label: 'Remote & Call', icon: PhoneCall },
  { id: 'devices', label: 'Devices', icon: MonitorSmartphone },
  { id: 'memory', label: 'Memory Core', icon: Brain },
  { id: 'agents', label: 'Agents', icon: Bot },
  { id: 'conference', label: 'Conference', icon: Users },
  { id: 'social-hub', label: 'Social Hub', icon: Share2 },
  { id: 'yt-studio', label: 'YT Studio', icon: Clapperboard },
  { id: 'tools', label: 'Smart Tools', icon: Wrench },
  { id: 'files', label: 'Vault', icon: FolderOpen },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export default function App() {
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<NavTab>('home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [geminiConfigured, setGeminiConfigured] = useState(true);
  const [brains, setBrains] = useState<BrainProviderInfo[]>([]);
  const [brainWizardOpen, setBrainWizardOpen] = useState(false);
  useEffect(() => {
    // A key was added or removed in Settings / first-run setup: refresh the brain status list.
    const refresh = () => {
      authFetch('/api/brains')
        .then((r) => r.json())
        .then((d) => {
          if (Array.isArray(d.brains)) setBrains(d.brains as BrainProviderInfo[]);
        })
        .catch(() => undefined);
    };
    window.addEventListener('zara-keys-changed', refresh);
    return () => window.removeEventListener('zara-keys-changed', refresh);
  }, []);
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [agents, setAgents] = useState<AgentProfile[]>([]);
  const [ytProjects, setYtProjects] = useState<YtProject[]>([]);
  const [selectedYtProjectId, setSelectedYtProjectId] = useState<string | null>(null);
  const [socialAccounts, setSocialAccounts] = useState<SocialAccount[]>([]);
  const [socialPosts, setSocialPosts] = useState<SocialPost[]>([]);
  const [conferences, setConferences] = useState<ConferenceSession[]>([]);
  const [activeConferenceId, setActiveConferenceId] = useState<string | null>(null);
  const [tasks, setTasks] = useState<WorkspaceTask[]>([]);
  const [files, setFiles] = useState<VaultFile[]>([]);
  const [settings, setSettings] = useState<ZaraSettings>({
    userName: 'Jubayed',
    voiceName: 'Aoede',
    outputMode: 'voice',
    autoSpeak: true,
    autoListen: true,
    thinkingMode: 'medium',
    webGroundingDefault: true,
    languageMode: 'bn',
    theme: 'dark',
    primaryBrain: 'omniroute',
    secondaryBrain: 'freellmapi',
    brainSetupCompleted: false,
    uiDesign: DEFAULT_CLIENT_UI_DESIGN,
  });

  const [selfDesignOverlay, setSelfDesignOverlay] = useState<{
    report: SelfDesignTestReport;
    uiDesign: UiDesignConfig;
    countdown: number;
    paused: boolean;
  } | null>(null);

  const [pendingVaultFileId, setPendingVaultFileId] = useState<string | null>(null);
  const [pendingPrompt, setPendingPrompt] = useState<{
    threadId: string;
    prompt: string;
    agentId: string;
  } | null>(null);
  const [hasInitialWelcomed, setHasInitialWelcomed] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Remote access & WhatsApp calling state (Bearer token stored strictly in React memory)
  const [remoteStatus, setRemoteStatus] = useState<RemoteAccessStatus>({
    passcodeConfigured: false,
    envSecretActive: false,
    requiresClaim: true,
    whatsappConfigured: false,
    defaultPhoneNumber: '',
    autoCallOnAlerts: true,
    allowCallTaskExecution: true,
    connectedDevicesCount: 0,
    devicePermissions: {
      deviceControlEnabled: true,
      allowRemoteCamera: true,
      allowRemoteLocation: true,
      allowRemoteNotifications: true,
      allowRemoteAppLaunch: true,
      allowRemoteSystemActions: true,
    },
  });
  const [callLogs, setCallLogs] = useState<WhatsAppCallRecord[]>([]);
  const [deviceActionLogs, setDeviceActionLogs] = useState<AndroidDeviceActionRecord[]>([]);
  const [selfUpdates, setSelfUpdates] = useState<SelfUpdateRecord[]>([]);
  const [jarvisAutonomy, setJarvisAutonomy] = useState<JarvisAutonomyConfig>(DEFAULT_JARVIS_AUTONOMY);
  const [jarvisMissions, setJarvisMissions] = useState<JarvisMission[]>([]);
  const [jarvisRoutines, setJarvisRoutines] = useState<JarvisRoutine[]>([]);
  const [jarvisEvents, setJarvisEvents] = useState<JarvisLiveEvent[]>([]);
  const [jarvisTelemetry, setJarvisTelemetry] = useState<JarvisSystemTelemetry | null>(null);
  const [latestJarvisEvent, setLatestJarvisEvent] = useState<JarvisLiveEvent | null>(null);
  const [liveToolActivity, setLiveToolActivity] = useState<LiveToolActivityItem | null>(null);
  const seenJarvisEventsRef = useRef<Set<string>>(new Set());

  const [remoteToken, setRemoteToken] = useState<string | null>(() => getSession()?.token ?? null);
  const [remoteRole, setRemoteRole] = useState<'host' | 'android'>(() => getSession()?.role ?? 'host');
  const [relayRoomId, setRelayRoomId] = useState<string | null>(() => getSession()?.relayRoomId ?? null);
  const [remoteDeviceName, setRemoteDeviceName] = useState<string | undefined>(() => getSession()?.deviceName);
  const [initialAndroidMode, setInitialAndroidMode] = useState(false);

  // Global search modal state
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{
    threads: ChatThread[];
    messages: ChatMessage[];
    memories: MemoryItem[];
    tasks: WorkspaceTask[];
  } | null>(null);

  const [lifecyclePhase, setLifecyclePhase] = useState<ZaraLifecyclePhase>('opening');

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  const getDesktopBridge = () =>
    (
      window as unknown as {
        zaraDesktop?: {
          isElectron?: boolean;
          onAppClosing?: (cb: () => void) => () => void;
          requestAppClose?: (forceQuit?: boolean) => void;
          confirmAppClosed?: () => void;
          minimizeToTray?: () => void;
          notifyNative?: (title: string, body: string) => void;
        };
      }
    ).zaraDesktop;

  const handleIncomingJarvisEvent = useCallback((ev: JarvisLiveEvent) => {
    if (!ev?.id) return;
    if (seenJarvisEventsRef.current.has(ev.id)) return;
    seenJarvisEventsRef.current.add(ev.id);
    if (seenJarvisEventsRef.current.size > 160) {
      const first = seenJarvisEventsRef.current.values().next().value;
      if (first) seenJarvisEventsRef.current.delete(first);
    }
    setJarvisEvents((prev) => [ev, ...prev.filter((e) => e.id !== ev.id)].slice(0, 40));
    setLatestJarvisEvent(ev);
    if (
      ev.kind === 'proactive' ||
      ev.kind === 'system_alert' ||
      ev.kind === 'mission_done' ||
      ev.kind === 'mission_start'
    ) {
      getDesktopBridge()?.notifyNative?.(ev.title, ev.message);
    }
  }, []);

  // Auto-complete opening animation once workspace data is loaded
  useEffect(() => {
    if (loading || lifecyclePhase !== 'opening') return;
    const timer = window.setTimeout(() => {
      setLifecyclePhase('active');
    }, 1150);
    return () => window.clearTimeout(timer);
  }, [lifecyclePhase, loading]);

  // Listen to Electron window close signal to play smooth closing animation
  useEffect(() => {
    const bridge = getDesktopBridge();
    if (!bridge?.onAppClosing) return;
    return bridge.onAppClosing(() => {
      setLifecyclePhase('closing');
      window.setTimeout(() => {
        bridge.confirmAppClosed?.();
      }, 420);
    });
  }, []);

  const handleTriggerPowerClose = useCallback(() => {
    const bridge = getDesktopBridge();
    setLifecyclePhase('closing');
    if (bridge?.isElectron && bridge.requestAppClose) {
      bridge.requestAppClose(true);
      return;
    }
    window.setTimeout(() => {
      setLifecyclePhase('standby');
    }, 430);
  }, []);

  const refreshRemoteStatus = useCallback(async () => {
    try {
      const res = await authFetch('/api/remote/status');
      const data = (await res.json()) as {
        remoteStatus?: RemoteAccessStatus;
        callLogs?: WhatsAppCallRecord[];
        deviceActionLogs?: AndroidDeviceActionRecord[];
      };
      if (data.remoteStatus) setRemoteStatus(data.remoteStatus);
      if (data.callLogs) setCallLogs(data.callLogs);
      if (data.deviceActionLogs) setDeviceActionLogs(data.deviceActionLogs);
    } catch {
      // Ignore transient status refresh errors
    }
  }, []);

  const executeDeviceActionRef = useRef<
    ((
      action: AndroidDeviceActionType,
      params: Record<string, unknown>,
    ) => Promise<{
      ok: boolean;
      summary: string;
      resultData?: Record<string, unknown>;
      previewImageDataUrl?: string;
    }>) | null
  >(null);

  const remoteSocket = useRemoteSocket({
    token: remoteToken,
    role: remoteRole,
    relayRoomId,
    deviceName: remoteDeviceName,
    onIncomingCall: (call) => {
      setCallLogs((prev) => [call, ...prev.filter((c) => c.id !== call.id)].slice(0, 20));
      notify(`ZARA কল করছে: ${call.reason}`);
    },
    onCallUpdated: (call) => {
      setCallLogs((prev) => {
        const exists = prev.some((c) => c.id === call.id);
        return exists
          ? prev.map((c) => (c.id === call.id ? call : c))
          : [call, ...prev].slice(0, 20);
      });
    },
    onRemoteReply: (reply) => {
      if (Array.isArray(reply.tasks)) setTasks(reply.tasks as WorkspaceTask[]);
      if (Array.isArray(reply.memories)) setMemories(reply.memories as MemoryItem[]);
      if (reply.settings && typeof reply.settings === 'object') {
        setSettings(reply.settings as ZaraSettings);
      }
      if (Array.isArray(reply.brains)) setBrains(reply.brains as BrainProviderInfo[]);
      if (Array.isArray(reply.agents)) setAgents(reply.agents as AgentProfile[]);
      if (reply.remoteStatus && typeof reply.remoteStatus === 'object') {
        setRemoteStatus(reply.remoteStatus as RemoteAccessStatus);
      }
      if (Array.isArray(reply.selfUpdates)) {
        setSelfUpdates(reply.selfUpdates as SelfUpdateRecord[]);
      }
      void refreshRemoteStatus();
    },
    onRemoteStatusUpdated: (nextStatus) => {
      setRemoteStatus(nextStatus);
    },
    onDeviceActionRequest: async (action, params) => {
      if (!executeDeviceActionRef.current) {
        return { ok: false, summary: 'Android bridge not initialized.' };
      }
      return executeDeviceActionRef.current(action, params);
    },
    onDeviceActionLog: (record) => {
      setDeviceActionLogs((prev) => [record, ...prev.filter((r) => r.id !== record.id)].slice(0, 25));
    },
    onTelemetryUpdated: (telemetry) => {
      setRemoteStatus((prev) => ({ ...prev, latestTelemetry: telemetry }));
    },
    onUnauthorized: () => {
      setRemoteToken(null);
      setRelayRoomId(null);
      saveSession(null);
      notify('Remote session expired. Please unlock again.');
    },
    onJarvisEvent: handleIncomingJarvisEvent,
    onJarvisMission: (mission, missions) => {
      if (Array.isArray(missions)) {
        setJarvisMissions(missions);
      } else {
        setJarvisMissions((prev) =>
          [mission, ...prev.filter((m) => m.id !== mission.id)].slice(0, 30),
        );
      }
    },
    onJarvisTelemetry: (telemetry) => {
      setJarvisTelemetry(telemetry);
    },
    onJarvisAutonomy: (autonomy) => {
      setJarvisAutonomy(autonomy);
    },
    onJarvisRoutines: (routines) => {
      setJarvisRoutines(routines);
    },
    onJarvisToolLive: (payload) => {
      setLiveToolActivity(payload);
    },
  });

  const androidBridge = useAndroidBridge({
    token: remoteToken,
    role: remoteRole,
    wsConnected: remoteSocket.connected,
    languageMode: settings.languageMode,
    sendWsFrame: remoteSocket.sendWsFrame,
    onNotify: notify,
  });

  executeDeviceActionRef.current = androidBridge.executeLocalDeviceAction;

  // Gentle Web Audio chime + vibration while ZARA is ringing
  useEffect(() => {
    if (!remoteSocket.incomingCall) return;
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate?.([250, 150, 250]);
    }
    let stopped = false;
    const playChime = () => {
      if (stopped) return;
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(587.33, ctx.currentTime);
        osc.frequency.setValueAtTime(880, ctx.currentTime + 0.14);
        gain.gain.setValueAtTime(0.08, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.52);
        setTimeout(() => {
          void ctx.close().catch(() => {});
        }, 650);
      } catch {
        // Ignore audio policy block before gesture
      }
    };
    playChime();
    const timer = setInterval(playChime, 2600);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [remoteSocket.incomingCall]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  // Sync HTML .dark class with settings.theme & live UI design variables
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [settings.theme]);

  useEffect(() => {
    applyUiDesignVars(settings.uiDesign);
  }, [settings.uiDesign]);

  // Show notice if we just completed a Self-Design Auto-Restart
  useEffect(() => {
    try {
      const flag = sessionStorage.getItem('zara_post_restart_notice');
      if (flag) {
        sessionStorage.removeItem('zara_post_restart_notice');
        notify(`ডিজাইন পরিবর্তন, অটো-টেস্ট এবং অটো-রিস্টার্ট সম্পন্ন হয়েছে (${flag})!`);
      }
    } catch {
      // Ignore storage access restrictions
    }
  }, [notify]);

  // Countdown timer for automatic restart after Self-Design Auto-Test passes
  useEffect(() => {
    if (!selfDesignOverlay || !selfDesignOverlay.report.passed || selfDesignOverlay.paused) {
      return;
    }
    if (selfDesignOverlay.countdown <= 0) {
      try {
        sessionStorage.setItem(
          'zara_post_restart_notice',
          `Rev #${selfDesignOverlay.report.revision}`,
        );
      } catch {
        // Ignore storage error
      }
      window.location.reload();
      return;
    }
    const timer = setTimeout(() => {
      setSelfDesignOverlay((prev) =>
        prev ? { ...prev, countdown: prev.countdown - 1 } : null,
      );
    }, 1000);
    return () => clearTimeout(timer);
  }, [selfDesignOverlay]);

  // Keyboard shortcut Cmd/Ctrl+K for global search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Load bootstrap data + handle ?remote=1&pair=... Android onboarding
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await authFetch('/api/bootstrap');
        const data = (await res.json()) as BootstrapPayload;
        if (!active) return;
        setGeminiConfigured(data.geminiConfigured);
        setBrains(data.brains || []);
        setThreads(data.threads);
        setActiveThreadId(data.activeThreadId);
        setMessages(data.messages);
        setMemories(data.memories);
        setAgents(data.agents);
        setYtProjects(data.ytProjects || []);
        setSocialAccounts(data.socialAccounts || []);
        setSocialPosts(data.socialPosts || []);
        setConferences(data.conferences || []);
        if (data.conferences && data.conferences[0]) {
          setActiveConferenceId(data.conferences[0].id);
        }
        setTasks(data.tasks);
        setFiles(data.files);
        setSettings(data.settings);
        if (data.remoteStatus) setRemoteStatus(data.remoteStatus);
        if (data.callLogs) setCallLogs(data.callLogs);
        if (data.deviceActionLogs) setDeviceActionLogs(data.deviceActionLogs);
        if (data.selfUpdates) setSelfUpdates(data.selfUpdates);
        if (data.jarvisAutonomy) setJarvisAutonomy(data.jarvisAutonomy);
        if (data.jarvisMissions) setJarvisMissions(data.jarvisMissions);
        if (data.jarvisRoutines) setJarvisRoutines(data.jarvisRoutines);
        if (data.jarvisEvents) {
          setJarvisEvents(data.jarvisEvents);
          for (const ev of data.jarvisEvents) {
            if (ev?.id) seenJarvisEventsRef.current.add(ev.id);
          }
        }
        if (data.jarvisTelemetry) setJarvisTelemetry(data.jarvisTelemetry);

        const params = new URLSearchParams(window.location.search);
        const isRemoteUrl = params.get('remote') === '1';
        const pairCode = params.get('pair')?.trim();
        const urlRelayRoom = params.get('relayRoom')?.trim() || '';

        if (isRemoteUrl) {
          setInitialAndroidMode(true);
          setTab('remote');
          setBrainWizardOpen(false);
        } else if (!data.settings?.brainSetupCompleted) {
          setBrainWizardOpen(true);
        }

        if (pairCode && !getSession()?.token) {
          const nextSearch = urlRelayRoom
            ? `?remote=1&relayRoom=${encodeURIComponent(urlRelayRoom)}`
            : '?remote=1';
          window.history.replaceState({}, '', `${window.location.pathname}${nextSearch}`);
          try {
            const endpoint = urlRelayRoom ? '/api/relay/pair' : '/api/remote/auth';
            const authRes = await authFetch(endpoint, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                pairingCode: pairCode,
                role: 'android',
                deviceName: 'Android Companion',
              }),
            });
            const authData = (await authRes.json()) as {
              token?: string;
              role?: 'host' | 'android';
              relayRoomId?: string;
              remoteStatus?: RemoteAccessStatus;
              error?: string;
            };
            if (active && authRes.ok && authData.token) {
              saveSession({
                token: authData.token,
                role: authData.role || 'android',
                ...(authData.relayRoomId || urlRelayRoom
                  ? { relayRoomId: authData.relayRoomId || urlRelayRoom }
                  : {}),
              });
              setRemoteToken(authData.token);
              setRemoteRole(authData.role || 'android');
              if (authData.relayRoomId || urlRelayRoom) {
                setRelayRoomId(authData.relayRoomId || urlRelayRoom);
              }
              if (authData.remoteStatus) setRemoteStatus(authData.remoteStatus);
              notify('Android ফোন সফলভাবে ZARA-র সাথে যুক্ত হয়েছে!');
            } else if (active && authData.error) {
              notify(authData.error);
            }
          } catch {
            if (active) notify('Pairing code could not be verified.');
          }
        }
      } catch {
        notify('Unable to connect to ZARA backend.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [notify]);

  // Real-time Jarvis Background Event & Telemetry Stream (/api/jarvis/stream)
  useEffect(() => {
    let closed = false;
    let abortCtrl: AbortController | null = null;
    let reconnectTimer: number | null = null;

    const connectSse = async () => {
      if (closed) return;
      abortCtrl = new AbortController();
      try {
        const res = await authFetch('/api/jarvis/stream', { signal: abortCtrl.signal });
        if (!res.ok || !res.body) throw new Error(`SSE HTTP ${res.status}`);
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let eventName = '';
        while (!closed) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const rawLine of lines) {
            const line = rawLine.trimEnd();
            if (line.startsWith('event:')) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              const raw = line.slice(5).trim();
              if (!raw) continue;
              try {
                const payload = JSON.parse(raw) as Record<string, unknown>;
                if (eventName === 'snapshot') {
                  if (payload.autonomy) setJarvisAutonomy(payload.autonomy as JarvisAutonomyConfig);
                  if (Array.isArray(payload.missions)) setJarvisMissions(payload.missions as JarvisMission[]);
                  if (Array.isArray(payload.routines)) setJarvisRoutines(payload.routines as JarvisRoutine[]);
                  if (payload.telemetry) setJarvisTelemetry(payload.telemetry as JarvisSystemTelemetry);
                  if (Array.isArray(payload.events)) {
                    const evList = payload.events as JarvisLiveEvent[];
                    setJarvisEvents(evList);
                    for (const ev of evList) {
                      if (ev?.id) seenJarvisEventsRef.current.add(ev.id);
                    }
                  }
                } else if (eventName === 'jarvis_event' && payload.event) {
                  handleIncomingJarvisEvent(payload.event as JarvisLiveEvent);
                } else if (eventName === 'mission' && payload.mission) {
                  if (Array.isArray(payload.missions)) {
                    setJarvisMissions(payload.missions as JarvisMission[]);
                  } else {
                    const m = payload.mission as JarvisMission;
                    setJarvisMissions((prev) =>
                      [m, ...prev.filter((x) => x.id !== m.id)].slice(0, 30),
                    );
                  }
                } else if (eventName === 'telemetry' && payload.telemetry) {
                  setJarvisTelemetry(payload.telemetry as JarvisSystemTelemetry);
                } else if (eventName === 'autonomy' && payload.autonomy) {
                  setJarvisAutonomy(payload.autonomy as JarvisAutonomyConfig);
                } else if (eventName === 'routines' && Array.isArray(payload.routines)) {
                  setJarvisRoutines(payload.routines as JarvisRoutine[]);
                } else if (eventName === 'tool_live') {
                  setLiveToolActivity(payload as unknown as LiveToolActivityItem);
                }
              } catch {
                // Ignore malformed SSE JSON chunk
              }
            }
          }
        }
      } catch {
        // Reconnect gracefully after short backoff
      }
      if (!closed) {
        reconnectTimer = window.setTimeout(() => void connectSse(), 3500);
      }
    };

    void connectSse();
    return () => {
      closed = true;
      abortCtrl?.abort();
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
    };
  }, [handleIncomingJarvisEvent]);

  const handleUpdateJarvisAutonomy = useCallback(async (patch: Partial<JarvisAutonomyConfig>) => {
    setJarvisAutonomy((prev) => ({ ...prev, ...patch }));
    try {
      const res = await authFetch('/api/jarvis/autonomy', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = (await res.json()) as { autonomy?: JarvisAutonomyConfig };
      if (data.autonomy) setJarvisAutonomy(data.autonomy);
    } catch {
      notify('Could not update Jarvis autonomy settings.');
    }
  }, [notify]);

  const handleStartJarvisMission = useCallback(
    async (goal: string, title?: string) => {
      try {
        const res = await authFetch('/api/jarvis/missions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ goal, title, threadId: activeThreadId || undefined }),
        });
        const data = (await res.json()) as {
          jarvisMissions?: JarvisMission[];
          missions?: JarvisMission[];
          error?: string;
        };
        if (!res.ok) throw new Error(data.error || 'Could not start mission');
        if (Array.isArray(data.missions)) setJarvisMissions(data.missions);
        else if (Array.isArray(data.jarvisMissions)) setJarvisMissions(data.jarvisMissions);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Mission start failed.');
      }
    },
    [activeThreadId, notify],
  );

  const handleCancelJarvisMission = useCallback(
    async (missionId: string) => {
      try {
        const res = await authFetch(`/api/jarvis/missions/${encodeURIComponent(missionId)}`, {
          method: 'DELETE',
        });
        const data = (await res.json()) as { missions?: JarvisMission[] };
        if (Array.isArray(data.missions)) setJarvisMissions(data.missions);
      } catch {
        notify('Could not cancel mission.');
      }
    },
    [notify],
  );

  const handleTriggerJarvisPulse = useCallback(async () => {
    try {
      const res = await authFetch('/api/jarvis/pulse', { method: 'POST' });
      const data = (await res.json()) as {
        event?: JarvisLiveEvent | null;
        events?: JarvisLiveEvent[];
        telemetry?: JarvisSystemTelemetry;
      };
      if (Array.isArray(data.events)) setJarvisEvents(data.events);
      if (data.telemetry) setJarvisTelemetry(data.telemetry);
      if (data.event) handleIncomingJarvisEvent(data.event);
    } catch {
      notify('Could not run proactive Jarvis check.');
    }
  }, [handleIncomingJarvisEvent, notify]);

  const handleToggleJarvisRoutine = useCallback(
    async (id: string, enabled: boolean) => {
      try {
        const res = await authFetch(`/api/jarvis/routines/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled }),
        });
        const data = (await res.json()) as { routines?: JarvisRoutine[] };
        if (Array.isArray(data.routines)) setJarvisRoutines(data.routines);
      } catch {
        notify('Could not update routine.');
      }
    },
    [notify],
  );

  const handleRunJarvisRoutine = useCallback(
    async (id: string) => {
      try {
        const res = await authFetch(`/api/jarvis/routines/${encodeURIComponent(id)}/run`, {
          method: 'POST',
        });
        const data = (await res.json()) as { missions?: JarvisMission[]; routines?: JarvisRoutine[] };
        if (Array.isArray(data.missions)) setJarvisMissions(data.missions);
        if (Array.isArray(data.routines)) setJarvisRoutines(data.routines);
      } catch {
        notify('Could not run routine.');
      }
    },
    [notify],
  );

  // Search query effect
  useEffect(() => {
    if (!searchOpen) return;
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults(null);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await authFetch(`/api/search?q=${encodeURIComponent(q)}`);
        const data = await res.json();
        setSearchResults(data);
      } catch {
        // Ignore transient search errors
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [searchQuery, searchOpen]);

  const selectThread = async (threadId: string) => {
    setActiveThreadId(threadId);
    try {
      const res = await authFetch(`/api/threads/${threadId}/messages`);
      const data = (await res.json()) as { messages: ChatMessage[] };
      setMessages(data.messages || []);
    } catch {
      notify('Failed to load conversation messages.');
    }
  };

  const createThread = async (agentId = 'zara-core'): Promise<string> => {
    const res = await authFetch('/api/threads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agentId }),
    });
    const data = (await res.json()) as { thread: ChatThread };
    setThreads((prev) => [data.thread, ...prev]);
    setActiveThreadId(data.thread.id);
    setMessages([]);
    return data.thread.id;
  };

  const deleteThread = async (threadId: string) => {
    const res = await authFetch(`/api/threads/${threadId}`, { method: 'DELETE' });
    const data = (await res.json()) as { threads: ChatThread[] };
    setThreads(data.threads);
    if (activeThreadId === threadId && data.threads[0]) {
      await selectThread(data.threads[0].id);
    }
  };

  const handleStreamCompleted = useCallback(
    (payload: {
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
    }) => {
      setMessages((prev) => [...prev, payload.userMessage, payload.assistantMessage]);
      setThreads((prev) =>
        prev.map((t) => (t.id === payload.thread.id ? payload.thread : t)),
      );
      if (Array.isArray(payload.memories)) {
        setMemories(payload.memories as MemoryItem[]);
      }
      if (Array.isArray(payload.tasks)) {
        setTasks(payload.tasks as WorkspaceTask[]);
      }
      const nextSettings =
        payload.settings && typeof payload.settings === 'object'
          ? (payload.settings as ZaraSettings)
          : undefined;
      if (nextSettings) {
        setSettings(nextSettings);
      }
      if (Array.isArray(payload.brains)) {
        setBrains(payload.brains as BrainProviderInfo[]);
      }
      if (Array.isArray(payload.agents)) {
        setAgents(payload.agents as AgentProfile[]);
      }
      if (payload.remoteStatus && typeof payload.remoteStatus === 'object') {
        setRemoteStatus(payload.remoteStatus as RemoteAccessStatus);
      }
      if (Array.isArray(payload.selfUpdates)) {
        setSelfUpdates(payload.selfUpdates as SelfUpdateRecord[]);
      }
      const allActions = payload.assistantMessage.toolActions || [];
      const updateTools = allActions.filter((a) =>
        [
          'update_zara_settings',
          'update_zara_design',
          'manage_zara_persona',
          'manage_memory',
          'manage_task',
          'update_remote_settings',
          'create_agent',
          'delete_agent',
          'delegate_to_agent',
          'yt_studio_create_project',
          'yt_studio_generate_voiceover',
          'social_generate_post',
          'social_publish_post',
          'open_agent_conference',
          'assign_in_conference',
        ].includes(a.name),
      );
      if (updateTools.length > 0) {
        notify(`জারা আপডেট সম্পন্ন করেছে: ${updateTools[0].summary}`);
      }

      const ytAction = allActions.find(
        (a) =>
          a.name.startsWith('yt_studio_') ||
          a.name === 'delegate_to_agent' ||
          (a.data &&
            typeof a.data === 'object' &&
            (a.data as { tab?: string }).tab === 'yt-studio'),
      );
      if (ytAction) {
        authFetch('/api/yt-studio/projects')
          .then((r) => r.json())
          .then((d: { projects?: YtProject[] }) => {
            if (Array.isArray(d.projects)) setYtProjects(d.projects);
          })
          .catch(() => undefined);

        const dataObj =
          ytAction.data && typeof ytAction.data === 'object'
            ? (ytAction.data as { ui?: string; tab?: string; projectId?: string })
            : undefined;
        if (dataObj?.projectId) {
          setSelectedYtProjectId(dataObj.projectId);
        }
        if (ytAction.name === 'yt_studio_open') {
          setTab('yt-studio');
        }
      }

      const socialAction = allActions.find(
        (a) =>
          a.name.startsWith('social_') ||
          (a.data &&
            typeof a.data === 'object' &&
            (a.data as { tab?: string }).tab === 'social-hub'),
      );
      if (socialAction) {
        authFetch('/api/social/platforms')
          .then((r) => r.json())
          .then((d: { accounts?: SocialAccount[]; posts?: SocialPost[] }) => {
            if (Array.isArray(d.accounts)) setSocialAccounts(d.accounts);
            if (Array.isArray(d.posts)) setSocialPosts(d.posts);
          })
          .catch(() => undefined);

        const socialData =
          socialAction.data && typeof socialAction.data === 'object'
            ? (socialAction.data as { tab?: string })
            : undefined;
        if (socialAction.name === 'social_open_hub' || socialData?.tab === 'social-hub') {
          setTab('social-hub');
        }
      }

      const confAction = allActions.find(
        (a) =>
          a.name === 'open_agent_conference' ||
          a.name === 'assign_in_conference' ||
          (a.data &&
            typeof a.data === 'object' &&
            (a.data as { tab?: string }).tab === 'conference'),
      );
      if (confAction) {
        const confData =
          confAction.data && typeof confAction.data === 'object'
            ? (confAction.data as { conferenceId?: string; tab?: string })
            : undefined;
        authFetch('/api/conference')
          .then((r) => r.json())
          .then((d: { conferences?: ConferenceSession[] }) => {
            if (Array.isArray(d.conferences)) {
              setConferences(d.conferences);
              if (confData?.conferenceId) {
                setActiveConferenceId(confData.conferenceId);
              } else if (d.conferences[0]) {
                setActiveConferenceId(d.conferences[0].id);
              }
            }
          })
          .catch(() => undefined);
        if (confData?.conferenceId) {
          setActiveConferenceId(confData.conferenceId);
        }
        setTab('conference');
      }

      const pcAction = allActions.find(
        (a) =>
          a.name === 'pc_open_hub' ||
          (a.data &&
            typeof a.data === 'object' &&
            ((a.data as { tab?: string }).tab === 'devices' ||
              (a.data as { tab?: string }).tab === 'pc-control')),
      );
      if (pcAction) {
        setTab('devices');
      }

      if (payload.selfDesignReport) {
        setSelfDesignOverlay({
          report: payload.selfDesignReport,
          uiDesign: nextSettings?.uiDesign || DEFAULT_CLIENT_UI_DESIGN,
          countdown: 4,
          paused: false,
        });
      }
    },
    [notify],
  );



  const handleToggleTask = async (taskId: string, nextStatus: 'todo' | 'done') => {
    const res = await authFetch(`/api/tasks/${taskId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: nextStatus }),
    });
    const data = (await res.json()) as { tasks: WorkspaceTask[] };
    setTasks(data.tasks);
  };

  const handleCreateTask = async (title: string) => {
    const res = await authFetch('/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, priority: 'medium' }),
    });
    const data = (await res.json()) as { tasks: WorkspaceTask[] };
    setTasks(data.tasks);
  };

  const handleAddMemory = async (item: {
    title: string;
    content: string;
    category: MemoryCategory;
    pinned: boolean;
  }) => {
    const res = await authFetch('/api/memories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item),
    });
    const data = (await res.json()) as { memories: MemoryItem[] };
    setMemories(data.memories);
    notify('Saved to Memory Core.');
  };

  const handleTogglePinMemory = async (id: string, pinned: boolean) => {
    const res = await authFetch(`/api/memories/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pinned }),
    });
    const data = (await res.json()) as { memories: MemoryItem[] };
    setMemories(data.memories);
  };

  const handleDeleteMemory = async (id: string) => {
    const res = await authFetch(`/api/memories/${id}`, { method: 'DELETE' });
    const data = (await res.json()) as { memories: MemoryItem[] };
    setMemories(data.memories);
  };

  const handleCreateAgent = async (agent: {
    toolkits?: string[];
    name: string;
    role: string;
    description: string;
    systemPrompt: string;
    defaultSearch: boolean;
    defaultThinking: ThinkingMode;
    voiceName: VoiceName;
  }) => {
    const res = await authFetch('/api/agents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(agent),
    });
    const data = (await res.json()) as { agents?: AgentProfile[]; error?: string };
    if (!res.ok || !data.agents) {
      notify(data.error || 'Could not create the agent.');
      return;
    }
    setAgents(data.agents);
    notify(`Created agent "${agent.name}".`);
  };

  const handleDeleteAgent = async (id: string) => {
    const res = await authFetch(`/api/agents/${id}`, { method: 'DELETE' });
    const data = (await res.json()) as { agents: AgentProfile[] };
    setAgents(data.agents);
  };

  const handleToggleAgentEnabled = async (id: string, enabled: boolean) => {
    const res = await authFetch(`/api/agents/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled }),
    });
    const data = (await res.json()) as { agents?: AgentProfile[]; error?: string };
    if (!res.ok || !data.agents) {
      notify(data.error || 'Could not update agent status.');
      return;
    }
    setAgents(data.agents);
    const updated = data.agents.find((a) => a.id === id);
    notify(`${updated?.name || id} is now ${enabled ? 'Active' : 'Paused'} under ZARA control.`);
  };

  const handleDelegateAgent = async (
    agentId: string,
    task: string,
  ): Promise<DelegationOutcome | null> => {
    try {
      const res = await authFetch(`/api/agents/${encodeURIComponent(agentId)}/delegate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task,
          preferredBrain: settings.primaryBrain,
        }),
      });
      const data = (await res.json()) as {
        agent?: AgentProfile;
        reply?: string;
        threadId?: string;
        toolActions?: ToolActionLog[];
        error?: string;
      };
      if (!res.ok || !data.agent || !data.reply) {
        throw new Error(data.error || 'Delegation failed');
      }
      authFetch('/api/yt-studio/projects')
        .then((r) => r.json())
        .then((d: { projects?: YtProject[] }) => {
          if (Array.isArray(d.projects)) setYtProjects(d.projects);
        })
        .catch(() => undefined);
      notify(`ZARA delegated task to ${data.agent.name}.`);
      return {
        agent: data.agent,
        reply: data.reply,
        threadId: data.threadId,
        toolActions: data.toolActions,
      };
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delegation failed.');
      return null;
    }
  };

  const handleOpenYtStudio = useCallback((projectId?: string) => {
    if (projectId) setSelectedYtProjectId(projectId);
    setTab('yt-studio');
  }, []);

  const handleOpenSocialHub = useCallback(() => {
    setTab('social-hub');
  }, []);

  const handleOpenConference = useCallback(
    async (startIfEmpty = true, conferenceId?: string) => {
      if (conferenceId) {
        setActiveConferenceId(conferenceId);
      }
      setTab('conference');
      if (startIfEmpty && !conferenceId && conferences.length === 0) {
        try {
          const res = await authFetch('/api/conference/open', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              topic: 'All-Agent Sync, Work Briefings & New Tasks',
              runRollCall: true,
              language: settings.languageMode === 'en' ? 'en' : 'bn',
              preferredBrain: settings.primaryBrain,
            }),
          });
          const data = (await res.json()) as {
            session?: ConferenceSession;
            conferences?: ConferenceSession[];
          };
          if (Array.isArray(data.conferences)) setConferences(data.conferences);
          if (data.session) setActiveConferenceId(data.session.id);
        } catch {
          // conference room already visible
        }
      }
    },
    [conferences.length, settings.languageMode, settings.primaryBrain],
  );

  const handleUploadFile = async (payload: {
    name: string;
    mimeType: string;
    size: number;
    textContent?: string;
    dataBase64?: string;
    autoSummarize: boolean;
  }) => {
    const res = await authFetch('/api/files', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as { files: VaultFile[]; error?: string };
    if (!res.ok) throw new Error(data.error || 'Upload failed');
    setFiles(data.files);
    notify(`Added "${payload.name}" to Knowledge Vault.`);
  };

  const handleDeleteFile = async (id: string) => {
    const res = await authFetch(`/api/files/${id}`, { method: 'DELETE' });
    const data = (await res.json()) as { files: VaultFile[] };
    setFiles(data.files);
  };

  const handleUpdateSettings = async (patch: Partial<ZaraSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    const res = await authFetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = (await res.json()) as { settings: ZaraSettings };
    setSettings(data.settings);
  };

  const handleVerifyBrain = async (id: BrainProviderId) => {
    try {
      const res = await authFetch(`/api/brains/${id}/verify`, { method: 'POST' });
      const data = (await res.json()) as {
        brains?: BrainProviderInfo[];
        models?: string[];
        error?: string;
      };
      if (data.brains) setBrains(data.brains);
      if (!res.ok) {
        notify(data.error || `Failed to verify ${id}.`);
        return;
      }
      notify(`${id} verified (${data.models?.length ?? 1} model(s) detected).`);
    } catch {
      notify(`Could not verify ${id}.`);
    }
  };

  const handleToggleBrainEnabled = async (id: BrainProviderId, enabled: boolean) => {
    try {
      const res = await authFetch(`/api/brains/${id}/enabled`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled }),
      });
      const data = (await res.json()) as { brains?: BrainProviderInfo[]; error?: string };
      if (!res.ok) {
        notify(data.error || 'Failed to update brain status.');
        return;
      }
      if (data.brains) setBrains(data.brains);
    } catch {
      notify('Failed to update brain status.');
    }
  };

  const handleSaveBrainRouting = async (
    primaryBrain: BrainProviderId,
    secondaryBrain: BrainProviderId,
    modelOverrides?: Partial<Record<BrainProviderId, string>>,
  ) => {
    try {
      const res = await authFetch('/api/brains/routing', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          primaryBrain,
          secondaryBrain,
          modelOverrides,
          brainSetupCompleted: true,
        }),
      });
      const data = (await res.json()) as {
        settings?: ZaraSettings;
        brains?: BrainProviderInfo[];
      };
      if (data.settings) setSettings(data.settings);
      if (data.brains) setBrains(data.brains);
      setBrainWizardOpen(false);
      notify(`Active brain saved: ${primaryBrain} (Failover: ${secondaryBrain}).`);
    } catch {
      notify('Failed to save brain routing.');
    }
  };

  const handleResetWorkspace = async () => {
    const res = await authFetch('/api/reset', { method: 'POST' });
    const data = (await res.json()) as BootstrapPayload;
    setBrains(data.brains || []);
    setThreads(data.threads);
    setActiveThreadId(data.activeThreadId);
    setMessages(data.messages);
    setMemories(data.memories);
    setAgents(data.agents);
    setYtProjects(data.ytProjects || []);
    setSelectedYtProjectId(null);
    setSocialAccounts(data.socialAccounts || []);
    setSocialPosts(data.socialPosts || []);
    setConferences(data.conferences || []);
    setActiveConferenceId(null);
    setTasks(data.tasks);
    setFiles(data.files);
    setSettings(data.settings);
    if (data.remoteStatus) setRemoteStatus(data.remoteStatus);
    if (data.callLogs) setCallLogs(data.callLogs);
    if (data.deviceActionLogs) setDeviceActionLogs(data.deviceActionLogs);
    if (data.selfUpdates) setSelfUpdates(data.selfUpdates);
    setRemoteToken(null);
      saveSession(null);
    setBrainWizardOpen(!data.settings?.brainSetupCompleted);
    notify('Workspace reset to defaults.');
  };

  const handleClearSelfUpdates = async () => {
    const res = await authFetch('/api/self-updates', { method: 'DELETE' });
    const data = (await res.json()) as { selfUpdates?: SelfUpdateRecord[] };
    setSelfUpdates(data.selfUpdates || []);
    notify('Self-update history cleared.');
  };

  const handleVerifyAndRestartDesign = async (reset = false) => {
    try {
      const res = await authFetch('/api/self-design/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reset }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        uiDesign?: UiDesignConfig;
        testReport?: SelfDesignTestReport;
        settings?: ZaraSettings;
        selfUpdates?: SelfUpdateRecord[];
      };
      if (data.settings) setSettings(data.settings);
      if (Array.isArray(data.selfUpdates)) setSelfUpdates(data.selfUpdates);
      if (data.testReport && data.uiDesign) {
        setSelfDesignOverlay({
          report: data.testReport,
          uiDesign: data.uiDesign,
          countdown: 3,
          paused: false,
        });
      }
    } catch {
      notify('Could not run self-design verification check.');
    }
  };

  const handleExportWorkspace = () => {
    const payload = JSON.stringify(
      { threads, messages, memories, agents, tasks, settings, exportedAt: new Date().toISOString() },
      null,
      2,
    );
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `zara-workspace-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDashboardUnlockRemote = async (passcode: string, isClaim: boolean) => {
    try {
      const endpoint = isClaim ? '/api/remote/claim' : '/api/remote/auth';
      const res = await authFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode, role: 'host' }),
      });
      const data = (await res.json()) as {
        token?: string;
        role?: 'host' | 'android';
        remoteStatus?: RemoteAccessStatus;
        error?: string;
      };
      if (!res.ok || !data.token || !data.remoteStatus) {
        throw new Error(data.error || 'Authentication failed');
      }
      setRemoteToken(data.token);
      setRemoteRole(data.role || 'host');
      setRemoteStatus(data.remoteStatus);
      notify(isClaim ? 'রিমোট পাসকোড সেট ও আনলক হয়েছে!' : 'রিমোট কন্ট্রোল আনলক হয়েছে।');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unlock failed');
    }
  };

  const handleDashboardRemoteAction = async (
    action: AndroidDeviceActionType,
    params?: Record<string, unknown>,
  ) => {
    if (!remoteToken) {
      setTab('remote');
      notify('রিমোট কমান্ড চালাতে প্রথমে Remote পাসকোড দিয়ে আনলক করুন।');
      return;
    }
    try {
      const res = await authFetch('/api/remote/device-action', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${remoteToken}`,
        },
        body: JSON.stringify({ action, params: params ?? {} }),
      });
      const data = (await res.json()) as {
        record?: AndroidDeviceActionRecord;
        remoteStatus?: RemoteAccessStatus;
        deviceActionLogs?: AndroidDeviceActionRecord[];
        error?: string;
      };
      if (!res.ok || !data.record) throw new Error(data.error || 'Device action failed.');
      if (data.remoteStatus) setRemoteStatus(data.remoteStatus);
      if (data.deviceActionLogs) setDeviceActionLogs(data.deviceActionLogs);
      notify(data.record.summary);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Android action failed.');
    }
  };

  const handleDashboardQuickCall = async () => {
    if (!remoteToken) {
      setTab('remote');
      notify('জারা কল শুরু করতে Remote & Call ট্যাবে পাসকোড আনলক করুন।');
      return;
    }
    try {
      const res = await authFetch('/api/whatsapp/call', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${remoteToken}`,
        },
        body: JSON.stringify({
          toPhone: remoteStatus.defaultPhoneNumber || '',
          reason: 'Dashboard Quick Call',
          spokenPrompt: `হ্যালো ${settings.userName}, আমি জারা! বলুন এখন কী কাজ করতে হবে?`,
        }),
      });
      const data = (await res.json()) as {
        remoteStatus?: RemoteAccessStatus;
        callLogs?: WhatsAppCallRecord[];
        metaApiNote?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Call failed');
      if (data.remoteStatus) setRemoteStatus(data.remoteStatus);
      if (data.callLogs) setCallLogs(data.callLogs);
      notify(data.metaApiNote || 'ZARA কল শুরু করেছে!');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not initiate call.');
    }
  };

  const currentTabLabel = NAV_ITEMS.find((n) => n.id === tab)?.label || 'Dashboard';

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-[#090B10]">
        <div className="flex items-center gap-3 text-sm font-medium text-slate-500 dark:text-slate-400">
          <Loader2 className="h-5 w-5 animate-spin text-blue-500" />
          <span>Loading ZARA Workspace...</span>
        </div>
      </div>
    );
  }

  const isCockpitHome = tab === 'home';

  const activeDesign = { ...DEFAULT_CLIENT_UI_DESIGN, ...(settings.uiDesign ?? {}) };

  return (
    <div
      className={`flex min-h-screen ${
        isCockpitHome
          ? 'text-slate-100'
          : 'bg-slate-50 text-slate-900 dark:bg-[#090B10] dark:text-slate-100'
      }`}
      style={isCockpitHome ? { backgroundColor: activeDesign.canvasColor } : undefined}
    >
      {/* Desktop Left Sidebar (hidden on Stonic Cockpit Home so 3-column view gets full desktop width) */}
      <aside
        className={`hidden w-60 shrink-0 flex-col justify-between border-r border-slate-200 bg-white px-3 py-5 dark:border-white/10 dark:bg-[#0B0E16] ${
          isCockpitHome ? 'lg:hidden' : 'lg:flex'
        }`}
      >
        <div>
          <div className="flex items-center gap-2.5 px-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-600 text-white">
              <Sparkles className="h-4 w-4" />
            </div>
            <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
              {activeDesign.brandTitle}
            </span>
          </div>

          <nav className="mt-7 space-y-1">
            {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-cyan-600/10 text-cyan-600 dark:bg-cyan-500/15 dark:text-cyan-300'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.04] dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="border-t border-slate-200 px-3 pt-4 dark:border-white/10">
          <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
            {settings.userName}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {memories.length} memories · {tasks.filter((t) => t.status === 'todo').length} open tasks
          </p>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-50 flex w-64 flex-col bg-white p-4 dark:bg-[#0B0E16]">
            <div className="flex items-center justify-between px-2">
              <span className="font-display text-lg font-bold text-slate-900 dark:text-white">
                {activeDesign.brandTitle}
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close menu"
              >
                <X className="h-5 w-5 text-slate-500" />
              </button>
            </div>
            <nav className="mt-6 space-y-1">
              {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setTab(id);
                    setMobileMenuOpen(false);
                  }}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${
                    tab === id
                      ? 'bg-cyan-600/10 text-cyan-600 dark:bg-cyan-500/15 dark:text-cyan-300'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{label}</span>
                </button>
              ))}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Workspace Window Bar */}
        <header
          className={`sticky top-0 z-20 flex h-13 items-center justify-between gap-4 border-b px-4 backdrop-blur-md sm:px-5 ${
            isCockpitHome
              ? 'border-cyan-400/20 bg-[#050C19]/95 text-slate-100'
              : 'border-slate-200 bg-white/90 dark:border-white/10 dark:bg-[#090B10]/90'
          }`}
        >
          {/* Zone 1: Brand / Breadcrumb */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.06] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>

            {isCockpitHome ? (
              <div className="flex items-center gap-2">
                <div
                  className="flex h-6 w-6 items-center justify-center rounded-md border"
                  style={{
                    borderColor: activeDesign.accentColor,
                    color: activeDesign.accentColor,
                    backgroundColor: `${activeDesign.surfaceColor}cc`,
                  }}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                </div>
                <span className="font-display text-sm font-bold tracking-wider text-white whitespace-nowrap">
                  {activeDesign.brandTitle}
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-sm">
                <span className="font-medium text-slate-400">{activeDesign.brandTitle}</span>
                <span className="text-slate-300 dark:text-slate-600">/</span>
                <span className="font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                  {currentTabLabel}
                </span>
              </div>
            )}
          </div>

          {/* Zone 2: Horizontal Window Navigation Links on Cockpit Home */}
          {isCockpitHome && (
            <nav className="no-scrollbar hidden items-center gap-1 overflow-x-auto lg:flex">
              {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
                const active = tab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTab(id)}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-cyan-500/15 text-cyan-200 border border-cyan-400/30'
                        : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-100'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </nav>
          )}

          {/* Zone 3: Global Actions & Window Controls */}
          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition-colors whitespace-nowrap shrink-0 ${
                isCockpitHome
                  ? 'border-cyan-400/20 bg-[#081326] text-slate-300 hover:border-cyan-400/45 hover:text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-500 hover:border-slate-300 hover:text-slate-800 dark:border-white/10 dark:bg-[#10141F] dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">Search</span>
              <kbd className="hidden rounded bg-white/10 px-1 py-0.5 font-mono text-[10px] sm:inline">
                ⌘K
              </kbd>
            </button>

            {!isCockpitHome && (
              <button
                type="button"
                onClick={() =>
                  void handleUpdateSettings({
                    theme: settings.theme === 'dark' ? 'light' : 'dark',
                  })
                }
                aria-label="Toggle theme"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/[0.06]"
              >
                {settings.theme === 'dark' ? (
                  <Sun className="h-4 w-4" />
                ) : (
                  <Moon className="h-4 w-4" />
                )}
              </button>
            )}

            <button
              type="button"
              onClick={async () => {
                await createThread('zara-core');
                setTab('chat');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-400 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Chat</span>
            </button>

            <button
              type="button"
              onClick={handleTriggerPowerClose}
              title={getDesktopBridge()?.isElectron ? 'Close ZARA Desktop' : 'Standby / Close Animation'}
              aria-label="Close or Standby ZARA"
              className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors shrink-0 ${
                isCockpitHome
                  ? 'border-cyan-400/20 bg-[#081326] text-slate-300 hover:border-rose-400/50 hover:text-rose-300'
                  : 'border-slate-200 bg-slate-50 text-slate-500 hover:border-rose-400/50 hover:text-rose-500 dark:border-white/10 dark:bg-[#10141F] dark:text-slate-400 dark:hover:text-rose-300'
              }`}
            >
              <Power className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        {/* Active View */}
        <main className="flex-1 overflow-x-hidden">
          <Suspense fallback={<div className="p-6 text-sm text-slate-400">Loading…</div>}>
          <AnimatePresence mode="wait">
          <motion.div
            key={tab}
            initial={{ opacity: 0, y: 6, scale: 0.994 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.996 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          >
          {tab === 'home' && (
            <CommandHome
              userName={settings.userName}
              activeThreadId={activeThreadId}
              messages={messages}
              agents={agents}
              memories={memories}
              tasks={tasks}
              filesCount={files.length}
              brains={brains}
              primaryBrain={settings.primaryBrain}
              secondaryBrain={settings.secondaryBrain}
              selfUpdates={selfUpdates}
              remoteStatus={remoteStatus}
              remoteToken={remoteToken}
              wsConnected={remoteSocket.connected}
              devices={remoteSocket.devices}
              onOpenBrainWizard={() => setBrainWizardOpen(true)}
              defaultVoice={settings.voiceName}
              languageMode={settings.languageMode}
              outputMode={settings.outputMode || 'voice'}
              uiDesign={settings.uiDesign}
              autoSpeak={settings.autoSpeak}
              autoListen={settings.autoListen ?? true}
              onToggleAutoSpeak={(autoSpeak) => handleUpdateSettings({ autoSpeak })}
              onToggleAutoListen={(autoListen) => handleUpdateSettings({ autoListen })}
              onChangeOutputMode={(outputMode) => handleUpdateSettings({ outputMode })}
              onChangeLanguage={(languageMode) => handleUpdateSettings({ languageMode })}
              shouldPlayInitialEntrance={!hasInitialWelcomed}
              onInitialWelcomePlayed={() => setHasInitialWelcomed(true)}
              onNavigate={setTab}
              onOpenConference={(confId) => void handleOpenConference(!confId, confId)}
              onCreateThread={createThread}
              onStreamCompleted={handleStreamCompleted}
              onToggleTask={handleToggleTask}
              onCreateTask={handleCreateTask}
              onAddMemory={handleAddMemory}
              onUnlockRemote={handleDashboardUnlockRemote}
              onTriggerQuickRemoteAction={handleDashboardRemoteAction}
              onTriggerQuickCall={handleDashboardQuickCall}
              jarvisAutonomy={jarvisAutonomy}
              jarvisMissions={jarvisMissions}
              jarvisRoutines={jarvisRoutines}
              jarvisEvents={jarvisEvents}
              jarvisTelemetry={jarvisTelemetry}
              latestJarvisEvent={latestJarvisEvent}
              liveToolActivity={liveToolActivity}
              onUpdateJarvisAutonomy={handleUpdateJarvisAutonomy}
              onStartJarvisMission={handleStartJarvisMission}
              onCancelJarvisMission={handleCancelJarvisMission}
              onTriggerJarvisPulse={handleTriggerJarvisPulse}
              onToggleJarvisRoutine={handleToggleJarvisRoutine}
              onRunJarvisRoutine={handleRunJarvisRoutine}
              onNotify={notify}
            />
          )}

          {tab === 'chat' && (
            <ChatWorkspace
              threads={threads}
              activeThreadId={activeThreadId}
              messages={messages}
              agents={agents}
              vaultFiles={files}
              brains={brains}
              primaryBrain={settings.primaryBrain}
              secondaryBrain={settings.secondaryBrain}
              onOpenBrainWizard={() => setBrainWizardOpen(true)}
              defaultThinking={settings.thinkingMode}
              defaultSearch={settings.webGroundingDefault}
              defaultVoice={settings.voiceName}
              languageMode={settings.languageMode}
              outputMode={settings.outputMode || 'voice'}
              autoSpeak={settings.autoSpeak}
              autoListen={settings.autoListen ?? true}
              onChangeOutputMode={(outputMode) => handleUpdateSettings({ outputMode })}
              onToggleAutoSpeak={(autoSpeak) => handleUpdateSettings({ autoSpeak })}
              onToggleAutoListen={(autoListen) => handleUpdateSettings({ autoListen })}
              pendingVaultFileId={pendingVaultFileId}
              onClearPendingVaultFile={() => setPendingVaultFileId(null)}
              pendingPrompt={pendingPrompt}
              onClearPendingPrompt={() => setPendingPrompt(null)}
              onSelectThread={selectThread}
              onCreateThread={createThread}
              onDeleteThread={deleteThread}
              onOpenYtStudio={handleOpenYtStudio}
              onOpenSocialHub={handleOpenSocialHub}
              onOpenConference={(confId) => void handleOpenConference(!confId, confId)}
              onStreamCompleted={handleStreamCompleted}
              onNotify={notify}
            />
          )}

          {tab === 'voice' && (
            <VoiceStudio
              activeThreadId={activeThreadId}
              defaultVoice={settings.voiceName}
              languageMode={settings.languageMode}
              autoListen={settings.autoListen ?? true}
              onToggleAutoListen={(autoListen) => handleUpdateSettings({ autoListen })}
              onChangeVoice={(voiceName) => handleUpdateSettings({ voiceName })}
              onStreamCompleted={handleStreamCompleted}
              onNotify={notify}
            />
          )}

          {tab === 'remote' && (
            <RemoteAccessHub
              remoteStatus={remoteStatus}
              callLogs={callLogs}
              deviceActionLogs={deviceActionLogs}
              androidNotifications={remoteSocket.androidNotifications}
              androidCapabilities={androidBridge.capabilities}
              requestingPermissions={androidBridge.requestingAll}
              remoteToken={remoteToken}
              remoteRole={remoteRole}
              wsConnected={remoteSocket.connected}
              devices={remoteSocket.devices}
              activeCall={remoteSocket.activeCall}
              lastRemoteReply={remoteSocket.lastRemoteReply}
              defaultVoice={settings.voiceName}
              languageMode={settings.languageMode}
              autoListen={settings.autoListen ?? true}
              initialAndroidMode={initialAndroidMode}
              onSetRemoteSession={(token, role, status, nextRelayRoomId, nextDeviceName) => {
                setRemoteToken(token);
                setRemoteRole(role);
                setRelayRoomId(nextRelayRoomId ?? null);
                setRemoteDeviceName(nextDeviceName);
                setRemoteStatus(status);
              }}
              onClearRemoteSession={() => {
                setRemoteToken(null);
                setRelayRoomId(null);
                saveSession(null);
                notify('Remote Access লক করা হয়েছে।');
              }}
              onUpdateStatus={(status, nextLogs, nextDeviceLogs) => {
                setRemoteStatus(status);
                if (nextLogs) setCallLogs(nextLogs);
                if (nextDeviceLogs) setDeviceActionLogs(nextDeviceLogs);
              }}
              onRequestAllAndroidPermissions={androidBridge.requestAllPermissions}
              onOpenNativeAccessibilitySettings={androidBridge.openNativeAccessibilitySettings}
              onOpenNativeNotificationSettings={androidBridge.openNativeNotificationSettings}
              onAcceptCall={async (call) => {
                await remoteSocket.acceptCall(call);
                setTab('remote');
              }}
              onEndCall={remoteSocket.endCall}
              onSendWsCommand={remoteSocket.sendRemoteCommand}
              onSyncRemoteResult={(res) => {
                if (Array.isArray(res.tasks)) setTasks(res.tasks as WorkspaceTask[]);
                if (Array.isArray(res.memories)) setMemories(res.memories as MemoryItem[]);
                if (Array.isArray(res.callLogs)) setCallLogs(res.callLogs);
                if (res.settings && typeof res.settings === 'object') {
                  setSettings(res.settings as ZaraSettings);
                }
                if (Array.isArray(res.brains)) setBrains(res.brains as BrainProviderInfo[]);
                if (Array.isArray(res.agents)) setAgents(res.agents as AgentProfile[]);
                if (res.remoteStatus && typeof res.remoteStatus === 'object') {
                  setRemoteStatus(res.remoteStatus as RemoteAccessStatus);
                }
                if (Array.isArray(res.selfUpdates)) {
                  setSelfUpdates(res.selfUpdates as SelfUpdateRecord[]);
                }
              }}
              onNotify={notify}
            />
          )}

          {tab === 'devices' && (
            <ConnectedDevicesHub
              wsConnected={remoteSocket.connected}
              liveDevices={remoteSocket.devices}
              remoteStatus={remoteStatus}
              deviceActionLogs={deviceActionLogs}
              onOpenRemote={() => setTab('remote')}
              onOpenMeshTools={() => setTab('tools')}
              onNotify={notify}
            />
          )}

          {tab === 'memory' && (
            <MemoryCore
              memories={memories}
              onAddMemory={handleAddMemory}
              onTogglePin={handleTogglePinMemory}
              onDeleteMemory={handleDeleteMemory}
            />
          )}

          {tab === 'agents' && (
            <AgentHub
              agents={agents}
              onStartAgentChat={async (agentId) => {
                await createThread(agentId);
                setTab('chat');
              }}
              onOpenYtStudio={handleOpenYtStudio}
              onOpenSocialHub={handleOpenSocialHub}
              onOpenConference={() => void handleOpenConference(true)}
              onToggleAgentEnabled={handleToggleAgentEnabled}
              onDelegateTask={handleDelegateAgent}
              onCreateAgent={handleCreateAgent}
              onDeleteAgent={handleDeleteAgent}
            />
          )}

          {tab === 'conference' && (
            <ConferenceRoom
              agents={agents}
              conferences={conferences}
              activeConferenceId={activeConferenceId}
              languageMode={settings.languageMode}
              primaryBrain={settings.primaryBrain}
              defaultVoice={settings.voiceName}
              onSelectConference={setActiveConferenceId}
              onConferencesChange={setConferences}
              onToggleAgentEnabled={handleToggleAgentEnabled}
              onSyncTasks={setTasks}
              onSyncYtProjects={setYtProjects}
              onSyncSocialPosts={setSocialPosts}
              onNavigate={setTab}
              onNotify={notify}
            />
          )}

          {tab === 'social-hub' && (
            <SocialMediaHub
              accounts={socialAccounts}
              posts={socialPosts}
              primaryBrain={settings.primaryBrain}
              onAccountsChange={setSocialAccounts}
              onPostsChange={setSocialPosts}
              onBackToAgents={() => setTab('agents')}
              onChatWithSocialAgent={async () => {
                await createThread('social-agent');
                setTab('chat');
              }}
              onNotify={notify}
            />
          )}

          {tab === 'yt-studio' && (
            <YtAgentStudio
              projects={ytProjects}
              selectedProjectId={selectedYtProjectId}
              defaultVoice={settings.voiceName}
              onProjectsChange={setYtProjects}
              onBackToAgents={() => setTab('agents')}
              onChatWithYtAgent={async () => {
                await createThread('yt-agent');
                setTab('chat');
              }}
              onNotify={notify}
            />
          )}

          {tab === 'tools' && (
            <ToolsSuite
              brains={brains}
              primaryBrain={settings.primaryBrain}
              secondaryBrain={settings.secondaryBrain}
              onTasksAdded={(newTasks) => setTasks((prev) => [...newTasks, ...prev])}
              onNotify={notify}
            />
          )}

          {tab === 'files' && (
            <VaultFiles
              files={files}
              onUploadFile={handleUploadFile}
              onDeleteFile={handleDeleteFile}
              onAskInChat={(fileId) => {
                setPendingVaultFileId(fileId);
                setTab('chat');
              }}
              onNotify={notify}
            />
          )}

          {tab === 'settings' && (
            <SettingsView
              settings={settings}
              brains={brains}
              geminiConfigured={geminiConfigured}
              selfUpdates={selfUpdates}
              onClearSelfUpdates={handleClearSelfUpdates}
              onUpdateSettings={handleUpdateSettings}
              onSaveBrainRouting={handleSaveBrainRouting}
              onVerifyBrain={handleVerifyBrain}
              onToggleBrainEnabled={handleToggleBrainEnabled}
              onOpenBrainWizard={() => setBrainWizardOpen(true)}
              onVerifyAndRestartDesign={handleVerifyAndRestartDesign}
              onResetWorkspace={handleResetWorkspace}
              onExportWorkspace={handleExportWorkspace}
            />
          )}
          </motion.div>
          </AnimatePresence>
          </Suspense>
        </main>
      </div>

      {brainWizardOpen && (
        <BrainSetupModal
          open={brainWizardOpen}
          brains={brains}
          primaryBrain={settings.primaryBrain}
          secondaryBrain={settings.secondaryBrain}
          onVerifyBrain={handleVerifyBrain}
          onToggleBrainEnabled={handleToggleBrainEnabled}
          onSaveRouting={handleSaveBrainRouting}
          onClose={() => {
            setBrainWizardOpen(false);
            if (!settings.brainSetupCompleted) {
              void handleUpdateSettings({ brainSetupCompleted: true });
            }
          }}
        />
      )}

      {/* Global Search Modal */}
      <AnimatePresence>
      {searchOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-20 backdrop-blur-sm"
        >
          <motion.div
            initial={{ opacity: 0, y: -10, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.97 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-white/10 dark:bg-[#10141F]"
          >
            <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3 dark:border-white/10">
              <Search className="h-4 w-4 text-slate-400" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search conversations, memories, or tasks..."
                className="flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-white"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                aria-label="Close search"
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-96 overflow-y-auto p-4">
              {!searchQuery.trim() ? (
                <p className="py-6 text-center text-xs text-slate-400">
                  Type keywords to search across all threads, messages, memories, and tasks.
                </p>
              ) : !searchResults ? (
                <p className="py-6 text-center text-xs text-slate-400">Searching...</p>
              ) : searchResults.threads.length === 0 &&
                searchResults.memories.length === 0 &&
                searchResults.tasks.length === 0 &&
                searchResults.messages.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">
                  No results found for &ldquo;{searchQuery}&rdquo;.
                </p>
              ) : (
                <div className="space-y-4">
                  {searchResults.threads.length > 0 && (
                    <div>
                      <p className="text-[11px] font-semibold text-slate-400">Conversations</p>
                      <div className="mt-1.5 space-y-1">
                        {searchResults.threads.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={async () => {
                              await selectThread(t.id);
                              setTab('chat');
                              setSearchOpen(false);
                            }}
                            className="block w-full rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-800 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/[0.05]"
                          >
                            {t.title}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {searchResults.memories.length > 0 && (
                    <div>
                      <p className="text-[11px] font-semibold text-slate-400">Memories</p>
                      <div className="mt-1.5 space-y-1">
                        {searchResults.memories.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => {
                              setTab('memory');
                              setSearchOpen(false);
                            }}
                            className="block w-full rounded-lg px-2.5 py-2 text-left text-xs text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/[0.05]"
                          >
                            <span className="font-semibold">{m.title}</span> — {m.content}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {searchResults.tasks.length > 0 && (
                    <div>
                      <p className="text-[11px] font-semibold text-slate-400">Tasks</p>
                      <div className="mt-1.5 space-y-1">
                        {searchResults.tasks.map((tk) => (
                          <button
                            key={tk.id}
                            type="button"
                            onClick={() => {
                              setTab('home');
                              setSearchOpen(false);
                            }}
                            className="block w-full rounded-lg px-2.5 py-2 text-left text-xs text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/[0.05]"
                          >
                            {tk.title} ({tk.status})
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* Live Incoming Call Overlay (Visible across all tabs) */}
      {remoteSocket.incomingCall && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md">
          <div className="w-full max-w-sm rounded-3xl border border-teal-400/35 bg-[#090E1A] p-6 text-center shadow-[0_0_80px_rgba(20,184,166,0.28)]">
            <div className="mx-auto flex h-16 w-16 animate-pulse items-center justify-center rounded-full bg-teal-500/20 text-teal-400">
              <PhoneCall className="h-8 w-8" />
            </div>
            <p className="mt-4 text-xs font-semibold uppercase tracking-widest text-teal-400">
              ZARA ইনকামিং কল
            </p>
            <h3 className="mt-1 font-display text-xl font-bold text-white">
              {remoteSocket.incomingCall.reason}
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-300">
              {remoteSocket.incomingCall.spokenPrompt ||
                'জারা আপনার সাথে কথা বলে জরুরি কাজ সম্পন্ন করতে কল করছে।'}
            </p>
            <div className="mt-6 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => void remoteSocket.declineCall(remoteSocket.incomingCall!)}
                className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-rose-600 px-4 py-3 text-xs font-semibold text-white hover:bg-rose-500"
              >
                <PhoneOff className="h-4 w-4" />
                <span>কেটে দিন</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  const call = remoteSocket.incomingCall!;
                  await remoteSocket.acceptCall(call);
                  setTab('remote');
                }}
                className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-teal-500 px-4 py-3 text-xs font-semibold text-slate-950 hover:bg-teal-400"
              >
                <PhoneCall className="h-4 w-4" />
                <span>কল ধরুন</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Autonomous Self-Design Auto-Test & Auto-Restart Verification HUD */}
      {selfDesignOverlay && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 px-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-cyan-400/35 bg-[#071222] p-5 text-slate-100 shadow-[0_0_50px_rgba(34,211,238,0.2)]">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                {selfDesignOverlay.report.passed ? (
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
                ) : (
                  <AlertTriangle className="h-5 w-5 shrink-0 text-amber-400" />
                )}
                <div>
                  <h3 className="font-display text-sm font-semibold text-white">
                    {selfDesignOverlay.report.passed
                      ? `Self-Design Auto-Test Passed (Rev #${selfDesignOverlay.report.revision})`
                      : 'Self-Design Rolled Back Safely'}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {selfDesignOverlay.report.passed
                      ? selfDesignOverlay.paused
                        ? 'অটো-টেস্ট সফল হয়েছে। রিস্টার্ট স্থগিত রাখা হয়েছে।'
                        : `অটো-টেস্ট পাস করেছে — ${selfDesignOverlay.countdown} সেকেন্ডে অটো-রিস্টার্ট হচ্ছে...`
                      : 'নিরাপত্তা ও কন্ট্রাস্ট পরীক্ষায় ত্রুটি ধরা পড়ায় পূর্বের ডিজাইন রাখা হয়েছে।'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelfDesignOverlay(null)}
                aria-label="Close test report"
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2">
              {selfDesignOverlay.report.checks.map((chk) => (
                <div
                  key={chk.name}
                  className="flex items-start gap-2 rounded-lg border border-white/10 bg-[#040914]/90 px-3 py-2 text-xs"
                >
                  {chk.passed ? (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                  )}
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-100">{chk.name}</p>
                    <p className="text-[11px] text-slate-400">{chk.detail}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
              {selfDesignOverlay.report.passed ? (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setSelfDesignOverlay((prev) =>
                        prev ? { ...prev, paused: true } : null,
                      )
                    }
                    className="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-white/5 whitespace-nowrap"
                  >
                    Stay Without Reload
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        sessionStorage.setItem(
                          'zara_post_restart_notice',
                          `Rev #${selfDesignOverlay.report.revision}`,
                        );
                      } catch {
                        // Ignore storage restriction
                      }
                      window.location.reload();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 whitespace-nowrap"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                    <span>
                      {selfDesignOverlay.paused
                        ? 'Restart Now'
                        : `Restart Now (${selfDesignOverlay.countdown}s)`}
                    </span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setSelfDesignOverlay(null)}
                  className="rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-500"
                >
                  OK
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <OfflineIndicator />

      {/* Toast Notification */}
      <AnimatePresence>
      {toast && (
        <motion.div
          role="status"
          initial={{ opacity: 0, y: 12, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 8, scale: 0.97 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="fixed bottom-5 right-5 z-50 flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs font-medium text-slate-800 shadow-lg dark:border-white/15 dark:bg-[#141926] dark:text-slate-100"
        >
          <span>{toast}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </motion.div>
      )}
      </AnimatePresence>

      <ZaraLifecycleStage
        phase={lifecyclePhase}
        brandTitle={activeDesign.brandTitle}
        accentColor={activeDesign.accentColor}
        secondaryColor={activeDesign.secondaryColor}
        isElectronDesktop={Boolean(getDesktopBridge()?.isElectron)}
        onSkipOpening={() => setLifecyclePhase('active')}
        onWakeUp={() => setLifecyclePhase('opening')}
      />
    </div>
  );
}
