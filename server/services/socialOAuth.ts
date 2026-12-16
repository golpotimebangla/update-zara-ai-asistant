import crypto from 'node:crypto';
import { getStore, makeId, saveStore } from '../store.js';
import { saveSocialToken } from './secretsVault.js';
import type { SocialAccount, SocialPlatformId } from '../../src/types.js';

export const SOCIAL_STATE_COOKIE_NAME = 'zara_social_oauth_nonce';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 500;

interface PendingSocialOAuthState {
  nonceHash: string;
  platform: SocialPlatformId;
  codeVerifier?: string;
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __zaraSocialOAuthStates?: Map<string, PendingSocialOAuthState>;
};

const pendingStates = (globalStore.__zaraSocialOAuthStates ??= new Map());

export interface OAuthProviderSpec {
  id: SocialPlatformId;
  name: string;
  authorizeUrl: string;
  tokenUrl: string;
  scopes: string[];
  clientIdEnv: string;
  clientSecretEnv: string;
  usePkce?: boolean;
}

export const SOCIAL_OAUTH_SPECS: Partial<Record<SocialPlatformId, OAuthProviderSpec>> = {
  facebook: {
    id: 'facebook',
    name: 'Facebook Pages',
    authorizeUrl: 'https://www.facebook.com/v21.0/dialog/oauth',
    tokenUrl: 'https://graph.facebook.com/v21.0/oauth/access_token',
    scopes: ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'],
    clientIdEnv: 'FACEBOOK_APP_ID',
    clientSecretEnv: 'FACEBOOK_APP_SECRET',
  },
  instagram: {
    id: 'instagram',
    name: 'Instagram Business',
    authorizeUrl: 'https://www.facebook.com/v21.0/dialog/oauth',
    tokenUrl: 'https://graph.facebook.com/v21.0/oauth/access_token',
    scopes: ['instagram_basic', 'instagram_content_publish', 'pages_show_list'],
    clientIdEnv: 'INSTAGRAM_APP_ID',
    clientSecretEnv: 'INSTAGRAM_APP_SECRET',
  },
  threads: {
    id: 'threads',
    name: 'Threads',
    authorizeUrl: 'https://threads.net/oauth/authorize',
    tokenUrl: 'https://graph.threads.net/oauth/access_token',
    scopes: ['threads_basic', 'threads_content_publish'],
    clientIdEnv: 'THREADS_APP_ID',
    clientSecretEnv: 'THREADS_APP_SECRET',
  },
  x: {
    id: 'x',
    name: 'X (Twitter)',
    authorizeUrl: 'https://twitter.com/i/oauth2/authorize',
    tokenUrl: 'https://api.twitter.com/2/oauth2/token',
    scopes: ['tweet.read', 'tweet.write', 'users.read', 'offline.access'],
    clientIdEnv: 'X_CLIENT_ID',
    clientSecretEnv: 'X_CLIENT_SECRET',
    usePkce: true,
  },
  linkedin: {
    id: 'linkedin',
    name: 'LinkedIn',
    authorizeUrl: 'https://www.linkedin.com/oauth/v2/authorization',
    tokenUrl: 'https://www.linkedin.com/oauth/v2/accessToken',
    scopes: ['openid', 'profile', 'w_member_social'],
    clientIdEnv: 'LINKEDIN_CLIENT_ID',
    clientSecretEnv: 'LINKEDIN_CLIENT_SECRET',
  },
  tiktok: {
    id: 'tiktok',
    name: 'TikTok',
    authorizeUrl: 'https://www.tiktok.com/v2/auth/authorize/',
    tokenUrl: 'https://open.tiktokapis.com/v2/oauth/token/',
    scopes: ['user.info.basic', 'video.upload'],
    clientIdEnv: 'TIKTOK_CLIENT_KEY',
    clientSecretEnv: 'TIKTOK_CLIENT_SECRET',
  },
  discord: {
    id: 'discord',
    name: 'Discord',
    authorizeUrl: 'https://discord.com/oauth2/authorize',
    tokenUrl: 'https://discord.com/api/oauth2/token',
    scopes: ['identify', 'guilds'],
    clientIdEnv: 'DISCORD_CLIENT_ID',
    clientSecretEnv: 'DISCORD_CLIENT_SECRET',
  },
  reddit: {
    id: 'reddit',
    name: 'Reddit',
    authorizeUrl: 'https://www.reddit.com/api/v1/authorize',
    tokenUrl: 'https://www.reddit.com/api/v1/access_token',
    scopes: ['identity', 'submit'],
    clientIdEnv: 'REDDIT_CLIENT_ID',
    clientSecretEnv: 'REDDIT_CLIENT_SECRET',
  },
};

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getSocialRedirectUri(platform: SocialPlatformId): string {
  return `${getAppUrl()}/auth/social/${platform}/callback`;
}

