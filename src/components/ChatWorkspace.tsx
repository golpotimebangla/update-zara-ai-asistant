import { useCallback, useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertTriangle,
  Bot,
  Check,
  ChevronUp,
  Clapperboard,
  Copy,
  Cpu,
  Eye,
  EyeOff,
  ExternalLink,
  FileText,
  FolderOpen,
  Globe,
  Loader2,
  Mic,
  MicOff,
  Paperclip,
  Plus,
  RotateCcw,
  Send,
  Share2,
  Sparkles,
  Square,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import VoiceVisualizer, { type VoiceVisualizerPhase } from './VoiceVisualizer';
import GeminiVoiceOverlay from './GeminiVoiceOverlay';
import { useAutoVoiceInput } from '../hooks/useAutoVoiceInput';
import { useGeminiVoiceInput } from '../hooks/useGeminiVoiceInput';
import { authFetch } from '../security/session';
import { speakWithBrowserVoice } from '../utils/bengaliSpeech';
import { detectClientReplyMode } from '../utils/designTheme';
import { detectVoiceUiCommand } from '../utils/voiceCommands';
import type {
  AgentProfile,
  AttachmentItem,
  BrainProviderId,
  BrainProviderInfo,
  ChatMessage,
  ChatThread,
  GroundingSource,
  LanguageMode,
  SelfDesignTestReport,
  ThinkingMode,
  ToolActionLog,
  VaultFile,
  VoiceName,
} from '../types';

interface ChatWorkspaceProps {
  threads: ChatThread[];
  activeThreadId: string;
  messages: ChatMessage[];
  agents: AgentProfile[];
  vaultFiles: VaultFile[];
  brains: BrainProviderInfo[];
  primaryBrain: BrainProviderId;
  secondaryBrain: BrainProviderId;
  onOpenBrainWizard: () => void;
  defaultThinking: ThinkingMode;
  defaultSearch: boolean;
  defaultVoice: VoiceName;
  languageMode: LanguageMode;
  outputMode: 'voice' | 'text';
  autoSpeak: boolean;
  autoListen: boolean;
  onChangeOutputMode: (next: 'voice' | 'text') => Promise<void>;
  onToggleAutoSpeak: (next: boolean) => Promise<void>;
  onToggleAutoListen: (next: boolean) => Promise<void>;
  pendingVaultFileId?: string | null;
  onClearPendingVaultFile: () => void;
  pendingPrompt?: { threadId: string; prompt: string; agentId: string } | null;
  onClearPendingPrompt: () => void;
  onSelectThread: (threadId: string) => Promise<void>;
  onCreateThread: (agentId?: string) => Promise<string>;
  onDeleteThread: (threadId: string) => Promise<void>;
  onOpenYtStudio?: (projectId?: string) => void;
  onOpenSocialHub?: () => void;
  onOpenConference?: (conferenceId?: string) => void;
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
  onNotify: (msg: string) => void;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to encode audio'));
    reader.readAsDataURL(blob);
  });
}

