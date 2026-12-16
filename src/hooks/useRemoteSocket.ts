import { useCallback, useEffect, useRef, useState } from 'react';
import { authFetch, getApiBaseUrl, isCapacitorNative } from '../security/session';
import type {
  AndroidDeviceActionRecord,
  AndroidDeviceActionType,
  AndroidTelemetrySnapshot,
  ConnectedRemoteDevice,
  JarvisAutonomyConfig,
  JarvisLiveEvent,
  JarvisMission,
  JarvisRoutine,
  JarvisSystemTelemetry,
  RemoteAccessStatus,
  WhatsAppCallRecord,
} from '../types';

export interface AndroidNotificationItem {
  id: string;
  app?: string;
  title?: string;
  text?: string;
  receivedAt: string;
}

export interface RemoteReplyPayload {
  userText?: string;
  replyText?: string;
  callId?: string;
  actionsExecuted?: string[];
  brainUsed?: string;
  tasks?: unknown[];
  memories?: unknown[];
  settings?: unknown;
  brains?: unknown[];
  agents?: unknown[];
  remoteStatus?: unknown;
  selfUpdates?: unknown[];
}

interface UseRemoteSocketOptions {
  token: string | null;
  role: 'host' | 'android';
  relayRoomId?: string | null;
  deviceName?: string;
  onIncomingCall: (call: WhatsAppCallRecord) => void;
  onCallUpdated: (call: WhatsAppCallRecord) => void;
  onRemoteReply: (reply: RemoteReplyPayload) => void;
  onRemoteStatusUpdated?: (status: RemoteAccessStatus) => void;
  onDeviceActionRequest: (
    action: AndroidDeviceActionType,
    params: Record<string, unknown>,
  ) => Promise<{
    ok: boolean;
    summary: string;
    resultData?: Record<string, unknown>;
    previewImageDataUrl?: string;
  }>;
  onDeviceActionLog: (record: AndroidDeviceActionRecord) => void;
  onTelemetryUpdated: (telemetry: AndroidTelemetrySnapshot) => void;
  onUnauthorized: () => void;
  onJarvisEvent?: (event: JarvisLiveEvent) => void;
  onJarvisMission?: (mission: JarvisMission, missions?: JarvisMission[]) => void;
  onJarvisTelemetry?: (telemetry: JarvisSystemTelemetry) => void;
  onJarvisAutonomy?: (autonomy: JarvisAutonomyConfig) => void;
  onJarvisRoutines?: (routines: JarvisRoutine[]) => void;
  onJarvisToolLive?: (payload: {
    phase: 'start' | 'progress' | 'done';
    name: string;
    stage: string;
    detail: string;
    progressPct?: number;
    speakHint?: string;
    source?: string;
    timestamp?: string;
  }) => void;
}

