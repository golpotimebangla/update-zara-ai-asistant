import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  BatteryCharging,
  Bell,
  Camera,
  Cloud,
  Copy,
  Globe,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  MapPin,
  PhoneCall,
  PhoneOff,
  QrCode,
  Radio,
  Send,
  ShieldCheck,
  Smartphone,
  Trash2,
  Unlock,
  Wifi,
  WifiOff,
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
    relayRoomId?: string | null,
    deviceName?: string,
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
  const [showPasscodeBox, setShowPasscodeBox] = useState(false);
  const [pairCodeInput, setPairCodeInput] = useState('');
  const [deviceLabelInput, setDeviceLabelInput] = useState('My Android Phone');
  const [relayUrlInput, setRelayUrlInput] = useState(remoteStatus.relay?.relayServerUrl || '');
  const [pairingInfo, setPairingInfo] = useState<{
    code: string;
    expiresAt: string;
    pairingUrl?: string;
    channel?: string;
    isPublicUrl?: boolean;
  } | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [phoneInput, setPhoneInput] = useState(remoteStatus.defaultPhoneNumber || '');
  const [commandInput, setCommandInput] = useState('');
  const [busyAction, setBusyAction] = useState('');

  useEffect(() => {
    if (remoteStatus.relay?.relayServerUrl && !relayUrlInput) {
      setRelayUrlInput(remoteStatus.relay.relayServerUrl);
    }
  }, [remoteStatus.relay?.relayServerUrl, relayUrlInput]);

  useEffect(() => {
    const targetUrl = pairingInfo?.pairingUrl || '';
    if (!targetUrl) {
      setQrDataUrl('');
      return;
    }
    let cancelled = false;
    void QRCode.toDataURL(targetUrl, {
      width: 220,
      margin: 2,
      color: { dark: '#040914', light: '#FFFFFF' },
    })
      .then((dataUrl) => {
        if (!cancelled) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [pairingInfo?.pairingUrl]);

  const authHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(remoteToken ? { Authorization: `Bearer ${remoteToken}` } : {}),
  };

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
      setShowPasscodeBox(false);
      onNotify('Remote session unlocked.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unlock failed');
    } finally {
      setBusyAction('');
    }
  };

  const handlePairThisDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = pairCodeInput.replace(/\D/g, '').trim();
    if (clean.length !== 6) {
      onNotify('6-অঙ্কের বৈধ পেয়ারিং কোড দিন।');
      return;
    }
    setBusyAction('pair_this');
    try {
      const res = await authFetch('/api/remote/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pairingCode: clean,
          role: 'android',
          deviceName: deviceLabelInput.trim() || 'Android Phone',
        }),
      });
      const data = (await res.json()) as {
        token?: string;
        role?: 'host' | 'android';
        remoteStatus?: RemoteAccessStatus;
        error?: string;
      };
      if (res.ok && data.token && data.remoteStatus) {
        saveSession({
          token: data.token,
          role: data.role || 'android',
          deviceName: deviceLabelInput.trim() || 'Android Phone',
        });
        onSetRemoteSession(
          data.token,
          data.role || 'android',
          data.remoteStatus,
          null,
          deviceLabelInput.trim() || 'Android Phone',
        );
        setPairCodeInput('');
        onNotify('এই ডিভাইস সফলভাবে পেয়ার হয়েছে!');
        return;
      }

      // Fallback to Public Cloud Relay pairing if on relay server
      const relayRes = await authFetch('/api/relay/pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pairingCode: clean,
          deviceName: deviceLabelInput.trim() || 'Android Phone',
        }),
      });
      const relayData = (await relayRes.json()) as {
        token?: string;
        role?: 'android';
        relayRoomId?: string;
        error?: string;
      };
      if (!relayRes.ok || !relayData.token) {
        throw new Error(data.error || relayData.error || 'Pairing failed.');
      }
      saveSession({
        token: relayData.token,
        role: 'android',
        relayRoomId: relayData.relayRoomId,
        deviceName: deviceLabelInput.trim() || 'Android Phone',
      });
      onSetRemoteSession(
        relayData.token,
        'android',
        remoteStatus,
        relayData.relayRoomId || null,
        deviceLabelInput.trim() || 'Android Phone',
      );
      setPairCodeInput('');
      onNotify('Public Cloud Relay-এর মাধ্যমে ডিভাইস পেয়ার হয়েছে!');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Pairing failed');
    } finally {
      setBusyAction('');
    }
  };

  const handleGeneratePairing = async () => {
    setBusyAction('pair');
    try {
      const res = await authFetch('/api/remote/pairing-code', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ label: deviceLabelInput.trim() || 'Android Companion' }),
      });
      const data = (await res.json()) as {
        code?: string;
        expiresAt?: string;
        pairingUrl?: string;
        channel?: string;
        isPublicUrl?: boolean;
        remoteStatus?: RemoteAccessStatus;
        error?: string;
      };
      if (!res.ok || !data.code) throw new Error(data.error || 'Could not create pairing code');
      if (data.remoteStatus) onUpdateStatus(data.remoteStatus);
      const fallbackOrigin = window.location.origin;
      setPairingInfo({
        code: data.code,
        expiresAt: data.expiresAt || '',
        pairingUrl: data.pairingUrl || `${fallbackOrigin}/?remote=1&pair=${data.code}`,
        channel: data.channel,
        isPublicUrl: data.isPublicUrl,
      });
      if (!data.isPublicUrl) {
        onNotify('Public Tunnel বা Cloud Relay চালু করলে এই QR/লিংক মোবাইল ডেটা (4G/5G) থেকেও কাজ করবে।');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Pairing code failed');
    } finally {
      setBusyAction('');
    }
  };

  const handleStartPublicTunnel = async () => {
    setBusyAction('tunnel_start');
    try {
      const res = await authFetch('/api/remote/tunnel/start', {
        method: 'POST',
        headers: authHeaders,
      });
      const data = (await res.json()) as {
        remoteStatus?: RemoteAccessStatus;
        error?: string;
      };
      if (data.remoteStatus) onUpdateStatus(data.remoteStatus);
      if (!res.ok) throw new Error(data.error || 'Could not start public internet tunnel.');
      onNotify('Public HTTPS Tunnel চালু হয়েছে! এখন 4G/5G যেকোনো নেটওয়ার্ক থেকে পেয়ার করা যাবে।');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Public tunnel start failed');
    } finally {
      setBusyAction('');
    }
  };

  const handleStopPublicTunnel = async () => {
    setBusyAction('tunnel_stop');
    try {
      const res = await authFetch('/api/remote/tunnel/stop', {
        method: 'POST',
        headers: authHeaders,
      });
      const data = (await res.json()) as { remoteStatus?: RemoteAccessStatus };
      if (data.remoteStatus) onUpdateStatus(data.remoteStatus);
      onNotify('Public Tunnel বন্ধ করা হয়েছে।');
    } catch {
      onNotify('Could not stop public tunnel.');
    } finally {
      setBusyAction('');
    }
  };

  const handleConnectRelay = async () => {
    if (!relayUrlInput.trim()) {
      onNotify('Public ZARA Server URL দিন (যেমন https://...run.app)।');
      return;
    }
    setBusyAction('relay_connect');
    try {
      const res = await authFetch('/api/remote/relay/connect', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ serverUrl: relayUrlInput.trim() }),
      });
      const data = (await res.json()) as {
        remoteStatus?: RemoteAccessStatus;
        error?: string;
      };
      if (data.remoteStatus) onUpdateStatus(data.remoteStatus);
      if (!res.ok) throw new Error(data.error || 'Could not connect to public relay.');
      onNotify('Public Cloud Relay সংযুক্ত হয়েছে!');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Public relay connection failed');
    } finally {
      setBusyAction('');
    }
  };

  const handleDisconnectRelay = async () => {
    setBusyAction('relay_disconnect');
    try {
      const res = await authFetch('/api/remote/relay/disconnect', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ clearSavedUrl: false }),
      });
      const data = (await res.json()) as { remoteStatus?: RemoteAccessStatus };
      if (data.remoteStatus) onUpdateStatus(data.remoteStatus);
      onNotify('Public Cloud Relay বিচ্ছিন্ন করা হয়েছে।');
    } catch {
      onNotify('Failed to disconnect relay.');
    } finally {
      setBusyAction('');
    }
  };

  const handleRevokeDevice = async (deviceId: string) => {
    setBusyAction(`revoke_${deviceId}`);
    try {
      const res = await authFetch(`/api/remote/devices/${encodeURIComponent(deviceId)}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      const data = (await res.json()) as { remoteStatus?: RemoteAccessStatus };
      if (data.remoteStatus) onUpdateStatus(data.remoteStatus);
      onNotify('ডিভাইস অ্যাক্সেস বাতিল করা হয়েছে।');
    } catch {
      onNotify('Could not revoke device.');
    } finally {
      setBusyAction('');
    }
  };

  const saveRemoteConfig = async (patch: Record<string, unknown>) => {
    try {
      const res = await authFetch('/api/remote/config', {
        method: 'PATCH',
        headers: authHeaders,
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
        headers: authHeaders,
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
        headers: authHeaders,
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
        headers: authHeaders,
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

  const tunnel = remoteStatus.tunnel;
  const relay = remoteStatus.relay;
  const publicUrl = remoteStatus.publicUrl;
  const pairedDevices = remoteStatus.pairedDevices || [];

  return (
    <div className="mx-auto max-w-[1150px] px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
            Public Network Device Pairing &amp; Remote Hub
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Pair Android &amp; remote devices over Public Internet (4G/5G anywhere), run live actions, and manage ZARA calls.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-medium ${
              publicUrl
                ? 'border-cyan-400/35 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                : 'border-amber-400/35 bg-amber-500/15 text-amber-700 dark:text-amber-300'
            }`}
          >
            <Globe className="h-3.5 w-3.5" />
            <span>{publicUrl ? 'Public Internet Ready' : 'Local Only (Enable Public Bridge)'}</span>
          </span>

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

          {remoteToken ? (
            <button
              type="button"
              onClick={onClearRemoteSession}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/5"
            >
              <Lock className="h-3.5 w-3.5" />
              <span>Lock ({remoteRole})</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowPasscodeBox((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/5"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>Owner Passcode</span>
            </button>
          )}
        </div>
      </div>

      {/* Optional Owner Passcode Setup/Unlock Drawer */}
      {showPasscodeBox && !remoteToken && (
        <form
          onSubmit={handleUnlock}
          className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#10141F]"
        >
          <input
            type="password"
            value={passcodeInput}
            onChange={(e) => setPasscodeInput(e.target.value)}
            placeholder={
              remoteStatus.requiresClaim
                ? 'Set owner passcode for remote web login (4+ chars)'
                : 'Enter remote owner passcode'
            }
            className="min-w-[220px] flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-cyan-400 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
          />
          <button
            type="submit"
            disabled={busyAction === 'auth' || !passcodeInput.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-45"
          >
            <Unlock className="h-3.5 w-3.5" />
            <span>{remoteStatus.requiresClaim ? 'Set Passcode' : 'Unlock'}</span>
          </button>
        </form>
      )}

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

      {/* Public Internet Access Bridge (Works on 4G/5G Mobile Data, Outside Local Wi-Fi) */}
      <section className="mt-6 rounded-2xl border border-cyan-500/30 bg-white p-5 dark:border-cyan-400/20 dark:bg-[#10141F]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 font-display text-base font-semibold text-slate-900 dark:text-white">
              <Globe className="h-4 w-4 text-cyan-500" />
              <span>Public Network Bridge (Internet / 4G / 5G)</span>
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              উইন্ডোজ `.exe` বা পিসি থেকে যেকোনো মোবাইল ডেটা (Public Network) থেকে ফোন যুক্ত করতে নিচের যেকোনো একটি পাবলিক ব্রিজ চালু করুন।
            </p>
          </div>

          {publicUrl && (
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(publicUrl);
                onNotify('Public URL কপি হয়েছে।');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-700 dark:text-cyan-300"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span className="max-w-[260px] truncate">{publicUrl}</span>
              <Copy className="h-3 w-3" />
            </button>
          )}
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Option 1: Direct Public HTTPS Tunnel */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-white/10 dark:bg-[#090B10]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Radio className="h-4 w-4 text-cyan-500" />
                <span className="text-xs font-semibold text-slate-900 dark:text-white">
                  Option 1: One-Click Public HTTPS Tunnel
                </span>
              </div>
              <span
                className={`font-mono text-[10px] uppercase px-2 py-0.5 rounded ${
                  tunnel?.status === 'running'
                    ? 'bg-emerald-500/20 text-emerald-400'
                    : tunnel?.status === 'error'
                      ? 'bg-rose-500/20 text-rose-400'
                      : 'bg-slate-500/15 text-slate-400'
                }`}
              >
                {tunnel?.status || 'stopped'}
              </span>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              রাউটার সেটিংস বা সার্ভার ছাড়াই পিসিকে সরাসরি পাবলিক HTTPS (`trycloudflare.com` / SSH) ঠিকানায় যুক্ত করে।
            </p>
            {tunnel?.publicUrl && (
              <p className="mt-2 truncate font-mono text-xs text-cyan-600 dark:text-cyan-300">
                {tunnel.publicUrl}
              </p>
            )}
            {tunnel?.error && (
              <p className="mt-2 text-[11px] text-rose-500 dark:text-rose-400">{tunnel.error}</p>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {tunnel?.status === 'running' ? (
                <button
                  type="button"
                  disabled={busyAction === 'tunnel_stop'}
                  onClick={() => void handleStopPublicTunnel()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/40 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-500/25 dark:text-rose-300"
                >
                  <WifiOff className="h-3.5 w-3.5" />
                  <span>Stop Public Tunnel</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busyAction === 'tunnel_start' || tunnel?.status === 'installing' || tunnel?.status === 'starting'}
                  onClick={() => void handleStartPublicTunnel()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
                >
                  {(busyAction === 'tunnel_start' || tunnel?.status === 'installing' || tunnel?.status === 'starting') ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Globe className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {tunnel?.status === 'installing'
                      ? 'Installing Tunnel...'
                      : tunnel?.status === 'starting'
                        ? 'Starting Public URL...'
                        : 'Start Public Internet Tunnel'}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Option 2: Public Cloud Relay */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-white/10 dark:bg-[#090B10]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Cloud className="h-4 w-4 text-teal-500" />
                <span className="text-xs font-semibold text-slate-900 dark:text-white">
                  Option 2: Public Cloud Relay Server
                </span>
              </div>
              <span
                className={`font-mono text-[10px] uppercase px-2 py-0.5 rounded ${
                  relay?.connected
                    ? 'bg-emerald-500/20 text-emerald-400'
                    : 'bg-slate-500/15 text-slate-400'
                }`}
              >
                {relay?.connected ? `online (${relay.connectedPhones})` : relay?.mode || 'off'}
              </span>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              যেকোনো হোস্ট করা পাবলিক ZARA সার্ভার URL দিয়ে পিসির `.exe` এবং ফোনকে ইন্টারনেটের মাধ্যমে ব্রিজ করুন।
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <input
                type="url"
                value={relayUrlInput}
                onChange={(e) => setRelayUrlInput(e.target.value)}
                placeholder="https://your-public-zara.run.app"
                className="min-w-[180px] flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-cyan-400 focus:outline-none dark:border-white/10 dark:bg-[#10141F] dark:text-white"
              />
              {relay?.mode === 'host_connected' ? (
                <button
                  type="button"
                  disabled={busyAction === 'relay_disconnect'}
                  onClick={() => void handleDisconnectRelay()}
                  className="rounded-lg border border-rose-400/40 px-3 py-1.5 text-xs font-medium text-rose-500 hover:bg-rose-500/10"
                >
                  Disconnect
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busyAction === 'relay_connect'}
                  onClick={() => void handleConnectRelay()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-500"
                >
                  {busyAction === 'relay_connect' && <Loader2 className="h-3 w-3 animate-spin" />}
                  <span>Connect Relay</span>
                </button>
              )}
            </div>
            {relay?.error && (
              <p className="mt-1.5 text-[11px] text-rose-500 dark:text-rose-400">{relay.error}</p>
            )}
          </div>
        </div>
      </section>

      {/* Pairing Generator + QR Code & Pair-This-Device */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#10141F]">
          <h2 className="flex items-center gap-2 font-display text-base font-semibold text-slate-900 dark:text-white">
            <QrCode className="h-4 w-4 text-cyan-500" />
            <span>Pair a Phone / Remote Device (Public)</span>
          </h2>

          <div className="mt-3 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={deviceLabelInput}
                onChange={(e) => setDeviceLabelInput(e.target.value)}
                placeholder="Device name (e.g. Samsung S24)"
                className="min-w-[160px] flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-cyan-400 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
              />
              <button
                type="button"
                disabled={busyAction === 'pair'}
                onClick={() => void handleGeneratePairing()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
              >
                {busyAction === 'pair' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Smartphone className="h-3.5 w-3.5" />
                )}
                <span>Generate 6-Digit Code &amp; QR</span>
              </button>
            </div>

            {pairingInfo && (
              <div className="rounded-xl border border-cyan-400/30 bg-cyan-500/10 p-3.5 text-xs">
                <div className="flex flex-wrap items-center gap-4">
                  {qrDataUrl && (
                    <img
                      src={qrDataUrl}
                      alt="ZARA Public Pairing QR"
                      className="h-32 w-32 shrink-0 rounded-lg border border-white/20 bg-white p-1"
                    />
                  )}
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-2xl font-bold tracking-widest text-cyan-700 dark:text-cyan-300">
                        {pairingInfo.code}
                      </span>
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-medium uppercase ${
                          pairingInfo.isPublicUrl
                            ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                            : 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {pairingInfo.channel === 'cloud_relay'
                          ? 'Cloud Relay (Public)'
                          : pairingInfo.isPublicUrl
                            ? 'Public Internet'
                            : 'Local Only'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                      ফোনের ক্যামেরা দিয়ে QR কোড স্ক্যান করুন অথবা ব্রাউজারে নিচের লিংক খুলে কোড দিন (১০ মিনিট মেয়াদ):
                    </p>
                    {pairingInfo.pairingUrl && (
                      <div className="flex items-center justify-between gap-2 rounded-lg bg-white/70 px-2.5 py-1.5 dark:bg-[#090B10]/80">
                        <span className="truncate font-mono text-[11px] text-slate-700 dark:text-slate-300">
                          {pairingInfo.pairingUrl}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard.writeText(pairingInfo.pairingUrl || '');
                            onNotify('Public Pairing URL copied.');
                          }}
                          className="inline-flex shrink-0 items-center gap-1 font-medium text-cyan-600 hover:underline dark:text-cyan-300"
                        >
                          <Copy className="h-3 w-3" />
                          <span>Copy</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Pair THIS browser/phone manually with 6-digit code */}
            <form
              onSubmit={handlePairThisDevice}
              className="flex flex-wrap items-center gap-2 border-t border-slate-200/70 pt-3 dark:border-white/10"
            >
              <input
                type="text"
                inputMode="numeric"
                value={pairCodeInput}
                onChange={(e) => setPairCodeInput(e.target.value)}
                placeholder="Pair THIS device: enter 6-digit code"
                className="min-w-[180px] flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-cyan-400 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
              />
              <button
                type="submit"
                disabled={busyAction === 'pair_this' || !pairCodeInput.trim()}
                className="rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-700 hover:bg-cyan-500/20 disabled:opacity-45 dark:text-cyan-300"
              >
                Pair This Device
              </button>
            </form>

            {initialAndroidMode && (
              <div className="flex flex-wrap gap-2 border-t border-slate-200/70 pt-2 dark:border-white/10">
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
        </section>

        {/* Paired Devices Registry + WhatsApp & Proactive Voice Calls */}
        <div className="space-y-6">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#10141F]">
            <h2 className="flex items-center justify-between font-display text-base font-semibold text-slate-900 dark:text-white">
              <span className="flex items-center gap-2">
                <Smartphone className="h-4 w-4 text-emerald-500" />
                <span>Paired Devices ({pairedDevices.length})</span>
              </span>
              <span className="text-[11px] font-normal text-slate-400">
                {devices.length} Live Online
              </span>
            </h2>

            <div className="mt-3 max-h-40 space-y-2 overflow-y-auto">
              {pairedDevices.length === 0 ? (
                <p className="text-xs text-slate-400">
                  এখনো কোনো ডিভাইস পেয়ার করা হয়নি। বাম পাশ থেকে ৬-অঙ্কের কোড বা QR স্ক্যান করে যুক্ত করুন।
                </p>
              ) : (
                pairedDevices.map((pd) => {
                  const isOnline = devices.some(
                    (d) =>
                      d.id === pd.id ||
                      d.deviceName.toLowerCase() === pd.deviceName.toLowerCase(),
                  );
                  return (
                    <div
                      key={pd.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/70 bg-slate-50 px-3 py-2 text-xs dark:border-white/10 dark:bg-[#090B10]"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`h-2 w-2 rounded-full ${
                              isOnline ? 'bg-emerald-500' : 'bg-slate-400'
                            }`}
                          />
                          <span className="truncate font-semibold text-slate-800 dark:text-white">
                            {pd.deviceName}
                          </span>
                          <span className="rounded bg-slate-200/70 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-white/10 dark:text-slate-300">
                            {pd.channel}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          Paired {new Date(pd.pairedAt).toLocaleString()}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busyAction === `revoke_${pd.id}`}
                        onClick={() => void handleRevokeDevice(pd.id)}
                        title="Revoke paired device"
                        className="rounded-lg border border-rose-400/30 p-1.5 text-rose-500 hover:bg-rose-500/15"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#10141F]">
            <h2 className="flex items-center gap-2 font-display text-base font-semibold text-slate-900 dark:text-white">
              <PhoneCall className="h-4 w-4 text-teal-500" />
              <span>WhatsApp &amp; Proactive Voice Calls</span>
            </h2>
            <div className="mt-3 flex flex-wrap gap-2">
              <input
                type="tel"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="+88017XXXXXXXX"
                className="min-w-[160px] flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-cyan-400 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
              />
              <button
                type="button"
                onClick={() => void saveRemoteConfig({ defaultPhoneNumber: phoneInput.trim() })}
                className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-200"
              >
                Save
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

            <div className="mt-3 flex flex-wrap gap-4 text-xs text-slate-600 dark:text-slate-300">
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
