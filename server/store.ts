import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type {
  AgentProfile,
  AndroidDeviceActionRecord,
  AndroidPermissionsConfig,
  AndroidTelemetrySnapshot,
  AuthorizedMeshNode,
  BrainProviderId,
  ChatMessage,
  ChatThread,
  ConferenceSession,
  JarvisAutonomyConfig,
  JarvisLiveEvent,
  JarvisMission,
  JarvisRoutine,
  MemoryItem,
  PairedDeviceRecord,
  PcActionRecord,
  PcControlPermissionsConfig,
  SelfUpdateRecord,
  SocialAccount,
  SocialPost,
  UiDesignConfig,
  VaultFile,
  WhatsAppCallRecord,
  WorkspaceTask,
  YtProject,
  ZaraSettings,
} from '../src/types.js';

export const DEFAULT_UI_DESIGN: UiDesignConfig = {
  accentColor: '#22d3ee',
  secondaryColor: '#2dd4bf',
  surfaceColor: '#060e1c',
  canvasColor: '#040914',
  accentPreset: 'cyan',
  glowIntensity: 1.0,
  panelRadiusPx: 12,
  fontScale: 1.0,
  avatarStyle: 'smoke',
  avatarHeightPx: 250,
  layoutPreset: 'cockpit',
  showGlobe: true,
  showCircuitRail: true,
  showGlobalHub: true,
  brandTitle: 'ZARA',
  panelCaption: 'SYSTEM READY',
  revision: 1,
};

export interface BrainConfigEntry {
  enabled: boolean;
  modelOverride?: string;
  lastVerifiedAt?: string;
  availableModels?: string[];
  authInvalid?: boolean;
}

export interface StoreData {
  threads: ChatThread[];
  messages: ChatMessage[];
  memories: MemoryItem[];
  agents: AgentProfile[];
  tasks: WorkspaceTask[];
  files: VaultFile[];
  settings: ZaraSettings;
  brains: Record<BrainProviderId, BrainConfigEntry>;
  remoteAccess: {
    passcodeHash?: string;
    passcodeSalt?: string;
    defaultPhoneNumber: string;
    autoCallOnAlerts: boolean;
    allowCallTaskExecution: boolean;
    autoStartPublicTunnel?: boolean;
    publicRelayUrl?: string;
    relayRoomId?: string;
    relayHostSecret?: string;
    pairedDevices?: PairedDeviceRecord[];
    devicePermissions: AndroidPermissionsConfig;
  };
  latestAndroidTelemetry?: AndroidTelemetrySnapshot;
  callLogs: WhatsAppCallRecord[];
  deviceActionLogs: AndroidDeviceActionRecord[];
  selfUpdates: SelfUpdateRecord[];
  meshNodes: AuthorizedMeshNode[];
  ytProjects: YtProject[];
  socialAccounts: SocialAccount[];
  socialPosts: SocialPost[];
  conferences: ConferenceSession[];
  pcControl: {
    permissions: PcControlPermissionsConfig;
    actionLogs: PcActionRecord[];
    allowedBasePaths: string[];
  };
  jarvis: {
    autonomy: JarvisAutonomyConfig;
    missions: JarvisMission[];
    routines: JarvisRoutine[];
    events: JarvisLiveEvent[];
  };
}

const DATA_DIR = process.env.ZARA_DATA_DIR?.trim()
  ? path.resolve(process.env.ZARA_DATA_DIR.trim())
  : path.resolve(process.cwd(), 'data');
const STORE_FILE = path.join(DATA_DIR, 'zara-store.json');

export function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

