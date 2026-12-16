import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Clapperboard,
  Copy,
  Download,
  FileText,
  Film,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Mic,
  Plus,
  SearchCheck,
  Sparkles,
  Trash2,
  UploadCloud,
  Users,
  Video,
  X,
} from 'lucide-react';
import { authFetch } from '../security/session';
import {
  fetchConnectedYouTubeChannel,
  getYouTubeAccessToken,
  initYouTubeAuth,
  signInYouTubeGoogle,
  signOutYouTubeGoogle,
  uploadVideoToYouTube,
  type YouTubeChannelSummary,
} from '../utils/youtubeOAuth';
import { assembleScenesToWebm, renderThumbnailCanvasPng } from '../utils/ytVideoAssembler';
import type { BrainProviderId, VoiceName, YtProject } from '../types';

type StudioStage = 'story' | 'scenes' | 'media' | 'seo' | 'publish';

interface YtAgentStudioProps {
  projects: YtProject[];
  selectedProjectId?: string | null;
  defaultVoice: VoiceName;
  onProjectsChange: (projects: YtProject[]) => void;
  onBackToAgents: () => void;
  onChatWithYtAgent: () => void;
  onNotify: (msg: string) => void;
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, b64] = dataUrl.split(',');
  const mime = /data:([^;]+)/.exec(header || '')?.[1] || 'application/octet-stream';
  const bin = atob(b64 || '');
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

