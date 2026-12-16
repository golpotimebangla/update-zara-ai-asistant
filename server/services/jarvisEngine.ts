import os from 'os';
import type { Response } from 'express';
import { getStore, makeId, saveStore } from '../store.js';
import { completeTextWithFailover } from './brainManager.js';
import { getCompanionPresenceState } from './companionPresence.js';
import { getDhakaTimeSnapshot } from './dhakaWeather.js';
import { getActiveForegroundWindowInfo } from './pcControl.js';
import { broadcastRemoteEvent } from './remoteHub.js';
import type {
  JarvisAutonomyConfig,
  JarvisLiveEvent,
  JarvisMission,
  JarvisMissionStep,
  JarvisProactivityLevel,
  JarvisRoutine,
  JarvisSystemTelemetry,
  ToolActionLog,
} from '../../src/types.js';

const sseClients = new Set<Response>();
let engineStarted = false;
let telemetryTimer: NodeJS.Timeout | null = null;
let schedulerTimer: NodeJS.Timeout | null = null;
let heartbeatTimer: NodeJS.Timeout | null = null;

let lastUserActivityMs = Date.now();
let lastProactivePulseMs = 0;
let lastHighRamAlertMs = 0;
let proactiveInFlight = false;
const announcedAppsCooldown = new Map<string, number>();
let lastForegroundSignature = '';

let prevCpuSnapshot = sampleRawCpuTimes();

let currentTelemetry: JarvisSystemTelemetry = {
  cpuLoadPct: 0,
  ramUsedPct: Math.round(((os.totalmem() - os.freemem()) / Math.max(1, os.totalmem())) * 100),
  freeRamGb: Number((os.freemem() / (1024 ** 3)).toFixed(2)),
  totalRamGb: Number((os.totalmem() / (1024 ** 3)).toFixed(2)),
  uptimeMinutes: Math.round(os.uptime() / 60),
  isWindows: process.platform === 'win32',
  sampledAt: new Date().toISOString(),
};

function sampleRawCpuTimes(): { idle: number; total: number } {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total +=
      cpu.times.user +
      cpu.times.nice +
      cpu.times.sys +
      cpu.times.idle +
      cpu.times.irq;
  }
  return { idle, total };
}

function sanitizeText(raw: string): string {
  return raw.replace(/নমস্কার/g, 'স্বাগতম').trim();
}

function writeSse(res: Response, event: string, data: unknown): boolean {
  try {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    return true;
  } catch {
    sseClients.delete(res);
    return false;
  }
}

function pushToAllStreams(eventName: string, wsType: string, payload: Record<string, unknown>): void {
  for (const client of sseClients) {
    writeSse(client, eventName, payload);
  }
  broadcastRemoteEvent(wsType, payload);
}

export function recordUserActivity(): void {
  lastUserActivityMs = Date.now();
}

export function getJarvisStateSnapshot() {
  const db = getStore();
  return {
    autonomy: db.jarvis.autonomy,
    missions: db.jarvis.missions.slice(0, 30),
    routines: db.jarvis.routines,
    events: db.jarvis.events.slice(0, 40),
    telemetry: currentTelemetry,
  };
}

export function subscribeJarvisStream(res: Response): void {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  sseClients.add(res);
  writeSse(res, 'snapshot', getJarvisStateSnapshot());
  res.on('close', () => {
    sseClients.delete(res);
  });
}

export function broadcastLiveToolActivity(payload: {
  phase: 'start' | 'progress' | 'done';
  name: string;
  stage: string;
  detail: string;
  progressPct?: number;
  speakHint?: string;
  source?: string;
}): void {
  pushToAllStreams('tool_live', 'jarvis:tool_live', {
    ...payload,
    timestamp: new Date().toISOString(),
  });
}

export function emitJarvisEvent(input: {
  kind: JarvisLiveEvent['kind'];
  title: string;
  message: string;
  speakText?: string;
  shouldSpeak: boolean;
  missionId?: string;
}): JarvisLiveEvent {
  const db = getStore();
  const cleanMsg = sanitizeText(input.message);
  const cleanSpeak = input.speakText ? sanitizeText(input.speakText) : cleanMsg;
  const event: JarvisLiveEvent = {
    id: makeId('jevt'),
    kind: input.kind,
    title: sanitizeText(input.title).slice(0, 100),
    message: cleanMsg.slice(0, 400),
    speakText: cleanSpeak.slice(0, 320),
    shouldSpeak: input.shouldSpeak && db.jarvis.autonomy.proactivityLevel !== 'quiet',
    missionId: input.missionId,
    createdAt: new Date().toISOString(),
  };
  db.jarvis.events.unshift(event);
  if (db.jarvis.events.length > 60) {
    db.jarvis.events = db.jarvis.events.slice(0, 60);
  }
  saveStore();
  pushToAllStreams('jarvis_event', 'jarvis:event', { event });
  return event;
}

