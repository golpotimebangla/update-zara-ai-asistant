import { getToolkitDeclarations, getToolkitGuide } from '../services/toolkits.js';
import { createAgentProfile, updateAgentProfile } from '../services/agentFactory.js';
import { makeApprovalRequester, resolveApproval } from '../approvals.js';
import { hasValidToken, isLocalRequest } from '../security.js';
import crypto from 'crypto';
import path from 'path';
import { Router, type Request, type Response } from 'express';
import { Type, type Content, type Part } from '@google/genai';
import {
  GEMINI_CHAT_MODEL,
  GEMINI_FALLBACK_MODEL,
  GEMINI_TRANSCRIBE_MODEL,
  ZARA_FUNCTION_DECLARATIONS,
  createGeminiClientForKey,
  formatGeminiError,
  getGeminiApiKeys,
  getOpenAIToolDefinitions,
  isGeminiConfigured,
  isModelNotFoundOrUnsupportedError,
  isQuotaOrRateLimitError,
  isTransientGeminiError,
  mapThinkingLevel,
  withExponentialBackoff,
  withGeminiKeyFailover,
} from '../gemini.js';
import { DEFAULT_UI_DESIGN, getStore, makeId, resetStore, saveStore } from '../store.js';
import {
  canTryExternalBrain,
  clearExternalBrainAuthInvalid,
  completeTextWithFailover,
  generateImageWithFailover,
  generateVideoWithFailover,
  getBrainExecutionOrder,
  getBrainProvidersInfo,
  getExternalAdapter,
  isExternalBrainId,
  markExternalBrainAuthInvalid,
  runExternalBrainWithTools,
  verifyBrainProvider,
} from '../services/brainManager.js';
import {
  BrainRequestError,
  type OpenAIMessage,
  type OpenAIMessageContentPart,
} from '../services/openAICompatibleAdapter.js';
import {
  claimFirstRunPasscode,
  consumePairingCode,
  createPairingCode,
  isEnvRemoteSecretConfigured,
  isRemotePasscodeConfigured,
  listPairedDevices,
  requireRemoteAuth,
  revokePairedDevice,
  signRemoteToken,
  verifyPasscode,
} from '../services/remoteAuth.js';
import {
  broadcastCallUpdated,
  broadcastIncomingCall,
  broadcastRemoteEvent,
  disconnectDeviceById,
  getConnectedDevices,
} from '../services/remoteHub.js';
import {
  consumeRelayPairingCode,
  getPublicRelayStatus,
  getRelayServerRoomSummary,
  notifyRelayDeviceRevoked,
  requestFreshRelayPairingCode,
  startHostRelayClient,
  stopHostRelayClient,
} from '../services/publicRelay.js';
import {
  getLanUrls,
  getPublicTunnelStatus,
  isLoopbackUrl,
  startPublicTunnel,
  stopPublicTunnel,
} from '../services/publicTunnel.js';
import {
  resolveFemaleTtsVoice,
  synthesizeFemaleSpeech,
  transcribeAudioBase64,
} from '../services/femaleTts.js';
import {
  downloadWhatsAppMedia,
  getWhatsAppVerifyToken,
  initiateOutboundWhatsAppCall,
  isWhatsAppConfigured,
  sanitizePhoneNumber,
  sendWhatsAppTextMessage,
  updateCallRecordStatus,
  verifyMetaWebhookSignature,
} from '../services/whatsappBridge.js';
import {
  buildZaraSystemInstruction,
  describeToolStart,
  detectRequestedReplyMode,
  executeZaraToolAsync,
  executeZaraTurnWithTools,
} from '../services/zaraExecutor.js';
import {
  broadcastLiveToolActivity,
  cancelJarvisMission,
  createJarvisRoutine,
  deleteJarvisRoutine,
  getJarvisStateSnapshot,
  recordUserActivity,
  runJarvisRoutineNow,
  startJarvisMission,
  subscribeJarvisStream,
  triggerProactiveCheckNow,
  updateJarvisAutonomyConfig,
  updateJarvisRoutine,
} from '../services/jarvisEngine.js';
import { applyUiDesignUpdate, runSelfDesignTests } from '../services/zaraSelfUpdater.js';
import { executeAndroidDeviceAction } from '../services/androidDeviceBridge.js';
import {
  dispatchMeshCommand,
  listMeshNodes,
  pingMeshNode,
  registerMeshNode,
  removeMeshNode,
  runPublicDiagnostics,
} from '../services/netDiagnostics.js';
import {
  automateSoftwareWithVision,
  captureScreenPng,
  closeSoftware,
  findLocalFiles,
  focusWindow,
  getPcStatus,
  listInstalledApps,
  listLocalDirectory,
  listRunningWindows,
  openLocalFileOrFolder,
  openSoftware,
  performGuiSteps,
  readLocalTextFile,
  runAuthorizedCommand,
  updatePcPermissions,
  writeLocalTextFile,
} from '../services/pcControl.js';
import { getDhakaEnvironment } from '../services/dhakaWeather.js';
import { runLiveSystemReadinessCheck } from '../services/systemReadiness.js';
import {
  analyzeCompanionWebcamFrame,
  getCompanionPresenceState,
  getFreshWebcamPart,
  setWebcamPresenceActive,
} from '../services/companionPresence.js';
import {
  createYtProjectFromAi,
  deleteYtProject,
  generateYtCharacterVisual,
  generateYtProjectVoiceover,
  generateYtSceneVideoClip,
  generateYtSceneVisual,
  generateYtThumbnailVisual,
  listYtProjects,
  optimizeYtProjectSeo,
  updateYtProject,
} from '../services/ytStudio.js';
import {
  SOCIAL_STATE_COOKIE_NAME,
  beginSocialOAuthFlow,
} from '../services/socialOAuth.js';
import {
  VALID_SOCIAL_PLATFORMS,
  connectSocialAccountByToken,
  deleteSocialPost,
  disconnectSocialAccount,
  generateSocialCampaignWithAi,
  listSocialAccounts,
  listSocialPlatforms,
  listSocialPosts,
  publishSocialPostNow,
  updateSocialPostVariant,
  verifySocialAccountConnection,
} from '../services/socialMedia.js';
import {
  addAllAgentsToConference,
  assignTaskInConference,
  createOrOpenConference,
  endConferenceSession,
  getConference,
  listConferences,
  runConferenceRollCall,
  submitConferenceUserTurn,
  toggleConferenceParticipant,
} from '../services/conference.js';
import type {
  AgentProfile,
  AndroidPermissionsConfig,
  AttachmentItem,
  BrainProviderId,
  ChatMessage,
  GroundingSource,
  JarvisProactivityLevel,
  LanguageMode,
  MemoryCategory,
  RemoteAccessStatus,
  SelfDesignTestReport,
  SocialPlatformId,
  ThinkingMode,
  ToolActionLog,
  VoiceName,
  WhatsAppCallRecord,
} from '../../src/types.js';

export const apiRouter = Router();

function isPrivateOrLocalHostname(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === '127.0.0.1' || h === 'localhost' || h === '0.0.0.0' || h === '::1' || h === '[::1]') {
    return true;
  }
  if (/^10\./.test(h) || /^192\.168\./.test(h)) return true;
  const m = /^172\.(\d+)\./.exec(h);
  if (m) {
    const second = Number(m[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

export function resolvePublicUrlForRequest(req?: Request): string | undefined {
  const tunnel = getPublicTunnelStatus();
  if (tunnel.status === 'running' && tunnel.publicUrl) {
    return tunnel.publicUrl;
  }
  const relay = getPublicRelayStatus();
  if (relay.mode === 'host_connected' && relay.connected && relay.relayServerUrl) {
    return relay.relayServerUrl;
  }
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl && !isLoopbackUrl(appUrl)) {
    try {
      const parsed = new URL(appUrl);
      if (!isPrivateOrLocalHostname(parsed.hostname)) {
        return parsed.origin;
      }
    } catch {
      // ignore invalid APP_URL
    }
  }
  if (req) {
    const rawHost = String(req.header('x-forwarded-host') || req.header('host') || '')
      .split(',')[0]
      .trim();
    if (rawHost) {
      const hostOnly = rawHost.split(':')[0].trim();
      if (hostOnly && !isPrivateOrLocalHostname(hostOnly)) {
        const proto = req.secure || req.header('x-forwarded-proto') === 'https' ? 'https' : 'http';
        return `${proto}://${rawHost}`;
      }
    }
  }
  return undefined;
}

export function getPublicRemoteStatus(req?: Request): RemoteAccessStatus {
  const db = getStore();
  const envSecretActive = isEnvRemoteSecretConfigured();
  const passcodeConfigured = isRemotePasscodeConfigured();
  const tunnel = {
    ...getPublicTunnelStatus(),
    autoStart: Boolean(db.remoteAccess.autoStartPublicTunnel),
  };
  const relay = {
    ...getPublicRelayStatus(),
    relayServerUrl: getPublicRelayStatus().relayServerUrl || db.remoteAccess.publicRelayUrl || '',
  };
  const port = Number(process.env.PORT) || 3000;
  return {
    passcodeConfigured,
    envSecretActive,
    requiresClaim: !passcodeConfigured && !envSecretActive,
    whatsappConfigured: isWhatsAppConfigured(),
    defaultPhoneNumber: db.remoteAccess.defaultPhoneNumber || '',
    autoCallOnAlerts: db.remoteAccess.autoCallOnAlerts,
    allowCallTaskExecution: db.remoteAccess.allowCallTaskExecution,
    connectedDevicesCount: getConnectedDevices().length,
    publicUrl: resolvePublicUrlForRequest(req),
    lanUrls: getLanUrls(port),
    tunnel,
    relay,
    pairedDevices: listPairedDevices(),
    devicePermissions: db.remoteAccess.devicePermissions,
    latestTelemetry: db.latestAndroidTelemetry,
  };
}

function safeHostname(uri: string): string {
  try {
    return new URL(uri).hostname;
  } catch {
    return uri;
  }
}

function extractGroundingSources(
  chunks: Array<{ web?: { uri?: string; title?: string } }> | undefined,
): GroundingSource[] {
  if (!chunks?.length) return [];
  const seen = new Set<string>();
  const out: GroundingSource[] = [];
  for (const chunk of chunks) {
    const uri = chunk.web?.uri;
    if (uri && !seen.has(uri)) {
      seen.add(uri);
      out.push({
        uri,
        title: chunk.web?.title || safeHostname(uri),
      });
    }
  }
  return out;
}

function extractJsonObject<T = Record<string, unknown>>(raw: string): T {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as T;
    }
    throw new Error('Provider returned invalid JSON structure.');
  }
}

// Bootstrap
apiRouter.get('/bootstrap', (req, res) => {
  const db = getStore();
  const activeThreadId = db.threads[0]?.id ?? '';
  const messages = db.messages.filter((m) => m.threadId === activeThreadId);
  const jarvis = getJarvisStateSnapshot();
  res.json({
    geminiConfigured: isGeminiConfigured(),
    brains: getBrainProvidersInfo(),
    threads: db.threads,
    activeThreadId,
    messages,
    memories: db.memories,
    agents: db.agents,
    tasks: db.tasks,
    files: db.files.map((f) => ({
      ...f,
      dataBase64: undefined, // Keep bootstrap payload lightweight
    })),
    settings: db.settings,
    remoteStatus: getPublicRemoteStatus(req),
    connectedDevices: getConnectedDevices(),
    callLogs: db.callLogs.slice(0, 20),
    deviceActionLogs: db.deviceActionLogs.slice(0, 25),
    selfUpdates: db.selfUpdates.slice(0, 25),
    ytProjects: db.ytProjects,
    socialAccounts: db.socialAccounts,
    socialPosts: db.socialPosts,
    conferences: db.conferences,
    jarvisAutonomy: jarvis.autonomy,
    jarvisMissions: jarvis.missions,
    jarvisRoutines: jarvis.routines,
    jarvisEvents: jarvis.events,
    jarvisTelemetry: jarvis.telemetry,
  });
});

// Dhaka Time Zone (Asia/Dhaka) + Live Weather & Welcome Greeting
apiRouter.get('/environment/dhaka', async (req, res) => {
  try {
    const db = getStore();
    const force = req.query.refresh === '1';
    const data = await getDhakaEnvironment(db.settings.userName || 'Jubayed', force);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load Dhaka weather.' });
  }
});

// Live System Readiness Check
apiRouter.get('/system/readiness', (_req, res) => {
  res.json(runLiveSystemReadinessCheck());
});

