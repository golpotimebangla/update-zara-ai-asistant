import crypto from 'crypto';
import type http from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import { getStore, makeId, saveStore } from '../store.js';
import { signRemoteToken, verifyRemoteToken } from './remoteAuth.js';
import { isCapacitorOrigin } from '../security.js';
import type {
  AndroidDeviceActionType,
  AndroidTelemetrySnapshot,
  ConnectedRemoteDevice,
  PublicRelayStatus,
} from '../../src/types.js';

// ============================================================================
// 1. Public Relay Broker (Runs on Public ZARA Server at /ws/relay)
// ============================================================================

interface RelayPhoneClient {
  id: string;
  deviceName: string;
  ws: WebSocket;
  connectedAt: string;
  lastSeenAt: string;
}

interface RelayRoom {
  roomId: string;
  hostKeyHash: string;
  hostDeviceName: string;
  hostWs: WebSocket | null;
  phones: Map<string, RelayPhoneClient>;
  revokedPhoneIds: Set<string>;
  createdAt: number;
}

interface RelayPairCodeEntry {
  code: string;
  roomId: string;
  expiresAt: number;
}

const relayRooms = new Map<string, RelayRoom>();
const relayPairCodes = new Map<string, RelayPairCodeEntry>();

function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function getRelayRoomDevices(room: RelayRoom): ConnectedRemoteDevice[] {
  const list: ConnectedRemoteDevice[] = [];
  if (room.hostWs && room.hostWs.readyState === WebSocket.OPEN) {
    list.push({
      id: `relay-host-${room.roomId}`,
      deviceName: room.hostDeviceName,
      role: 'host',
      channel: 'cloud_relay',
      connectedAt: new Date(room.createdAt).toISOString(),
      lastSeenAt: new Date().toISOString(),
    });
  }
  for (const phone of room.phones.values()) {
    list.push({
      id: phone.id,
      deviceName: phone.deviceName,
      role: 'android',
      channel: 'cloud_relay',
      connectedAt: phone.connectedAt,
      lastSeenAt: phone.lastSeenAt,
    });
  }
  return list;
}

function broadcastRoomRoster(room: RelayRoom): void {
  const devices = getRelayRoomDevices(room);
  const frame = JSON.stringify({ type: 'devices:updated', devices });
  if (room.hostWs && room.hostWs.readyState === WebSocket.OPEN) {
    room.hostWs.send(frame);
  }
  for (const phone of room.phones.values()) {
    if (phone.ws.readyState === WebSocket.OPEN) {
      phone.ws.send(frame);
    }
  }
}

function mintRelayBrokerPairCode(roomId: string): { code: string; expiresAt: string } {
  const now = Date.now();
  for (const [k, v] of relayPairCodes.entries()) {
    if (v.expiresAt < now || v.roomId === roomId) {
      relayPairCodes.delete(k);
    }
  }
  const code = String(crypto.randomInt(100000, 999999));
  const expiresAt = now + 10 * 60 * 1000;
  relayPairCodes.set(code, { code, roomId, expiresAt });
  return { code, expiresAt: new Date(expiresAt).toISOString() };
}

export function consumeRelayPairingCode(
  rawCode: string,
  deviceName = 'Android Phone',
): { ok: true; token: string; roomId: string; deviceId: string; hostName: string } | { ok: false; error: string } {
  const code = String(rawCode || '').replace(/\D/g, '').trim();
  const entry = relayPairCodes.get(code);
  if (!entry) {
    return { ok: false, error: 'Invalid or expired relay pairing code.' };
  }
  relayPairCodes.delete(code);
  if (entry.expiresAt < Date.now()) {
    return { ok: false, error: 'Relay pairing code has expired.' };
  }
  const room = relayRooms.get(entry.roomId);
  if (!room || !room.hostWs || room.hostWs.readyState !== WebSocket.OPEN) {
    return { ok: false, error: 'Host PC is not currently connected to the public relay.' };
  }

  const cleanName = String(deviceName || 'Android Phone').trim().slice(0, 60) || 'Android Phone';
  const deviceId = makeId('rdev');
  const token = signRemoteToken('android', `relay:${room.roomId}:${deviceId}`, cleanName);

  // Notify host PC so it records the paired device in its local registry
  room.hostWs.send(
    JSON.stringify({
      type: 'relay:phone_paired',
      deviceId,
      deviceName: cleanName,
      pairedAt: new Date().toISOString(),
    }),
  );

  return {
    ok: true,
    token,
    roomId: room.roomId,
    deviceId,
    hostName: room.hostDeviceName,
  };
}

