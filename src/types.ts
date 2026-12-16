export type NavTab =
  | 'home'
  | 'chat'
  | 'voice'
  | 'remote'
  | 'devices'
  | 'memory'
  | 'agents'
  | 'yt-studio'
  | 'social-hub'
  | 'conference'
  | 'tools'
  | 'files'
  | 'settings';

export type ThinkingMode = 'low' | 'medium' | 'high' | 'xhigh';
export type VoiceName = 'Aoede' | 'Zephyr' | 'Kore' | 'Leda' | 'Puck' | 'Charon' | 'Fenrir';
export type VoiceSessionState = 'IDLE' | 'LISTENING' | 'THINKING' | 'SPEAKING' | 'INTERRUPTED';
export type LanguageMode = 'auto' | 'en' | 'bn';
export type MemoryCategory = 'preference' | 'project' | 'personal' | 'rule';

export type BrainProviderId = 'omniroute' | 'freellmapi' | 'openai' | 'ollama' | 'gemini';
export type BrainStatus = 'unconfigured' | 'pending_verification' | 'ready' | 'disabled';

export interface BrainProviderInfo {
  id: BrainProviderId;
  name: string;
  roleLabel: string;
  status: BrainStatus;
  enabled: boolean;
  secretConfigured: boolean;
  keyCount?: number;
  baseUrlConfigured: string;
  modelConfigured: string;
  envVarName?: string;
  lastVerifiedAt?: string;
  availableModels?: string[];
}

export interface AttachmentItem {
  id: string;
  name: string;
  mimeType: string;
  dataBase64: string;
  textContent?: string;
}

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface ToolActionLog {
  name: string;
  summary: string;
  /** Optional instruction for the screen, e.g. { ui: 'youtube', action: 'play', videoId } */
  data?: Record<string, unknown>;
}

export interface ChatMessage {
  id: string;
  threadId: string;
  role: 'user' | 'assistant';
  content: string;
  attachments?: Array<{ name: string; mimeType: string; previewDataUrl?: string }>;
  sources?: GroundingSource[];
  toolActions?: ToolActionLog[];
  thinkingMode?: ThinkingMode;
  brainUsed?: BrainProviderId;
  failoverFrom?: BrainProviderId;
  replyMode?: 'voice' | 'text';
  createdAt: string;
}

export interface ChatThread {
  id: string;
  title: string;
  agentId: string;
  createdAt: string;
  updatedAt: string;
}

export interface MemoryItem {
  id: string;
  title: string;
  content: string;
  category: MemoryCategory;
  pinned: boolean;
  createdAt: string;
}

export interface AgentProfile {
  id: string;
  name: string;
  role: string;
  description: string;
  systemPrompt: string;
  defaultSearch: boolean;
  defaultThinking: ThinkingMode;
  voiceName: VoiceName;
  emblem?: string;
  isCustom?: boolean;
  enabled?: boolean;
  /** Extra tool groups this agent may use, e.g. ['youtube', 'yt_studio'] */
  toolkits?: string[];
}

export interface WorkspaceTask {
  id: string;
  title: string;
  notes: string;
  priority: 'low' | 'medium' | 'high';
  status: 'todo' | 'done';
  dueLabel?: string;
  createdAt: string;
}

export interface VaultFile {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  textContent?: string;
  dataBase64?: string;
  summary?: string;
  createdAt: string;
}

export type DesignAccentPreset = 'cyan' | 'violet' | 'emerald' | 'amber' | 'rose' | 'cobalt';
export type AvatarVisualPreset = 'smoke' | 'vortex';
export type CockpitLayoutPreset = 'cockpit' | 'focus' | 'compact';