// Unified Connected Devices Overview (Host PC + WebSocket Companions + Mesh Nodes)
apiRouter.get('/devices/overview', async (_req, res) => {
  try {
    const db = getStore();
    const pcStatus = await getPcStatus();
    res.json({
      pcStatus,
      connectedDevices: getConnectedDevices(),
      meshNodes: listMeshNodes(),
      remoteStatus: getPublicRemoteStatus(),
      deviceActionLogs: db.deviceActionLogs.slice(0, 25),
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load connected devices.' });
  }
});

// Multi-Brain Management (FreeLLMAPI, OmniRoute, OpenAI Compatible, Ollama, Gemini)
const VALID_BRAIN_IDS: BrainProviderId[] = [
  'omniroute',
  'freellmapi',
  'openai',
  'ollama',
  'gemini',
];

function sanitizeModelName(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim().slice(0, 100);
  if (!trimmed) return '';
  if (!/^[a-zA-Z0-9._:/-]+$/.test(trimmed)) return undefined;
  return trimmed;
}

apiRouter.get('/brains', (_req, res) => {
  const db = getStore();
  res.json({
    brains: getBrainProvidersInfo(),
    primaryBrain: db.settings.primaryBrain,
    secondaryBrain: db.settings.secondaryBrain,
    brainSetupCompleted: db.settings.brainSetupCompleted,
  });
});

apiRouter.post('/brains/:id/verify', async (req, res) => {
  const id = req.params.id as BrainProviderId;
  if (!VALID_BRAIN_IDS.includes(id)) {
    res.status(404).json({ error: 'Unknown brain provider.' });
    return;
  }
  try {
    const result = await verifyBrainProvider(id);
    res.json({
      provider: result.provider,
      models: result.models,
      brains: getBrainProvidersInfo(),
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Brain verification failed.',
      brains: getBrainProvidersInfo(),
    });
  }
});

apiRouter.patch('/brains/:id/enabled', (req, res) => {
  const id = req.params.id as BrainProviderId;
  if (!VALID_BRAIN_IDS.includes(id)) {
    res.status(404).json({ error: 'Unknown brain provider.' });
    return;
  }
  if (typeof req.body?.enabled !== 'boolean') {
    res.status(400).json({ error: 'Boolean enabled field is required.' });
    return;
  }
  const db = getStore();
  db.brains[id].enabled = req.body.enabled;
  saveStore();
  res.json({ brains: getBrainProvidersInfo() });
});

apiRouter.patch('/brains/:id/model', (req, res) => {
  const id = req.params.id as BrainProviderId;
  if (!VALID_BRAIN_IDS.includes(id) || id === 'gemini') {
    res.status(404).json({ error: 'Model override is supported for external OpenAI-compatible brains.' });
    return;
  }
  const cleanModel = sanitizeModelName(req.body?.model);
  if (cleanModel === undefined) {
    res.status(400).json({ error: 'Invalid model identifier format.' });
    return;
  }
  const db = getStore();
  db.brains[id].modelOverride = cleanModel || undefined;
  saveStore();
  res.json({ brains: getBrainProvidersInfo() });
});

apiRouter.patch('/brains/routing', (req, res) => {
  const db = getStore();
  const { primaryBrain, secondaryBrain, brainSetupCompleted, modelOverrides } = req.body as {
    primaryBrain?: BrainProviderId;
    secondaryBrain?: BrainProviderId;
    brainSetupCompleted?: boolean;
    modelOverrides?: Partial<Record<BrainProviderId, string>>;
  };
  if (primaryBrain && VALID_BRAIN_IDS.includes(primaryBrain)) {
    db.settings.primaryBrain = primaryBrain;
  }
  if (secondaryBrain && VALID_BRAIN_IDS.includes(secondaryBrain)) {
    db.settings.secondaryBrain = secondaryBrain;
  }
  if (modelOverrides && typeof modelOverrides === 'object') {
    for (const bid of ['omniroute', 'freellmapi', 'openai', 'ollama'] as const) {
      if (typeof modelOverrides[bid] === 'string') {
        const clean = sanitizeModelName(modelOverrides[bid]);
        if (clean !== undefined) {
          db.brains[bid].modelOverride = clean || undefined;
        }
      }
    }
  }
  if (typeof brainSetupCompleted === 'boolean') {
    db.settings.brainSetupCompleted = brainSetupCompleted;
  }
  saveStore();
  res.json({ settings: db.settings, brains: getBrainProvidersInfo() });
});

apiRouter.patch('/brains/:id/config', (_req, res) => {
  res.status(409).json({
    error: 'API keys are managed exclusively via .env or Settings > Secrets.',
  });
});

// Search
apiRouter.get('/search', (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  if (!q) {
    res.json({ threads: [], messages: [], memories: [], tasks: [] });
    return;
  }
  const db = getStore();
  res.json({
    threads: db.threads.filter((t) => t.title.toLowerCase().includes(q)),
    messages: db.messages.filter((m) => m.content.toLowerCase().includes(q)).slice(0, 20),
    memories: db.memories.filter(
      (m) => m.title.toLowerCase().includes(q) || m.content.toLowerCase().includes(q),
    ),
    tasks: db.tasks.filter(
      (t) => t.title.toLowerCase().includes(q) || t.notes.toLowerCase().includes(q),
    ),
  });
});

// Threads
apiRouter.post('/threads', (req, res) => {
  const db = getStore();
  const now = new Date().toISOString();
  const agentId = String(req.body?.agentId || 'zara-core');
  const title = String(req.body?.title || 'New Conversation').trim() || 'New Conversation';
  const thread = {
    id: makeId('thread'),
    title,
    agentId,
    createdAt: now,
    updatedAt: now,
  };
  db.threads.unshift(thread);
  saveStore();
  res.status(201).json({ thread });
});

apiRouter.patch('/threads/:id', (req, res) => {
  const db = getStore();
  const thread = db.threads.find((t) => t.id === req.params.id);
  if (!thread) {
    res.status(404).json({ error: 'Thread not found' });
    return;
  }
  if (typeof req.body?.title === 'string' && req.body.title.trim()) {
    thread.title = req.body.title.trim().slice(0, 120);
  }
  if (typeof req.body?.agentId === 'string') {
    thread.agentId = req.body.agentId;
  }
  thread.updatedAt = new Date().toISOString();
  saveStore();
  res.json({ thread });
});

apiRouter.delete('/threads/:id', (req, res) => {
  const db = getStore();
  db.threads = db.threads.filter((t) => t.id !== req.params.id);
  db.messages = db.messages.filter((m) => m.threadId !== req.params.id);
  if (db.threads.length === 0) {
    const now = new Date().toISOString();
    db.threads.push({
      id: makeId('thread'),
      title: 'New Conversation',
      agentId: 'zara-core',
      createdAt: now,
      updatedAt: now,
    });
  }
  saveStore();
  res.json({ threads: db.threads });
});

apiRouter.get('/threads/:id/messages', (req, res) => {
  const db = getStore();
  const messages = db.messages.filter((m) => m.threadId === req.params.id);
  res.json({ messages });
});

// Streaming Chat Endpoint with Multi-Brain Failover (OmniRoute <-> FreeLLMAPI <-> Gemini)
apiRouter.post('/chat/stream', async (req: Request, res: Response) => {
  const {
    threadId,
    content,
    agentId,
    enableSearch,
    thinkingMode,
    preferredBrain,
    replyMode: requestedReplyMode,
    attachments = [],
    vaultFileIds = [],
    liveWebcam,
  } = req.body as {
    threadId: string;
    content: string;
    agentId?: string;
    enableSearch?: boolean;
    thinkingMode?: ThinkingMode;
    preferredBrain?: BrainProviderId;
    replyMode?: 'voice' | 'text';
    attachments?: AttachmentItem[];
    vaultFileIds?: string[];
    liveWebcam?: { mimeType?: string; dataBase64?: string };
  };

  if (!threadId || (!content?.trim() && (!attachments || attachments.length === 0))) {
    res.status(400).json({ error: 'Thread ID and message content or attachment are required.' });
    return;
  }

  recordUserActivity();

  const db = getStore();
  let thread = db.threads.find((t) => t.id === threadId);
  if (!thread) {
    const now = new Date().toISOString();
    thread = {
      id: threadId,
      title: 'New Conversation',
      agentId: agentId || 'zara-core',
      createdAt: now,
      updatedAt: now,
    };
    db.threads.unshift(thread);
  }

  const resolvedAgent =
    db.agents.find((a) => a.id === (agentId || thread.agentId)) || db.agents[0];
  const chatDeclarations = [...ZARA_FUNCTION_DECLARATIONS, ...getToolkitDeclarations(resolvedAgent.toolkits)];
  const resolvedThinking: ThinkingMode = thinkingMode || resolvedAgent.defaultThinking || 'medium';
  const useSearch = typeof enableSearch === 'boolean' ? enableSearch : resolvedAgent.defaultSearch;
  const resolvedReplyMode = detectRequestedReplyMode(
    content || '',
    db.settings.outputMode || 'voice',
    requestedReplyMode,
  );

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');

  const sendEvent = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const now = new Date().toISOString();
    const systemPromptText =
      buildZaraSystemInstruction(resolvedAgent, undefined, resolvedReplyMode) + getToolkitGuide(resolvedAgent.toolkits);

    const userParts: Part[] = [];
    const openAIParts: OpenAIMessageContentPart[] = [];
    const attachmentMeta: ChatMessage['attachments'] = [];

    for (const att of attachments) {
      const dataUrl = att.mimeType.startsWith('image/')
        ? `data:${att.mimeType};base64,${att.dataBase64}`
        : undefined;
      attachmentMeta.push({
        name: att.name,
        mimeType: att.mimeType,
        previewDataUrl: dataUrl,
      });

      if (att.textContent) {
        const textBlock = `\n[Attached File: ${att.name}]\n\`\`\`\n${att.textContent.slice(0, 24000)}\n\`\`\`\n`;
        userParts.push({ text: textBlock });
        openAIParts.push({ type: 'text', text: textBlock });
      } else if (att.dataBase64) {
        userParts.push({
          inlineData: {
            mimeType: att.mimeType || 'image/png',
            data: att.dataBase64,
          },
        });
        if (dataUrl) {
          openAIParts.push({ type: 'image_url', image_url: { url: dataUrl } });
        }
      }
    }

    for (const fileId of vaultFileIds) {
      const vf = db.files.find((f) => f.id === fileId);
      if (!vf) continue;
      const dataUrl =
        vf.mimeType.startsWith('image/') && vf.dataBase64
          ? `data:${vf.mimeType};base64,${vf.dataBase64}`
          : undefined;
      attachmentMeta.push({
        name: vf.name,
        mimeType: vf.mimeType,
        previewDataUrl: dataUrl,
      });
      if (vf.textContent) {
        const textBlock = `\n[Vault Document: ${vf.name}]\n\`\`\`\n${vf.textContent.slice(0, 24000)}\n\`\`\`\n`;
        userParts.push({ text: textBlock });
        openAIParts.push({ type: 'text', text: textBlock });
      } else if (vf.dataBase64) {
        userParts.push({
          inlineData: {
            mimeType: vf.mimeType,
            data: vf.dataBase64,
          },
        });
        if (dataUrl) {
          openAIParts.push({ type: 'image_url', image_url: { url: dataUrl } });
        }
      }
    }

    const inlineWebcam =
      liveWebcam?.dataBase64 && liveWebcam.dataBase64.length > 100
        ? {
            base64: liveWebcam.dataBase64.replace(/^data:[^;]+;base64,/, ''),
            mimeType: liveWebcam.mimeType || 'image/jpeg',
            capturedAgeSec: 0,
          }
        : null;
    const freshWebcam = attachments.length === 0 ? inlineWebcam || getFreshWebcamPart() : null;
    if (freshWebcam) {
      userParts.push({
        inlineData: {
          mimeType: freshWebcam.mimeType,
          data: freshWebcam.base64,
        },
      });
      userParts.push({
        text: `[Live Webcam Sight (${freshWebcam.capturedAgeSec}s ago): This is the user sitting in front of you right now. Sense their expression, posture, and surroundings naturally.]`,
      });
      openAIParts.push({
        type: 'image_url',
        image_url: { url: `data:${freshWebcam.mimeType};base64,${freshWebcam.base64}` },
      });
    }

    const trimmedContent = (content || '').trim() || 'Please analyze the attached file(s).';
    userParts.push({ text: trimmedContent });
    openAIParts.push({ type: 'text', text: trimmedContent });

    const history = db.messages
      .filter((m) => m.threadId === thread.id)
      .slice(-18);

    let assistantText = '';
    const allSources: GroundingSource[] = [];
    const toolLogs: ToolActionLog[] = [];

    const executionOrder = getBrainExecutionOrder(preferredBrain);
    const deferredAuthInvalid: Array<Exclude<BrainProviderId, 'gemini'>> = [];
    let brainUsed: BrainProviderId | undefined;
    let failedPrimaryBrain: BrainProviderId | undefined;
    let lastError: unknown;
    const brainFailures: string[] = [];

    const attemptBrainCandidate = async (
      candidateBrain: BrainProviderId,
      forceExternal = false,
    ): Promise<boolean> => {
      let emittedTokenThisAttempt = false;
      try {
        if (isExternalBrainId(candidateBrain)) {
          if (
            !forceExternal &&
            db.brains[candidateBrain]?.enabled &&
            db.brains[candidateBrain]?.authInvalid &&
            getExternalAdapter(candidateBrain)
          ) {
            if (!deferredAuthInvalid.includes(candidateBrain)) {
              deferredAuthInvalid.push(candidateBrain);
            }
            if (!failedPrimaryBrain) failedPrimaryBrain = candidateBrain;
            return false;
          }
          if (!canTryExternalBrain(candidateBrain, forceExternal || preferredBrain === candidateBrain)) {
            if (!failedPrimaryBrain) failedPrimaryBrain = candidateBrain;
            return false;
          }
          sendEvent('status', {
            stage: 'brain_attempt',
            brain: candidateBrain,
            agent: resolvedAgent.name,
            detail: `Routing request to ${candidateBrain} (${resolvedAgent.name})`,
          });

          const openAIMessages: OpenAIMessage[] = [
            { role: 'system', content: systemPromptText },
            ...history.map((m) => ({
              role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
              content: m.content,
            })),
            {
              role: 'user',
              content:
                openAIParts.length === 1 && openAIParts[0].type === 'text'
                  ? openAIParts[0].text
                  : openAIParts,
            },
          ];

          const toolsBefore = toolLogs.length;
          const extOut = await runExternalBrainWithTools(
            candidateBrain,
            openAIMessages,
            getOpenAIToolDefinitions(getToolkitDeclarations(resolvedAgent.toolkits)),
            async (fnName, fnArgs) => {
              const startDetail = describeToolStart(fnName, fnArgs);
              sendEvent('tool_start', { name: fnName, detail: startDetail });
              broadcastLiveToolActivity({
                phase: 'start',
                name: fnName,
                stage: `Tool · ${fnName}`,
                detail: startDetail,
                source: 'web',
              });
              const executed = await executeZaraToolAsync(fnName, fnArgs, {
                requestedBy: `Web Chat (${candidateBrain})`,
                channelType: 'web',
                requestApproval: makeApprovalRequester((p) => sendEvent('approval', p)),
                toolkits: resolvedAgent.toolkits,
                onProgress: (ev) => {
                  sendEvent('tool_progress', { name: fnName, ...ev });
                  broadcastLiveToolActivity({
                    phase: 'progress',
                    name: fnName,
                    stage: ev.stage,
                    detail: ev.detail,
                    progressPct: ev.progressPct,
                    speakHint: ev.speakHint,
                    source: 'web',
                  });
                },
              });
              toolLogs.push(executed.log);
              sendEvent('tool', { actions: [executed.log] });
              broadcastLiveToolActivity({
                phase: 'done',
                name: fnName,
                stage: `Tool · ${fnName}`,
                detail: executed.log.summary,
                progressPct: 100,
                source: 'web',
              });
              return executed.result;
            },
          );

          const extText = extOut.content.trim();
          if (!extText && toolLogs.length === toolsBefore) {
            throw new BrainRequestError(`${candidateBrain} returned an empty reply.`, 502, 'PROVIDER_ERROR');
          }

          clearExternalBrainAuthInvalid(candidateBrain);
          if (extText) {
            emittedTokenThisAttempt = true;
            assistantText = extText;
            sendEvent('token', { text: extText });
          }
          brainUsed = candidateBrain;
          return true;
        }

        // Built-in Gemini Brain (with automatic rotation across all configured Gemini API keys)
        const geminiKeys = getGeminiApiKeys();
        if (geminiKeys.length === 0 || (!db.brains.gemini.enabled && preferredBrain !== 'gemini' && !forceExternal)) {
          if (!failedPrimaryBrain) failedPrimaryBrain = 'gemini';
          return false;
        }
        sendEvent('status', {
          stage: 'brain_attempt',
          brain: 'gemini',
          agent: resolvedAgent.name,
          detail: `Routing request to gemini (${resolvedAgent.name})`,
        });

        const contents: Content[] = history.map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }],
        }));
        contents.push({ role: 'user', parts: userParts });

        const isLocalOrActionIntent =
          /\b(open|launch|start|close|find|read|write|save|create|run|click|type|screenshot|screen|file|folder|dir|drive|desktop|downloads|documents|pictures|videos|music|notepad|chrome|word|excel|powerpoint|photoshop|vscode|vlc|obs|explorer|cmd|powershell|terminal|task|memory|design|theme|color|voice|brain|agent|conference|whatsapp|android|youtube|social)\b|ওপেন|খোল|চালু|বন্ধ|খুঁজ|ফাইল|ফোল্ডার|ড্রাইভ|ডেস্কটপ|ডাউনলোড|ডকুমেন্ট|সফটওয়্যার|অ্যাপ|কম্পিউটার|স্ক্রিন|লিখ|সেভ|তৈরি|কাজ|ডিজাইন|রঙ|কনফারেন্স/i.test(
            trimmedContent,
          );
        const hasUrls = /https?:\/\/[^\s]+/i.test(trimmedContent);
        const builtInTools: Array<Record<string, unknown>> = [];
        if (useSearch && !isLocalOrActionIntent) builtInTools.push({ googleSearch: {} });
        if (hasUrls && !isLocalOrActionIntent) builtInTools.push({ urlContext: {} });

        const tools = [
          ...builtInTools,
          { functionDeclarations: chatDeclarations },
        ];
        const hasServerSideTools = builtInTools.length > 0;

        let geminiKeyErr: unknown;
        let geminiSucceeded = false;

        for (let keyIdx = 0; keyIdx < geminiKeys.length; keyIdx++) {
          try {
            const ai = createGeminiClientForKey(geminiKeys[keyIdx]);
            const toolsBeforeKey = toolLogs.length;

            interface StreamAttemptSpec {
              model: string;
              config: Record<string, unknown>;
            }

            const buildAttemptSpecs = (allowTools: boolean): StreamAttemptSpec[] => {
              const specs: StreamAttemptSpec[] = [];
              const hasFullPrimary =
                (allowTools && hasServerSideTools) || resolvedThinking !== 'low';
              const activeToolsConfig = allowTools
                ? {
                    tools: hasServerSideTools ? tools : [{ functionDeclarations: chatDeclarations }],
                    ...(hasServerSideTools
                      ? { toolConfig: { includeServerSideToolInvocations: true } }
                      : {}),
                  }
                : {};

              if (hasFullPrimary) {
                specs.push({
                  model: GEMINI_CHAT_MODEL,
                  config: {
                    systemInstruction: systemPromptText,
                    thinkingConfig: { thinkingLevel: mapThinkingLevel(resolvedThinking) },
                    ...activeToolsConfig,
                  },
                });
              }

              // Fast low-latency Gemini 4 Hydrogen tier (most reliable for real-time voice/chat)
              specs.push({
                model: GEMINI_CHAT_MODEL,
                config: {
                  systemInstruction: systemPromptText,
                  thinkingConfig: { thinkingLevel: mapThinkingLevel('low') },
                  ...(allowTools ? { tools: [{ functionDeclarations: chatDeclarations }] } : {}),
                },
              });

              // Secondary Gemini Flash Lite tier
              specs.push({
                model: GEMINI_FALLBACK_MODEL,
                config: {
                  systemInstruction: systemPromptText,
                  ...(allowTools ? { tools: [{ functionDeclarations: chatDeclarations }] } : {}),
                },
              });

              return specs;
            };

            const executeTurnWithFallback = async (
              streamContents: Content[],
              allowFunctionCalls: boolean,
            ): Promise<{
              pendingCalls: Array<{ id?: string; name?: string; args?: Record<string, unknown> }>;
              turnContent?: Content;
            }> => {
              const specs = buildAttemptSpecs(allowFunctionCalls);
              let attemptErr: unknown;

              for (let sIdx = 0; sIdx < specs.length; sIdx++) {
                const spec = specs[sIdx];
                let emittedThisSpec = false;
                try {
                  const pendingCalls: Array<{
                    id?: string;
                    name?: string;
                    args?: Record<string, unknown>;
                  }> = [];
                  let turnContent: Content | undefined;

                  const stream = await ai.models.generateContentStream({
                    model: spec.model,
                    contents: streamContents,
                    config: spec.config,
                  });

                  for await (const chunk of stream) {
                    if (chunk.text) {
                      emittedThisSpec = true;
                      emittedTokenThisAttempt = true;
                      assistantText += chunk.text;
                      sendEvent('token', { text: chunk.text });
                    }
                    if (allowFunctionCalls && chunk.functionCalls?.length) {
                      for (const fc of chunk.functionCalls) {
                        pendingCalls.push({
                          id: fc.id,
                          name: fc.name,
                          args: (fc.args ?? {}) as Record<string, unknown>,
                        });
                      }
                    }
                    const candContent = chunk.candidates?.[0]?.content;
                    if (candContent) {
                      if (!turnContent) {
                        turnContent = {
                          role: candContent.role || 'model',
                          parts: [...(candContent.parts ?? [])],
                        };
                      } else if (candContent.parts?.length) {
                        turnContent.parts = [...(turnContent.parts ?? []), ...candContent.parts];
                      }
                    }
                    const sources = extractGroundingSources(
                      chunk.candidates?.[0]?.groundingMetadata?.groundingChunks as
                        | Array<{ web?: { uri?: string; title?: string } }>
                        | undefined,
                    );
                    for (const s of sources) {
                      if (!allSources.some((existing) => existing.uri === s.uri)) {
                        allSources.push(s);
                      }
                    }
                  }

                  return { pendingCalls, turnContent };
                } catch (err) {
                  attemptErr = err;
                  if (emittedThisSpec) {
                    throw err;
                  }
                  if (isQuotaOrRateLimitError(err)) {
                    if (spec.model === GEMINI_FALLBACK_MODEL || sIdx === specs.length - 1) {
                      throw err;
                    }
                    while (sIdx + 1 < specs.length && specs[sIdx + 1].model === spec.model) {
                      sIdx++;
                    }
                    continue;
                  }
                  const recoverable =
                    isTransientGeminiError(err) || isModelNotFoundOrUnsupportedError(err);
                  if (!recoverable || sIdx === specs.length - 1) {
                    throw err;
                  }
                  continue;
                }
              }

              throw attemptErr || new Error('Gemini stream failed.');
            };

            let workingContents: Content[] = [...contents];
            const MAX_TOOL_ROUNDS = 6;
            for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
              const allowMoreTools = round < MAX_TOOL_ROUNDS - 1;
              const turn = await executeTurnWithFallback(workingContents, allowMoreTools);
              if (!turn.pendingCalls.length || !turn.turnContent) {
                break;
              }

              const fnResponseParts: Part[] = [];
              for (const fc of turn.pendingCalls) {
                if (!fc.name) continue;
                const fnArgs = fc.args ?? {};
                const startDetail = describeToolStart(fc.name, fnArgs);
                sendEvent('tool_start', { name: fc.name, detail: startDetail });
                broadcastLiveToolActivity({
                  phase: 'start',
                  name: fc.name,
                  stage: `Tool · ${fc.name}`,
                  detail: startDetail,
                  source: 'web',
                });
                const { result, log } = await executeZaraToolAsync(fc.name, fnArgs, {
                  requestedBy: 'Web Chat (Gemini)',
                  channelType: 'web',
                  requestApproval: makeApprovalRequester((p) => sendEvent('approval', p)),
                  toolkits: resolvedAgent.toolkits,
                  onProgress: (ev) => {
                    sendEvent('tool_progress', { name: fc.name, ...ev });
                    broadcastLiveToolActivity({
                      phase: 'progress',
                      name: fc.name!,
                      stage: ev.stage,
                      detail: ev.detail,
                      progressPct: ev.progressPct,
                      speakHint: ev.speakHint,
                      source: 'web',
                    });
                  },
                });
                toolLogs.push(log);
                sendEvent('tool', { actions: [log] });
                broadcastLiveToolActivity({
                  phase: 'done',
                  name: fc.name,
                  stage: `Tool · ${fc.name}`,
                  detail: log.summary,
                  progressPct: 100,
                  source: 'web',
                });
                fnResponseParts.push({
                  functionResponse: {
                    id: fc.id,
                    name: fc.name,
                    response: result,
                  },
                });
              }

              workingContents = [
                ...workingContents,
                turn.turnContent,
                { role: 'user', parts: fnResponseParts },
              ];
            }

            if (!assistantText.trim() && toolLogs.length > toolsBeforeKey) {
              await executeTurnWithFallback(workingContents, false);
            }

            if (!assistantText.trim() && toolLogs.length === toolsBeforeKey) {
              throw new Error('Gemini returned an empty response.');
            }

            geminiSucceeded = true;
            break;
          } catch (keyErr) {
            geminiKeyErr = keyErr;
            if (emittedTokenThisAttempt) {
              throw keyErr;
            }
            if (keyIdx + 1 < geminiKeys.length) {
              continue;
            }
            continue;
          }
        }

        if (!geminiSucceeded) {
          throw geminiKeyErr || new Error('All configured Gemini API keys failed.');
        }

        brainUsed = 'gemini';
        return true;
      } catch (err) {
        lastError = err;
        if (!failedPrimaryBrain) failedPrimaryBrain = candidateBrain;
        if (
          isExternalBrainId(candidateBrain) &&
          err instanceof BrainRequestError &&
          (err.code === 'INVALID_API_KEY' || err.code === 'PROVIDER_PAYMENT_REQUIRED')
        ) {
          markExternalBrainAuthInvalid(candidateBrain);
        }
        if (emittedTokenThisAttempt) {
          throw err;
        }
        const reason = formatGeminiError(err);
        brainFailures.push(`${candidateBrain}: ${reason}`);
        sendEvent('status', {
          stage: 'brain_failed',
          brain: candidateBrain,
          detail: `${candidateBrain} failed (${reason}) — checking backup brain`,
        });
        return false;
      }
    };

    for (const candidateBrain of executionOrder) {
      const done = await attemptBrainCandidate(candidateBrain, false);
      if (done) break;
    }

    if (!brainUsed && deferredAuthInvalid.length > 0) {
      for (const candidateBrain of deferredAuthInvalid) {
        const done = await attemptBrainCandidate(candidateBrain, true);
        if (done) break;
      }
    }

    if (!brainUsed) {
      if (brainFailures.length > 1) {
        const combined = new Error(brainFailures.join(' | '));
        combined.name = 'MultiBrainFailureError';
        throw combined;
      }
      throw lastError || new Error('No configured AI brain was able to answer. Configure secrets in Settings > API Keys.');
    }

    const failoverFrom =
      failedPrimaryBrain && failedPrimaryBrain !== brainUsed ? failedPrimaryBrain : undefined;

    const userMessage: ChatMessage = {
      id: makeId('msg'),
      threadId: thread.id,
      role: 'user',
      content: trimmedContent,
      attachments: attachmentMeta.length > 0 ? attachmentMeta : undefined,
      createdAt: now,
    };

    const fallbackFromToolLogs =
      toolLogs.length > 0
        ? toolLogs.map((t) => t.summary).join('। ')
        : 'আমি আপনার নির্দেশনা পেয়েছি।';

    const assistantMessage: ChatMessage = {
      id: makeId('msg'),
      threadId: thread.id,
      role: 'assistant',
      content: assistantText.trim() || fallbackFromToolLogs,
      replyMode: resolvedReplyMode,
      sources: allSources.length > 0 ? allSources : undefined,
      toolActions: toolLogs.length > 0 ? toolLogs : undefined,
      thinkingMode: resolvedThinking,
      brainUsed,
      failoverFrom,
      createdAt: new Date().toISOString(),
    };

    db.messages.push(userMessage, assistantMessage);

    if (
      thread.title === 'New Conversation' ||
      thread.title === 'Welcome to ZARA Workspace'
    ) {
      thread.title =
        trimmedContent.length > 48
          ? `${trimmedContent.slice(0, 48)}…`
          : trimmedContent;
    }
    thread.agentId = resolvedAgent.id;
    thread.updatedAt = new Date().toISOString();
    saveStore();

    const designUpdated = toolLogs.some((t) => t.name === 'update_zara_design');
    const selfDesignReport: SelfDesignTestReport | undefined = designUpdated
      ? runSelfDesignTests(db.settings.uiDesign || DEFAULT_UI_DESIGN)
      : undefined;

    sendEvent('done', {
      userMessage,
      assistantMessage,
      thread,
      memories: db.memories,
      tasks: db.tasks,
      settings: db.settings,
      brains: getBrainProvidersInfo(),
      agents: db.agents,
      remoteStatus: getPublicRemoteStatus(),
      selfUpdates: db.selfUpdates.slice(0, 25),
      companionState: getCompanionPresenceState(),
      brainUsed,
      failoverFrom,
      replyMode: resolvedReplyMode,
      selfDesignReport,
    });
    res.end();
  } catch (err) {
    const cleanMsg = formatGeminiError(err);
    sendEvent('error', {
      message: cleanMsg,
      code: isQuotaOrRateLimitError(err) ? 429 : 500,
    });
    res.end();
  }
});

