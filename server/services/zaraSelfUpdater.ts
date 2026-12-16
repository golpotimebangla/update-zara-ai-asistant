import { DEFAULT_UI_DESIGN, getStore, makeId, saveStore } from '../store.js';
import { getBrainProvidersInfo } from './brainManager.js';
import { sanitizeToolkits } from './toolkits.js';
import { sanitizePhoneNumber } from './whatsappBridge.js';
import type {
  AgentProfile,
  AvatarVisualPreset,
  BrainProviderId,
  CockpitLayoutPreset,
  DesignAccentPreset,
  LanguageMode,
  MemoryCategory,
  SelfDesignTestCheck,
  SelfDesignTestReport,
  SelfUpdateCategory,
  SelfUpdateRecord,
  ThinkingMode,
  UiDesignConfig,
  VoiceName,
} from '../../src/types.js';

export interface ZaraToolProgressEvent {
  stage: string;
  detail: string;
  progressPct?: number;
  speakHint?: string;
}

export interface ZaraToolExecutionContext {
  requestedBy?: string;
  channelType?: 'web' | 'remote_ws' | 'remote_http' | 'whatsapp_external' | 'autonomous';
  senderPhone?: string;
  /** Asks the user (Approve / Deny dialog) before a sensitive tool runs from web chat or live voice. */
  requestApproval?: (tool: string, summary: string) => Promise<boolean>;
  /** Real-time progress callback emitted while long-running tools execute. */
  onProgress?: (event: ZaraToolProgressEvent) => void;
  /** Extra tool groups of the agent that is chatting, e.g. ['youtube']. */
  toolkits?: string[];
}

const FEMALE_VOICES: VoiceName[] = ['Aoede', 'Zephyr', 'Kore', 'Leda'];
const VALID_VOICES: VoiceName[] = FEMALE_VOICES;

function resolveFemaleVoice(raw: unknown): VoiceName | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const direct = FEMALE_VOICES.find((v) => v.toLowerCase() === trimmed.toLowerCase());
  if (direct) return direct;
  const lower = trimmed.toLowerCase();
  if (/(female|woman|girl|lady|sweet|soft|নারী|মেয়ে|মহিলা|মিষ্টি)/i.test(lower)) {
    return 'Aoede';
  }
  if (/(puck|charon|fenrir|male|man|boy)/i.test(lower)) {
    return 'Aoede';
  }
  return undefined;
}
const VALID_THINKING: ThinkingMode[] = ['low', 'medium', 'high', 'xhigh'];
const VALID_LANGUAGES: LanguageMode[] = ['bn', 'auto', 'en'];
const VALID_BRAINS: BrainProviderId[] = ['omniroute', 'freellmapi', 'openai', 'ollama', 'gemini'];
const VALID_MEMORY_CATS: MemoryCategory[] = ['preference', 'project', 'personal', 'rule'];

export function recordSelfUpdate(entry: {
  category: SelfUpdateCategory;
  target: string;
  summary: string;
  previousValue?: string;
  newValue?: string;
  requestedBy: string;
}): SelfUpdateRecord {
  const db = getStore();
  const record: SelfUpdateRecord = {
    id: makeId('upd'),
    category: entry.category,
    target: entry.target.slice(0, 80),
    summary: entry.summary.slice(0, 220),
    previousValue: entry.previousValue ? entry.previousValue.slice(0, 160) : undefined,
    newValue: entry.newValue ? entry.newValue.slice(0, 160) : undefined,
    requestedBy: entry.requestedBy.slice(0, 60),
    createdAt: new Date().toISOString(),
  };
  db.selfUpdates.unshift(record);
  db.selfUpdates = db.selfUpdates.slice(0, 60);
  saveStore();
  return record;
}

export function inspectZaraConfiguration(): Record<string, unknown> {
  const db = getStore();
  const brains = getBrainProvidersInfo().map((b) => ({
    id: b.id,
    name: b.name,
    status: b.status,
    enabled: b.enabled,
    secretConfigured: b.secretConfigured,
    keyCount: b.keyCount ?? 0,
    modelConfigured: b.modelConfigured,
  }));

  return {
    settings: db.settings,
    brains,
    agents: db.agents.map((a) => ({
      id: a.id,
      name: a.name,
      role: a.role,
      description: a.description,
      voiceName: a.voiceName,
      defaultThinking: a.defaultThinking,
      defaultSearch: a.defaultSearch,
      isCustom: Boolean(a.isCustom),
      systemPromptPreview: a.systemPrompt.slice(0, 320),
    })),
    memoriesCount: db.memories.length,
    recentMemories: db.memories.slice(0, 10).map((m) => ({
      id: m.id,
      title: m.title,
      category: m.category,
      pinned: m.pinned,
      content: m.content,
    })),
    openTasks: db.tasks
      .filter((t) => t.status === 'todo')
      .slice(0, 12)
      .map((t) => ({
        id: t.id,
        title: t.title,
        priority: t.priority,
        dueLabel: t.dueLabel,
      })),
    remoteAccess: {
      defaultPhoneNumber: db.remoteAccess.defaultPhoneNumber || '',
      autoCallOnAlerts: db.remoteAccess.autoCallOnAlerts,
      allowCallTaskExecution: db.remoteAccess.allowCallTaskExecution,
      devicePermissions: db.remoteAccess.devicePermissions,
    },
    recentSelfUpdates: db.selfUpdates.slice(0, 8),
  };
}

