import 'dotenv/config';
import './server/services/secretsVault.js';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import express, { type Request } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { apiRouter, getPublicRemoteStatus } from './server/routes/api.js';
import {
  attachRemoteWebSocketServer,
  broadcastRemoteEvent,
  setRemoteCommandHandler,
} from './server/services/remoteHub.js';
import {
  attachPublicRelayWebSocketServer,
  setPublicRelayListener,
  setRelayHostCommandHandler,
  startHostRelayClient,
  stopHostRelayClient,
} from './server/services/publicRelay.js';
import {
  isLoopbackUrl,
  setPublicTunnelListener,
  startPublicTunnel,
  stopPublicTunnel,
} from './server/services/publicTunnel.js';
import { attachRealtimeVoiceWebSocketServer } from './server/services/realtimeVoiceHub.js';
import { executeZaraTurnWithTools } from './server/services/zaraExecutor.js';
import {
  broadcastLiveToolActivity,
  recordUserActivity,
  startJarvisAutonomousEngine,
  stopJarvisAutonomousEngine,
} from './server/services/jarvisEngine.js';
import { getStore } from './server/store.js';
import { apiGuard, isLocalRequest } from './server/security.js';
import { brainKeysRouter } from './server/routes/brainKeys.js';
import {
  SOCIAL_STATE_COOKIE_NAME,
  completeSocialOAuthCallback,
  parseCookies,
  renderSocialOAuthCallbackHtml,
} from './server/services/socialOAuth.js';
import { VALID_SOCIAL_PLATFORMS } from './server/services/socialMedia.js';
import type { SocialPlatformId } from './src/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  const PORT = Number(process.env.PORT) || 3000;
  // Default 0.0.0.0 for hosted/preview compatibility; apiGuard enforces unlock on non-loopback clients.
  const HOST = process.env.HOST?.trim() || '0.0.0.0';

  app.disable('x-powered-by');
  app.use('/api', apiGuard); // login + same-origin guard, runs before body parsing
  app.use(
    express.json({
      limit: '25mb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: Buffer }).rawBody = buf;
      },
    }),
  );

  const httpServer = http.createServer(app);

  const SERVER_BOOT_ID = crypto.randomUUID().slice(0, 12);

  // Mount API routes before Vite middleware
  app.use('/api/brain-keys', brainKeysRouter);
  app.get('/api/version', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json({ bootId: SERVER_BOOT_ID });
  });
  app.get('/api/session', (req, res) => {
    res.json({ ok: true, local: isLocalRequest(req) });
  });

  // Third-Party Social OAuth 2.0 Callbacks (register both with and without trailing slash)
  app.get(['/auth/social/:platform/callback', '/auth/social/:platform/callback/'], async (req, res) => {
    const rawPlatform = String(req.params.platform || '').toLowerCase() as SocialPlatformId;
    if (!VALID_SOCIAL_PLATFORMS.has(rawPlatform)) {
      res.status(400).type('html').send(renderSocialOAuthCallbackHtml('webhook', false, 'Unsupported platform.'));
      return;
    }
    const cookies = parseCookies(req.headers.cookie);
    const cookieNonce = cookies[SOCIAL_STATE_COOKIE_NAME];
    const isHttps = req.secure || req.header('x-forwarded-proto') === 'https';
    res.clearCookie(SOCIAL_STATE_COOKIE_NAME, {
      httpOnly: true,
      secure: isHttps,
      sameSite: isHttps ? 'none' : 'lax',
      path: '/auth/social',
    });
    try {
      const outcome = await completeSocialOAuthCallback({
        platform: rawPlatform,
        code: typeof req.query.code === 'string' ? req.query.code : undefined,
        state: typeof req.query.state === 'string' ? req.query.state : undefined,
        cookieNonce,
        errorParam: typeof req.query.error_description === 'string'
          ? req.query.error_description
          : typeof req.query.error === 'string'
            ? req.query.error
            : undefined,
      });
      res
        .status(outcome.ok ? 200 : 400)
        .type('html')
        .send(renderSocialOAuthCallbackHtml(rawPlatform, outcome.ok, outcome.error));
    } catch (err) {
      res
        .status(500)
        .type('html')
        .send(
          renderSocialOAuthCallbackHtml(
            rawPlatform,
            false,
            err instanceof Error ? err.message : 'OAuth callback error.',
          ),
        );
    }
  });

  app.use('/api', apiRouter);

  if (process.env.NODE_ENV !== 'production') {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
        hmr: hmrDisabled ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use((req, res, next) => {
      if (req.path === '/' || req.path.endsWith('.html')) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      }
      next();
    });
    app.use(vite.middlewares);
  } else {
    const distDir = process.env.ZARA_DIST_DIR?.trim()
      ? path.resolve(process.env.ZARA_DIST_DIR.trim())
      : fs.existsSync(path.resolve(__dirname, 'dist'))
        ? path.resolve(__dirname, 'dist')
        : path.resolve(__dirname, '..', 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          }
        },
      }),
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Wire WebSocket & Public Cloud Relay command bridge to ZARA multi-brain tool executor
  const handleRemoteCommand = async ({
    deviceName,
    text,
    callId,
    threadId,
  }: {
    deviceName: string;
    text: string;
    callId?: string;
    threadId?: string;
  }) => {
    recordUserActivity();
    const db = getStore();
    if (callId && !db.remoteAccess.allowCallTaskExecution) {
      return {
        replyText: 'দুঃখিত, রিমোট সেটিংসে কল চলাকালীন কাজ সম্পন্ন করার অনুমতি বন্ধ রয়েছে।',
        callId,
        actionsExecuted: [],
      };
    }

    const result = await executeZaraTurnWithTools({
      content: text,
      callId,
      threadId,
      channelType: 'remote_ws',
      channelNote: callId
        ? `Live Android Call (${deviceName})`
        : `Android Remote Companion (${deviceName})`,
      onToolStart: (name, detail) => {
        broadcastLiveToolActivity({
          phase: 'start',
          name,
          stage: `Remote · ${name}`,
          detail,
          source: 'remote',
        });
      },
      onToolProgress: (name, ev) => {
        broadcastLiveToolActivity({
          phase: 'progress',
          name,
          stage: ev.stage,
          detail: ev.detail,
          progressPct: ev.progressPct,
          speakHint: ev.speakHint,
          source: 'remote',
        });
      },
      onToolDone: (log) => {
        broadcastLiveToolActivity({
          phase: 'done',
          name: log.name,
          stage: `Remote · ${log.name}`,
          detail: log.summary,
          progressPct: 100,
          source: 'remote',
        });
      },
    });

    return {
      replyText: result.replyText,
      callId,
      actionsExecuted: result.toolActions.map((a) => a.summary),
      brainUsed: result.brainUsed,
      tasks: result.tasks,
      memories: result.memories,
      settings: result.settings,
      brains: result.brains,
      agents: result.agents,
      remoteStatus: getPublicRemoteStatus(),
      selfUpdates: result.selfUpdates,
    };
  };

  setRemoteCommandHandler(handleRemoteCommand);
  setRelayHostCommandHandler(handleRemoteCommand);

  setPublicTunnelListener(() => {
    broadcastRemoteEvent('remote:status', { remoteStatus: getPublicRemoteStatus() });
  });
  setPublicRelayListener(() => {
    broadcastRemoteEvent('remote:status', { remoteStatus: getPublicRemoteStatus() });
  });

  attachRemoteWebSocketServer(httpServer);
  attachPublicRelayWebSocketServer(httpServer);
  attachRealtimeVoiceWebSocketServer(httpServer);

  httpServer.listen(PORT, HOST, () => {
    console.log(`ZARA Assistant running on http://${HOST}:${PORT}`);
    if (HOST !== '127.0.0.1' && HOST !== 'localhost' && !process.env.REMOTE_ACCESS_SECRET?.trim()) {
      console.warn('WARNING: ZARA is reachable from the network. Set REMOTE_ACCESS_SECRET so remote clients can unlock it.');
    }
    startJarvisAutonomousEngine();

    const db = getStore();
    if (db.remoteAccess.publicRelayUrl) {
      startHostRelayClient(db.remoteAccess.publicRelayUrl);
    }
    if (db.remoteAccess.autoStartPublicTunnel && isLoopbackUrl(process.env.APP_URL)) {
      void startPublicTunnel(PORT);
    }
  });

  const shutdown = () => {
    stopJarvisAutonomousEngine();
    stopPublicTunnel();
    stopHostRelayClient(false);
    process.exit(0);
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start ZARA server:', err);
  process.exit(1);
});