export default function YtAgentStudio({
  projects,
  selectedProjectId,
  defaultVoice,
  onProjectsChange,
  onBackToAgents,
  onChatWithYtAgent,
  onNotify,
}: YtAgentStudioProps) {
  const [activeId, setActiveId] = useState<string>(() => selectedProjectId || projects[0]?.id || '');
  const [stage, setStage] = useState<StudioStage>('story');

  // New project generator form
  const [topicInput, setTopicInput] = useState('');
  const [language, setLanguage] = useState<'bn' | 'en'>('bn');
  const [format, setFormat] = useState<'16:9' | '9:16'>('16:9');
  const [tone, setTone] = useState('Cinematic Storytelling');
  const [sceneCount, setSceneCount] = useState(4);
  const [preferredBrain] = useState<BrainProviderId | undefined>(undefined);

  // Loading states
  const [creating, setCreating] = useState(false);
  const [busyKey, setBusyKey] = useState<string>('');
  const [saving, setSaving] = useState(false);

  // Video + Voice Studio states
  const [voicePersona, setVoicePersona] = useState<VoiceName>(defaultVoice || 'Zephyr');
  const [assembledVideo, setAssembledVideo] = useState<{
    projectId: string;
    blob: Blob;
    objectUrl: string;
    durationSec: number;
  } | null>(null);
  const [assemblePct, setAssemblePct] = useState<number>(0);

  // Thumbnail PNG rendered preview
  const [renderedThumb, setRenderedThumb] = useState<{
    projectId: string;
    dataUrl: string;
    blob: Blob;
  } | null>(null);

  // Google OAuth & YouTube Upload state (token strictly in React memory via youtubeOAuth)
  const [ytToken, setYtToken] = useState<string | null>(() => getYouTubeAccessToken());
  const [ytChannel, setYtChannel] = useState<YouTubeChannelSummary | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [privacyStatus, setPrivacyStatus] = useState<'private' | 'unlisted' | 'public'>('private');
  const [scheduleAtLocal, setScheduleAtLocal] = useState('');
  const [includeThumbnail, setIncludeThumbnail] = useState(true);
  const [confirmUploadOpen, setConfirmUploadOpen] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);

  const customVideoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (selectedProjectId && projects.some((p) => p.id === selectedProjectId)) {
      setActiveId(selectedProjectId);
    } else if ((!activeId || !projects.some((p) => p.id === activeId)) && projects[0]?.id) {
      setActiveId(projects[0].id);
    }
  }, [projects, selectedProjectId, activeId]);

  useEffect(() => {
    const unsub = initYouTubeAuth(
      (_user, token) => {
        setYtToken(token);
      },
      () => {
        setYtToken(null);
        setYtChannel(null);
      },
    );
    return unsub;
  }, []);

  useEffect(() => {
    if (!ytToken) return;
    fetchConnectedYouTubeChannel(ytToken)
      .then((ch) => setYtChannel(ch))
      .catch((err) => {
        onNotify(err instanceof Error ? err.message : 'Could not fetch YouTube channel.');
      });
  }, [ytToken, onNotify]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeId) || null,
    [projects, activeId],
  );

  // Draft editing state synced with activeProject
  const [draftTitle, setDraftTitle] = useState('');
  const [draftHook, setDraftHook] = useState('');
  const [draftScript, setDraftScript] = useState('');
  const [draftSeoTitle, setDraftSeoTitle] = useState('');
  const [draftSeoDesc, setDraftSeoDesc] = useState('');
  const [draftTagsText, setDraftTagsText] = useState('');
  const [draftThumbOverlay, setDraftThumbOverlay] = useState('');
  const [draftThumbPrompt, setDraftThumbPrompt] = useState('');

  useEffect(() => {
    if (!activeProject) return;
    setDraftTitle(activeProject.storyTitle || '');
    setDraftHook(activeProject.hook || '');
    setDraftScript(activeProject.fullScript || '');
    setDraftSeoTitle(activeProject.seo.selectedTitle || activeProject.storyTitle || '');
    setDraftSeoDesc(activeProject.seo.description || '');
    setDraftTagsText((activeProject.seo.tags || []).join(', '));
    setDraftThumbOverlay(activeProject.seo.thumbnailOverlayText || '');
    setDraftThumbPrompt(activeProject.seo.thumbnailPrompt || '');
  }, [activeProject?.id, activeProject?.updatedAt]);

  const handleGenerateBlueprint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topicInput.trim() || creating) return;
    setCreating(true);
    try {
      const res = await authFetch('/api/yt-studio/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: topicInput.trim(),
          language,
          format,
          tone,
          sceneCount,
          preferredBrain,
        }),
      });
      const data = (await res.json()) as {
        project?: YtProject;
        projects?: YtProject[];
        error?: string;
      };
      if (!res.ok || !data.project || !data.projects) {
        throw new Error(data.error || 'Could not generate YT project.');
      }
      onProjectsChange(data.projects);
      setActiveId(data.project.id);
      setTopicInput('');
      setStage('story');
      onNotify(`YT Agent generated "${data.project.storyTitle}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Generation failed.');
    } finally {
      setCreating(false);
    }
  };

  const patchProject = async (patch: Record<string, unknown>, quiet = false) => {
    if (!activeProject) return;
    setSaving(true);
    try {
      const res = await authFetch(`/api/yt-studio/projects/${encodeURIComponent(activeProject.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = (await res.json()) as { projects?: YtProject[]; error?: string };
      if (!res.ok || !data.projects) throw new Error(data.error || 'Save failed.');
      onProjectsChange(data.projects);
      if (!quiet) onNotify('Saved changes to YT Studio.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save project.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProject = async (id: string) => {
    const res = await authFetch(`/api/yt-studio/projects/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    const data = (await res.json()) as { projects?: YtProject[] };
    if (res.ok && data.projects) {
      onProjectsChange(data.projects);
      if (activeId === id) setActiveId(data.projects[0]?.id || '');
      onNotify('Deleted YT Studio project.');
    }
  };

  const handleCharacterVisual = async (characterId: string) => {
    if (!activeProject) return;
    setBusyKey(`char-${characterId}`);
    try {
      const res = await authFetch(
        `/api/yt-studio/projects/${encodeURIComponent(activeProject.id)}/character-visual`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ characterId }),
        },
      );
      const data = (await res.json()) as { projects?: YtProject[]; note?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Character visual failed.');
      if (data.projects) onProjectsChange(data.projects);
      onNotify(data.note || 'Character portrait generated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Character visual failed.');
    } finally {
      setBusyKey('');
    }
  };

  const handleSceneVisual = async (sceneId: string) => {
    if (!activeProject) return;
    setBusyKey(`scene-img-${sceneId}`);
    try {
      const res = await authFetch(
        `/api/yt-studio/projects/${encodeURIComponent(activeProject.id)}/scene-visual`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sceneId }),
        },
      );
      const data = (await res.json()) as { projects?: YtProject[]; note?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Scene visual failed.');
      if (data.projects) onProjectsChange(data.projects);
      onNotify(data.note || 'Scene visual generated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Scene visual failed.');
    } finally {
      setBusyKey('');
    }
  };

  const handleSceneVideoClip = async (sceneId: string) => {
    if (!activeProject) return;
    setBusyKey(`scene-vid-${sceneId}`);
    try {
      const res = await authFetch(
        `/api/yt-studio/projects/${encodeURIComponent(activeProject.id)}/scene-video`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sceneId }),
        },
      );
      const data = (await res.json()) as { projects?: YtProject[]; note?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Scene video failed.');
      if (data.projects) onProjectsChange(data.projects);
      onNotify(data.note || 'Scene AI video clip generated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Scene video failed.');
    } finally {
      setBusyKey('');
    }
  };

  const handleUploadSceneImage = (sceneId: string, file: File) => {
    if (!activeProject) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      const nextScenes = activeProject.scenes.map((s) =>
        s.id === sceneId ? { ...s, imageDataUrl: dataUrl } : s,
      );
      void patchProject({ scenes: nextScenes });
    };
    reader.readAsDataURL(file);
  };

  const handleGenerateVoiceover = async (sceneId?: string) => {
    if (!activeProject) return;
    setBusyKey(sceneId ? `voice-${sceneId}` : 'voice-full');
    try {
      const res = await authFetch(
        `/api/yt-studio/projects/${encodeURIComponent(activeProject.id)}/voiceover`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sceneId, voiceName: voicePersona }),
        },
      );
      const data = (await res.json()) as { projects?: YtProject[]; error?: string };
      if (!res.ok || !data.projects) throw new Error(data.error || 'Voiceover failed.');
      onProjectsChange(data.projects);
      onNotify(sceneId ? 'Scene voiceover synthesized.' : 'Full narration voiceover ready.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Voiceover synthesis failed.');
    } finally {
      setBusyKey('');
    }
  };

  const handleAssembleVideo = async () => {
    if (!activeProject) return;
    setBusyKey('assemble');
    setAssemblePct(0);
    try {
      const result = await assembleScenesToWebm({
        scenes: activeProject.scenes,
        format: activeProject.format,
        fullVoiceAudioDataUrl: activeProject.fullVoiceAudioDataUrl,
        onProgress: setAssemblePct,
      });
      setAssembledVideo({
        projectId: activeProject.id,
        blob: result.blob,
        objectUrl: result.objectUrl,
        durationSec: result.durationSec,
      });
      onNotify(`Video + Voice assembled (${result.durationSec}s WebM).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not assemble video.');
    } finally {
      setBusyKey('');
    }
  };

  const handleGenerateAiThumbnail = async () => {
    if (!activeProject) return;
    setBusyKey('thumb-ai');
    try {
      const res = await authFetch(
        `/api/yt-studio/projects/${encodeURIComponent(activeProject.id)}/thumbnail`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt: draftThumbPrompt }),
        },
      );
      const data = (await res.json()) as { projects?: YtProject[]; note?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Thumbnail generation failed.');
      if (data.projects) onProjectsChange(data.projects);
      if (data.note) onNotify(data.note);
      else onNotify('Thumbnail background generated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Thumbnail generation failed.');
    } finally {
      setBusyKey('');
    }
  };

  const handleRenderThumbnailPng = async (bgOverride?: string) => {
    if (!activeProject) return;
    setBusyKey('thumb-render');
    try {
      const out = await renderThumbnailCanvasPng({
        backgroundDataUrl: bgOverride || activeProject.seo.thumbnailDataUrl || activeProject.scenes[0]?.imageDataUrl,
        overlayText: draftThumbOverlay || draftSeoTitle || activeProject.storyTitle,
        subLabel: activeProject.language === 'bn' ? 'YT AGENT STUDIO' : 'FEATURED STORY',
      });
      setRenderedThumb({
        projectId: activeProject.id,
        dataUrl: out.dataUrl,
        blob: out.blob,
      });
      onNotify('High-res 1280×720 Thumbnail PNG rendered.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not render thumbnail.');
    } finally {
      setBusyKey('');
    }
  };

  const handleOptimizeSeo = async () => {
    if (!activeProject) return;
    setBusyKey('seo-opt');
    try {
      const res = await authFetch(
        `/api/yt-studio/projects/${encodeURIComponent(activeProject.id)}/optimize-seo`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ preferredBrain }),
        },
      );
      const data = (await res.json()) as { projects?: YtProject[]; error?: string };
      if (!res.ok || !data.projects) throw new Error(data.error || 'SEO optimization failed.');
      onProjectsChange(data.projects);
      onNotify('YouTube SEO Pack optimized.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'SEO optimization failed.');
    } finally {
      setBusyKey('');
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthBusy(true);
    try {
      const res = await signInYouTubeGoogle();
      setYtToken(res.accessToken);
      onNotify('Connected YouTube account via Google Sign-In.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const currentVideoForProject =
    assembledVideo && activeProject && assembledVideo.projectId === activeProject.id
      ? assembledVideo
      : null;

  const currentThumbForProject =
    renderedThumb && activeProject && renderedThumb.projectId === activeProject.id
      ? renderedThumb
      : null;

  const handleExecuteUpload = async () => {
    if (!activeProject || !ytToken || !currentVideoForProject) return;
    setConfirmUploadOpen(false);
    setBusyKey('uploading');
    setUploadPct(5);
    try {
      const publishAtIso = scheduleAtLocal ? new Date(scheduleAtLocal).toISOString() : undefined;
      const thumbBlob =
        includeThumbnail && currentThumbForProject
          ? currentThumbForProject.blob
          : includeThumbnail && activeProject.seo.thumbnailDataUrl
            ? dataUrlToBlob(activeProject.seo.thumbnailDataUrl)
            : undefined;

      const tags = draftTagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      const fullDesc = [
        draftSeoDesc.trim(),
        activeProject.seo.hashtags.length ? `\n\n${activeProject.seo.hashtags.join(' ')}` : '',
      ]
        .join('')
        .trim();

      const res = await uploadVideoToYouTube({
        accessToken: ytToken,
        videoBlob: currentVideoForProject.blob,
        title: draftSeoTitle || activeProject.storyTitle,
        description: fullDesc,
        tags,
        privacyStatus,
        publishAtIso,
        thumbnailBlob: thumbBlob,
        onProgress: setUploadPct,
      });

      await patchProject(
        {
          uploadStatus: {
            status: publishAtIso ? 'scheduled' : 'uploaded',
            videoId: res.videoId,
            videoUrl: res.videoUrl,
            channelTitle: ytChannel?.title,
            privacyStatus: publishAtIso ? 'private' : privacyStatus,
            publishAt: publishAtIso,
            updatedAt: new Date().toISOString(),
          },
        },
        true,
      );
      onNotify(
        publishAtIso
          ? `Video uploaded & scheduled for ${new Date(publishAtIso).toLocaleString()}.`
          : 'Video uploaded to YouTube successfully.',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'YouTube upload failed.';
      await patchProject(
        {
          uploadStatus: {
            status: 'failed',
            error: msg,
            updatedAt: new Date().toISOString(),
          },
        },
        true,
      );
      onNotify(msg);
    } finally {
      setBusyKey('');
    }
  };

  const STAGES: Array<{ id: StudioStage; label: string; icon: typeof FileText }> = [
    { id: 'story', label: '01. Story & Script', icon: FileText },
    { id: 'scenes', label: '02. Scenes & Characters', icon: Users },
    { id: 'media', label: '03. Video + Voice', icon: Film },
    { id: 'seo', label: '04. Thumbnail + SEO', icon: SearchCheck },
    { id: 'publish', label: '05. Upload & Schedule', icon: UploadCloud },
  ];

  return (
    <div className="mx-auto max-w-[1320px] px-4 py-6 sm:px-6 lg:px-8">
      {/* Studio Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-white/10">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackToAgents}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/5 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Agents</span>
          </button>
          <div>
            <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
              YT Agent Creator Studio
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Story &amp; Script · Scenes &amp; Characters · Video + Voice · Thumbnail + SEO · YouTube Upload &amp; Scheduling
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onChatWithYtAgent}
          className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 whitespace-nowrap shrink-0"
        >
          <MessageSquare className="h-3.5 w-3.5" />
          <span>Chat with YT Agent</span>
        </button>
      </div>

      {/* Main Workspace Grid */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Rail: Generator + Project Switcher */}
        <aside className="space-y-5 lg:col-span-4">
          <form
            onSubmit={handleGenerateBlueprint}
            className="rounded-xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#10141F]"
          >
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <Clapperboard className="h-4 w-4 text-rose-500" />
              <span>New Production Blueprint</span>
            </h2>
            <div className="mt-3 space-y-3">
              <textarea
                rows={3}
                value={topicInput}
                onChange={(e) => setTopicInput(e.target.value)}
                placeholder="Video topic or story idea (e.g., মহাকাশের রহস্যময় ব্ল্যাক হোল অথবা AI Future Documentary)"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-900 focus:border-rose-500 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
              />

              <div className="grid grid-cols-2 gap-2">
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as 'bn' | 'en')}
                  aria-label="Language"
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-900 dark:border-white/10 dark:bg-[#090B10] dark:text-white"
                >
                  <option value="bn">Bengali (বাংলা)</option>
                  <option value="en">English</option>
                </select>

                <select
                  value={format}
                  onChange={(e) => setFormat(e.target.value as '16:9' | '9:16')}
                  aria-label="Aspect Format"
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-900 dark:border-white/10 dark:bg-[#090B10] dark:text-white"
                >
                  <option value="16:9">YouTube Video (16:9)</option>
                  <option value="9:16">YouTube Shorts (9:16)</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={tone}
                  onChange={(e) => setTone(e.target.value)}
                  placeholder="Tone (e.g., Suspense)"
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-900 dark:border-white/10 dark:bg-[#090B10] dark:text-white"
                />
                <select
                  value={sceneCount}
                  onChange={(e) => setSceneCount(Number(e.target.value))}
                  aria-label="Scene Count"
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-900 tabular-nums dark:border-white/10 dark:bg-[#090B10] dark:text-white"
                >
                  {[3, 4, 5, 6, 8].map((n) => (
                    <option key={n} value={n}>
                      {n} Scenes
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                disabled={creating || !topicInput.trim()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-45"
              >
                {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                <span>{creating ? 'Generating Blueprint...' : 'Generate Full Project'}</span>
              </button>
            </div>
          </form>

          {/* Saved YT Studio Projects */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#10141F]">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Saved Projects ({projects.length})
            </h2>
            <div className="mt-3 space-y-2">
              {projects.length === 0 ? (
                <p className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                  No YT Studio projects yet. Enter a topic above to generate your first video plan.
                </p>
              ) : (
                projects.map((proj) => {
                  const selected = proj.id === activeProject?.id;
                  return (
                    <div
                      key={proj.id}
                      className={`flex items-start justify-between gap-2 rounded-lg border p-2.5 text-xs transition-colors ${
                        selected
                          ? 'border-rose-500/60 bg-rose-500/10 text-slate-900 dark:text-white'
                          : 'border-slate-200/80 bg-slate-50 text-slate-700 hover:border-slate-300 dark:border-white/10 dark:bg-[#090B10] dark:text-slate-300'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveId(proj.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate font-semibold">{proj.storyTitle}</p>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {proj.format} · {proj.scenes.length} scenes · {proj.uploadStatus?.status || 'draft'}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteProject(proj.id)}
                        aria-label={`Delete ${proj.storyTitle}`}
                        className="rounded p-1 text-slate-400 hover:text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </aside>

        {/* Right Main Pipeline Viewport */}
        <section className="lg:col-span-8">
          {!activeProject ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center dark:border-white/10 dark:bg-[#10141F]">
              <Clapperboard className="mx-auto h-9 w-9 text-rose-500" />
              <h2 className="mt-3 font-display text-lg font-semibold text-slate-900 dark:text-white">
                Launch Your First YT Agent Production
              </h2>
              <p className="mx-auto mt-1.5 max-w-md text-xs text-slate-500 dark:text-slate-400">
                Create a topic on the left—or tell ZARA in chat to delegate a YouTube story to YT Agent—and this studio will build your script, consistent characters, scenes, voiceover, thumbnail, SEO, and upload schedule.
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#10141F]">
              {/* Pipeline Stage Tabs */}
              <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-4 dark:border-white/10">
                {STAGES.map((st) => {
                  const Icon = st.icon;
                  const active = stage === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setStage(st.id)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-rose-600 text-white'
                          : 'border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{st.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* STAGE 1: Story & Script */}
              {stage === 'story' && (
                <div className="mt-5 space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                        Story / Video Title
                      </label>
                      <input
                        type="text"
                        value={draftTitle}
                        onChange={(e) => setDraftTitle(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-rose-500 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                        Opening 3-Second Hook
                      </label>
                      <input
                        type="text"
                        value={draftHook}
                        onChange={(e) => setDraftHook(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-rose-500 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                      Full Narration Script
                    </label>
                    <textarea
                      rows={10}
                      value={draftScript}
                      onChange={(e) => setDraftScript(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm leading-relaxed text-slate-900 focus:border-rose-500 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      Language: {activeProject.language === 'bn' ? 'Bengali' : 'English'} · Format: {activeProject.format} · {activeProject.scenes.length} Scenes
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          void patchProject({
                            storyTitle: draftTitle,
                            hook: draftHook,
                            fullScript: draftScript,
                          })
                        }
                        className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-45"
                      >
                        {saving ? 'Saving...' : 'Save Script'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setStage('scenes')}
                        className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/5"
                      >
                        Next: Scenes &amp; Characters
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* STAGE 2: Scenes & Characters */}
              {stage === 'scenes' && (
                <div className="mt-5 space-y-6">
                  <div>
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                        Consistent Characters ({activeProject.characters.length})
                      </h2>
                    </div>
                    <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                      {activeProject.characters.map((ch) => {
                        const busy = busyKey === `char-${ch.id}`;
                        return (
                          <div
                            key={ch.id}
                            className="flex gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-white/10 dark:bg-[#090B10]"
                          >
                            <div className="h-20 w-20 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-900 dark:border-white/10">
                              {ch.previewDataUrl ? (
                                <img
                                  src={ch.previewDataUrl}
                                  alt={ch.name}
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center font-display text-sm font-semibold text-rose-400">
                                  {ch.name.slice(0, 2).toUpperCase()}
                                </div>
                              )}
                            </div>
                            <div className="min-w-0 flex-1 space-y-1">
                              <p className="font-semibold text-slate-900 dark:text-white">
                                {ch.name} · <span className="font-normal text-slate-500">{ch.role}</span>
                              </p>
                              <p className="line-clamp-2 text-[11px] text-slate-600 dark:text-slate-300">
                                {ch.appearancePrompt}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                Voice: {ch.voiceStyle}
                              </p>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleCharacterVisual(ch.id)}
                                className="mt-1 inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-rose-400 dark:border-white/10 dark:bg-[#10141F] dark:text-slate-200"
                              >
                                {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <ImageIcon className="h-3 w-3 text-rose-500" />}
                                <span>Generate Portrait</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="border-t border-slate-200 pt-5 dark:border-white/10">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Scene Storyboard ({activeProject.scenes.length} Scenes)
                    </h2>
                    <div className="mt-3 space-y-3">
                      {activeProject.scenes.map((sc) => {
                        const imgBusy = busyKey === `scene-img-${sc.id}`;
                        const vidBusy = busyKey === `scene-vid-${sc.id}`;
                        const voiceBusy = busyKey === `voice-${sc.id}`;
                        return (
                          <div
                            key={sc.id}
                            className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs dark:border-white/10 dark:bg-[#090B10] sm:flex-row"
                          >
                            <div className="h-28 w-full shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-950 sm:w-44 dark:border-white/10">
                              {sc.videoUrl ? (
                                <video src={sc.videoUrl} controls className="h-full w-full object-cover" />
                              ) : sc.imageDataUrl ? (
                                <img
                                  src={sc.imageDataUrl}
                                  alt={sc.title}
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <div className="flex h-full w-full flex-col items-center justify-center p-2 text-center text-[11px] text-slate-400">
                                  <Film className="mb-1 h-5 w-5 text-rose-400" />
                                  <span>Scene {sc.index}</span>
                                </div>
                              )}
                            </div>

                            <div className="min-w-0 flex-1 space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="font-semibold text-slate-900 dark:text-white">
                                  Scene {sc.index}: {sc.title}
                                </p>
                                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                                  {sc.durationSec}s
                                </span>
                              </div>
                              <p className="text-slate-700 dark:text-slate-200">{sc.narration}</p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                Visual: {sc.visualPrompt}
                              </p>

                              {sc.voiceAudioDataUrl && (
                                <audio controls src={sc.voiceAudioDataUrl} className="h-8 w-full max-w-xs" />
                              )}

                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                <button
                                  type="button"
                                  disabled={imgBusy}
                                  onClick={() => void handleSceneVisual(sc.id)}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-rose-400 dark:border-white/10 dark:bg-[#10141F] dark:text-slate-200"
                                >
                                  {imgBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <ImageIcon className="h-3 w-3 text-rose-500" />}
                                  <span>AI Image</span>
                                </button>

                                <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-rose-400 dark:border-white/10 dark:bg-[#10141F] dark:text-slate-200">
                                  <UploadCloud className="h-3 w-3 text-cyan-500" />
                                  <span>Upload Art</span>
                                  <input
                                    type="file"
                                    accept="image/*"
                                    className="hidden"
                                    onChange={(e) => {
                                      const f = e.target.files?.[0];
                                      if (f) handleUploadSceneImage(sc.id, f);
                                    }}
                                  />
                                </label>

                                <button
                                  type="button"
                                  disabled={vidBusy}
                                  onClick={() => void handleSceneVideoClip(sc.id)}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-rose-400 dark:border-white/10 dark:bg-[#10141F] dark:text-slate-200"
                                >
                                  {vidBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Video className="h-3 w-3 text-rose-500" />}
                                  <span>AI Clip</span>
                                </button>

                                <button
                                  type="button"
                                  disabled={voiceBusy}
                                  onClick={() => void handleGenerateVoiceover(sc.id)}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-rose-400 dark:border-white/10 dark:bg-[#10141F] dark:text-slate-200"
                                >
                                  {voiceBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Mic className="h-3 w-3 text-emerald-500" />}
                                  <span>Scene Voice</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* STAGE 3: Video + Voice */}
              {stage === 'media' && (
                <div className="mt-5 space-y-5">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-white/10 dark:bg-[#090B10]">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                      1. AI Voiceover Narration (Bengali &amp; English TTS)
                    </h2>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Synthesize natural AI narration for your entire script or use per-scene voice clips created in Stage 2.
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-3">
                      <select
                        value={voicePersona}
                        onChange={(e) => setVoicePersona(e.target.value as VoiceName)}
                        aria-label="Voice Persona"
                        className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-white/10 dark:bg-[#10141F] dark:text-white"
                      >
                        <option value="Zephyr">Zephyr (Clear Narrative)</option>
                        <option value="Aoede">Aoede (Warm Conversational)</option>
                        <option value="Kore">Kore (Crisp Studio)</option>
                        <option value="Leda">Leda (Expressive Story)</option>
                      </select>

                      <button
                        type="button"
                        disabled={busyKey === 'voice-full'}
                        onClick={() => void handleGenerateVoiceover()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-45"
                      >
                        {busyKey === 'voice-full' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Mic className="h-3.5 w-3.5" />
                        )}
                        <span>Generate Full Voiceover</span>
                      </button>

                      {activeProject.fullVoiceAudioDataUrl && (
                        <a
                          href={activeProject.fullVoiceAudioDataUrl}
                          download={`${activeProject.id}-voiceover.wav`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 dark:border-white/10 dark:bg-[#10141F] dark:text-slate-200"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>Download WAV</span>
                        </a>
                      )}
                    </div>

                    {activeProject.fullVoiceAudioDataUrl && (
                      <audio
                        controls
                        src={activeProject.fullVoiceAudioDataUrl}
                        className="mt-3 w-full max-w-lg"
                      />
                    )}
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-white/10 dark:bg-[#090B10]">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                      2. Video + Voice Studio Assembler
                    </h2>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Combines your storyboard scenes, motion zoom, narration captions, and AI voiceover into a downloadable WebM video ready for YouTube upload—or attach your own edited MP4/WebM file.
                    </p>

                    <div className="mt-3 flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        disabled={busyKey === 'assemble'}
                        onClick={() => void handleAssembleVideo()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-45"
                      >
                        {busyKey === 'assemble' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Film className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {busyKey === 'assemble'
                            ? `Rendering Video (${assemblePct}%)`
                            : 'Assemble Video + Voice (.webm)'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => customVideoInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 dark:border-white/10 dark:bg-[#10141F] dark:text-slate-200"
                      >
                        <UploadCloud className="h-3.5 w-3.5" />
                        <span>Attach Local Video File</span>
                      </button>
                      <input
                        ref={customVideoInputRef}
                        type="file"
                        accept="video/*"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file || !activeProject) return;
                          setAssembledVideo({
                            projectId: activeProject.id,
                            blob: file,
                            objectUrl: URL.createObjectURL(file),
                            durationSec: 0,
                          });
                          onNotify(`Attached "${file.name}" for YouTube upload.`);
                        }}
                      />

                      {currentVideoForProject && (
                        <a
                          href={currentVideoForProject.objectUrl}
                          download={`${activeProject.id}.webm`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 dark:border-white/10 dark:bg-[#10141F] dark:text-slate-200"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>Download Video</span>
                        </a>
                      )}
                    </div>

                    {currentVideoForProject && (
                      <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-black dark:border-white/10">
                        <video
                          src={currentVideoForProject.objectUrl}
                          controls
                          className="max-h-96 w-full object-contain"
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* STAGE 4: Thumbnail + SEO */}
              {stage === 'seo' && (
                <div className="mt-5 space-y-5">
                  <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-white/10 dark:bg-[#090B10]">
                      <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                        Thumbnail Studio (1280×720)
                      </h2>
                      <input
                        type="text"
                        value={draftThumbOverlay}
                        onChange={(e) => setDraftThumbOverlay(e.target.value)}
                        placeholder="Bold thumbnail hook text (2–5 words)"
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-white/10 dark:bg-[#10141F] dark:text-white"
                      />
                      <textarea
                        rows={2}
                        value={draftThumbPrompt}
                        onChange={(e) => setDraftThumbPrompt(e.target.value)}
                        placeholder="Visual background prompt for AI Thumbnail"
                        className="w-full rounded-lg border border-slate-200 bg-white p-2.5 text-xs text-slate-900 dark:border-white/10 dark:bg-[#10141F] dark:text-white"
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busyKey === 'thumb-ai'}
                          onClick={() => void handleGenerateAiThumbnail()}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-rose-400 dark:border-white/10 dark:bg-[#10141F] dark:text-slate-200"
                        >
                          {busyKey === 'thumb-ai' ? <Loader2 className="h-3 w-3 animate-spin" /> : <ImageIcon className="h-3 w-3 text-rose-500" />}
                          <span>AI Background</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyKey === 'thumb-render'}
                          onClick={() => void handleRenderThumbnailPng()}
                          className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
                        >
                          {busyKey === 'thumb-render' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                          <span>Render PNG</span>
                        </button>
                        {currentThumbForProject && (
                          <a
                            href={currentThumbForProject.dataUrl}
                            download={`${activeProject.id}-thumbnail.png`}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-white/10 dark:bg-[#10141F] dark:text-slate-200"
                          >
                            <Download className="h-3 w-3" />
                            <span>PNG</span>
                          </a>
                        )}
                      </div>

                      {(currentThumbForProject?.dataUrl || activeProject.seo.thumbnailDataUrl) && (
                        <img
                          src={currentThumbForProject?.dataUrl || activeProject.seo.thumbnailDataUrl}
                          alt="YouTube Thumbnail Preview"
                          referrerPolicy="no-referrer"
                          className="aspect-video w-full rounded-lg border border-slate-200 object-cover dark:border-white/10"
                        />
                      )}
                    </div>

                    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-white/10 dark:bg-[#090B10]">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                          YouTube SEO Optimizer
                        </h2>
                        <button
                          type="button"
                          disabled={busyKey === 'seo-opt'}
                          onClick={() => void handleOptimizeSeo()}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-rose-400 dark:border-white/10 dark:bg-[#10141F] dark:text-slate-200"
                        >
                          {busyKey === 'seo-opt' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3 text-rose-500" />}
                          <span>Re-Optimize</span>
                        </button>
                      </div>

                      <div className="space-y-1.5">
                        <p className="text-[11px] font-medium text-slate-500">Title Options</p>
                        {activeProject.seo.titles.map((titleOpt, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setDraftSeoTitle(titleOpt)}
                            className={`block w-full rounded-lg border px-2.5 py-1.5 text-left text-xs ${
                              draftSeoTitle === titleOpt
                                ? 'border-rose-500 bg-rose-500/10 font-medium text-slate-900 dark:text-white'
                                : 'border-slate-200 bg-white text-slate-700 dark:border-white/10 dark:bg-[#10141F] dark:text-slate-300'
                            }`}
                          >
                            {titleOpt}
                          </button>
                        ))}
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-slate-500">
                          Selected Video Title
                        </label>
                        <input
                          type="text"
                          value={draftSeoTitle}
                          onChange={(e) => setDraftSeoTitle(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-white/10 dark:bg-[#10141F] dark:text-white"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-slate-500">
                          SEO Description
                        </label>
                        <textarea
                          rows={4}
                          value={draftSeoDesc}
                          onChange={(e) => setDraftSeoDesc(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-2.5 text-xs text-slate-900 dark:border-white/10 dark:bg-[#10141F] dark:text-white"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-slate-500">
                          Tags (comma-separated)
                        </label>
                        <input
                          type="text"
                          value={draftTagsText}
                          onChange={(e) => setDraftTagsText(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-white/10 dark:bg-[#10141F] dark:text-white"
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            const txt = `${draftSeoTitle}\n\n${draftSeoDesc}\n\nTags: ${draftTagsText}\n${activeProject.seo.hashtags.join(' ')}`;
                            void navigator.clipboard.writeText(txt);
                            onNotify('Copied full SEO pack.');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-white/10 dark:bg-[#10141F] dark:text-slate-200"
                        >
                          <Copy className="h-3 w-3" />
                          <span>Copy All</span>
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() =>
                            void patchProject({
                              seo: {
                                selectedTitle: draftSeoTitle,
                                description: draftSeoDesc,
                                tags: draftTagsText
                                  .split(',')
                                  .map((t) => t.trim())
                                  .filter(Boolean),
                                thumbnailOverlayText: draftThumbOverlay,
                                thumbnailPrompt: draftThumbPrompt,
                              },
                            })
                          }
                          className="rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
                        >
                          Save SEO Pack
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* STAGE 5: YouTube Upload & Scheduling */}
              {stage === 'publish' && (
                <div className="mt-5 space-y-5">
                  {/* Google OAuth Connection Card */}
                  <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-white/10 dark:bg-[#090B10]">
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                        YouTube Channel Connection
                      </h2>
                      {ytToken && ytChannel ? (
                        <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-400 tabular-nums">
                          Connected: {ytChannel.title} · {ytChannel.subscriberCount || '0'} subscribers · {ytChannel.videoCount || '0'} videos
                        </p>
                      ) : (
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          Sign in with Google to authorize YT Agent to upload and schedule videos on your channel.
                        </p>
                      )}
                    </div>

                    {ytToken ? (
                      <button
                        type="button"
                        onClick={() => void signOutYouTubeGoogle()}
                        className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-[#10141F] dark:text-slate-200"
                      >
                        Disconnect Google
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={authBusy}
                        onClick={() => void handleGoogleSignIn()}
                        className="inline-flex items-center gap-2.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 shadow-xs hover:bg-slate-50 disabled:opacity-50"
                      >
                        <svg className="h-4 w-4" viewBox="0 0 48 48" aria-hidden="true">
                          <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                          <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                          <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                          <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                        </svg>
                        <span>{authBusy ? 'Signing in...' : 'Sign in with Google'}</span>
                      </button>
                    )}
                  </div>

                  {/* Upload & Scheduling Form */}
                  <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-white/10 dark:bg-[#090B10]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                        <CalendarClock className="h-4 w-4 text-rose-500" />
                        <span>Upload &amp; Schedule Configuration</span>
                      </h2>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {currentVideoForProject
                          ? `Ready: ${(currentVideoForProject.blob.size / (1024 * 1024)).toFixed(2)} MB`
                          : 'Render video in Stage 03 first'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                          Privacy Status
                        </label>
                        <select
                          value={scheduleAtLocal ? 'private' : privacyStatus}
                          disabled={Boolean(scheduleAtLocal)}
                          onChange={(e) =>
                            setPrivacyStatus(e.target.value as 'private' | 'unlisted' | 'public')
                          }
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 disabled:opacity-60 dark:border-white/10 dark:bg-[#10141F] dark:text-white"
                        >
                          <option value="private">Private (Safe Draft)</option>
                          <option value="unlisted">Unlisted</option>
                          <option value="public">Public Immediately</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                          Schedule Publish Time (Optional — YouTube requires Private until publishAt)
                        </label>
                        <input
                          type="datetime-local"
                          value={scheduleAtLocal}
                          onChange={(e) => setScheduleAtLocal(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-white/10 dark:bg-[#10141F] dark:text-white"
                        />
                      </div>
                    </div>

                    <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={includeThumbnail}
                        onChange={(e) => setIncludeThumbnail(e.target.checked)}
                        className="rounded border-slate-300 text-rose-600"
                      />
                      <span>Attach rendered Thumbnail PNG automatically after video upload</span>
                    </label>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => setStage('media')}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 dark:border-white/10 dark:bg-[#10141F] dark:text-slate-200"
                      >
                        Go to Video + Voice
                      </button>

                      <button
                        type="button"
                        disabled={!ytToken || !currentVideoForProject || busyKey === 'uploading'}
                        onClick={() => setConfirmUploadOpen(true)}
                        className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-5 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-45"
                      >
                        {busyKey === 'uploading' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <UploadCloud className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {busyKey === 'uploading'
                            ? `Uploading (${uploadPct}%)`
                            : scheduleAtLocal
                              ? 'Upload & Schedule Video'
                              : 'Upload Video to YouTube'}
                        </span>
                      </button>
                    </div>

                    {activeProject.uploadStatus && activeProject.uploadStatus.status !== 'draft' && (
                      <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs dark:border-white/10 dark:bg-[#10141F]">
                        <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                          <CheckCircle2
                            className={`h-4 w-4 ${
                              activeProject.uploadStatus.status === 'failed'
                                ? 'text-rose-500'
                                : 'text-emerald-500'
                            }`}
                          />
                          <span>
                            Status: {activeProject.uploadStatus.status.toUpperCase()}
                            {activeProject.uploadStatus.publishAt
                              ? ` · Scheduled for ${new Date(activeProject.uploadStatus.publishAt).toLocaleString()}`
                              : ''}
                          </span>
                        </div>
                        {activeProject.uploadStatus.videoUrl && (
                          <a
                            href={activeProject.uploadStatus.videoUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-1 inline-block text-cyan-600 hover:underline dark:text-cyan-400"
                          >
                            {activeProject.uploadStatus.videoUrl}
                          </a>
                        )}
                        {activeProject.uploadStatus.error && (
                          <p className="mt-1 text-rose-500">{activeProject.uploadStatus.error}</p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Explicit Confirmation Modal Before Uploading / Scheduling to YouTube */}
      {confirmUploadOpen && activeProject && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-white/10 dark:bg-[#10141F]">
            <div className="flex items-start justify-between gap-3">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Confirm YouTube Upload &amp; Schedule
              </h3>
              <button
                type="button"
                onClick={() => setConfirmUploadOpen(false)}
                className="rounded p-1 text-slate-400 hover:text-slate-600 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 space-y-2 text-xs text-slate-600 dark:text-slate-300">
              <p>
                Channel: <strong className="text-slate-900 dark:text-white">{ytChannel?.title || 'Connected Channel'}</strong>
              </p>
              <p>
                Title: <strong className="text-slate-900 dark:text-white">{draftSeoTitle || activeProject.storyTitle}</strong>
              </p>
              <p>
                Visibility:{' '}
                <strong className="text-slate-900 dark:text-white">
                  {scheduleAtLocal
                    ? `Scheduled (${new Date(scheduleAtLocal).toLocaleString()})`
                    : privacyStatus}
                </strong>
              </p>
              <p>
                Custom Thumbnail:{' '}
                <strong className="text-slate-900 dark:text-white">
                  {includeThumbnail && (currentThumbForProject || activeProject.seo.thumbnailDataUrl)
                    ? 'Included'
                    : 'Not attached'}
                </strong>
              </p>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmUploadOpen(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 dark:border-white/10 dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleExecuteUpload()}
                className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500"
              >
                Confirm &amp; Upload
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