export function isSocialOAuthConfigured(platform: SocialPlatformId): boolean {
  const spec = SOCIAL_OAUTH_SPECS[platform];
  if (!spec) return false;
  return Boolean(process.env[spec.clientIdEnv]?.trim() && process.env[spec.clientSecretEnv]?.trim());
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function sha256Base64Url(value: string): string {
  return crypto
    .createHash('sha256')
    .update(value, 'utf8')
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

export function beginSocialOAuthFlow(platform: SocialPlatformId): {
  url: string;
  nonce: string;
  redirectUri: string;
} {
  const spec = SOCIAL_OAUTH_SPECS[platform];
  if (!spec) {
    throw new Error(`OAuth 2.0 flow is not defined for platform "${platform}".`);
  }
  const clientId = process.env[spec.clientIdEnv]?.trim();
  const clientSecret = process.env[spec.clientSecretEnv]?.trim();
  if (!clientId || !clientSecret) {
    throw new Error(
      `${spec.name} OAuth requires ${spec.clientIdEnv} and ${spec.clientSecretEnv} in Settings > Secrets.`,
    );
  }

  const now = Date.now();
  for (const [k, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(k);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldest = pendingStates.keys().next().value;
    if (!oldest) break;
    pendingStates.delete(oldest);
  }

  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  const codeVerifier = spec.usePkce ? crypto.randomBytes(32).toString('base64url') : undefined;

  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    platform,
    codeVerifier,
    expiresAt: now + STATE_TTL_MS,
  });

  const redirectUri = getSocialRedirectUri(platform);
  const url = new URL(spec.authorizeUrl);

  if (platform === 'tiktok') {
    url.searchParams.set('client_key', clientId);
    url.searchParams.set('scope', spec.scopes.join(','));
  } else {
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('scope', spec.scopes.join(' '));
  }

  url.searchParams.set('response_type', 'code');
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('state', state);

  if (platform === 'reddit') {
    url.searchParams.set('duration', 'permanent');
  }
  if (spec.usePkce && codeVerifier) {
    url.searchParams.set('code_challenge', sha256Base64Url(codeVerifier));
    url.searchParams.set('code_challenge_method', 'S256');
  }

  return { url: url.toString(), nonce, redirectUri };
}

function consumeSocialOAuthState(
  platform: SocialPlatformId,
  incomingState: string | undefined,
  cookieNonce: string | undefined,
): PendingSocialOAuthState | null {
  if (!incomingState || !cookieNonce) return null;
  const entry = pendingStates.get(incomingState);
  if (!entry) return null;
  pendingStates.delete(incomingState);
  if (entry.expiresAt <= Date.now()) return null;
  if (entry.platform !== platform) return null;

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  if (
    expectedBuf.length !== actualBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, actualBuf)
  ) {
    return null;
  }
  return entry;
}

