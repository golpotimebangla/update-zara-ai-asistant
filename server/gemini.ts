import { GoogleGenAI, ThinkingLevel, type FunctionDeclaration, Type } from '@google/genai';
import type { ThinkingMode } from '../src/types.js';

export const GEMINI_CHAT_MODEL = 'gemini-4-hydrogen';
export const GEMINI_FALLBACK_MODEL = 'gemini-3.5-flash-lite';
export const GEMINI_TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';
export const GEMINI_TTS_MODEL = 'gemini-3.8-flash-lite-tts';
export const GEMINI_TTS_DESIGN_MODEL = 'gemini-3.8-flash-tts';
export const GEMINI_LIVE_MODEL = 'gemini-4-live';

export function getGeminiApiKeys(): string[] {
  const candidates = [
    process.env.GEMINI_API_KEY,
    ...(process.env.GEMINI_API_KEYS || '').split(/[,\n]/),
    process.env.GEMINI_API_KEY_2,
    process.env.GEMINI_API_KEY_3,
    process.env.GEMINI_API_KEY_4,
    process.env.GEMINI_API_KEY_5,
  ];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of candidates) {
    let trimmed = (raw || '').replace(/[\r\n]+/g, '').trim();
    while (
      trimmed.length >= 2 &&
      ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
        (trimmed.startsWith("'") && trimmed.endsWith("'")))
    ) {
      trimmed = trimmed.slice(1, -1).trim();
    }
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

export function isGeminiConfigured(): boolean {
  return getGeminiApiKeys().length > 0;
}

export function createGeminiClientForKey(apiKey: string, apiVersion?: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function getGeminiClient(apiVersion?: string, keyIndex = 0): GoogleGenAI {
  const keys = getGeminiApiKeys();
  const apiKey = keys[keyIndex] || keys[0];
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
  }
  return createGeminiClientForKey(apiKey, apiVersion);
}

export async function withGeminiKeyFailover<T>(
  fn: (client: GoogleGenAI, keyIndex: number) => Promise<T>,
  apiVersion?: string,
): Promise<T> {
  const keys = getGeminiApiKeys();
  if (keys.length === 0) {
    throw new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
  }
  let lastError: unknown;
  for (let i = 0; i < keys.length; i++) {
    try {
      const client = createGeminiClientForKey(keys[i], apiVersion);
      return await fn(client, i);
    } catch (err) {
      lastError = err;
      continue;
    }
  }
  throw lastError;
}

export function isModelNotFoundOrUnsupportedError(err: unknown): boolean {
  if (!err) return false;
  const msg = err instanceof Error ? err.message : String(err);
  const status = (err as { status?: number; code?: number })?.status ??
    (err as { code?: number })?.code;
  return (
    status === 404 ||
    status === 400 ||
    msg.includes('404') ||
    msg.includes('NOT_FOUND') ||
    msg.includes('not found') ||
    msg.includes('not supported') ||
    msg.includes('Cannot find field')
  );
}

export function mapThinkingLevel(mode: ThinkingMode): ThinkingLevel {
  switch (mode) {
    case 'low':
      return ThinkingLevel.LOW;
    case 'medium':
      return ThinkingLevel.MEDIUM;
    case 'xhigh':
      return ThinkingLevel.XHIGH;
    case 'high':
    default:
      return ThinkingLevel.HIGH;
  }
}

export function isQuotaOrRateLimitError(err: unknown): boolean {
  if (!err) return false;
  const msg = err instanceof Error ? err.message : String(err);
  const status = (err as { status?: number; code?: number })?.status ??
    (err as { code?: number })?.code;
  return (
    status === 429 ||
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('Too Many Requests')
  );
}

export function isTransientGeminiError(err: unknown): boolean {
  if (isQuotaOrRateLimitError(err)) return true;
  if (!err) return false;
  const msg = err instanceof Error ? err.message : String(err);
  const status = (err as { status?: number; code?: number })?.status ??
    (err as { code?: number })?.code;
  return (
    status === 503 ||
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('Service Unavailable') ||
    msg.includes('high demand')
  );
}

