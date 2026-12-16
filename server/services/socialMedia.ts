import net from 'node:net';
import dns from 'node:dns/promises';
import { getStore, makeId, saveStore } from '../store.js';
import { completeTextWithFailover } from './brainManager.js';
import {
  deleteSocialToken,
  getSocialToken,
  saveSocialToken,
} from './secretsVault.js';
import {
  SOCIAL_OAUTH_SPECS,
  isSocialOAuthConfigured,
} from './socialOAuth.js';
import type {
  BrainProviderId,
  SocialAccount,
  SocialPlatformDescriptor,
  SocialPlatformId,
  SocialPost,
  SocialPostVariant,
} from '../../src/types.js';

const PLATFORM_DEFS: Array<Omit<SocialPlatformDescriptor, 'oauthConfigured' | 'callbackPath'>> = [
  {
    id: 'facebook',
    name: 'Facebook Pages',
    category: 'meta',
    oauthSupported: true,
    envHint: ['FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET'],
    tokenHelp: 'Connect via Meta OAuth or paste a Facebook Page Access Token + Page ID.',
    supportsDirectPublish: true,
  },
  {
    id: 'instagram',
    name: 'Instagram Business',
    category: 'meta',
    oauthSupported: true,
    envHint: ['INSTAGRAM_APP_ID', 'INSTAGRAM_APP_SECRET'],
    tokenHelp: 'Connect via Meta OAuth or paste an Instagram Graph Token + IG Business User ID.',
    supportsDirectPublish: true,
  },
  {
    id: 'threads',
    name: 'Threads',
    category: 'meta',
    oauthSupported: true,
    envHint: ['THREADS_APP_ID', 'THREADS_APP_SECRET'],
    tokenHelp: 'Connect via Threads OAuth or paste a Threads User Access Token + Threads User ID.',
    supportsDirectPublish: true,
  },
  {
    id: 'x',
    name: 'X (Twitter)',
    category: 'social',
    oauthSupported: true,
    envHint: ['X_CLIENT_ID', 'X_CLIENT_SECRET'],
    tokenHelp: 'Connect via X OAuth 2.0 (PKCE) or paste a User-Context OAuth2 Access Token.',
    supportsDirectPublish: true,
  },
  {
    id: 'linkedin',
    name: 'LinkedIn',
    category: 'social',
    oauthSupported: true,
    envHint: ['LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET'],
    tokenHelp: 'Connect via LinkedIn OAuth 2.0 or paste an Access Token + Person/Org ID.',
    supportsDirectPublish: true,
  },
  {
    id: 'tiktok',
    name: 'TikTok',
    category: 'video',
    oauthSupported: true,
    envHint: ['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET'],
    tokenHelp: 'Connect via TikTok Login Kit OAuth or creator token (prepares captions & uploads).',
    supportsDirectPublish: false,
  },
  {
    id: 'discord',
    name: 'Discord',
    category: 'messaging',
    oauthSupported: true,
    envHint: ['DISCORD_CLIENT_ID', 'DISCORD_CLIENT_SECRET'],
    tokenHelp: 'Connect via Discord OAuth or paste a Discord Channel Webhook URL (https://discord.com/api/webhooks/...).',
    supportsDirectPublish: true,
  },
  {
    id: 'telegram',
    name: 'Telegram',
    category: 'messaging',
    oauthSupported: false,
    envHint: [],
    tokenHelp: 'Paste your Telegram Bot Token and Target Channel/Chat (@channel or numeric ID).',
    supportsDirectPublish: true,
  },
  {
    id: 'reddit',
    name: 'Reddit',
    category: 'social',
    oauthSupported: true,
    envHint: ['REDDIT_CLIENT_ID', 'REDDIT_CLIENT_SECRET'],
    tokenHelp: 'Connect via Reddit OAuth or Bearer token + Subreddit name in Handle.',
    supportsDirectPublish: true,
  },
  {
    id: 'youtube',
    name: 'YouTube',
    category: 'video',
    oauthSupported: false,
    envHint: [],
    tokenHelp: 'Managed via YT Agent & Google OAuth inside YT Studio; link your channel handle here for cross-platform planning.',
    supportsDirectPublish: false,
  },
  {
    id: 'webhook',
    name: 'Webhook / Custom Social',
    category: 'custom',
    oauthSupported: false,
    envHint: [],
    tokenHelp: 'Connect any HTTPS social automation webhook (Make, n8n, Zapier, Mastodon, Bluesky bridge) + optional Bearer secret.',
    supportsDirectPublish: true,
  },
];