export function getRelayServerRoomSummary(roomId?: string): {
  activeRooms: number;
  roomOnline: boolean;
  connectedPhones: number;
} {
  let activeRooms = 0;
  for (const room of relayRooms.values()) {
    if (room.hostWs && room.hostWs.readyState === WebSocket.OPEN) {
      activeRooms += 1;
    }
  }
  if (!roomId) {
    return { activeRooms, roomOnline: false, connectedPhones: 0 };
  }
  const target = relayRooms.get(roomId);
  return {
    activeRooms,
    roomOnline: Boolean(target?.hostWs && target.hostWs.readyState === WebSocket.OPEN),
    connectedPhones: target?.phones.size ?? 0,
  };
}

function isSameOriginOrNativeRelayUpgrade(req: http.IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  if (isCapacitorOrigin(origin)) return true;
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

export function attachPublicRelayWebSocketServer(httpServer: http.Server): void {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname !== '/ws/relay') {
      return;
    }

    const role = url.searchParams.get('role') === 'android' ? 'android' : 'host';
    const roomId = (url.searchParams.get('roomId') || '').trim().slice(0, 64);
    if (!roomId) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    if (role === 'host') {
      const hostSecret = (url.searchParams.get('hostSecret') || '').trim();
      if (hostSecret.length < 16) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }
      const keyHash = sha256Hex(hostSecret);
      const existing = relayRooms.get(roomId);
      if (existing && existing.hostKeyHash !== keyHash) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }

      wss.handleUpgrade(req, socket, head, (ws) => {
        const hostName = (url.searchParams.get('deviceName') || 'ZARA Host PC').slice(0, 60);
        const room: RelayRoom = existing || {
          roomId,
          hostKeyHash: keyHash,
          hostDeviceName: hostName,
          hostWs: null,
          phones: new Map(),
          revokedPhoneIds: new Set(),
          createdAt: Date.now(),
        };
        room.hostDeviceName = hostName;
        if (room.hostWs && room.hostWs !== ws && room.hostWs.readyState === WebSocket.OPEN) {
          try {
            room.hostWs.close(4001, 'Replaced by newer host connection');
          } catch {
            // ignore
          }
        }
        room.hostWs = ws;
        relayRooms.set(roomId, room);

        const initialPair = mintRelayBrokerPairCode(roomId);
        ws.send(
          JSON.stringify({
            type: 'relay:ready',
            roomId,
            pairingCode: initialPair.code,
            pairingExpiresAt: initialPair.expiresAt,
            connectedPhones: room.phones.size,
          }),
        );
        broadcastRoomRoster(room);

        ws.on('message', (raw) => {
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
          if (type === 'relay:mint_pair') {
            const pair = mintRelayBrokerPairCode(roomId);
            ws.send(
              JSON.stringify({
                type: 'relay:pair_code',
                roomId,
                pairingCode: pair.code,
                pairingExpiresAt: pair.expiresAt,
              }),
            );
            return;
          }
          if (type === 'relay:revoke_device' && typeof msg.deviceId === 'string') {
            const targetId = msg.deviceId.trim();
            if (targetId) {
              room.revokedPhoneIds.add(targetId);
              const targetClient = room.phones.get(targetId);
              if (targetClient) {
                try {
                  targetClient.ws.close(1008, 'Device revoked by host');
                } catch {
                  // ignore
                }
                room.phones.delete(targetId);
                broadcastRoomRoster(room);
              }
            }
            return;
          }
          // Forward host payloads to target phone (or all phones in room)
          const targetPhoneId = typeof msg._targetPhoneId === 'string' ? msg._targetPhoneId : '';
          const payload = JSON.stringify(msg);
          for (const phone of room.phones.values()) {
            if (targetPhoneId && phone.id !== targetPhoneId) continue;
            if (phone.ws.readyState === WebSocket.OPEN) {
              phone.ws.send(payload);
            }
          }
        });

        ws.on('close', () => {
          if (room.hostWs === ws) {
            room.hostWs = null;
          }
          broadcastRoomRoster(room);
        });
      });
      return;
    }

    // Android / Remote Phone Client joining Relay Room
    if (!isSameOriginOrNativeRelayUpgrade(req)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    const token = (url.searchParams.get('token') || '').trim();
    const claims = token ? verifyRemoteToken(token) : null;
    if (!claims || !claims.sub.startsWith(`relay:${roomId}:`)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    const room = relayRooms.get(roomId);
    if (!room) {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }

    const phoneId = claims.sub.split(':')[2] || makeId('rdev');
    if (room.revokedPhoneIds.has(phoneId)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      const deviceName = (url.searchParams.get('device') || claims.deviceName || 'Android Phone').slice(0, 60);
      const now = new Date().toISOString();
      const client: RelayPhoneClient = {
        id: phoneId,
        deviceName,
        ws,
        connectedAt: now,
        lastSeenAt: now,
      };
      room.phones.set(phoneId, client);
      broadcastRoomRoster(room);

      ws.send(
        JSON.stringify({
          type: 'connected',
          clientId: phoneId,
          devices: getRelayRoomDevices(room),
        }),
      );

      ws.on('message', (raw) => {
        client.lastSeenAt = new Date().toISOString();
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
        if (room.hostWs && room.hostWs.readyState === WebSocket.OPEN) {
          room.hostWs.send(
            JSON.stringify({
              ...msg,
              _fromPhoneId: client.id,
              _fromDeviceName: client.deviceName,
            }),
          );
        } else {
          ws.send(
            JSON.stringify({
              type: 'remote:error',
              error: 'Host PC is temporarily offline from the public relay.',
            }),
          );
        }
      });

      ws.on('close', () => {
        room.phones.delete(phoneId);
        broadcastRoomRoster(room);
      });
    });
  });
}