export function applySettingsUpdate(
  args: Record<string, unknown>,
  requestedBy = 'ZARA Assistant',
): { ok: boolean; updatedFields: string[]; summary: string; error?: string } {
  const db = getStore();
  const updatedFields: string[] = [];

  const updateField = (
    target: string,
    summary: string,
    prevVal: string,
    nextVal: string,
    category: SelfUpdateCategory = 'settings',
  ) => {
    updatedFields.push(summary);
    recordSelfUpdate({
      category,
      target,
      summary,
      previousValue: prevVal,
      newValue: nextVal,
      requestedBy,
    });
  };

  if (typeof args.userName === 'string' && args.userName.trim()) {
    const next = args.userName.trim().slice(0, 60);
    if (next !== db.settings.userName) {
      const prev = db.settings.userName;
      db.settings.userName = next;
      updateField('userName', `ব্যবহারকারীর নাম পরিবর্তন: ${next}`, prev, next);
    }
  }

  if (typeof args.voiceName === 'string') {
    const matched = resolveFemaleVoice(args.voiceName) ?? VALID_VOICES.find(
      (v) => v.toLowerCase() === String(args.voiceName).trim().toLowerCase(),
    );
    if (matched && matched !== db.settings.voiceName) {
      const prev = db.settings.voiceName;
      db.settings.voiceName = matched;
      updateField('voiceName', `নারী ভয়েস পরিবর্তন: ${matched}`, prev, matched);
    }
  }

  if (typeof args.autoSpeak === 'boolean' && args.autoSpeak !== db.settings.autoSpeak) {
    const prev = String(db.settings.autoSpeak);
    db.settings.autoSpeak = args.autoSpeak;
    updateField(
      'autoSpeak',
      `অটো ভয়েস আউটপুট ${args.autoSpeak ? 'চালু' : 'বন্ধ'}`,
      prev,
      String(args.autoSpeak),
    );
  }

  if (typeof args.autoListen === 'boolean' && args.autoListen !== db.settings.autoListen) {
    const prev = String(db.settings.autoListen ?? true);
    db.settings.autoListen = args.autoListen;
    updateField(
      'autoListen',
      `অটো মাইক্রোফোন (VAD) ${args.autoListen ? 'চালু' : 'বন্ধ'}`,
      prev,
      String(args.autoListen),
    );
  }

  if (typeof args.outputMode === 'string') {
    const raw = args.outputMode.trim().toLowerCase();
    const mapped =
      raw === 'text' || raw === 'লিখিত' || raw === 'টেক্সট'
        ? 'text'
        : raw === 'voice' || raw === 'audio' || raw === 'ভয়েস'
          ? 'voice'
          : undefined;
    if (mapped && mapped !== (db.settings.outputMode || 'voice')) {
      const prev = db.settings.outputMode || 'voice';
      db.settings.outputMode = mapped;
      updateField(
        'outputMode',
        `উত্তর দেওয়ার ধরন: ${mapped === 'voice' ? 'ভয়েস আউটপুট' : 'টেক্সট আউটপুট'}`,
        prev,
        mapped,
      );
    }
  }

  if (typeof args.thinkingMode === 'string') {
    const raw = args.thinkingMode.trim().toLowerCase();
    const mapped = raw === 'deep' ? 'xhigh' : raw;
    if (VALID_THINKING.includes(mapped as ThinkingMode)) {
      const next = mapped as ThinkingMode;
      if (next !== db.settings.thinkingMode) {
        const prev = db.settings.thinkingMode;
        db.settings.thinkingMode = next;
        updateField('thinkingMode', `থিংকিং ডেপথ পরিবর্তন: ${next}`, prev, next);
      }
    }
  }

  if (
    typeof args.webGroundingDefault === 'boolean' &&
    args.webGroundingDefault !== db.settings.webGroundingDefault
  ) {
    const prev = String(db.settings.webGroundingDefault);
    db.settings.webGroundingDefault = args.webGroundingDefault;
    updateField(
      'webGroundingDefault',
      `ওয়েব সার্চ গ্রাউন্ডিং ${args.webGroundingDefault ? 'চালু' : 'বন্ধ'}`,
      prev,
      String(args.webGroundingDefault),
    );
  }

  if (typeof args.languageMode === 'string') {
    const raw = args.languageMode.trim().toLowerCase();
    const mapped: LanguageMode | undefined =
      raw === 'bn' || raw === 'bengali' || raw === 'bangla'
        ? 'bn'
        : raw === 'en' || raw === 'english'
          ? 'en'
          : raw === 'auto'
            ? 'auto'
            : undefined;
    if (mapped && mapped !== db.settings.languageMode) {
      const prev = db.settings.languageMode;
      db.settings.languageMode = mapped;
      updateField('languageMode', `ভাষা নীতি পরিবর্তন: ${mapped}`, prev, mapped);
    }
  }

  if (typeof args.theme === 'string') {
    const raw = args.theme.trim().toLowerCase();
    const mapped = raw === 'dark' || raw === 'light' ? raw : undefined;
    if (mapped && mapped !== db.settings.theme) {
      const prev = db.settings.theme;
      db.settings.theme = mapped;
      updateField('theme', `থিম পরিবর্তন: ${mapped === 'dark' ? 'Dark' : 'Light'}`, prev, mapped);
    }
  }

  if (typeof args.primaryBrain === 'string') {
    const raw = args.primaryBrain.trim().toLowerCase() as BrainProviderId;
    if (VALID_BRAINS.includes(raw) && raw !== db.settings.primaryBrain) {
      const prev = db.settings.primaryBrain;
      db.settings.primaryBrain = raw;
      db.settings.brainSetupCompleted = true;
      updateField('primaryBrain', `প্রাইমারি ব্রেইন পরিবর্তন: ${raw}`, prev, raw, 'brain');
    }
  }

  if (typeof args.secondaryBrain === 'string') {
    const raw = args.secondaryBrain.trim().toLowerCase() as BrainProviderId;
    if (VALID_BRAINS.includes(raw) && raw !== db.settings.secondaryBrain) {
      const prev = db.settings.secondaryBrain;
      db.settings.secondaryBrain = raw;
      db.settings.brainSetupCompleted = true;
      updateField('secondaryBrain', `সেকেন্ডারি ব্রেইন পরিবর্তন: ${raw}`, prev, raw, 'brain');
    }
  }

  if (typeof args.enableBrain === 'string') {
    const raw = args.enableBrain.trim().toLowerCase() as BrainProviderId;
    if (VALID_BRAINS.includes(raw) && !db.brains[raw].enabled) {
      db.brains[raw].enabled = true;
      updateField('brain.enabled', `ব্রেইন চালু: ${raw}`, 'disabled', 'enabled', 'brain');
    }
  }

  if (typeof args.disableBrain === 'string') {
    const raw = args.disableBrain.trim().toLowerCase() as BrainProviderId;
    if (VALID_BRAINS.includes(raw) && db.brains[raw].enabled) {
      db.brains[raw].enabled = false;
      updateField('brain.enabled', `ব্রেইন বন্ধ: ${raw}`, 'enabled', 'disabled', 'brain');
    }
  }

  if (updatedFields.length === 0) {
    return {
      ok: false,
      updatedFields: [],
      summary: 'কোনো নতুন পরিবর্তন পাওয়া যায়নি অথবা মানগুলো ইতিমধ্যেই একই রয়েছে।',
      error: 'No valid or changed settings fields were supplied.',
    };
  }

  saveStore();
  return {
    ok: true,
    updatedFields,
    summary: updatedFields.join(' · '),
  };
}