export const VALID_SOCIAL_PLATFORMS = new Set<SocialPlatformId>(
  PLATFORM_DEFS.map((p) => p.id),
);

function isPrivateOrBlockedIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/i, '');
  const version = net.isIP(clean);
  if (!version) return true;
  if (version === 4) {
    const parts = clean.split('.').map(Number);
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  const lower = clean.toLowerCase();
  return (
    lower === '::1' ||
    lower === '::' ||
    lower.startsWith('fc') ||
    lower.startsWith('fd') ||
    lower.startsWith('fe80')
  );
}

async function assertSafeHttpsUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid HTTPS URL.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Only https:// URLs are permitted for social webhooks.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host === 'metadata.google.internal' ||
    host === '169.254.169.254'
  ) {
    throw new Error('Blocked private or metadata hostname.');
  }
  if (net.isIP(host)) {
    if (isPrivateOrBlockedIp(host)) throw new Error('Private IP addresses are blocked.');
    return parsed;
  }
  try {
    const addrs = await dns.lookup(host, { all: true });
    for (const addr of addrs) {
      if (isPrivateOrBlockedIp(addr.address)) {
        throw new Error('Resolved host points to a private/internal network.');
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('private')) throw err;
  }
  return parsed;
}

export function listSocialPlatforms(): SocialPlatformDescriptor[] {
  return PLATFORM_DEFS.map((p) => ({
    ...p,
    oauthConfigured: Boolean(SOCIAL_OAUTH_SPECS[p.id] && isSocialOAuthConfigured(p.id)),
    callbackPath: `/auth/social/${p.id}/callback`,
  }));
}

export function listSocialAccounts(): SocialAccount[] {
  return getStore().socialAccounts;
}

export function listSocialPosts(): SocialPost[] {
  return getStore().socialPosts;
}