export function updateJarvisAutonomyConfig(
  patch: Partial<JarvisAutonomyConfig>,
): JarvisAutonomyConfig {
  const db = getStore();
  const cur = db.jarvis.autonomy;
  const validLevels: JarvisProactivityLevel[] = ['quiet', 'balanced', 'jarvis_full'];
  const next: JarvisAutonomyConfig = {
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : cur.enabled,
    proactivityLevel:
      patch.proactivityLevel && validLevels.includes(patch.proactivityLevel)
        ? patch.proactivityLevel
        : cur.proactivityLevel,
    liveVoiceUpdates:
      typeof patch.liveVoiceUpdates === 'boolean'
        ? patch.liveVoiceUpdates
        : cur.liveVoiceUpdates,
    proactiveCheckInMinutes:
      typeof patch.proactiveCheckInMinutes === 'number' &&
      Number.isFinite(patch.proactiveCheckInMinutes)
        ? Math.min(60, Math.max(2, Math.round(patch.proactiveCheckInMinutes)))
        : cur.proactiveCheckInMinutes,
    systemMonitorEnabled:
      typeof patch.systemMonitorEnabled === 'boolean'
        ? patch.systemMonitorEnabled
        : cur.systemMonitorEnabled,
    autoExecuteTasks:
      typeof patch.autoExecuteTasks === 'boolean'
        ? patch.autoExecuteTasks
        : cur.autoExecuteTasks,
    announceForegroundAppChanges:
      typeof patch.announceForegroundAppChanges === 'boolean'
        ? patch.announceForegroundAppChanges
        : cur.announceForegroundAppChanges,
  };
  db.jarvis.autonomy = next;
  saveStore();
  pushToAllStreams('autonomy', 'jarvis:autonomy', { autonomy: next });
  return next;
}

function broadcastMission(mission: JarvisMission): void {
  const db = getStore();
  const idx = db.jarvis.missions.findIndex((m) => m.id === mission.id);
  if (idx >= 0) {
    db.jarvis.missions[idx] = mission;
  } else {
    db.jarvis.missions.unshift(mission);
  }
  if (db.jarvis.missions.length > 30) {
    db.jarvis.missions = db.jarvis.missions.slice(0, 30);
  }
  saveStore();
  pushToAllStreams('mission', 'jarvis:mission', {
    mission,
    missions: db.jarvis.missions.slice(0, 30),
  });
}

function broadcastRoutines(): void {
  const db = getStore();
  pushToAllStreams('routines', 'jarvis:routines', {
    routines: db.jarvis.routines,
  });
}