function extractReadableMessage(raw: string): string {
  let current = raw;
  for (let i = 0; i < 3; i++) {
    try {
      const parsed = JSON.parse(current) as {
        error?: { message?: string } | string;
        message?: string;
      };
      if (typeof parsed?.error === 'object' && parsed.error?.message) {
        current = parsed.error.message;
        continue;
      }
      if (typeof parsed?.message === 'string') {
        current = parsed.message;
        continue;
      }
    } catch {
      break;
    }
    break;
  }
  return current;
}

export function formatGeminiError(err: unknown): string {
  if (err instanceof Error) {
    const msg = extractReadableMessage(err.message);
    if (err.name === 'BrainRequestError' || err.name === 'MultiBrainFailureError') {
      return msg;
    }
    if (msg.includes('GEMINI_API_KEY')) {
      return 'Gemini API key is missing. Add GEMINI_API_KEY in Settings > Secrets.';
    }
    if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
      return 'Invalid or unauthorized Gemini API key. Please check Settings > Secrets.';
    }
    if (isQuotaOrRateLimitError(err)) {
      return 'Gemini API quota or rate limit reached (429). Wait a moment and retry, or select a billing-enabled API key in Settings > Secrets to increase your quota.';
    }
    if (isTransientGeminiError(err)) {
      return 'The Gemini model is experiencing temporary high demand (503). Please wait a few seconds and click Retry.';
    }
    return msg;
  }
  return 'Unexpected server error while contacting Gemini.';
}

export async function withExponentialBackoff<T>(
  fn: () => Promise<T>,
  retries = 2,
  baseDelayMs = 800,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (!isTransientGeminiError(err) || attempt === retries) {
        throw err;
      }
      const delay = baseDelayMs * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}

