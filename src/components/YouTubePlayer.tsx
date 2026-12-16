import { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface PlayerCommand {
  action: string;
  videoId?: string;
  playlistId?: string;
  title?: string;
  value?: number;
}

let apiPromise: Promise<any> | null = null;
function loadYouTubeApi(): Promise<any> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!apiPromise) {
    apiPromise = new Promise((resolve) => {
      const previous = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        previous?.();
        resolve(window.YT);
      };
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(script);
    });
  }
  return apiPromise;
}

/** The YouTube player inside ZARA. The YouTube agent drives it with the "zara-youtube" window event. */
export default function YouTubePlayer() {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const hostRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<any>(null);
  const loopRef = useRef(false);

  const close = useCallback(() => {
    try {
      playerRef.current?.destroy();
    } catch {
      /* already gone */
    }
    playerRef.current = null;
    if (hostRef.current) hostRef.current.innerHTML = '';
    setOpen(false);
    setTitle('');
  }, []);

  useEffect(() => {
    const onCommand = async (e: Event) => {
      const c = (e as CustomEvent<PlayerCommand>).detail;
      if (!c?.action) return;
      const action = c.action;
      const v = Number(c.value);

      if (action === 'close') return close();

      if (action === 'play') {
        const YT = await loadYouTubeApi();
        setOpen(true);
        if (c.title) setTitle(c.title);
        const existing = playerRef.current;
        if (existing && typeof existing.loadVideoById === 'function') {
          if (c.playlistId) existing.loadPlaylist({ listType: 'playlist', list: c.playlistId });
          else if (c.videoId) existing.loadVideoById(c.videoId);
          return;
        }
        if (!hostRef.current) return;
        hostRef.current.innerHTML = '';
        const target = document.createElement('div');
        hostRef.current.appendChild(target);
        playerRef.current = new YT.Player(target, {
          width: '100%',
          height: '100%',
          videoId: c.playlistId ? undefined : c.videoId,
          playerVars: {
            autoplay: 1,
            playsinline: 1,
            rel: 0,
            ...(c.playlistId ? { listType: 'playlist', list: c.playlistId } : {}),
          },
          events: {
            onReady: (ev: any) => ev.target.playVideo(),
            onStateChange: (ev: any) => {
              // YT.PlayerState.ENDED === 0: repeat a single video when loop is on.
              if (ev.data === 0 && loopRef.current && !ev.target.getPlaylist?.()) {
                ev.target.seekTo(0);
                ev.target.playVideo();
              }
            },
          },
        });
        return;
      }

      const p = playerRef.current;
      if (!p) return;
      switch (action) {
        case 'pause':
          p.pauseVideo();
          break;
        case 'resume':
          p.playVideo();
          break;
        case 'stop':
          p.stopVideo();
          break;
        case 'seek':
          if (Number.isFinite(v)) p.seekTo(Math.max(0, v), true);
          break;
        case 'forward':
          p.seekTo(p.getCurrentTime() + (Number.isFinite(v) && v > 0 ? v : 10), true);
          break;
        case 'rewind':
          p.seekTo(Math.max(0, p.getCurrentTime() - (Number.isFinite(v) && v > 0 ? v : 10)), true);
          break;
        case 'volume':
          if (Number.isFinite(v)) p.setVolume(Math.min(100, Math.max(0, v)));
          break;
        case 'mute':
          p.mute();
          break;
        case 'unmute':
          p.unMute();
          break;
        case 'speed': {
          const rates: number[] = p.getAvailablePlaybackRates?.() ?? [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
          if (Number.isFinite(v)) p.setPlaybackRate(rates.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a)));
          break;
        }
        case 'loop':
          loopRef.current = v !== 0;
          try {
            p.setLoop(loopRef.current);
          } catch {
            /* only playlists support setLoop */
          }
          break;
        case 'next':
          p.nextVideo();
          break;
        case 'previous':
          p.previousVideo();
          break;
        default:
          break;
      }
    };

    window.addEventListener('zara-youtube', onCommand);
    return () => window.removeEventListener('zara-youtube', onCommand);
  }, [close]);

  return (
    <div
      className={`fixed bottom-4 right-4 z-[60] w-[min(360px,92vw)] overflow-hidden rounded-2xl border border-cyan-400/30 bg-[#070D1B] shadow-2xl ${
        open ? '' : 'hidden'
      }`}
    >
      <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs text-slate-200">
        <span className="truncate">▶ {title || 'YouTube'}</span>
        <button type="button" onClick={close} aria-label="Close player" className="rounded p-1 hover:bg-white/10">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="aspect-video w-full bg-black">
        <div ref={hostRef} className="h-full w-full" />
      </div>
    </div>
  );
}
