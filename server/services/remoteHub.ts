import type http from 'http';
import crypto from 'crypto';
import { WebSocket, WebSocketServer } from 'ws';
import { getStore, saveStore } from '../store.js';
import { verifyRemoteToken } from './remoteAuth.js';
import type {
  AndroidDeviceActionRecord,
  AndroidDeviceActionType,
  AndroidTelemetrySnapshot,
  ConnectedRemoteDevice,
  WhatsAppCallRecord,
} from '../../src/types.js';

interface ClientMeta {
  id: string;
  ws: WebSocket;
  deviceName: string;
  role: 'host' | 'android';
  connectedAt: string;
  lastSeenAt: string;
}

export type RemoteCommandHandler = (input: {
  deviceName: string;
  text: string;
  callId?: string;
  threadId?: string;
}) => Promise<Record<string, unknown>>;

const clients = new Map<string, ClientMeta>();
let commandHandler: RemoteCommandHandler | null = null;

interface PendingDeviceAction {
  resolve: (result: {
    ok: boolean;
    summary: string;
    resultData?: Record<string, unknown>;
    previewImageDataUrl?: string;
  }) => void;
  timer: NodeJS.Timeout;
}

const pendingDeviceActions = new Map<string, PendingDeviceAction>();

function isLoopbackAddress(addr?: string): boolean {
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function isSameOriginUpgrade(req: http.IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    return Boolean(expectedHost) && originHost === expectedHost;
  } catch {
    return false;
  }
}

export function setRemoteCommandHandler(handler: RemoteCommandHandler): void {
  commandHandler = handler;
}

export function getConnectedDevices(): ConnectedRemoteDevice[] {
  return Array.from(clients.values()).map(({ id, deviceName, role, connectedAt, lastSeenAt }) => ({
    id,
    deviceName,
    role,
    connectedAt,
    lastSeenAt,
  }));
}

export function broadcastRemoteEvent(event: string, data: Record<string, unknown>): void {
  const frame = JSON.stringify({ type: event, ...data });
  for (const client of clients.values()) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(frame);
    }
  }
}

export function broadcastIncomingCall(call: WhatsAppCallRecord): void {
  broadcastRemoteEvent('call:incoming', { call });
}

export function broadcastCallUpdated(call: WhatsAppCallRecord): void {
  broadcastRemoteEvent('call:updated', { call });
}

export function dispatchDeviceActionToAndroid(opts: {
  action: AndroidDeviceActionType;
  params: Record<string, unknown>;
}): Promise<{
  ok: boolean;
  summary: string;
  resultData?: Record<string, unknown>;
  previewImageDataUrl?: string;
}> {
  const androidTargets = Array.from(clients.values()).filter(
    (c) => c.role === 'android' && c.ws.readyState === WebSocket.OPEN,
  );
  const fallbackTargets = androidTargets.length
    ? androidTargets
    : Array.from(clients.values()).filter((c) => c.ws.readyState === WebSocket.OPEN);

  if (fallbackTargets.length === 0) {
    return Promise.resolve({
      ok: false,
      summary: 'কোনো সংযুক্ত Android ডিভাইস পাওয়া যায়নি। Android ফোনে ZARA Remote খুলুন।',
    });
  }

  const requestId = crypto.randomUUID().slice(0, 12);
  const target = fallbackTargets[0];

  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingDeviceActions.delete(requestId);
      resolve({
        ok: false,
        summary: `Android device action "${opts.action}" timed out.`,
      });
    }, 15_000);

    pendingDeviceActions.set(requestId, { resolve, timer });
    target.ws.send(
      JSON.stringify({
        type: 'device:action',
        requestId,
        action: opts.action,
        params: opts.params,
      }),
    );
  });
}