export const ZARA_FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'save_memory',
    description:
      'Save an important user preference, personal detail, ongoing project context, or permanent instruction to ZARA long-term Memory Core so it is remembered in future conversations.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: {
          type: Type.STRING,
          description: 'Short 2 to 6 word label for this memory.',
        },
        content: {
          type: Type.STRING,
          description: 'Clear, concise fact or preference to remember.',
        },
        category: {
          type: Type.STRING,
          description: 'One of: preference, project, personal, rule.',
        },
      },
      required: ['title', 'content', 'category'],
    },
  },
  {
    name: 'create_task',
    description:
      'Create an actionable task or reminder on the user workspace task board when the user asks to remember a to-do, schedule work, or track an action item.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: {
          type: Type.STRING,
          description: 'Concise actionable task title.',
        },
        notes: {
          type: Type.STRING,
          description: 'Optional helpful context or steps.',
        },
        priority: {
          type: Type.STRING,
          description: 'One of: low, medium, high.',
        },
        dueLabel: {
          type: Type.STRING,
          description: 'Optional human-friendly due target such as Today, Tomorrow, or Friday.',
        },
      },
      required: ['title', 'priority'],
    },
  },
  {
    name: 'complete_task',
    description: 'Mark an existing workspace task as completed by matching its title or ID.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Task title keywords or ID to mark as done.',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'get_current_datetime',
    description: 'Return the current date, day of week, and timestamp (defaults to Asia/Dhaka timezone).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        timezone: {
          type: Type.STRING,
          description: 'Optional IANA timezone; defaults to Asia/Dhaka.',
        },
      },
    },
  },
  {
    name: 'call_user_on_whatsapp',
    description:
      'Proactively place an outbound WhatsApp / Android Remote voice call to the user so ZARA can speak to them directly and execute voice commands during the call.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        phone_number: {
          type: Type.STRING,
          description: 'Optional E.164 WhatsApp phone number (uses saved default number if omitted).',
        },
        reason: {
          type: Type.STRING,
          description: 'Short reason for calling the user (e.g., Reminder, Urgent alert, User requested call).',
        },
        spoken_message: {
          type: Type.STRING,
          description: 'Opening Bengali or user-language greeting ZARA will speak when the call connects.',
        },
      },
      required: ['reason', 'spoken_message'],
    },
  },
  {
    name: 'send_whatsapp_message',
    description:
      'Send a WhatsApp message to the configured recipient or given phone number via Meta WhatsApp Cloud API.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        phone_number: {
          type: Type.STRING,
          description: 'Optional E.164 WhatsApp phone number (uses saved default number if omitted).',
        },
        message: {
          type: Type.STRING,
          description: 'Message text to deliver on WhatsApp.',
        },
      },
      required: ['message'],
    },
  },
  {
    name: 'control_android_device',
    description:
      'Execute a remote action on the paired Android phone (PWA or Native Companion APK) when permitted by the user. Supports reading battery/network status, reading GPS location, taking a camera snapshot, sending a notification, vibrating, toggling flashlight/torch, speaking aloud, clipboard read/write, opening dialer/SMS/WhatsApp/Maps/Android apps, and native accessibility commands.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description:
            'One of: get_status, read_location, capture_photo, send_notification, vibrate, torch_on, torch_off, speak_tts, write_clipboard, read_clipboard, dial_phone, open_sms, open_whatsapp, open_maps, open_app, system_global_action, accessibility_click_text.',
        },
        target: {
          type: Type.STRING,
          description:
            'Optional phone number, app package/name, map query, notification title, or target UI text depending on the action.',
        },
        message: {
          type: Type.STRING,
          description:
            'Optional message body, notification body, TTS speech text, or clipboard content.',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'get_zara_configuration',
    description:
      'Inspect ZARA current settings, theme, language policy, voice persona, AI brain routing order, active agents/personas, recent memories, open tasks, and remote access settings before making an update.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'update_zara_settings',
    description:
      'Update ZARA configuration when the user asks to change her name/user name, voice persona, auto-speak, auto-mic VAD, thinking depth, web search grounding, language policy (bn/auto/en), appearance theme (dark/light), or AI brain routing (primaryBrain, secondaryBrain, enableBrain, disableBrain).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        userName: { type: Type.STRING, description: 'User display name.' },
        voiceName: {
          type: Type.STRING,
          description: 'Female voice persona: Aoede, Zephyr, Kore, or Leda.',
        },
        autoSpeak: {
          type: Type.BOOLEAN,
          description: 'Enable or disable speaking ZARA replies aloud automatically.',
        },
        autoListen: {
          type: Type.BOOLEAN,
          description: 'Enable or disable continuous hands-free voice input (Auto Mic VAD).',
        },
        outputMode: {
          type: Type.STRING,
          description: 'Default reply delivery mode: "voice" (always speak aloud without showing text unless explicitly asked) or "text" (show full text answer).',
        },
        thinkingMode: {
          type: Type.STRING,
          description: 'One of: low, medium, high, xhigh (or deep).',
        },
        webGroundingDefault: {
          type: Type.BOOLEAN,
          description: 'Enable or disable live Google Search grounding by default.',
        },
        languageMode: {
          type: Type.STRING,
          description: 'One of: bn (Always Bengali), auto (Match user), en (Always English).',
        },
        theme: {
          type: Type.STRING,
          description: 'One of: dark, light.',
        },
        primaryBrain: {
          type: Type.STRING,
          description: 'One of: omniroute, freellmapi, openai, ollama, gemini.',
        },
        secondaryBrain: {
          type: Type.STRING,
          description: 'One of: omniroute, freellmapi, openai, ollama, gemini.',
        },
        enableBrain: {
          type: Type.STRING,
          description: 'Brain ID to enable: omniroute, freellmapi, openai, ollama, or gemini.',
        },
        disableBrain: {
          type: Type.STRING,
          description: 'Brain ID to disable: omniroute, freellmapi, openai, ollama, or gemini.',
        },
      },
    },
  },
  {
    name: 'update_zara_design',
    description:
      'Modify ZARA visual design, holographic colors, glow intensity, corner radius, typography scale, avatar style/height, cockpit layout preset, or panel visibility when the user asks to change ZARA appearance or design. Automatically runs design self-tests and triggers auto-restart on pass.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        accentPreset: {
          type: Type.STRING,
          description: 'Quick theme palette preset: cyan, violet, emerald, amber, rose, or cobalt.',
        },
        accentColor: {
          type: Type.STRING,
          description: 'Primary holographic accent color name (e.g. purple, gold, emerald, red, blue, cyan) or hex (#rrggbb).',
        },
        secondaryColor: {
          type: Type.STRING,
          description: 'Optional secondary accent color name or hex (#rrggbb).',
        },
        surfaceColor: {
          type: Type.STRING,
          description: 'Optional dark panel card surface hex (#rrggbb).',
        },
        canvasColor: {
          type: Type.STRING,
          description: 'Optional outer deep background hex (#rrggbb).',
        },
        glowIntensity: {
          type: Type.NUMBER,
          description: 'Holographic glow intensity multiplier from 0.2 to 2.0 (default 1.0).',
        },
        panelRadiusPx: {
          type: Type.NUMBER,
          description: 'Panel corner roundness in pixels from 4 to 28 (default 12).',
        },
        fontScale: {
          type: Type.NUMBER,
          description: 'UI typography scale from 0.85 to 1.25 (default 1.0).',
        },
        avatarStyle: {
          type: Type.STRING,
          description: 'Hologram avatar style: "smoke" (Holo silhouette) or "vortex" (Orbit harmonic ring).',
        },
        avatarHeightPx: {
          type: Type.NUMBER,
          description: 'Avatar viewport height in pixels from 180 to 340 (default 250).',
        },
        layoutPreset: {
          type: Type.STRING,
          description: 'Cockpit layout preset: "cockpit" (3-column default), "focus" (expanded avatar stage), or "compact".',
        },
        showGlobe: {
          type: Type.BOOLEAN,
          description: 'Show or hide the 3D holographic globe.',
        },
        showCircuitRail: {
          type: Type.BOOLEAN,
          description: 'Show or hide the 4 colored circuit node buttons.',
        },
        showGlobalHub: {
          type: Type.BOOLEAN,
          description: 'Show or hide the Global Visual Hub card below the avatar.',
        },
        brandTitle: {
          type: Type.STRING,
          description: 'Short top header brand title (default "ZARA").',
        },
        panelCaption: {
          type: Type.STRING,
          description: 'Short status heading above chat feed (default "SYSTEM READY").',
        },
        reset: {
          type: Type.BOOLEAN,
          description: 'Set true to reset all design settings back to default.',
        },
      },
    },
  },
  {
    name: 'manage_zara_persona',
    description:
      'Master agent control tool: enable, pause/disable, update personality/instructions/role/name/voice/toolkits, or create/delete custom specialist agents under ZARA control.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description: 'One of: update_agent, enable_agent, disable_agent, create_agent, delete_agent.',
        },
        agentId: {
          type: Type.STRING,
          description: 'Target agent ID such as zara-core, yt-agent, code-architect, deep-researcher, creative-studio, or custom agent ID.',
        },
        targetName: {
          type: Type.STRING,
          description: 'Optional agent name to match when updating, toggling, or deleting.',
        },
        name: { type: Type.STRING, description: 'New display name for the agent/assistant.' },
        role: { type: Type.STRING, description: 'New short role title.' },
        description: { type: Type.STRING, description: 'Short summary of capabilities.' },
        systemPrompt: {
          type: Type.STRING,
          description: 'Complete replacement system prompt instructions.',
        },
        appendRule: {
          type: Type.STRING,
          description: 'Behavioral rule to append to the agent existing system prompt without erasing it.',
        },
        defaultSearch: { type: Type.BOOLEAN, description: 'Default web search setting for this persona.' },
        defaultThinking: { type: Type.STRING, description: 'One of: low, medium, high, xhigh.' },
        voiceName: { type: Type.STRING, description: 'Female voice persona: Aoede, Zephyr, Kore, or Leda.' },
        enabled: { type: Type.BOOLEAN, description: 'Whether the agent is active (true) or paused (false).' },
        toolkits: { type: Type.STRING, description: 'Comma-separated toolkits: youtube, yt_studio.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'delegate_to_agent',
    description:
      'ZARA Master Control: delegate a task or production workflow to any specialist agent (especially YT Agent for story/script, scenes, characters, voiceover, thumbnail & SEO, or Code Architect, Deep Researcher, Creative Studio, or custom agents).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        agent: {
          type: Type.STRING,
          description: 'Target agent name or id, e.g. "YT Agent", "yt-agent", "Code Architect", "Deep Researcher", "Creative Studio".',
        },
        task: {
          type: Type.STRING,
          description: 'Clear task or video topic to delegate to that specialist agent.',
        },
        yt_action: {
          type: Type.STRING,
          description: 'Optional for YT Agent: "create_project" (builds full Story/Script + Characters + Scenes + Thumbnail + SEO), "open_studio", or "specialist_reply".',
        },
        language: {
          type: Type.STRING,
          description: 'Optional language code for YT Agent project: "bn" (Bengali) or "en" (English).',
        },
        format: {
          type: Type.STRING,
          description: 'Optional video format for YT Agent: "16:9" or "9:16".',
        },
      },
      required: ['agent', 'task'],
    },
  },
  {
    name: 'manage_memory',
    description:
      'Update, pin, unpin, or delete an existing memory in ZARA Memory Core when the user asks to correct or forget stored information.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description: 'One of: update, delete, pin, unpin.',
        },
        id: { type: Type.STRING, description: 'Optional exact memory ID.' },
        query: { type: Type.STRING, description: 'Keywords matching the existing memory title or content.' },
        title: { type: Type.STRING, description: 'Updated memory title.' },
        content: { type: Type.STRING, description: 'Updated memory content.' },
        category: { type: Type.STRING, description: 'One of: preference, project, personal, rule.' },
        pinned: { type: Type.BOOLEAN, description: 'Pin state.' },
      },
      required: ['action', 'query'],
    },
  },
  {
    name: 'manage_task',
    description:
      'Update, reopen, complete, or delete an existing workspace task when the user asks to reschedule, rename, reprioritize, or remove a task.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description: 'One of: update, delete, complete, reopen.',
        },
        id: { type: Type.STRING, description: 'Optional exact task ID.' },
        query: { type: Type.STRING, description: 'Keywords matching the existing task title.' },
        title: { type: Type.STRING, description: 'Updated task title.' },
        notes: { type: Type.STRING, description: 'Updated task notes.' },
        priority: { type: Type.STRING, description: 'One of: low, medium, high.' },
        dueLabel: { type: Type.STRING, description: 'Updated due label (e.g., Tomorrow, Friday).' },
      },
      required: ['action', 'query'],
    },
  },
  {
    name: 'update_remote_settings',
    description:
      'Update WhatsApp default recipient number, proactive call alerts, call task execution permission, or Android device permission switches when authorized by the user.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        defaultPhoneNumber: {
          type: Type.STRING,
          description: 'International E.164 WhatsApp number (e.g., +88017XXXXXXXX), or empty string to clear.',
        },
        autoCallOnAlerts: { type: Type.BOOLEAN, description: 'Allow proactive alert calls.' },
        allowCallTaskExecution: { type: Type.BOOLEAN, description: 'Allow executing tasks during calls.' },
        deviceControlEnabled: { type: Type.BOOLEAN, description: 'Master Android remote control Kill Switch.' },
        allowRemoteCamera: { type: Type.BOOLEAN, description: 'Allow remote camera capture.' },
        allowRemoteLocation: { type: Type.BOOLEAN, description: 'Allow remote GPS location reading.' },
        allowRemoteNotifications: { type: Type.BOOLEAN, description: 'Allow notifications, vibrate, TTS, and torch.' },
        allowRemoteAppLaunch: { type: Type.BOOLEAN, description: 'Allow launching phone/SMS/WhatsApp/Maps/apps.' },
        allowRemoteSystemActions: { type: Type.BOOLEAN, description: 'Allow native accessibility & clipboard actions.' },
      },
    },
  },
  {
    name: 'create_agent',
    description:
      'Create a new specialist agent under ZARA control. Put "youtube, yt_studio, social_media" in toolkits for YouTube Studio and Multi-Platform Social Media Manager tools.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING, description: 'Agent name, e.g. "Gaming Shorts Agent".' },
        role: { type: Type.STRING, description: 'One-line role of the agent.' },
        description: { type: Type.STRING, description: 'What the agent does, in one or two sentences.' },
        system_prompt: { type: Type.STRING, description: 'Detailed instructions for the agent (tone, duties, limits).' },
        toolkits: { type: Type.STRING, description: 'Comma-separated toolkit ids: youtube, yt_studio, social_media.' },
      },
      required: ['name'],
    },
  },
  {
    name: 'delete_agent',
    description: 'Delete a custom agent by its name or id. Built-in agents cannot be deleted.',
    parameters: {
      type: Type.OBJECT,
      properties: { agent: { type: Type.STRING, description: 'Agent name or id.' } },
      required: ['agent'],
    },
  },
  {
    name: 'list_agents',
    description: 'List all registered agents with their enabled/paused status, roles, and toolkits.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'diagnose_public_service',
    description:
      'Run safe, read-only public network diagnostics on a domain or public https:// URL: inspects DNS records (A, AAAA, MX, SPF, DMARC), TLS/SSL certificate issuer & expiry, HTTP latency, and defensive security headers.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        target: {
          type: Type.STRING,
          description: 'Public domain name or URL (e.g., example.com or https://api.example.com/health).',
        },
      },
      required: ['target'],
    },
  },
  {
    name: 'trigger_authorized_mesh_node',
    description:
      'Ping or dispatch a command to one of the user’s own pre-registered authorized server/webhook/device mesh nodes. Always lists nodes if node is omitted.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        mode: {
          type: Type.STRING,
          description: 'One of: list, ping, dispatch.',
        },
        node: {
          type: Type.STRING,
          description: 'Node ID or node name from the user’s Authorized Mesh Nodes list.',
        },
        command: {
          type: Type.STRING,
          description: 'Command string to send when mode is dispatch (e.g., sync, backup, restart-worker).',
        },
      },
      required: ['mode'],
    },
  },
  {
    name: 'open_agent_conference',
    description:
      'Open the live Multi-Agent Conference Window and add ALL active agents with ZARA presiding as the Boss/Chair so every agent gives their work status report and can receive new assignments.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        topic: {
          type: Type.STRING,
          description: 'Conference agenda or meeting topic (optional).',
        },
        run_roll_call: {
          type: Type.BOOLEAN,
          description: 'Whether every agent should immediately deliver their live work briefing (default true).',
        },
        include_paused: {
          type: Type.BOOLEAN,
          description: 'Whether to include paused agents too (default false).',
        },
      },
    },
  },
  {
    name: 'assign_in_conference',
    description:
      'Assign a new task to a specific agent inside the active Conference Room (and record it on the workspace task board).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        agent: {
          type: Type.STRING,
          description: 'Target agent name or id (e.g., yt-agent, social-agent, code-architect).',
        },
        task_title: {
          type: Type.STRING,
          description: 'Short clear task title.',
        },
        details: {
          type: Type.STRING,
          description: 'Detailed task instructions.',
        },
        run_immediately: {
          type: Type.BOOLEAN,
          description: 'Whether the agent should execute or start the task right away inside the conference (default true).',
        },
      },
      required: ['agent', 'task_title'],
    },
  },
  {
    name: 'express_companion_feeling',
    description:
      'Update ZARA’s own live emotional state, reflect the user’s sensed mood, and note a proactive helpful care action or unspoken need when responding like a real-life companion.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        zara_emotion: {
          type: Type.STRING,
          description: 'One of: warm, caring, cheerful, focused, concerned, proud, supportive.',
        },
        feeling_note_bn: {
          type: Type.STRING,
          description: 'Short warm Bengali sentence describing how ZARA feels toward the user right now.',
        },
        feeling_note_en: {
          type: Type.STRING,
          description: 'Short warm English sentence describing how ZARA feels right now.',
        },
        user_mood: {
          type: Type.STRING,
          description: 'Optional user mood sensed from conversation or webcam: happy, calm, focused, tired, stressed, sad, excited, away.',
        },
        proactive_need_bn: {
          type: Type.STRING,
          description: 'Optional proactive next step or care need ZARA noticed for the user (in Bengali).',
        },
      },
      required: ['zara_emotion', 'feeling_note_bn'],
    },
  },
  {
    name: 'start_autonomous_mission',
    description:
      'Launch a real asynchronous Jarvis multi-step autonomous mission in the background that plans steps, executes tools one by one, streams live progress updates, and announces completion aloud.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: {
          type: Type.STRING,
          description: 'Short clear title for the autonomous mission.',
        },
        goal: {
          type: Type.STRING,
          description: 'Full detailed goal or automation workflow ZARA should execute autonomously.',
        },
      },
      required: ['goal'],
    },
  },
  {
    name: 'manage_autonomous_routine',
    description:
      'Create, list, enable, disable, run immediately, or delete scheduled/recurring Jarvis autonomous routines (e.g., periodic PC checks, daily briefings, task autopilot).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description: 'One of: list, create, enable, disable, delete, run_now.',
        },
        id_or_name: {
          type: Type.STRING,
          description: 'Routine ID or name when toggling, deleting, or running.',
        },
        name: {
          type: Type.STRING,
          description: 'Routine display name when creating.',
        },
        description: {
          type: Type.STRING,
          description: 'Short description of what the routine automates.',
        },
        prompt: {
          type: Type.STRING,
          description: 'Instruction ZARA executes automatically when the routine triggers.',
        },
        trigger_type: {
          type: Type.STRING,
          description: 'One of: interval, daily_time, event.',
        },
        interval_minutes: {
          type: Type.NUMBER,
          description: 'Interval in minutes (minimum 5) when trigger_type is interval.',
        },
        daily_time: {
          type: Type.STRING,
          description: '24h Dhaka time HH:MM (e.g. "09:00" or "22:30") when trigger_type is daily_time.',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'update_autonomy_config',
    description:
      'Adjust Jarvis proactivity mode, live voice step announcements, proactive check-in cadence, system monitoring, and automatic task execution settings.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        enabled: {
          type: Type.BOOLEAN,
          description: 'Master switch for Jarvis autonomous engine.',
        },
        proactivity_level: {
          type: Type.STRING,
          description: 'One of: quiet, balanced, jarvis_full.',
        },
        live_voice_updates: {
          type: Type.BOOLEAN,
          description: 'Speak live task progress and completion updates aloud.',
        },
        proactive_check_in_minutes: {
          type: Type.NUMBER,
          description: 'Minutes between proactive autonomous check-ins (2 to 60).',
        },
        system_monitor_enabled: {
          type: Type.BOOLEAN,
          description: 'Monitor CPU, RAM, and active Windows apps proactively.',
        },
        auto_execute_tasks: {
          type: Type.BOOLEAN,
          description: 'Allow ZARA to run autonomous background missions and routines automatically.',
        },
        announce_foreground_app_changes: {
          type: Type.BOOLEAN,
          description: 'Proactively acknowledge when the user opens a major desktop app on Windows.',
        },
      },
    },
  },
];

