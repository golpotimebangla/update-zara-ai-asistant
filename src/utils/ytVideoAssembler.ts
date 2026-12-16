import type { YtScene } from '../types';

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 3,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

export async function renderThumbnailCanvasPng(opts: {
  backgroundDataUrl?: string;
  overlayText: string;
  subLabel?: string;
  accentColor?: string;
}): Promise<{ dataUrl: string; blob: Blob }> {
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 720;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable.');
  }

  const accent = opts.accentColor || '#ef4444';
  const bgImg = opts.backgroundDataUrl ? await loadImage(opts.backgroundDataUrl) : null;

  if (bgImg) {
    const scale = Math.max(canvas.width / bgImg.width, canvas.height / bgImg.height);
    const w = bgImg.width * scale;
    const h = bgImg.height * scale;
    ctx.drawImage(bgImg, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
  } else {
    const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    grad.addColorStop(0, '#090b10');
    grad.addColorStop(0.55, '#131926');
    grad.addColorStop(1, '#1e0b12');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const glow = ctx.createRadialGradient(960, 260, 40, 960, 260, 520);
    glow.addColorStop(0, `${accent}55`);
    glow.addColorStop(1, 'transparent');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  // Contrast scrim for crisp readability
  const scrim = ctx.createLinearGradient(0, 0, canvas.width, 0);
  scrim.addColorStop(0, 'rgba(6, 9, 15, 0.88)');
  scrim.addColorStop(0.65, 'rgba(6, 9, 15, 0.45)');
  scrim.addColorStop(1, 'rgba(6, 9, 15, 0.15)');
  ctx.fillStyle = scrim;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle top accent bar
  ctx.fillStyle = accent;
  ctx.fillRect(72, 140, 12, 360);

  if (opts.subLabel) {
    ctx.font = '700 28px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillStyle = accent;
    ctx.fillText(opts.subLabel.slice(0, 40), 112, 185);
  }

  ctx.font = '800 84px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = '#ffffff';
  const lines = wrapTextLines(ctx, opts.overlayText || 'YT STUDIO', 880, 3);
  lines.forEach((line, idx) => {
    const y = 275 + idx * 102;
    ctx.shadowColor = 'rgba(0,0,0,0.75)';
    ctx.shadowBlur = 18;
    ctx.fillText(line, 112, y);
  });
  ctx.shadowBlur = 0;

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG export failed'))), 'image/png');
  });
  return {
    dataUrl: canvas.toDataURL('image/png'),
    blob,
  };
}