function defaultAgents(): AgentProfile[] {
  return [
    {
      id: 'zara-core',
      name: 'ZARA Core',
      role: 'Personal AI & Voice Partner',
      description:
        'Warm, intelligent personal assistant for Bengali & English voice conversations, direct PC software control (A-Z), memory, tasks, and Android remote control.',
      systemPrompt:
        'You are ZARA, a warm, intelligent, loyal personal AI assistant. Communicate clearly, proactively help manage tasks and memories, and follow user preferences faithfully.',
      defaultSearch: true,
      defaultThinking: 'medium',
      voiceName: 'Aoede',
      isCustom: false,
      toolkits: ['pc_control'],
    },
    {
      id: 'code-architect',
      name: 'Code Architect',
      role: 'Senior Systems & Full-Stack Engineer',
      description:
        'Specialized in TypeScript, React, Node.js, C++, and clean modular architecture with practical debugging.',
      systemPrompt:
        'You are ZARA Code Architect. Provide crisp, production-ready code, root-cause diagnostics, and modular architecture guidance.',
      defaultSearch: false,
      defaultThinking: 'high',
      voiceName: 'Kore',
      isCustom: false,
    },
    {
      id: 'deep-researcher',
      name: 'Deep Researcher',
      role: 'Web Intelligence & Fact Analyst',
      description:
        'Synthesizes live web sources, compares evidence, and produces structured executive briefings.',
      systemPrompt:
        'You are ZARA Deep Researcher. Verify claims with live search grounding when enabled and present concise, well-sourced conclusions.',
      defaultSearch: true,
      defaultThinking: 'xhigh',
      voiceName: 'Zephyr',
      isCustom: false,
    },
    {
      id: 'creative-studio',
      name: 'Creative Studio',
      role: 'Writing, Strategy & Media Director',
      description:
        'Crafts compelling scripts, bilingual copy, visual concepts, and interactive blueprints.',
      systemPrompt:
        'You are ZARA Creative Studio. Blend clarity, rhythm, and originality across Bengali and English writing and visual planning.',
      defaultSearch: false,
      defaultThinking: 'medium',
      voiceName: 'Leda',
      isCustom: false,
      enabled: true,
    },
    {
      id: 'yt-agent',
      name: 'YT Agent',
      role: 'YouTube Story, Scene, Video, Voice, SEO & Upload Specialist',
      description:
        'Dedicated end-to-end YouTube production agent handling AI Story & Script writing, Scene & Character design, Video + Voiceover generation, Thumbnail + SEO optimization, and authorized YouTube Upload & Scheduling.',
      systemPrompt:
        'You are YT Agent, the dedicated YouTube Creator & Production specialist managed under ZARA. You handle AI Story/Script generation, Scene & Character creation, Video & Voiceover production, Thumbnail & SEO optimization, YouTube research/player control, and authorized YouTube Upload & Scheduling preparation in Bengali and English. Always use your yt_studio_* and youtube_* tools when asked to create or manage YouTube content, and never fabricate upload confirmations.',
      defaultSearch: true,
      defaultThinking: 'high',
      voiceName: 'Zephyr',
      isCustom: false,
      enabled: true,
      toolkits: ['youtube', 'yt_studio'],
    },
    {
      id: 'social-agent',
      name: 'Social Agent',
      role: 'Multi-Platform Social Media Manager & Publisher',
      description:
        'Connects and manages all your social media accounts (Facebook, Instagram, X, LinkedIn, TikTok, Threads, Discord, Telegram, Reddit), generates tailored bilingual campaigns, and publishes with your confirmation.',
      systemPrompt:
        'You are Social Agent, the dedicated Multi-Platform Social Media Manager working under Boss ZARA. You help connect social media accounts across all platforms, draft engaging Bengali & English platform-specific posts, plan schedules, and publish posts via authorized platform APIs when confirmed by the user. Always use social_* tools when inspecting accounts or creating/publishing social posts.',
      defaultSearch: true,
      defaultThinking: 'medium',
      voiceName: 'Leda',
      isCustom: false,
      enabled: true,
      toolkits: ['social_media', 'youtube'],
    },
  ];
}