async function fetchOAuthProfile(
  platform: SocialPlatformId,
  accessToken: string,
): Promise<{
  accountName: string;
  handle: string;
  externalAccountId?: string;
  avatarUrl?: string;
  followersCount?: number;
  extra?: Record<string, string>;
}> {
  if (platform === 'facebook' || platform === 'instagram') {
    const meRes = await fetch(
      `https://graph.facebook.com/v21.0/me?fields=id,name,picture&access_token=${encodeURIComponent(accessToken)}`,
    );
    const meJson = (await meRes.json()) as { id?: string; name?: string; picture?: { data?: { url?: string } } };

    // Try to detect connected Facebook Page / IG Business account
    const pagesRes = await fetch(
      `https://graph.facebook.com/v21.0/me/accounts?fields=id,name,access_token,fan_count,instagram_business_account{id,username,followers_count,profile_picture_url}&access_token=${encodeURIComponent(accessToken)}`,
    );
    const pagesJson = (await pagesRes.json().catch(() => ({}))) as {
      data?: Array<{
        id?: string;
        name?: string;
        access_token?: string;
        fan_count?: number;
        instagram_business_account?: {
          id?: string;
          username?: string;
          followers_count?: number;
          profile_picture_url?: string;
        };
      }>;
    };

    const firstPage = pagesJson.data?.[0];
    if (platform === 'instagram' && firstPage?.instagram_business_account?.id) {
      const ig = firstPage.instagram_business_account;
      return {
        accountName: `@${ig.username || firstPage.name || 'instagram'}`,
        handle: `@${ig.username || ig.id}`,
        externalAccountId: ig.id,
        avatarUrl: ig.profile_picture_url,
        followersCount: ig.followers_count,
        extra: firstPage.access_token ? { pageAccessToken: firstPage.access_token } : undefined,
      };
    }

    if (firstPage?.id) {
      return {
        accountName: firstPage.name || meJson.name || 'Facebook Page',
        handle: firstPage.name || firstPage.id,
        externalAccountId: firstPage.id,
        avatarUrl: meJson.picture?.data?.url,
        followersCount: firstPage.fan_count,
        extra: firstPage.access_token ? { pageAccessToken: firstPage.access_token } : undefined,
      };
    }

    return {
      accountName: meJson.name || 'Meta Account',
      handle: meJson.name || meJson.id || 'meta',
      externalAccountId: meJson.id,
      avatarUrl: meJson.picture?.data?.url,
    };
  }

  if (platform === 'threads') {
    const r = await fetch(
      `https://graph.threads.net/v1.0/me?fields=id,username,name,threads_profile_picture_url&access_token=${encodeURIComponent(accessToken)}`,
    );
    const j = (await r.json()) as {
      id?: string;
      username?: string;
      name?: string;
      threads_profile_picture_url?: string;
    };
    return {
      accountName: j.name || (j.username ? `@${j.username}` : 'Threads Account'),
      handle: j.username ? `@${j.username}` : j.id || 'threads',
      externalAccountId: j.id,
      avatarUrl: j.threads_profile_picture_url,
    };
  }

  if (platform === 'x') {
    const r = await fetch(
      'https://api.twitter.com/2/users/me?user.fields=profile_image_url,public_metrics,username,name',
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    const j = (await r.json()) as {
      data?: {
        id?: string;
        name?: string;
        username?: string;
        profile_image_url?: string;
        public_metrics?: { followers_count?: number };
      };
    };
    return {
      accountName: j.data?.name || 'X Account',
      handle: j.data?.username ? `@${j.data.username}` : 'x-user',
      externalAccountId: j.data?.id,
      avatarUrl: j.data?.profile_image_url,
      followersCount: j.data?.public_metrics?.followers_count,
    };
  }

  if (platform === 'linkedin') {
    const r = await fetch('https://api.linkedin.com/v2/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const j = (await r.json()) as { sub?: string; name?: string; email?: string; picture?: string };
    return {
      accountName: j.name || 'LinkedIn Profile',
      handle: j.email || j.sub || 'linkedin',
      externalAccountId: j.sub,
      avatarUrl: j.picture,
    };
  }

  if (platform === 'discord') {
    const r = await fetch('https://discord.com/api/v10/users/@me', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const j = (await r.json()) as { id?: string; username?: string; global_name?: string; avatar?: string };
    return {
      accountName: j.global_name || j.username || 'Discord User',
      handle: j.username ? `@${j.username}` : 'discord',
      externalAccountId: j.id,
      avatarUrl:
        j.id && j.avatar ? `https://cdn.discordapp.com/avatars/${j.id}/${j.avatar}.png` : undefined,
    };
  }

  if (platform === 'reddit') {
    const r = await fetch('https://oauth.reddit.com/api/v1/me', {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'User-Agent': 'ZARA-Social-Agent/1.0',
      },
    });
    const j = (await r.json()) as { id?: string; name?: string; total_karma?: number; icon_img?: string };
    return {
      accountName: j.name ? `u/${j.name}` : 'Reddit User',
      handle: j.name ? `u/${j.name}` : 'reddit',
      externalAccountId: j.id,
      avatarUrl: j.icon_img,
    };
  }

  if (platform === 'tiktok') {
    const r = await fetch(
      'https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,avatar_url,follower_count',
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    const j = (await r.json()) as {
      data?: { user?: { open_id?: string; display_name?: string; avatar_url?: string; follower_count?: number } };
    };
    const u = j.data?.user;
    return {
      accountName: u?.display_name || 'TikTok Creator',
      handle: u?.display_name || u?.open_id || 'tiktok',
      externalAccountId: u?.open_id,
      avatarUrl: u?.avatar_url,
      followersCount: u?.follower_count,
    };
  }

  return {
    accountName: `${platform} Account`,
    handle: platform,
  };
}

export async function completeSocialOAuthCallback(opts: {
  platform: SocialPlatformId;
  code: string | undefined;
  state: string | undefined;
  cookieNonce: string | undefined;
  errorParam?: string;
}): Promise<{ ok: boolean; account?: SocialAccount; error?: string }> {
  if (opts.errorParam) {
    return { ok: false, error: opts.errorParam };
  }
  const spec = SOCIAL_OAUTH_SPECS[opts.platform];
  if (!spec) {
    return { ok: false, error: 'Unsupported OAuth platform.' };
  }
  const pending = consumeSocialOAuthState(opts.platform, opts.state, opts.cookieNonce);
  if (!pending) {
    return { ok: false, error: 'Invalid or expired OAuth CSRF state.' };
  }
  if (!opts.code) {
    return { ok: false, error: 'Authorization code missing from callback.' };
  }

  const clientId = process.env[spec.clientIdEnv]?.trim() || '';
  const clientSecret = process.env[spec.clientSecretEnv]?.trim() || '';
  if (!clientId || !clientSecret) {
    return { ok: false, error: `Server missing ${spec.clientIdEnv} / ${spec.clientSecretEnv}.` };
  }

  const redirectUri = getSocialRedirectUri(opts.platform);
  const bodyParams = new URLSearchParams({
    grant_type: 'authorization_code',
    code: opts.code,
    redirect_uri: redirectUri,
  });

  const headers: Record<string, string> = {
    'Content-Type': 'application/x-www-form-urlencoded',
    Accept: 'application/json',
  };

  if (opts.platform === 'x' || opts.platform === 'reddit') {
    const basic = Buffer.from(`${clientId}:${clientSecret}`, 'utf8').toString('base64');
    headers['Authorization'] = `Basic ${basic}`;
    if (opts.platform === 'x' && pending.codeVerifier) {
      bodyParams.set('code_verifier', pending.codeVerifier);
    }
    if (opts.platform === 'x') {
      bodyParams.set('client_id', clientId);
    }
  } else if (opts.platform === 'tiktok') {
    bodyParams.set('client_key', clientId);
    bodyParams.set('client_secret', clientSecret);
  } else {
    bodyParams.set('client_id', clientId);
    bodyParams.set('client_secret', clientSecret);
  }

  let tokenJson: { access_token?: string; refresh_token?: string; scope?: string; error?: string; error_description?: string };
  try {
    const tokenResp = await fetch(spec.tokenUrl, {
      method: 'POST',
      headers,
      body: bodyParams.toString(),
    });
    tokenJson = (await tokenResp.json()) as typeof tokenJson;
    if (!tokenResp.ok || !tokenJson.access_token) {
      return {
        ok: false,
        error: tokenJson.error_description || tokenJson.error || `Token exchange failed (${tokenResp.status}).`,
      };
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Token exchange request failed.' };
  }

  const profile = await fetchOAuthProfile(opts.platform, tokenJson.access_token).catch(() => ({
    accountName: `${spec.name} Account`,
    handle: opts.platform,
    externalAccountId: undefined,
    avatarUrl: undefined,
    followersCount: undefined,
    extra: undefined,
  }));

  const effectiveAccessToken = profile.extra?.pageAccessToken || tokenJson.access_token;
  const db = getStore();
  const now = new Date().toISOString();

  // Upsert if same platform + externalAccountId already exists so re-auth refreshes cleanly
  let account = profile.externalAccountId
    ? db.socialAccounts.find(
        (a) => a.platform === opts.platform && a.externalAccountId === profile.externalAccountId,
      )
    : undefined;

  if (!account) {
    account = {
      id: makeId('soc'),
      platform: opts.platform,
      accountName: profile.accountName,
      handle: profile.handle,
      externalAccountId: profile.externalAccountId,
      authMethod: 'oauth',
      status: 'connected',
      tokenConfigured: true,
      avatarUrl: profile.avatarUrl,
      followersCount: profile.followersCount,
      scopes: tokenJson.scope ? tokenJson.scope.split(/[\s,]+/).filter(Boolean) : spec.scopes,
      connectedAt: now,
      lastVerifiedAt: now,
    };
    db.socialAccounts.unshift(account);
  } else {
    account.accountName = profile.accountName;
    account.handle = profile.handle;
    account.authMethod = 'oauth';
    account.status = 'connected';
    account.tokenConfigured = true;
    account.avatarUrl = profile.avatarUrl;
    account.followersCount = profile.followersCount;
    account.lastVerifiedAt = now;
  }

  saveSocialToken(account.id, {
    accessToken: effectiveAccessToken,
    refreshToken: tokenJson.refresh_token,
    extra: profile.extra,
  });
  saveStore();

  return { ok: true, account };
}

export function renderSocialOAuthCallbackHtml(
  platform: SocialPlatformId,
  success: boolean,
  errorMessage?: string,
): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS', platform }
    : { type: 'OAUTH_AUTH_ERROR', platform, error: errorMessage || 'Authentication failed' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'Social account connected to ZARA. This window will close automatically.'
    : `Authentication failed: ${errorMessage || 'Unknown error'}. You can close this window.`;

  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>ZARA Social OAuth</title></head>
  <body style="font-family:system-ui,sans-serif;padding:24px;background:#090b10;color:#e2e8f0;">
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText.replace(/</g, '&lt;')}</p>
  </body>
</html>`;
}