export function useRemoteSocket(opts: UseRemoteSocketOptions) {
  const [connected, setConnected] = useState(false);
  const [devices, setDevices] = useState<ConnectedRemoteDevice[]>([]);
  const [incomingCall, setIncomingCall] = useState<WhatsAppCallRecord | null>(null);
  const [activeCall, setActiveCall] = useState<WhatsAppCallRecord | null>(null);
  const [lastRemoteReply, setLastRemoteReply] = useState<RemoteReplyPayload | null>(null);
  const [androidNotifications, setAndroidNotifications] = useState<AndroidNotificationItem[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const callbacksRef = useRef(opts);
  callbacksRef.current = opts;

  const sendWsFrame = useCallback((frame: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(frame));
      return true;
    }
    return false;
  }, []);

  useEffect(() => {
    let closedByCleanup = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

    const connect = () => {
      if (closedByCleanup || typeof window === 'undefined') return;
      const configuredBase = getApiBaseUrl();
      if (isCapacitorNative() && !configuredBase) {
        return;
      }

      let wsBase = '';
      if (configuredBase) {
        try {
          const parsed = new URL(configuredBase);
          const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
          wsBase = `${wsProto}//${parsed.host}`;
        } catch {
          return;
        }
      } else {
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        wsBase = `${proto}//${window.location.host}`;
      }

      const qs = new URLSearchParams({
        role: callbacksRef.current.role,
        device:
          callbacksRef.current.deviceName ||
          (callbacksRef.current.role === 'android' ? 'Android Device' : 'ZARA Web Host'),
      });
      if (callbacksRef.current.token) {
        qs.set('token', callbacksRef.current.token);
      }
      const relayRoom = opts.relayRoomId?.trim();
      let wsPath = '/ws/remote';
      if (relayRoom && callbacksRef.current.token) {
        wsPath = '/ws/relay';
        qs.set('roomId', relayRoom);
      }

      const ws = new WebSocket(`${wsBase}${wsPath}?${qs.toString()}`);
      wsRef.current = ws;

      ws.onopen = () => {
        setConnected(true);
        heartbeatTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25_000);
      };

      ws.onmessage = async (ev) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
        } catch {
          return;
        }
        const type = String(msg.type || '');

        if ((type === 'connected' || type === 'devices:updated') && Array.isArray(msg.devices)) {
          setDevices(msg.devices as ConnectedRemoteDevice[]);
        } else if (type === 'call:incoming' && msg.call) {
          const call = msg.call as WhatsAppCallRecord;
          setIncomingCall(call);
          callbacksRef.current.onIncomingCall(call);
        } else if (type === 'call:updated' && msg.call) {
          const call = msg.call as WhatsAppCallRecord;
          callbacksRef.current.onCallUpdated(call);
          if (call.status === 'completed' || call.status === 'missed' || call.status === 'failed') {
            setIncomingCall((cur) => (cur?.id === call.id ? null : cur));
            setActiveCall((cur) => (cur?.id === call.id ? null : cur));
          } else if (call.status === 'active') {
            setIncomingCall((cur) => (cur?.id === call.id ? null : cur));
            setActiveCall(call);
          }
        } else if (type === 'remote:reply') {
          const reply = msg as unknown as RemoteReplyPayload;
          setLastRemoteReply(reply);
          callbacksRef.current.onRemoteReply(reply);
        } else if (type === 'remote:status' && msg.remoteStatus) {
          callbacksRef.current.onRemoteStatusUpdated?.(msg.remoteStatus as RemoteAccessStatus);
        } else if (type === 'device:telemetry' && msg.telemetry) {
          callbacksRef.current.onTelemetryUpdated(msg.telemetry as AndroidTelemetrySnapshot);
        } else if (type === 'device:action_log' && msg.record) {
          callbacksRef.current.onDeviceActionLog(msg.record as AndroidDeviceActionRecord);
        } else if (type === 'device:notification' && msg.notification) {
          const n = msg.notification as AndroidNotificationItem;
          setAndroidNotifications((prev) => [
            { ...n, receivedAt: n.receivedAt || new Date().toISOString() },
            ...prev,
          ].slice(0, 25));
        } else if (type === 'jarvis:event' && msg.event) {
          callbacksRef.current.onJarvisEvent?.(msg.event as JarvisLiveEvent);
        } else if (type === 'jarvis:mission' && msg.mission) {
          callbacksRef.current.onJarvisMission?.(
            msg.mission as JarvisMission,
            Array.isArray(msg.missions) ? (msg.missions as JarvisMission[]) : undefined,
          );
        } else if (type === 'jarvis:telemetry' && msg.telemetry) {
          callbacksRef.current.onJarvisTelemetry?.(msg.telemetry as JarvisSystemTelemetry);
        } else if (type === 'jarvis:autonomy' && msg.autonomy) {
          callbacksRef.current.onJarvisAutonomy?.(msg.autonomy as JarvisAutonomyConfig);
        } else if (type === 'jarvis:routines' && Array.isArray(msg.routines)) {
          callbacksRef.current.onJarvisRoutines?.(msg.routines as JarvisRoutine[]);
        } else if (type === 'jarvis:tool_live') {
          callbacksRef.current.onJarvisToolLive?.(
            msg as unknown as {
              phase: 'start' | 'progress' | 'done';
              name: string;
              stage: string;
              detail: string;
              progressPct?: number;
              speakHint?: string;
              source?: string;
              timestamp?: string;
            },
          );
        } else if (type === 'device:action' && typeof msg.requestId === 'string') {
          const result = await callbacksRef.current.onDeviceActionRequest(
            msg.action as AndroidDeviceActionType,
            (msg.params as Record<string, unknown>) || {},
          );
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: 'device:action_result',
                requestId: msg.requestId,
                ...result,
              }),
            );
          }
        }
      };

      ws.onclose = (ev) => {
        setConnected(false);
        if (heartbeatTimer) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
        if (ev.code === 1008) {
          callbacksRef.current.onUnauthorized();
          return;
        }
        if (!closedByCleanup) {
          reconnectTimer = setTimeout(connect, 4000);
        }
      };
    };

    connect();
    return () => {
      closedByCleanup = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [opts.token, opts.role, opts.relayRoomId]);

  const acceptCall = useCallback(async (call: WhatsAppCallRecord) => {
    setIncomingCall(null);
    setActiveCall({ ...call, status: 'active' });
    await authFetch(`/api/whatsapp/call/${call.id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'active' }),
    }).catch(() => {});
  }, []);

  const declineCall = useCallback(async (call: WhatsAppCallRecord) => {
    setIncomingCall(null);
    await authFetch(`/api/whatsapp/call/${call.id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'missed' }),
    }).catch(() => {});
  }, []);

  const endCall = useCallback(async (callId?: string) => {
    const id = callId || activeCall?.id || incomingCall?.id;
    setActiveCall(null);
    setIncomingCall(null);
    if (!id) return;
    await authFetch(`/api/whatsapp/call/${id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'completed' }),
    }).catch(() => {});
  }, [activeCall?.id, incomingCall?.id]);

  const sendRemoteCommand = useCallback(
    (text: string, callId?: string) => {
      return sendWsFrame({ type: 'remote:command', text, callId });
    },
    [sendWsFrame],
  );

  return {
    connected,
    devices,
    incomingCall,
    activeCall,
    lastRemoteReply,
    androidNotifications,
    acceptCall,
    declineCall,
    endCall,
    sendRemoteCommand,
    sendWsFrame,
  };
}