// Voice Transcription (STT) with Multi-Provider + Multi-Key Failover
apiRouter.post('/voice/transcribe', async (req, res) => {
  try {
    recordUserActivity();
    const { audioBase64, mimeType, languageMode } = req.body as {
      audioBase64?: string;
      mimeType?: string;
      languageMode?: LanguageMode;
    };
    const cleanedBase64 = typeof audioBase64 === 'string' ? audioBase64.trim() : '';
    if (!cleanedBase64 || cleanedBase64.length < 40) {
      res.status(400).json({ error: 'Audio payload is required.' });
      return;
    }

    const result = await transcribeAudioBase64({
      audioBase64: cleanedBase64,
      mimeType,
      languageMode,
    });
    res.json(result);
  } catch (err) {
    const cleanMsg = formatGeminiError(err);
    res.status(isQuotaOrRateLimitError(err) ? 429 : 500).json({ error: cleanMsg });
  }
});

// Text-to-Speech (TTS) with Sweet, Soft Female-Only Voice Design & Multi-Provider Failover
apiRouter.post('/voice/tts', async (req, res) => {
  try {
    const { text, voiceName, style } = req.body as {
      text?: string;
      voiceName?: VoiceName;
      style?: string;
    };
    const db = getStore();
    const isBnDefault = db.settings.languageMode !== 'en';
    const result = await synthesizeFemaleSpeech({
      text: text || '',
      voiceName,
      defaultVoiceName: db.settings.voiceName,
      style,
      isBnDefault,
    });
    res.json(result);
  } catch (err) {
    const cleanMsg = formatGeminiError(err);
    res.status(isQuotaOrRateLimitError(err) ? 429 : 500).json({ error: cleanMsg });
  }
});