export default function ChatWorkspace({
  threads,
  activeThreadId,
  messages,
  agents,
  vaultFiles,
  brains,
  primaryBrain,
  secondaryBrain,
  onOpenBrainWizard,
  defaultThinking,
  defaultSearch,
  defaultVoice,
  languageMode,
  outputMode,
  autoSpeak,
  autoListen,
  onChangeOutputMode,
  onToggleAutoSpeak,
  onToggleAutoListen,
  pendingVaultFileId,
  onClearPendingVaultFile,
  pendingPrompt,
  onClearPendingPrompt,
  onSelectThread,
  onCreateThread,
  onDeleteThread,
  onOpenYtStudio,
  onOpenSocialHub,
  onOpenConference,
  onStreamCompleted,
  onNotify,
}: ChatWorkspaceProps) {
  const activeThread = threads.find((t) => t.id === activeThreadId);
  const [selectedAgentId, setSelectedAgentId] = useState(activeThread?.agentId || 'zara-core');
  const [preferredBrain, setPreferredBrain] = useState<'auto' | BrainProviderId>('auto');
  const [thinkingMode, setThinkingMode] = useState<ThinkingMode>(defaultThinking);
  const [enableSearch, setEnableSearch] = useState(defaultSearch);
  const [textComposerOpen, setTextComposerOpen] = useState(false);
  const [revealedTextMsgIds, setRevealedTextMsgIds] = useState<Record<string, boolean>>({});
  const [pendingReplyMode, setPendingReplyMode] = useState<'voice' | 'text'>(outputMode);
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [attachedVaultIds, setAttachedVaultIds] = useState<string[]>([]);
  const [showVaultPicker, setShowVaultPicker] = useState(false);

  const brainName = (id: BrainProviderId) =>
    brains.find((b) => b.id === id)?.name || id;

  const [streaming, setStreaming] = useState(false);
  const [streamText, setStreamText] = useState('');
  const [streamTools, setStreamTools] = useState<ToolActionLog[]>([]);
  const [optimisticUserText, setOptimisticUserText] = useState<string | null>(null);
  const [chatError, setChatError] = useState<{ message: string; retryPrompt?: string } | null>(null);

  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [speakingText, setSpeakingText] = useState('');
  const [activeAudioEl, setActiveAudioEl] = useState<HTMLAudioElement | null>(null);
  const [fallbackSpeechLevel, setFallbackSpeechLevel] = useState(0);
  const [liveMicLevel, setLiveMicLevel] = useState(0);
  const [showAvatarStage, setShowAvatarStage] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [transcribingDictation, setTranscribingDictation] = useState(false);
  const autoVoiceFallbackRef = useRef<(() => void) | null>(null);
  const autoVoicePauseRef = useRef<(() => void) | null>(null);
  const handleSendRef = useRef<
    ((customPrompt?: string, overrideThreadId?: string, overrideAgentId?: string) => Promise<void>) | null
  >(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const browserSpeechCancelRef = useRef<(() => void) | null>(null);
  const speechSessionRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return () => {
      if (audioPlayerRef.current) {
        audioPlayerRef.current.pause();
        audioPlayerRef.current = null;
      }
      browserSpeechCancelRef.current?.();
      browserSpeechCancelRef.current = null;
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    if (activeThread?.agentId) {
      setSelectedAgentId(activeThread.agentId);
      const agent = agents.find((a) => a.id === activeThread.agentId);
      if (agent) {
        setThinkingMode(agent.defaultThinking);
        setEnableSearch(agent.defaultSearch);
      }
    }
  }, [activeThread?.id, activeThread?.agentId, agents]);

  useEffect(() => {
    if (pendingVaultFileId && !attachedVaultIds.includes(pendingVaultFileId)) {
      setAttachedVaultIds((prev) => [...prev, pendingVaultFileId]);
      onClearPendingVaultFile();
    }
  }, [pendingVaultFileId, attachedVaultIds, onClearPendingVaultFile]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, streamText, optimisticUserText, chatError]);

  const handleAgentChange = (id: string) => {
    setSelectedAgentId(id);
    const agent = agents.find((a) => a.id === id);
    if (agent) {
      setThinkingMode(agent.defaultThinking);
      setEnableSearch(agent.defaultSearch);
    }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList?.length) return;
    const next: AttachmentItem[] = [];
    for (const file of Array.from(fileList)) {
      if (file.size > 10 * 1024 * 1024) {
        onNotify(`${file.name} exceeds 10 MB limit.`);
        continue;
      }
      const isText =
        file.type.startsWith('text/') ||
        /\.(ts|tsx|js|jsx|json|md|py|cpp|h|css|html|csv|txt)$/i.test(file.name);
      if (isText) {
        const textContent = await file.text();
        next.push({
          id: `${Date.now()}-${file.name}`,
          name: file.name,
          mimeType: file.type || 'text/plain',
          dataBase64: '',
          textContent,
        });
      } else {
        const dataBase64 = await fileToBase64(file);
        next.push({
          id: `${Date.now()}-${file.name}`,
          name: file.name,
          mimeType: file.type || 'application/octet-stream',
          dataBase64,
        });
      }
    }
    setAttachments((prev) => [...prev, ...next]);
    e.target.value = '';
  };

  const handleVoiceTranscriptRef = useRef<(text: string) => Promise<void>>(async () => undefined);

  const geminiVoice = useGeminiVoiceInput({
    languageMode,
    onTranscriptReady: async (transcript) => {
      await handleVoiceTranscriptRef.current(transcript);
    },
    onError: (msg) => {
      onNotify(msg);
    },
  });

  const recordingDictation = geminiVoice.isListening;

  const stopSpeaking = useCallback(() => {
    speechSessionRef.current += 1;
    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
      audioPlayerRef.current = null;
    }
    browserSpeechCancelRef.current?.();
    browserSpeechCancelRef.current = null;
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setActiveAudioEl(null);
    setFallbackSpeechLevel(0);
    setSpeakingMessageId(null);
    setSpeakingText('');
  }, []);

  const toggleDictation = () => {
    if (geminiVoice.isListening) {
      geminiVoice.finishNow(true);
      return;
    }
    stopSpeaking();
    autoVoicePauseRef.current?.();
    geminiVoice.start(true);
  };

  const speakWithBrowserFallback = (msgId: string, text: string, sessionId: number) => {
    if (speechSessionRef.current !== sessionId) return;
    browserSpeechCancelRef.current?.();
    browserSpeechCancelRef.current = null;
    if (!('speechSynthesis' in window) || !text.trim()) {
      setSpeakingMessageId(null);
      setSpeakingText('');
      setFallbackSpeechLevel(0);
      return;
    }
    setActiveAudioEl(null);
    setSpeakingMessageId(msgId);
    setSpeakingText(text);
    browserSpeechCancelRef.current = speakWithBrowserVoice({
      text,
      languageMode,
      onStart: () => {
        if (speechSessionRef.current === sessionId) setFallbackSpeechLevel(0.45);
      },
      onBoundary: () => {
        if (speechSessionRef.current === sessionId) {
          setFallbackSpeechLevel(0.55 + Math.random() * 0.35);
        }
      },
      onEnd: () => {
        if (speechSessionRef.current !== sessionId) return;
        browserSpeechCancelRef.current = null;
        setFallbackSpeechLevel(0);
        setSpeakingMessageId(null);
        setSpeakingText('');
      },
      onError: () => {
        if (speechSessionRef.current !== sessionId) return;
        browserSpeechCancelRef.current = null;
        setFallbackSpeechLevel(0);
        setSpeakingMessageId(null);
        setSpeakingText('');
      },
    });
  };

  const speakMessage = async (msgId: string, text: string) => {
    if (speakingMessageId === msgId) {
      stopSpeaking();
      return;
    }
    const sessionId = ++speechSessionRef.current;
    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
      audioPlayerRef.current = null;
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingMessageId(msgId);
    setSpeakingText(text);
    try {
      const res = await authFetch('/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          voiceName: defaultVoice,
          style:
            languageMode !== 'en'
              ? 'Soft, sweet, gentle, melodic young Bengali woman voice (কোমল, মোলায়েম ও মিষ্টি নারী কণ্ঠ); calm soothing warmth, affectionate natural Bengali cadence'
              : 'Soft, sweet, gentle, melodic young woman voice; calm soothing warmth, affectionate conversational cadence',
        }),
      });
      if (speechSessionRef.current !== sessionId) return;
      const data = (await res.json()) as { audioBase64?: string; mimeType?: string; error?: string };
      if (speechSessionRef.current !== sessionId) return;
      if (!res.ok || !data.audioBase64) {
        speakWithBrowserFallback(msgId, text, sessionId);
        return;
      }
      const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
      audio.volume = 1.0;
      audio.muted = false;
      audioPlayerRef.current = audio;
      setActiveAudioEl(audio);
      setFallbackSpeechLevel(0);

      let settled = false;
      let watchdog: number | null = null;
      const clearAudioState = () => {
        if (settled) return;
        settled = true;
        if (watchdog !== null) {
          window.clearTimeout(watchdog);
          watchdog = null;
        }
        if (speechSessionRef.current !== sessionId) return;
        setActiveAudioEl(null);
        setSpeakingMessageId(null);
        setSpeakingText('');
      };

      audio.onended = clearAudioState;
      audio.onerror = () => {
        if (settled) return;
        settled = true;
        if (watchdog !== null) window.clearTimeout(watchdog);
        if (speechSessionRef.current !== sessionId) return;
        setActiveAudioEl(null);
        speakWithBrowserFallback(msgId, text, sessionId);
      };
      audio.onloadedmetadata = () => {
        if (Number.isFinite(audio.duration) && audio.duration > 0 && !settled) {
          if (watchdog !== null) window.clearTimeout(watchdog);
          watchdog = window.setTimeout(clearAudioState, Math.ceil(audio.duration * 1000) + 2500);
        }
      };
      watchdog = window.setTimeout(clearAudioState, 45000);

      try {
        await audio.play();
        if (speechSessionRef.current !== sessionId) {
          audio.pause();
        }
      } catch (playErr) {
        if (watchdog !== null) window.clearTimeout(watchdog);
        settled = true;
        if (speechSessionRef.current !== sessionId) return;
        setActiveAudioEl(null);
        const name = playErr instanceof Error ? playErr.name : '';
        if (name === 'NotAllowedError') {
          onNotify('ব্রাউজার অডিও আনমিউট করতে স্ক্রিনে ১ বার ট্যাপ করে Listen চাপুন।');
        }
        speakWithBrowserFallback(msgId, text, sessionId);
      }
    } catch {
      if (speechSessionRef.current === sessionId) {
        speakWithBrowserFallback(msgId, text, sessionId);
      }
    }
  };

  const copyMessage = async (msgId: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(msgId);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const handleSend = async (customPrompt?: string, overrideThreadId?: string, overrideAgentId?: string) => {
    const text = (customPrompt ?? input).trim();
    if (streaming) return;
    if (!text && attachments.length === 0 && attachedVaultIds.length === 0) return;

    if (text && detectVoiceUiCommand(text) === 'open-conference' && attachments.length === 0) {
      if (!customPrompt) setInput('');
      onNotify('সকল এজেন্ট নিয়ে কনফারেন্স রুম খোলা হচ্ছে।');
      onOpenConference?.();
      if (autoSpeak) {
        void speakMessage(`ui-conf-${Date.now()}`, 'ঠিক আছে, সকল এজেন্ট নিয়ে কনফারেন্স রুম খুলে দিয়েছি।');
      }
      return;
    }

    const chosenAgentId = overrideAgentId || selectedAgentId;
    const targetThreadId = overrideThreadId || activeThreadId || (await onCreateThread(chosenAgentId));
    const currentAttachments = [...attachments];
    const currentVaultIds = [...attachedVaultIds];
    const expectedReplyMode = detectClientReplyMode(text, outputMode);

    if (!customPrompt) setInput('');
    setAttachments([]);
    setAttachedVaultIds([]);
    setChatError(null);
    setPendingReplyMode(expectedReplyMode);
    setOptimisticUserText(text || 'Analyze attached files');
    setStreaming(true);
    setStreamText('');
    setStreamTools([]);

    try {
      const response = await authFetch('/api/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          threadId: targetThreadId,
          content: text,
          agentId: chosenAgentId,
          enableSearch,
          thinkingMode,
          preferredBrain: preferredBrain === 'auto' ? undefined : preferredBrain,
          replyMode: expectedReplyMode,
          attachments: currentAttachments,
          vaultFileIds: currentVaultIds,
        }),
      });

      if (!response.ok || !response.body) {
        const errBody = await response.json().catch(() => ({}));
        throw new Error((errBody as { error?: string }).error || `HTTP ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let currentEvent = '';
      let doneReceived = false;
      let receivedText = '';

      const processLines = (rawLines: string[]) => {
        for (const rawLine of rawLines) {
          const line = rawLine.trimEnd();
          if (line.startsWith('event:')) {
            currentEvent = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            const rawJson = line.slice(5).trim();
            if (!rawJson) continue;
            const payload = JSON.parse(rawJson);
            if (currentEvent === 'token' && payload.text) {
              receivedText += String(payload.text);
              setStreamText((prev) => prev + String(payload.text));
            } else if (currentEvent === 'tool' && Array.isArray(payload.actions)) {
              setStreamTools((prev) => [...prev, ...payload.actions]);
              for (const act of payload.actions) {
                if (act?.data?.ui === 'youtube') {
                  window.dispatchEvent(new CustomEvent('zara-youtube', { detail: act.data }));
                }
                if (
                  act?.name === 'open_agent_conference' ||
                  act?.name === 'assign_in_conference' ||
                  act?.data?.tab === 'conference'
                ) {
                  onOpenConference?.(act?.data?.conferenceId);
                }
              }
            } else if (currentEvent === 'approval') {
              window.dispatchEvent(new CustomEvent('zara-approval', { detail: payload }));
            } else if (currentEvent === 'error') {
              throw new Error(payload.message || 'Streaming error');
            } else if (currentEvent === 'done') {
              doneReceived = true;
              onStreamCompleted(payload);
              const resolvedReplyMode: 'voice' | 'text' =
                payload?.replyMode === 'voice' || payload?.replyMode === 'text'
                  ? payload.replyMode
                  : payload?.assistantMessage?.replyMode === 'voice' ||
                      payload?.assistantMessage?.replyMode === 'text'
                    ? payload.assistantMessage.replyMode
                    : expectedReplyMode;
              if (
                payload?.assistantMessage?.content &&
                (resolvedReplyMode === 'voice' || autoSpeak)
              ) {
                void speakMessage(
                  String(payload.assistantMessage.id || `auto-${Date.now()}`),
                  String(payload.assistantMessage.content),
                );
              }
            }
          }
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        processLines(lines);
      }
      buffer += decoder.decode();
      if (buffer.trim()) {
        processLines(buffer.split('\n'));
      }

      if (!doneReceived && !receivedText.trim()) {
        throw new Error('No response received from ZARA brain. Check Brain Setup / API key.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to reach ZARA brain';
      setChatError({ message: msg, retryPrompt: text });
      onNotify(msg);
    } finally {
      setStreaming(false);
      setStreamText('');
      setStreamTools([]);
      setOptimisticUserText(null);
    }
  };

  const transcribeAndAutoSend = useCallback(
    async (blob: Blob) => {
      if (blob.size < 400) return;
      setTranscribingDictation(true);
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
        if (!res.ok) throw new Error(data.error || 'Transcription failed');
        const transcript = data.transcript?.trim();
        if (transcript) {
          await handleVoiceTranscriptRef.current(transcript);
        }
      } catch (err) {
        onNotify(
          err instanceof Error
            ? `${err.message} — ভয়েস আবার বলুন।`
            : 'Voice transcription failed — আবার বলুন।',
        );
      } finally {
        setTranscribingDictation(false);
      }
    },
    [languageMode, onNotify],
  );

  handleSendRef.current = handleSend;
  handleVoiceTranscriptRef.current = async (rawText: string) => {
    const clean = rawText.trim();
    if (!clean) return;
    const uiCmd = detectVoiceUiCommand(clean);
    if (uiCmd === 'open-textbox') {
      setTextComposerOpen(true);
      onNotify('টেক্সট বক্স ওপেন করা হয়েছে।');
      if (autoSpeak) {
        void speakMessage(`ui-open-${Date.now()}`, 'ঠিক আছে, টেক্সট বক্স খুলে দিয়েছি।');
      }
      return;
    }
    if (uiCmd === 'hide-textbox') {
      setTextComposerOpen(false);
      onNotify('টেক্সট বক্স হাইড করা হয়েছে।');
      if (autoSpeak) {
        void speakMessage(`ui-hide-${Date.now()}`, 'টেক্সট বক্স হাইড করে দিয়েছি।');
      }
      return;
    }
    if (uiCmd === 'open-conference') {
      onNotify('সকল এজেন্ট নিয়ে কনফারেন্স রুম খোলা হচ্ছে।');
      onOpenConference?.();
      if (autoSpeak) {
        void speakMessage(`ui-conf-${Date.now()}`, 'ঠিক আছে, সকল এজেন্ট নিয়ে কনফারেন্স রুম খুলে দিয়েছি।');
      }
      return;
    }
    await handleSendRef.current?.(clean);
  };

  const autoVoice = useAutoVoiceInput({
    enabled: autoListen,
    isBusy: streaming || transcribingDictation || geminiVoice.phase !== 'idle',
    isSpeaking: Boolean(speakingMessageId),
    currentSpokenText: speakingText,
    onInterruptSpeaking: stopSpeaking,
    languageMode,
    onAudioCaptured: transcribeAndAutoSend,
    onTranscriptCaptured: (txt) => handleVoiceTranscriptRef.current(txt),
    onLevel: (lvl) => setLiveMicLevel(lvl),
  });

  autoVoiceFallbackRef.current = autoVoice.switchToBrowserSpeechFallback;
  autoVoicePauseRef.current = autoVoice.pauseForManual;

  const autoVoiceOverlayActive =
    geminiVoice.phase === 'idle' &&
    autoListen &&
    !speakingMessageId &&
    (autoVoice.isSpeechDetected || Boolean(autoVoice.interimTranscript.trim()) || transcribingDictation);

  useEffect(() => {
    if (pendingPrompt && pendingPrompt.prompt.trim()) {
      const { threadId, prompt, agentId } = pendingPrompt;
      setSelectedAgentId(agentId);
      onClearPendingPrompt();
      void handleSend(prompt, threadId, agentId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingPrompt]);

  return (
    <div className="relative flex h-[calc(100vh-56px)] overflow-hidden bg-slate-100 dark:bg-[#040710]">
      {/* Atmospheric Holographic Backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-85"
        style={{
          backgroundImage:
            'radial-gradient(circle at 30% 25%, rgba(14,165,233,0.16), transparent 45%), radial-gradient(circle at 78% 72%, rgba(37,99,235,0.14), transparent 42%), radial-gradient(circle at 50% 50%, rgba(20,184,166,0.08), transparent 55%)',
        }}
      />

      {/* Thread History Panel */}
      <aside className="relative z-10 hidden w-64 shrink-0 flex-col border-r border-slate-200/80 bg-white/65 backdrop-blur-2xl dark:border-cyan-400/15 dark:bg-[#050A16]/40 md:flex">
        <div className="flex items-center justify-between border-b border-slate-200/80 p-3.5 dark:border-cyan-400/15">
          <span className="text-xs font-semibold tracking-wide text-slate-500 dark:text-cyan-200/70">
            Conversations
          </span>
          <button
            type="button"
            onClick={() => void onCreateThread(selectedAgentId)}
            className="inline-flex items-center gap-1 rounded-md bg-cyan-500/85 px-2.5 py-1 text-xs font-medium text-slate-950 transition-colors hover:bg-cyan-400 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New</span>
          </button>
        </div>
        <div className="flex-1 space-y-1 overflow-y-auto p-2">
          {threads.map((thread) => {
            const active = thread.id === activeThreadId;
            return (
              <div
                key={thread.id}
                className={`group flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors ${
                  active
                    ? 'border border-cyan-400/30 bg-cyan-500/12 text-blue-700 dark:text-cyan-300'
                    : 'text-slate-700 hover:bg-slate-200/50 dark:text-slate-300 dark:hover:bg-white/[0.05]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => void onSelectThread(thread.id)}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="truncate text-xs font-medium">{thread.title}</p>
                  <p className="mt-0.5 truncate text-[11px] text-slate-400">
                    {agents.find((a) => a.id === thread.agentId)?.name || 'ZARA Core'}
                  </p>
                </button>
                {threads.length > 1 && (
                  <button
                    type="button"
                    onClick={() => void onDeleteThread(thread.id)}
                    aria-label="Delete conversation"
                    className="opacity-0 transition-opacity group-hover:opacity-100 text-slate-400 hover:text-rose-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </aside>

      {/* Main Conversation Column with Centered Smoke Avatar Stage */}
      <div className="relative z-10 flex min-w-0 flex-1 flex-col bg-transparent">
        {/* Centered Volumetric Smoke Avatar Stage (Zero Images) */}
        {showAvatarStage && (
          <div className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center overflow-hidden">
            <VoiceVisualizer
              variant="stage"
              phase={
                (speakingMessageId
                  ? 'speaking'
                  : geminiVoice.isListening || autoVoice.isListening
                    ? 'listening'
                    : streaming || transcribingDictation || geminiVoice.isTranscribing
                      ? 'thinking'
                      : 'idle') as VoiceVisualizerPhase
              }
              audioElement={activeAudioEl}
              fallbackLevel={
                speakingMessageId
                  ? fallbackSpeechLevel
                  : geminiVoice.isListening
                    ? geminiVoice.audioLevel
                    : autoVoice.isListening
                      ? liveMicLevel
                      : 0
              }
              voiceLabel={defaultVoice}
            />
          </div>
        )}

        {/* Toolbar */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/50 bg-white/30 px-4 py-2.5 backdrop-blur-xl dark:border-cyan-400/15 dark:bg-transparent sm:px-6">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5 rounded-lg border border-slate-200/80 bg-white/70 px-2.5 py-1.5 backdrop-blur-md dark:border-cyan-400/20 dark:bg-[#081022]/55">
              <Bot className="h-3.5 w-3.5 text-cyan-500" />
              <select
                value={selectedAgentId}
                onChange={(e) => handleAgentChange(e.target.value)}
                aria-label="Select AI Agent"
                className="bg-transparent text-xs font-medium text-slate-800 focus:outline-none dark:text-slate-200"
              >
                {agents.map((a) => (
                  <option key={a.id} value={a.id} className="dark:bg-[#0A1122]">
                    {a.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1 rounded-lg border border-slate-200/80 bg-white/70 p-0.5 backdrop-blur-md dark:border-cyan-400/20 dark:bg-[#081022]/55">
              {(['low', 'medium', 'high', 'xhigh'] as ThinkingMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setThinkingMode(mode)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    thinkingMode === mode
                      ? 'bg-cyan-500 text-slate-950 shadow-sm'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  {mode === 'xhigh' ? 'Deep' : mode.charAt(0).toUpperCase() + mode.slice(1)}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setEnableSearch((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                enableSearch
                  ? 'border-cyan-400/40 bg-cyan-500/15 text-blue-700 dark:text-cyan-300'
                  : 'border-slate-200/80 bg-white/70 text-slate-500 dark:border-white/10 dark:bg-[#081022]/55 dark:text-slate-400'
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              <span>Web Search {enableSearch ? 'On' : 'Off'}</span>
            </button>

            <button
              type="button"
              onClick={() => void onToggleAutoListen(!autoListen)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                autoListen
                  ? 'border-teal-400/40 bg-teal-500/15 text-teal-700 dark:text-teal-300'
                  : 'border-slate-200/80 bg-white/70 text-slate-500 dark:border-white/10 dark:bg-[#081022]/55 dark:text-slate-400'
              }`}
              title="Toggle continuous hands-free voice input"
            >
              {autoListen ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
              <span>{autoListen ? 'Auto Mic On' : 'Auto Mic Off'}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                void onChangeOutputMode(outputMode === 'voice' ? 'text' : 'voice')
              }
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                outputMode === 'voice'
                  ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                  : 'border-amber-400/40 bg-amber-500/15 text-amber-700 dark:text-amber-300'
              }`}
              title="Toggle Voice-First reply vs Text reply default"
            >
              <Volume2 className="h-3.5 w-3.5" />
              <span>{outputMode === 'voice' ? 'Reply: Voice' : 'Reply: Text'}</span>
            </button>

            <button
              type="button"
              onClick={() => void onToggleAutoSpeak(!autoSpeak)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                autoSpeak
                  ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200/80 bg-white/70 text-slate-500 dark:border-white/10 dark:bg-[#081022]/55 dark:text-slate-400'
              }`}
              title="Toggle automatic Bengali voice replies"
            >
              {autoSpeak ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
              <span>{autoSpeak ? 'Voice On' : 'Muted'}</span>
            </button>

            <div className="flex items-center gap-1.5 rounded-lg border border-slate-200/80 bg-white/70 px-2.5 py-1.5 backdrop-blur-md dark:border-cyan-400/20 dark:bg-[#081022]/55">
              <Cpu className="h-3.5 w-3.5 text-cyan-500" />
              <select
                value={preferredBrain}
                onChange={(e) => setPreferredBrain(e.target.value as 'auto' | BrainProviderId)}
                aria-label="Brain Route"
                className="bg-transparent text-xs font-medium text-slate-800 focus:outline-none dark:text-slate-200"
              >
                <option value="auto" className="dark:bg-[#0A1122]">
                  Auto ({brainName(primaryBrain)} → {brainName(secondaryBrain)})
                </option>
                {brains.map((b) => (
                  <option key={b.id} value={b.id} className="dark:bg-[#0A1122]">
                    {b.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={onOpenBrainWizard}
                className="ml-1 text-[11px] font-medium text-cyan-500 hover:underline whitespace-nowrap shrink-0"
              >
                Setup
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowAvatarStage((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                showAvatarStage
                  ? 'border-cyan-400/40 bg-cyan-500/15 text-blue-700 dark:text-cyan-300'
                  : 'border-slate-200/80 bg-white/70 text-slate-500 dark:border-white/10 dark:bg-[#081022]/55 dark:text-slate-400'
              }`}
              title="Toggle centered ZARA smoke avatar"
            >
              {showAvatarStage ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              <span>Smoke Avatar</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => void onCreateThread(selectedAgentId)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200/80 bg-white/70 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-white dark:border-cyan-400/20 dark:bg-[#081022]/55 dark:text-slate-200 md:hidden whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Chat</span>
          </button>
        </div>

        {/* Transparent Bottom-Up Message List with Top Opacity Fade */}
        <div className="zara-chat-fade-scroll relative z-10 flex-1 overflow-y-auto overscroll-contain bg-transparent px-4 pb-4 pt-28 sm:px-6">
          <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-end space-y-5">
            {messages.length === 0 && !optimisticUserText && (
              <div className="animate-zara-msg rounded-2xl border border-slate-300/40 bg-white/20 p-8 text-center backdrop-blur-md dark:border-cyan-400/15 dark:bg-transparent">
                <Sparkles className="mx-auto h-7 w-7 text-cyan-400" />
                <h2 className="mt-3 font-display text-lg font-semibold text-slate-900 dark:text-white">
                  Start a conversation with{' '}
                  {agents.find((a) => a.id === selectedAgentId)?.name || 'ZARA'}
                </h2>
                <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-600 dark:text-slate-300">
                  Paste links, upload images or code files, or type your message — ZARA analyzes
                  everything and responds aloud automatically.
                </p>
              </div>
            )}

            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`animate-zara-msg flex gap-3.5 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {msg.role === 'assistant' && (
                  <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-cyan-400/30 bg-cyan-500/10 font-display text-xs font-semibold text-cyan-500 dark:text-cyan-400 backdrop-blur-md">
                    Z
                  </div>
                )}

                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 backdrop-blur-md ${
                    msg.role === 'user'
                      ? 'border border-blue-500/25 bg-blue-600/15 text-slate-900 dark:border-cyan-400/25 dark:bg-cyan-500/15 dark:text-white'
                      : 'border border-slate-300/45 bg-white/25 text-slate-900 dark:border-cyan-400/15 dark:bg-white/[0.03] dark:text-slate-100'
                  }`}
                >
                  {msg.attachments && msg.attachments.length > 0 && (
                    <div className="mb-2.5 flex flex-wrap gap-2">
                      {msg.attachments.map((att, idx) =>
                        att.previewDataUrl ? (
                          <img
                            key={`${att.name}-${idx}`}
                            src={att.previewDataUrl}
                            alt={att.name}
                            className="max-h-40 rounded-lg border border-white/15 object-cover"
                          />
                        ) : (
                          <div
                            key={`${att.name}-${idx}`}
                            className="inline-flex items-center gap-1.5 rounded-md bg-black/15 px-2.5 py-1 text-xs"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            <span>{att.name}</span>
                          </div>
                        ),
                      )}
                    </div>
                  )}

                  {msg.toolActions && msg.toolActions.length > 0 && (
                    <div className="mb-2.5 flex flex-wrap items-center gap-2 border-b border-slate-200/70 pb-2 text-xs text-teal-600 dark:border-white/10 dark:text-teal-400">
                      {msg.toolActions.map((act, idx) => {
                        const dataObj =
                          act.data && typeof act.data === 'object'
                            ? (act.data as {
                                ui?: string;
                                tab?: string;
                                projectId?: string;
                                conferenceId?: string;
                              })
                            : undefined;
                        const showsYtStudioBtn =
                          Boolean(onOpenYtStudio) &&
                          (dataObj?.tab === 'yt-studio' ||
                            act.name.startsWith('yt_studio_'));
                        const showsSocialHubBtn =
                          Boolean(onOpenSocialHub) &&
                          (dataObj?.tab === 'social-hub' ||
                            act.name.startsWith('social_'));
                        const showsConferenceBtn =
                          Boolean(onOpenConference) &&
                          (dataObj?.tab === 'conference' ||
                            act.name === 'open_agent_conference' ||
                            act.name === 'assign_in_conference');
                        return (
                          <span
                            key={`${act.name}-${idx}`}
                            className="inline-flex flex-wrap items-center gap-2"
                          >
                            <span className="inline-flex items-center gap-1">
                              <Check className="h-3.5 w-3.5" />
                              <span>{act.summary}</span>
                            </span>
                            {showsYtStudioBtn && (
                              <button
                                type="button"
                                onClick={() => onOpenYtStudio?.(dataObj?.projectId)}
                                className="inline-flex items-center gap-1 rounded bg-rose-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-rose-500 whitespace-nowrap shrink-0"
                              >
                                <Clapperboard className="h-3 w-3" />
                                <span>Open YT Studio</span>
                              </button>
                            )}
                            {showsSocialHubBtn && (
                              <button
                                type="button"
                                onClick={() => onOpenSocialHub?.()}
                                className="inline-flex items-center gap-1 rounded bg-cyan-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-cyan-500 whitespace-nowrap shrink-0"
                              >
                                <Share2 className="h-3 w-3" />
                                <span>Open Social Hub</span>
                              </button>
                            )}
                            {showsConferenceBtn && (
                              <button
                                type="button"
                                onClick={() => onOpenConference?.(dataObj?.conferenceId)}
                                className="inline-flex items-center gap-1 rounded bg-blue-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-blue-500 whitespace-nowrap shrink-0"
                              >
                                <Users className="h-3 w-3" />
                                <span>Open Conference</span>
                              </button>
                            )}
                          </span>
                        );
                      })}
                    </div>
                  )}

                  {msg.role === 'user' ? (
                    <p className="whitespace-pre-wrap text-sm leading-relaxed">{msg.content}</p>
                  ) : msg.replyMode === 'text' || revealedTextMsgIds[msg.id] ? (
                    <div className="zara-prose">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-3 py-0.5 text-xs">
                      <div className="flex items-center gap-2.5">
                        <Volume2 className="h-4 w-4 shrink-0 text-cyan-500 dark:text-cyan-400" />
                        <div>
                          <p className="font-semibold text-slate-800 dark:text-cyan-50">
                            Voice Reply Delivered
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            ভয়েস আউটপুট দেওয়া হয়েছে (টেক্সট দেখতে Show Text ক্লিক করুন)
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {msg.sources && msg.sources.length > 0 && (
                    <div className="mt-3 border-t border-slate-200 pt-2.5 dark:border-white/10">
                      <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Sources
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
                        {msg.sources.map((src: GroundingSource) => (
                          <a
                            key={src.uri}
                            href={src.uri}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline dark:text-blue-400"
                          >
                            <span className="max-w-[200px] truncate">{src.title}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}

                  {msg.role === 'assistant' && (
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-2 text-xs text-slate-500 dark:border-white/[0.06] dark:text-slate-400">
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => void speakMessage(msg.id, msg.content)}
                          className="inline-flex items-center gap-1 hover:text-blue-500"
                        >
                          <Volume2 className="h-3.5 w-3.5" />
                          <span>{speakingMessageId === msg.id ? 'Stop' : 'Listen'}</span>
                        </button>
                        {msg.replyMode !== 'text' && (
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedTextMsgIds((p) => ({ ...p, [msg.id]: !p[msg.id] }))
                            }
                            className="inline-flex items-center gap-1 hover:text-blue-500"
                          >
                            {revealedTextMsgIds[msg.id] ? (
                              <EyeOff className="h-3.5 w-3.5" />
                            ) : (
                              <Eye className="h-3.5 w-3.5" />
                            )}
                            <span>{revealedTextMsgIds[msg.id] ? 'Hide Text' : 'Show Text'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void copyMessage(msg.id, msg.content)}
                          className="inline-flex items-center gap-1 hover:text-blue-500"
                        >
                          {copiedId === msg.id ? (
                            <Check className="h-3.5 w-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                      {msg.brainUsed && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-cyan-600 dark:text-cyan-300/80">
                          <Cpu className="h-3 w-3" />
                          <span>
                            {brainName(msg.brainUsed)}
                            {msg.failoverFrom
                              ? ` · Auto-failover from ${brainName(msg.failoverFrom)}`
                              : ''}
                          </span>
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {optimisticUserText && (
              <div className="animate-zara-msg flex justify-end gap-3.5">
                <div className="max-w-[85%] rounded-2xl border border-blue-500/25 bg-blue-600/15 px-4 py-3 text-slate-900 backdrop-blur-md dark:border-cyan-400/25 dark:bg-cyan-500/15 dark:text-white">
                  <p className="whitespace-pre-wrap text-sm leading-relaxed">{optimisticUserText}</p>
                </div>
              </div>
            )}

            {streaming && (
              <div className="animate-zara-msg flex justify-start gap-3.5">
                <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-cyan-400/30 bg-cyan-500/10 font-display text-xs font-semibold text-cyan-500 dark:text-cyan-400 backdrop-blur-md">
                  Z
                </div>
                <div className="max-w-[85%] rounded-2xl border border-slate-300/45 bg-white/25 px-4 py-3 text-slate-900 backdrop-blur-md dark:border-cyan-400/15 dark:bg-white/[0.03] dark:text-slate-100">
                  {streamTools.length > 0 && (
                    <div className="mb-2 flex flex-wrap gap-2 text-xs text-teal-500">
                      {streamTools.map((act, i) => (
                        <span key={i} className="inline-flex items-center gap-1">
                          <Check className="h-3.5 w-3.5" />
                          <span>{act.summary}</span>
                        </span>
                      ))}
                    </div>
                  )}
                  {pendingReplyMode === 'text' && streamText ? (
                    <div className="zara-prose">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{streamText}</ReactMarkdown>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                      <Loader2 className="h-4 w-4 animate-spin text-blue-500" />
                      <span>
                        {pendingReplyMode === 'voice'
                          ? 'জারা ভয়েস উত্তর তৈরি করছে...'
                          : 'ZARA is thinking...'}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}
            {chatError && (
              <div className="flex items-start justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-200">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                  <div>
                    <p className="font-medium">Unable to complete response</p>
                    <p className="mt-0.5 text-xs opacity-90">{chatError.message}</p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {chatError.retryPrompt && (
                    <button
                      type="button"
                      onClick={() => void handleSend(chatError.retryPrompt)}
                      className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-500"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Retry</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setChatError(null)}
                    aria-label="Dismiss error"
                    className="p-1 opacity-70 hover:opacity-100"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
            <div ref={scrollEndRef} />
          </div>
        </div>

        {/* Transparent Composer + Centered Live Auto-Mic Status */}
        <div className="relative z-10 border-t border-slate-200/40 bg-transparent px-4 py-3.5 dark:border-cyan-400/10 sm:px-6">
          <div className="mx-auto max-w-3xl">
            <div className="mb-2 flex flex-wrap items-center justify-center gap-3 text-[11px]">
              {autoListen && (autoVoice.permissionBlocked || autoVoice.needsGesture) ? (
                <button
                  type="button"
                  onClick={() => void autoVoice.activate()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/50 bg-cyan-500/20 px-3.5 py-1.5 font-medium text-cyan-100 backdrop-blur-md hover:bg-cyan-500/30"
                >
                  <Mic className="h-3.5 w-3.5" />
                  <span>Hands-Free Gemini Voice চালু করতে ১ বার ট্যাপ করুন</span>
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-cyan-200/80">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      speakingMessageId
                        ? 'animate-pulse bg-cyan-400'
                        : autoVoice.isSpeechDetected || recordingDictation
                          ? 'animate-ping bg-teal-400'
                          : autoVoice.isListening
                            ? 'animate-pulse bg-teal-400'
                            : streaming || transcribingDictation
                              ? 'animate-pulse bg-blue-400'
                              : 'bg-slate-400'
                    }`}
                  />
                  <span>
                    {speakingMessageId
                      ? 'জারা কথা বলছে — থামাতে বলুন "থামো" বা "Stop"'
                      : transcribingDictation || geminiVoice.isTranscribing
                        ? 'ভয়েস প্রসেস হচ্ছে...'
                        : geminiVoice.isListening || autoVoice.isSpeechDetected
                          ? 'কথা শোনা যাচ্ছে...'
                          : autoVoice.isListening
                            ? 'Gemini Auto-Voice চালু · ট্যাপ ছাড়াই সরাসরি কথা বলুন'
                            : 'মাইকে ট্যাপ করে কথা বলুন'}
                  </span>
                </span>
              )}

              {speakingMessageId && (
                <button
                  type="button"
                  onClick={() => {
                    stopSpeaking();
                    if (!autoListen) {
                      autoVoice.pauseForManual();
                      geminiVoice.start(true);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-rose-400/40 bg-rose-500/15 px-2.5 py-0.5 font-medium text-rose-300 hover:bg-rose-500/25"
                >
                  <Square className="h-2.5 w-2.5" />
                  <span>থামিয়ে কথা বলুন</span>
                </button>
              )}
            </div>
            {(attachments.length > 0 || attachedVaultIds.length > 0) && (
              <div className="mb-2.5 flex flex-wrap gap-2">
                {attachments.map((att) => (
                  <div
                    key={att.id}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700 dark:border-white/10 dark:bg-[#10141F] dark:text-slate-300"
                  >
                    <FileText className="h-3.5 w-3.5 text-blue-500" />
                    <span className="max-w-[160px] truncate">{att.name}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setAttachments((prev) => prev.filter((item) => item.id !== att.id))
                      }
                      aria-label="Remove attachment"
                    >
                      <X className="h-3.5 w-3.5 text-slate-400 hover:text-rose-500" />
                    </button>
                  </div>
                ))}
                {attachedVaultIds.map((vid) => {
                  const vf = vaultFiles.find((f) => f.id === vid);
                  if (!vf) return null;
                  return (
                    <div
                      key={vid}
                      className="inline-flex items-center gap-2 rounded-lg border border-blue-500/30 bg-blue-500/10 px-2.5 py-1 text-xs text-blue-600 dark:text-blue-400"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      <span className="max-w-[160px] truncate">{vf.name}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setAttachedVaultIds((prev) => prev.filter((id) => id !== vid))
                        }
                        aria-label="Remove vault file"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {showVaultPicker && vaultFiles.length > 0 && (
              <div className="mb-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-white/10 dark:bg-[#10141F]">
                <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                  <span>Attach from Knowledge Vault</span>
                  <button type="button" onClick={() => setShowVaultPicker(false)}>
                    Close
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {vaultFiles.map((vf) => {
                    const selected = attachedVaultIds.includes(vf.id);
                    return (
                      <button
                        key={vf.id}
                        type="button"
                        onClick={() =>
                          setAttachedVaultIds((prev) =>
                            selected ? prev.filter((id) => id !== vf.id) : [...prev, vf.id],
                          )
                        }
                        className={`rounded-lg border px-2.5 py-1 text-xs transition-colors ${
                          selected
                            ? 'border-blue-500 bg-blue-500/15 text-blue-500'
                            : 'border-slate-200 bg-white text-slate-700 dark:border-white/10 dark:bg-[#090B10] dark:text-slate-300'
                        }`}
                      >
                        {vf.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={handleFileSelect}
            />

            <GeminiVoiceOverlay
              phase={
                geminiVoice.phase !== 'idle'
                  ? geminiVoice.phase
                  : autoVoiceOverlayActive
                    ? transcribingDictation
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
              audioLevel={
                geminiVoice.phase !== 'idle' ? geminiVoice.audioLevel : liveMicLevel
              }
              speechDetected={
                geminiVoice.phase !== 'idle'
                  ? geminiVoice.speechDetected
                  : autoVoice.isSpeechDetected
              }
              onSendNow={() => {
                if (geminiVoice.phase !== 'idle') geminiVoice.finishNow(true);
                else autoVoice.flushNow();
              }}
              onCancel={() => {
                if (geminiVoice.phase !== 'idle') geminiVoice.cancel();
                else autoVoice.cancelCurrent();
              }}
            />

            {!textComposerOpen ? (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (autoListen && autoVoice.permissionBlocked) {
                        void autoVoice.activate();
                        return;
                      }
                      if (autoListen && autoVoice.isSpeechDetected) {
                        autoVoice.flushNow();
                        return;
                      }
                      toggleDictation();
                    }}
                    disabled={transcribingDictation || geminiVoice.isTranscribing}
                    className={`flex flex-1 items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-xs font-medium backdrop-blur-xl transition-all ${
                      recordingDictation || (autoListen && autoVoice.isListening)
                        ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-950 shadow-[0_0_20px_rgba(34,211,238,0.16)] dark:text-cyan-50'
                        : 'border-slate-300/60 bg-white/30 text-slate-700 hover:border-cyan-400 dark:border-cyan-400/25 dark:bg-white/[0.04] dark:text-slate-200'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      {transcribingDictation || geminiVoice.isTranscribing ? (
                        <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
                      ) : recordingDictation ? (
                        <MicOff className="h-4 w-4 text-cyan-300" />
                      ) : (
                        <Mic className="h-4 w-4 text-cyan-400" />
                      )}
                      <span>
                        {recordingDictation || (autoListen && autoVoice.isSpeechDetected)
                          ? 'শুনছি — পুরো কথা শেষ হলেই স্বয়ংক্রিয়ভাবে যাবে'
                          : autoListen && autoVoice.isListening
                            ? 'হ্যান্ডস-ফ্রি চালু — ট্যাপ ছাড়াই সরাসরি কথা বলুন'
                            : 'ভয়েস ইনপুট দিতে ট্যাপ করুন অথবা অটো-মাইক চালু করুন'}
                      </span>
                    </span>
                    <span className="font-mono text-[10px] text-cyan-500 dark:text-cyan-300 uppercase">
                      {autoListen && autoVoice.isListening ? 'Hands-Free' : 'Voice First'}
                    </span>
                  </button>
                </div>
                <p className="text-center text-[11px] text-slate-400">
                  টেক্সট বক্স হাইড করা আছে — লিখতে চাইলে বলুন &ldquo;text box open kro&rdquo;
                </p>
              </div>
            ) : (
              <div>
                <div className="mb-1.5 flex items-center justify-between px-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>লিখে পাঠালেও জারা ভয়েসে উত্তর দিবে (টেক্সট চাইলে বলুন: &ldquo;text ans dao&rdquo;)</span>
                  <button
                    type="button"
                    onClick={() => setTextComposerOpen(false)}
                    className="inline-flex items-center gap-1 text-cyan-600 hover:underline dark:text-cyan-300 whitespace-nowrap"
                  >
                    <ChevronUp className="h-3.5 w-3.5" />
                    <span>Collapse Text</span>
                  </button>
                </div>

                <div className="flex items-end gap-2 rounded-2xl border border-slate-300/60 bg-white/25 p-2 backdrop-blur-xl focus-within:border-cyan-400 dark:border-cyan-400/25 dark:bg-white/[0.03]">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    title="Attach image or code file"
                    aria-label="Attach file"
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white"
                  >
                    <Paperclip className="h-4 w-4" />
                  </button>

                  {vaultFiles.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowVaultPicker((prev) => !prev)}
                      title="Attach from Knowledge Vault"
                      aria-label="Attach from Knowledge Vault"
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white"
                    >
                      <FolderOpen className="h-4 w-4" />
                    </button>
                  )}

                  <textarea
                    value={input}
                    autoFocus
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleSend();
                      }
                    }}
                    placeholder="Type message (ZARA replies in voice unless text answer requested)..."
                    rows={1}
                    className="max-h-36 min-h-[36px] min-w-0 flex-1 resize-none bg-transparent px-1.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-white"
                  />

                  <button
                    type="button"
                    onClick={toggleDictation}
                    disabled={transcribingDictation || geminiVoice.isTranscribing}
                    title={recordingDictation ? 'Send voice message' : 'Speak with Gemini Voice'}
                    aria-label="Speak with Gemini Voice"
                    className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors ${
                      recordingDictation
                        ? 'bg-cyan-500 text-slate-950'
                        : 'text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white'
                    }`}
                  >
                    {transcribingDictation || geminiVoice.isTranscribing ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : recordingDictation ? (
                      <MicOff className="h-4 w-4" />
                    ) : (
                      <Mic className="h-4 w-4" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleSend()}
                    disabled={
                      streaming ||
                      (!input.trim() && attachments.length === 0 && attachedVaultIds.length === 0)
                    }
                    aria-label="Send message"
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white transition-colors hover:bg-blue-500 disabled:opacity-40"
                  >
                    {streaming ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