export async function assembleScenesToWebm(opts: {
  scenes: YtScene[];
  format: '16:9' | '9:16';
  fullVoiceAudioDataUrl?: string;
  onProgress?: (pct: number) => void;
}): Promise<{ blob: Blob; objectUrl: string; durationSec: number }> {
  if (!opts.scenes.length) {
    throw new Error('Add at least one scene before assembling a video.');
  }
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('This browser does not support MediaRecorder video assembly.');
  }

  const width = opts.format === '9:16' ? 720 : 1280;
  const height = opts.format === '9:16' ? 1280 : 720;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize 2D video canvas.');

  const sceneImages = await Promise.all(
    opts.scenes.map((s) => (s.imageDataUrl ? loadImage(s.imageDataUrl) : Promise.resolve(null))),
  );

  // Prepare audio mixing graph if voiceover audio is present
  const audioCtx = new AudioContext();
  const dest = audioCtx.createMediaStreamDestination();
  const audioBuffers: Array<{ buffer: AudioBuffer | null; startOffsetSec: number }> = [];

  const decodeAudioUrl = async (dataUrl?: string): Promise<AudioBuffer | null> => {
    if (!dataUrl) return null;
    try {
      const resp = await fetch(dataUrl);
      const arr = await resp.arrayBuffer();
      return await audioCtx.decodeAudioData(arr);
    } catch {
      return null;
    }
  };

  const hasPerSceneVoice = opts.scenes.some((s) => Boolean(s.voiceAudioDataUrl));
  let totalDurationSec = 0;

  if (hasPerSceneVoice) {
    let cursor = 0;
    for (const s of opts.scenes) {
      const buf = await decodeAudioUrl(s.voiceAudioDataUrl);
      const dur = buf ? Math.max(s.durationSec, Math.ceil(buf.duration + 0.5)) : s.durationSec;
      if (buf) audioBuffers.push({ buffer: buf, startOffsetSec: cursor });
      cursor += dur;
    }
    totalDurationSec = Math.max(3, cursor);
  } else {
    const fullBuf = await decodeAudioUrl(opts.fullVoiceAudioDataUrl);
    const sceneSum = opts.scenes.reduce((acc, s) => acc + (s.durationSec || 5), 0);
    totalDurationSec = fullBuf ? Math.max(sceneSum, Math.ceil(fullBuf.duration + 0.6)) : sceneSum;
    if (fullBuf) {
      audioBuffers.push({ buffer: fullBuf, startOffsetSec: 0 });
    }
  }

  const videoStream = canvas.captureStream(24);
  const combinedStream = new MediaStream([
    ...videoStream.getVideoTracks(),
    ...(audioBuffers.length > 0 ? dest.stream.getAudioTracks() : []),
  ]);

  const preferredMime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
    ? 'video/webm;codecs=vp9,opus'
    : MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
      ? 'video/webm;codecs=vp8,opus'
      : 'video/webm';

  const recorder = new MediaRecorder(combinedStream, {
    mimeType: preferredMime,
    videoBitsPerSecond: 2_600_000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data.size > 0) chunks.push(ev.data);
  };

  const finishedPromise = new Promise<Blob>((resolve) => {
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: 'video/webm' }));
    };
  });

  if (audioCtx.state === 'suspended') {
    await audioCtx.resume();
  }
  const baseAudioTime = audioCtx.currentTime + 0.05;
  for (const item of audioBuffers) {
    if (!item.buffer) continue;
    const src = audioCtx.createBufferSource();
    src.buffer = item.buffer;
    src.connect(dest);
    src.start(baseAudioTime + item.startOffsetSec);
  }

  const sceneWeightTotal = opts.scenes.reduce((a, s) => a + Math.max(2, s.durationSec || 5), 0);
  const sceneSlices: Array<{ startSec: number; endSec: number; scene: YtScene; img: HTMLImageElement | null }> = [];
  let acc = 0;
  opts.scenes.forEach((scene, idx) => {
    const share = (Math.max(2, scene.durationSec || 5) / sceneWeightTotal) * totalDurationSec;
    sceneSlices.push({
      startSec: acc,
      endSec: acc + share,
      scene,
      img: sceneImages[idx],
    });
    acc += share;
  });

  recorder.start(250);

  const startedAt = performance.now();
  await new Promise<void>((resolve) => {
    const drawFrame = () => {
      const elapsedSec = (performance.now() - startedAt) / 1000;
      const pct = Math.min(99, Math.round((elapsedSec / totalDurationSec) * 100));
      opts.onProgress?.(pct);

      const active =
        sceneSlices.find((s) => elapsedSec >= s.startSec && elapsedSec < s.endSec) ||
        sceneSlices[sceneSlices.length - 1];
      const localProgress = Math.min(
        1,
        Math.max(0, (elapsedSec - active.startSec) / Math.max(0.5, active.endSec - active.startSec)),
      );

      // Background
      if (active.img) {
        const zoom = 1 + localProgress * 0.08;
        const baseScale = Math.max(width / active.img.width, height / active.img.height) * zoom;
        const dw = active.img.width * baseScale;
        const dh = active.img.height * baseScale;
        ctx.drawImage(active.img, (width - dw) / 2, (height - dh) / 2, dw, dh);
      } else {
        const g = ctx.createLinearGradient(0, 0, width, height);
        g.addColorStop(0, '#070a12');
        g.addColorStop(0.55, '#111827');
        g.addColorStop(1, '#260a10');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, width, height);

        const orb = ctx.createRadialGradient(
          width * (0.35 + localProgress * 0.2),
          height * 0.35,
          30,
          width * 0.5,
          height * 0.4,
          width * 0.55,
        );
        orb.addColorStop(0, 'rgba(239, 68, 68, 0.25)');
        orb.addColorStop(1, 'transparent');
        ctx.fillStyle = orb;
        ctx.fillRect(0, 0, width, height);
      }

      // Bottom cinema gradient scrim
      const scrim = ctx.createLinearGradient(0, height * 0.55, 0, height);
      scrim.addColorStop(0, 'rgba(5, 7, 12, 0)');
      scrim.addColorStop(0.55, 'rgba(5, 7, 12, 0.72)');
      scrim.addColorStop(1, 'rgba(5, 7, 12, 0.94)');
      ctx.fillStyle = scrim;
      ctx.fillRect(0, height * 0.55, width, height * 0.45);

      // Scene tag & title
      const padX = Math.round(width * 0.06);
      ctx.font = '600 22px "JetBrains Mono", monospace';
      ctx.fillStyle = '#f87171';
      ctx.fillText(`SCENE ${String(active.scene.index).padStart(2, '0')} · ${active.scene.title}`, padX, height - 150);

      // Narration subtitle
      ctx.font = '600 32px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillStyle = '#f8fafc';
      const lines = wrapTextLines(ctx, active.scene.narration || active.scene.title, width - padX * 2, 3);
      lines.forEach((line, idx) => {
        ctx.fillText(line, padX, height - 105 + idx * 40);
      });

      if (elapsedSec >= totalDurationSec) {
        resolve();
        return;
      }
      requestAnimationFrame(drawFrame);
    };
    requestAnimationFrame(drawFrame);
  });

  recorder.stop();
  const blob = await finishedPromise;
  await audioCtx.close().catch(() => {});
  opts.onProgress?.(100);
  return {
    blob,
    objectUrl: URL.createObjectURL(blob),
    durationSec: totalDurationSec,
  };
}