// Smart Tools: URL Context Analyzer (Gemini URL Context -> External Brain Failover)
apiRouter.post('/tools/url-analyze', async (req, res) => {
  try {
    const { url, question, preferredBrain } = req.body as {
      url?: string;
      question?: string;
      preferredBrain?: BrainProviderId;
    };
    if (!url || !url.trim()) {
      res.status(400).json({ error: 'Please provide a valid URL.' });
      return;
    }
    const prompt = question?.trim()
      ? `Analyze ${url.trim()} and answer: ${question.trim()}`
      : `Read ${url.trim()} and provide an executive summary, 5 key insights, and suggested next actions.`;

    if (isGeminiConfigured() && (!preferredBrain || preferredBrain === 'gemini')) {
      try {
        const result = await withGeminiKeyFailover(async (ai) => {
          const response = await withExponentialBackoff(() =>
            ai.models.generateContent({
              model: GEMINI_CHAT_MODEL,
              contents: prompt,
              config: {
                tools: [{ urlContext: {} }],
              },
            }),
          );
          return response.text || 'No content extracted.';
        });
        res.json({ result, brainUsed: 'gemini' });
        return;
      } catch {
        // fail over cleanly to external brain
      }
    }

    const out = await completeTextWithFailover({
      systemInstruction:
        'You are ZARA Web Analyst. Analyze the requested URL/topic carefully. If your active router cannot browse the live URL directly, state that clearly while giving the best possible structured guidance.',
      userPrompt: prompt,
      preferredBrain,
    });
    res.json({
      result: out.text || 'No content extracted.',
      brainUsed: out.brainUsed,
      failoverFrom: out.failoverFrom || (isGeminiConfigured() ? 'gemini' : undefined),
    });
  } catch (err) {
    const cleanMsg = formatGeminiError(err);
    res.status(isQuotaOrRateLimitError(err) ? 429 : 500).json({ error: cleanMsg });
  }
});

// Smart Tools: Authorized Public Network, DNS, TLS & Security Header Diagnostics
apiRouter.post('/tools/net-diagnostics', async (req, res) => {
  try {
    const target = String(req.body?.url || req.body?.target || '').trim();
    if (!target) {
      res.status(400).json({ error: 'Please enter a valid domain or public URL.' });
      return;
    }
    const report = await runPublicDiagnostics(target);
    res.json({ report });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Diagnostics failed.',
    });
  }
});

// Authorized Own-Node & Webhook Mesh Management
apiRouter.get('/mesh/nodes', (_req, res) => {
  res.json({ nodes: listMeshNodes() });
});

apiRouter.post('/mesh/nodes', async (req, res) => {
  try {
    const { name, url, kind, bearerToken, ownerConfirmed } = req.body as {
      name?: string;
      url?: string;
      kind?: 'server' | 'webhook' | 'smart_device';
      bearerToken?: string;
      ownerConfirmed?: boolean;
    };
    const node = await registerMeshNode({
      name: String(name || ''),
      url: String(url || ''),
      kind,
      bearerToken,
      ownerConfirmed: ownerConfirmed === true,
    });
    res.status(201).json({ node, nodes: listMeshNodes() });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Could not add authorized node.',
    });
  }
});

apiRouter.delete('/mesh/nodes/:id', (req, res) => {
  const ok = removeMeshNode(String(req.params.id));
  if (!ok) {
    res.status(404).json({ error: 'Authorized node not found.' });
    return;
  }
  res.json({ ok: true, nodes: listMeshNodes() });
});

apiRouter.post('/mesh/nodes/:id/ping', async (req, res) => {
  try {
    const node = await pingMeshNode(String(req.params.id));
    res.json({ node, nodes: listMeshNodes() });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Ping failed.',
    });
  }
});

apiRouter.post('/mesh/nodes/:id/dispatch', async (req, res) => {
  try {
    const { command, payload } = req.body as {
      command?: string;
      payload?: Record<string, unknown>;
    };
    const result = await dispatchMeshCommand({
      nodeId: String(req.params.id),
      command: String(command || ''),
      payload: payload && typeof payload === 'object' ? payload : undefined,
    });
    res.json({ ...result, nodes: listMeshNodes() });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Dispatch failed.',
    });
  }
});

// Smart Tools: Code Auditor (Multi-Brain + Multi-Key Failover)
apiRouter.post('/tools/code-review', async (req, res) => {
  try {
    const { code, focus, preferredBrain } = req.body as {
      code?: string;
      focus?: string;
      preferredBrain?: BrainProviderId;
    };
    if (!code?.trim()) {
      res.status(400).json({ error: 'Please paste code or technical text to review.' });
      return;
    }
    const out = await completeTextWithFailover({
      systemInstruction:
        'You are ZARA Code Architect. Provide a concise, actionable audit with concrete refactored code snippets.',
      userPrompt: `Focus: ${focus || 'Bugs, security, performance, and clean architecture'}\n\nCode:\n\`\`\`\n${code}\n\`\`\``,
      preferredBrain,
    });
    res.json({
      result: out.text || '',
      brainUsed: out.brainUsed,
      failoverFrom: out.failoverFrom,
    });
  } catch (err) {
    const cleanMsg = formatGeminiError(err);
    res.status(isQuotaOrRateLimitError(err) ? 429 : 500).json({ error: cleanMsg });
  }
});

// Smart Tools: Bilingual Translator (Multi-Brain + Multi-Key Failover)
apiRouter.post('/tools/translate', async (req, res) => {
  try {
    const { text, targetLanguage, preferredBrain } = req.body as {
      text?: string;
      targetLanguage?: 'English' | 'Bengali' | 'Banglish';
      preferredBrain?: BrainProviderId;
    };
    if (!text?.trim()) {
      res.status(400).json({ error: 'Please enter text to translate.' });
      return;
    }
    const out = await completeTextWithFailover({
      userPrompt: `Translate the following naturally into ${targetLanguage || 'Bengali'}. Preserve tone, technical terms, and clarity:\n\n${text}`,
      preferredBrain,
    });
    res.json({
      result: out.text || '',
      brainUsed: out.brainUsed,
      failoverFrom: out.failoverFrom,
    });
  } catch (err) {
    const cleanMsg = formatGeminiError(err);
    res.status(isQuotaOrRateLimitError(err) ? 429 : 500).json({ error: cleanMsg });
  }
});

// Smart Tools: Goal to Structured Tasks (Multi-Brain + Multi-Key Failover)
apiRouter.post('/tools/plan-goal', async (req, res) => {
  try {
    const { goal, addToTasks, preferredBrain } = req.body as {
      goal?: string;
      addToTasks?: boolean;
      preferredBrain?: BrainProviderId;
    };
    if (!goal?.trim()) {
      res.status(400).json({ error: 'Please enter a goal to break down.' });
      return;
    }

    type PlanPayload = {
      planSummary?: string;
      steps?: Array<{ title: string; notes: string; priority: string; dueLabel?: string }>;
    };

    const executionOrder = getBrainExecutionOrder(preferredBrain);
    let parsed: PlanPayload | undefined;
    let brainUsed: BrainProviderId | undefined;
    let failedPrimary: BrainProviderId | undefined;
    let lastError: unknown;

    for (const candidate of executionOrder) {
      try {
        if (isExternalBrainId(candidate)) {
          if (!canTryExternalBrain(candidate, preferredBrain === candidate)) {
            if (!failedPrimary) failedPrimary = candidate;
            continue;
          }
          const adapter = getExternalAdapter(candidate)!;
          const resp = await adapter.completeChat({
            messages: [
              {
                role: 'system',
                content:
                  'Return ONLY a valid JSON object matching {"planSummary": string, "steps": [{"title": string, "notes": string, "priority": "low"|"medium"|"high", "dueLabel": string}]}. No markdown wrappers.',
              },
              {
                role: 'user',
                content: `Break this goal into 4 to 6 concrete, ordered action steps: "${goal.trim()}"`,
              },
            ],
          });
          parsed = extractJsonObject<PlanPayload>(resp.content);
          brainUsed = candidate;
          break;
        }

        if (!isGeminiConfigured()) {
          if (!failedPrimary) failedPrimary = 'gemini';
          continue;
        }

        const rawJson = await withGeminiKeyFailover(async (ai) => {
          const runPlan = async (model: string) =>
            ai.models.generateContent({
              model,
              contents: `Break this goal into 4 to 6 concrete, ordered action steps: "${goal.trim()}"`,
              config: {
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    planSummary: { type: Type.STRING },
                    steps: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          title: { type: Type.STRING },
                          notes: { type: Type.STRING },
                          priority: { type: Type.STRING },
                          dueLabel: { type: Type.STRING },
                        },
                        required: ['title', 'notes', 'priority'],
                      },
                    },
                  },
                  required: ['planSummary', 'steps'],
                },
              },
            });

          try {
            const resp = await withExponentialBackoff(() => runPlan(GEMINI_CHAT_MODEL), 1, 700);
            return resp.text || '{}';
          } catch (err) {
            if (isQuotaOrRateLimitError(err) || isTransientGeminiError(err)) {
              const resp = await runPlan(GEMINI_FALLBACK_MODEL);
              return resp.text || '{}';
            }
            throw err;
          }
        });

        parsed = extractJsonObject<PlanPayload>(rawJson);
        brainUsed = 'gemini';
        break;
      } catch (err) {
        lastError = err;
        if (!failedPrimary) failedPrimary = candidate;
        continue;
      }
    }

    if (!parsed || !brainUsed) {
      throw lastError || new Error('All configured AI brains failed to generate a plan.');
    }

    const createdTasks = [];
    if (addToTasks && parsed.steps?.length) {
      const db = getStore();
      const now = new Date().toISOString();
      for (const step of parsed.steps) {
        const prio =
          step.priority === 'high' || step.priority === 'low' ? step.priority : 'medium';
        const task = {
          id: makeId('task'),
          title: step.title,
          notes: step.notes,
          priority: prio as 'low' | 'medium' | 'high',
          status: 'todo' as const,
          dueLabel: step.dueLabel || 'Planned',
          createdAt: now,
        };
        db.tasks.unshift(task);
        createdTasks.push(task);
      }
      saveStore();
    }

    res.json({
      planSummary: parsed.planSummary || '',
      steps: parsed.steps || [],
      createdTasks,
      brainUsed,
      failoverFrom: failedPrimary && failedPrimary !== brainUsed ? failedPrimary : undefined,
    });
  } catch (err) {
    const cleanMsg = formatGeminiError(err);
    res.status(isQuotaOrRateLimitError(err) ? 429 : 500).json({ error: cleanMsg });
  }
});

// Media Studio: Image Generation (OmniRoute / FreeLLMAPI External Brains with Auto Failover)
apiRouter.post('/media/image', async (req, res) => {
  try {
    const { prompt, aspectRatio, preferredBrain } = req.body as {
      prompt?: string;
      aspectRatio?: string;
      preferredBrain?: BrainProviderId;
    };
    const cleanPrompt = (prompt || '').trim();
    if (!cleanPrompt) {
      res.status(400).json({ error: 'Please enter a prompt describing the image you want to create.' });
      return;
    }
    const allowedRatios = ['1:1', '16:9', '9:16', '4:3', '3:4'];
    const safeRatio = aspectRatio && allowedRatios.includes(aspectRatio) ? aspectRatio : '1:1';

    const result = await generateImageWithFailover({
      prompt: cleanPrompt.slice(0, 2000),
      aspectRatio: safeRatio,
      preferredBrain:
        preferredBrain && isExternalBrainId(preferredBrain) ? preferredBrain : undefined,
    });

    res.json(result);
  } catch (err) {
    if (err instanceof BrainRequestError) {
      res.status(err.statusCode || 502).json({ error: err.message, code: err.code });
      return;
    }
    const cleanMsg = formatGeminiError(err);
    res.status(500).json({ error: cleanMsg });
  }
});

// Media Studio: Video Generation (OmniRoute / FreeLLMAPI External Brains with Auto Failover)
apiRouter.post('/media/video', async (req, res) => {
  try {
    const { prompt, aspectRatio, duration, preferredBrain } = req.body as {
      prompt?: string;
      aspectRatio?: string;
      duration?: string;
      preferredBrain?: BrainProviderId;
    };
    const cleanPrompt = (prompt || '').trim();
    if (!cleanPrompt) {
      res.status(400).json({ error: 'Please enter a prompt describing the video scene.' });
      return;
    }
    const allowedRatios = ['16:9', '9:16', '1:1'];
    const safeRatio = aspectRatio && allowedRatios.includes(aspectRatio) ? aspectRatio : '16:9';
    const safeDuration = duration === '10s' ? '10s' : '5s';

    const result = await generateVideoWithFailover({
      prompt: cleanPrompt.slice(0, 2000),
      aspectRatio: safeRatio,
      duration: safeDuration,
      preferredBrain:
        preferredBrain && isExternalBrainId(preferredBrain) ? preferredBrain : undefined,
    });

    res.json(result);
  } catch (err) {
    if (err instanceof BrainRequestError) {
      res.status(err.statusCode || 502).json({ error: err.message, code: err.code });
      return;
    }
    const cleanMsg = formatGeminiError(err);
    res.status(500).json({ error: cleanMsg });
  }
});