export interface UiDesignConfig {
  accentColor: string;
  secondaryColor: string;
  surfaceColor: string;
  canvasColor: string;
  accentPreset: DesignAccentPreset;
  glowIntensity: number;
  panelRadiusPx: number;
  fontScale: number;
  avatarStyle: AvatarVisualPreset;
  avatarHeightPx: number;
  layoutPreset: CockpitLayoutPreset;
  showGlobe: boolean;
  showCircuitRail: boolean;
  showGlobalHub: boolean;
  brandTitle: string;
  panelCaption: string;
  revision: number;
  lastModifiedAt?: string;
}

export interface SelfDesignTestCheck {
  name: string;
  passed: boolean;
  detail: string;
}

export interface SelfDesignTestReport {
  passed: boolean;
  rolledBack: boolean;
  revision: number;
  checks: SelfDesignTestCheck[];
  autoRestartRecommended: boolean;
  testedAt: string;
}

export interface ZaraSettings {
  userName: string;
  voiceName: VoiceName;
  autoSpeak: boolean;
  autoListen?: boolean;
  outputMode?: 'voice' | 'text';
  thinkingMode: ThinkingMode;
  webGroundingDefault: boolean;
  languageMode: LanguageMode;
  theme: 'dark' | 'light';
  primaryBrain: BrainProviderId;
  secondaryBrain: BrainProviderId;
  brainSetupCompleted: boolean;
  uiDesign?: UiDesignConfig;
}

export interface VisualNode {
  id: string;
  label: string;
  detail: string;
  tier: number;
  accent?: 'cyan' | 'blue' | 'emerald' | 'amber';
}

export interface VisualEdge {
  from: string;
  to: string;
  label?: string;
}

export interface VisualBlueprint {
  title: string;
  subtitle: string;
  spokenSummary: string;
  nodes: VisualNode[];
  edges: VisualEdge[];
}

export interface AndroidPermissionsConfig {
  deviceControlEnabled: boolean;
  allowRemoteCamera: boolean;
  allowRemoteLocation: boolean;
  allowRemoteNotifications: boolean;
  allowRemoteAppLaunch: boolean;
  allowRemoteSystemActions: boolean;
}

export type AndroidDeviceActionType =
  | 'get_status'
  | 'read_location'
  | 'capture_photo'
  | 'send_notification'
  | 'vibrate'
  | 'torch_on'
  | 'torch_off'
  | 'speak_tts'
  | 'write_clipboard'
  | 'read_clipboard'
  | 'dial_phone'
  | 'open_sms'
  | 'open_whatsapp'
  | 'open_maps'
  | 'open_app'
  | 'system_global_action'
  | 'accessibility_click_text';

export interface AndroidDeviceActionRecord {
  id: string;
  action: AndroidDeviceActionType;
  params: Record<string, unknown>;
  status: 'pending' | 'completed' | 'failed' | 'denied';
  summary: string;
  resultData?: Record<string, unknown>;
  previewImageDataUrl?: string;
  requestedBy: string;
  createdAt: string;
  completedAt?: string;
}

export interface AndroidTelemetrySnapshot {
  deviceName: string;
  batteryLevel?: number;
  batteryCharging?: boolean;
  networkType?: string;
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
  platform?: 'pwa' | 'native_apk';
  grantedCapabilities?: string[];
  nativeAccessibilityEnabled?: boolean;
  nativeNotificationAccessEnabled?: boolean;
  updatedAt: string;
}

export interface PairedDeviceRecord {
  id: string;
  deviceName: string;
  role: 'android' | 'host';
  channel: 'public_tunnel' | 'cloud_relay' | 'direct';
  pairedAt: string;
  lastSeenAt: string;
  revoked?: boolean;
}

export interface PublicTunnelStatus {
  provider: 'cloudflared' | 'ssh_localhost_run' | 'none';
  status: 'stopped' | 'installing' | 'starting' | 'running' | 'error';
  publicUrl?: string;
  error?: string;
  startedAt?: string;
  autoStart?: boolean;
}