function createInitialStore(): StoreData {
  const now = new Date().toISOString();
  return {
    threads: [
      {
        id: 'thread-welcome',
        title: 'Welcome to ZARA Workspace',
        agentId: 'zara-core',
        createdAt: now,
        updatedAt: now,
      },
    ],
    messages: [],
    memories: [
      {
        id: 'mem-default-1',
        title: 'Preferred Language & Voice',
        content: 'Speak naturally in warm Bengali by default with female voice Aoede.',
        category: 'preference',
        pinned: true,
        createdAt: now,
      },
    ],
    agents: defaultAgents(),
    tasks: [
      {
        id: 'task-default-1',
        title: 'Configure your preferred AI Brain API key',
        notes: 'Open Settings or Brain Setup to add a Gemini, OpenAI, OmniRoute, or FreeLLMAPI key.',
        priority: 'high',
        status: 'todo',
        dueLabel: 'Today',
        createdAt: now,
      },
    ],
    files: [],
    settings: {
      userName: 'Jubayed',
      voiceName: 'Aoede',
      autoSpeak: true,
      autoListen: true,
      outputMode: 'voice',
      thinkingMode: 'medium',
      webGroundingDefault: true,
      languageMode: 'bn',
      theme: 'dark',
      primaryBrain: 'gemini',
      secondaryBrain: 'openai',
      brainSetupCompleted: false,
      uiDesign: { ...DEFAULT_UI_DESIGN },
    },
    brains: {
      gemini: { enabled: true },
      freellmapi: { enabled: true },
      omniroute: { enabled: true },
      openai: { enabled: true },
      ollama: { enabled: true },
    },
    remoteAccess: {
      defaultPhoneNumber: '',
      autoCallOnAlerts: true,
      allowCallTaskExecution: true,
      autoStartPublicTunnel: false,
      publicRelayUrl: process.env.ZARA_PUBLIC_RELAY_URL?.trim() || '',
      pairedDevices: [],
      devicePermissions: {
        deviceControlEnabled: true,
        allowRemoteCamera: true,
        allowRemoteLocation: true,
        allowRemoteNotifications: true,
        allowRemoteAppLaunch: true,
        allowRemoteSystemActions: true,
      },
    },
    callLogs: [],
    deviceActionLogs: [],
    selfUpdates: [],
    meshNodes: [],
    ytProjects: [],
    socialAccounts: [],
    socialPosts: [],
    conferences: [],
    pcControl: {
      permissions: {
        pcControlEnabled: true,
        allowAppLaunchAndClose: true,
        allowGuiAutomation: true,
        allowFileSystem: true,
        allowTerminalCommands: true,
      },
      actionLogs: [],
      allowedBasePaths: [],
    },
    jarvis: {
      autonomy: {
        enabled: true,
        proactivityLevel: 'jarvis_full',
        liveVoiceUpdates: true,
        proactiveCheckInMinutes: 3,
        systemMonitorEnabled: true,
        autoExecuteTasks: true,
        announceForegroundAppChanges: true,
      },
      missions: [],
      routines: [
        {
          id: 'routine-system-guardian',
          name: 'PC Resource & System Guardian',
          description: 'Monitors CPU, RAM, and active software; alerts if memory runs critically high.',
          prompt:
            'Inspect current PC environment, open windows, and high resource usage; summarize status and offer or create helpful cleanup actions.',
          triggerType: 'interval',
          intervalMinutes: 15,
          enabled: true,
          createdAt: now,
        },
        {
          id: 'routine-task-autopilot',
          name: 'Autonomous Task & Priority Pilot',
          description: 'Reviews open high-priority tasks and prepares actionable progress or reminders without waiting.',
          prompt:
            'Review open workspace tasks, identify the most urgent item, prepare concrete next steps or execute safe prep work, and brief the user concisely.',
          triggerType: 'interval',
          intervalMinutes: 20,
          enabled: true,
          createdAt: now,
        },
        {
          id: 'routine-morning-brief',
          name: 'Dhaka Morning Executive Briefing',
          description: 'Delivers weather, time, and top priorities automatically at 08:30 Dhaka time.',
          prompt:
            'Deliver a crisp morning briefing covering Dhaka weather, pending high-priority tasks, and readiness status.',
          triggerType: 'daily_time',
          dailyTime: '08:30',
          enabled: true,
          createdAt: now,
        },
        {
          id: 'routine-night-care',
          name: 'Late Night Wellness & Wrap-Up',
          description: 'Proactively checks on you at 23:30 Dhaka time if still working late.',
          prompt:
            'Check open tasks and kindly remind the user to wrap up late-night work, save progress, and get rest.',
          triggerType: 'daily_time',
          dailyTime: '23:30',
          enabled: true,
          createdAt: now,
        },
      ],
      events: [],
    },
  };
}

let cachedStore: StoreData | null = null;