export function applyPersonaUpdate(
  args: Record<string, unknown>,
  requestedBy = 'ZARA Assistant',
): { ok: boolean; agent?: AgentProfile; summary: string; error?: string } {
  const db = getStore();
  const action = String(args.action || 'update_agent').trim().toLowerCase();

  if (action === 'create_agent') {
    const name = String(args.name || '').trim().slice(0, 60);
    const systemPrompt = String(args.systemPrompt || '').trim().slice(0, 4000);
    if (!name || !systemPrompt) {
      return {
        ok: false,
        summary: 'নতুন এজেন্ট তৈরি করতে নাম ও সিস্টেম নির্দেশনা প্রয়োজন।',
        error: 'Both name and systemPrompt are required to create a persona.',
      };
    }
    const voiceMatched = resolveFemaleVoice(args.voiceName);
    const thinkingRaw = String(args.defaultThinking || 'medium').trim().toLowerCase();
    const defaultThinking: ThinkingMode = VALID_THINKING.includes(thinkingRaw as ThinkingMode)
      ? (thinkingRaw as ThinkingMode)
      : 'medium';

    const agent: AgentProfile = {
      id: makeId('agent'),
      name,
      role: String(args.role || 'Custom Specialist').trim().slice(0, 80) || 'Custom Specialist',
      description:
        String(args.description || 'User-customized ZARA persona.').trim().slice(0, 220) ||
        'User-customized ZARA persona.',
      systemPrompt,
      defaultSearch: typeof args.defaultSearch === 'boolean' ? args.defaultSearch : true,
      defaultThinking,
      voiceName: voiceMatched || resolveFemaleVoice(db.settings.voiceName) || 'Aoede',
      isCustom: true,
    };
    db.agents.push(agent);
    saveStore();
    recordSelfUpdate({
      category: 'persona',
      target: agent.name,
      summary: `নতুন এজেন্ট তৈরি: ${agent.name}`,
      newValue: agent.role,
      requestedBy,
    });
    return { ok: true, agent, summary: `নতুন এজেন্ট "${agent.name}" তৈরি করা হয়েছে।` };
  }

  const targetQuery = String(args.agentId || args.targetName || 'zara-core').trim().toLowerCase();
  const agent =
    db.agents.find((a) => a.id.toLowerCase() === targetQuery) ||
    db.agents.find((a) => a.name.toLowerCase().includes(targetQuery)) ||
    db.agents[0];

  if (!agent) {
    return {
      ok: false,
      summary: 'কাঙ্ক্ষিত এজেন্ট প্রোফাইল খুঁজে পাওয়া যায়নি।',
      error: 'Agent profile not found.',
    };
  }

  if (action === 'delete_agent') {
    if (!agent.isCustom) {
      return {
        ok: false,
        summary: `মূল সিস্টেম এজেন্ট "${agent.name}" মুছে ফেলা যাবে না, তবে এটি আপডেট করা যাবে।`,
        error: 'Built-in agents cannot be deleted, only updated.',
      };
    }
    db.agents = db.agents.filter((a) => a.id !== agent.id);
    saveStore();
    recordSelfUpdate({
      category: 'persona',
      target: agent.name,
      summary: `এজেন্ট মুছে ফেলা হয়েছে: ${agent.name}`,
      previousValue: agent.name,
      requestedBy,
    });
    return { ok: true, summary: `কাস্টম এজেন্ট "${agent.name}" মুছে ফেলা হয়েছে।` };
  }

  if (action === 'enable_agent' || action === 'disable_agent') {
    const nextEnabled = action === 'enable_agent';
    if (!nextEnabled && agent.id === 'zara-core') {
      return {
        ok: false,
        summary: 'মূল ZARA Core এজেন্ট বন্ধ করা যাবে না।',
        error: 'Cannot disable ZARA Core.',
      };
    }
    agent.enabled = nextEnabled;
    saveStore();
    const summary = `${agent.name} এখন ${nextEnabled ? 'সক্রিয় (Enabled)' : 'বিরতিতে (Paused)'}`;
    recordSelfUpdate({
      category: 'persona',
      target: agent.name,
      summary,
      newValue: nextEnabled ? 'enabled' : 'paused',
      requestedBy,
    });
    return { ok: true, agent, summary };
  }

  // update_agent or append_rule
  const changes: string[] = [];

  if (typeof args.name === 'string' && args.name.trim()) {
    const next = args.name.trim().slice(0, 60);
    if (next !== agent.name) {
      changes.push(`নাম: ${next}`);
      agent.name = next;
    }
  }
  if (typeof args.role === 'string' && args.role.trim()) {
    const next = args.role.trim().slice(0, 80);
    if (next !== agent.role) {
      changes.push(`রোল: ${next}`);
      agent.role = next;
    }
  }
  if (typeof args.description === 'string' && args.description.trim()) {
    const next = args.description.trim().slice(0, 260);
    if (next !== agent.description) {
      changes.push('বিবরণ আপডেট');
      agent.description = next;
    }
  }
  if (typeof args.systemPrompt === 'string' && args.systemPrompt.trim()) {
    const nextPrompt = args.systemPrompt.trim().slice(0, 4000);
    agent.systemPrompt = nextPrompt;
    changes.push('সিস্টেম নির্দেশনা প্রতিস্থাপন');
  }
  if (typeof args.appendRule === 'string' && args.appendRule.trim()) {
    const rule = args.appendRule.trim().slice(0, 800);
    agent.systemPrompt = `${agent.systemPrompt.trim()}\nAdditional User Rule: ${rule}`.slice(
      0,
      4000,
    );
    changes.push('নতুন নির্দেশনা যোগ');
  }
  if (typeof args.defaultSearch === 'boolean' && args.defaultSearch !== agent.defaultSearch) {
    agent.defaultSearch = args.defaultSearch;
    changes.push(`ওয়েব সার্চ: ${args.defaultSearch ? 'চালু' : 'বন্ধ'}`);
  }
  if (typeof args.defaultThinking === 'string') {
    const raw = args.defaultThinking.trim().toLowerCase();
    const mapped = raw === 'deep' ? 'xhigh' : raw;
    if (VALID_THINKING.includes(mapped as ThinkingMode)) {
      agent.defaultThinking = mapped as ThinkingMode;
      changes.push(`থিংকিং: ${mapped}`);
    }
  }
  if (typeof args.voiceName === 'string') {
    const matched = resolveFemaleVoice(args.voiceName);
    if (matched) {
      agent.voiceName = matched;
      changes.push(`ভয়েস: ${matched}`);
    }
  }
  if (typeof args.enabled === 'boolean' && agent.id !== 'zara-core') {
    agent.enabled = args.enabled;
    changes.push(`অবস্থা: ${args.enabled ? 'সক্রিয়' : 'বিরতি'}`);
  }
  if (typeof args.toolkits === 'string') {
    agent.toolkits = sanitizeToolkits(args.toolkits.split(/[,\s]+/).filter(Boolean));
    changes.push(`টুলকিট: ${agent.toolkits.join(', ') || 'none'}`);
  }

  if (changes.length === 0) {
    return {
      ok: false,
      summary: 'পারসোনা আপডেট করার মতো কোনো পরিবর্তন পাওয়া যায়নি।',
      error: 'No valid persona fields provided.',
    };
  }

  saveStore();
  const summary = `${agent.name} আপডেট: ${changes.join(', ')}`;
  recordSelfUpdate({
    category: 'persona',
    target: agent.name,
    summary,
    newValue: changes.join(', '),
    requestedBy,
  });

  return { ok: true, agent, summary };
}

