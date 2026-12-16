import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  KeyRound,
  Link2,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { authFetch } from '../security/session';
import type {
  BrainProviderId,
  SocialAccount,
  SocialPlatformDescriptor,
  SocialPlatformId,
  SocialPost,
} from '../types';

interface SocialMediaHubProps {
  accounts: SocialAccount[];
  posts: SocialPost[];
  primaryBrain?: BrainProviderId;
  onAccountsChange: (accounts: SocialAccount[]) => void;
  onPostsChange: (posts: SocialPost[]) => void;
  onBackToAgents: () => void;
  onChatWithSocialAgent: () => void;
  onNotify: (msg: string) => void;
}

type HubSection = 'accounts' | 'composer';
type CategoryFilter = 'all' | 'meta' | 'social' | 'messaging' | 'video' | 'custom';

export default function SocialMediaHub({
  accounts,
  posts,
  primaryBrain,
  onAccountsChange,
  onPostsChange,
  onBackToAgents,
  onChatWithSocialAgent,
  onNotify,
}: SocialMediaHubProps) {
  const [section, setSection] = useState<HubSection>('accounts');
  const [platforms, setPlatforms] = useState<SocialPlatformDescriptor[]>([]);
  const [loadingPlatforms, setLoadingPlatforms] = useState(true);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');

  // Connect Account drawer/panel
  const [connectOpen, setConnectOpen] = useState(false);
  const [selectedPlatform, setSelectedPlatform] = useState<SocialPlatformId>('facebook');
  const [accountName, setAccountName] = useState('');
  const [handle, setHandle] = useState('');
  const [externalId, setExternalId] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [oauthBusy, setOauthBusy] = useState(false);
  const [verifyingId, setVerifyingId] = useState('');

  // Composer state
  const [topic, setTopic] = useState('');
  const [language, setLanguage] = useState<'bn' | 'en'>('bn');
  const [tone, setTone] = useState('Engaging & Conversational');
  const [mediaUrl, setMediaUrl] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [generating, setGenerating] = useState(false);

  // Draft variant edits
  const [draftEdits, setDraftEdits] = useState<Record<string, { text: string; hashtags: string }>>({});
  const [savingVariantKey, setSavingVariantKey] = useState('');
  const [confirmPublishPost, setConfirmPublishPost] = useState<SocialPost | null>(null);
  const [publishingPostId, setPublishingPostId] = useState('');

  const popupRef = useRef<Window | null>(null);
  const popupPollRef = useRef<number | null>(null);

  const loadSocialState = useCallback(async () => {
    try {
      const res = await authFetch('/api/social/platforms');
      const data = (await res.json()) as {
        platforms?: SocialPlatformDescriptor[];
        accounts?: SocialAccount[];
        posts?: SocialPost[];
      };
      if (Array.isArray(data.platforms)) setPlatforms(data.platforms);
      if (Array.isArray(data.accounts)) onAccountsChange(data.accounts);
      if (Array.isArray(data.posts)) onPostsChange(data.posts);
    } catch {
      // ignore transient error
    } finally {
      setLoadingPlatforms(false);
    }
  }, [onAccountsChange, onPostsChange]);

  useEffect(() => {
    void loadSocialState();
  }, [loadSocialState]);

  useEffect(() => {
    setSelectedAccountIds((prev) => {
      const valid = prev.filter((id) => accounts.some((a) => a.id === id));
      if (valid.length > 0) return valid;
      return accounts.map((a) => a.id);
    });
  }, [accounts]);

  // Listen for OAuth popup completion via strict same-origin postMessage
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const msg = event.data as { type?: string; platform?: string; error?: string } | null;
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'OAUTH_AUTH_SUCCESS') {
        if (popupPollRef.current) {
          window.clearInterval(popupPollRef.current);
          popupPollRef.current = null;
        }
        setOauthBusy(false);
        setConnectOpen(false);
        void loadSocialState();
        onNotify(`Connected ${msg.platform || 'social'} account via OAuth.`);
      } else if (msg.type === 'OAUTH_AUTH_ERROR') {
        if (popupPollRef.current) {
          window.clearInterval(popupPollRef.current);
          popupPollRef.current = null;
        }
        setOauthBusy(false);
        onNotify(msg.error || 'Social OAuth authentication failed.');
      }
    };

    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      if (popupPollRef.current) window.clearInterval(popupPollRef.current);
    };
  }, [loadSocialState, onNotify]);

  const activePlatformMeta = useMemo(
    () => platforms.find((p) => p.id === selectedPlatform) || platforms[0],
    [platforms, selectedPlatform],
  );

  const filteredPlatforms = useMemo(() => {
    if (categoryFilter === 'all') return platforms;
    return platforms.filter((p) => p.category === categoryFilter);
  }, [platforms, categoryFilter]);

  const handleStartOAuth = async (platformId: SocialPlatformId) => {
    if (oauthBusy) return;
    setOauthBusy(true);
    try {
      const res = await authFetch(`/api/social/oauth/${encodeURIComponent(platformId)}/url`);
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        throw new Error(data.error || 'Could not start OAuth.');
      }
      const popup = window.open(data.url, 'zara_social_oauth', 'width=600,height=720');
      if (!popup) {
        setOauthBusy(false);
        onNotify('Popup was blocked by browser. Allow popups for this site and try again.');
        return;
      }
      popupRef.current = popup;
      if (popupPollRef.current) window.clearInterval(popupPollRef.current);
      popupPollRef.current = window.setInterval(() => {
        if (popup.closed) {
          if (popupPollRef.current) window.clearInterval(popupPollRef.current);
          popupPollRef.current = null;
          setOauthBusy(false);
          void loadSocialState();
        }
      }, 650);
    } catch (err) {
      setOauthBusy(false);
      onNotify(err instanceof Error ? err.message : 'OAuth start failed.');
    }
  };

  const handleConnectToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (connecting) return;
    setConnecting(true);
    try {
      const res = await authFetch('/api/social/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          platform: selectedPlatform,
          accountName: accountName.trim(),
          handle: handle.trim(),
          externalAccountId: externalId.trim() || undefined,
          accessToken: accessToken.trim() || undefined,
          webhookUrl: webhookUrl.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        accounts?: SocialAccount[];
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.accounts) {
        throw new Error(data.error || 'Could not connect social account.');
      }
      onAccountsChange(data.accounts);
      setAccountName('');
      setHandle('');
      setExternalId('');
      setAccessToken('');
      setWebhookUrl('');
      setConnectOpen(false);
      onNotify(data.message || 'Social account connected.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Connection failed.');
    } finally {
      setConnecting(false);
    }
  };

  const handleVerifyAccount = async (id: string) => {
    if (verifyingId) return;
    setVerifyingId(id);
    try {
      const res = await authFetch(`/api/social/accounts/${encodeURIComponent(id)}/verify`, {
        method: 'POST',
      });
      const data = (await res.json()) as {
        accounts?: SocialAccount[];
        message?: string;
        error?: string;
      };
      if (data.accounts) onAccountsChange(data.accounts);
      onNotify(data.message || data.error || 'Verification complete.');
    } finally {
      setVerifyingId('');
    }
  };

  const handleDisconnectAccount = async (id: string) => {
    const res = await authFetch(`/api/social/accounts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    const data = (await res.json()) as { accounts?: SocialAccount[] };
    if (res.ok && data.accounts) {
      onAccountsChange(data.accounts);
      onNotify('Disconnected social account.');
    }
  };

  const handleGenerateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim() || generating) return;
    setGenerating(true);
    try {
      const res = await authFetch('/api/social/posts/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: topic.trim(),
          accountIds: selectedAccountIds,
          language,
          tone,
          mediaUrl: mediaUrl.trim() || undefined,
          scheduledAt: scheduledAt || undefined,
          preferredBrain: primaryBrain,
        }),
      });
      const data = (await res.json()) as { posts?: SocialPost[]; error?: string };
      if (!res.ok || !data.posts) {
        throw new Error(data.error || 'Campaign draft failed.');
      }
      onPostsChange(data.posts);
      setTopic('');
      onNotify('Social Agent crafted tailored platform drafts.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not draft posts.');
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveVariantEdit = async (postId: string, accountId: string) => {
    const key = `${postId}:${accountId}`;
    const edit = draftEdits[key];
    if (!edit || savingVariantKey) return;
    setSavingVariantKey(key);
    try {
      const res = await authFetch(`/api/social/posts/${encodeURIComponent(postId)}/variant`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId,
          text: edit.text,
          hashtags: edit.hashtags
            .split(/[\s,]+/)
            .map((h) => h.trim())
            .filter(Boolean),
        }),
      });
      const data = (await res.json()) as { posts?: SocialPost[]; error?: string };
      if (!res.ok || !data.posts) throw new Error(data.error || 'Save failed.');
      onPostsChange(data.posts);
      onNotify('Saved post variant edits.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save edit.');
    } finally {
      setSavingVariantKey('');
    }
  };

  const handleConfirmPublish = async () => {
    if (!confirmPublishPost || publishingPostId) return;
    const postId = confirmPublishPost.id;
    setPublishingPostId(postId);
    try {
      const res = await authFetch(`/api/social/posts/${encodeURIComponent(postId)}/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = (await res.json()) as {
        posts?: SocialPost[];
        results?: Array<{ accountId: string; ok: boolean; detail: string }>;
        error?: string;
      };
      if (data.posts) onPostsChange(data.posts);
      const okCount = (data.results || []).filter((r) => r.ok).length;
      const total = (data.results || []).length;
      onNotify(
        total > 0
          ? `Published to ${okCount}/${total} connected accounts.`
          : data.error || 'Publish attempt finished.',
      );
      setConfirmPublishPost(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Publish failed.');
    } finally {
      setPublishingPostId('');
    }
  };

  const handleDeletePost = async (id: string) => {
    const res = await authFetch(`/api/social/posts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    const data = (await res.json()) as { posts?: SocialPost[] };
    if (res.ok && data.posts) {
      onPostsChange(data.posts);
    }
  };

  const callbackUrlDisplay = activePlatformMeta
    ? `${window.location.origin}${activePlatformMeta.callbackPath}`
    : '';

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-6 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5 dark:border-white/10">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <button
              type="button"
              onClick={onBackToAgents}
              className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Agents</span>
            </button>
            <span aria-hidden="true">/</span>
            <span>Social Agent Hub</span>
          </div>
          <h1 className="mt-1 font-display text-2xl font-semibold text-slate-900 dark:text-white">
            Social Media Command Hub
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Connect multiple accounts across Facebook, Instagram, X, LinkedIn, TikTok, Threads,
            Discord, Telegram &amp; Reddit — managed by Social Agent under ZARA.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onChatWithSocialAgent}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-[#10141F] dark:text-slate-200 dark:hover:bg-white/[0.06] whitespace-nowrap shrink-0"
          >
            <MessageSquare className="h-3.5 w-3.5" />
            <span>Chat with Social Agent</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSection('accounts');
              setConnectOpen((prev) => !prev);
            }}
            className="inline-flex items-center gap-2 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 whitespace-nowrap shrink-0"
          >
            {connectOpen ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            <span>{connectOpen ? 'Close Form' : 'Connect Social Account'}</span>
          </button>
        </div>
      </div>

      {/* Section Switcher */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1 dark:border-white/10 dark:bg-[#0D121D]">
          <button
            type="button"
            onClick={() => setSection('accounts')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              section === 'accounts'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-[#172033] dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            Connected Accounts · <span className="tabular-nums">{accounts.length}</span>
          </button>
          <button
            type="button"
            onClick={() => setSection('composer')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              section === 'composer'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-[#172033] dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            Social Agent Composer · <span className="tabular-nums">{posts.length}</span>
          </button>
        </div>

        {section === 'accounts' && (
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1 dark:border-white/10 dark:bg-[#0D121D]">
            {(
              [
                ['all', 'All Platforms'],
                ['meta', 'Meta'],
                ['social', 'Social'],
                ['messaging', 'Messaging'],
                ['video', 'Video'],
                ['custom', 'Webhook'],
              ] as const
            ).map(([cat, label]) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  categoryFilter === cat
                    ? 'bg-cyan-600 text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ACCOUNTS VIEW */}
      {section === 'accounts' && (
        <div className="mt-6 space-y-6">
          {/* Connect Social Account Drawer */}
          {connectOpen && (
            <section className="rounded-xl border border-cyan-500/35 bg-white p-6 dark:bg-[#0E1422]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-white/10">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Connect a Social Media Account
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Connect multiple pages, channels, or profiles per platform. Tokens are stored
                    strictly on the server vault and never exposed in browser storage.
                  </p>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-12">
                {/* Platform Picker + OAuth Flow */}
                <div className="space-y-4 lg:col-span-5">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                      Platform
                    </label>
                    <select
                      value={selectedPlatform}
                      onChange={(e) => setSelectedPlatform(e.target.value as SocialPlatformId)}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-white/10 dark:bg-[#080C15] dark:text-white"
                    >
                      {platforms.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {activePlatformMeta && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs dark:border-white/10 dark:bg-[#080C15]">
                      <p className="font-medium text-slate-800 dark:text-slate-200">
                        {activePlatformMeta.name} Integration Notes
                      </p>
                      <p className="mt-1 leading-relaxed text-slate-500 dark:text-slate-400">
                        {activePlatformMeta.tokenHelp}
                      </p>

                      {activePlatformMeta.oauthSupported && (
                        <div className="mt-3 border-t border-slate-200 pt-3 dark:border-white/10">
                          {activePlatformMeta.oauthConfigured ? (
                            <button
                              type="button"
                              disabled={oauthBusy}
                              onClick={() => void handleStartOAuth(activePlatformMeta.id)}
                              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                            >
                              {oauthBusy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <ExternalLink className="h-3.5 w-3.5" />
                              )}
                              <span>
                                {oauthBusy
                                  ? 'Waiting for Authorization…'
                                  : `Connect ${activePlatformMeta.name} via OAuth`}
                              </span>
                            </button>
                          ) : (
                            <div className="space-y-2 text-[11px] text-slate-600 dark:text-slate-400">
                              <p>
                                To use 1-click OAuth popup, add{' '}
                                <span className="font-mono text-slate-900 dark:text-slate-200">
                                  {activePlatformMeta.envHint.join(' & ')}
                                </span>{' '}
                                in Settings → Secrets, and register this Callback URL:
                              </p>
                              <div className="flex items-center gap-1.5 rounded border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[10px] text-slate-700 dark:border-white/10 dark:bg-[#0E1422] dark:text-cyan-300">
                                <span className="min-w-0 flex-1 truncate">{callbackUrlDisplay}</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    void navigator.clipboard.writeText(callbackUrlDisplay);
                                    onNotify('Callback URL copied.');
                                  }}
                                  className="shrink-0 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                                  aria-label="Copy callback URL"
                                >
                                  <Copy className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Direct Authorized Token / Webhook Connection */}
                <form onSubmit={handleConnectToken} className="space-y-3 lg:col-span-7">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                        Account Label
                      </label>
                      <input
                        type="text"
                        required
                        value={accountName}
                        onChange={(e) => setAccountName(e.target.value)}
                        placeholder="e.g., My Brand Page / Main X"
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-white/10 dark:bg-[#080C15] dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                        {selectedPlatform === 'telegram'
                          ? 'Target Channel / Chat (@name or ID)'
                          : selectedPlatform === 'reddit'
                            ? 'Subreddit or u/username'
                            : 'Handle / Username'}
                      </label>
                      <input
                        type="text"
                        value={handle}
                        onChange={(e) => setHandle(e.target.value)}
                        placeholder={
                          selectedPlatform === 'telegram' ? '@mychannel' : '@username'
                        }
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-white/10 dark:bg-[#080C15] dark:text-white"
                      />
                    </div>
                  </div>

                  {(selectedPlatform === 'discord' || selectedPlatform === 'webhook') && (
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                        HTTPS Webhook URL
                      </label>
                      <input
                        type="url"
                        value={webhookUrl}
                        onChange={(e) => setWebhookUrl(e.target.value)}
                        placeholder={
                          selectedPlatform === 'discord'
                            ? 'https://discord.com/api/webhooks/...'
                            : 'https://hook.example.com/social-publish'
                        }
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-white/10 dark:bg-[#080C15] dark:text-white"
                      />
                    </div>
                  )}

                  {selectedPlatform !== 'youtube' && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                          {selectedPlatform === 'telegram'
                            ? 'Telegram Bot Token'
                            : selectedPlatform === 'webhook'
                              ? 'Optional Bearer Secret'
                              : 'Access Token / API Token'}
                        </label>
                        <input
                          type="password"
                          value={accessToken}
                          onChange={(e) => setAccessToken(e.target.value)}
                          placeholder="Paste authorized token..."
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-white/10 dark:bg-[#080C15] dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                          Page / IG / User ID (Optional)
                        </label>
                        <input
                          type="text"
                          value={externalId}
                          onChange={(e) => setExternalId(e.target.value)}
                          placeholder="e.g., Facebook Page ID or IG User ID"
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-white/10 dark:bg-[#080C15] dark:text-white"
                        />
                      </div>
                    </div>
                  )}

                  <div className="flex justify-end pt-1">
                    <button
                      type="submit"
                      disabled={connecting || !accountName.trim()}
                      className="inline-flex items-center gap-2 rounded-lg bg-cyan-600 px-5 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-45 whitespace-nowrap shrink-0"
                    >
                      {connecting ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <KeyRound className="h-3.5 w-3.5" />
                      )}
                      <span>{connecting ? 'Verifying & Saving…' : 'Verify & Connect Account'}</span>
                    </button>
                  </div>
                </form>
              </div>
            </section>
          )}

          {/* Connected Accounts */}
          <section>
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Your Connected Social Accounts ({accounts.length})
            </h2>
            {accounts.length === 0 ? (
              <div className="mt-3 rounded-xl border border-dashed border-slate-300 p-8 text-center dark:border-white/15">
                <Globe className="mx-auto h-7 w-7 text-slate-400" />
                <p className="mt-2 text-sm font-medium text-slate-800 dark:text-slate-200">
                  No social media accounts connected yet
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Click &ldquo;Connect Social Account&rdquo; or pick any platform below so Social
                  Agent can manage and publish across all your accounts.
                </p>
                <button
                  type="button"
                  onClick={() => setConnectOpen(true)}
                  className="mt-4 inline-flex items-center gap-2 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Connect First Account</span>
                </button>
              </div>
            ) : (
              <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {accounts.map((acc) => (
                  <article
                    key={acc.id}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#10141F]"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-medium uppercase tracking-wide text-cyan-600 dark:text-cyan-400">
                            {acc.platform} · {acc.authMethod}
                          </p>
                          <h3 className="mt-0.5 truncate font-display text-base font-semibold text-slate-900 dark:text-white">
                            {acc.accountName}
                          </h3>
                          <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                            {acc.handle}
                            {typeof acc.followersCount === 'number'
                              ? ` · ${acc.followersCount.toLocaleString()} followers`
                              : ''}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => void handleDisconnectAccount(acc.id)}
                          title="Disconnect account"
                          className="rounded p-1.5 text-slate-400 hover:text-rose-500"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>

                      {acc.note && (
                        <p className="mt-2.5 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                          {acc.note}
                        </p>
                      )}
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs dark:border-white/[0.06]">
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          acc.status === 'connected'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {acc.status === 'connected' ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <ShieldAlert className="h-3.5 w-3.5" />
                        )}
                        <span>{acc.status === 'connected' ? 'Connected' : acc.status}</span>
                      </span>

                      <button
                        type="button"
                        disabled={verifyingId === acc.id}
                        onClick={() => void handleVerifyAccount(acc.id)}
                        className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white whitespace-nowrap"
                      >
                        <RefreshCw
                          className={`h-3 w-3 ${verifyingId === acc.id ? 'animate-spin' : ''}`}
                        />
                        <span>Verify</span>
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>

          {/* Supported Platforms Directory */}
          <section>
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Supported Social Media Platforms
            </h2>
            {loadingPlatforms ? (
              <div className="mt-3 flex items-center gap-2 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Loading platforms…</span>
              </div>
            ) : (
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {filteredPlatforms.map((plat) => {
                  const count = accounts.filter((a) => a.platform === plat.id).length;
                  return (
                    <div
                      key={plat.id}
                      className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0D121D]"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                            {plat.name}
                          </h3>
                          <span className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
                            {count} linked
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                          {plat.tokenHelp}
                        </p>
                      </div>

                      <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-white/[0.06]">
                        <span className="text-[11px] text-slate-400">
                          {plat.oauthConfigured
                            ? 'OAuth Ready'
                            : plat.oauthSupported
                              ? 'OAuth / Token'
                              : 'Token / Webhook'}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedPlatform(plat.id);
                            setConnectOpen(true);
                          }}
                          className="inline-flex items-center gap-1 text-xs font-medium text-cyan-600 hover:underline dark:text-cyan-400 whitespace-nowrap shrink-0"
                        >
                          <Link2 className="h-3 w-3" />
                          <span>Connect</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* COMPOSER & QUEUE VIEW */}
      {section === 'composer' && (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: Social Agent Campaign Generator */}
          <form
            onSubmit={handleGenerateCampaign}
            className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#10141F] lg:col-span-5"
          >
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-cyan-500" />
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Social Agent Campaign Composer
              </h2>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Post Topic / Brief
              </label>
              <textarea
                rows={4}
                required
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g., নতুন AI ভিডিও ও জারা অ্যাসিস্ট্যান্টের ফিচার নিয়ে একটি আকর্ষণীয় পোস্ট তৈরি করো..."
                className="mt-1 w-full resize-none rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-white/10 dark:bg-[#080C15] dark:text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Language
                </label>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as 'bn' | 'en')}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-white/10 dark:bg-[#080C15] dark:text-white"
                >
                  <option value="bn">বাংলা (Bengali)</option>
                  <option value="en">English</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Tone
                </label>
                <input
                  type="text"
                  value={tone}
                  onChange={(e) => setTone(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-white/10 dark:bg-[#080C15] dark:text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Optional Image / Link URL
                </label>
                <input
                  type="url"
                  value={mediaUrl}
                  onChange={(e) => setMediaUrl(e.target.value)}
                  placeholder="https://..."
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-white/10 dark:bg-[#080C15] dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Optional Schedule Time
                </label>
                <input
                  type="datetime-local"
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-white/10 dark:bg-[#080C15] dark:text-white"
                />
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Target Connected Accounts ({selectedAccountIds.length} selected)
              </p>
              {accounts.length === 0 ? (
                <p className="mt-1.5 text-xs text-amber-600 dark:text-amber-400">
                  Connect at least one account in the Accounts tab first.
                </p>
              ) : (
                <div className="mt-2 max-h-40 space-y-1.5 overflow-y-auto rounded-lg border border-slate-200 p-2.5 dark:border-white/10">
                  {accounts.map((acc) => {
                    const checked = selectedAccountIds.includes(acc.id);
                    return (
                      <label
                        key={acc.id}
                        className="flex cursor-pointer items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-200"
                      >
                        <span className="flex items-center gap-2 truncate">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              setSelectedAccountIds((prev) =>
                                e.target.checked
                                  ? [...prev, acc.id]
                                  : prev.filter((id) => id !== acc.id),
                              );
                            }}
                            className="rounded border-slate-300 text-cyan-600"
                          />
                          <span className="truncate font-medium">{acc.accountName}</span>
                        </span>
                        <span className="text-[11px] uppercase text-slate-400 shrink-0">
                          {acc.platform}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={generating || !topic.trim() || accounts.length === 0}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-45"
            >
              {generating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span>{generating ? 'Social Agent Drafting…' : 'Generate Multi-Platform Drafts'}</span>
            </button>
          </form>

          {/* Right: Campaign Queue & Publish */}
          <div className="space-y-4 lg:col-span-7">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Campaign Drafts &amp; Published Posts
            </h2>
            {posts.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center dark:border-white/15">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  No campaign drafts yet. Write a brief on the left and Social Agent will tailor
                  posts for every connected account.
                </p>
              </div>
            ) : (
              posts.map((post) => (
                <article
                  key={post.id}
                  className="rounded-xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#10141F]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3 dark:border-white/[0.06]">
                    <div>
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                        {post.topic}
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {post.language === 'bn' ? 'বাংলা' : 'English'} · {post.tone}
                        {post.scheduledAt ? ` · Scheduled: ${post.scheduledAt}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmPublishPost(post)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap shrink-0"
                      >
                        <Send className="h-3 w-3" />
                        <span>Publish Now</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeletePost(post.id)}
                        aria-label="Delete draft"
                        className="rounded p-1.5 text-slate-400 hover:text-rose-500"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-4 space-y-4">
                    {post.variants.map((v) => {
                      const editKey = `${post.id}:${v.accountId}`;
                      const curText = draftEdits[editKey]?.text ?? v.text;
                      const curTags = draftEdits[editKey]?.hashtags ?? v.hashtags.join(' ');
                      return (
                        <div
                          key={v.accountId}
                          className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 dark:border-white/10 dark:bg-[#080C15]"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-slate-800 dark:text-slate-100">
                              {v.platform.toUpperCase()} · {v.accountName}
                            </span>
                            <span
                              className={
                                v.status === 'published'
                                  ? 'font-medium text-emerald-600 dark:text-emerald-400'
                                  : v.status === 'failed'
                                    ? 'font-medium text-rose-600 dark:text-rose-400'
                                    : 'text-slate-500 dark:text-slate-400'
                              }
                            >
                              {v.status}
                            </span>
                          </div>

                          <textarea
                            rows={3}
                            value={curText}
                            onChange={(e) =>
                              setDraftEdits((prev) => ({
                                ...prev,
                                [editKey]: { text: e.target.value, hashtags: curTags },
                              }))
                            }
                            className="mt-2 w-full resize-none rounded border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 dark:border-white/10 dark:bg-[#10141F] dark:text-white"
                          />

                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              value={curTags}
                              onChange={(e) =>
                                setDraftEdits((prev) => ({
                                  ...prev,
                                  [editKey]: { text: curText, hashtags: e.target.value },
                                }))
                              }
                              placeholder="#hashtags"
                              className="min-w-0 flex-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 dark:border-white/10 dark:bg-[#10141F] dark:text-slate-200"
                            />
                            <button
                              type="button"
                              disabled={!draftEdits[editKey] || savingVariantKey === editKey}
                              onClick={() => void handleSaveVariantEdit(post.id, v.accountId)}
                              className="rounded border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-white/15 dark:bg-[#151B2B] dark:text-slate-200"
                            >
                              Save Edit
                            </button>
                          </div>

                          {v.error && (
                            <p className="mt-1.5 text-xs text-rose-600 dark:text-rose-400">
                              {v.error}
                            </p>
                          )}
                          {v.externalPostUrl && (
                            <a
                              href={v.externalPostUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="mt-1.5 inline-flex items-center gap-1 text-xs text-cyan-600 hover:underline dark:text-cyan-400"
                            >
                              <span>View Live Post</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </article>
              ))
            )}
          </div>
        </div>
      )}

      {/* Explicit Confirmation Modal before Publishing */}
      {confirmPublishPost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 px-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-white/15 dark:bg-[#10141F]">
            <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Confirm Social Media Publish
            </h3>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              Social Agent will publish live posts to the following connected accounts:
            </p>
            <ul className="mt-3 space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs dark:border-white/10 dark:bg-[#080C15]">
              {confirmPublishPost.variants.map((v) => (
                <li key={v.accountId} className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-800 dark:text-slate-100">
                    {v.platform.toUpperCase()} · {v.accountName}
                  </span>
                  <span className="text-slate-500 truncate max-w-[200px]">{v.text.slice(0, 48)}…</span>
                </li>
              ))}
            </ul>
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmPublishPost(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:text-slate-300 dark:hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(publishingPostId)}
                onClick={() => void handleConfirmPublish()}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                {publishingPostId ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                <span>{publishingPostId ? 'Publishing…' : 'Confirm & Publish Live'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
