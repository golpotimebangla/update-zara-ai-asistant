import { useState } from 'react';
import {
  BatteryCharging,
  Bell,
  Camera,
  Copy,
  KeyRound,
  Lock,
  MapPin,
  PhoneCall,
  PhoneOff,
  Send,
  ShieldCheck,
  Smartphone,
  Unlock,
  Wifi,
} from 'lucide-react';
import { authFetch, saveSession } from '../security/session';
import type { AndroidCapabilitiesState } from '../hooks/useAndroidBridge';
import type { AndroidNotificationItem, RemoteReplyPayload } from '../hooks/useRemoteSocket';
import type {
  AndroidDeviceActionRecord,
  AndroidDeviceActionType,
  ConnectedRemoteDevice,
  LanguageMode,
  RemoteAccessStatus,
  VoiceName,
  WhatsAppCallRecord,
} from '../types';

interface RemoteAccessHubProps {
  remoteStatus: RemoteAccessStatus;
  callLogs: WhatsAppCallRecord[];
  deviceActionLogs: AndroidDeviceActionRecord[];
  androidNotifications: AndroidNotificationItem[];
  androidCapabilities: AndroidCapabilitiesState;
  requestingPermissions: boolean;
  remoteToken: string | null;
  remoteRole: 'host' | 'android';
  wsConnected: boolean;
  devices: ConnectedRemoteDevice[];
  activeCall: WhatsAppCallRecord | null;
  lastRemoteReply: RemoteReplyPayload | null;
  defaultVoice: VoiceName;
  languageMode: LanguageMode;
  autoListen: boolean;
  initialAndroidMode: boolean;
  onSetRemoteSession: (
    token: string,
    role: 'host' | 'android',
    status: RemoteAccessStatus,
  ) => void;
  onClearRemoteSession: () => void;
  onUpdateStatus: (
    status: RemoteAccessStatus,
    nextLogs?: WhatsAppCallRecord[],
    nextDeviceLogs?: AndroidDeviceActionRecord[],
  ) => void;
  onRequestAllAndroidPermissions: () => Promise<void>;
  onOpenNativeAccessibilitySettings: () => void;
  onOpenNativeNotificationSettings: () => void;
  onAcceptCall: (call: WhatsAppCallRecord) => Promise<void>;
  onEndCall: (callId?: string) => Promise<void>;
  onSendWsCommand: (text: string, callId?: string) => boolean;
  onSyncRemoteResult: (res: RemoteReplyPayload & { callLogs?: WhatsAppCallRecord[] }) => void;
  onNotify: (msg: string) => void;
}