export interface PublicRelayStatus {
  mode: 'off' | 'host_connected' | 'server_ready';
  relayServerUrl: string;
  roomId?: string;
  pairingCode?: string;
  pairingExpiresAt?: string;
  connected: boolean;
  connectedPhones: number;
  error?: string;
}

export interface RemoteAccessStatus {
  passcodeConfigured: boolean;
  envSecretActive: boolean;
  requiresClaim: boolean;
  whatsappConfigured: boolean;
  defaultPhoneNumber: string;
  autoCallOnAlerts: boolean;
  allowCallTaskExecution: boolean;
  connectedDevicesCount: number;
  publicUrl?: string;
  lanUrls?: string[];
  tunnel?: PublicTunnelStatus;
  relay?: PublicRelayStatus;
  pairedDevices?: PairedDeviceRecord[];
  devicePermissions: AndroidPermissionsConfig;
  latestTelemetry?: AndroidTelemetrySnapshot;
}

export interface ConnectedRemoteDevice {
  id: string;
  deviceName: string;
  role: 'host' | 'android';
  channel?: 'public_tunnel' | 'cloud_relay' | 'direct';
  connectedAt: string;
  lastSeenAt: string;
}

export interface WhatsAppCallRecord {
  id: string;
  direction: 'outbound' | 'inbound';
  channel: 'whatsapp_cloud' | 'android_remote_call';
  targetPhone: string;
  reason: string;
  spokenPrompt?: string;
  status: 'ringing' | 'active' | 'completed' | 'missed' | 'failed';
  actionsExecuted?: string[];
  transcriptSummary?: string;
  metaCallId?: string;
  whatsappDeepLink?: string;
  createdAt: string;
  endedAt?: string;
}

export type SelfUpdateCategory =
  | 'settings'
  | 'brain'
  | 'persona'
  | 'memory'
  | 'task'
  | 'remote'
  | 'design';

export interface SelfUpdateRecord {
  id: string;
  category: SelfUpdateCategory;
  target: string;
  summary: string;
  previousValue?: string;
  newValue?: string;
  requestedBy: string;
  createdAt: string;
}

export interface BootstrapPayload {
  geminiConfigured: boolean;
  brains: BrainProviderInfo[];
  threads: ChatThread[];
  activeThreadId: string;
  messages: ChatMessage[];
  memories: MemoryItem[];
  agents: AgentProfile[];
  tasks: WorkspaceTask[];
  files: VaultFile[];
  settings: ZaraSettings;
  remoteStatus: RemoteAccessStatus;
  connectedDevices?: ConnectedRemoteDevice[];
  callLogs: WhatsAppCallRecord[];
  deviceActionLogs?: AndroidDeviceActionRecord[];
  selfUpdates?: SelfUpdateRecord[];
  ytProjects?: YtProject[];
  socialAccounts?: SocialAccount[];
  socialPosts?: SocialPost[];
  conferences?: ConferenceSession[];
  jarvisAutonomy?: JarvisAutonomyConfig;
  jarvisMissions?: JarvisMission[];
  jarvisRoutines?: JarvisRoutine[];
  jarvisEvents?: JarvisLiveEvent[];
  jarvisTelemetry?: JarvisSystemTelemetry;
}

export type DhakaDayPeriod = 'morning' | 'noon' | 'afternoon' | 'evening' | 'night';

export interface DhakaWeatherSnapshot {
  available: boolean;
  city: string;
  temperatureC?: number;
  apparentTemperatureC?: number;
  humidity?: number;
  windSpeedKmh?: number;
  weatherCode?: number;
  isDay: boolean;
  conditionBn: string;
  conditionEn: string;
  adviceBn: string;
  adviceEn: string;
  updatedAt: string;
}

export interface DhakaTimeSnapshot {
  timezone: 'Asia/Dhaka';
  iso: string;
  hour24: number;
  minute: number;
  clock12En: string;
  clockBn: string;
  dateEn: string;
  dateBn: string;
  period: DhakaDayPeriod;
  periodLabelBn: string;
  periodLabelEn: string;
  greetingBn: string;
  greetingEn: string;
}