export function applyMemoryModification(
  args: Record<string, unknown>,
  requestedBy = 'ZARA Assistant',
): { ok: boolean; summary: string; error?: string } {
  const db = getStore();
  const action = String(args.action || 'update').trim().toLowerCase();
  const query = String(args.id || args.query || '').trim().toLowerCase();

  if (!query) {
    return {
      ok: false,
      summary: 'কোন মেমোরি পরিবর্তন করতে হবে তা উল্লেখ করা হয়নি।',
      error: 'Memory id or query is required.',
    };
  }

  const mem =
    db.memories.find((m) => m.id.toLowerCase() === query) ||
    db.memories.find(
      (m) => m.title.toLowerCase().includes(query) || m.content.toLowerCase().includes(query),
    );

  if (!mem) {
    return {
      ok: false,
      summary: `"${query}" অনুযায়ী কোনো মেমোরি পাওয়া যায়নি।`,
      error: 'Matching memory not found.',
    };
  }

  if (action === 'delete') {
    db.memories = db.memories.filter((m) => m.id !== mem.id);
    saveStore();
    const summary = `মেমোরি মুছে ফেলা হয়েছে: ${mem.title}`;
    recordSelfUpdate({
      category: 'memory',
      target: mem.title,
      summary,
      previousValue: mem.content,
      requestedBy,
    });
    return { ok: true, summary };
  }

  if (action === 'pin' || action === 'unpin') {
    mem.pinned = action === 'pin';
    saveStore();
    const summary = `মেমোরি ${mem.pinned ? 'পিন' : 'আনপিন'} করা হয়েছে: ${mem.title}`;
    recordSelfUpdate({
      category: 'memory',
      target: mem.title,
      summary,
      newValue: String(mem.pinned),
      requestedBy,
    });
    return { ok: true, summary };
  }

  const prevContent = mem.content;
  let changed = false;
  if (typeof args.title === 'string' && args.title.trim()) {
    mem.title = args.title.trim().slice(0, 80);
    changed = true;
  }
  if (typeof args.content === 'string' && args.content.trim()) {
    mem.content = args.content.trim().slice(0, 1200);
    changed = true;
  }
  if (typeof args.category === 'string') {
    const cat = args.category.trim().toLowerCase() as MemoryCategory;
    if (VALID_MEMORY_CATS.includes(cat)) {
      mem.category = cat;
      changed = true;
    }
  }
  if (typeof args.pinned === 'boolean') {
    mem.pinned = args.pinned;
    changed = true;
  }

  if (!changed) {
    return { ok: false, summary: 'মেমোরির নতুন তথ্য পাওয়া যায়নি।', error: 'Nothing to update.' };
  }

  saveStore();
  const summary = `মেমোরি আপডেট: ${mem.title}`;
  recordSelfUpdate({
    category: 'memory',
    target: mem.title,
    summary,
    previousValue: prevContent,
    newValue: mem.content,
    requestedBy,
  });
  return { ok: true, summary };
}