// Visual Hub: Interactive Architecture & Concept Blueprint Generator (Multi-Brain Failover)
apiRouter.post('/visual-hub', async (req, res) => {
  try {
    const { prompt, preferredBrain } = req.body as {
      prompt?: string;
      preferredBrain?: BrainProviderId;
    };
    if (!prompt?.trim()) {
      res.status(400).json({ error: 'Please describe what you want ZARA to visualize.' });
      return;
    }

    const executionOrder = getBrainExecutionOrder(preferredBrain);
    let blueprint: Record<string, unknown> | undefined;
    let brainUsed: BrainProviderId | undefined;
    let failedPrimary: BrainProviderId | undefined;
    let lastError: unknown;

    for (const candidate of executionOrder) {
      try {
        if (isExternalBrainId(candidate)) {
          if (!canTryExternalBrain(candidate, preferredBrain === candidate)) {
            if (!failedPrimary) failedPrimary = candidate;
            continue;
          }
          const adapter = getExternalAdapter(candidate)!;
          const resp = await adapter.completeChat({
            messages: [
              {
                role: 'system',
                content:
                  'Return ONLY a valid JSON object matching {"title": string, "subtitle": string, "spokenSummary": string, "nodes": [{"id": string, "label": string, "detail": string, "tier": 0|1|2, "accent": "cyan"|"blue"|"emerald"}], "edges": [{"from": string, "to": string, "label": string}]}.',
              },
              {
                role: 'user',
                content: `Create a clean, structured interactive system/concept diagram with 5 to 7 nodes across tiers 0, 1, 2 for: "${prompt.trim()}"`,
              },
            ],
          });
          blueprint = extractJsonObject(resp.content);
          brainUsed = candidate;
          break;
        }

        if (!isGeminiConfigured()) {
          if (!failedPrimary) failedPrimary = 'gemini';
          continue;
        }

        const rawJson = await withGeminiKeyFailover(async (ai) => {
          const runBlueprint = async (model: string) =>
            ai.models.generateContent({
              model,
              contents: `Create a clean, structured interactive system/concept diagram for: "${prompt.trim()}".
Include 5 to 7 concise nodes arranged across tiers 0, 1, 2 (from input/top to output/bottom), meaningful directed edges between node ids, and a 2-sentence spoken explanation (in the same language as the prompt).`,
              config: {
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    subtitle: { type: Type.STRING },
                    spokenSummary: { type: Type.STRING },
                    nodes: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          id: { type: Type.STRING },
                          label: { type: Type.STRING },
                          detail: { type: Type.STRING },
                          tier: { type: Type.INTEGER },
                          accent: { type: Type.STRING },
                        },
                        required: ['id', 'label', 'detail', 'tier'],
                      },
                    },
                    edges: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          from: { type: Type.STRING },
                          to: { type: Type.STRING },
                          label: { type: Type.STRING },
                        },
                        required: ['from', 'to'],
                      },
                    },
                  },
                  required: ['title', 'subtitle', 'spokenSummary', 'nodes', 'edges'],
                },
              },
            });

          try {
            const resp = await withExponentialBackoff(() => runBlueprint(GEMINI_CHAT_MODEL), 1, 700);
            return resp.text || '{}';
          } catch (err) {
            if (isQuotaOrRateLimitError(err) || isTransientGeminiError(err)) {
              const resp = await runBlueprint(GEMINI_FALLBACK_MODEL);
              return resp.text || '{}';
            }
            throw err;
          }
        });

        blueprint = extractJsonObject(rawJson);
        brainUsed = 'gemini';
        break;
      } catch (err) {
        lastError = err;
        if (!failedPrimary) failedPrimary = candidate;
        continue;
      }
    }

    if (!blueprint || !brainUsed) {
      throw lastError || new Error('All configured AI brains failed to build visual blueprint.');
    }

    res.json({
      blueprint,
      brainUsed,
      failoverFrom: failedPrimary && failedPrimary !== brainUsed ? failedPrimary : undefined,
    });
  } catch (err) {
    const cleanMsg = formatGeminiError(err);
    res.status(isQuotaOrRateLimitError(err) ? 429 : 500).json({ error: cleanMsg });
  }
});

// Memory Core CRUD
apiRouter.post('/memories', (req, res) => {
  const db = getStore();
  const title = String(req.body?.title || '').trim();
  const content = String(req.body?.content || '').trim();
  const category = (req.body?.category || 'personal') as MemoryCategory;
  if (!title || !content) {
    res.status(400).json({ error: 'Title and content are required.' });
    return;
  }
  const memory = {
    id: makeId('mem'),
    title,
    content,
    category,
    pinned: Boolean(req.body?.pinned ?? true),
    createdAt: new Date().toISOString(),
  };
  db.memories.unshift(memory);
  saveStore();
  res.status(201).json({ memory, memories: db.memories });
});

apiRouter.patch('/memories/:id', (req, res) => {
  const db = getStore();
  const mem = db.memories.find((m) => m.id === req.params.id);
  if (!mem) {
    res.status(404).json({ error: 'Memory not found.' });
    return;
  }
  if (typeof req.body?.pinned === 'boolean') mem.pinned = req.body.pinned;
  if (typeof req.body?.title === 'string') mem.title = req.body.title.trim();
  if (typeof req.body?.content === 'string') mem.content = req.body.content.trim();
  if (typeof req.body?.category === 'string') mem.category = req.body.category as MemoryCategory;
  saveStore();
  res.json({ memories: db.memories });
});

apiRouter.delete('/memories/:id', (req, res) => {
  const db = getStore();
  db.memories = db.memories.filter((m) => m.id !== req.params.id);
  saveStore();
  res.json({ memories: db.memories });
});

// Agents CRUD
apiRouter.post('/agents', (req, res) => {
  try {
    const agent = createAgentProfile({
      name: req.body?.name,
      role: req.body?.role,
      description: req.body?.description,
      systemPrompt: req.body?.systemPrompt,
      toolkits: req.body?.toolkits,
      defaultSearch: req.body?.defaultSearch,
      defaultThinking: req.body?.defaultThinking,
      voiceName: req.body?.voiceName,
    });
    res.status(201).json({ agent, agents: getStore().agents });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not create the agent.' });
  }
});

apiRouter.delete('/agents/:id', (req, res) => {
  const db = getStore();
  db.agents = db.agents.filter((a) => !a.isCustom || a.id !== req.params.id);
  saveStore();
  res.json({ agents: db.agents });
});

apiRouter.patch('/agents/:id', (req, res) => {
  const updated = updateAgentProfile(String(req.params.id), req.body || {});
  if (!updated) {
    res.status(404).json({ error: 'Agent not found.' });
    return;
  }
  res.json({ agent: updated, agents: getStore().agents });
});