export interface SystemReadinessCheckItem {
  id: 'ai_brain' | 'host_resources' | 'agents_memory' | 'pc_control';
  labelBn: string;
  labelEn: string;
  ok: boolean;
  detailBn: string;
  detailEn: string;
}

export interface SystemReadinessReport {
  readyForWork: boolean;
  checkedAt: string;
  summaryBn: string;
  summaryEn: string;
  checks: SystemReadinessCheckItem[];
  metrics: {
    readyBrains: number;
    totalBrains: number;
    primaryBrain: string;
    activeAgents: number;
    freeRamGb: number;
    totalRamGb: number;
    connectedDevices: number;
  };
}

export interface DhakaEnvironmentPayload {
  timezone: 'Asia/Dhaka';
  time: DhakaTimeSnapshot;
  weather: DhakaWeatherSnapshot;
  systemCheck?: SystemReadinessReport;
  welcomeMessageBn: string;
  welcomeMessageEn: string;
}

export interface NetDiagnosticsReport {
  targetUrl: string;
  hostname: string;
  resolvedIps: string[];
  dns: {
    a: string[];
    aaaa: string[];
    mx: Array<{ exchange: string; priority: number }>;
    hasSpf: boolean;
    hasDmarc: boolean;
  };
  tls?: {
    valid: boolean;
    issuer: string;
    subject: string;
    validTo: string;
    daysRemaining: number;
    protocol: string;
  };
  http: {
    ok: boolean;
    status: number;
    statusText: string;
    latencyMs: number;
    server?: string;
    securityHeaders: {
      hsts: boolean;
      csp: boolean;
      xContentTypeOptions: boolean;
      xFrameOptions: boolean;
      referrerPolicy: boolean;
    };
  };
  checkedAt: string;
}

export interface AuthorizedMeshNode {
  id: string;
  name: string;
  url: string;
  kind: 'server' | 'webhook' | 'smart_device';
  tokenConfigured: boolean;
  lastStatus?: {
    ok: boolean;
    statusCode?: number;
    latencyMs?: number;
    checkedAt: string;
    message?: string;
  };
  createdAt: string;
}

export interface YtCharacter {
  id: string;
  name: string;
  role: string;
  appearancePrompt: string;
  voiceStyle: string;
  styleNotes?: string;
  previewDataUrl?: string;
}

export interface YtScene {
  id: string;
  index: number;
  title: string;
  narration: string;
  visualPrompt: string;
  durationSec: number;
  characterIds: string[];
  imageDataUrl?: string;
  videoUrl?: string;
  voiceAudioDataUrl?: string;
  voiceMimeType?: string;
}

export interface YtSeoPack {
  titles: string[];
  selectedTitle: string;
  description: string;
  tags: string[];
  hashtags: string[];
  targetKeywords: string[];
  thumbnailPrompt: string;
  thumbnailOverlayText: string;
  thumbnailDataUrl?: string;
}

export interface YtUploadStatus {
  status: 'draft' | 'scheduled' | 'uploaded' | 'failed';
  videoId?: string;
  videoUrl?: string;
  channelTitle?: string;
  privacyStatus?: 'private' | 'unlisted' | 'public';
  publishAt?: string;
  error?: string;
  updatedAt: string;
}

export interface YtProject {
  id: string;
  topic: string;
  language: 'bn' | 'en';
  format: '16:9' | '9:16';
  tone: string;
  storyTitle: string;
  hook: string;
  fullScript: string;
  characters: YtCharacter[];
  scenes: YtScene[];
  fullVoiceAudioDataUrl?: string;
  fullVoiceMimeType?: string;
  seo: YtSeoPack;
  uploadStatus?: YtUploadStatus;
  createdAt: string;
  updatedAt: string;
}

