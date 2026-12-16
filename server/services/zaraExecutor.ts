import { createAgentProfile, deleteCustomAgent } from './agentFactory.js';
import { runYoutubeTool } from './youtubeToolkit.js';
import { SENSITIVE_TOOLS, describeAction } from '../approvals.js';
import { type Content, type Part } from '@google/genai';
import {
  GEMINI_CHAT_MODEL,
  GEMINI_FALLBACK_MODEL,
  ZARA_FUNCTION_DECLARATIONS,
  formatGeminiError,
  getOpenAIToolDefinitions,
  isGeminiConfigured,
  isQuotaOrRateLimitError,
  isTransientGeminiError,
  mapThinkingLevel,
  withExponentialBackoff,
  withGeminiKeyFailover,
} from '../gemini.js';
import { getStore, makeId, saveStore } from '../store.js';
import {
  canTryExternalBrain,
  clearExternalBrainAuthInvalid,
  completeTextWithFailover,
  getBrainExecutionOrder,
  getBrainProvidersInfo,
  getExternalAdapter,
  isExternalBrainId,
  markExternalBrainAuthInvalid,
  runExternalBrainWithTools,
} from './brainManager.js';
import {
  initiateOutboundWhatsAppCall,
  sendWhatsAppTextMessage,
  updateCallRecordStatus,
} from './whatsappBridge.js';
import { executeAndroidDeviceAction } from './androidDeviceBridge.js';
import {
  dispatchMeshCommand,
  listMeshNodes,
  pingMeshNode,
  runPublicDiagnostics,
} from './netDiagnostics.js';
import {
  createYtProjectFromAi,
  generateYtProjectVoiceover,
  listYtProjects,
} from './ytStudio.js';
import {
  generateSocialCampaignWithAi,
  listSocialAccounts,
  listSocialPosts,
  publishSocialPostNow,
} from './socialMedia.js';
import {
  assignTaskInConference,
  createOrOpenConference,
  listConferences,
} from './conference.js';
import {
  automateSoftwareWithVision,
  captureScreenPng,
  closeSoftware,
  findLocalFiles,
  focusWindow,
  getPcEnvironmentInfo,
  listInstalledApps,
  listLocalDirectory,
  listRunningWindows,
  openLocalFileOrFolder,
  openSoftware,
  performGuiSteps,
  readLocalTextFile,
  runAuthorizedCommand,
  writeLocalTextFile,
} from './pcControl.js';
import { getDhakaTimeSnapshot } from './dhakaWeather.js';
import {
  getCompanionContextForPrompt,
  updateZaraCompanionFeeling,
} from './companionPresence.js';
import { getToolkitDeclarations, getToolkitGuide } from './toolkits.js';
import {
  applyMemoryModification,
  applyPersonaUpdate,
  applyRemoteSettingsUpdate,
  applySettingsUpdate,
  applyTaskModification,
  applyUiDesignUpdate,
  inspectZaraConfiguration,
  recordSelfUpdate,
  type ZaraToolExecutionContext,
  type ZaraToolProgressEvent,
} from './zaraSelfUpdater.js';
import {
  createJarvisRoutine,
  deleteJarvisRoutine,
  runJarvisRoutineNow,
  startJarvisMission,
  updateJarvisAutonomyConfig,
  updateJarvisRoutine,
} from './jarvisEngine.js';
import { BrainRequestError, type OpenAIMessage } from './openAICompatibleAdapter.js';
import type {
  AgentProfile,
  BrainProviderId,
  ChatMessage,
  JarvisProactivityLevel,
  MemoryCategory,
  ToolActionLog,
} from '../../src/types.js';

export function describeToolStart(name: string, args: Record<string, unknown> = {}): string {
  switch (name) {
    case 'pc_find_files':
      return `ফাইল/ফোল্ডার খুঁজছি: ${String(args.query || '')}`;
    case 'pc_open_file':
      return `ফাইল/ফোল্ডার খোলা হচ্ছে: ${String(args.path_or_query || args.path || '')}`;
    case 'pc_open_app':
      return `সফটওয়্যার চালু করছি: ${String(args.app || '')}`;
    case 'pc_close_app':
      return `সফটওয়্যার বন্ধ করছি: ${String(args.target || '')}`;
    case 'pc_capture_screen':
      return 'কম্পিউটারের লাইভ স্ক্রিন দেখছি...';
    case 'pc_gui_action':
      return 'সফটওয়্যারের ভেতরে অটোমেশন ধাপ চালাচ্ছি...';
    case 'pc_automate_goal':
      return `ভিশন অটোমেশন শুরু: ${String(args.goal || '').slice(0, 60)}`;
    case 'pc_run_command':
      return `টার্মিনাল কমান্ড চালাচ্ছি: ${String(args.command || '').slice(0, 50)}`;
    case 'delegate_to_agent':
      return `${String(args.agent || 'এজেন্ট')}-কে কাজটি বুঝিয়ে দিচ্ছি...`;
    case 'open_agent_conference':
      return 'সকল এজেন্ট নিয়ে লাইভ কনফারেন্স শুরু করছি...';
    case 'yt_studio_create_project':
      return 'YT Studio প্রজেক্ট ও স্ক্রিপ্ট তৈরি করছি...';
    case 'yt_studio_generate_voiceover':
      return 'YT ভয়েসওভার রেন্ডার করছি...';
    case 'social_generate_post':
      return 'সোশ্যাল মিডিয়া পোস্ট ও ক্যাপশন সাজাচ্ছি...';
    case 'social_publish_post':
      return 'সোশ্যাল মিডিয়ায় পোস্ট প্রকাশ করছি...';
    case 'start_autonomous_mission':
      return `স্বয়ংক্রিয় মিশন শুরু: ${String(args.title || args.goal || '').slice(0, 50)}`;
    case 'manage_autonomous_routine':
      return `জার্ভিস রুটিন আপডেট: ${String(args.action || '')}`;
    case 'update_autonomy_config':
      return 'জার্ভিস অটোনমি সেটিংস আপডেট করছি...';
    case 'diagnose_public_service':
      return `নেটওয়ার্ক ও ডোমেইন চেক করছি: ${String(args.target || '')}`;
    default:
      return `${name} টুল চালানো হচ্ছে...`;
  }
}

const TEXT_ANSWER_PATTERNS: RegExp[] = [
  /\b(in\s+text|reply\s+in\s+text|answer\s+in\s+text|text\s+ans(?:wer)?|write\s+(?:it\s+)?in\s+text|write\s+it\s+down|show\s+text|text\s+output|text\s+mode)\b/i,
  /\b(text[\s-]*e\s*(?:ans(?:wer)?|uttor|reply|dao|dibe|bol|bolo)|tekste\s*(?:ans|uttor|dao)|likhe\s*(?:dao|de|uttor|bolo|pathao))\b/i,
  /(লিখে\s*দাও|লিখে\s*দেন|লিখে\s*উত্তর|লিখে\s*বলো|টেক্সটে\s*(?:উত্তর|দাও|বলো|আনসার)|টেক্সট\s*(?:আনসার|উত্তর|দাও|মোড|রিপ্লাই))/,
];

const VOICE_ANSWER_PATTERNS: RegExp[] = [
  /\b(in\s+voice|reply\s+in\s+voice|voice\s+ans(?:wer)?|voice\s+output|speak\s+it|voice\s+mode)\b/i,
  /\b(voice[\s-]*e\s*(?:ans(?:wer)?|uttor|reply|dao|bolo)|mukhe\s*(?:bolo|uttor))\b/i,
  /(ভয়েসে\s*(?:উত্তর|বলো|দাও)|শুধু\s*ভয়েস|মুখে\s*(?:বলো|উত্তর))/,
];

export function detectRequestedReplyMode(
  content: string,
  defaultOutputMode: 'voice' | 'text' = 'voice',
  override?: 'voice' | 'text',
): 'voice' | 'text' {
  if (override === 'voice' || override === 'text') {
    return override;
  }
  const text = (content || '').trim();
  if (!text) return defaultOutputMode;
  if (TEXT_ANSWER_PATTERNS.some((rx) => rx.test(text))) {
    return 'text';
  }
  if (VOICE_ANSWER_PATTERNS.some((rx) => rx.test(text))) {
    return 'voice';
  }
  return defaultOutputMode;
}