apiRouter.post('/agents/:id/delegate', async (req, res) => {
  try {
    const task = String(req.body?.task || '').trim();
    if (!task) {
      res.status(400).json({ error: 'Delegated task is required.' });
      return;
    }
    const out = await executeZaraToolAsync(
      'delegate_to_agent',
      {
        agent: String(req.params.id),
        task,
        yt_action: req.body?.ytAction,
        language: req.body?.language,
        format: req.body?.format,
      },
      { requestedBy: 'ZARA Master Control', channelType: 'web' },
    );
    res.json({ ...out, agents: getStore().agents, ytProjects: listYtProjects() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Agent delegation failed.' });
  }
});

// YT Agent Creator Studio Endpoints
apiRouter.get('/yt-studio/projects', (_req, res) => {
  res.json({ projects: listYtProjects() });
});

apiRouter.post('/yt-studio/projects', async (req, res) => {
  try {
    const { topic, language, format, tone, sceneCount, preferredBrain } = req.body as {
      topic?: string;
      language?: 'bn' | 'en';
      format?: '16:9' | '9:16';
      tone?: string;
      sceneCount?: number;
      preferredBrain?: BrainProviderId;
    };
    const out = await createYtProjectFromAi({
      topic: String(topic || ''),
      language,
      format,
      tone,
      sceneCount,
      preferredBrain,
    });
    res.status(201).json({ ...out, projects: listYtProjects() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not create YT project.' });
  }
});

apiRouter.patch('/yt-studio/projects/:id', (req, res) => {
  try {
    const project = updateYtProject(String(req.params.id), req.body || {});
    res.json({ project, projects: listYtProjects() });
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Project not found.' });
  }
});

apiRouter.delete('/yt-studio/projects/:id', (req, res) => {
  const ok = deleteYtProject(String(req.params.id));
  if (!ok) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  res.json({ ok: true, projects: listYtProjects() });
});

apiRouter.post('/yt-studio/projects/:id/character-visual', async (req, res) => {
  try {
    const out = await generateYtCharacterVisual(
      String(req.params.id),
      String(req.body?.characterId || ''),
    );
    res.json({ ...out, projects: listYtProjects() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Character visual failed.' });
  }
});

apiRouter.post('/yt-studio/projects/:id/scene-visual', async (req, res) => {
  try {
    const out = await generateYtSceneVisual(
      String(req.params.id),
      String(req.body?.sceneId || ''),
    );
    res.json({ ...out, projects: listYtProjects() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Scene visual failed.' });
  }
});

apiRouter.post('/yt-studio/projects/:id/scene-video', async (req, res) => {
  try {
    const out = await generateYtSceneVideoClip(
      String(req.params.id),
      String(req.body?.sceneId || ''),
    );
    res.json({ ...out, projects: listYtProjects() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Scene video failed.' });
  }
});

apiRouter.post('/yt-studio/projects/:id/thumbnail', async (req, res) => {
  try {
    const out = await generateYtThumbnailVisual(
      String(req.params.id),
      typeof req.body?.prompt === 'string' ? req.body.prompt : undefined,
    );
    res.json({ ...out, projects: listYtProjects() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Thumbnail generation failed.' });
  }
});

apiRouter.post('/yt-studio/projects/:id/voiceover', async (req, res) => {
  try {
    const out = await generateYtProjectVoiceover(String(req.params.id), {
      sceneId: typeof req.body?.sceneId === 'string' ? req.body.sceneId : undefined,
      voiceName: typeof req.body?.voiceName === 'string' ? (req.body.voiceName as VoiceName) : undefined,
    });
    res.json({ ...out, projects: listYtProjects() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Voiceover generation failed.' });
  }
});

apiRouter.post('/yt-studio/projects/:id/optimize-seo', async (req, res) => {
  try {
    const out = await optimizeYtProjectSeo(
      String(req.params.id),
      typeof req.body?.focus === 'string' ? req.body.focus : undefined,
      req.body?.preferredBrain,
    );
    res.json({ ...out, projects: listYtProjects() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'SEO optimization failed.' });
  }
});

// ============================================================================
// Social Media Hub & Multi-Platform Social Agent API
// ============================================================================

apiRouter.get('/social/platforms', (_req, res) => {
  res.json({
    platforms: listSocialPlatforms(),
    accounts: listSocialAccounts(),
    posts: listSocialPosts(),
  });
});

apiRouter.get('/social/accounts', (_req, res) => {
  res.json({ accounts: listSocialAccounts(), platforms: listSocialPlatforms() });
});

apiRouter.get('/social/oauth/:platform/url', (req, res) => {
  const platform = String(req.params.platform || '').toLowerCase() as SocialPlatformId;
  if (!VALID_SOCIAL_PLATFORMS.has(platform)) {
    res.status(400).json({ error: 'Unsupported social platform.' });
    return;
  }
  try {
    const flow = beginSocialOAuthFlow(platform);
    const isHttps = req.secure || req.header('x-forwarded-proto') === 'https';
    res.cookie(SOCIAL_STATE_COOKIE_NAME, flow.nonce, {
      httpOnly: true,
      secure: isHttps,
      sameSite: isHttps ? 'none' : 'lax',
      path: '/auth/social',
      maxAge: 10 * 60 * 1000,
    });
    res.json({ url: flow.url, redirectUri: flow.redirectUri });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not initiate OAuth.' });
  }
});

apiRouter.post('/social/accounts', async (req, res) => {
  try {
    const {
      platform,
      accountName,
      handle,
      externalAccountId,
      accessToken,
      webhookUrl,
      note,
    } = req.body as {
      platform?: SocialPlatformId;
      accountName?: string;
      handle?: string;
      externalAccountId?: string;
      accessToken?: string;
      webhookUrl?: string;
      note?: string;
    };
    if (!platform || !VALID_SOCIAL_PLATFORMS.has(platform)) {
      res.status(400).json({ error: 'Valid social platform is required.' });
      return;
    }
    const out = await connectSocialAccountByToken({
      platform,
      accountName: accountName || '',
      handle: handle || '',
      externalAccountId,
      accessToken,
      webhookUrl,
      note,
    });
    res.status(201).json({ ...out, accounts: listSocialAccounts() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not connect account.' });
  }
});

apiRouter.post('/social/accounts/:id/verify', async (req, res) => {
  try {
    const out = await verifySocialAccountConnection(String(req.params.id));
    res.json({ ...out, accounts: listSocialAccounts() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Verification failed.' });
  }
});

apiRouter.delete('/social/accounts/:id', (req, res) => {
  const removed = disconnectSocialAccount(String(req.params.id));
  if (!removed) {
    res.status(404).json({ error: 'Social account not found.' });
    return;
  }
  res.json({ ok: true, accounts: listSocialAccounts() });
});

apiRouter.get('/social/posts', (_req, res) => {
  res.json({ posts: listSocialPosts() });
});

apiRouter.post('/social/posts/generate', async (req, res) => {
  try {
    const { topic, accountIds, language, tone, mediaUrl, scheduledAt, preferredBrain } = req.body as {
      topic?: string;
      accountIds?: string[];
      language?: 'bn' | 'en';
      tone?: string;
      mediaUrl?: string;
      scheduledAt?: string;
      preferredBrain?: BrainProviderId;
    };
    const out = await generateSocialCampaignWithAi({
      topic: topic || '',
      accountIds,
      language,
      tone,
      mediaUrl,
      scheduledAt,
      preferredBrain,
    });
    res.status(201).json({ ...out, posts: listSocialPosts() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Campaign draft failed.' });
  }
});

apiRouter.patch('/social/posts/:id/variant', (req, res) => {
  const { accountId, text, hashtags, scheduledAt, mediaUrl } = req.body as {
    accountId?: string;
    text?: string;
    hashtags?: string[];
    scheduledAt?: string;
    mediaUrl?: string;
  };
  if (!accountId) {
    res.status(400).json({ error: 'accountId is required.' });
    return;
  }
  const post = updateSocialPostVariant(String(req.params.id), accountId, {
    text,
    hashtags,
    scheduledAt,
    mediaUrl,
  });
  if (!post) {
    res.status(404).json({ error: 'Social post not found.' });
    return;
  }
  res.json({ post, posts: listSocialPosts() });
});

apiRouter.post('/social/posts/:id/publish', async (req, res) => {
  try {
    const accountIds = Array.isArray(req.body?.accountIds) ? (req.body.accountIds as string[]) : undefined;
    const out = await publishSocialPostNow(String(req.params.id), accountIds);
    res.json({ ...out, posts: listSocialPosts() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Publish failed.' });
  }
});

apiRouter.delete('/social/posts/:id', (req, res) => {
  const removed = deleteSocialPost(String(req.params.id));
  if (!removed) {
    res.status(404).json({ error: 'Social post not found.' });
    return;
  }
  res.json({ ok: true, posts: listSocialPosts() });
});

// ============================================================================
// Multi-Agent Live Conference Room API (Boss ZARA + All Specialist Agents)
// ============================================================================

apiRouter.get('/conference', (_req, res) => {
  res.json({ conferences: listConferences() });
});

apiRouter.post('/conference/open', async (req, res) => {
  try {
    const { topic, includePaused, runRollCall, language, preferredBrain } = req.body as {
      topic?: string;
      includePaused?: boolean;
      runRollCall?: boolean;
      language?: 'bn' | 'en';
      preferredBrain?: BrainProviderId;
    };
    const session = await createOrOpenConference({
      topic,
      includePaused,
      runRollCall,
      language,
      preferredBrain,
    });
    res.status(201).json({ session, conferences: listConferences() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not open conference.' });
  }
});

apiRouter.post('/conference/:id/add-all', async (req, res) => {
  try {
    const session = await addAllAgentsToConference(String(req.params.id));
    res.json({ session, conferences: listConferences() });
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Conference not found.' });
  }
});

apiRouter.post('/conference/:id/participant', (req, res) => {
  try {
    const { agentId, present } = req.body as { agentId?: string; present?: boolean };
    if (!agentId) {
      res.status(400).json({ error: 'agentId is required.' });
      return;
    }
    const session = toggleConferenceParticipant(
      String(req.params.id),
      agentId,
      present !== false,
    );
    res.json({ session, conferences: listConferences() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Update failed.' });
  }
});

apiRouter.post('/conference/:id/roll-call', async (req, res) => {
  try {
    const { language, preferredBrain } = req.body as {
      language?: 'bn' | 'en';
      preferredBrain?: BrainProviderId;
    };
    const session = await runConferenceRollCall(
      String(req.params.id),
      language === 'en' ? 'en' : 'bn',
      preferredBrain,
    );
    res.json({ session, conferences: listConferences() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Roll call failed.' });
  }
});

apiRouter.post('/conference/:id/turn', async (req, res) => {
  try {
    const { content, targetAgentIds, language, preferredBrain } = req.body as {
      content?: string;
      targetAgentIds?: string[];
      language?: 'bn' | 'en';
      preferredBrain?: BrainProviderId;
    };
    const out = await submitConferenceUserTurn(String(req.params.id), {
      content: content || '',
      targetAgentIds,
      language,
      preferredBrain,
    });
    res.json({ ...out, conferences: listConferences() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Conference turn failed.' });
  }
});

apiRouter.post('/conference/:id/assign', async (req, res) => {
  try {
    const { agentId, taskTitle, details, runImmediately, language, preferredBrain } = req.body as {
      agentId?: string;
      taskTitle?: string;
      details?: string;
      runImmediately?: boolean;
      language?: 'bn' | 'en';
      preferredBrain?: BrainProviderId;
    };
    const out = await assignTaskInConference(String(req.params.id), {
      agentId: agentId || '',
      taskTitle: taskTitle || '',
      details,
      runImmediately,
      language,
      preferredBrain,
    });
    const db = getStore();
    res.json({
      ...out,
      conferences: listConferences(),
      tasks: db.tasks,
      ytProjects: db.ytProjects,
      socialPosts: db.socialPosts,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Assignment failed.' });
  }
});

apiRouter.post('/conference/:id/end', (req, res) => {
  const session = endConferenceSession(String(req.params.id));
  if (!session) {
    res.status(404).json({ error: 'Conference not found.' });
    return;
  }
  res.json({ session, conferences: listConferences() });
});

apiRouter.get('/conference/:id', (req, res) => {
  const session = getConference(String(req.params.id));
  if (!session) {
    res.status(404).json({ error: 'Conference not found.' });
    return;
  }
  res.json({ session });
});

// Tasks CRUD
apiRouter.post('/tasks', (req, res) => {
  const db = getStore();
  const title = String(req.body?.title || '').trim();
  if (!title) {
    res.status(400).json({ error: 'Task title is required.' });
    return;
  }
  const task = {
    id: makeId('task'),
    title,
    notes: String(req.body?.notes || ''),
    priority: (req.body?.priority || 'medium') as 'low' | 'medium' | 'high',
    status: 'todo' as const,
    dueLabel: req.body?.dueLabel ? String(req.body.dueLabel) : undefined,
    createdAt: new Date().toISOString(),
  };
  db.tasks.unshift(task);
  saveStore();
  res.status(201).json({ task, tasks: db.tasks });
});

apiRouter.patch('/tasks/:id', (req, res) => {
  const db = getStore();
  const task = db.tasks.find((t) => t.id === req.params.id);
  if (!task) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  if (req.body?.status === 'todo' || req.body?.status === 'done') {
    task.status = req.body.status;
  }
  if (typeof req.body?.title === 'string') task.title = req.body.title;
  saveStore();
  res.json({ tasks: db.tasks });
});

apiRouter.delete('/tasks/:id', (req, res) => {
  const db = getStore();
  db.tasks = db.tasks.filter((t) => t.id !== req.params.id);
  saveStore();
  res.json({ tasks: db.tasks });
});

// Knowledge Vault Files
apiRouter.post('/files', async (req, res) => {
  try {
    const db = getStore();
    const { name, mimeType, size, textContent, dataBase64, autoSummarize } = req.body as {
      name: string;
      mimeType: string;
      size: number;
      textContent?: string;
      dataBase64?: string;
      autoSummarize?: boolean;
    };
    if (!name) {
      res.status(400).json({ error: 'File name is required.' });
      return;
    }

    let summary = '';
    if (autoSummarize) {
      try {
        if (textContent) {
          const out = await completeTextWithFailover({
            userPrompt: `Summarize this document (${name}) in 2 concise sentences:\n\n${textContent.slice(0, 12000)}`,
          });
          summary = out.text.trim();
        } else if (dataBase64 && isGeminiConfigured()) {
          summary = await withGeminiKeyFailover(async (ai) => {
            const resp = await ai.models.generateContent({
              model: GEMINI_CHAT_MODEL,
              contents: {
                parts: [
                  { inlineData: { mimeType: mimeType || 'image/png', data: dataBase64 } },
                  { text: `Describe or summarize this file (${name}) in 2 concise sentences.` },
                ],
              },
              config: { thinkingConfig: { thinkingLevel: mapThinkingLevel('low') } },
            });
            return (resp.text || '').trim();
          });
        }
      } catch (e) {
        console.warn('Auto summarize skipped:', e);
      }
    }

    const file = {
      id: makeId('file'),
      name,
      mimeType: mimeType || 'text/plain',
      size: Number(size || 0),
      textContent,
      dataBase64,
      summary,
      createdAt: new Date().toISOString(),
    };
    db.files.unshift(file);
    saveStore();
    res.status(201).json({ file: { ...file, dataBase64: undefined }, files: db.files.map((f) => ({ ...f, dataBase64: undefined })) });
  } catch (err) {
    res.status(500).json({ error: formatGeminiError(err) });
  }
});

apiRouter.delete('/files/:id', (req, res) => {
  const db = getStore();
  db.files = db.files.filter((f) => f.id !== req.params.id);
  saveStore();
  res.json({ files: db.files.map((f) => ({ ...f, dataBase64: undefined })) });
});

// Settings & Reset
apiRouter.patch('/settings', (req, res) => {
  const db = getStore();
  const body = (req.body ?? {}) as Record<string, unknown>;
  const { uiDesign: incomingUiDesign, ...rest } = body;

  db.settings = {
    ...db.settings,
    ...rest,
    ...(rest.outputMode === 'voice' || rest.outputMode === 'text'
      ? { outputMode: rest.outputMode }
      : {}),
  };

  let selfDesignReport: SelfDesignTestReport | undefined;
  if (incomingUiDesign && typeof incomingUiDesign === 'object') {
    const outcome = applyUiDesignUpdate(
      incomingUiDesign as Record<string, unknown>,
      'Settings Console',
    );
    selfDesignReport = outcome.testReport;
  }

  saveStore();
  res.json({ settings: db.settings, selfDesignReport });
});

apiRouter.post('/self-design/verify', (req, res) => {
  const db = getStore();
  const shouldReset = req.body?.reset === true;
  if (shouldReset) {
    const outcome = applyUiDesignUpdate({ reset: true }, 'Settings Console');
    res.json({
      ok: outcome.ok,
      uiDesign: outcome.uiDesign,
      testReport: outcome.testReport,
      settings: db.settings,
      selfUpdates: db.selfUpdates.slice(0, 25),
    });
    return;
  }
  const activeDesign = {
    ...DEFAULT_UI_DESIGN,
    ...(db.settings.uiDesign ?? {}),
  };
  const testReport = runSelfDesignTests(activeDesign);
  res.json({
    ok: testReport.passed,
    uiDesign: activeDesign,
    testReport,
    settings: db.settings,
  });
});

apiRouter.post('/reset', (_req, res) => {
  const db = resetStore();
  res.json({
    geminiConfigured: isGeminiConfigured(),
    brains: getBrainProvidersInfo(),
    threads: db.threads,
    activeThreadId: db.threads[0]?.id ?? '',
    messages: db.messages,
    memories: db.memories,
    agents: db.agents,
    tasks: db.tasks,
    files: db.files,
    settings: db.settings,
    remoteStatus: getPublicRemoteStatus(),
    callLogs: db.callLogs.slice(0, 20),
    deviceActionLogs: db.deviceActionLogs.slice(0, 25),
    selfUpdates: db.selfUpdates.slice(0, 25),
    ytProjects: db.ytProjects,
    socialAccounts: db.socialAccounts,
    socialPosts: db.socialPosts,
    conferences: db.conferences,
  });
});

// Self-Update Audit History
apiRouter.get('/self-updates', (_req, res) => {
  const db = getStore();
  res.json({ selfUpdates: db.selfUpdates.slice(0, 40) });
});

apiRouter.delete('/self-updates', (_req, res) => {
  const db = getStore();
  db.selfUpdates = [];
  saveStore();
  res.json({ selfUpdates: [] });
});

// ============================================================================
// Android Remote Access, Proactive Calling & Meta WhatsApp Cloud Bridge
// ============================================================================

apiRouter.post('/approvals/:id', (req, res) => {
  const ok = resolveApproval(String(req.params.id), req.body?.approve === true);
  res.status(ok ? 200 : 404).json({ ok });
});

apiRouter.get('/remote/status', (req, res) => {
  const db = getStore();
  const status = getPublicRemoteStatus(req);
  if (!isLocalRequest(req) && !hasValidToken(req)) {
    // Not unlocked: only what the unlock screen needs, no logs, phone number or telemetry.
    res.json({
      remoteStatus: {
        ...status,
        defaultPhoneNumber: '',
        connectedDevicesCount: 0,
        pairedDevices: undefined,
        lanUrls: undefined,
        latestTelemetry: undefined,
      },
      callLogs: [],
      deviceActionLogs: [],
    });
    return;
  }
  res.json({
    remoteStatus: status,
    callLogs: db.callLogs.slice(0, 20),
    deviceActionLogs: db.deviceActionLogs.slice(0, 25),
  });
});

apiRouter.post('/remote/claim', (req, res) => {
  const passcode = String(req.body?.passcode || '');
  const claimed = claimFirstRunPasscode(passcode);
  if (!claimed.ok) {
    res.status(400).json({ error: claimed.error || 'Could not claim passcode.' });
    return;
  }
  const token = signRemoteToken('host', 'host-owner');
  res.json({
    token,
    role: 'host',
    remoteStatus: getPublicRemoteStatus(req),
  });
});

apiRouter.post('/remote/auth', (req, res) => {
  const pairingCode = String(req.body?.pairingCode || '').trim();
  const passcode = String(req.body?.passcode || '').trim();
  const requestedRole = req.body?.role === 'android' ? 'android' : 'host';
  const deviceName = String(req.body?.deviceName || 'Android Phone').slice(0, 60);

  if (pairingCode) {
    const channel = isLocalRequest(req) ? 'direct' : 'public_tunnel';
    const consumed = consumePairingCode(pairingCode, deviceName, channel);
    if (!consumed.ok) {
      res.status(401).json({ error: 'Invalid or expired 6-digit pairing code.' });
      return;
    }
    const token = signRemoteToken('android', consumed.device.id, consumed.device.deviceName);
    broadcastRemoteEvent('remote:status', { remoteStatus: getPublicRemoteStatus(req) });
    res.json({
      token,
      role: 'android',
      device: consumed.device,
      remoteStatus: getPublicRemoteStatus(req),
    });
    return;
  }

  if (!passcode) {
    res.status(400).json({ error: 'Passcode or 6-digit pairing code is required.' });
    return;
  }

  if (!verifyPasscode(passcode)) {
    res.status(401).json({ error: 'Incorrect remote access passcode.' });
    return;
  }

  const token = signRemoteToken(requestedRole, `${requestedRole}-session`, deviceName);
  res.json({
    token,
    role: requestedRole,
    remoteStatus: getPublicRemoteStatus(req),
  });
});

apiRouter.post('/remote/pairing-code', requireRemoteAuth, async (req, res) => {
  const label = String(req.body?.label || 'Android Companion').slice(0, 40);
  const tunnel = getPublicTunnelStatus();
  const relay = getPublicRelayStatus();
  const publicOrigin = resolvePublicUrlForRequest(req);

  // Prefer Public Cloud Relay code when relay is connected and no public HTTPS tunnel/origin is running
  if (relay.mode === 'host_connected' && relay.connected && relay.relayServerUrl && (!tunnel.publicUrl || tunnel.status !== 'running')) {
    const relayPair = await requestFreshRelayPairingCode();
    if (relayPair) {
      const pairingUrl = `${relay.relayServerUrl}/?remote=1&relayRoom=${encodeURIComponent(relayPair.roomId)}&pair=${relayPair.code}`;
      res.json({
        code: relayPair.code,
        label,
        expiresAt: relayPair.expiresAt,
        channel: 'cloud_relay',
        relayRoomId: relayPair.roomId,
        pairingUrl,
        isPublicUrl: true,
        remoteStatus: getPublicRemoteStatus(req),
      });
      return;
    }
  }

  const entry = createPairingCode(label);
  const baseUrl = publicOrigin || getLanUrls(Number(process.env.PORT) || 3000)[0] || '';
  const pairingUrl = baseUrl ? `${baseUrl}/?remote=1&pair=${entry.code}` : '';
  res.json({
    ...entry,
    channel: tunnel.status === 'running' ? 'public_tunnel' : publicOrigin ? 'public_server' : 'local_only',
    pairingUrl,
    isPublicUrl: Boolean(publicOrigin),
    remoteStatus: getPublicRemoteStatus(req),
  });
});

apiRouter.post('/remote/tunnel/start', requireRemoteAuth, async (req, res) => {
  const db = getStore();
  db.remoteAccess.autoStartPublicTunnel = true;
  saveStore();
  const port = Number(process.env.PORT) || 3000;
  const tunnel = await startPublicTunnel(port);
  const remoteStatus = getPublicRemoteStatus(req);
  broadcastRemoteEvent('remote:status', { remoteStatus });
  res.status(tunnel.status === 'error' ? 500 : 200).json({
    tunnel,
    remoteStatus,
    error: tunnel.error,
  });
});

apiRouter.post('/remote/tunnel/stop', requireRemoteAuth, (req, res) => {
  const db = getStore();
  db.remoteAccess.autoStartPublicTunnel = false;
  saveStore();
  const tunnel = stopPublicTunnel();
  const remoteStatus = getPublicRemoteStatus(req);
  broadcastRemoteEvent('remote:status', { remoteStatus });
  res.json({ tunnel, remoteStatus });
});

apiRouter.post('/remote/relay/connect', requireRemoteAuth, async (req, res) => {
  const serverUrl = String(req.body?.serverUrl || '').trim();
  const relay = startHostRelayClient(serverUrl);
  // Wait briefly for initial handshake if starting cleanly
  if (relay.mode === 'host_connected') {
    await new Promise((r) => setTimeout(r, 1200));
  }
  const remoteStatus = getPublicRemoteStatus(req);
  broadcastRemoteEvent('remote:status', { remoteStatus });
  res.status(relay.mode === 'off' ? 400 : 200).json({
    relay: remoteStatus.relay,
    remoteStatus,
    error: remoteStatus.relay?.error,
  });
});

apiRouter.post('/remote/relay/disconnect', requireRemoteAuth, (req, res) => {
  const clearSavedUrl = req.body?.clearSavedUrl === true;
  const relay = stopHostRelayClient(clearSavedUrl);
  const remoteStatus = getPublicRemoteStatus(req);
  broadcastRemoteEvent('remote:status', { remoteStatus });
  res.json({ relay, remoteStatus });
});

apiRouter.delete('/remote/devices/:id', requireRemoteAuth, (req, res) => {
  const id = String(req.params.id || '').trim();
  if (!id) {
    res.status(400).json({ error: 'Device ID is required.' });
    return;
  }
  const ok = revokePairedDevice(id);
  disconnectDeviceById(id);
  notifyRelayDeviceRevoked(id);
  const remoteStatus = getPublicRemoteStatus(req);
  broadcastRemoteEvent('remote:status', { remoteStatus });
  res.status(ok ? 200 : 404).json({ ok, remoteStatus });
});

// Public Relay Pairing Endpoints (run on Public ZARA Relay Server)
apiRouter.get('/relay/status', (req, res) => {
  const roomId = typeof req.query.roomId === 'string' ? req.query.roomId.trim() : undefined;
  res.json(getRelayServerRoomSummary(roomId));
});

apiRouter.post('/relay/pair', (req, res) => {
  const pairingCode = String(req.body?.pairingCode || '').trim();
  const deviceName = String(req.body?.deviceName || 'Android Phone').slice(0, 60);
  if (!pairingCode) {
    res.status(400).json({ error: '6-digit relay pairing code is required.' });
    return;
  }
  const outcome = consumeRelayPairingCode(pairingCode, deviceName);
  if (!outcome.ok) {
    res.status(401).json({ error: outcome.error });
    return;
  }
  res.json({
    token: outcome.token,
    role: 'android',
    relayRoomId: outcome.roomId,
    deviceId: outcome.deviceId,
    hostName: outcome.hostName,
  });
});

apiRouter.patch('/remote/config', requireRemoteAuth, (req, res) => {
  const db = getStore();
  const { defaultPhoneNumber, autoCallOnAlerts, allowCallTaskExecution, devicePermissions } =
    req.body as {
      defaultPhoneNumber?: string;
      autoCallOnAlerts?: boolean;
      allowCallTaskExecution?: boolean;
      devicePermissions?: Partial<AndroidPermissionsConfig>;
    };

  if (typeof defaultPhoneNumber === 'string') {
    const trimmed = defaultPhoneNumber.trim();
    if (trimmed) {
      const clean = sanitizePhoneNumber(trimmed);
      if (!clean) {
        res.status(400).json({ error: 'Invalid WhatsApp phone number. Use international format e.g. +88017XXXXXXXX.' });
        return;
      }
      db.remoteAccess.defaultPhoneNumber = clean;
    } else {
      db.remoteAccess.defaultPhoneNumber = '';
    }
  }
  if (typeof autoCallOnAlerts === 'boolean') {
    db.remoteAccess.autoCallOnAlerts = autoCallOnAlerts;
  }
  if (typeof allowCallTaskExecution === 'boolean') {
    db.remoteAccess.allowCallTaskExecution = allowCallTaskExecution;
  }
  if (devicePermissions && typeof devicePermissions === 'object') {
    const cur = db.remoteAccess.devicePermissions;
    db.remoteAccess.devicePermissions = {
      deviceControlEnabled:
        typeof devicePermissions.deviceControlEnabled === 'boolean'
          ? devicePermissions.deviceControlEnabled
          : cur.deviceControlEnabled,
      allowRemoteCamera:
        typeof devicePermissions.allowRemoteCamera === 'boolean'
          ? devicePermissions.allowRemoteCamera
          : cur.allowRemoteCamera,
      allowRemoteLocation:
        typeof devicePermissions.allowRemoteLocation === 'boolean'
          ? devicePermissions.allowRemoteLocation
          : cur.allowRemoteLocation,
      allowRemoteNotifications:
        typeof devicePermissions.allowRemoteNotifications === 'boolean'
          ? devicePermissions.allowRemoteNotifications
          : cur.allowRemoteNotifications,
      allowRemoteAppLaunch:
        typeof devicePermissions.allowRemoteAppLaunch === 'boolean'
          ? devicePermissions.allowRemoteAppLaunch
          : cur.allowRemoteAppLaunch,
      allowRemoteSystemActions:
        typeof devicePermissions.allowRemoteSystemActions === 'boolean'
          ? devicePermissions.allowRemoteSystemActions
          : cur.allowRemoteSystemActions,
    };
  }

  saveStore();
  res.json({ remoteStatus: getPublicRemoteStatus() });
});

apiRouter.post('/remote/device-action', requireRemoteAuth, async (req, res) => {
  try {
    const { action, params } = req.body as {
      action?: string;
      params?: Record<string, unknown>;
    };
    if (!action || !action.trim()) {
      res.status(400).json({ error: 'Android device action name is required.' });
      return;
    }
    const record = await executeAndroidDeviceAction({
      action: action.trim(),
      params: params && typeof params === 'object' ? params : {},
      requestedBy: 'Remote Control Hub',
    });
    const db = getStore();
    res.json({
      record,
      remoteStatus: getPublicRemoteStatus(),
      deviceActionLogs: db.deviceActionLogs.slice(0, 25),
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Device action failed.' });
  }
});

apiRouter.get('/remote/devices', requireRemoteAuth, (_req, res) => {
  res.json({ devices: getConnectedDevices() });
});

apiRouter.post('/remote/command', requireRemoteAuth, async (req, res) => {
  try {
    const { content, callId, threadId } = req.body as {
      content?: string;
      callId?: string;
      threadId?: string;
    };
    const clean = (content || '').trim();
    if (!clean) {
      res.status(400).json({ error: 'Command text is required.' });
      return;
    }

    const db = getStore();
    if (callId && !db.remoteAccess.allowCallTaskExecution) {
      res.status(403).json({ error: 'Call task execution is disabled in Remote Access settings.' });
      return;
    }

    const result = await executeZaraTurnWithTools({
      content: clean,
      callId,
      threadId,
      channelType: 'remote_http',
      channelNote: callId ? 'Live Android/WhatsApp Voice Call' : 'Android Remote Command',
    });

    const latestRemoteStatus = getPublicRemoteStatus();

    broadcastRemoteEvent('remote:reply', {
      callId,
      userText: clean,
      replyText: result.replyText,
      actionsExecuted: result.toolActions.map((a) => a.summary),
      brainUsed: result.brainUsed,
      tasks: result.tasks,
      memories: result.memories,
      settings: result.settings,
      brains: result.brains,
      agents: result.agents,
      remoteStatus: latestRemoteStatus,
      selfUpdates: result.selfUpdates,
    });

    res.json({
      replyText: result.replyText,
      toolActions: result.toolActions,
      brainUsed: result.brainUsed,
      userMessage: result.userMessage,
      assistantMessage: result.assistantMessage,
      tasks: result.tasks,
      memories: result.memories,
      settings: result.settings,
      brains: result.brains,
      agents: result.agents,
      remoteStatus: latestRemoteStatus,
      selfUpdates: result.selfUpdates,
      callLogs: db.callLogs.slice(0, 20),
    });
  } catch (err) {
    res.status(500).json({ error: formatGeminiError(err) });
  }
});

apiRouter.post('/whatsapp/call', requireRemoteAuth, async (req, res) => {
  try {
    const { toPhone, reason, spokenPrompt } = req.body as {
      toPhone?: string;
      reason?: string;
      spokenPrompt?: string;
    };
    const result = await initiateOutboundWhatsAppCall({
      toPhone,
      reason: reason?.trim() || 'ZARA Proactive Check-In',
      spokenPrompt:
        spokenPrompt?.trim() ||
        'স্বাগতম! আমি জারা। আপনার সাথে জরুরি বিষয় নিয়ে কথা বলতে কল করেছি। বলুন কী কাজ করতে হবে?',
    });
    const db = getStore();
    res.json({
      ...result,
      remoteStatus: getPublicRemoteStatus(),
      callLogs: db.callLogs.slice(0, 20),
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to initiate call.' });
  }
});

apiRouter.post('/whatsapp/call/:id/status', requireRemoteAuth, (req, res) => {
  const status = req.body?.status as WhatsAppCallRecord['status'] | undefined;
  const allowed: Array<WhatsAppCallRecord['status']> = [
    'ringing',
    'active',
    'completed',
    'missed',
    'failed',
  ];
  if (!status || !allowed.includes(status)) {
    res.status(400).json({ error: 'Invalid call status.' });
    return;
  }
  const endedAt =
    status === 'completed' || status === 'missed' || status === 'failed'
      ? new Date().toISOString()
      : undefined;
  const updated = updateCallRecordStatus(req.params.id, {
    status,
    endedAt,
    transcriptSummary:
      typeof req.body?.transcriptSummary === 'string' ? req.body.transcriptSummary : undefined,
  });
  if (!updated) {
    res.status(404).json({ error: 'Call record not found.' });
    return;
  }
  const db = getStore();
  res.json({ call: updated, callLogs: db.callLogs.slice(0, 20) });
});

apiRouter.post('/whatsapp/message', requireRemoteAuth, async (req, res) => {
  try {
    const { toPhone, message } = req.body as { toPhone?: string; message?: string };
    const result = await sendWhatsAppTextMessage({
      toPhone,
      message: message || '',
    });
    if (!result.ok && !result.deepLink) {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'WhatsApp send failed.' });
  }
});

// Meta WhatsApp Cloud API Webhook Verification (GET)
apiRouter.get('/whatsapp/webhook', (req, res) => {
  const mode = String(req.query['hub.mode'] || '');
  const token = String(req.query['hub.verify_token'] || '');
  const challenge = String(req.query['hub.challenge'] || '');
  const expectedToken = getWhatsAppVerifyToken();

  if (mode !== 'subscribe' || !expectedToken) {
    res.status(403).send('Forbidden');
    return;
  }

  const a = Buffer.from(token, 'utf-8');
  const b = Buffer.from(expectedToken, 'utf-8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    res.status(403).send('Invalid verify token');
    return;
  }

  res.status(200).type('text/plain').send(challenge);
});

// Meta WhatsApp Cloud API Inbound Webhook (Messages, Voice Notes, Calling Events)
apiRouter.post('/whatsapp/webhook', async (req, res) => {
  const rawBody =
    (req as Request & { rawBody?: Buffer }).rawBody ||
    Buffer.from(JSON.stringify(req.body || {}), 'utf-8');

  if (!verifyMetaWebhookSignature(rawBody, req.header('x-hub-signature-256'))) {
    res.status(401).json({ error: 'Invalid Meta webhook signature.' });
    return;
  }

  // Acknowledge immediately to Meta while processing
  res.status(200).json({ received: true });

  try {
    const body = req.body as {
      entry?: Array<{
        changes?: Array<{
          value?: {
            messages?: Array<{
              from?: string;
              id?: string;
              type?: string;
              text?: { body?: string };
              audio?: { id?: string; mime_type?: string };
            }>;
            calls?: Array<{
              id?: string;
              from?: string;
              to?: string;
              event?: string;
              status?: string;
            }>;
          };
        }>;
      }>;
    };

    const db = getStore();

    for (const entry of body.entry || []) {
      for (const change of entry.changes || []) {
        const val = change.value;
        if (!val) continue;

        for (const msg of val.messages || []) {
          const from = msg.from || '';
          let userText = msg.text?.body?.trim() || '';

          if (!userText && msg.type === 'audio' && msg.audio?.id && isGeminiConfigured()) {
            const media = await downloadWhatsAppMedia(msg.audio.id);
            if (media) {
              try {
                userText = await withGeminiKeyFailover(async (ai) => {
                  const resp = await ai.models.generateContent({
                    model: GEMINI_TRANSCRIBE_MODEL,
                    contents: {
                      parts: [
                        { inlineData: { mimeType: media.mimeType, data: media.base64 } },
                        {
                          text: 'Transcribe this WhatsApp voice note accurately in its original language (Bengali or English). Return only the transcript.',
                        },
                      ],
                    },
                  });
                  return (resp.text || '').trim();
                });
              } catch {
                userText = '';
              }
            }
          }

          if (userText && db.remoteAccess.allowCallTaskExecution) {
            const result = await executeZaraTurnWithTools({
              content: userText,
              channelType: 'whatsapp_external',
              senderPhone: from,
              channelNote: `WhatsApp ${msg.type === 'audio' ? 'Voice Note' : 'Message'} from ${from}`,
            });

            if (from) {
              await sendWhatsAppTextMessage({
                toPhone: from,
                message: result.replyText,
              }).catch(() => {});
            }

            broadcastRemoteEvent('remote:reply', {
              userText,
              replyText: result.replyText,
              actionsExecuted: result.toolActions.map((a) => a.summary),
              brainUsed: result.brainUsed,
              tasks: result.tasks,
              memories: result.memories,
              settings: result.settings,
              brains: result.brains,
              agents: result.agents,
              remoteStatus: getPublicRemoteStatus(),
              selfUpdates: result.selfUpdates,
            });
          }
        }

        for (const callEv of val.calls || []) {
          const metaId = callEv.id;
          const existing = metaId
            ? db.callLogs.find((c) => c.metaCallId === metaId)
            : undefined;

          const mappedStatus: WhatsAppCallRecord['status'] =
            callEv.status === 'CONNECTED' || callEv.event === 'connect'
              ? 'active'
              : callEv.status === 'TERMINATED' || callEv.event === 'terminate'
                ? 'completed'
                : callEv.status === 'FAILED'
                  ? 'failed'
                  : 'ringing';

          if (existing) {
            existing.status = mappedStatus;
            if (mappedStatus === 'completed' || mappedStatus === 'failed') {
              existing.endedAt = new Date().toISOString();
            }
            saveStore();
            broadcastCallUpdated(existing);
          } else {
            const newRecord: WhatsAppCallRecord = {
              id: makeId('call'),
              direction: 'inbound',
              channel: 'whatsapp_cloud',
              targetPhone: sanitizePhoneNumber(callEv.from || '') || callEv.from || 'WhatsApp Caller',
              reason: 'Inbound WhatsApp Call',
              status: mappedStatus,
              metaCallId: metaId,
              actionsExecuted: [],
              createdAt: new Date().toISOString(),
            };
            db.callLogs.unshift(newRecord);
            db.callLogs = db.callLogs.slice(0, 40);
            saveStore();
            broadcastIncomingCall(newRecord);
          }
        }
      }
    }
  } catch (err) {
    console.warn('WhatsApp webhook processing warning:', err);
  }
});

// ==============================================================================
// PC Desktop Control & A-Z Software Automation Endpoints
// ==============================================================================
apiRouter.get('/pc/status', requireRemoteAuth, async (_req, res) => {
  try {
    const status = await getPcStatus();
    res.json(status);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load PC status.' });
  }
});

apiRouter.patch('/pc/permissions', requireRemoteAuth, async (req, res) => {
  try {
    const body = req.body as Record<string, unknown>;
    updatePcPermissions({
      pcControlEnabled:
        typeof body.pcControlEnabled === 'boolean' ? body.pcControlEnabled : undefined,
      allowAppLaunchAndClose:
        typeof body.allowAppLaunchAndClose === 'boolean' ? body.allowAppLaunchAndClose : undefined,
      allowGuiAutomation:
        typeof body.allowGuiAutomation === 'boolean' ? body.allowGuiAutomation : undefined,
      allowFileSystem:
        typeof body.allowFileSystem === 'boolean' ? body.allowFileSystem : undefined,
      allowTerminalCommands:
        typeof body.allowTerminalCommands === 'boolean' ? body.allowTerminalCommands : undefined,
    });
    const status = await getPcStatus();
    res.json(status);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update PC permissions.' });
  }
});

apiRouter.get('/pc/apps', requireRemoteAuth, async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    const apps = await listInstalledApps(q);
    res.json({ apps });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not list installed apps.' });
  }
});

apiRouter.get('/pc/windows', requireRemoteAuth, async (_req, res) => {
  try {
    const windows = await listRunningWindows();
    res.json({ windows });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not list open windows.' });
  }
});

apiRouter.post('/pc/screenshot', requireRemoteAuth, async (_req, res) => {
  try {
    const snap = await captureScreenPng();
    res.json(snap);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Screen capture failed.' });
  }
});

apiRouter.post('/pc/action', requireRemoteAuth, async (req, res) => {
  try {
    const body = req.body as Record<string, unknown>;
    const action = String(body.action || '').trim();
    if (!action) {
      res.status(400).json({ error: 'PC action name is required.' });
      return;
    }
    let result: Record<string, unknown>;
    switch (action) {
      case 'find_files':
        result = {
          ok: true,
          matches: findLocalFiles(String(body.query || ''), {
            folder: typeof body.folder === 'string' ? body.folder : undefined,
            kind: body.kind === 'file' || body.kind === 'dir' ? body.kind : 'all',
          }),
        };
        break;
      case 'open_file':
        result = await openLocalFileOrFolder(
          String(body.pathOrQuery || body.path || ''),
          typeof body.app === 'string' ? body.app : undefined,
          'PC Control Hub',
        );
        break;
      case 'open_app':
        result = await openSoftware(
          String(body.app || ''),
          typeof body.fileOrArg === 'string' ? body.fileOrArg : undefined,
          'PC Control Hub',
        );
        break;
      case 'close_app':
        result = await closeSoftware(
          String(body.target || ''),
          body.force === true,
          'PC Control Hub',
        );
        break;
      case 'focus_window':
        result = await focusWindow(String(body.target || ''), 'PC Control Hub');
        break;
      case 'gui_steps':
        result = await performGuiSteps(
          Array.isArray(body.steps) ? (body.steps as never[]) : [],
          'PC Control Hub',
        );
        break;
      case 'automate_goal':
        result = await automateSoftwareWithVision({
          goal: String(body.goal || ''),
          targetApp: typeof body.targetApp === 'string' ? body.targetApp : undefined,
          maxSteps: typeof body.maxSteps === 'number' ? body.maxSteps : 5,
          requestedBy: 'PC Control Hub',
        });
        break;
      case 'list_files':
        result = { ok: true, ...listLocalDirectory(typeof body.path === 'string' ? body.path : '~') };
        break;
      case 'read_file':
        result = { ok: true, ...readLocalTextFile(String(body.path || '')) };
        break;
      case 'write_file':
        result = writeLocalTextFile(
          String(body.path || ''),
          String(body.content || ''),
          'PC Control Hub',
        );
        break;
      case 'run_command':
        result = await runAuthorizedCommand(String(body.command || ''), 'PC Control Hub');
        break;
      default:
        res.status(400).json({ error: `Unsupported PC action "${action}".` });
        return;
    }
    const status = await getPcStatus();
    res.json({ result, status });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'PC action failed.' });
  }
});

// Live Companion Presence, Webcam Sight & Emotion Recognition
apiRouter.get('/companion/state', (_req: Request, res: Response) => {
  res.json({ state: getCompanionPresenceState() });
});

apiRouter.post('/companion/toggle', (req: Request, res: Response) => {
  const { active } = req.body as { active?: boolean };
  const state = setWebcamPresenceActive(Boolean(active));
  res.json({ state });
});

apiRouter.post('/companion/observe', async (req: Request, res: Response) => {
  try {
    const { imageBase64, mimeType, trigger, languageMode } = req.body as {
      imageBase64?: string;
      mimeType?: string;
      trigger?: 'auto' | 'manual' | 'greeting';
      languageMode?: LanguageMode;
    };
    if (!imageBase64 || !imageBase64.trim()) {
      res.status(400).json({ error: 'Webcam snapshot is required.' });
      return;
    }
    const result = await analyzeCompanionWebcamFrame({
      imageBase64,
      mimeType,
      trigger,
      languageMode,
    });
    res.json(result);
  } catch (err) {
    const msg = formatGeminiError(err);
    res.status(isQuotaOrRateLimitError(err) ? 429 : 500).json({ error: msg });
  }
});

// ==============================================================================
// Jarvis Autonomous Engine (Live Event Stream, Missions, Routines & Telemetry)
// ==============================================================================
apiRouter.get('/jarvis/state', (_req: Request, res: Response) => {
  res.json(getJarvisStateSnapshot());
});

apiRouter.get('/jarvis/stream', (_req: Request, res: Response) => {
  subscribeJarvisStream(res);
});

apiRouter.patch('/jarvis/autonomy', (req: Request, res: Response) => {
  recordUserActivity();
  const body = (req.body || {}) as Record<string, unknown>;
  const autonomy = updateJarvisAutonomyConfig({
    enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
    proactivityLevel:
      typeof body.proactivityLevel === 'string'
        ? (body.proactivityLevel as JarvisProactivityLevel)
        : undefined,
    liveVoiceUpdates:
      typeof body.liveVoiceUpdates === 'boolean' ? body.liveVoiceUpdates : undefined,
    proactiveCheckInMinutes:
      typeof body.proactiveCheckInMinutes === 'number'
        ? body.proactiveCheckInMinutes
        : undefined,
    systemMonitorEnabled:
      typeof body.systemMonitorEnabled === 'boolean' ? body.systemMonitorEnabled : undefined,
    autoExecuteTasks:
      typeof body.autoExecuteTasks === 'boolean' ? body.autoExecuteTasks : undefined,
    announceForegroundAppChanges:
      typeof body.announceForegroundAppChanges === 'boolean'
        ? body.announceForegroundAppChanges
        : undefined,
  });
  res.json({ autonomy });
});

apiRouter.post('/jarvis/pulse', async (_req: Request, res: Response) => {
  recordUserActivity();
  try {
    const event = await triggerProactiveCheckNow(true);
    res.json({ ok: true, event, ...getJarvisStateSnapshot() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Proactive check failed.' });
  }
});

apiRouter.post('/jarvis/missions', (req: Request, res: Response) => {
  recordUserActivity();
  const body = (req.body || {}) as { title?: string; goal?: string; threadId?: string };
  if (!body.goal || !body.goal.trim()) {
    res.status(400).json({ error: 'Mission goal is required.' });
    return;
  }
  const mission = startJarvisMission({
    title: body.title,
    goal: body.goal.trim(),
    source: 'user',
    threadId: body.threadId,
  });
  res.status(201).json({ mission, ...getJarvisStateSnapshot() });
});

apiRouter.delete('/jarvis/missions/:id', (req: Request, res: Response) => {
  recordUserActivity();
  const mission = cancelJarvisMission(String(req.params.id));
  if (!mission) {
    res.status(404).json({ error: 'Mission not found.' });
    return;
  }
  res.json({ mission, ...getJarvisStateSnapshot() });
});

apiRouter.post('/jarvis/routines', (req: Request, res: Response) => {
  recordUserActivity();
  const body = (req.body || {}) as {
    name?: string;
    description?: string;
    prompt?: string;
    triggerType?: 'interval' | 'daily_time' | 'event';
    intervalMinutes?: number;
    dailyTime?: string;
    enabled?: boolean;
  };
  if (!body.prompt || !body.prompt.trim()) {
    res.status(400).json({ error: 'Routine prompt is required.' });
    return;
  }
  const routine = createJarvisRoutine({
    name: body.name || 'Autonomous Routine',
    description: body.description,
    prompt: body.prompt.trim(),
    triggerType: body.triggerType || 'interval',
    intervalMinutes: body.intervalMinutes,
    dailyTime: body.dailyTime,
    enabled: body.enabled,
  });
  res.status(201).json({ routine, ...getJarvisStateSnapshot() });
});

apiRouter.patch('/jarvis/routines/:id', (req: Request, res: Response) => {
  recordUserActivity();
  const body = (req.body || {}) as Record<string, unknown>;
  const routine = updateJarvisRoutine(String(req.params.id), {
    enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
    name: typeof body.name === 'string' ? body.name : undefined,
    description: typeof body.description === 'string' ? body.description : undefined,
    prompt: typeof body.prompt === 'string' ? body.prompt : undefined,
    intervalMinutes: typeof body.intervalMinutes === 'number' ? body.intervalMinutes : undefined,
    dailyTime: typeof body.dailyTime === 'string' ? body.dailyTime : undefined,
  });
  if (!routine) {
    res.status(404).json({ error: 'Routine not found.' });
    return;
  }
  res.json({ routine, ...getJarvisStateSnapshot() });
});

apiRouter.delete('/jarvis/routines/:id', (req: Request, res: Response) => {
  recordUserActivity();
  const ok = deleteJarvisRoutine(String(req.params.id));
  if (!ok) {
    res.status(404).json({ error: 'Routine not found.' });
    return;
  }
  res.json({ ok: true, ...getJarvisStateSnapshot() });
});

apiRouter.post('/jarvis/routines/:id/run', (req: Request, res: Response) => {
  recordUserActivity();
  const mission = runJarvisRoutineNow(String(req.params.id));
  if (!mission) {
    res.status(404).json({ error: 'Routine not found.' });
    return;
  }
  res.json({ mission, ...getJarvisStateSnapshot() });
});