export type SocialPlatformId =
  | 'facebook'
  | 'instagram'
  | 'x'
  | 'linkedin'
  | 'tiktok'
  | 'threads'
  | 'discord'
  | 'telegram'
  | 'reddit'
  | 'youtube'
  | 'webhook';

export interface SocialPlatformDescriptor {
  id: SocialPlatformId;
  name: string;
  category: 'meta' | 'social' | 'messaging' | 'video' | 'custom';
  oauthSupported: boolean;
  oauthConfigured: boolean;
  callbackPath: string;
  envHint: string[];
  tokenHelp: string;
  supportsDirectPublish: boolean;
}

export interface SocialAccount {
  id: string;
  platform: SocialPlatformId;
  accountName: string;
  handle: string;
  externalAccountId?: string;
  authMethod: 'oauth' | 'token' | 'webhook';
  status: 'connected' | 'needs_reauth' | 'error';
  tokenConfigured: boolean;
  avatarUrl?: string;
  followersCount?: number;
  scopes?: string[];
  note?: string;
  connectedAt: string;
  lastVerifiedAt?: string;
}

export interface SocialPostVariant {
  platform: SocialPlatformId;
  accountId: string;
  accountName: string;
  text: string;
  hashtags: string[];
  status: 'draft' | 'scheduled' | 'published' | 'failed';
  externalPostId?: string;
  externalPostUrl?: string;
  error?: string;
  publishedAt?: string;
}

export interface SocialPost {
  id: string;
  topic: string;
  language: 'bn' | 'en';
  tone: string;
  mediaUrl?: string;
  scheduledAt?: string;
  createdByAgentId: string;
  variants: SocialPostVariant[];
  createdAt: string;
  updatedAt: string;
}

export interface ConferenceTurn {
  id: string;
  speakerType: 'user' | 'boss' | 'agent' | 'system';
  agentId: string;
  speakerName: string;
  speakerRole: string;
  voiceName?: VoiceName;
  content: string;
  targetAgentIds?: string[];
  workSummaryUsed?: string;
  assignedTaskTitle?: string;
  brainUsed?: BrainProviderId;
  createdAt: string;
}

export interface ConferenceAssignment {
  id: string;
  agentId: string;
  agentName: string;
  taskTitle: string;
  details: string;
  workspaceTaskId?: string;
  status: 'assigned' | 'in_progress' | 'completed';
  executionOutput?: string;
  createdAt: string;
}

export interface ConferenceSession {
  id: string;
  title: string;
  topic: string;
  bossAgentId: string;
  participantAgentIds: string[];
  status: 'active' | 'ended';
  turns: ConferenceTurn[];
  assignments: ConferenceAssignment[];
  createdAt: string;
  updatedAt: string;
}

export interface PcControlPermissionsConfig {
  pcControlEnabled: boolean;
  allowAppLaunchAndClose: boolean;
  allowGuiAutomation: boolean;
  allowFileSystem: boolean;
  allowTerminalCommands: boolean;
}

export interface PcEnvironmentInfo {
  platform: string;
  isWindows: boolean;
  hostname: string;
  username: string;
  arch: string;
  totalMemoryGb: number;
  freeMemoryGb: number;
  homeDir: string;
  desktopDir: string;
  documentsDir: string;
  downloadsDir: string;
  screenWidth?: number;
  screenHeight?: number;
}

export interface PcInstalledApp {
  name: string;
  appId?: string;
  launchTarget: string;
  source: 'start_apps' | 'registry' | 'shortcut' | 'builtin' | 'desktop_entry';
}

export interface PcRunningWindow {
  pid: number;
  processName: string;
  windowTitle: string;
  memoryMb: number;
  responding?: boolean;
  executablePath?: string;
}