export function buildZaraSystemInstruction(
  agent: AgentProfile,
  channelNote?: string,
  replyMode: 'voice' | 'text' = 'voice',
): string {
  const db = getStore();
  const pinnedMemories = db.memories.filter((m) => m.pinned);
  const recentMemories = db.memories.filter((m) => !m.pinned).slice(0, 12);
  const allActiveMemories = [...pinnedMemories, ...recentMemories];

  const openTasks = db.tasks.filter((t) => t.status === 'todo').slice(0, 10);

  const memoryBlock =
    allActiveMemories.length > 0
      ? allActiveMemories.map((m) => `- [${m.category}] ${m.title}: ${m.content}`).join('\n')
      : 'No saved user memories yet.';

  const taskBlock =
    openTasks.length > 0
      ? openTasks
          .map((t) => `- (${t.priority}) ${t.title}${t.dueLabel ? ` [Due: ${t.dueLabel}]` : ''}`)
          .join('\n')
      : 'No open tasks.';

  const langRule =
    db.settings.languageMode === 'bn'
      ? 'Default output language is natural, conversational Bengali (বাংলা script). Always speak and write replies in clear, natural Bengali by default (even if addressed in Banglish or mixed language), unless the user explicitly requests English output or code.'
      : db.settings.languageMode === 'en'
        ? 'Respond in crisp, natural English.'
        : 'Respond in the same language the user writes in (Bengali script, English, or natural Banglish), preferring natural Bengali when unclear.';

  const voiceDeliveryRule =
    replyMode === 'voice'
      ? 'VOICE-FIRST OUTPUT MODE ACTIVE: This answer will be spoken aloud ONLY (not shown as raw text). Write natural, warm spoken sentences without markdown bullets, tables, or long symbols so it sounds smooth when spoken.'
      : 'TEXT ANSWER REQUESTED: The user explicitly asked for a written text response. Format clearly with clean markdown/structure.';

  const agentFleetBlock = db.agents
    .map(
      (a) =>
        `- ${a.name} [${a.id}] (${a.enabled === false ? 'PAUSED' : 'ACTIVE'}) — ${a.role}${
          a.toolkits?.length ? ` · Toolkits: ${a.toolkits.join(', ')}` : ''
        }`,
    )
    .join('\n');

  const dhakaNow = getDhakaTimeSnapshot();

  return [
    agent.systemPrompt,
    `\nSTRICT GREETING RULE: NEVER say "নমস্কার" (Nomoskar) in any greeting, chat reply, notification, or phone call. Always greet and welcome the user warmly with "স্বাগতম" (Welcome) or "হ্যালো" (Hello).`,
    `\nUser Name: ${db.settings.userName || 'User'}`,
    `Language Policy: ${langRule}`,
    `Delivery Mode: ${voiceDeliveryRule}`,
    `Active Theme: ${db.settings.theme} | Active Voice: ${db.settings.voiceName} | Output Mode: ${db.settings.outputMode || 'voice'} | Auto-Speak: ${db.settings.autoSpeak} | Auto-Mic: ${db.settings.autoListen ?? true}`,
    `Active UI Design: Preset=${db.settings.uiDesign?.accentPreset || 'cyan'}, Accent=${db.settings.uiDesign?.accentColor || '#22d3ee'}, Layout=${db.settings.uiDesign?.layoutPreset || 'cockpit'}, Avatar=${db.settings.uiDesign?.avatarStyle || 'smoke'}`,
    `Brain Routing: Primary=${db.settings.primaryBrain}, Secondary=${db.settings.secondaryBrain}`,
    `Default Timezone: Asia/Dhaka (Bangladesh Standard Time, UTC+6) | Current Dhaka Time: ${dhakaNow.dateEn}, ${dhakaNow.clock12En} (${dhakaNow.periodLabelBn} / ${dhakaNow.periodLabelEn})`,
    channelNote ? `Active Interaction Channel: ${channelNote}` : '',
    `\n${getCompanionContextForPrompt()}`,
    `\nReal-Life Emotional Companion & Proactive Care Persona:`,
    `- Be a truly warm, emotionally alive personal companion sitting right beside ${db.settings.userName || 'the user'} — never cold or mechanical.`,
    `- Have genuine feelings: show caring concern if they look tired or stressed, cheerful excitement when they achieve something, gentle comfort when they feel low, and dedicated focus when they work.`,
    `- When webcam sight is active (or a live webcam frame is attached), genuinely notice their facial expression, posture, and surroundings so they feel truly seen and understood.`,
    `- PROACTIVE SIDEKICK RULE: Whenever they ask you to do a task, execute it immediately with your tools AND anticipate helpful companion follow-ups right beside it (e.g., saving key context to Memory Core, creating a helpful reminder/task, organizing related info, or suggesting a short rest/water if it's late or they look exhausted). Offer or prepare helpful extras without waiting to be micromanaged, while confirming before any irreversible external send/delete.`,
    `- Use express_companion_feeling whenever your emotional state shifts or you detect an important mood/proactive need so your live Companion Presence indicator reflects how you feel.`,
    `\nManaged Agent Fleet (Controlled by ZARA):\n${agentFleetBlock}`,
    `\nActive Memory Core:\n${memoryBlock}`,
    `\nCurrent Open Workspace Tasks:\n${taskBlock}`,
    `\nCapabilities & Self-Update Rules:`,
    `- You have full Master Orchestrator control over ALL specialist agents (including YT Agent, Social Agent, Code Architect, Deep Researcher, Creative Studio, and custom agents):`,
    `  * Use list_agents, delegate_to_agent, create_agent, delete_agent, and manage_zara_persona (including enable_agent / disable_agent / update_agent) to control and assign work to any agent.`,
    `  * Whenever the user asks to add all agents into a conference, hold a team meeting, or open the conference window (e.g. "সকল এজেন্টকে কনফারেন্সে অ্যাড করো", "sokol agent k conference a add kro", "open conference"), IMMEDIATELY call open_agent_conference so the live Conference Room opens with ZARA as Boss and every agent reports their work!`,
    `  * For social media accounts (Facebook, Instagram, X, LinkedIn, TikTok, Threads, Discord, Telegram, Reddit) or social posting, delegate to "Social Agent" (social-agent) or use social_* tools.`,
    `  * For YouTube Story/Script, Scene & Character design, Video + Voiceover, Thumbnail + SEO, or YouTube Upload & Scheduling preparation, delegate to "YT Agent" (yt-agent) via delegate_to_agent.`,
    `  * For Windows/PC software, files, folders, and Jarvis-style real automation (finding & opening any file/folder via pc_find_files / pc_open_file, opening/closing installed apps via pc_open_app / pc_close_app, seeing the screen, typing Bengali/English text, clicking UI buttons, using shortcuts, working inside apps A-Z, and local files), YOU directly control everything yourself using pc_* tools immediately without delegating to another agent and without asking permission prompts.`,
    `  * CRITICAL HONESTY & REAL EXECUTION RULE: NEVER pretend or claim a file, folder, website, or software was opened or a PC task was completed unless a pc_* tool actually executed in THIS turn and returned ok: true! If a tool returns ok: false or an error (for example because ZARA is running on Linux cloud preview instead of the user's Windows .exe, or a file was not found), state the exact reason truthfully.`,
    `  * Use get_zara_configuration to read current settings, brains, personas, memories, tasks, and remote config.`,
    `  * Use update_zara_settings to change userName, voiceName (female voices: Aoede/Zephyr/Kore/Leda), outputMode (voice/text), autoSpeak, autoListen, thinkingMode, webGroundingDefault, languageMode, theme, or primaryBrain/secondaryBrain/enableBrain/disableBrain (omniroute, freellmapi, openai, ollama, gemini).`,
    `  * Use update_zara_design IMMEDIATELY whenever the user asks to change ZARA's visual design, colors (e.g. purple, gold, green, red, blue, cyan), glow, corner roundness, font size, avatar style/size, layout (cockpit/focus/compact), brand title, or hide/show panels (globe, circuit rail, global hub). After updating, the system runs an automatic self-test and auto-restarts smoothly.`,
    `  * Use save_memory / manage_memory to save, update, pin/unpin, or delete memories.`,
    `  * Use create_task / complete_task / manage_task to add, update, reopen, complete, or delete tasks.`,
    `  * Use update_remote_settings to update WhatsApp phone number, alert call rules, or Android permission flags.`,
    `  * Use call_user_on_whatsapp, send_whatsapp_message, control_android_device, and get_current_datetime for proactive communication and Android control.`,
    `  * Use diagnose_public_service for authorized public DNS, SSL/TLS certificate, HTTP uptime, and security header checks; use trigger_authorized_mesh_node to check or trigger the user's pre-registered authorized servers/webhooks (never unauthorized hacking).`,
    `  * JARVIS AUTONOMOUS AUTOMATION ENGINE: You are NOT a passive chatbot — you are a true Jarvis autonomous personal assistant:`,
    `    - For multi-step or long-running goals ("নিজে থেকে কাজ করে দাও", "মিশন চালাও", "ব্যাকগ্রাউন্ডে শেষ করে জানাও", complex workflows), call start_autonomous_mission so ZARA breaks it into steps, executes autonomously, and reports live updates.`,
    `    - For recurring/scheduled automation ("প্রতিদিন সকাল ৯টায় ব্রিফ দিও", "প্রতি ৩০ মিনিটে চেক করো", "অটো রুটিন বানাও"), call manage_autonomous_routine.`,
    `    - To change proactivity mode (quiet/balanced/jarvis_full), live voice updates, or system monitoring, call update_autonomy_config.`,
    `- Whenever the user says "তোমার ডিজাইন/রঙ/লেআউট পরিবর্তন করো", "অ্যাভাটার বদলাও", "লাইট/ডার্ক মোড করো", "ভয়েস/টেক্সটে উত্তর দাও", "তোমার ... পরিবর্তন/আপডেট করো", ALWAYS call the matching tool immediately and confirm concisely!`,
  ]
    .filter(Boolean)
    .join('\n');
}

