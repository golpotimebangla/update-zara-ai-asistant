import crypto from 'crypto';
import type { ToolActionLog } from '../../src/types.js';

const API = 'https://www.googleapis.com/youtube/v3';

export interface ToolOutcome {
  result: Record<string, unknown>;
  log: ToolActionLog;
}

function apiKeys(): string[] {
  return [...(process.env.YOUTUBE_API_KEYS || '').split(/[,\n]/), process.env.YOUTUBE_API_KEY || '']
    .map((k) => k.trim().replace(/^["']|["']$/g, ''))
    .filter(Boolean);
}

type Params = Record<string, string | number | undefined>;

async function yt(endpoint: string, params: Params): Promise<any> {
  const keys = apiKeys();
  if (!keys.length) throw new Error('YOUTUBE_KEY_MISSING');
  let lastError = 'YouTube request failed.';
  for (const key of keys) {
    const url = new URL(`${API}/${endpoint}`);
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
    }
    url.searchParams.set('key', key);
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    const body: any = await res.json().catch(() => ({}));
    if (res.ok) return body;
    lastError = body?.error?.message || `YouTube answered HTTP ${res.status}.`;
    const reason = String(body?.error?.errors?.[0]?.reason || '');
    // Try the next saved key when this one is exhausted or invalid, stop on other problems.
    if (!(res.status === 403 || res.status === 429 || res.status === 400) || reason === 'commentsDisabled') break;
  }
  throw new Error(lastError);
}

const clip = (text: unknown, n: number) => {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
};

export function videoIdFrom(input: unknown): string {
  const s = String(input ?? '').trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  try {
    const u = new URL(s);
    if (u.hostname.endsWith('youtu.be')) return u.pathname.slice(1, 12);
    const v = u.searchParams.get('v');
    if (v) return v.slice(0, 11);
    const m = u.pathname.match(/\/(?:shorts|embed|live|v)\/([\w-]{11})/);
    if (m) return m[1];
  } catch {
    /* not a URL */
  }
  return '';
}

function playlistIdFrom(input: unknown): string {
  const s = String(input ?? '').trim();
  try {
    const list = new URL(s).searchParams.get('list');
    if (list) return list;
  } catch {
    /* not a URL */
  }
  return /^(PL|UU|OL|FL|RD|LL)[\w-]{8,}$/.test(s) ? s : '';
}

function duration(iso: string): string {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso || '');
  if (!m) return iso || '';
  const [h, mi, se] = [Number(m[1] || 0), Number(m[2] || 0), Number(m[3] || 0)];
  const pad = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(mi)}:${pad(se)}` : `${mi}:${pad(se)}`;
}

const clamp = (n: unknown, lo: number, hi: number, fallback: number) => {
  const x = Number(n);
  return Number.isFinite(x) ? Math.min(hi, Math.max(lo, Math.round(x))) : fallback;
};

const PLAYER_ACTIONS = ['play', 'pause', 'resume', 'stop', 'seek', 'forward', 'rewind', 'volume', 'mute', 'unmute', 'speed', 'loop', 'next', 'previous', 'close'];

export async function runYoutubeTool(name: string, args: Record<string, unknown>): Promise<ToolOutcome> {
  try {
    return await run(name, args);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const missing = msg === 'YOUTUBE_KEY_MISSING';
    return {
      result: {
        ok: false,
        error: missing
          ? 'The YouTube Data API key is not set. Ask the user to add it in Settings → API Keys (YouTube Data API).'
          : msg,
      },
      log: { name, summary: missing ? 'YouTube API key missing' : `YouTube error: ${clip(msg, 80)}` },
    };
  }
}

async function run(name: string, args: Record<string, unknown>): Promise<ToolOutcome> {
  if (name === 'youtube_search') {
    const query = String(args.query || '').trim();
    if (!query) throw new Error('A search query is required.');
    const type = ['video', 'channel', 'playlist'].includes(String(args.type)) ? String(args.type) : 'video';
    const body = await yt('search', { part: 'snippet', q: query, type, maxResults: clamp(args.max_results, 1, 10, 5) });
    const items = (body.items ?? []).map((it: any) => ({
      kind: type,
      id: it.id?.videoId || it.id?.channelId || it.id?.playlistId,
      title: clip(it.snippet?.title, 120),
      channel: it.snippet?.channelTitle,
      published: String(it.snippet?.publishedAt || '').slice(0, 10),
      description: clip(it.snippet?.description, 140),
      url: it.id?.videoId ? `https://www.youtube.com/watch?v=${it.id.videoId}` : undefined,
    }));
    return { result: { ok: true, items }, log: { name, summary: `YouTube search: "${clip(query, 40)}" (${items.length} results)` } };
  }

  if (name === 'youtube_video_info') {
    const id = videoIdFrom(args.video);
    if (!id) throw new Error('Could not find a video id in that input.');
    const body = await yt('videos', { part: 'snippet,statistics,contentDetails', id });
    const v = body.items?.[0];
    if (!v) throw new Error('Video not found.');
    return {
      result: {
        ok: true,
        id,
        title: v.snippet?.title,
        channel: v.snippet?.channelTitle,
        published: String(v.snippet?.publishedAt || '').slice(0, 10),
        duration: duration(v.contentDetails?.duration),
        views: Number(v.statistics?.viewCount ?? 0),
        likes: Number(v.statistics?.likeCount ?? 0),
        comments: Number(v.statistics?.commentCount ?? 0),
        description: clip(v.snippet?.description, 500),
        url: `https://www.youtube.com/watch?v=${id}`,
      },
      log: { name, summary: `YouTube video info: ${clip(v.snippet?.title, 50)}` },
    };
  }

  if (name === 'youtube_channel_info') {
    const input = String(args.channel || '').trim();
    if (!input) throw new Error('A channel is required.');
    let params: Params = { part: 'snippet,statistics' };
    if (input.startsWith('@')) params = { ...params, forHandle: input };
    else if (/^UC[\w-]{20,}$/.test(input)) params = { ...params, id: input };
    else {
      const found = await yt('search', { part: 'snippet', q: input, type: 'channel', maxResults: 1 });
      const id = found.items?.[0]?.id?.channelId;
      if (!id) throw new Error('Channel not found.');
      params = { ...params, id };
    }
    const body = await yt('channels', params);
    const c = body.items?.[0];
    if (!c) throw new Error('Channel not found.');
    return {
      result: {
        ok: true,
        id: c.id,
        title: c.snippet?.title,
        handle: c.snippet?.customUrl,
        created: String(c.snippet?.publishedAt || '').slice(0, 10),
        subscribers: c.statistics?.hiddenSubscriberCount ? 'hidden' : Number(c.statistics?.subscriberCount ?? 0),
        videos: Number(c.statistics?.videoCount ?? 0),
        views: Number(c.statistics?.viewCount ?? 0),
        description: clip(c.snippet?.description, 400),
        url: `https://www.youtube.com/channel/${c.id}`,
      },
      log: { name, summary: `YouTube channel info: ${clip(c.snippet?.title, 50)}` },
    };
  }

  if (name === 'youtube_comments') {
    const id = videoIdFrom(args.video);
    if (!id) throw new Error('Could not find a video id in that input.');
    const body = await yt('commentThreads', {
      part: 'snippet',
      videoId: id,
      maxResults: clamp(args.max_results, 1, 20, 10),
      order: args.order === 'time' ? 'time' : 'relevance',
      textFormat: 'plainText',
    });
    const comments = (body.items ?? []).map((t: any) => ({
      author: t.snippet?.topLevelComment?.snippet?.authorDisplayName,
      text: clip(t.snippet?.topLevelComment?.snippet?.textDisplay, 300),
      likes: Number(t.snippet?.topLevelComment?.snippet?.likeCount ?? 0),
      replies: Number(t.snippet?.totalReplyCount ?? 0),
    }));
    return { result: { ok: true, comments }, log: { name, summary: `Read ${comments.length} YouTube comments` } };
  }

  if (name === 'youtube_trending') {
    const region = /^[A-Za-z]{2}$/.test(String(args.region || '')) ? String(args.region).toUpperCase() : 'BD';
    const body = await yt('videos', { part: 'snippet,statistics', chart: 'mostPopular', regionCode: region, maxResults: clamp(args.max_results, 1, 10, 10) });
    const items = (body.items ?? []).map((v: any) => ({
      id: v.id,
      title: clip(v.snippet?.title, 110),
      channel: v.snippet?.channelTitle,
      views: Number(v.statistics?.viewCount ?? 0),
      url: `https://www.youtube.com/watch?v=${v.id}`,
    }));
    return { result: { ok: true, region, items }, log: { name, summary: `YouTube trending (${region})` } };
  }

  if (name === 'youtube_player') {
    const action = String(args.action || '').trim().toLowerCase();
    if (!PLAYER_ACTIONS.includes(action)) throw new Error(`Unknown player action. Use one of: ${PLAYER_ACTIONS.join(', ')}.`);
    const value = args.value === undefined ? undefined : Number(args.value);
    const data: Record<string, unknown> = { ui: 'youtube', id: crypto.randomUUID(), action };
    let title = '';

    if (action === 'play') {
      const playlistId = playlistIdFrom(args.playlist) || playlistIdFrom(args.video);
      let videoId = videoIdFrom(args.video);
      if (!videoId && !playlistId) {
        const query = String(args.query || '').trim();
        if (!query) throw new Error('Give a video, a playlist or a query to play.');
        const found = await yt('search', { part: 'snippet', q: query, type: 'video', maxResults: 1 });
        const first = found.items?.[0];
        if (!first?.id?.videoId) throw new Error('No video found for that search.');
        videoId = first.id.videoId;
        title = clip(first.snippet?.title, 100);
      }
      if (playlistId) data.playlistId = playlistId;
      else data.videoId = videoId;
      data.title = title;
    } else if (['seek', 'forward', 'rewind', 'volume', 'speed'].includes(action)) {
      if (action === 'forward' || action === 'rewind') data.value = Number.isFinite(value) ? Math.abs(value as number) : 10;
      else if (!Number.isFinite(value)) throw new Error(`The ${action} action needs a number in value.`);
      else data.value = value;
    } else if (action === 'loop') {
      data.value = value === 0 ? 0 : 1;
    }

    return {
      result: {
        ok: true,
        action,
        ...(title ? { playing: title } : {}),
        note: 'Done in the ZARA player. If the browser blocks autoplay the user may need to tap play once.',
      },
      log: { name, summary: `YouTube player: ${action}${title ? ` — ${title}` : ''}`, data },
    };
  }

  throw new Error(`Unknown YouTube tool: ${name}`);
}