// ============================================================================
// 2. Host Relay Connector (Runs inside PC .exe to bridge to Public Server)
// ============================================================================

export type RelayHostCommandHandler = (input: {
  deviceName: string;
  text: string;
  callId?: string;
  threadId?: string;
}) => Promise<Record<string, unknown>>;

let hostRelayWs: WebSocket | null = null;
let hostRelayReconnectTimer: NodeJS.Timeout | null = null;
let hostRelayHeartbeat: NodeJS.Timeout | null = null;
let hostRelayStopped = true;
let hostCommandHandler: RelayHostCommandHandler | null = null;
let hostRelayPhones: ConnectedRemoteDevice[] = [];
let hostRelayState: PublicRelayStatus = {
  mode: 'off',
  relayServerUrl: '',
  connected: false,
  connectedPhones: 0,
};
let hostRelayListener: ((next: PublicRelayStatus) => void) | null = null;

interface PendingRelayAction {
  resolve: (result: {
    ok: boolean;
    summary: string;
    resultData?: Record<string, unknown>;
    previewImageDataUrl?: string;
  }) => void;
  timer: NodeJS.Timeout;
}
const pendingRelayActions = new Map<string, PendingRelayAction>();

export function setRelayHostCommandHandler(handler: RelayHostCommandHandler): void {
  hostCommandHandler = handler;
}

export function setPublicRelayListener(cb: (next: PublicRelayStatus) => void): void {
  hostRelayListener = cb;
}

function updateHostRelayState(patch: Partial<PublicRelayStatus>): PublicRelayStatus {
  hostRelayState = { ...hostRelayState, ...patch };
  hostRelayListener?.({ ...hostRelayState });
  return { ...hostRelayState };
}

export function getPublicRelayStatus(): PublicRelayStatus {
  return { ...hostRelayState };
}

export function getRelayConnectedPhones(): ConnectedRemoteDevice[] {
  return [...hostRelayPhones];
}

export function broadcastEventToRelay(event: string, data: Record<string, unknown>): void {
  if (hostRelayWs && hostRelayWs.readyState === WebSocket.OPEN) {
    hostRelayWs.send(JSON.stringify({ type: event, ...data }));
  }
}

export function requestFreshRelayPairingCode(): Promise<{
  code: string;
  roomId: string;
  expiresAt: string;
} | null> {
  return new Promise((resolve) => {
    if (!hostRelayWs || hostRelayWs.readyState !== WebSocket.OPEN || !hostRelayState.roomId) {
      resolve(null);
      return;
    }
    const timer = setTimeout(() => resolve(null), 5000);
    const onMsg = (raw: WebSocket.RawData) => {
      try {
        const msg = JSON.parse(raw.toString('utf-8')) as Record<string, unknown>;
        if (msg.type === 'relay:pair_code' && typeof msg.pairingCode === 'string') {
          clearTimeout(timer);
          hostRelayWs?.off('message', onMsg);
          updateHostRelayState({
            pairingCode: msg.pairingCode,
            pairingExpiresAt: typeof msg.pairingExpiresAt === 'string' ? msg.pairingExpiresAt : undefined,
          });
          resolve({
            code: msg.pairingCode,
            roomId: String(msg.roomId || hostRelayState.roomId),
            expiresAt: String(msg.pairingExpiresAt || ''),
          });
        }
      } catch {
        // ignore
      }
    };
    hostRelayWs.on('message', onMsg);
    hostRelayWs.send(JSON.stringify({ type: 'relay:mint_pair' }));
  });
}