export default function RemoteAccessHub({
  remoteStatus,
  callLogs,
  deviceActionLogs,
  androidNotifications,
  androidCapabilities,
  requestingPermissions,
  remoteToken,
  remoteRole,
  wsConnected,
  devices,
  activeCall,
  lastRemoteReply,
  initialAndroidMode,
  onSetRemoteSession,
  onClearRemoteSession,
  onUpdateStatus,
  onRequestAllAndroidPermissions,
  onOpenNativeAccessibilitySettings,
  onOpenNativeNotificationSettings,
  onEndCall,
  onSendWsCommand,
  onSyncRemoteResult,
  onNotify,
}: RemoteAccessHubProps) {
  const [passcodeInput, setPasscodeInput] = useState('');
  const [pairingInfo, setPairingInfo] = useState<{ code: string; expiresAt: string } | null>(null);
  const [phoneInput, setPhoneInput] = useState(remoteStatus.defaultPhoneNumber || '');
  const [commandInput, setCommandInput] = useState('');
  const [busyAction, setBusyAction] = useState('');

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passcodeInput.trim()) return;
    setBusyAction('auth');
    try {
      const endpoint = remoteStatus.requiresClaim ? '/api/remote/claim' : '/api/remote/auth';
      const res = await authFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          passcode: passcodeInput.trim(),
          role: initialAndroidMode ? 'android' : 'host',
        }),
      });
      const data = (await res.json()) as {
        token?: string;
        role?: 'host' | 'android';
        remoteStatus?: RemoteAccessStatus;
        error?: string;
      };
      if (!res.ok || !data.token || !data.remoteStatus) {
        throw new Error(data.error || 'Authentication failed');
      }
      saveSession({ token: data.token, role: data.role || 'host' });
      onSetRemoteSession(data.token, data.role || 'host', data.remoteStatus);
      setPasscodeInput('');
      onNotify('Remote session unlocked.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unlock failed');
    } finally {
      setBusyAction('');
    }
  };

  const handleGeneratePairing = async () => {
    setBusyAction('pair');
    try {
      const res = await authFetch('/api/remote/pairing-code', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(remoteToken ? { Authorization: `Bearer ${remoteToken}` } : {}),
        },
        body: JSON.stringify({ label: 'Android Companion' }),
      });
      const data = (await res.json()) as { code?: string; expiresAt?: string; error?: string };
      if (!res.ok || !data.code) throw new Error(data.error || 'Could not create pairing code');
      setPairingInfo({ code: data.code, expiresAt: data.expiresAt || '' });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Pairing code failed');
    } finally {
      setBusyAction('');
    }
  };

  const saveRemoteConfig = async (patch: Record<string, unknown>) => {
    try {
      const res = await authFetch('/api/remote/config', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(remoteToken ? { Authorization: `Bearer ${remoteToken}` } : {}),
        },
        body: JSON.stringify(patch),
      });
      const data = (await res.json()) as { remoteStatus?: RemoteAccessStatus; error?: string };
      if (!res.ok || !data.remoteStatus) throw new Error(data.error || 'Config update failed');
      onUpdateStatus(data.remoteStatus);
      onNotify('Remote settings updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update remote config');
    }
  };

  const triggerDeviceAction = async (action: AndroidDeviceActionType) => {
    setBusyAction(action);
    try {
      const res = await authFetch('/api/remote/device-action', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(remoteToken ? { Authorization: `Bearer ${remoteToken}` } : {}),
        },
        body: JSON.stringify({ action, params: {} }),
      });
      const data = (await res.json()) as {
        record?: AndroidDeviceActionRecord;
        remoteStatus?: RemoteAccessStatus;
        deviceActionLogs?: AndroidDeviceActionRecord[];
        error?: string;
      };
      if (!res.ok || !data.record) throw new Error(data.error || 'Device action failed');
      if (data.remoteStatus) onUpdateStatus(data.remoteStatus, undefined, data.deviceActionLogs);
      onNotify(data.record.summary);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusyAction('');
    }
  };

  const startQuickCall = async () => {
    setBusyAction('call');
    try {
      const res = await authFetch('/api/whatsapp/call', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(remoteToken ? { Authorization: `Bearer ${remoteToken}` } : {}),
        },
        body: JSON.stringify({
          toPhone: phoneInput.trim() || remoteStatus.defaultPhoneNumber,
          reason: 'Remote Hub Voice Call',
          spokenPrompt: 'স্বাগতম! আমি জারা। বলুন এখন কী কাজ করতে হবে?',
        }),
      });
      const data = (await res.json()) as {
        remoteStatus?: RemoteAccessStatus;
        callLogs?: WhatsAppCallRecord[];
        metaApiNote?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Could not initiate call');
      if (data.remoteStatus) onUpdateStatus(data.remoteStatus, data.callLogs);
      onNotify(data.metaApiNote || 'ZARA voice call started.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Call failed');
    } finally {
      setBusyAction('');
    }
  };

  const sendCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = commandInput.trim();
    if (!text) return;
    setCommandInput('');
    if (wsConnected && onSendWsCommand(text, activeCall?.id)) {
      return;
    }
    try {
      const res = await authFetch('/api/remote/command', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(remoteToken ? { Authorization: `Bearer ${remoteToken}` } : {}),
        },
        body: JSON.stringify({ content: text, callId: activeCall?.id }),
      });
      const data = (await res.json()) as RemoteReplyPayload & {
        callLogs?: WhatsAppCallRecord[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Command failed');
      onSyncRemoteResult(data);
      if (data.replyText) onNotify(data.replyText.slice(0, 120));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Remote command failed');
    }
  };

  const pairingUrl = pairingInfo
    ? `${window.location.origin}/?remote=1&pair=${pairingInfo.code}`
    : '';

  return (
    <div className="mx-auto max-w-[1150px] px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
            Android Remote &amp; WhatsApp Calling Hub
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Pair your Android phone, run live device actions, and manage proactive ZARA calls.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-medium ${
              wsConnected
                ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-200 text-slate-500 dark:border-white/10 dark:text-slate-400'
            }`}
          >
            <Wifi className="h-3.5 w-3.5" />
            <span>{wsConnected ? `Bridge Live (${devices.length})` : 'Bridge Reconnecting'}</span>
          </span>

          {remoteToken && (
            <button
              type="button"
              onClick={onClearRemoteSession}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/5"
            >
              <Lock className="h-3.5 w-3.5" />
              <span>Lock ({remoteRole})</span>
            </button>
          )}
        </div>
      </div>

      {/* Active Call Banner */}
      {activeCall && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-400/40 bg-teal-500/15 p-4 text-sm text-teal-950 dark:text-teal-100">
          <div>
            <p className="font-semibold">Live ZARA Call Active — {activeCall.reason}</p>
            <p className="text-xs opacity-80">{activeCall.targetPhone}</p>
          </div>
          <button
            type="button"
            onClick={() => void onEndCall(activeCall.id)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500"
          >
            <PhoneOff className="h-3.5 w-3.5" />
            <span>End Call</span>
          </button>
        </div>
      )}

      {/* Session Auth / Pairing */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#10141F]">
          <h2 className="flex items-center gap-2 font-display text-base font-semibold text-slate-900 dark:text-white">
            <KeyRound className="h-4 w-4 text-cyan-500" />
            <span>Session Unlock &amp; Android Pairing</span>
          </h2>

          {!remoteToken ? (
            <form onSubmit={handleUnlock} className="mt-4 flex flex-wrap gap-2">
              <input
                type="password"
                value={passcodeInput}
                onChange={(e) => setPasscodeInput(e.target.value)}
                placeholder={
                  remoteStatus.requiresClaim ? 'Claim owner passcode (4+ chars)' : 'Enter remote passcode'
                }
                className="min-w-[200px] flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-cyan-400 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
              />
              <button
                type="submit"
                disabled={busyAction === 'auth' || !passcodeInput.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-45"
              >
                <Unlock className="h-3.5 w-3.5" />
                <span>{remoteStatus.requiresClaim ? 'Set & Unlock' : 'Unlock'}</span>
              </button>
            </form>
          ) : (
            <div className="mt-4 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busyAction === 'pair'}
                  onClick={() => void handleGeneratePairing()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-cyan-500"
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  <span>Generate 6-Digit Pairing Code</span>
                </button>
              </div>

              {pairingInfo && (
                <div className="rounded-xl border border-cyan-400/30 bg-cyan-500/10 p-3 text-xs">
                  <p className="font-mono text-base font-bold tracking-widest text-cyan-700 dark:text-cyan-300">
                    {pairingInfo.code}
                  </p>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <span className="truncate text-[11px] text-slate-600 dark:text-slate-300">
                      {pairingUrl}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(pairingUrl);
                        onNotify('Pairing URL copied.');
                      }}
                      className="inline-flex shrink-0 items-center gap-1 text-cyan-600 hover:underline dark:text-cyan-300"
                    >
                      <Copy className="h-3 w-3" />
                      <span>Copy</span>
                    </button>
                  </div>
                </div>
              )}

              {initialAndroidMode && (
                <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-200/70 dark:border-white/10">
                  <button
                    type="button"
                    disabled={requestingPermissions}
                    onClick={() => void onRequestAllAndroidPermissions()}
                    className="rounded-lg border border-cyan-400/35 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-700 dark:text-cyan-300"
                  >
                    Grant Camera, Mic &amp; GPS ({androidCapabilities.location})
                  </button>
                  <button
                    type="button"
                    onClick={onOpenNativeAccessibilitySettings}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-600 dark:border-white/10 dark:text-slate-300"
                  >
                    Accessibility
                  </button>
                  <button
                    type="button"
                    onClick={onOpenNativeNotificationSettings}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-600 dark:border-white/10 dark:text-slate-300"
                  >
                    Notifications
                  </button>
                </div>
              )}
            </div>
          )}
        </section>

        {/* WhatsApp Phone & Quick Call */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#10141F]">
          <h2 className="flex items-center gap-2 font-display text-base font-semibold text-slate-900 dark:text-white">
            <PhoneCall className="h-4 w-4 text-teal-500" />
            <span>WhatsApp &amp; Proactive Voice Calls</span>
          </h2>
          <div className="mt-4 flex flex-wrap gap-2">
            <input
              type="tel"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              placeholder="+88017XXXXXXXX"
              className="min-w-[180px] flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-cyan-400 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
            />
            <button
              type="button"
              onClick={() => void saveRemoteConfig({ defaultPhoneNumber: phoneInput.trim() })}
              className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-200"
            >
              Save Number
            </button>
            <button
              type="button"
              disabled={busyAction === 'call'}
              onClick={() => void startQuickCall()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-500"
            >
              <PhoneCall className="h-3.5 w-3.5" />
              <span>Call Now</span>
            </button>
          </div>

          <div className="mt-4 flex flex-wrap gap-4 text-xs text-slate-600 dark:text-slate-300">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={remoteStatus.devicePermissions.deviceControlEnabled}
                onChange={(e) =>
                  void saveRemoteConfig({
                    devicePermissions: { deviceControlEnabled: e.target.checked },
                  })
                }
                className="rounded border-slate-300 text-cyan-500"
              />
              <span>Android Kill Switch Enabled</span>
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={remoteStatus.allowCallTaskExecution}
                onChange={(e) =>
                  void saveRemoteConfig({ allowCallTaskExecution: e.target.checked })
                }
                className="rounded border-slate-300 text-cyan-500"
              />
              <span>Allow Tool Execution on Calls</span>
            </label>
          </div>
        </section>
      </div>

      {/* Remote Device Actions + Direct Command */}
      <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#10141F]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 font-display text-base font-semibold text-slate-900 dark:text-white">
            <ShieldCheck className="h-4 w-4 text-cyan-500" />
            <span>Device Actions &amp; Live Command</span>
          </h2>
          {remoteStatus.latestTelemetry && (
            <span className="inline-flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              <BatteryCharging className="h-3.5 w-3.5 text-emerald-500" />
              <span>
                {remoteStatus.latestTelemetry.deviceName} ·{' '}
                {remoteStatus.latestTelemetry.batteryLevel ?? '?'}%
              </span>
            </span>
          )}
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={() => void triggerDeviceAction('get_status')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-200"
          >
            <Smartphone className="h-3.5 w-3.5 text-cyan-500" />
            <span>Status</span>
          </button>
          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={() => void triggerDeviceAction('read_location')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-200"
          >
            <MapPin className="h-3.5 w-3.5 text-emerald-500" />
            <span>Locate Phone</span>
          </button>
          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={() => void triggerDeviceAction('capture_photo')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-200"
          >
            <Camera className="h-3.5 w-3.5 text-blue-500" />
            <span>Capture Snapshot</span>
          </button>
          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={() => void triggerDeviceAction('send_notification')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-200"
          >
            <Bell className="h-3.5 w-3.5 text-amber-500" />
            <span>Ping Notification</span>
          </button>
        </div>

        <form onSubmit={sendCommand} className="mt-4 flex items-center gap-2">
          <input
            type="text"
            value={commandInput}
            onChange={(e) => setCommandInput(e.target.value)}
            placeholder="Send remote command to ZARA (executed on host + synced across devices)..."
            className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-900 focus:border-cyan-400 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
          />
          <button
            type="submit"
            disabled={!commandInput.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-45"
          >
            <Send className="h-3.5 w-3.5" />
            <span>Execute</span>
          </button>
        </form>

        {lastRemoteReply?.replyText && (
          <div className="mt-3 rounded-xl border border-cyan-400/25 bg-cyan-500/10 p-3 text-xs text-slate-800 dark:text-cyan-100">
            <span className="font-semibold">Latest ZARA Reply: </span>
            <span>{lastRemoteReply.replyText}</span>
          </div>
        )}
      </div>

      {/* Call Logs + Action Logs */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#10141F]">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Recent Calls ({callLogs.length})
          </h3>
          <div className="mt-3 max-h-60 space-y-2 overflow-y-auto">
            {callLogs.length === 0 ? (
              <p className="text-xs text-slate-400">No call records yet.</p>
            ) : (
              callLogs.map((call) => (
                <div
                  key={call.id}
                  className="rounded-xl border border-slate-200/70 bg-slate-50 px-3 py-2 text-xs dark:border-white/10 dark:bg-[#090B10]"
                >
                  <div className="flex items-center justify-between gap-2 font-semibold text-slate-800 dark:text-white">
                    <span>{call.reason}</span>
                    <span className="font-mono text-[10px] uppercase text-cyan-500">{call.status}</span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {call.targetPhone} · {new Date(call.createdAt).toLocaleString()}
                  </p>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#10141F]">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Android Action &amp; Notification Feed ({deviceActionLogs.length + androidNotifications.length})
          </h3>
          <div className="mt-3 max-h-60 space-y-2 overflow-y-auto">
            {deviceActionLogs.length === 0 && androidNotifications.length === 0 ? (
              <p className="text-xs text-slate-400">No Android device events recorded yet.</p>
            ) : (
              <>
                {deviceActionLogs.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-xl border border-slate-200/70 bg-slate-50 px-3 py-2 text-xs dark:border-white/10 dark:bg-[#090B10]"
                  >
                    <div className="flex items-center justify-between gap-2 font-semibold text-slate-800 dark:text-white">
                      <span>{log.action}</span>
                      <span className="font-mono text-[10px] uppercase text-teal-500">{log.status}</span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{log.summary}</p>
                  </div>
                ))}
                {androidNotifications.map((n) => (
                  <div
                    key={n.id}
                    className="rounded-xl border border-slate-200/70 bg-slate-50 px-3 py-2 text-xs dark:border-white/10 dark:bg-[#090B10]"
                  >
                    <p className="font-semibold text-slate-800 dark:text-white">{n.title || n.app}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">{n.text}</p>
                  </div>
                ))}
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