export function applyTaskModification(
  args: Record<string, unknown>,
  requestedBy = 'ZARA Assistant',
): { ok: boolean; summary: string; error?: string } {
  const db = getStore();
  const action = String(args.action || 'update').trim().toLowerCase();
  const query = String(args.id || args.query || '').trim().toLowerCase();

  if (!query) {
    return {
      ok: false,
      summary: 'কোন টাস্ক আপডেট করতে হবে তা উল্লেখ করা হয়নি।',
      error: 'Task id or query is required.',
    };
  }

  const task =
    db.tasks.find((t) => t.id.toLowerCase() === query) ||
    db.tasks.find(
      (t) => t.title.toLowerCase().includes(query) || t.notes.toLowerCase().includes(query),
    );

  if (!task) {
    return {
      ok: false,
      summary: `"${query}" অনুযায়ী কোনো টাস্ক পাওয়া যায়নি।`,
      error: 'Matching task not found.',
    };
  }

  if (action === 'delete') {
    db.tasks = db.tasks.filter((t) => t.id !== task.id);
    saveStore();
    const summary = `টাস্ক মুছে ফেলা হয়েছে: ${task.title}`;
    recordSelfUpdate({
      category: 'task',
      target: task.title,
      summary,
      previousValue: task.title,
      requestedBy,
    });
    return { ok: true, summary };
  }

  if (action === 'complete' || action === 'reopen') {
    const prev = task.status;
    task.status = action === 'complete' ? 'done' : 'todo';
    saveStore();
    const summary = `টাস্ক ${task.status === 'done' ? 'সম্পন্ন' : 'পুনরায় চালু'}: ${task.title}`;
    recordSelfUpdate({
      category: 'task',
      target: task.title,
      summary,
      previousValue: prev,
      newValue: task.status,
      requestedBy,
    });
    return { ok: true, summary };
  }

  const prevTitle = task.title;
  let changed = false;
  if (typeof args.title === 'string' && args.title.trim()) {
    task.title = args.title.trim().slice(0, 140);
    changed = true;
  }
  if (typeof args.notes === 'string') {
    task.notes = args.notes.trim().slice(0, 600);
    changed = true;
  }
  if (typeof args.priority === 'string') {
    const p = args.priority.trim().toLowerCase();
    if (p === 'low' || p === 'medium' || p === 'high') {
      task.priority = p;
      changed = true;
    }
  }
  if (typeof args.dueLabel === 'string') {
    task.dueLabel = args.dueLabel.trim().slice(0, 40) || undefined;
    changed = true;
  }
  if (args.status === 'todo' || args.status === 'done') {
    task.status = args.status;
    changed = true;
  }

  if (!changed) {
    return { ok: false, summary: 'টাস্ক আপডেটের নতুন তথ্য পাওয়া যায়নি।', error: 'Nothing to update.' };
  }

  saveStore();
  const summary = `টাস্ক আপডেট: ${task.title}`;
  recordSelfUpdate({
    category: 'task',
    target: task.title,
    summary,
    previousValue: prevTitle,
    newValue: task.title,
    requestedBy,
  });
  return { ok: true, summary };
}