function mergeWithDefaults(parsed: Partial<StoreData>): StoreData {
  const base = createInitialStore();
  const parsedAgents =
    Array.isArray(parsed.agents) && parsed.agents.length > 0 ? parsed.agents : base.agents;
  const mergedAgents: AgentProfile[] = parsedAgents
    .filter((a) => a.id !== 'pc-agent')
    .map((a) => {
      if (a.id === 'zara-core') {
        const existingToolkits = Array.isArray(a.toolkits) ? a.toolkits : [];
        return {
          ...a,
          enabled: a.enabled ?? true,
          toolkits: existingToolkits.includes('pc_control')
            ? existingToolkits
            : [...existingToolkits, 'pc_control'],
        };
      }
      return {
        ...a,
        enabled: a.enabled ?? true,
        toolkits: Array.isArray(a.toolkits)
          ? a.toolkits.filter((t) => t !== 'pc_control')
          : undefined,
      };
    });
  const ytDefault = base.agents.find((a) => a.id === 'yt-agent');
  if (ytDefault && !mergedAgents.some((a) => a.id === 'yt-agent' || a.name.toLowerCase() === 'yt agent')) {
    mergedAgents.push(ytDefault);
  }
  const socialDefault = base.agents.find((a) => a.id === 'social-agent');
  if (socialDefault && !mergedAgents.some((a) => a.id === 'social-agent' || a.name.toLowerCase() === 'social agent')) {
    mergedAgents.push(socialDefault);
  }
  return {
    ...base,
    ...parsed,
    threads: Array.isArray(parsed.threads) && parsed.threads.length > 0 ? parsed.threads : base.threads,
    messages: Array.isArray(parsed.messages) ? parsed.messages : base.messages,
    memories: Array.isArray(parsed.memories) ? parsed.memories : base.memories,
    agents: mergedAgents,
    tasks: Array.isArray(parsed.tasks) ? parsed.tasks : base.tasks,
    files: Array.isArray(parsed.files) ? parsed.files : base.files,
    settings: {
      ...base.settings,
      ...(parsed.settings ?? {}),
      uiDesign: {
        ...DEFAULT_UI_DESIGN,
        ...(parsed.settings?.uiDesign ?? {}),
      },
    },
    brains: {
      ...base.brains,
      ...(parsed.brains ?? {}),
    },
    remoteAccess: {
      ...base.remoteAccess,
      ...(parsed.remoteAccess ?? {}),
      devicePermissions: {
        ...base.remoteAccess.devicePermissions,
        ...(parsed.remoteAccess?.devicePermissions ?? {}),
      },
    },
    callLogs: Array.isArray(parsed.callLogs) ? parsed.callLogs : [],
    deviceActionLogs: Array.isArray(parsed.deviceActionLogs) ? parsed.deviceActionLogs : [],
    selfUpdates: Array.isArray(parsed.selfUpdates) ? parsed.selfUpdates : [],
    meshNodes: Array.isArray(parsed.meshNodes) ? parsed.meshNodes : [],
    ytProjects: Array.isArray(parsed.ytProjects) ? parsed.ytProjects : [],
    socialAccounts: Array.isArray(parsed.socialAccounts) ? parsed.socialAccounts : [],
    socialPosts: Array.isArray(parsed.socialPosts) ? parsed.socialPosts : [],
    conferences: Array.isArray(parsed.conferences) ? parsed.conferences : [],
    pcControl: {
      permissions: {
        ...base.pcControl.permissions,
        ...(parsed.pcControl?.permissions ?? {}),
      },
      actionLogs: Array.isArray(parsed.pcControl?.actionLogs) ? parsed.pcControl.actionLogs : [],
      allowedBasePaths: Array.isArray(parsed.pcControl?.allowedBasePaths)
        ? parsed.pcControl.allowedBasePaths
        : [],
    },
    jarvis: {
      autonomy: {
        ...base.jarvis.autonomy,
        ...(parsed.jarvis?.autonomy ?? {}),
      },
      missions: Array.isArray(parsed.jarvis?.missions)
        ? parsed.jarvis.missions.map((m) =>
            m.status === 'running' || m.status === 'queued'
              ? {
                  ...m,
                  status: 'failed' as const,
                  error: 'Interrupted by server restart',
                  currentStepLabel: 'Interrupted on restart',
                }
              : m,
          )
        : [],
      routines:
        Array.isArray(parsed.jarvis?.routines) && parsed.jarvis.routines.length > 0
          ? parsed.jarvis.routines
          : base.jarvis.routines,
      events: Array.isArray(parsed.jarvis?.events) ? parsed.jarvis.events.slice(0, 60) : [],
    },
  };
}

export function getStore(): StoreData {
  if (cachedStore) return cachedStore;
  try {
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<StoreData>;
      cachedStore = mergeWithDefaults(parsed);
      return cachedStore;
    }
  } catch (err) {
    console.warn('Could not read store file, initializing defaults:', err);
  }
  cachedStore = createInitialStore();
  saveStore();
  return cachedStore;
}

export function saveStore(): void {
  if (!cachedStore) return;
  try {
    fs.mkdirSync(path.dirname(STORE_FILE), { recursive: true });
    const tmp = `${STORE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(cachedStore, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, STORE_FILE);
  } catch (err) {
    console.warn('Failed to persist store:', err);
  }
}

export function resetStore(): StoreData {
  const existingRemote = cachedStore?.remoteAccess;
  cachedStore = createInitialStore();
  if (existingRemote?.passcodeHash && existingRemote?.passcodeSalt) {
    cachedStore.remoteAccess.passcodeHash = existingRemote.passcodeHash;
    cachedStore.remoteAccess.passcodeSalt = existingRemote.passcodeSalt;
  }
  saveStore();
  return cachedStore;
}