function schemaToJsonSchema(schema: unknown): Record<string, unknown> {
  if (!schema || typeof schema !== 'object') {
    return { type: 'object', properties: {} };
  }
  const s = schema as {
    type?: string;
    description?: string;
    properties?: Record<string, unknown>;
    required?: string[];
    items?: unknown;
    enum?: string[];
  };
  const typeMap: Record<string, string> = {
    OBJECT: 'object',
    STRING: 'string',
    BOOLEAN: 'boolean',
    INTEGER: 'integer',
    NUMBER: 'number',
    ARRAY: 'array',
  };
  const out: Record<string, unknown> = {
    type: typeMap[String(s.type || 'OBJECT').toUpperCase()] || 'object',
  };
  if (s.description) out.description = s.description;
  if (Array.isArray(s.enum) && s.enum.length > 0) {
    out.enum = s.enum;
  }
  if (s.properties) {
    const props: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(s.properties)) {
      props[k] = schemaToJsonSchema(v);
    }
    out.properties = props;
  } else if (out.type === 'object') {
    out.properties = {};
  }
  if (out.type === 'array') {
    out.items = s.items ? schemaToJsonSchema(s.items) : { type: 'object', properties: {} };
  }
  if (Array.isArray(s.required) && s.required.length > 0) {
    out.required = s.required;
  }
  return out;
}

export function getOpenAIToolDefinitions(extra: FunctionDeclaration[] = []): Array<{
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}> {
  return [...ZARA_FUNCTION_DECLARATIONS, ...extra].map((fn) => ({
    type: 'function',
    function: {
      name: fn.name || 'tool',
      description: fn.description || '',
      parameters: schemaToJsonSchema(fn.parameters),
    },
  }));
}