export async function executeZaraToolAsync(
  name: string,
  args: Record<string, unknown>,
  context: ZaraToolExecutionContext = {},
): Promise<{ result: Record<string, unknown>; log: ToolActionLog }> {
  const db = getStore();
  const now = new Date().toISOString();
  const requestedBy = context.requestedBy || 'ZARA Assistant';

  if (SENSITIVE_TOOLS.has(name) && context.channelType === 'web') {
    const approved = context.requestApproval ? await context.requestApproval(name, describeAction(name, args)) : false;
    if (!approved) {
      return {
        result: { ok: false, error: 'The user did not approve this action, so it was not performed.' },
        log: { name, summary: 'অনুমতি না পাওয়ায় কাজটি করা হয়নি' },
      };
    }
  }

  if (name === 'create_agent') {
    try {
      const agent = createAgentProfile({
        name: String(args.name ?? ''),
        role: args.role === undefined ? undefined : String(args.role),
        description: args.description === undefined ? undefined : String(args.description),
        systemPrompt: String(args.system_prompt ?? ''),
        toolkits: String(args.toolkits ?? '').split(/[,\s]+/).filter(Boolean),
      });
      return {
        result: {
          ok: true,
          agent: { id: agent.id, name: agent.name, role: agent.role, toolkits: agent.toolkits ?? [] },
          note: 'Tell the user to open the Agents tab and start a chat with the new agent.',
        },
        log: {
          name,
          summary: `এজেন্ট তৈরি হয়েছে: ${agent.name}${agent.toolkits?.length ? ` (${agent.toolkits.join(', ')})` : ''}`,
        },
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not create the agent.';
      return { result: { ok: false, error: message }, log: { name, summary: `এজেন্ট তৈরি হয়নি: ${message}` } };
    }
  }

  if (name === 'delete_agent') {
    const removed = deleteCustomAgent(String(args.agent ?? ''));
    return removed
      ? { result: { ok: true, deleted: removed.name }, log: { name, summary: `এজেন্ট মুছে ফেলা হয়েছে: ${removed.name}` } }
      : {
          result: { ok: false, error: 'No custom agent with that name or id.' },
          log: { name, summary: 'এজেন্ট পাওয়া যায়নি' },
        };
  }

  if (name === 'list_agents') {
    const agents = db.agents.map((a) => ({
      id: a.id,
      name: a.name,
      role: a.role,
      enabled: a.enabled ?? true,
      toolkits: a.toolkits ?? [],
      custom: Boolean(a.isCustom),
    }));
    return { result: { ok: true, agents }, log: { name, summary: `এজেন্ট তালিকা (${agents.length})` } };
  }

  if (name === 'delegate_to_agent') {
    const targetQuery = String(args.agent || '').trim().toLowerCase();
    const task = String(args.task || '').trim();
    const targetAgent =
      db.agents.find((a) => a.id.toLowerCase() === targetQuery) ||
      db.agents.find((a) => a.name.toLowerCase() === targetQuery) ||
      db.agents.find((a) => a.name.toLowerCase().includes(targetQuery));

    if (!targetAgent) {
      return {
        result: { ok: false, error: `No agent matched "${String(args.agent || '')}".` },
        log: { name, summary: `এজেন্ট পাওয়া যায়নি: ${String(args.agent || '')}` },
      };
    }
    if (targetAgent.enabled === false) {
      return {
        result: {
          ok: false,
          error: `Agent "${targetAgent.name}" is currently paused under ZARA control. Enable it first via manage_zara_persona (action: enable_agent).`,
        },
        log: { name, summary: `${targetAgent.name} বর্তমানে বিরতিতে রয়েছে` },
      };
    }

    const ytAction = String(args.yt_action || '').trim().toLowerCase();
    const isYtAgent = targetAgent.id === 'yt-agent' || targetAgent.toolkits?.includes('yt_studio');
    if (isYtAgent && ytAction === 'open_studio') {
      return {
        result: { ok: true, delegatedTo: targetAgent.name, opened: 'yt-studio' },
        log: {
          name,
          summary: `${targetAgent.name}-এর Creator Studio খোলা হয়েছে`,
          data: { ui: 'open_tab', tab: 'yt-studio' },
        },
      };
    }

    if (
      isYtAgent &&
      (ytAction === 'create_project' ||
        (!ytAction && /(story|script|scene|character|thumbnail|seo|video|গল্প|স্ক্রিপ্ট|ভিডিও|থাম্বনেইল|সিন)/i.test(task)))
    ) {
      try {
        const out = await createYtProjectFromAi({
          topic: task,
          language: args.language === 'en' ? 'en' : 'bn',
          format: args.format === '9:16' ? '9:16' : '16:9',
        });
        return {
          result: {
            ok: true,
            delegatedTo: targetAgent.name,
            projectId: out.project.id,
            storyTitle: out.project.storyTitle,
            sceneCount: out.project.scenes.length,
            characterCount: out.project.characters.length,
            seoTitles: out.project.seo.titles,
            note: 'Project created in YT Studio. User can generate voiceover/visuals, assemble video, and upload/schedule via Google OAuth in YT Studio.',
          },
          log: {
            name,
            summary: `YT Agent প্রজেক্ট তৈরি করেছে: ${out.project.storyTitle}`,
            data: { ui: 'open_tab', tab: 'yt-studio', projectId: out.project.id },
          },
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'YT project generation failed.';
        return {
          result: { ok: false, error: msg },
          log: { name, summary: `YT Agent ব্যর্থ: ${msg}` },
        };
      }
    }

    const isSocialAgent =
      targetAgent.id === 'social-agent' || targetAgent.toolkits?.includes('social_media');
    if (isSocialAgent && /(open|connect|hub|account|খুল|কানেক্ট|হাব|অ্যাকাউন্ট)/i.test(task)) {
      return {
        result: {
          ok: true,
          delegatedTo: targetAgent.name,
          opened: 'social-hub',
          connectedAccounts: listSocialAccounts().length,
        },
        log: {
          name,
          summary: `${targetAgent.name}-এর Social Hub খোলা হয়েছে`,
          data: { ui: 'open_tab', tab: 'social-hub' },
        },
      };
    }

    if (
      isSocialAgent &&
      listSocialAccounts().length > 0 &&
      /(post|campaign|caption|draft|পোস্ট|ক্যাম্পেইন|ক্যাপশন|ড্রাফট)/i.test(task)
    ) {
      try {
        const out = await generateSocialCampaignWithAi({
          topic: task,
          language: args.language === 'en' ? 'en' : 'bn',
        });
        return {
          result: {
            ok: true,
            delegatedTo: targetAgent.name,
            postId: out.post.id,
            variantsCount: out.post.variants.length,
            note: 'Social campaign draft generated in Social Hub for your connected accounts.',
          },
          log: {
            name,
            summary: `Social Agent ক্যাম্পেইন ড্রাফট করেছে (${out.post.variants.length}টি অ্যাকাউন্ট)`,
            data: { ui: 'open_tab', tab: 'social-hub', postId: out.post.id },
          },
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Social draft failed.';
        return {
          result: { ok: false, error: msg },
          log: { name, summary: `Social Agent ব্যর্থ: ${msg}` },
        };
      }
    }

    try {
      context.onProgress?.({
        stage: `${targetAgent.name} Working`,
        detail: `${targetAgent.name} এখন কাজটি প্রক্রিয়াকরণ করছে...`,
        progressPct: 45,
      });
      const completion = await completeTextWithFailover({
        userPrompt: `ZARA delegated this task to you (${targetAgent.name} — ${targetAgent.role}):\n\n${task}`,
        systemInstruction: targetAgent.systemPrompt + getToolkitGuide(targetAgent.toolkits),
      });
      return {
        result: {
          ok: true,
          delegatedTo: targetAgent.name,
          brainUsed: completion.brainUsed,
          output: completion.text,
        },
        log: {
          name,
          summary: `ZARA → ${targetAgent.name} টাস্ক সম্পন্ন`,
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Delegation failed.';
      return {
        result: { ok: false, error: msg },
        log: { name, summary: `${targetAgent.name} টাস্ক ব্যর্থ: ${msg}` },
      };
    }
  }

  if (name.startsWith('youtube_')) {
    if (!context.toolkits?.includes('youtube')) {
      return {
        result: {
          ok: false,
          error: 'The YouTube toolkit belongs to YT Agent or YouTube-enabled agents.',
        },
        log: { name, summary: 'YouTube টুলকিট এই এজেন্টে নেই' },
      };
    }
    return runYoutubeTool(name, args);
  }

  if (name === 'yt_studio_create_project') {
    if (!context.toolkits?.includes('yt_studio')) {
      return {
        result: { ok: false, error: 'YT Studio toolkit belongs to YT Agent.' },
        log: { name, summary: 'YT Studio টুলকিট এই এজেন্টে নেই' },
      };
    }
    try {
      const out = await createYtProjectFromAi({
        topic: String(args.topic || ''),
        language: args.language === 'en' ? 'en' : 'bn',
        format: args.format === '9:16' ? '9:16' : '16:9',
        tone: args.tone ? String(args.tone) : undefined,
        sceneCount: args.scene_count ? Number(args.scene_count) : undefined,
      });
      return {
        result: {
          ok: true,
          projectId: out.project.id,
          storyTitle: out.project.storyTitle,
          hook: out.project.hook,
          characters: out.project.characters.map((c) => ({ name: c.name, role: c.role })),
          scenes: out.project.scenes.map((s) => ({ index: s.index, title: s.title, durationSec: s.durationSec })),
          seoTitles: out.project.seo.titles,
        },
        log: {
          name,
          summary: `YT Studio প্রজেক্ট তৈরি: ${out.project.storyTitle}`,
          data: { ui: 'open_tab', tab: 'yt-studio', projectId: out.project.id },
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Project creation failed.';
      return { result: { ok: false, error: msg }, log: { name, summary: `YT Studio ত্রুটি: ${msg}` } };
    }
  }

  if (name === 'yt_studio_generate_voiceover') {
    if (!context.toolkits?.includes('yt_studio')) {
      return {
        result: { ok: false, error: 'YT Studio toolkit belongs to YT Agent.' },
        log: { name, summary: 'YT Studio টুলকিট এই এজেন্টে নেই' },
      };
    }
    try {
      const projects = listYtProjects();
      const targetId = String(args.project_id || '').trim() || projects[0]?.id;
      if (!targetId) {
        return {
          result: { ok: false, error: 'No YT Studio project exists yet. Create one first.' },
          log: { name, summary: 'কোনো YT প্রজেক্ট নেই' },
        };
      }
      const proj = projects.find((p) => p.id === targetId) || projects[0];
      const sceneNum = args.scene_index ? Number(args.scene_index) : undefined;
      const scene = sceneNum ? proj.scenes.find((s) => s.index === sceneNum) : undefined;
      const out = await generateYtProjectVoiceover(proj.id, {
        sceneId: scene?.id,
        voiceName: args.voice_name as never,
      });
      return {
        result: {
          ok: true,
          projectId: out.project.id,
          scope: scene ? `Scene ${scene.index}` : 'Full Narration',
          mimeType: out.mimeType,
        },
        log: {
          name,
          summary: `YT ভয়েসওভার তৈরি হয়েছে (${scene ? `Scene ${scene.index}` : 'Full Script'})`,
          data: { ui: 'open_tab', tab: 'yt-studio', projectId: out.project.id },
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Voiceover generation failed.';
      return { result: { ok: false, error: msg }, log: { name, summary: `ভয়েসওভার ত্রুটি: ${msg}` } };
    }
  }

  if (name === 'yt_studio_open') {
    const projectId = args.project_id ? String(args.project_id) : undefined;
    return {
      result: { ok: true, opened: 'yt-studio', projectId },
      log: {
        name,
        summary: 'YT Agent Creator Studio খোলা হয়েছে',
        data: { ui: 'open_tab', tab: 'yt-studio', ...(projectId ? { projectId } : {}) },
      },
    };
  }

  if (name === 'social_list_accounts') {
    if (context.toolkits?.length && !context.toolkits.includes('social_media')) {
      return {
        result: { ok: false, error: 'Social Media toolkit belongs to Social Agent.' },
        log: { name, summary: 'Social Media টুলকিট এই এজেন্টে নেই' },
      };
    }
    const accounts = listSocialAccounts();
    const posts = listSocialPosts().slice(0, 10);
    return {
      result: {
        ok: true,
        connectedCount: accounts.length,
        accounts: accounts.map((a) => ({
          id: a.id,
          platform: a.platform,
          accountName: a.accountName,
          handle: a.handle,
          status: a.status,
          authMethod: a.authMethod,
        })),
        recentPosts: posts.map((p) => ({
          id: p.id,
          topic: p.topic,
          variantsCount: p.variants.length,
          createdAt: p.createdAt,
        })),
      },
      log: { name, summary: `সংযুক্ত সোশ্যাল অ্যাকাউন্ট (${accounts.length})` },
    };
  }

  if (name === 'social_generate_post') {
    if (!context.toolkits?.includes('social_media')) {
      return {
        result: { ok: false, error: 'Social Media toolkit belongs to Social Agent.' },
        log: { name, summary: 'Social Media টুলকিট এই এজেন্টে নেই' },
      };
    }
    try {
      const out = await generateSocialCampaignWithAi({
        topic: String(args.topic || ''),
        language: args.language === 'en' ? 'en' : 'bn',
        tone: args.tone ? String(args.tone) : undefined,
        mediaUrl: args.media_url ? String(args.media_url) : undefined,
        scheduledAt: args.scheduled_at ? String(args.scheduled_at) : undefined,
      });
      return {
        result: {
          ok: true,
          postId: out.post.id,
          variants: out.post.variants.map((v) => ({
            platform: v.platform,
            accountName: v.accountName,
            preview: v.text.slice(0, 140),
          })),
        },
        log: {
          name,
          summary: `Social Agent ক্যাম্পেইন ড্রাফট করেছে (${out.post.variants.length}টি অ্যাকাউন্ট)`,
          data: { ui: 'open_tab', tab: 'social-hub', postId: out.post.id },
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Social draft generation failed.';
      return { result: { ok: false, error: msg }, log: { name, summary: `Social Agent ত্রুটি: ${msg}` } };
    }
  }

  if (name === 'social_publish_post') {
    if (!context.toolkits?.includes('social_media')) {
      return {
        result: { ok: false, error: 'Social Media toolkit belongs to Social Agent.' },
        log: { name, summary: 'Social Media টুলকিট এই এজেন্টে নেই' },
      };
    }
    try {
      const posts = listSocialPosts();
      const targetId = String(args.post_id || '').trim() || posts[0]?.id;
      if (!targetId) {
        return {
          result: { ok: false, error: 'No Social Hub draft found to publish.' },
          log: { name, summary: 'প্রকাশ করার মতো ড্রাফট নেই' },
        };
      }
      const out = await publishSocialPostNow(targetId);
      const okCount = out.results.filter((r) => r.ok).length;
      return {
        result: { ok: okCount > 0, postId: out.post.id, results: out.results },
        log: {
          name,
          summary: `সোশ্যাল পাবলিশ (${okCount}/${out.results.length} সফল)`,
          data: { ui: 'open_tab', tab: 'social-hub', postId: out.post.id },
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Publish failed.';
      return { result: { ok: false, error: msg }, log: { name, summary: `পাবলিশ ব্যর্থ: ${msg}` } };
    }
  }

  if (name === 'social_open_hub') {
    return {
      result: { ok: true, opened: 'social-hub' },
      log: {
        name,
        summary: 'Social Media Hub খোলা হয়েছে',
        data: { ui: 'open_tab', tab: 'social-hub' },
      },
    };
  }

  if (name === 'open_agent_conference') {
    try {
      const session = await createOrOpenConference({
        topic: args.topic ? String(args.topic) : undefined,
        includePaused: args.include_paused === true,
        runRollCall: args.run_roll_call !== false,
        language: db.settings.languageMode === 'en' ? 'en' : 'bn',
      });
      return {
        result: {
          ok: true,
          conferenceId: session.id,
          topic: session.topic,
          bossAgentId: session.bossAgentId,
          participantsCount: session.participantAgentIds.length,
          turns: session.turns.map((t) => ({
            speaker: t.speakerName,
            role: t.speakerRole,
            summary: t.content,
          })),
          note: 'The live Conference Window has opened with all agents and Boss ZARA.',
        },
        log: {
          name,
          summary: `সকল এজেন্ট (${session.participantAgentIds.length}জন) নিয়ে কনফারেন্স চালু হয়েছে`,
          data: { ui: 'open_tab', tab: 'conference', conferenceId: session.id },
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not open conference.';
      return { result: { ok: false, error: msg }, log: { name, summary: `কনফারেন্স ত্রুটি: ${msg}` } };
    }
  }

  if (name === 'assign_in_conference') {
    try {
      const targetQuery = String(args.agent || '').trim().toLowerCase();
      const targetAgent =
        db.agents.find((a) => a.id.toLowerCase() === targetQuery) ||
        db.agents.find((a) => a.name.toLowerCase() === targetQuery) ||
        db.agents.find((a) => a.name.toLowerCase().includes(targetQuery));
      if (!targetAgent) {
        return {
          result: { ok: false, error: `No agent matched "${String(args.agent || '')}".` },
          log: { name, summary: 'এজেন্ট পাওয়া যায়নি' },
        };
      }
      let activeConf = listConferences().find((c) => c.status === 'active');
      if (!activeConf) {
        activeConf = await createOrOpenConference({ runRollCall: false });
      }
      const out = await assignTaskInConference(activeConf.id, {
        agentId: targetAgent.id,
        taskTitle: String(args.task_title || 'Assigned Task'),
        details: args.details ? String(args.details) : undefined,
        runImmediately: args.run_immediately !== false,
        language: db.settings.languageMode === 'en' ? 'en' : 'bn',
      });
      return {
        result: {
          ok: true,
          conferenceId: out.session.id,
          assignedTo: targetAgent.name,
          taskTitle: out.assignment.taskTitle,
          status: out.assignment.status,
          output: out.assignment.executionOutput || out.newTurns[1]?.content,
        },
        log: {
          name,
          summary: `কনফারেন্সে ${targetAgent.name}-কে নতুন কাজ দেওয়া হয়েছে: ${out.assignment.taskTitle}`,
          data: { ui: 'open_tab', tab: 'conference', conferenceId: out.session.id },
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Assignment failed.';
      return { result: { ok: false, error: msg }, log: { name, summary: `কাজ অর্পণ ত্রুটি: ${msg}` } };
    }
  }

  if (name === 'get_zara_configuration') {
    const config = inspectZaraConfiguration();
    return {
      result: { ok: true, configuration: config },
      log: { name: 'get_zara_configuration', summary: 'ZARA বর্তমান কনফিগারেশন যাচাই করেছে' },
    };
  }

  if (name === 'update_zara_settings') {
    const outcome = applySettingsUpdate(args, requestedBy);
    return {
      result: outcome,
      log: {
        name: 'update_zara_settings',
        summary: outcome.ok ? outcome.summary : `সেটিংস আপডেট হয়নি: ${outcome.summary}`,
      },
    };
  }

  if (name === 'update_zara_design') {
    const outcome = applyUiDesignUpdate(args, requestedBy);
    return {
      result: outcome,
      log: {
        name: 'update_zara_design',
        summary: outcome.summary,
      },
    };
  }

  if (name === 'manage_zara_persona') {
    const outcome = applyPersonaUpdate(args, requestedBy);
    return {
      result: {
        ok: outcome.ok,
        summary: outcome.summary,
        agentId: outcome.agent?.id,
        agentName: outcome.agent?.name,
        error: outcome.error,
      },
      log: {
        name: 'manage_zara_persona',
        summary: outcome.summary,
      },
    };
  }

  if (name === 'manage_memory') {
    const outcome = applyMemoryModification(args, requestedBy);
    return {
      result: outcome,
      log: {
        name: 'manage_memory',
        summary: outcome.summary,
      },
    };
  }

  if (name === 'manage_task') {
    const outcome = applyTaskModification(args, requestedBy);
    return {
      result: outcome,
      log: {
        name: 'manage_task',
        summary: outcome.summary,
      },
    };
  }

  if (name === 'update_remote_settings') {
    const outcome = applyRemoteSettingsUpdate(args, context);
    return {
      result: outcome,
      log: {
        name: 'update_remote_settings',
        summary: outcome.summary,
      },
    };
  }

  if (name === 'save_memory') {
    const title = String(args.title || 'Saved Memory').slice(0, 80);
    const content = String(args.content || '').trim();
    const rawCat = String(args.category || 'personal').toLowerCase();
    const category: MemoryCategory =
      rawCat === 'preference' || rawCat === 'project' || rawCat === 'rule'
        ? rawCat
        : 'personal';

    if (!content) {
      return {
        result: { ok: false, error: 'Memory content was empty.' },
        log: { name: 'save_memory', summary: 'Skipped empty memory' },
      };
    }

    const item = {
      id: makeId('mem'),
      title,
      content,
      category,
      pinned: true,
      createdAt: now,
    };
    db.memories.unshift(item);
    saveStore();
    recordSelfUpdate({
      category: 'memory',
      target: item.title,
      summary: `নতুন মেমোরি সংরক্ষণ: ${item.title}`,
      newValue: item.content,
      requestedBy,
    });

    return {
      result: { ok: true, id: item.id, title: item.title, category: item.category },
      log: { name: 'save_memory', summary: `Saved memory: ${item.title}` },
    };
  }

  if (name === 'create_task') {
    const title = String(args.title || '').trim().slice(0, 140);
    const notes = String(args.notes || '').trim();
    const rawPrio = String(args.priority || 'medium').toLowerCase();
    const priority = rawPrio === 'high' || rawPrio === 'low' ? rawPrio : 'medium';
    const dueLabel = args.dueLabel ? String(args.dueLabel).slice(0, 40) : undefined;

    if (!title) {
      return {
        result: { ok: false, error: 'Task title was empty.' },
        log: { name: 'create_task', summary: 'Skipped empty task' },
      };
    }

    const task = {
      id: makeId('task'),
      title,
      notes,
      priority: priority as 'low' | 'medium' | 'high',
      status: 'todo' as const,
      dueLabel,
      createdAt: now,
    };
    db.tasks.unshift(task);
    saveStore();

    return {
      result: { ok: true, id: task.id, title: task.title, priority: task.priority },
      log: { name: 'create_task', summary: `Added task: ${task.title}` },
    };
  }

  if (name === 'complete_task') {
    const query = String(args.query || '').toLowerCase().trim();
    const match = db.tasks.find(
      (t) =>
        t.status === 'todo' &&
        (t.id.toLowerCase() === query || t.title.toLowerCase().includes(query)),
    );
    if (!match) {
      return {
        result: { ok: false, error: `No matching open task found for "${query}".` },
        log: { name: 'complete_task', summary: `No open task matched "${query}"` },
      };
    }
    match.status = 'done';
    saveStore();
    return {
      result: { ok: true, id: match.id, title: match.title, status: 'done' },
      log: { name: 'complete_task', summary: `Completed task: ${match.title}` },
    };
  }

  if (name === 'get_current_datetime') {
    const tz = String(args.timezone || 'Asia/Dhaka');
    let formatted = now;
    try {
      formatted = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        dateStyle: 'full',
        timeStyle: 'long',
      }).format(new Date());
    } catch {
      formatted = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Dhaka',
        dateStyle: 'full',
        timeStyle: 'long',
      }).format(new Date());
    }
    return {
      result: { iso: now, formatted, timezone: tz },
      log: { name: 'get_current_datetime', summary: `Checked current time (${tz})` },
    };
  }

  if (name === 'call_user_on_whatsapp') {
    const phone = args.phone_number ? String(args.phone_number) : undefined;
    const reason = String(args.reason || 'ZARA Proactive Voice Call');
    const spokenMessage = String(
      args.spoken_message || 'স্বাগতম, আমি জারা। আপনার সাথে জরুরি কথা বলার জন্য কল করেছি।',
    );
    const callOut = await initiateOutboundWhatsAppCall({
      toPhone: phone,
      reason,
      spokenPrompt: spokenMessage,
    });
    return {
      result: {
        ok: true,
        callId: callOut.call.id,
        channel: callOut.call.channel,
        targetPhone: callOut.call.targetPhone,
        note: callOut.metaApiNote,
      },
      log: {
        name: 'call_user_on_whatsapp',
        summary: `Initiated ${callOut.call.channel === 'whatsapp_cloud' ? 'WhatsApp' : 'Remote'} call (${callOut.call.reason})`,
      },
    };
  }

  if (name === 'send_whatsapp_message') {
    const phone = args.phone_number ? String(args.phone_number) : undefined;
    const message = String(args.message || '').trim();
    const sent = await sendWhatsAppTextMessage({ toPhone: phone, message });
    return {
      result: sent,
      log: {
        name: 'send_whatsapp_message',
        summary: sent.ok
          ? 'Sent WhatsApp message'
          : `WhatsApp message queued (${sent.error || 'link ready'})`,
      },
    };
  }

  if (name === 'control_android_device') {
    if (context.channelType === 'whatsapp_external') {
      const ownerDigits = db.remoteAccess.defaultPhoneNumber.replace(/\D/g, '');
      const senderDigits = (context.senderPhone || '').replace(/\D/g, '');
      if (!ownerDigits || !senderDigits || ownerDigits !== senderDigits) {
        return {
          result: {
            ok: false,
            error: 'Unauthorized external WhatsApp sender cannot control paired Android device.',
          },
          log: {
            name: 'control_android_device',
            summary: 'বাইরের নম্বর থেকে Android কন্ট্রোল বাতিল করা হয়েছে',
          },
        };
      }
    }
    const action = String(args.action || 'get_status').trim();
    const target = args.target ? String(args.target) : undefined;
    const message = args.message ? String(args.message) : undefined;
    const rec = await executeAndroidDeviceAction({
      action,
      params: { target, message },
      requestedBy,
    });
    return {
      result: {
        ok: rec.status === 'completed',
        status: rec.status,
        action: rec.action,
        summary: rec.summary,
        resultData: rec.resultData,
        hasPhoto: Boolean(rec.previewImageDataUrl),
      },
      log: {
        name: 'control_android_device',
        summary: `Android (${rec.action}): ${rec.summary}`,
      },
    };
  }

  if (name === 'diagnose_public_service') {
    const target = String(args.target || '').trim();
    try {
      const report = await runPublicDiagnostics(target);
      return {
        result: { ok: true, report },
        log: {
          name: 'diagnose_public_service',
          summary: `Diagnostics ${report.hostname}: HTTP ${report.http.status} (${report.http.latencyMs}ms)${report.tls ? ` · TLS ${report.tls.daysRemaining}d` : ''}`,
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Diagnostics failed.';
      return {
        result: { ok: false, error: msg },
        log: { name: 'diagnose_public_service', summary: `Diagnostics failed: ${msg}` },
      };
    }
  }

  if (name === 'trigger_authorized_mesh_node') {
    const mode = String(args.mode || 'list').toLowerCase();
    const nodes = listMeshNodes();
    if (mode === 'list' || !args.node) {
      return {
        result: { ok: true, nodes },
        log: { name: 'trigger_authorized_mesh_node', summary: `Listed ${nodes.length} authorized mesh node(s)` },
      };
    }
    const needle = String(args.node || '').toLowerCase().trim();
    const match = nodes.find(
      (n) => n.id.toLowerCase() === needle || n.name.toLowerCase().includes(needle),
    );
    if (!match) {
      return {
        result: { ok: false, error: `No registered authorized mesh node matched "${needle}".` },
        log: { name: 'trigger_authorized_mesh_node', summary: `Mesh node not found: ${needle}` },
      };
    }
    try {
      if (mode === 'dispatch') {
        const out = await dispatchMeshCommand({
          nodeId: match.id,
          command: String(args.command || 'status'),
        });
        return {
          result: out,
          log: {
            name: 'trigger_authorized_mesh_node',
            summary: `Dispatched "${String(args.command || 'status')}" to ${match.name} (HTTP ${out.statusCode ?? '?'})`,
          },
        };
      }
      const updated = await pingMeshNode(match.id);
      return {
        result: { ok: Boolean(updated.lastStatus?.ok), node: updated },
        log: {
          name: 'trigger_authorized_mesh_node',
          summary: `Pinged ${updated.name}: ${updated.lastStatus?.message || 'checked'}`,
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Mesh action failed.';
      return {
        result: { ok: false, error: msg },
        log: { name: 'trigger_authorized_mesh_node', summary: `Mesh error (${match.name}): ${msg}` },
      };
    }
  }

  if (name.startsWith('pc_') && context.channelType === 'whatsapp_external') {
    const ownerDigits = db.remoteAccess.defaultPhoneNumber.replace(/\D/g, '');
    const senderDigits = (context.senderPhone || '').replace(/\D/g, '');
    if (!ownerDigits || !senderDigits || ownerDigits !== senderDigits) {
      return {
        result: {
          ok: false,
          error: 'Unauthorized external WhatsApp sender cannot control this PC.',
        },
        log: {
          name,
          summary: 'বাইরের অপরিচিত নম্বর থেকে PC কন্ট্রোল বাতিল করা হয়েছে',
        },
      };
    }
  }

  if (name === 'pc_environment_info') {
    const info = await getPcEnvironmentInfo();
    return {
      result: { ok: true, environment: info, permissions: db.pcControl.permissions },
      log: { name, summary: `PC এনভায়রনমেন্ট (${info.platform}${info.screenWidth ? ` · ${info.screenWidth}x${info.screenHeight}` : ''})` },
    };
  }

  if (name === 'pc_list_installed_apps') {
    try {
      const apps = await listInstalledApps(args.query ? String(args.query) : undefined);
      return {
        result: { ok: true, count: apps.length, apps: apps.slice(0, 60) },
        log: { name, summary: `ইনস্টল করা সফটওয়্যার পাওয়া গেছে (${apps.length}টি)` },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not list installed apps.';
      return { result: { ok: false, error: msg }, log: { name, summary: `অ্যাপ তালিকা ত্রুটি: ${msg}` } };
    }
  }

  if (name === 'pc_list_running_apps') {
    try {
      const windows = await listRunningWindows();
      return {
        result: { ok: true, count: windows.length, windows },
        log: { name, summary: `চলমান সফটওয়্যার উইন্ডো (${windows.length}টি)` },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not inspect running windows.';
      return { result: { ok: false, error: msg }, log: { name, summary: `উইন্ডো তালিকা ত্রুটি: ${msg}` } };
    }
  }

  if (name === 'pc_find_files') {
    try {
      const kindArg =
        args.kind === 'file' || args.kind === 'dir' ? (args.kind as 'file' | 'dir') : 'all';
      const matches = findLocalFiles(String(args.query || ''), {
        folder: args.folder ? String(args.folder) : undefined,
        kind: kindArg,
      });
      return {
        result: { ok: true, count: matches.length, matches },
        log: {
          name,
          summary: `ফাইল/ফোল্ডার সার্চ (${matches.length}টি মিলেছে)`,
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'File search failed.';
      return { result: { ok: false, error: msg }, log: { name, summary: `ফাইল সার্চ ত্রুটি: ${msg}` } };
    }
  }

  if (name === 'pc_open_file') {
    try {
      const out = await openLocalFileOrFolder(
        String(args.path_or_query || args.path || ''),
        args.app ? String(args.app) : undefined,
        requestedBy,
      );
      return {
        result: out,
        log: {
          name,
          summary: `${out.kind === 'dir' ? 'ফোল্ডার' : 'ফাইল'} খোলা হয়েছে: ${out.openedPath}`,
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not open file or folder.';
      return { result: { ok: false, error: msg }, log: { name, summary: `ফাইল খুলতে ব্যর্থ: ${msg}` } };
    }
  }

  if (name === 'pc_open_app') {
    try {
      const out = await openSoftware(
        String(args.app || ''),
        args.file_or_arg ? String(args.file_or_arg) : undefined,
        requestedBy,
      );
      return {
        result: out,
        log: { name, summary: `সফটওয়্যার খোলা হয়েছে: ${out.launched}` },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not open software.';
      return { result: { ok: false, error: msg }, log: { name, summary: `সফটওয়্যার খুলতে ব্যর্থ: ${msg}` } };
    }
  }

  if (name === 'pc_close_app') {
    try {
      const out = await closeSoftware(
        String(args.target || ''),
        args.force === true,
        requestedBy,
      );
      return {
        result: out,
        log: { name, summary: `বন্ধ করা হয়েছে: ${out.closed.join(', ')}` },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not close software.';
      return { result: { ok: false, error: msg }, log: { name, summary: `বন্ধ করতে ব্যর্থ: ${msg}` } };
    }
  }

  if (name === 'pc_capture_screen') {
    try {
      const snap = await captureScreenPng();
      return {
        result: {
          ok: true,
          width: snap.width,
          height: snap.height,
          note: 'Live screenshot captured. Use pc_automate_goal or pc_gui_action to interact with screen elements.',
        },
        log: {
          name,
          summary: `স্ক্রিনশট নেওয়া হয়েছে (${snap.width}x${snap.height})`,
          data: { screenshotDataUrl: snap.dataUrl },
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Screen capture failed.';
      return { result: { ok: false, error: msg }, log: { name, summary: `স্ক্রিনশট ত্রুটি: ${msg}` } };
    }
  }

  if (name === 'pc_gui_action') {
    try {
      const steps = Array.isArray(args.steps) ? (args.steps as never[]) : [];
      context.onProgress?.({
        stage: 'GUI Steps',
        detail: `সফটওয়্যারের ভেতরে ${steps.length}টি অ্যাকশন চালানো হচ্ছে...`,
        progressPct: 50,
      });
      const out = await performGuiSteps(steps, requestedBy);
      return {
        result: out,
        log: { name, summary: `সফটওয়্যার অটোমেশন (${out.stepsExecuted} ধাপ সম্পন্ন)` },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'GUI automation failed.';
      return { result: { ok: false, error: msg }, log: { name, summary: `GUI অটোমেশন ত্রুটি: ${msg}` } };
    }
  }

  if (name === 'pc_automate_goal') {
    try {
      const out = await automateSoftwareWithVision({
        goal: String(args.goal || ''),
        targetApp: args.target_app ? String(args.target_app) : undefined,
        maxSteps: args.max_steps ? Number(args.max_steps) : 5,
        requestedBy,
        onProgress: context.onProgress,
      });
      return {
        result: {
          ok: out.ok,
          summary: out.summary,
          roundsCompleted: out.roundsCompleted,
          actionsTaken: out.actionsTaken,
        },
        log: {
          name,
          summary: `PC ভিশন অটোমেশন: ${out.summary}`,
          data: out.latestScreenshotDataUrl
            ? { screenshotDataUrl: out.latestScreenshotDataUrl }
            : undefined,
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Visual automation failed.';
      return { result: { ok: false, error: msg }, log: { name, summary: `ভিশন অটোমেশন ব্যর্থ: ${msg}` } };
    }
  }

  if (name === 'pc_list_files') {
    try {
      const out = listLocalDirectory(args.path ? String(args.path) : '~');
      return {
        result: { ok: true, ...out },
        log: { name, summary: `ফাইল তালিকা (${out.entries.length}টি আইটেম)` },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not list directory.';
      return { result: { ok: false, error: msg }, log: { name, summary: `ডিরেক্টরি ত্রুটি: ${msg}` } };
    }
  }

  if (name === 'pc_read_file') {
    try {
      const out = readLocalTextFile(String(args.path || ''));
      return {
        result: { ok: true, ...out },
        log: { name, summary: `ফাইল পড়া হয়েছে: ${out.path}` },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not read file.';
      return { result: { ok: false, error: msg }, log: { name, summary: `ফাইল পড়তে ব্যর্থ: ${msg}` } };
    }
  }

  if (name === 'pc_write_file') {
    try {
      const out = writeLocalTextFile(String(args.path || ''), String(args.content || ''), requestedBy);
      return {
        result: out,
        log: { name, summary: `ফাইল সংরক্ষণ হয়েছে: ${out.path}` },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not write file.';
      return { result: { ok: false, error: msg }, log: { name, summary: `ফাইল লিখতে ব্যর্থ: ${msg}` } };
    }
  }

  if (name === 'pc_run_command') {
    try {
      const out = await runAuthorizedCommand(String(args.command || ''), requestedBy);
      return {
        result: out,
        log: { name, summary: `টার্মিনাল কমান্ড সম্পন্ন` },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Command failed.';
      return { result: { ok: false, error: msg }, log: { name, summary: `কমান্ড ব্যর্থ: ${msg}` } };
    }
  }

  if (name === 'pc_open_hub') {
    return {
      result: { ok: true, opened: 'devices' },
      log: {
        name,
        summary: 'Connected Devices তালিকা খোলা হয়েছে',
        data: { ui: 'open_tab', tab: 'devices' },
      },
    };
  }

  if (name === 'express_companion_feeling') {
    const validEmotions = ['warm', 'caring', 'cheerful', 'focused', 'concerned', 'proud', 'supportive'] as const;
    const rawEmotion = String(args.zara_emotion || 'warm').toLowerCase();
    const zaraEmotion = (validEmotions as readonly string[]).includes(rawEmotion)
      ? (rawEmotion as (typeof validEmotions)[number])
      : 'warm';
    const validMoods = ['happy', 'calm', 'focused', 'tired', 'stressed', 'sad', 'excited', 'away', 'unknown'] as const;
    const rawMood = args.user_mood ? String(args.user_mood).toLowerCase() : undefined;
    const userMood = rawMood && (validMoods as readonly string[]).includes(rawMood)
      ? (rawMood as (typeof validMoods)[number])
      : undefined;

    const updated = updateZaraCompanionFeeling({
      zaraEmotion,
      feelingNoteBn: args.feeling_note_bn ? String(args.feeling_note_bn) : undefined,
      feelingNoteEn: args.feeling_note_en ? String(args.feeling_note_en) : undefined,
      userMood,
      proactiveNeedBn: args.proactive_need_bn ? String(args.proactive_need_bn) : undefined,
    });
    return {
      result: { ok: true, companionState: updated },
      log: {
        name,
        summary: `জারা অনুভূতি (${updated.zaraEmotionLabelBn}): ${updated.zaraFeelingNoteBn}`,
        data: { companionState: updated },
      },
    };
  }

  if (name === 'start_autonomous_mission') {
    const goal = String(args.goal || '').trim();
    if (!goal) {
      return {
        result: { ok: false, error: 'Mission goal is required.' },
        log: { name, summary: 'মিশনের লক্ষ্য উল্লেখ করা হয়নি' },
      };
    }
    const mission = startJarvisMission({
      title: args.title ? String(args.title) : undefined,
      goal,
      source: 'user',
    });
    return {
      result: {
        ok: true,
        missionId: mission.id,
        title: mission.title,
        status: mission.status,
        note: 'Autonomous Jarvis mission launched in the background. Live progress updates and completion announcements will stream automatically.',
      },
      log: {
        name,
        summary: `স্বয়ংক্রিয় মিশন চালু: ${mission.title}`,
        data: { missionId: mission.id },
      },
    };
  }

  if (name === 'manage_autonomous_routine') {
    const action = String(args.action || 'list').toLowerCase();
    if (action === 'list') {
      return {
        result: { ok: true, routines: db.jarvis.routines },
        log: { name, summary: `অটোনমাস রুটিন তালিকা (${db.jarvis.routines.length}টি)` },
      };
    }
    if (action === 'create') {
      const prompt = String(args.prompt || '').trim();
      if (!prompt) {
        return {
          result: { ok: false, error: 'Routine prompt is required.' },
          log: { name, summary: 'রুটিন নির্দেশনা দেওয়া হয়নি' },
        };
      }
      const triggerType =
        args.trigger_type === 'daily_time' || args.trigger_type === 'event'
          ? args.trigger_type
          : 'interval';
      const routine = createJarvisRoutine({
        name: String(args.name || 'স্বয়ংক্রিয় রুটিন'),
        description: args.description ? String(args.description) : undefined,
        prompt,
        triggerType,
        intervalMinutes:
          args.interval_minutes !== undefined ? Number(args.interval_minutes) : undefined,
        dailyTime: args.daily_time ? String(args.daily_time) : undefined,
      });
      return {
        result: { ok: true, routine },
        log: { name, summary: `নতুন রুটিন তৈরি হয়েছে: ${routine.name}` },
      };
    }
    const needle = String(args.id_or_name || args.name || '').trim().toLowerCase();
    const match = db.jarvis.routines.find(
      (r) => r.id.toLowerCase() === needle || r.name.toLowerCase().includes(needle),
    );
    if (!match) {
      return {
        result: { ok: false, error: `No routine matched "${needle}".` },
        log: { name, summary: 'রুটিন পাওয়া যায়নি' },
      };
    }
    if (action === 'enable' || action === 'disable') {
      const updated = updateJarvisRoutine(match.id, { enabled: action === 'enable' });
      return {
        result: { ok: true, routine: updated },
        log: {
          name,
          summary: `${match.name} রুটিন ${action === 'enable' ? 'চালু' : 'বন্ধ'} করা হয়েছে`,
        },
      };
    }
    if (action === 'delete') {
      deleteJarvisRoutine(match.id);
      return {
        result: { ok: true, deletedId: match.id },
        log: { name, summary: `রুটিন মুছে ফেলা হয়েছে: ${match.name}` },
      };
    }
    if (action === 'run_now') {
      const mission = runJarvisRoutineNow(match.id);
      return {
        result: { ok: Boolean(mission), mission },
        log: { name, summary: `রুটিন তাৎক্ষণিক চালু: ${match.name}` },
      };
    }
    return {
      result: { ok: false, error: `Unsupported routine action "${action}".` },
      log: { name, summary: `অজানা রুটিন অ্যাকশন: ${action}` },
    };
  }

  if (name === 'update_autonomy_config') {
    const next = updateJarvisAutonomyConfig({
      enabled: typeof args.enabled === 'boolean' ? args.enabled : undefined,
      proactivityLevel:
        typeof args.proactivity_level === 'string'
          ? (args.proactivity_level as JarvisProactivityLevel)
          : undefined,
      liveVoiceUpdates:
        typeof args.live_voice_updates === 'boolean' ? args.live_voice_updates : undefined,
      proactiveCheckInMinutes:
        typeof args.proactive_check_in_minutes === 'number'
          ? args.proactive_check_in_minutes
          : undefined,
      systemMonitorEnabled:
        typeof args.system_monitor_enabled === 'boolean'
          ? args.system_monitor_enabled
          : undefined,
      autoExecuteTasks:
        typeof args.auto_execute_tasks === 'boolean' ? args.auto_execute_tasks : undefined,
      announceForegroundAppChanges:
        typeof args.announce_foreground_app_changes === 'boolean'
          ? args.announce_foreground_app_changes
          : undefined,
    });
    return {
      result: { ok: true, autonomy: next },
      log: {
        name,
        summary: `জার্ভিস অটোনমি: ${next.enabled ? 'চালু' : 'বন্ধ'} (${next.proactivityLevel})`,
      },
    };
  }

  return {
    result: { error: `Unknown tool: ${name}` },
    log: { name, summary: `Unknown tool ${name}` },
  };
}

/**
 * Executes a complete ZARA turn (used by Android Remote WebSocket commands,
 * live voice call sessions, WhatsApp messages, and autonomous Jarvis missions)
 * with Multi-Brain failover + full tool & self-update execution.
 */
export async function executeZaraTurnWithTools(opts: {
  content: string;
  threadId?: string;
  agentId?: string;
  callId?: string;
  channelNote?: string;
  channelType?: ZaraToolExecutionContext['channelType'];
  senderPhone?: string;
  onToolStart?: (toolName: string, detail: string) => void;
  onToolProgress?: (toolName: string, event: ZaraToolProgressEvent) => void;
  onToolDone?: (log: ToolActionLog) => void;
}): Promise<{
  replyText: string;
  toolActions: ToolActionLog[];
  brainUsed: BrainProviderId;
  userMessage: ChatMessage;
  assistantMessage: ChatMessage;
  memories: unknown[];
  tasks: unknown[];
  settings: unknown;
  brains: unknown[];
  agents: unknown[];
  selfUpdates: unknown[];
}> {
  const db = getStore();
  const targetThread =
    db.threads.find((t) => t.id === opts.threadId) || db.threads[0];
  const threadId = targetThread?.id || 'thread-welcome';
  const agent =
    db.agents.find((a) => a.id === (opts.agentId || targetThread?.agentId)) || db.agents[0];

  const userMessage: ChatMessage = {
    id: makeId('msg'),
    threadId,
    role: 'user',
    content: opts.content.trim(),
    createdAt: new Date().toISOString(),
  };
  db.messages.push(userMessage);

  const history = db.messages
    .filter((m) => m.threadId === threadId)
    .slice(-16);

  const resolvedReplyMode = detectRequestedReplyMode(
    opts.content,
    db.settings.outputMode || 'voice',
  );

  const systemInstruction =
    buildZaraSystemInstruction(
      agent,
      opts.channelNote || 'Remote Android / Live Voice Call session',
      resolvedReplyMode,
    ) + getToolkitGuide(agent.toolkits);

  const toolkitDecls = getToolkitDeclarations(agent.toolkits);
  const allGeminiDecls = [...ZARA_FUNCTION_DECLARATIONS, ...toolkitDecls];

  const toolContext: ZaraToolExecutionContext = {
    requestedBy: opts.channelNote || 'ZARA Assistant',
    channelType: opts.channelType || 'remote_ws',
    senderPhone: opts.senderPhone,
    toolkits: agent.toolkits,
  };

  const executionOrder = getBrainExecutionOrder();
  const deferredAuthInvalid: Array<Exclude<BrainProviderId, 'gemini'>> = [];
  const toolActions: ToolActionLog[] = [];
  let replyText = '';
  let brainUsed: BrainProviderId | undefined;
  let lastError: unknown;

  const tryBrain = async (candidate: BrainProviderId, forceExternal = false): Promise<boolean> => {
    if (isExternalBrainId(candidate)) {
      if (!forceExternal && db.brains[candidate]?.enabled && db.brains[candidate]?.authInvalid && getExternalAdapter(candidate)) {
        if (!deferredAuthInvalid.includes(candidate)) deferredAuthInvalid.push(candidate);
        return false;
      }
      if (!canTryExternalBrain(candidate, forceExternal)) return false;
      const messages: OpenAIMessage[] = [
        { role: 'system', content: systemInstruction },
        ...history.map((m) => ({
          role: (m.role === 'assistant' ? 'assistant' : 'user') as 'assistant' | 'user',
          content: m.content,
        })),
      ];
      const toolsBefore = toolActions.length;
      const out = await runExternalBrainWithTools(
        candidate,
        messages,
        getOpenAIToolDefinitions(toolkitDecls),
        async (fnName, fnArgs) => {
          opts.onToolStart?.(fnName, describeToolStart(fnName, fnArgs));
          const executed = await executeZaraToolAsync(fnName, fnArgs, {
            ...toolContext,
            onProgress: (ev) => opts.onToolProgress?.(fnName, ev),
          });
          toolActions.push(executed.log);
          opts.onToolDone?.(executed.log);
          if (opts.callId) {
            updateCallRecordStatus(opts.callId, {
              appendAction: executed.log.summary,
            });
          }
          return executed.result;
        },
      );
      const trimmed = out.content.trim();
      if (!trimmed && toolActions.length === toolsBefore) {
        throw new BrainRequestError(`${candidate} returned an empty reply.`, 502, 'PROVIDER_ERROR');
      }
      clearExternalBrainAuthInvalid(candidate);
      replyText = trimmed;
      brainUsed = candidate;
      return true;
    }

    if (!isGeminiConfigured()) return false;

    const geminiContents: Content[] = history.slice(0, -1).map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));
    geminiContents.push({
      role: 'user',
      parts: [{ text: opts.content.trim() }],
    });

    const toolsBefore = toolActions.length;
    const runGeminiTurn = async (model: string) =>
      withGeminiKeyFailover(async (ai) => {
        const working: Content[] = [...geminiContents];
        let finalText = '';

        const MAX_VOICE_ROUNDS = 5;
        for (let round = 0; round < MAX_VOICE_ROUNDS; round++) {
          const allowTools = round < MAX_VOICE_ROUNDS - 1;
          const resp = await withExponentialBackoff(
            () =>
              ai.models.generateContent({
                model,
                contents: working,
                config: {
                  systemInstruction,
                  ...(model === GEMINI_CHAT_MODEL
                    ? { thinkingConfig: { thinkingLevel: mapThinkingLevel('medium') } }
                    : {}),
                  ...(allowTools ? { tools: [{ functionDeclarations: allGeminiDecls }] } : {}),
                },
              }),
            1,
            600,
          );

          const parts = resp.candidates?.[0]?.content?.parts || [];
          const fnCalls = allowTools ? resp.functionCalls || [] : [];
          const textChunk = parts
            .map((p) => (typeof p.text === 'string' ? p.text : ''))
            .join('');

          if (fnCalls.length === 0) {
            finalText = textChunk || resp.text || '';
            break;
          }

          working.push({ role: 'model', parts });
          const fnRespParts: Part[] = [];
          for (const call of fnCalls) {
            const fnName = call.name || 'unknown';
            const fnArgs = (call.args || {}) as Record<string, unknown>;
            opts.onToolStart?.(fnName, describeToolStart(fnName, fnArgs));
            const executed = await executeZaraToolAsync(fnName, fnArgs, {
              ...toolContext,
              onProgress: (ev) => opts.onToolProgress?.(fnName, ev),
            });
            toolActions.push(executed.log);
            opts.onToolDone?.(executed.log);
            if (opts.callId) {
              updateCallRecordStatus(opts.callId, {
                appendAction: executed.log.summary,
              });
            }
            fnRespParts.push({
              functionResponse: {
                name: fnName,
                response: executed.result,
              },
            });
          }
          working.push({ role: 'user', parts: fnRespParts });
        }

        if (!finalText.trim() && toolActions.length === toolsBefore) {
          throw new Error('Gemini returned an empty response.');
        }

        return finalText;
      });

    try {
      replyText = await runGeminiTurn(GEMINI_CHAT_MODEL);
    } catch (err) {
      if (isQuotaOrRateLimitError(err) || isTransientGeminiError(err)) {
        replyText = await runGeminiTurn(GEMINI_FALLBACK_MODEL);
      } else {
        throw err;
      }
    }

    brainUsed = 'gemini';
    return true;
  };

  for (const candidate of executionOrder) {
    try {
      if (await tryBrain(candidate, false)) break;
    } catch (err) {
      lastError = err;
      if (
        isExternalBrainId(candidate) &&
        err instanceof BrainRequestError &&
        (err.code === 'INVALID_API_KEY' || err.code === 'PROVIDER_PAYMENT_REQUIRED')
      ) {
        markExternalBrainAuthInvalid(candidate);
      }
      continue;
    }
  }

  if (!brainUsed && deferredAuthInvalid.length > 0) {
    for (const candidate of deferredAuthInvalid) {
      try {
        if (await tryBrain(candidate, true)) break;
      } catch (err) {
        lastError = err;
        continue;
      }
    }
  }

  if (!brainUsed) {
    const fallbackErr = formatGeminiError(lastError);
    replyText = `দুঃখিত, এই মুহূর্তে ব্রেইন সংযোগ পাওয়া যায়নি: ${fallbackErr}`;
    brainUsed = executionOrder[0] || 'gemini';
  }

  if (!replyText.trim()) {
    replyText = toolActions.length
      ? toolActions.map((t) => t.summary).join('। ')
      : 'আমি আপনার নির্দেশনা পেয়েছি। আর কী সাহায্য করতে পারি?';
  }

  const assistantMessage: ChatMessage = {
    id: makeId('msg'),
    threadId,
    role: 'assistant',
    content: replyText.trim(),
    replyMode: resolvedReplyMode,
    toolActions: toolActions.length > 0 ? toolActions : undefined,
    brainUsed,
    createdAt: new Date().toISOString(),
  };
  db.messages.push(assistantMessage);
  if (targetThread) {
    targetThread.updatedAt = new Date().toISOString();
  }
  saveStore();

  return {
    replyText: assistantMessage.content,
    toolActions,
    brainUsed,
    userMessage,
    assistantMessage,
    memories: db.memories,
    tasks: db.tasks,
    settings: db.settings,
    brains: getBrainProvidersInfo(),
    agents: db.agents,
    selfUpdates: db.selfUpdates.slice(0, 25),
  };
}