export function dispatchDeviceActionViaRelay(opts: {
  action: AndroidDeviceActionType;
  params: Record<string, unknown>;
}): Promise<{
  ok: boolean;
  summary: string;
  resultData?: Record<string, unknown>;
  previewImageDataUrl?: string;
} | null> {
  if (!hostRelayWs || hostRelayWs.readyState !== WebSocket.OPEN || hostRelayPhones.length === 0) {
    return Promise.resolve(null);
  }
  const requestId = makeId('rlyact');
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingRelayActions.delete(requestId);
      resolve({
        ok: false,
        summary: `Android device action "${opts.action}" over public relay timed out.`,
      });
    }, 15_000);

    pendingRelayActions.set(requestId, { resolve, timer });
    hostRelayWs!.send(
      JSON.stringify({
        type: 'device:action',
        requestId,
        action: opts.action,
        params: opts.params,
      }),
    );
  });
}

export function notifyRelayDeviceRevoked(deviceId: string): void {
  if (hostRelayWs && hostRelayWs.readyState === WebSocket.OPEN && deviceId) {
    hostRelayWs.send(JSON.stringify({ type: 'relay:revoke_device', deviceId }));
  }
}

function isDisallowedPrivateOrLocalHost(host: string): boolean {
  const h = host.toLowerCase();
  if (
    h === '127.0.0.1' ||
    h === 'localhost' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h === '[::1]' ||
    h.endsWith('.local')
  ) {
    return true;
  }
  if (/^10\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h)) return true;
  const m = /^172\.(\d+)\./.exec(h);
  if (m) {
    const second = Number(m[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

export function normalizeRelayServerUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (isDisallowedPrivateOrLocalHost(parsed.hostname)) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function startHostRelayClient(rawServerUrl?: string): PublicRelayStatus {
  const db = getStore();
  const targetOrigin = normalizeRelayServerUrl(
    rawServerUrl ?? db.remoteAccess.publicRelayUrl ?? '',
  );
  if (!targetOrigin) {
    return updateHostRelayState({
      mode: 'off',
      relayServerUrl: '',
      connected: false,
      error: 'Provide a valid public HTTPS ZARA Server URL (not localhost).',
    });
  }

  if (!db.remoteAccess.relayRoomId) {
    db.remoteAccess.relayRoomId = makeId('room');
  }
  if (!db.remoteAccess.relayHostSecret) {
    db.remoteAccess.relayHostSecret = crypto.randomBytes(24).toString('hex');
  }
  db.remoteAccess.publicRelayUrl = targetOrigin;
  saveStore();

  stopHostRelayClient(false);
  hostRelayStopped = false;

  const roomId = db.remoteAccess.relayRoomId;
  const hostSecret = db.remoteAccess.relayHostSecret;

  const connect = () => {
    if (hostRelayStopped) return;
    const parsed = new URL(targetOrigin);
    const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    const qs = new URLSearchParams({
      role: 'host',
      roomId,
      hostSecret,
      deviceName: `${db.settings.userName || 'Host'} PC`,
    });

    updateHostRelayState({
      mode: 'host_connected',
      relayServerUrl: targetOrigin,
      roomId,
      connected: false,
      error: undefined,
    });

    const ws = new WebSocket(`${wsProto}//${parsed.host}/ws/relay?${qs.toString()}`);
    hostRelayWs = ws;

    ws.on('open', () => {
      updateHostRelayState({
        mode: 'host_connected',
        relayServerUrl: targetOrigin,
        roomId,
        connected: true,
        error: undefined,
      });
      hostRelayHeartbeat = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping' }));
        }
      }, 25_000);
    });

    ws.on('message', async (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString('utf-8')) as Record<string, unknown>;
      } catch {
        return;
      }
      const type = String(msg.type || '');
      if (type === 'relay:ready' || type === 'relay:pair_code') {
        updateHostRelayState({
          pairingCode: typeof msg.pairingCode === 'string' ? msg.pairingCode : hostRelayState.pairingCode,
          pairingExpiresAt:
            typeof msg.pairingExpiresAt === 'string'
              ? msg.pairingExpiresAt
              : hostRelayState.pairingExpiresAt,
          connectedPhones:
            typeof msg.connectedPhones === 'number'
              ? msg.connectedPhones
              : hostRelayState.connectedPhones,
        });
        return;
      }
      if (type === 'devices:updated' && Array.isArray(msg.devices)) {
        const list = (msg.devices as ConnectedRemoteDevice[]).filter((d) => d.role === 'android');
        hostRelayPhones = list;
        updateHostRelayState({ connectedPhones: list.length });
        return;
      }
      if (type === 'relay:phone_paired' && typeof msg.deviceId === 'string') {
        const store = getStore();
        if (!Array.isArray(store.remoteAccess.pairedDevices)) {
          store.remoteAccess.pairedDevices = [];
        }
        const now = typeof msg.pairedAt === 'string' ? msg.pairedAt : new Date().toISOString();
        store.remoteAccess.pairedDevices.unshift({
          id: msg.deviceId,
          deviceName: String(msg.deviceName || 'Android Phone').slice(0, 60),
          role: 'android',
          channel: 'cloud_relay',
          pairedAt: now,
          lastSeenAt: now,
          revoked: false,
        });
        store.remoteAccess.pairedDevices = store.remoteAccess.pairedDevices.slice(0, 25);
        saveStore();
        return;
      }
      if (type === 'device:telemetry' && msg.telemetry && typeof msg.telemetry === 'object') {
        const store = getStore();
        store.latestAndroidTelemetry = {
          ...(msg.telemetry as AndroidTelemetrySnapshot),
          updatedAt: new Date().toISOString(),
        };
        saveStore();
        return;
      }
      if (type === 'device:action_result' && typeof msg.requestId === 'string') {
        const pending = pendingRelayActions.get(msg.requestId);
        if (pending) {
          clearTimeout(pending.timer);
          pendingRelayActions.delete(msg.requestId);
          pending.resolve({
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
      if (type === 'remote:command' && typeof msg.text === 'string' && msg.text.trim()) {
        if (!hostCommandHandler) return;
        const fromDevice = String(msg._fromDeviceName || 'Public Android Phone');
        const fromPhoneId = typeof msg._fromPhoneId === 'string' ? msg._fromPhoneId : undefined;
        try {
          const reply = await hostCommandHandler({
            deviceName: fromDevice,
            text: msg.text.trim(),
            callId: typeof msg.callId === 'string' ? msg.callId : undefined,
            threadId: typeof msg.threadId === 'string' ? msg.threadId : undefined,
          });
          ws.send(
            JSON.stringify({
              type: 'remote:reply',
              userText: msg.text.trim(),
              _targetPhoneId: fromPhoneId,
              ...reply,
            }),
          );
        } catch (err) {
          ws.send(
            JSON.stringify({
              type: 'remote:error',
              _targetPhoneId: fromPhoneId,
              error: err instanceof Error ? err.message : 'Relay command execution failed.',
            }),
          );
        }
      }
    });

    ws.on('close', () => {
      if (hostRelayHeartbeat) {
        clearInterval(hostRelayHeartbeat);
        hostRelayHeartbeat = null;
      }
      if (hostRelayWs === ws) {
        hostRelayWs = null;
      }
      hostRelayPhones = [];
      updateHostRelayState({
        connected: false,
        connectedPhones: 0,
        error: hostRelayStopped ? undefined : 'Reconnecting to public cloud relay...',
      });
      if (!hostRelayStopped) {
        hostRelayReconnectTimer = setTimeout(connect, 5000);
      }
    });

    ws.on('error', (err) => {
      updateHostRelayState({
        connected: false,
        error: err instanceof Error ? err.message : 'Public relay connection error.',
      });
    });
  };

  connect();
  return getPublicRelayStatus();
}

export function stopHostRelayClient(clearSavedUrl = false): PublicRelayStatus {
  hostRelayStopped = true;
  if (hostRelayReconnectTimer) {
    clearTimeout(hostRelayReconnectTimer);
    hostRelayReconnectTimer = null;
  }
  if (hostRelayHeartbeat) {
    clearInterval(hostRelayHeartbeat);
    hostRelayHeartbeat = null;
  }
  if (hostRelayWs) {
    try {
      hostRelayWs.close();
    } catch {
      // ignore
    }
    hostRelayWs = null;
  }
  hostRelayPhones = [];
  if (clearSavedUrl) {
    const db = getStore();
    db.remoteAccess.publicRelayUrl = '';
    saveStore();
  }
  return updateHostRelayState({
    mode: 'off',
    relayServerUrl: clearSavedUrl ? '' : getStore().remoteAccess.publicRelayUrl || '',
    connected: false,
    connectedPhones: 0,
    pairingCode: undefined,
    pairingExpiresAt: undefined,
    error: undefined,
  });
}
