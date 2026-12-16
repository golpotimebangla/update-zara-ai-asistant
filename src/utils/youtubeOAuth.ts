import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const YOUTUBE_SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.readonly',
] as const;

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of YOUTUBE_SCOPES) {
  provider.addScope(scope);
}

let isSigningIn = false;
// Strictly kept in memory (never localStorage or sessionStorage)
let cachedAccessToken: string | null = null;

export function initYouTubeAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void,
): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (user && cachedAccessToken) {
      onAuthSuccess?.(user, cachedAccessToken);
    } else if (!isSigningIn) {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
}

export async function signInYouTubeGoogle(): Promise<{ user: User; accessToken: string }> {
  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain YouTube access token from Google sign-in.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getYouTubeAccessToken(): string | null {
  return cachedAccessToken;
}

export async function signOutYouTubeGoogle(): Promise<void> {
  cachedAccessToken = null;
  await auth.signOut();
}

export interface YouTubeChannelSummary {
  id: string;
  title: string;
  customUrl?: string;
  thumbnailUrl?: string;
  subscriberCount?: string;
  videoCount?: string;
}

export async function fetchConnectedYouTubeChannel(
  accessToken: string,
): Promise<YouTubeChannelSummary> {
  const res = await fetch(
    'https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true',
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  const data = (await res.json().catch(() => ({}))) as {
    items?: Array<{
      id?: string;
      snippet?: {
        title?: string;
        customUrl?: string;
        thumbnails?: { default?: { url?: string } };
      };
      statistics?: { subscriberCount?: string; videoCount?: string };
    }>;
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(data.error?.message || `YouTube channel check failed (${res.status}).`);
  }
  const ch = data.items?.[0];
  if (!ch?.id) {
    throw new Error('No YouTube channel found on this Google account.');
  }
  return {
    id: ch.id,
    title: ch.snippet?.title || 'Connected Channel',
    customUrl: ch.snippet?.customUrl,
    thumbnailUrl: ch.snippet?.thumbnails?.default?.url,
    subscriberCount: ch.statistics?.subscriberCount,
    videoCount: ch.statistics?.videoCount,
  };
}

export async function uploadVideoToYouTube(opts: {
  accessToken: string;
  videoBlob: Blob;
  title: string;
  description: string;
  tags: string[];
  privacyStatus: 'private' | 'unlisted' | 'public';
  publishAtIso?: string;
  thumbnailBlob?: Blob;
  onProgress?: (pct: number) => void;
}): Promise<{ videoId: string; videoUrl: string; thumbnailApplied: boolean }> {
  const effectivePrivacy = opts.publishAtIso ? 'private' : opts.privacyStatus;

  const metadata = {
    snippet: {
      title: opts.title.trim().slice(0, 100),
      description: opts.description.trim().slice(0, 5000),
      tags: opts.tags.slice(0, 20),
      categoryId: '22',
    },
    status: {
      privacyStatus: effectivePrivacy,
      ...(opts.publishAtIso ? { publishAt: opts.publishAtIso } : {}),
      selfDeclaredMadeForKids: false,
    },
  };

  opts.onProgress?.(10);

  const initRes = await fetch(
    'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${opts.accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Length': String(opts.videoBlob.size),
        'X-Upload-Content-Type': opts.videoBlob.type || 'video/webm',
      },
      body: JSON.stringify(metadata),
    },
  );

  if (!initRes.ok) {
    const errBody = (await initRes.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(errBody.error?.message || `YouTube upload init failed (${initRes.status}).`);
  }

  const uploadUrl = initRes.headers.get('location');
  if (!uploadUrl) {
    throw new Error('YouTube did not return a resumable upload location.');
  }

  opts.onProgress?.(35);

  const uploadRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': opts.videoBlob.type || 'video/webm',
    },
    body: opts.videoBlob,
  });

  const uploadedJson = (await uploadRes.json().catch(() => ({}))) as {
    id?: string;
    error?: { message?: string };
  };

  if (!uploadRes.ok || !uploadedJson.id) {
    throw new Error(
      uploadedJson.error?.message || `YouTube video upload failed (${uploadRes.status}).`,
    );
  }

  const videoId = uploadedJson.id;
  opts.onProgress?.(85);

  let thumbnailApplied = false;
  if (opts.thumbnailBlob) {
    try {
      const thumbRes = await fetch(
        `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(videoId)}&uploadType=media`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${opts.accessToken}`,
            'Content-Type': opts.thumbnailBlob.type || 'image/png',
          },
          body: opts.thumbnailBlob,
        },
      );
      thumbnailApplied = thumbRes.ok;
    } catch {
      thumbnailApplied = false;
    }
  }

  opts.onProgress?.(100);
  return {
    videoId,
    videoUrl: `https://www.youtube.com/watch?v=${videoId}`,
    thumbnailApplied,
  };
}