export async function connectSocialAccountByToken(input: {
  platform: SocialPlatformId;
  accountName: string;
  handle: string;
  externalAccountId?: string;
  accessToken?: string;
  webhookUrl?: string;
  note?: string;
}): Promise<{ account: SocialAccount; verifiedLive: boolean; message: string }> {
  if (!VALID_SOCIAL_PLATFORMS.has(input.platform)) {
    throw new Error(`Unsupported social platform: ${input.platform}`);
  }
  const db = getStore();
  const now = new Date().toISOString();
  const accountName = String(input.accountName || '').trim().slice(0, 80);
  const handle = String(input.handle || '').trim().slice(0, 120);
  const externalAccountId = String(input.externalAccountId || '').trim().slice(0, 140) || undefined;
  const rawToken = String(input.accessToken || '').trim();
  const rawWebhook = String(input.webhookUrl || '').trim();

  if (!accountName) throw new Error('Account Name is required.');

  let authMethod: SocialAccount['authMethod'] = 'token';
  let secretToSave = rawToken;
  let verifiedLive = false;
  let verifiedLabel = '';
  let resolvedExternalId = externalAccountId;
  let followersCount: number | undefined;

  if (input.platform === 'webhook' || (input.platform === 'discord' && rawWebhook)) {
    const parsed = await assertSafeHttpsUrl(rawWebhook);
    authMethod = 'webhook';
    secretToSave = parsed.toString();
    if (input.platform === 'discord') {
      const checkRes = await fetch(secretToSave);
      if (!checkRes.ok) {
        throw new Error(`Discord webhook verification failed (HTTP ${checkRes.status}).`);
      }
      const wh = (await checkRes.json().catch(() => ({}))) as { name?: string; channel_id?: string };
      verifiedLive = true;
      verifiedLabel = wh.name ? `Verified Discord Webhook (${wh.name})` : 'Verified Discord Webhook';
      resolvedExternalId = wh.channel_id || resolvedExternalId;
    } else {
      verifiedLabel = `HTTPS Webhook saved (${parsed.hostname})`;
    }
  } else if (input.platform === 'telegram') {
    if (!rawToken) throw new Error('Telegram Bot Token is required.');
    if (!handle) throw new Error('Target Telegram @channel or Chat ID is required in Handle.');
    const tgRes = await fetch(`https://api.telegram.org/bot${encodeURIComponent(rawToken)}/getMe`);
    const tgJson = (await tgRes.json().catch(() => ({}))) as {
      ok?: boolean;
      result?: { id?: number; username?: string };
      description?: string;
    };
    if (!tgRes.ok || !tgJson.ok) {
      throw new Error(tgJson.description || 'Telegram Bot Token verification failed.');
    }
    verifiedLive = true;
    verifiedLabel = `Verified Bot @${tgJson.result?.username || 'telegram'}`;
    resolvedExternalId = handle;
  } else if (input.platform === 'facebook' && rawToken) {
    const target = resolvedExternalId || 'me';
    const fbRes = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(target)}?fields=id,name&access_token=${encodeURIComponent(rawToken)}`,
    );
    const fbJson = (await fbRes.json().catch(() => ({}))) as { id?: string; name?: string; error?: { message?: string } };
    if (!fbRes.ok || !fbJson.id) {
      throw new Error(fbJson.error?.message || 'Facebook Graph token verification failed.');
    }
    verifiedLive = true;
    verifiedLabel = `Verified Facebook (${fbJson.name || fbJson.id})`;
    resolvedExternalId = fbJson.id;
  } else if (input.platform === 'instagram' && rawToken) {
    const target = resolvedExternalId || 'me';
    const igRes = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(target)}?fields=id,username,followers_count&access_token=${encodeURIComponent(rawToken)}`,
    );
    const igJson = (await igRes.json().catch(() => ({}))) as {
      id?: string;
      username?: string;
      followers_count?: number;
      error?: { message?: string };
    };
    if (!igRes.ok || !igJson.id) {
      throw new Error(igJson.error?.message || 'Instagram Graph token verification failed.');
    }
    verifiedLive = true;
    verifiedLabel = `Verified IG @${igJson.username || igJson.id}`;
    resolvedExternalId = igJson.id;
    followersCount = igJson.followers_count;
  } else if (input.platform === 'threads' && rawToken) {
    const thRes = await fetch(
      `https://graph.threads.net/v1.0/me?fields=id,username&access_token=${encodeURIComponent(rawToken)}`,
    );
    const thJson = (await thRes.json().catch(() => ({}))) as { id?: string; username?: string; error?: { message?: string } };
    if (!thRes.ok || !thJson.id) {
      throw new Error(thJson.error?.message || 'Threads token verification failed.');
    }
    verifiedLive = true;
    verifiedLabel = `Verified Threads @${thJson.username || thJson.id}`;
    resolvedExternalId = thJson.id;
  } else if (input.platform === 'x' && rawToken) {
    const xRes = await fetch('https://api.twitter.com/2/users/me', {
      headers: { Authorization: `Bearer ${rawToken}` },
    });
    const xJson = (await xRes.json().catch(() => ({}))) as { data?: { id?: string; username?: string }; detail?: string };
    if (!xRes.ok || !xJson.data?.id) {
      throw new Error(xJson.detail || 'X (Twitter) token verification failed.');
    }
    verifiedLive = true;
    verifiedLabel = `Verified @${xJson.data.username || xJson.data.id}`;
    resolvedExternalId = xJson.data.id;
  } else if (input.platform === 'linkedin' && rawToken) {
    const liRes = await fetch('https://api.linkedin.com/v2/userinfo', {
      headers: { Authorization: `Bearer ${rawToken}` },
    });
    const liJson = (await liRes.json().catch(() => ({}))) as { sub?: string; name?: string; message?: string };
    if (!liRes.ok || !liJson.sub) {
      throw new Error(liJson.message || 'LinkedIn token verification failed.');
    }
    verifiedLive = true;
    verifiedLabel = `Verified LinkedIn (${liJson.name || liJson.sub})`;
    resolvedExternalId = liJson.sub;
  } else if (input.platform === 'youtube') {
    verifiedLabel = 'Linked YouTube channel profile (upload via YT Studio OAuth)';
  } else if (!rawToken) {
    throw new Error('Access token or webhook URL is required to connect this account.');
  }

  const account: SocialAccount = {
    id: makeId('soc'),
    platform: input.platform,
    accountName,
    handle: handle || accountName,
    externalAccountId: resolvedExternalId,
    authMethod,
    status: 'connected',
    tokenConfigured: Boolean(secretToSave),
    followersCount,
    note: input.note ? String(input.note).trim().slice(0, 200) : verifiedLabel || undefined,
    connectedAt: now,
    lastVerifiedAt: verifiedLive ? now : undefined,
  };

  if (secretToSave) {
    saveSocialToken(account.id, {
      accessToken: secretToSave,
      ...(input.platform === 'webhook' && rawToken && rawWebhook ? { extra: { bearerToken: rawToken } } : {}),
    });
  }

  db.socialAccounts.unshift(account);
  saveStore();
  return {
    account,
    verifiedLive,
    message: verifiedLabel || `Connected ${accountName} (${input.platform}).`,
  };
}