export type PcAutomationStep =
  | { type: 'focus_window'; target: string }
  | { type: 'wait'; ms: number }
  | { type: 'mouse_move'; x: number; y: number }
  | { type: 'mouse_click'; x?: number; y?: number; button?: 'left' | 'right' | 'double' }
  | { type: 'mouse_drag'; x: number; y: number; toX: number; toY: number }
  | { type: 'mouse_scroll'; deltaY: number; x?: number; y?: number }
  | { type: 'type_text'; text: string; pressEnter?: boolean }
  | { type: 'press_hotkey'; keys: string };

export interface PcActionRecord {
  id: string;
  action: string;
  target?: string;
  status: 'completed' | 'failed' | 'denied';
  summary: string;
  requestedBy: string;
  createdAt: string;
}

export interface PcControlStatus {
  environment: PcEnvironmentInfo;
  permissions: PcControlPermissionsConfig;
  recentLogs: PcActionRecord[];
}

export type UserDetectedMood =
  | 'happy'
  | 'calm'
  | 'focused'
  | 'tired'
  | 'stressed'
  | 'sad'
  | 'excited'
  | 'away'
  | 'unknown';

export type ZaraEmotionMood =
  | 'warm'
  | 'caring'
  | 'cheerful'
  | 'focused'
  | 'concerned'
  | 'proud'
  | 'supportive';

export interface CompanionPresenceState {
  webcamActive: boolean;
  userMood: UserDetectedMood;
  userMoodLabelBn: string;
  userMoodLabelEn: string;
  userEnergyLevel: 'high' | 'moderate' | 'low' | 'unknown';
  zaraEmotion: ZaraEmotionMood;
  zaraEmotionLabelBn: string;
  zaraEmotionLabelEn: string;
  zaraFeelingNoteBn: string;
  zaraFeelingNoteEn: string;
  visualObservationBn: string;
  visualObservationEn: string;
  proactiveNeedBn: string;
  proactiveNeedEn: string;
  lastObservedAt?: string;
  lastCheckInSpokenAt?: string;
  frameAvailable: boolean;
}

export type JarvisProactivityLevel = 'quiet' | 'balanced' | 'jarvis_full';

export interface JarvisAutonomyConfig {
  enabled: boolean;
  proactivityLevel: JarvisProactivityLevel;
  liveVoiceUpdates: boolean;
  proactiveCheckInMinutes: number;
  systemMonitorEnabled: boolean;
  autoExecuteTasks: boolean;
  announceForegroundAppChanges: boolean;
}

export interface JarvisMissionStep {
  id: string;
  title: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  detail?: string;
  startedAt?: string;
  completedAt?: string;
}

export interface JarvisMission {
  id: string;
  title: string;
  goal: string;
  source: 'user' | 'autonomous' | 'routine';
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  progressPct: number;
  currentStepLabel: string;
  steps: JarvisMissionStep[];
  resultSummary?: string;
  error?: string;
  brainUsed?: BrainProviderId;
  toolActions: ToolActionLog[];
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

export interface JarvisRoutine {
  id: string;
  name: string;
  description: string;
  prompt: string;
  triggerType: 'interval' | 'daily_time' | 'event';
  intervalMinutes?: number;
  dailyTime?: string;
  eventType?: 'high_ram' | 'app_opened' | 'idle_check';
  enabled: boolean;
  lastRunAt?: string;
  lastOutcome?: string;
  createdAt: string;
}

export interface JarvisLiveEvent {
  id: string;
  kind: 'proactive' | 'mission_start' | 'mission_progress' | 'mission_done' | 'system_alert' | 'routine';
  title: string;
  message: string;
  speakText?: string;
  shouldSpeak: boolean;
  missionId?: string;
  createdAt: string;
}

export interface JarvisSystemTelemetry {
  cpuLoadPct: number;
  ramUsedPct: number;
  freeRamGb: number;
  totalRamGb: number;
  uptimeMinutes: number;
  activeWindowTitle?: string;
  activeProcessName?: string;
  isWindows: boolean;
  sampledAt: string;
}