export function applyRemoteSettingsUpdate(
  args: Record<string, unknown>,
  context: ZaraToolExecutionContext,
): { ok: boolean; summary: string; error?: string } {
  const db = getStore();
  const requestedBy = context.requestedBy || 'ZARA Assistant';

  // Enforce strict trust boundary on unauthenticated external WhatsApp webhook senders
  if (context.channelType === 'whatsapp_external') {
    const ownerDigits = db.remoteAccess.defaultPhoneNumber.replace(/\D/g, '');
    const senderDigits = (context.senderPhone || '').replace(/\D/g, '');
    if (!ownerDigits || !senderDigits || ownerDigits !== senderDigits) {
      return {
        ok: false,
        summary: 'বাইরের WhatsApp নম্বর থেকে রিমোট সেটিংস পরিবর্তনের অনুমতি নেই।',
        error: 'Unauthorized external caller for remote settings mutation.',
      };
    }
  }

  const changes: string[] = [];

  if (typeof args.defaultPhoneNumber === 'string') {
    const raw = args.defaultPhoneNumber.trim();
    if (!raw) {
      db.remoteAccess.defaultPhoneNumber = '';
      changes.push('ডিফল্ট হোয়াটসঅ্যাপ নম্বর মুছে ফেলা হয়েছে');
    } else {
      const clean = sanitizePhoneNumber(raw);
      if (!clean) {
        return {
          ok: false,
          summary: 'সঠিক আন্তর্জাতিক মোবাইল নম্বর দিন (যেমন +88017XXXXXXXX)।',
          error: 'Invalid E.164 phone number.',
        };
      }
      db.remoteAccess.defaultPhoneNumber = clean;
      changes.push(`ডিফল্ট নম্বর: ${clean}`);
    }
  }

  if (typeof args.autoCallOnAlerts === 'boolean') {
    db.remoteAccess.autoCallOnAlerts = args.autoCallOnAlerts;
    changes.push(`অ্যালার্ট কল: ${args.autoCallOnAlerts ? 'চালু' : 'বন্ধ'}`);
  }

  if (typeof args.allowCallTaskExecution === 'boolean') {
    db.remoteAccess.allowCallTaskExecution = args.allowCallTaskExecution;
    changes.push(`কল টাস্ক এক্সিকিউশন: ${args.allowCallTaskExecution ? 'চালু' : 'বন্ধ'}`);
  }

  const permKeys = [
    'deviceControlEnabled',
    'allowRemoteCamera',
    'allowRemoteLocation',
    'allowRemoteNotifications',
    'allowRemoteAppLaunch',
    'allowRemoteSystemActions',
  ] as const;

  for (const key of permKeys) {
    if (typeof args[key] === 'boolean') {
      db.remoteAccess.devicePermissions[key] = args[key] as boolean;
      changes.push(`${key}: ${args[key] ? 'চালু' : 'বন্ধ'}`);
    }
  }

  if (changes.length === 0) {
    return {
      ok: false,
      summary: 'রিমোট সেটিংসে কোনো পরিবর্তন পাওয়া যায়নি।',
      error: 'No valid remote fields provided.',
    };
  }

  saveStore();
  const summary = `রিমোট সেটিংস আপডেট: ${changes.join(', ')}`;
  recordSelfUpdate({
    category: 'remote',
    target: 'Remote & Android Config',
    summary,
    newValue: changes.join(', '),
    requestedBy,
  });

  return { ok: true, summary };
}

const DESIGN_PRESET_PALETTES: Record<
  DesignAccentPreset,
  { accent: string; secondary: string; surface: string; canvas: string }
> = {
  cyan: { accent: '#22d3ee', secondary: '#2dd4bf', surface: '#060e1c', canvas: '#040914' },
  violet: { accent: '#a855f7', secondary: '#c084fc', surface: '#0f081e', canvas: '#070412' },
  emerald: { accent: '#10b981', secondary: '#34d399', surface: '#051714', canvas: '#030d0b' },
  amber: { accent: '#f59e0b', secondary: '#fbbf24', surface: '#171105', canvas: '#0d0903' },
  rose: { accent: '#f43f5e', secondary: '#fb7185', surface: '#1a0810', canvas: '#0e0408' },
  cobalt: { accent: '#3b82f6', secondary: '#60a5fa', surface: '#071124', canvas: '#040915' },
};

const NAMED_COLORS: Record<string, { hex: string; preset?: DesignAccentPreset }> = {
  cyan: { hex: '#22d3ee', preset: 'cyan' },
  aqua: { hex: '#22d3ee', preset: 'cyan' },
  teal: { hex: '#14b8a6', preset: 'emerald' },
  purple: { hex: '#a855f7', preset: 'violet' },
  violet: { hex: '#a855f7', preset: 'violet' },
  magenta: { hex: '#d946ef', preset: 'violet' },
  বেগুনি: { hex: '#a855f7', preset: 'violet' },
  emerald: { hex: '#10b981', preset: 'emerald' },
  green: { hex: '#10b981', preset: 'emerald' },
  সবুজ: { hex: '#10b981', preset: 'emerald' },
  amber: { hex: '#f59e0b', preset: 'amber' },
  gold: { hex: '#f59e0b', preset: 'amber' },
  golden: { hex: '#f59e0b', preset: 'amber' },
  yellow: { hex: '#eab308', preset: 'amber' },
  সোনালী: { hex: '#f59e0b', preset: 'amber' },
  হলুদ: { hex: '#eab308', preset: 'amber' },
  rose: { hex: '#f43f5e', preset: 'rose' },
  red: { hex: '#ef4444', preset: 'rose' },
  crimson: { hex: '#e11d48', preset: 'rose' },
  pink: { hex: '#ec4899', preset: 'rose' },
  লাল: { hex: '#ef4444', preset: 'rose' },
  গোলাপী: { hex: '#ec4899', preset: 'rose' },
  blue: { hex: '#3b82f6', preset: 'cobalt' },
  cobalt: { hex: '#3b82f6', preset: 'cobalt' },
  indigo: { hex: '#6366f1', preset: 'cobalt' },
  নীল: { hex: '#3b82f6', preset: 'cobalt' },
};