export async function verifySocialAccountConnection(id: string): Promise<{
  account: SocialAccount;
  ok: boolean;
  message: string;
}> {
  const db = getStore();
  const account = db.socialAccounts.find((a) => a.id === id);
  if (!account) throw new Error('Social account not found.');
  const secret = getSocialToken(account.id);
  if (!secret?.accessToken && account.platform !== 'youtube') {
    account.status = 'needs_reauth';
    saveStore();
    return { account, ok: false, message: 'No stored credential found. Reconnect account.' };
  }

  const now = new Date().toISOString();
  try {
    if (account.platform === 'discord' && account.authMethod === 'webhook' && secret) {
      const r = await fetch(secret.accessToken);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
    } else if (account.platform === 'telegram' && secret) {
      const r = await fetch(`https://api.telegram.org/bot${encodeURIComponent(secret.accessToken)}/getMe`);
      const j = (await r.json()) as { ok?: boolean };
      if (!r.ok || !j.ok) throw new Error('Telegram bot auth rejected');
    } else if (account.platform === 'facebook' && secret) {
      const target = account.externalAccountId || 'me';
      const r = await fetch(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(target)}?fields=id,name&access_token=${encodeURIComponent(secret.accessToken)}`,
      );
      if (!r.ok) throw new Error(`Facebook Graph HTTP ${r.status}`);
    } else if (account.platform === 'x' && secret) {
      const r = await fetch('https://api.twitter.com/2/users/me', {
        headers: { Authorization: `Bearer ${secret.accessToken}` },
      });
      if (!r.ok) throw new Error(`X API HTTP ${r.status}`);
    } else if (account.platform === 'linkedin' && secret) {
      const r = await fetch('https://api.linkedin.com/v2/userinfo', {
        headers: { Authorization: `Bearer ${secret.accessToken}` },
      });
      if (!r.ok) throw new Error(`LinkedIn API HTTP ${r.status}`);
    } else if (account.platform === 'threads' && secret) {
      const r = await fetch(
        `https://graph.threads.net/v1.0/me?fields=id&access_token=${encodeURIComponent(secret.accessToken)}`,
      );
      if (!r.ok) throw new Error(`Threads API HTTP ${r.status}`);
    }
    account.status = 'connected';
    account.lastVerifiedAt = now;
    saveStore();
    return { account, ok: true, message: `${account.accountName} verified active.` };
  } catch (err) {
    account.status = 'error';
    saveStore();
    return {
      account,
      ok: false,
      message: err instanceof Error ? err.message : 'Verification failed.',
    };
  }
}

export function disconnectSocialAccount(id: string): boolean {
  const db = getStore();
  const prevLen = db.socialAccounts.length;
  db.socialAccounts = db.socialAccounts.filter((a) => a.id !== id);
  if (db.socialAccounts.length === prevLen) return false;
  deleteSocialToken(id);
  saveStore();
  return true;
}