export function attachRemoteWebSocketServer(httpServer: http.Server): void {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname !== '/ws/remote') {
      return;
    }

    if (!isSameOriginUpgrade(req)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    const forwarded = req.headers['x-forwarded-for'];
    const isLocal = !forwarded && isLoopbackAddress(req.socket.remoteAddress);
    const token = url.searchParams.get('token')?.trim() || '';
    const claims = token ? verifyRemoteToken(token) : null;

    if (!isLocal && !claims) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    const roleParam = url.searchParams.get('role');
    const role: 'host' | 'android' =
      roleParam === 'android' || claims?.role === 'android' ? 'android' : 'host';
    const deviceName = (url.searchParams.get('device') || (role === 'android' ? 'Android Phone' : 'Host Console')).slice(0, 60);

    wss.handleUpgrade(req, socket, head, (ws) => {
      const clientId = crypto.randomUUID().slice(0, 10);
      const now = new Date().toISOString();
      const meta: ClientMeta = {
        id: clientId,
        ws,
        deviceName,
        role,
        connectedAt: now,
        lastSeenAt: now,
      };
      clients.set(clientId, meta);
      broadcastRemoteEvent('devices:updated', { devices: getConnectedDevices() });

      ws.send(JSON.stringify({ type: 'connected', clientId, devices: getConnectedDevices() }));

      ws.on('message', async (raw) => {
        meta.lastSeenAt = new Date().toISOString();
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(raw.toString('utf-8')) as Record<string, unknown>;
        } catch {
          return;
        }

        const type = String(msg.type || '');
        if (type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
          return;
        }

        if (type === 'device:telemetry' && msg.telemetry && typeof msg.telemetry === 'object') {
          const telemetry = {
            ...(msg.telemetry as AndroidTelemetrySnapshot),
            deviceName: String((msg.telemetry as { deviceName?: string }).deviceName || meta.deviceName),
            updatedAt: new Date().toISOString(),
          };
          const db = getStore();
          db.latestAndroidTelemetry = telemetry;
          saveStore();
          broadcastRemoteEvent('device:telemetry', { telemetry });
          return;
        }

        if (type === 'device:notification' && msg.notification && typeof msg.notification === 'object') {
          broadcastRemoteEvent('device:notification', { notification: msg.notification });
          return;
        }

        if (type === 'device:action_result' && typeof msg.requestId === 'string') {
          const entry = pendingDeviceActions.get(msg.requestId);
          if (entry) {
            clearTimeout(entry.timer);
            pendingDeviceActions.delete(msg.requestId);
            entry.resolve({
              ok: msg.ok === true,
              summary: String(msg.summary || (msg.ok ? 'Completed' : 'Failed')),
              resultData:
                msg.resultData && typeof msg.resultData === 'object'
                  ? (msg.resultData as Record<string, unknown>)
                  : undefined,
              previewImageDataUrl:
                typeof msg.previewImageDataUrl === 'string' ? msg.previewImageDataUrl : undefined,
            });
          }
          return;
        }

        if (type === 'device:action_log' && msg.record && typeof msg.record === 'object') {
          broadcastRemoteEvent('device:action_log', { record: msg.record as AndroidDeviceActionRecord });
          return;
        }

        if (type === 'remote:command' && typeof msg.text === 'string' && msg.text.trim()) {
          if (!commandHandler) return;
          try {
            const reply = await commandHandler({
              deviceName: meta.deviceName,
              text: msg.text.trim(),
              callId: typeof msg.callId === 'string' ? msg.callId : undefined,
              threadId: typeof msg.threadId === 'string' ? msg.threadId : undefined,
            });
            broadcastRemoteEvent('remote:reply', {
              userText: msg.text.trim(),
              ...reply,
            });
          } catch (err) {
            ws.send(
              JSON.stringify({
                type: 'remote:error',
                error: err instanceof Error ? err.message : 'Command execution failed.',
              }),
            );
          }
        }
      });

      ws.on('close', () => {
        clients.delete(clientId);
        broadcastRemoteEvent('devices:updated', { devices: getConnectedDevices() });
      });
    });
  });
}