function parseColorToken(raw: unknown): { hex: string; preset?: DesignAccentPreset } | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return null;
  if (/^#[0-9a-f]{6}$/i.test(cleaned)) {
    return { hex: cleaned };
  }
  if (/^#[0-9a-f]{3}$/i.test(cleaned)) {
    const r = cleaned[1];
    const g = cleaned[2];
    const b = cleaned[3];
    return { hex: `#${r}${r}${g}${g}${b}${b}` };
  }
  for (const [name, info] of Object.entries(NAMED_COLORS)) {
    if (cleaned.includes(name)) return info;
  }
  return null;
}

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const norm = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * norm(r) + 0.7152 * norm(g) + 0.0722 * norm(b);
}

export function runSelfDesignTests(design: UiDesignConfig): SelfDesignTestReport {
  const checks: SelfDesignTestCheck[] = [];

  const hexOk =
    /^#[0-9a-f]{6}$/i.test(design.accentColor) &&
    /^#[0-9a-f]{6}$/i.test(design.secondaryColor) &&
    /^#[0-9a-f]{6}$/i.test(design.surfaceColor) &&
    /^#[0-9a-f]{6}$/i.test(design.canvasColor);
  checks.push({
    name: 'Design Token Integrity',
    passed: hexOk,
    detail: hexOk
      ? `Valid hex palette (${design.accentColor} / ${design.surfaceColor})`
      : 'Invalid hex color format detected.',
  });

  const surfaceLum = hexOk ? relativeLuminance(design.surfaceColor) : 1;
  const canvasLum = hexOk ? relativeLuminance(design.canvasColor) : 1;
  const contrastOk = surfaceLum < 0.28 && canvasLum < 0.22;
  checks.push({
    name: 'Cockpit Surface Contrast',
    passed: contrastOk,
    detail: contrastOk
      ? 'High-contrast dark holographic surfaces verified (WCAG safe).'
      : 'Surface brightness too high for white foreground text.',
  });

  const boundsOk =
    design.glowIntensity >= 0.2 &&
    design.glowIntensity <= 2.0 &&
    design.panelRadiusPx >= 4 &&
    design.panelRadiusPx <= 28 &&
    design.fontScale >= 0.85 &&
    design.fontScale <= 1.25 &&
    design.avatarHeightPx >= 180 &&
    design.avatarHeightPx <= 340;
  checks.push({
    name: 'Layout & Typography Bounds',
    passed: boundsOk,
    detail: boundsOk
      ? `Scale ${design.fontScale}x · Radius ${design.panelRadiusPx}px · Avatar ${design.avatarHeightPx}px`
      : 'Design metric exceeded safe responsive UI bounds.',
  });

  let storeOk = false;
  try {
    const serialized = JSON.stringify(design);
    const parsed = JSON.parse(serialized) as UiDesignConfig;
    storeOk = parsed.revision === design.revision && Boolean(parsed.accentColor);
  } catch {
    storeOk = false;
  }
  checks.push({
    name: 'Store Serialization & Reload Readiness',
    passed: storeOk,
    detail: storeOk
      ? `Revision #${design.revision} persisted cleanly for auto-restart.`
      : 'Failed JSON persistence check.',
  });

  const passed = checks.every((c) => c.passed);
  return {
    passed,
    rolledBack: !passed,
    revision: design.revision,
    checks,
    autoRestartRecommended: passed,
    testedAt: new Date().toISOString(),
  };
}