export async function generateSocialCampaignWithAi(input: {
  topic: string;
  accountIds?: string[];
  language?: 'bn' | 'en';
  tone?: string;
  mediaUrl?: string;
  scheduledAt?: string;
  preferredBrain?: BrainProviderId;
}): Promise<{ post: SocialPost; brainUsed: BrainProviderId }> {
  const db = getStore();
  const topic = String(input.topic || '').trim();
  if (!topic) throw new Error('Campaign topic or message brief is required.');

  const language: 'bn' | 'en' = input.language === 'en' ? 'en' : 'bn';
  const tone = String(input.tone || 'Engaging & Authentic').trim();

  const targets =
    Array.isArray(input.accountIds) && input.accountIds.length > 0
      ? db.socialAccounts.filter((a) => input.accountIds!.includes(a.id))
      : db.socialAccounts;

  if (targets.length === 0) {
    throw new Error('Connect at least one social media account first, or choose target accounts.');
  }

  const targetSummary = targets
    .map((a) => `- accountId: "${a.id}", platform: "${a.platform}", name: "${a.accountName}" (${a.handle})`)
    .join('\n');

  const prompt = [
    `You are Social Agent, the multi-platform Social Media Manager under ZARA.`,
    `Write high-performing ${language === 'bn' ? 'Bengali (natural বাংলা script)' : 'English'} social posts tailored for each connected account.`,
    `Topic / Brief: ${topic}`,
    `Tone: ${tone}`,
    input.mediaUrl ? `Attached Media URL: ${input.mediaUrl}` : '',
    '',
    'Target Connected Accounts:',
    targetSummary,
    '',
    'Platform formatting constraints:',
    '- x: max 260 characters + crisp 2-3 hashtags',
    '- threads: max 460 characters',
    '- instagram: engaging caption + strong hook + 5-8 hashtags',
    '- facebook: conversational storytelling + CTA',
    '- linkedin: professional insight + bullet takeaways + CTA',
    '- discord / telegram: crisp community-friendly update',
    '',
    'Return STRICT JSON ONLY with shape:',
    '{',
    '  "variants": [',
    '    { "accountId": "...", "text": "...", "hashtags": ["#tag1", "#tag2"] }',
    '  ]',
    '}',
  ]
    .filter(Boolean)
    .join('\n');

  const completion = await completeTextWithFailover({
    userPrompt: prompt,
    systemInstruction: 'Return strict valid JSON only for Social Agent campaign generation.',
    preferredBrain: input.preferredBrain,
  });

  let parsedVariants: Array<{ accountId?: string; text?: string; hashtags?: string[] }> = [];
  try {
    const cleaned = completion.text
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/```$/i, '')
      .trim();
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    const obj = JSON.parse(start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned) as {
      variants?: Array<{ accountId?: string; text?: string; hashtags?: string[] }>;
    };
    if (Array.isArray(obj.variants)) parsedVariants = obj.variants;
  } catch {
    parsedVariants = [];
  }

  const now = new Date().toISOString();
  const variants: SocialPostVariant[] = targets.map((acc) => {
    const matched =
      parsedVariants.find((v) => v.accountId === acc.id) ||
      parsedVariants[0];
    return {
      platform: acc.platform,
      accountId: acc.id,
      accountName: acc.accountName,
      text: (matched?.text || topic).trim(),
      hashtags: Array.isArray(matched?.hashtags)
        ? matched.hashtags.map((h) => String(h).trim()).filter(Boolean).slice(0, 10)
        : [],
      status: input.scheduledAt ? 'scheduled' : 'draft',
    };
  });

  const post: SocialPost = {
    id: makeId('spost'),
    topic,
    language,
    tone,
    mediaUrl: input.mediaUrl?.trim() || undefined,
    scheduledAt: input.scheduledAt?.trim() || undefined,
    createdByAgentId: 'social-agent',
    variants,
    createdAt: now,
    updatedAt: now,
  };

  db.socialPosts.unshift(post);
  db.socialPosts = db.socialPosts.slice(0, 60);
  saveStore();
  return { post, brainUsed: completion.brainUsed };
}

export async function publishSocialPostNow(
  postId: string,
  accountIds?: string[],
): Promise<{ post: SocialPost; results: Array<{ accountId: string; ok: boolean; detail: string }> }> {
  const db = getStore();
  const post = db.socialPosts.find((p) => p.id === postId);
  if (!post) throw new Error('Social post draft not found.');

  const results: Array<{ accountId: string; ok: boolean; detail: string }> = [];
  const now = new Date().toISOString();

  for (const variant of post.variants) {
    if (accountIds && accountIds.length > 0 && !accountIds.includes(variant.accountId)) {
      continue;
    }
    const account = db.socialAccounts.find((a) => a.id === variant.accountId);
    if (!account) {
      variant.status = 'failed';
      variant.error = 'Account was disconnected.';
      results.push({ accountId: variant.accountId, ok: false, detail: variant.error });
      continue;
    }

    const secret = getSocialToken(account.id);
    const fullText = [variant.text.trim(), variant.hashtags.join(' ')].filter(Boolean).join('\n\n');

    try {
      if (account.platform === 'discord' && account.authMethod === 'webhook' && secret?.accessToken) {
        const resp = await fetch(secret.accessToken, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            content: fullText.slice(0, 1950),
            username: `ZARA · ${account.accountName}`,
          }),
        });
        if (!resp.ok) throw new Error(`Discord HTTP ${resp.status}`);
        variant.status = 'published';
        variant.publishedAt = now;
        variant.error = undefined;
        results.push({ accountId: account.id, ok: true, detail: `Posted to Discord (${account.accountName})` });
      } else if (account.platform === 'telegram' && secret?.accessToken) {
        const chatId = account.externalAccountId || account.handle;
        const resp = await fetch(
          `https://api.telegram.org/bot${encodeURIComponent(secret.accessToken)}/sendMessage`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: chatId,
              text: fullText.slice(0, 4000),
            }),
          },
        );
        const json = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          result?: { message_id?: number };
          description?: string;
        };
        if (!resp.ok || !json.ok) throw new Error(json.description || `Telegram HTTP ${resp.status}`);
        variant.status = 'published';
        variant.externalPostId = json.result?.message_id ? String(json.result.message_id) : undefined;
        variant.publishedAt = now;
        variant.error = undefined;
        results.push({ accountId: account.id, ok: true, detail: `Sent to Telegram (${chatId})` });
      } else if (account.platform === 'facebook' && secret?.accessToken) {
        const pageId = account.externalAccountId || 'me';
        const resp = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(pageId)}/feed`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: fullText,
            ...(post.mediaUrl ? { link: post.mediaUrl } : {}),
            access_token: secret.accessToken,
          }),
        });
        const json = (await resp.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
        if (!resp.ok || !json.id) throw new Error(json.error?.message || `Facebook HTTP ${resp.status}`);
        variant.status = 'published';
        variant.externalPostId = json.id;
        variant.externalPostUrl = `https://www.facebook.com/${json.id}`;
        variant.publishedAt = now;
        variant.error = undefined;
        results.push({ accountId: account.id, ok: true, detail: `Published to Facebook (${json.id})` });
      } else if (account.platform === 'x' && secret?.accessToken) {
        const resp = await fetch('https://api.twitter.com/2/tweets', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${secret.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ text: fullText.slice(0, 280) }),
        });
        const json = (await resp.json().catch(() => ({}))) as { data?: { id?: string }; detail?: string };
        if (!resp.ok || !json.data?.id) throw new Error(json.detail || `X API HTTP ${resp.status}`);
        variant.status = 'published';
        variant.externalPostId = json.data.id;
        variant.externalPostUrl = `https://x.com/i/web/status/${json.data.id}`;
        variant.publishedAt = now;
        variant.error = undefined;
        results.push({ accountId: account.id, ok: true, detail: `Published on X (${json.data.id})` });
      } else if (account.platform === 'linkedin' && secret?.accessToken) {
        const authorId = account.externalAccountId;
        if (!authorId) throw new Error('LinkedIn person ID (sub) missing. Reconnect LinkedIn.');
        const authorUrn = authorId.startsWith('urn:') ? authorId : `urn:li:person:${authorId}`;
        const resp = await fetch('https://api.linkedin.com/v2/ugcPosts', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${secret.accessToken}`,
            'Content-Type': 'application/json',
            'X-Restli-Protocol-Version': '2.0.0',
          },
          body: JSON.stringify({
            author: authorUrn,
            lifecycleState: 'PUBLISHED',
            specificContent: {
              'com.linkedin.ugc.ShareContent': {
                shareCommentary: { text: fullText },
                shareMediaCategory: 'NONE',
              },
            },
            visibility: { 'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC' },
          }),
        });
        const postUrn = resp.headers.get('x-restli-id') || '';
        if (!resp.ok) throw new Error(`LinkedIn HTTP ${resp.status}`);
        variant.status = 'published';
        variant.externalPostId = postUrn || undefined;
        variant.publishedAt = now;
        variant.error = undefined;
        results.push({ accountId: account.id, ok: true, detail: 'Published on LinkedIn.' });
      } else if (account.platform === 'threads' && secret?.accessToken) {
        const userId = account.externalAccountId || 'me';
        const createRes = await fetch(`https://graph.threads.net/v1.0/${encodeURIComponent(userId)}/threads`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            media_type: post.mediaUrl ? 'IMAGE' : 'TEXT',
            ...(post.mediaUrl ? { image_url: post.mediaUrl } : {}),
            text: fullText.slice(0, 500),
            access_token: secret.accessToken,
          }),
        });
        const createJson = (await createRes.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
        if (!createRes.ok || !createJson.id) {
          throw new Error(createJson.error?.message || `Threads container HTTP ${createRes.status}`);
        }
        const pubRes = await fetch(`https://graph.threads.net/v1.0/${encodeURIComponent(userId)}/threads_publish`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ creation_id: createJson.id, access_token: secret.accessToken }),
        });
        const pubJson = (await pubRes.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
        if (!pubRes.ok || !pubJson.id) {
          throw new Error(pubJson.error?.message || `Threads publish HTTP ${pubRes.status}`);
        }
        variant.status = 'published';
        variant.externalPostId = pubJson.id;
        variant.publishedAt = now;
        variant.error = undefined;
        results.push({ accountId: account.id, ok: true, detail: `Published on Threads (${pubJson.id})` });
      } else if (account.platform === 'instagram' && secret?.accessToken) {
        if (!post.mediaUrl) {
          throw new Error('Instagram Graph API requires a public HTTPS Image URL (mediaUrl) to publish.');
        }
        const igId = account.externalAccountId;
        if (!igId) throw new Error('Instagram Business Account ID missing.');
        const cRes = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(igId)}/media`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            image_url: post.mediaUrl,
            caption: fullText.slice(0, 2200),
            access_token: secret.accessToken,
          }),
        });
        const cJson = (await cRes.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
        if (!cRes.ok || !cJson.id) throw new Error(cJson.error?.message || `IG container HTTP ${cRes.status}`);
        const pRes = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(igId)}/media_publish`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ creation_id: cJson.id, access_token: secret.accessToken }),
        });
        const pJson = (await pRes.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
        if (!pRes.ok || !pJson.id) throw new Error(pJson.error?.message || `IG publish HTTP ${pRes.status}`);
        variant.status = 'published';
        variant.externalPostId = pJson.id;
        variant.publishedAt = now;
        variant.error = undefined;
        results.push({ accountId: account.id, ok: true, detail: `Published on Instagram (${pJson.id})` });
      } else if (account.platform === 'webhook' && secret?.accessToken) {
        const safeUrl = await assertSafeHttpsUrl(secret.accessToken);
        const resp = await fetch(safeUrl.toString(), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(secret.extra?.bearerToken ? { Authorization: `Bearer ${secret.extra.bearerToken}` } : {}),
          },
          body: JSON.stringify({
            platform: account.platform,
            accountName: account.accountName,
            handle: account.handle,
            text: variant.text,
            hashtags: variant.hashtags,
            mediaUrl: post.mediaUrl,
            scheduledAt: post.scheduledAt,
            timestamp: now,
          }),
        });
        if (!resp.ok) throw new Error(`Webhook HTTP ${resp.status}`);
        variant.status = 'published';
        variant.publishedAt = now;
        variant.error = undefined;
        results.push({ accountId: account.id, ok: true, detail: `Dispatched to webhook (${safeUrl.hostname})` });
      } else {
        throw new Error(
          `${account.platform} requires connecting an authorized OAuth token/webhook or publishing directly inside its Studio.`,
        );
      }
    } catch (err) {
      variant.status = 'failed';
      variant.error = err instanceof Error ? err.message : 'Publish failed';
      results.push({ accountId: account.id, ok: false, detail: variant.error });
    }
  }

  post.updatedAt = now;
  saveStore();
  return { post, results };
}

export function deleteSocialPost(postId: string): boolean {
  const db = getStore();
  const prev = db.socialPosts.length;
  db.socialPosts = db.socialPosts.filter((p) => p.id !== postId);
  if (db.socialPosts.length === prev) return false;
  saveStore();
  return true;
}

export function updateSocialPostVariant(
  postId: string,
  accountId: string,
  patch: { text?: string; hashtags?: string[]; scheduledAt?: string; mediaUrl?: string },
): SocialPost | null {
  const db = getStore();
  const post = db.socialPosts.find((p) => p.id === postId);
  if (!post) return null;
  if (typeof patch.scheduledAt === 'string') {
    post.scheduledAt = patch.scheduledAt.trim() || undefined;
  }
  if (typeof patch.mediaUrl === 'string') {
    post.mediaUrl = patch.mediaUrl.trim() || undefined;
  }
  const variant = post.variants.find((v) => v.accountId === accountId);
  if (variant) {
    if (typeof patch.text === 'string') variant.text = patch.text;
    if (Array.isArray(patch.hashtags)) {
      variant.hashtags = patch.hashtags.map((h) => String(h).trim()).filter(Boolean);
    }
  }
  post.updatedAt = new Date().toISOString();
  saveStore();
  return post;
}