async function planMissionSteps(goal: string, isBn: boolean): Promise<string[]> {
  const fallback = isBn
    ? ['প্রয়োজনীয় তথ্য ও অবস্থা যাচাই', 'মূল অটোমেশন ও টুল পরিচালনা', 'চূড়ান্ত যাচাই ও ফলাফল রিপোর্ট']
    : ['Assess requirements & context', 'Execute automated steps & tools', 'Verify outcome & summarize'];

  try {
    const out = await completeTextWithFailover({
      systemInstruction:
        'You break an automation goal into 2 to 4 short concrete action step titles. Return ONLY valid JSON array of strings, nothing else.',
      userPrompt: `Goal: "${goal}"\nLanguage: ${isBn ? 'Bengali' : 'English'}\nReturn JSON array of 2-4 concise step titles.`,
    });
    const cleaned = out.text
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/```$/i, '')
      .trim();
    const start = cleaned.indexOf('[');
    const end = cleaned.lastIndexOf(']');
    if (start >= 0 && end > start) {
      const parsed = JSON.parse(cleaned.slice(start, end + 1)) as unknown;
      if (Array.isArray(parsed)) {
        const titles = parsed
          .map((item) => sanitizeText(String(item || '')).slice(0, 90))
          .filter(Boolean)
          .slice(0, 4);
        if (titles.length >= 2) return titles;
      }
    }
  } catch {
    // Use fallback steps when planner fails or no brain is configured
  }
  return fallback;
}

async function runMissionWorker(missionId: string, threadId?: string): Promise<void> {
  const db = getStore();
  const findMission = () => db.jarvis.missions.find((m) => m.id === missionId);
  let mission = findMission();
  if (!mission) return;

  const isBn = db.settings.languageMode !== 'en';
  const nowIso = () => new Date().toISOString();

  mission.status = 'running';
  mission.progressPct = 10;
  mission.currentStepLabel = isBn
    ? 'মিশনের ধাপগুলো সাজানো হচ্ছে...'
    : 'Planning mission workflow...';
  mission.updatedAt = nowIso();
  broadcastMission(mission);

  try {
    const stepTitles = await planMissionSteps(mission.goal, isBn);
    const steps: JarvisMissionStep[] = stepTitles.map((title, idx) => ({
      id: `${missionId}-s${idx + 1}`,
      title,
      status: idx === 0 ? 'running' : 'pending',
      startedAt: idx === 0 ? nowIso() : undefined,
    }));
    mission.steps = steps;
    mission.progressPct = 22;
    mission.currentStepLabel = steps[0]?.title || mission.currentStepLabel;
    mission.updatedAt = nowIso();
    broadcastMission(mission);

    emitJarvisEvent({
      kind: 'mission_progress',
      title: mission.title,
      message: isBn
        ? `মিশন ধাপ শুরু: ${mission.currentStepLabel}`
        : `Executing step: ${mission.currentStepLabel}`,
      shouldSpeak: false,
      missionId: mission.id,
    });

    const { executeZaraTurnWithTools } = await import('./zaraExecutor.js');
    let activeStepIdx = 0;
    const collectedLogs: ToolActionLog[] = [];
    let lastProgressSpeakMs = 0;

    const advanceStep = (detail: string, pctOverride?: number) => {
      const m = findMission();
      if (!m || m.status === 'cancelled') return;
      if (m.steps[activeStepIdx]) {
        m.steps[activeStepIdx].detail = detail.slice(0, 160);
      }
      if (typeof pctOverride === 'number') {
        m.progressPct = Math.max(m.progressPct, Math.min(92, pctOverride));
      } else {
        m.progressPct = Math.min(90, m.progressPct + 8);
      }
      m.currentStepLabel = detail.slice(0, 90);
      m.updatedAt = nowIso();
      broadcastMission(m);
    };

    const missionPrompt = [
      `[AUTONOMOUS JARVIS MISSION: ${mission.title}]`,
      `Goal: ${mission.goal}`,
      `Planned Steps:`,
      ...stepTitles.map((t, i) => `${i + 1}. ${t}`),
      ``,
      `Execute this goal autonomously from start to finish using your real tools (pc_*, create_task, save_memory, delegate_to_agent, web search, etc.).`,
      `Verify outcomes truthfully and provide a concise ${isBn ? 'Bengali' : 'English'} completion summary suitable to speak aloud.`,
    ].join('\n');

    const turnResult = await executeZaraTurnWithTools({
      content: missionPrompt,
      threadId,
      channelType: 'autonomous',
      channelNote: `Jarvis Mission (${mission.title})`,
      onToolStart: (toolName, detail) => {
        const m = findMission();
        if (!m || m.status === 'cancelled') return;
        const label = detail || toolName;
        advanceStep(label);
        broadcastLiveToolActivity({
          phase: 'start',
          name: toolName,
          stage: `Mission · ${toolName}`,
          detail: label,
          progressPct: m.progressPct,
          source: 'autonomous',
        });
      },
      onToolProgress: (toolName, ev) => {
        const m = findMission();
        if (!m || m.status === 'cancelled') return;
        const pct =
          typeof ev.progressPct === 'number'
            ? Math.round(25 + (ev.progressPct / 100) * 65)
            : undefined;
        advanceStep(`${ev.stage}: ${ev.detail}`, pct);
        broadcastLiveToolActivity({
          phase: 'progress',
          name: toolName,
          stage: ev.stage,
          detail: ev.detail,
          progressPct: pct,
          speakHint: ev.speakHint,
          source: 'autonomous',
        });
        if (
          ev.speakHint &&
          db.jarvis.autonomy.liveVoiceUpdates &&
          Date.now() - lastProgressSpeakMs >= 18_000
        ) {
          lastProgressSpeakMs = Date.now();
          emitJarvisEvent({
            kind: 'mission_progress',
            title: m.title,
            message: ev.detail,
            speakText: ev.speakHint,
            shouldSpeak: true,
            missionId: m.id,
          });
        }
      },
      onToolDone: (log) => {
        collectedLogs.push(log);
        const m = findMission();
        if (!m || m.status === 'cancelled') return;
        if (m.steps[activeStepIdx]) {
          m.steps[activeStepIdx].status = 'completed';
          m.steps[activeStepIdx].detail = log.summary;
          m.steps[activeStepIdx].completedAt = nowIso();
          if (activeStepIdx + 1 < m.steps.length) {
            activeStepIdx += 1;
            m.steps[activeStepIdx].status = 'running';
            m.steps[activeStepIdx].startedAt = nowIso();
          }
        }
        m.toolActions = [...collectedLogs];
        const stepPct = Math.round(25 + ((activeStepIdx + 1) / Math.max(1, m.steps.length)) * 65);
        m.progressPct = Math.min(92, Math.max(m.progressPct, stepPct));
        m.currentStepLabel = log.summary;
        m.updatedAt = nowIso();
        broadcastMission(m);
        broadcastLiveToolActivity({
          phase: 'done',
          name: log.name,
          stage: `Mission · ${log.name}`,
          detail: log.summary,
          progressPct: m.progressPct,
          source: 'autonomous',
        });
      },
    });

    mission = findMission();
    if (!mission) return;
    if (mission.status === 'cancelled') return;

    mission.steps = mission.steps.map((s) =>
      s.status === 'completed'
        ? s
        : {
            ...s,
            status: 'completed',
            completedAt: s.completedAt || nowIso(),
          },
    );
    mission.status = 'completed';
    mission.progressPct = 100;
    mission.currentStepLabel = isBn ? 'মিশন সম্পন্ন' : 'Mission completed';
    mission.resultSummary = sanitizeText(turnResult.replyText);
    mission.brainUsed = turnResult.brainUsed;
    mission.toolActions = turnResult.toolActions;
    mission.completedAt = nowIso();
    mission.updatedAt = nowIso();
    broadcastMission(mission);

    emitJarvisEvent({
      kind: 'mission_done',
      title: isBn ? `মিশন সম্পন্ন: ${mission.title}` : `Completed: ${mission.title}`,
      message: mission.resultSummary || mission.currentStepLabel,
      speakText: mission.resultSummary || (isBn ? `${mission.title} কাজটি সম্পন্ন হয়েছে।` : `${mission.title} is complete.`),
      shouldSpeak: db.jarvis.autonomy.liveVoiceUpdates,
      missionId: mission.id,
    });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Mission execution failed.';
    mission = findMission();
    if (!mission) return;
    mission.status = 'failed';
    mission.error = errMsg;
    mission.currentStepLabel = isBn ? 'মিশন ব্যর্থ হয়েছে' : 'Mission failed';
    mission.steps = mission.steps.map((s) =>
      s.status === 'running' ? { ...s, status: 'failed', detail: errMsg } : s,
    );
    mission.updatedAt = nowIso();
    broadcastMission(mission);

    emitJarvisEvent({
      kind: 'mission_done',
      title: isBn ? `মিশন ব্যর্থ: ${mission.title}` : `Failed: ${mission.title}`,
      message: errMsg,
      speakText: isBn
        ? `দুঃখিত, ${mission.title} মিশনটি সম্পন্ন করা যায়নি: ${errMsg}`
        : `Sorry, mission ${mission.title} could not finish: ${errMsg}`,
      shouldSpeak: db.jarvis.autonomy.liveVoiceUpdates,
      missionId: mission.id,
    });
  }
}

export function startJarvisMission(opts: {
  title?: string;
  goal: string;
  source?: JarvisMission['source'];
  threadId?: string;
}): JarvisMission {
  const db = getStore();
  const cleanGoal = sanitizeText(opts.goal).slice(0, 600);
  const cleanTitle =
    sanitizeText(opts.title || '').slice(0, 90) ||
    (cleanGoal.length > 52 ? `${cleanGoal.slice(0, 52)}…` : cleanGoal);
  const now = new Date().toISOString();
  const isBn = db.settings.languageMode !== 'en';

  const mission: JarvisMission = {
    id: makeId('msn'),
    title: cleanTitle,
    goal: cleanGoal,
    source: opts.source || 'user',
    status: 'queued',
    progressPct: 4,
    currentStepLabel: isBn ? 'মিশন সারিতে যুক্ত হয়েছে' : 'Mission queued',
    steps: [],
    toolActions: [],
    createdAt: now,
    updatedAt: now,
  };

  broadcastMission(mission);

  emitJarvisEvent({
    kind: 'mission_start',
    title: isBn ? `নতুন মিশন শুরু: ${mission.title}` : `Mission Started: ${mission.title}`,
    message: cleanGoal,
    speakText: isBn
      ? `স্বয়ংক্রিয় মিশন শুরু করেছি: ${mission.title}। আমি ধাপে ধাপে লাইভ আপডেট জানাব।`
      : `Starting autonomous mission: ${mission.title}. I will keep you updated live.`,
    shouldSpeak: db.jarvis.autonomy.liveVoiceUpdates,
    missionId: mission.id,
  });

  setTimeout(() => {
    void runMissionWorker(mission.id, opts.threadId);
  }, 60);

  return mission;
}

export function cancelJarvisMission(missionId: string): JarvisMission | null {
  const db = getStore();
  const mission = db.jarvis.missions.find((m) => m.id === missionId);
  if (!mission) return null;
  if (mission.status === 'queued' || mission.status === 'running') {
    mission.status = 'cancelled';
    mission.currentStepLabel =
      db.settings.languageMode === 'en' ? 'Cancelled by user' : 'ব্যবহারকারী বাতিল করেছেন';
    mission.updatedAt = new Date().toISOString();
    broadcastMission(mission);
  }
  return mission;
}

export function createJarvisRoutine(input: {
  name: string;
  description?: string;
  prompt: string;
  triggerType: JarvisRoutine['triggerType'];
  intervalMinutes?: number;
  dailyTime?: string;
  eventType?: JarvisRoutine['eventType'];
  enabled?: boolean;
}): JarvisRoutine {
  const db = getStore();
  const routine: JarvisRoutine = {
    id: makeId('routine'),
    name: sanitizeText(input.name).slice(0, 80) || 'Autonomous Routine',
    description: sanitizeText(input.description || input.prompt).slice(0, 180),
    prompt: sanitizeText(input.prompt).slice(0, 500),
    triggerType:
      input.triggerType === 'daily_time' || input.triggerType === 'event'
        ? input.triggerType
        : 'interval',
    intervalMinutes:
      input.triggerType === 'interval'
        ? Math.max(5, Math.min(1440, Math.round(input.intervalMinutes || 60)))
        : undefined,
    dailyTime:
      input.triggerType === 'daily_time' && /^\d{2}:\d{2}$/.test(input.dailyTime || '')
        ? input.dailyTime
        : undefined,
    eventType: input.triggerType === 'event' ? input.eventType || 'idle_check' : undefined,
    enabled: input.enabled !== false,
    createdAt: new Date().toISOString(),
  };
  db.jarvis.routines.unshift(routine);
  saveStore();
  broadcastRoutines();
  return routine;
}

export function updateJarvisRoutine(
  id: string,
  patch: Partial<Pick<JarvisRoutine, 'enabled' | 'name' | 'description' | 'prompt' | 'intervalMinutes' | 'dailyTime'>>,
): JarvisRoutine | null {
  const db = getStore();
  const routine = db.jarvis.routines.find((r) => r.id === id);
  if (!routine) return null;
  if (typeof patch.enabled === 'boolean') routine.enabled = patch.enabled;
  if (typeof patch.name === 'string' && patch.name.trim()) routine.name = sanitizeText(patch.name).slice(0, 80);
  if (typeof patch.description === 'string') routine.description = sanitizeText(patch.description).slice(0, 180);
  if (typeof patch.prompt === 'string' && patch.prompt.trim()) routine.prompt = sanitizeText(patch.prompt).slice(0, 500);
  if (typeof patch.intervalMinutes === 'number' && Number.isFinite(patch.intervalMinutes)) {
    routine.intervalMinutes = Math.max(5, Math.min(1440, Math.round(patch.intervalMinutes)));
  }
  if (typeof patch.dailyTime === 'string' && /^\d{2}:\d{2}$/.test(patch.dailyTime)) {
    routine.dailyTime = patch.dailyTime;
  }
  saveStore();
  broadcastRoutines();
  return routine;
}

export function deleteJarvisRoutine(id: string): boolean {
  const db = getStore();
  const before = db.jarvis.routines.length;
  db.jarvis.routines = db.jarvis.routines.filter((r) => r.id !== id);
  if (db.jarvis.routines.length === before) return false;
  saveStore();
  broadcastRoutines();
  return true;
}

export function runJarvisRoutineNow(id: string): JarvisMission | null {
  const db = getStore();
  const routine = db.jarvis.routines.find((r) => r.id === id);
  if (!routine) return null;
  routine.lastRunAt = new Date().toISOString();
  routine.lastOutcome = 'Triggered execution';
  saveStore();
  broadcastRoutines();
  return startJarvisMission({
    title: routine.name,
    goal: routine.prompt,
    source: 'routine',
  });
}

export async function triggerProactiveCheckNow(forceSpeak = false): Promise<JarvisLiveEvent | null> {
  if (proactiveInFlight) return null;
  const db = getStore();
  if (!forceSpeak && (!db.jarvis.autonomy.enabled || db.jarvis.autonomy.proactivityLevel === 'quiet')) {
    return null;
  }
  const hasActiveMission = db.jarvis.missions.some(
    (m) => m.status === 'running' || m.status === 'queued',
  );
  if (!forceSpeak && hasActiveMission) {
    return null;
  }

  proactiveInFlight = true;
  try {
    lastProactivePulseMs = Date.now();
    const isBn = db.settings.languageMode !== 'en';
    const userName = db.settings.userName || 'Jubayed';
    const dhakaNow = getDhakaTimeSnapshot();
    const companion = getCompanionPresenceState();
    const openTasks = db.tasks.filter((t) => t.status === 'todo');
    const highTasks = openTasks.filter((t) => t.priority === 'high');
    const recentEvents = db.jarvis.events.slice(0, 4).map((e) => `- ${e.title}: ${e.message}`);

    const contextSummary = [
      `User: ${userName}`,
      `Language: ${isBn ? 'Natural conversational Bengali (বাংলা script). NEVER use "নমস্কার".' : 'Concise natural English.'}`,
      `Dhaka Time: ${dhakaNow.clock12En} (${dhakaNow.periodLabelEn} / ${dhakaNow.periodLabelBn})`,
      `Host System Telemetry: CPU ${currentTelemetry.cpuLoadPct}%, RAM ${currentTelemetry.ramUsedPct}% (${currentTelemetry.freeRamGb} GB free / ${currentTelemetry.totalRamGb} GB total)`,
      currentTelemetry.activeProcessName
        ? `Foreground Windows App: ${currentTelemetry.activeProcessName} (${currentTelemetry.activeWindowTitle || 'window'})`
        : 'Foreground Windows App: Not on Windows foreground monitor',
      `Open Tasks: ${openTasks.length} (${highTasks.length} high priority)${openTasks.length ? ' -> ' + openTasks.slice(0, 4).map((t) => t.title).join('; ') : ''}`,
      `Companion Mood: User=${companion.userMood}, ZARA=${companion.zaraEmotion}`,
      recentEvents.length ? `Recent ZARA Updates (avoid repeating):\n${recentEvents.join('\n')}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    interface ProactiveDecision {
      shouldSpeak?: boolean;
      title?: string;
      message?: string;
      optionalTaskTitle?: string;
    }
    let parsed: ProactiveDecision | null = null;

    try {
      const resp = await completeTextWithFailover({
        systemInstruction: [
          `You are ZARA — an autonomous Jarvis-style desktop & personal AI assistant.`,
          `Instead of waiting silently for questions, you proactively check in with timely, helpful, non-repetitive spoken guidance.`,
          `Return ONLY valid JSON: { "shouldSpeak": boolean, "title": string, "message": string, "optionalTaskTitle": string }`,
          `Rules:`,
          `- NEVER say "নমস্কার".`,
          `- Keep "message" to 1-2 warm, smart spoken sentences with actionable value (pending high-priority task, system health, late-night break, or offering help with what they're working on).`,
          `- Set shouldSpeak=${forceSpeak ? 'true' : 'true if genuinely helpful right now, false if nothing new warrants interrupting'}.`,
        ].join('\n'),
        userPrompt: contextSummary,
      });

      const cleaned = resp.text
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/```$/i, '')
        .trim();
      const start = cleaned.indexOf('{');
      const end = cleaned.lastIndexOf('}');
      if (start >= 0 && end > start) {
        parsed = JSON.parse(cleaned.slice(start, end + 1)) as ProactiveDecision;
      }
    } catch {
      parsed = null;
    }

    if (!parsed && !forceSpeak) {
      return null;
    }

    const fallbackMsg = isBn
      ? `${userName}, ঢাকার সময় ${dhakaNow.clockBn}। সিস্টেমে CPU ${currentTelemetry.cpuLoadPct}% ও RAM ${currentTelemetry.ramUsedPct}% ব্যবহৃত হচ্ছে এবং আপনার ${openTasks.length}টি পেন্ডিং কাজ রয়েছে—কোনোটা শুরু করব?`
      : `${userName}, it is ${dhakaNow.clock12En} in Dhaka. CPU is at ${currentTelemetry.cpuLoadPct}%, RAM at ${currentTelemetry.ramUsedPct}%, with ${openTasks.length} open task(s). Want me to handle anything right now?`;

    const shouldSpeak = Boolean(parsed?.shouldSpeak || forceSpeak);
    if (!shouldSpeak) return null;

    const title = sanitizeText(
      parsed?.title || (isBn ? 'জার্ভিস প্রোঅ্যাক্টিভ আপডেট' : 'Jarvis Proactive Update'),
    );
    const message = sanitizeText(parsed?.message || fallbackMsg);
    const optionalTaskTitle = parsed?.optionalTaskTitle?.trim() || '';

    if (
      optionalTaskTitle &&
      !db.tasks.some(
        (t) =>
          t.status === 'todo' &&
          t.title.toLowerCase() === optionalTaskTitle.toLowerCase(),
      )
    ) {
      db.tasks.unshift({
        id: makeId('task'),
        title: sanitizeText(optionalTaskTitle).slice(0, 120),
        notes: isBn
          ? 'জারা স্বয়ংক্রিয়ভাবে কাজের তালিকায় যুক্ত করেছে'
          : 'Added automatically by ZARA Jarvis Engine',
        priority: 'medium',
        status: 'todo',
        dueLabel: 'Suggested',
        createdAt: new Date().toISOString(),
      });
      saveStore();
    }

    return emitJarvisEvent({
      kind: 'proactive',
      title,
      message,
      speakText: message,
      shouldSpeak: true,
    });
  } finally {
    proactiveInFlight = false;
  }
}

async function sampleTelemetryTick(): Promise<void> {
  const db = getStore();
  if (!db.jarvis.autonomy.systemMonitorEnabled) return;

  const nextCpu = sampleRawCpuTimes();
  const idleDelta = Math.max(0, nextCpu.idle - prevCpuSnapshot.idle);
  const totalDelta = Math.max(1, nextCpu.total - prevCpuSnapshot.total);
  prevCpuSnapshot = nextCpu;
  const cpuLoadPct = Math.min(100, Math.max(0, Math.round((1 - idleDelta / totalDelta) * 100)));

  const totalMem = Math.max(1, os.totalmem());
  const freeMem = os.freemem();
  const ramUsedPct = Math.min(100, Math.max(0, Math.round(((totalMem - freeMem) / totalMem) * 100)));

  let fg: { processName?: string; windowTitle?: string } = {};
  if (process.platform === 'win32') {
    fg = await getActiveForegroundWindowInfo().catch(() => ({}));
  }

  currentTelemetry = {
    cpuLoadPct,
    ramUsedPct,
    freeRamGb: Number((freeMem / (1024 ** 3)).toFixed(2)),
    totalRamGb: Number((totalMem / (1024 ** 3)).toFixed(2)),
    uptimeMinutes: Math.round(os.uptime() / 60),
    activeProcessName: fg.processName,
    activeWindowTitle: fg.windowTitle,
    isWindows: process.platform === 'win32',
    sampledAt: new Date().toISOString(),
  };

  pushToAllStreams('telemetry', 'jarvis:telemetry', { telemetry: currentTelemetry });

  const nowMs = Date.now();
  const isBn = db.settings.languageMode !== 'en';

  if (
    db.jarvis.autonomy.enabled &&
    db.jarvis.autonomy.proactivityLevel !== 'quiet' &&
    ramUsedPct >= 88 &&
    nowMs - lastHighRamAlertMs >= 15 * 60_000
  ) {
    lastHighRamAlertMs = nowMs;
    const msg = isBn
      ? `সিস্টেম সতর্কতা: কম্পিউটারের RAM ব্যবহার ${ramUsedPct}% ছাড়িয়েছে (${currentTelemetry.freeRamGb} GB বাকি)। আমি কি অপ্রয়োজনীয় ব্যাকগ্রাউন্ড অ্যাপ পরীক্ষা করব?`
      : `System alert: RAM usage reached ${ramUsedPct}% (${currentTelemetry.freeRamGb} GB free). Want me to check heavy background apps?`;
    emitJarvisEvent({
      kind: 'system_alert',
      title: isBn ? 'উচ্চ RAM সতর্কতা' : 'High RAM Warning',
      message: msg,
      speakText: msg,
      shouldSpeak: true,
    });
  }

  if (
    db.jarvis.autonomy.enabled &&
    db.jarvis.autonomy.announceForegroundAppChanges &&
    db.jarvis.autonomy.proactivityLevel === 'jarvis_full' &&
    fg.processName
  ) {
    const procLower = fg.processName.toLowerCase();
    const signature = `${procLower}::${(fg.windowTitle || '').slice(0, 60)}`;
    const ignored = /electron|zara|explorer|dwm|shellexperience|searchhost|applicationframehost|taskmgr/i.test(
      procLower,
    );
    const interesting = /code|winword|excel|powerpnt|photoshop|premiere|obs64|vlc|figma|postman|chrome|msedge|firefox|notepad/i.test(
      procLower,
    );
    if (!ignored && interesting && signature !== lastForegroundSignature) {
      lastForegroundSignature = signature;
      const lastAnnounced = announcedAppsCooldown.get(procLower) || 0;
      if (nowMs - lastAnnounced >= 20 * 60_000) {
        announcedAppsCooldown.set(procLower, nowMs);
        const msg = isBn
          ? `আপনি ${fg.processName} চালু করেছেন—এখানে কোনো কাজ গুছিয়ে দিতে হলে বা অটোমেশন চালাতে বললেই হবে।`
          : `I noticed you switched to ${fg.processName}. Let me know if you want me to automate anything inside it.`;
        emitJarvisEvent({
          kind: 'proactive',
          title: isBn ? `অ্যাপ সচেতনতা: ${fg.processName}` : `Active App: ${fg.processName}`,
          message: msg,
          speakText: msg,
          shouldSpeak: false,
        });
      }
    }
  }
}

async function schedulerTick(): Promise<void> {
  const db = getStore();
  if (!db.jarvis.autonomy.enabled) return;

  const nowMs = Date.now();
  const dhakaNow = getDhakaTimeSnapshot();
  const currentHHMM = `${String(dhakaNow.hour24).padStart(2, '0')}:${String(dhakaNow.minute).padStart(2, '0')}`;
  const todayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());

  if (db.jarvis.autonomy.autoExecuteTasks) {
    for (const routine of db.jarvis.routines) {
      if (!routine.enabled) continue;
      if (routine.triggerType === 'interval') {
        const intervalMs = Math.max(5, routine.intervalMinutes || 60) * 60_000;
        const lastMs = routine.lastRunAt ? Date.parse(routine.lastRunAt) : 0;
        if (!lastMs || nowMs - lastMs >= intervalMs) {
          routine.lastRunAt = new Date().toISOString();
          routine.lastOutcome = 'Auto-triggered';
          saveStore();
          broadcastRoutines();
          startJarvisMission({
            title: routine.name,
            goal: routine.prompt,
            source: 'routine',
          });
          break;
        }
      } else if (routine.triggerType === 'daily_time' && routine.dailyTime) {
        if (routine.dailyTime === currentHHMM) {
          const lastDay = routine.lastRunAt
            ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(
                new Date(routine.lastRunAt),
              )
            : '';
          if (lastDay !== todayKey) {
            routine.lastRunAt = new Date().toISOString();
            routine.lastOutcome = `Daily run at ${currentHHMM}`;
            saveStore();
            broadcastRoutines();
            startJarvisMission({
              title: routine.name,
              goal: routine.prompt,
              source: 'routine',
            });
            break;
          }
        }
      }
    }
  }

  const minGapMs = Math.max(2, db.jarvis.autonomy.proactiveCheckInMinutes || 3) * 60_000;
  if (
    db.jarvis.autonomy.proactivityLevel !== 'quiet' &&
    nowMs - lastUserActivityMs >= minGapMs &&
    nowMs - lastProactivePulseMs >= minGapMs
  ) {
    await triggerProactiveCheckNow(false);
  }
}

export function startJarvisAutonomousEngine(): void {
  if (engineStarted) return;
  engineStarted = true;

  void sampleTelemetryTick();

  telemetryTimer = setInterval(() => {
    void sampleTelemetryTick();
  }, 20_000);

  schedulerTimer = setInterval(() => {
    void schedulerTick();
  }, 30_000);

  heartbeatTimer = setInterval(() => {
    for (const client of sseClients) {
      try {
        client.write(`:heartbeat\n\n`);
      } catch {
        sseClients.delete(client);
      }
    }
  }, 25_000);
}

export function stopJarvisAutonomousEngine(): void {
  engineStarted = false;
  if (telemetryTimer) clearInterval(telemetryTimer);
  if (schedulerTimer) clearInterval(schedulerTimer);
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  telemetryTimer = null;
  schedulerTimer = null;
  heartbeatTimer = null;
}