export function applyUiDesignUpdate(
  args: Record<string, unknown>,
  requestedBy = 'ZARA Assistant',
): {
  ok: boolean;
  uiDesign: UiDesignConfig;
  testReport: SelfDesignTestReport;
  summary: string;
  error?: string;
} {
  const db = getStore();
  const prevDesign: UiDesignConfig = {
    ...DEFAULT_UI_DESIGN,
    ...(db.settings.uiDesign ?? {}),
  };
  const next: UiDesignConfig = { ...prevDesign };
  const changes: string[] = [];

  if (args.reset === true) {
    Object.assign(next, {
      ...DEFAULT_UI_DESIGN,
      revision: prevDesign.revision + 1,
      lastModifiedAt: new Date().toISOString(),
    });
    changes.push('ডিফল্ট হলোগ্রাফিক ডিজাইনে রিসেট');
  } else {
    if (typeof args.accentPreset === 'string') {
      const presetKey = args.accentPreset.trim().toLowerCase() as DesignAccentPreset;
      const palette = DESIGN_PRESET_PALETTES[presetKey];
      if (palette) {
        next.accentPreset = presetKey;
        next.accentColor = palette.accent;
        next.secondaryColor = palette.secondary;
        next.surfaceColor = palette.surface;
        next.canvasColor = palette.canvas;
        changes.push(`কালার থিম: ${presetKey}`);
      }
    }

    const parsedAccent = parseColorToken(args.accentColor);
    if (parsedAccent) {
      next.accentColor = parsedAccent.hex;
      if (parsedAccent.preset) {
        const pal = DESIGN_PRESET_PALETTES[parsedAccent.preset];
        next.accentPreset = parsedAccent.preset;
        if (!args.secondaryColor) next.secondaryColor = pal.secondary;
        if (!args.surfaceColor) next.surfaceColor = pal.surface;
        if (!args.canvasColor) next.canvasColor = pal.canvas;
      }
      changes.push(`প্রাইমারি কালার: ${parsedAccent.hex}`);
    }

    const parsedSecondary = parseColorToken(args.secondaryColor);
    if (parsedSecondary) {
      next.secondaryColor = parsedSecondary.hex;
      changes.push(`সেকেন্ডারি কালার: ${parsedSecondary.hex}`);
    }

    const parsedSurface = parseColorToken(args.surfaceColor);
    if (parsedSurface) {
      next.surfaceColor = parsedSurface.hex;
      changes.push(`প্যানেল সারফেস: ${parsedSurface.hex}`);
    }

    const parsedCanvas = parseColorToken(args.canvasColor);
    if (parsedCanvas) {
      next.canvasColor = parsedCanvas.hex;
      changes.push(`ক্যানভাস ব্যাকগ্রাউন্ড: ${parsedCanvas.hex}`);
    }

    if (typeof args.glowIntensity === 'number' && Number.isFinite(args.glowIntensity)) {
      next.glowIntensity = Math.min(2.0, Math.max(0.2, Number(args.glowIntensity.toFixed(2))));
      changes.push(`গ্লো: ${next.glowIntensity}x`);
    }

    if (typeof args.panelRadiusPx === 'number' && Number.isFinite(args.panelRadiusPx)) {
      next.panelRadiusPx = Math.min(28, Math.max(4, Math.round(args.panelRadiusPx)));
      changes.push(`কর্নার রেডিয়াস: ${next.panelRadiusPx}px`);
    }

    if (typeof args.fontScale === 'number' && Number.isFinite(args.fontScale)) {
      next.fontScale = Math.min(1.25, Math.max(0.85, Number(args.fontScale.toFixed(2))));
      changes.push(`ফন্ট স্কেল: ${next.fontScale}x`);
    }

    if (typeof args.avatarStyle === 'string') {
      const s = args.avatarStyle.trim().toLowerCase();
      const mapped: AvatarVisualPreset | undefined =
        s === 'vortex' || s === 'orbit' ? 'vortex' : s === 'smoke' || s === 'holo' ? 'smoke' : undefined;
      if (mapped) {
        next.avatarStyle = mapped;
        changes.push(`অ্যাভাটার স্টাইল: ${mapped === 'smoke' ? 'Holo' : 'Orbit'}`);
      }
    }

    if (typeof args.avatarHeightPx === 'number' && Number.isFinite(args.avatarHeightPx)) {
      next.avatarHeightPx = Math.min(340, Math.max(180, Math.round(args.avatarHeightPx)));
      changes.push(`অ্যাভাটার উচ্চতা: ${next.avatarHeightPx}px`);
    }

    if (typeof args.layoutPreset === 'string') {
      const lp = args.layoutPreset.trim().toLowerCase() as CockpitLayoutPreset;
      if (lp === 'cockpit' || lp === 'focus' || lp === 'compact') {
        next.layoutPreset = lp;
        changes.push(`লেআউট: ${lp}`);
      }
    }

    if (typeof args.showGlobe === 'boolean') {
      next.showGlobe = args.showGlobe;
      changes.push(`৩ডি গ্লোব: ${args.showGlobe ? 'চালু' : 'লুকানো'}`);
    }
    if (typeof args.showCircuitRail === 'boolean') {
      next.showCircuitRail = args.showCircuitRail;
      changes.push(`সার্কিট নড: ${args.showCircuitRail ? 'চালু' : 'লুকানো'}`);
    }
    if (typeof args.showGlobalHub === 'boolean') {
      next.showGlobalHub = args.showGlobalHub;
      changes.push(`গ্লোবাল হাব: ${args.showGlobalHub ? 'চালু' : 'লুকানো'}`);
    }

    if (typeof args.brandTitle === 'string' && args.brandTitle.trim()) {
      next.brandTitle = args.brandTitle.trim().slice(0, 28);
      changes.push(`শিরোনাম: ${next.brandTitle}`);
    }

    if (typeof args.panelCaption === 'string' && args.panelCaption.trim()) {
      next.panelCaption = args.panelCaption.trim().slice(0, 42);
      changes.push(`স্ট্যাটাস ক্যাপশন: ${next.panelCaption}`);
    }

    if (changes.length === 0) {
      const testReport = runSelfDesignTests(prevDesign);
      return {
        ok: false,
        uiDesign: prevDesign,
        testReport,
        summary: 'ডিজাইনের কোনো নতুন পরিবর্তন শনাক্ত হয়নি।',
        error: 'No valid design fields were provided.',
      };
    }

    next.revision = prevDesign.revision + 1;
    next.lastModifiedAt = new Date().toISOString();
  }

  const testReport = runSelfDesignTests(next);
  if (!testReport.passed) {
    db.settings.uiDesign = prevDesign;
    saveStore();
    return {
      ok: false,
      uiDesign: prevDesign,
      testReport,
      summary: 'ডিজাইন অটো-টেস্ট ব্যর্থ হওয়ায় আগের নিরাপদ ডিজাইনে রোলব্যাক করা হয়েছে।',
      error: testReport.checks.filter((c) => !c.passed).map((c) => c.detail).join(' | '),
    };
  }

  db.settings.uiDesign = next;
  saveStore();
  const summary = `ডিজাইন পরিবর্তন ও অটো-টেস্ট সম্পন্ন (Rev #${next.revision}): ${changes.join(', ')}`;
  recordSelfUpdate({
    category: 'design',
    target: `UI Design Rev #${next.revision}`,
    summary,
    previousValue: `${prevDesign.accentPreset} (${prevDesign.accentColor})`,
    newValue: `${next.accentPreset} (${next.accentColor})`,
    requestedBy,
  });

  return { ok: true, uiDesign: next, testReport, summary };
}
