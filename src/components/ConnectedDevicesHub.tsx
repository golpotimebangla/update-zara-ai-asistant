import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Cpu,
  Laptop,
  Loader2,
  PhoneCall,
  RefreshCw,
  Server,
  Smartphone,
  Wifi,
} from 'lucide-react';
import { authFetch } from '../security/session';
import type {
  AndroidDeviceActionRecord,
  AuthorizedMeshNode,
  ConnectedRemoteDevice,
  PcControlStatus,
  RemoteAccessStatus,
} from '../types';

interface ConnectedDevicesHubProps {
  wsConnected: boolean;
  liveDevices: ConnectedRemoteDevice[];
  remoteStatus: RemoteAccessStatus;
  deviceActionLogs: AndroidDeviceActionRecord[];
  onOpenRemote: () => void;
  onOpenMeshTools: () => void;
  onNotify: (msg: string) => void;
}

interface DevicesOverviewResponse {
  pcStatus?: PcControlStatus;
  connectedDevices?: ConnectedRemoteDevice[];
  meshNodes?: AuthorizedMeshNode[];
  remoteStatus?: RemoteAccessStatus;
  deviceActionLogs?: AndroidDeviceActionRecord[];
}

function formatDhakaClock(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Dhaka',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export default function ConnectedDevicesHub({
  wsConnected,
  liveDevices,
  remoteStatus,
  deviceActionLogs,
  onOpenRemote,
  onOpenMeshTools,
  onNotify,
}: ConnectedDevicesHubProps) {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [pingingNodeId, setPingingNodeId] = useState<string | null>(null);
  const [pcStatus, setPcStatus] = useState<PcControlStatus | null>(null);
  const [snapshotDevices, setSnapshotDevices] = useState<ConnectedRemoteDevice[]>([]);
  const [meshNodes, setMeshNodes] = useState<AuthorizedMeshNode[]>([]);

  const loadOverview = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const res = await authFetch('/api/devices/overview');
      if (!res.ok) return;
      const data = (await res.json()) as DevicesOverviewResponse;
      if (data.pcStatus) setPcStatus(data.pcStatus);
      if (Array.isArray(data.connectedDevices)) setSnapshotDevices(data.connectedDevices);
      if (Array.isArray(data.meshNodes)) setMeshNodes(data.meshNodes);
    } catch {
      if (isManual) onNotify('ডিভাইস তালিকা লোড করা যায়নি।');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadOverview(false);
  }, [loadOverview]);

  const handlePingNode = async (node: AuthorizedMeshNode) => {
    setPingingNodeId(node.id);
    try {
      const res = await authFetch(`/api/mesh/nodes/${encodeURIComponent(node.id)}/ping`, {
        method: 'POST',
      });
      const data = (await res.json()) as {
        node?: AuthorizedMeshNode;
        nodes?: AuthorizedMeshNode[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Ping failed.');
      if (Array.isArray(data.nodes)) setMeshNodes(data.nodes);
      onNotify(
        data.node?.lastStatus?.ok
          ? `${node.name} অনলাইন (${data.node.lastStatus.latencyMs ?? 0}ms)`
          : `${node.name} সাড়া দেয়নি`,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not ping device.');
    } finally {
      setPingingNodeId(null);
    }
  };

  const mergedDevices = liveDevices.length > 0 ? liveDevices : snapshotDevices;
  const androidCompanions = mergedDevices.filter((d) => d.role === 'android');
  const hostSessions = mergedDevices.filter((d) => d.role === 'host');
  const pairedDevices = remoteStatus.pairedDevices || [];
  const onlineMeshCount = meshNodes.filter((n) => n.lastStatus?.ok).length;
  const totalConnectedCount = (pcStatus ? 1 : 0) + mergedDevices.length + onlineMeshCount;

  const env = pcStatus?.environment;
  const telemetry = remoteStatus.latestTelemetry;

  if (loading && !pcStatus) {
    return (
      <div className="flex h-64 items-center justify-center text-slate-400">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1200px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
            Connected Devices
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            ZARA-র সাথে পাবলিক ও লোকাল নেটওয়ার্কে সংযুক্ত কম্পিউটার, Android ফোন ও স্মার্ট মেশ ডিভাইসগুলো।
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadOverview(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-white/10 dark:bg-[#10141F] dark:text-slate-200 dark:hover:bg-white/5 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={onOpenRemote}
            className="inline-flex items-center gap-2 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-cyan-500 whitespace-nowrap shrink-0"
          >
            <PhoneCall className="h-3.5 w-3.5" />
            <span>Public Pairing &amp; Remote</span>
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#10141F]">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Connected</p>
          <p className="mt-1 font-display text-2xl font-semibold text-slate-900 dark:text-white tabular-nums">
            {totalConnectedCount}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#10141F]">
          <p className="text-xs text-slate-500 dark:text-slate-400">Paired Android Devices</p>
          <p className="mt-1 font-display text-2xl font-semibold text-slate-900 dark:text-white tabular-nums">
            {Math.max(androidCompanions.length, pairedDevices.length)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#10141F]">
          <p className="text-xs text-slate-500 dark:text-slate-400">Public Internet Bridge</p>
          <p className="mt-1 font-display text-sm font-semibold text-slate-900 dark:text-white truncate">
            {remoteStatus.publicUrl ? 'Public Ready' : 'Local Only'}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#10141F]">
          <p className="text-xs text-slate-500 dark:text-slate-400">Mesh &amp; Smart Nodes</p>
          <p className="mt-1 font-display text-2xl font-semibold text-slate-900 dark:text-white tabular-nums">
            {meshNodes.length}
          </p>
        </div>
      </div>

      {/* Host Computer + Live Companion Devices */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Primary Host Computer */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#10141F]">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3 dark:border-white/[0.06]">
            <div className="flex items-center gap-2.5">
              <Laptop className="h-4 w-4 text-cyan-500" />
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Host Computer
              </h2>
            </div>
            <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
              Active · Controlled by ZARA
            </span>
          </div>

          {env ? (
            <div className="mt-4 space-y-3 text-sm">
              <div className="flex items-baseline justify-between gap-4">
                <span className="font-semibold text-slate-900 dark:text-white">
                  {env.hostname}
                </span>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {env.isWindows ? 'Windows PC' : env.platform} · {env.arch}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                <span>User: {env.username}</span>
                <span aria-hidden="true">·</span>
                <span>
                  RAM: {env.freeMemoryGb} / {env.totalMemoryGb} GB free
                </span>
                {env.screenWidth && env.screenHeight && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      Display: {env.screenWidth}×{env.screenHeight}
                    </span>
                  </>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Direct Host Bridge: {wsConnected ? 'Live WebSocket Connected' : 'Standby'} · Web Host Sessions: {hostSessions.length}
              </p>
              {remoteStatus.publicUrl ? (
                <p className="truncate font-mono text-xs text-cyan-600 dark:text-cyan-300">
                  Public URL: {remoteStatus.publicUrl}
                </p>
              ) : (
                <p className="text-xs text-amber-500">
                  Public Tunnel/Relay অফ রয়েছে — Public Pairing &amp; Remote থেকে চালু করুন।
                </p>
              )}
            </div>
          ) : (
            <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
              Host telemetry unavailable.
            </p>
          )}
        </section>

        {/* Live WebSocket / Android Devices */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#10141F]">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3 dark:border-white/[0.06]">
            <div className="flex items-center gap-2.5">
              <Smartphone className="h-4 w-4 text-teal-500" />
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Connected Clients &amp; Phones
              </h2>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <Wifi className={`h-3.5 w-3.5 ${wsConnected ? 'text-emerald-500' : 'text-slate-400'}`} />
              <span>{wsConnected ? 'Bridge Online' : 'Reconnecting'}</span>
            </span>
          </div>

          <div className="mt-4 space-y-3">
            {mergedDevices.length === 0 && !telemetry ? (
              <div className="py-4 text-center">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  এখনো কোনো অতিরিক্ত মোবাইল বা ক্লায়েন্ট ডিভাইস যুক্ত নেই।
                </p>
                <button
                  type="button"
                  onClick={onOpenRemote}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 px-3.5 py-1.5 text-xs font-medium text-cyan-600 hover:bg-cyan-500/10 dark:text-cyan-300"
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  <span>Connect Android Phone</span>
                </button>
              </div>
            ) : (
              <>
                {mergedDevices.map((dev) => (
                  <div
                    key={dev.id}
                    className="flex items-center justify-between gap-3 border-b border-slate-100 pb-2.5 last:border-b-0 last:pb-0 dark:border-white/[0.06]"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-900 dark:text-white">
                        {dev.deviceName}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {dev.role === 'android' ? 'Android Companion' : 'Host Browser'} · Connected {formatDhakaClock(dev.connectedAt)}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono text-xs text-emerald-600 dark:text-emerald-400 tabular-nums">
                      Live
                    </span>
                  </div>
                ))}

                {telemetry && (
                  <div className="border-t border-slate-100 pt-3 text-xs text-slate-600 dark:border-white/[0.06] dark:text-slate-300 tabular-nums">
                    <p className="font-medium text-slate-900 dark:text-white">
                      Latest Android Telemetry · {telemetry.deviceName}
                    </p>
                    <p className="mt-1 text-slate-500 dark:text-slate-400">
                      {telemetry.batteryLevel !== undefined ? `Battery ${telemetry.batteryLevel}%` : 'Battery N/A'}
                      {telemetry.networkType ? ` · ${telemetry.networkType}` : ''}
                      {telemetry.platform ? ` · ${telemetry.platform === 'native_apk' ? 'Native APK' : 'PWA'}` : ''}
                      {telemetry.updatedAt ? ` · ${formatDhakaClock(telemetry.updatedAt)}` : ''}
                    </p>
                  </div>
                )}
              </>
            )}
          </div>
        </section>
      </div>

      {/* Mesh Nodes & Smart Devices */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#10141F]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3 dark:border-white/[0.06]">
          <div className="flex items-center gap-2.5">
            <Server className="h-4 w-4 text-blue-500" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Registered Mesh Servers &amp; Smart Devices ({meshNodes.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={onOpenMeshTools}
            className="text-xs font-medium text-cyan-600 hover:underline dark:text-cyan-400 whitespace-nowrap"
          >
            Manage in Smart Tools
          </button>
        </div>

        {meshNodes.length === 0 ? (
          <div className="py-6 text-center">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              কোনো কাস্টম সার্ভার, ওয়েবহুক বা স্মার্ট ডিভাইস এখনো রেজিস্টার করা হয়নি।
            </p>
            <button
              type="button"
              onClick={onOpenMeshTools}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/5"
            >
              <Cpu className="h-3.5 w-3.5" />
              <span>Add Mesh Device</span>
            </button>
          </div>
        ) : (
          <div className="mt-3 divide-y divide-slate-100 dark:divide-white/[0.06]">
            {meshNodes.map((node) => (
              <div
                key={node.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-900 dark:text-white">
                    {node.name}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {node.kind} · {node.url}
                    {node.lastStatus
                      ? ` · ${node.lastStatus.ok ? 'Online' : 'Offline'}${
                          node.lastStatus.latencyMs !== undefined ? ` (${node.lastStatus.latencyMs}ms)` : ''
                        }`
                      : ' · Not pinged yet'}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={pingingNodeId === node.id}
                  onClick={() => void handlePingNode(node)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-45 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/5 whitespace-nowrap shrink-0"
                >
                  {pingingNodeId === node.id ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Activity className="h-3 w-3" />
                  )}
                  <span>Ping</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Recent Activity across Connected Devices */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#10141F]">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
          Recent Connected Device Activity
        </h2>
        <div className="mt-3 divide-y divide-slate-100 dark:divide-white/[0.06]">
          {(!pcStatus?.recentLogs.length && !deviceActionLogs.length) ? (
            <p className="py-4 text-xs text-slate-500 dark:text-slate-400">
              ডিভাইসগুলোতে কোনো অ্যাকশন চালানো হলে এখানে Dhaka সময়ে রেকর্ড দেখা যাবে।
            </p>
          ) : (
            <>
              {(pcStatus?.recentLogs || []).slice(0, 6).map((log) => (
                <div key={log.id} className="flex items-center justify-between gap-4 py-2.5 text-xs">
                  <div className="min-w-0">
                    <span className="font-medium text-slate-900 dark:text-white">Host PC</span>
                    <span className="mx-1.5 text-slate-400">·</span>
                    <span className="text-slate-600 dark:text-slate-300">{log.summary}</span>
                  </div>
                  <span className="shrink-0 font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    {formatDhakaClock(log.createdAt)}
                  </span>
                </div>
              ))}
              {deviceActionLogs.slice(0, 6).map((log) => (
                <div key={log.id} className="flex items-center justify-between gap-4 py-2.5 text-xs">
                  <div className="min-w-0">
                    <span className="font-medium text-slate-900 dark:text-white">Android</span>
                    <span className="mx-1.5 text-slate-400">·</span>
                    <span className="text-slate-600 dark:text-slate-300">{log.summary}</span>
                  </div>
                  <span className="shrink-0 font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    {formatDhakaClock(log.createdAt)}
                  </span>
                </div>
              ))}
            </>
          )}
        </div>
      </section>
    </div>
  );
}
