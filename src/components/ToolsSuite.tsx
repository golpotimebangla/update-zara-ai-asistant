import { useCallback, useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Activity,
  CheckCircle2,
  Code2,
  Cpu,
  Globe,
  Image as ImageIcon,
  Languages,
  ListChecks,
  Loader2,
  Network,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Video,
  XCircle,
} from 'lucide-react';
import { authFetch } from '../security/session';
import type {
  AuthorizedMeshNode,
  BrainProviderId,
  BrainProviderInfo,
  NetDiagnosticsReport,
  VisualBlueprint,
  WorkspaceTask,
} from '../types';

interface ToolsSuiteProps {
  brains: BrainProviderInfo[];
  primaryBrain: BrainProviderId;
  secondaryBrain: BrainProviderId;
  onTasksAdded: (newTasks: WorkspaceTask[]) => void;
  onNotify: (msg: string) => void;
}

type ToolTab = 'url' | 'netops' | 'code' | 'translate' | 'plan' | 'visual' | 'media';

export default function ToolsSuite({
  brains,
  primaryBrain,
  secondaryBrain,
  onTasksAdded,
  onNotify,
}: ToolsSuiteProps) {
  const [activeTool, setActiveTool] = useState<ToolTab>('url');
  const [preferredBrain, setPreferredBrain] = useState<'auto' | BrainProviderId>('auto');
  const [loading, setLoading] = useState(false);

  // URL Analyzer
  const [urlInput, setUrlInput] = useState('');
  const [urlQuestion, setUrlQuestion] = useState('');
  const [urlResult, setUrlResult] = useState('');

  // Code Review
  const [codeInput, setCodeInput] = useState('');
  const [codeFocus, setCodeFocus] = useState('Bugs, security, performance, and clean structure');
  const [codeResult, setCodeResult] = useState('');

  // Translate
  const [translateInput, setTranslateInput] = useState('');
  const [targetLang, setTargetLang] = useState<'Bengali' | 'English' | 'Banglish'>('Bengali');
  const [translateResult, setTranslateResult] = useState('');

  // Goal Planner
  const [goalInput, setGoalInput] = useState('');
  const [addToTasks, setAddToTasks] = useState(true);
  const [planResult, setPlanResult] = useState<{
    planSummary: string;
    steps: Array<{ title: string; notes: string; priority: string; dueLabel?: string }>;
  } | null>(null);

  // Visual Blueprint
  const [visualPrompt, setVisualPrompt] = useState('');
  const [blueprint, setBlueprint] = useState<VisualBlueprint | null>(null);

  // Media Studio
  const [mediaKind, setMediaKind] = useState<'image' | 'video'>('image');
  const [mediaPrompt, setMediaPrompt] = useState('');
  const [mediaRatio, setMediaRatio] = useState('16:9');
  const [mediaDuration, setMediaDuration] = useState<'5s' | '10s'>('5s');
  const [generatedImageUrl, setGeneratedImageUrl] = useState('');
  const [generatedVideoUrl, setGeneratedVideoUrl] = useState('');

  // NetOps & Authorized Mesh
  const [diagTarget, setDiagTarget] = useState('');
  const [diagReport, setDiagReport] = useState<NetDiagnosticsReport | null>(null);
  const [meshNodes, setMeshNodes] = useState<AuthorizedMeshNode[]>([]);
  const [nodeName, setNodeName] = useState('');
  const [nodeUrl, setNodeUrl] = useState('');
  const [nodeKind, setNodeKind] = useState<'server' | 'webhook' | 'smart_device'>('server');
  const [nodeToken, setNodeToken] = useState('');
  const [ownerConfirmed, setOwnerConfirmed] = useState(false);
  const [dispatchCmdByNode, setDispatchCmdByNode] = useState<Record<string, string>>({});
  const [meshBusyId, setMeshBusyId] = useState<string | null>(null);

  const brainArg = preferredBrain === 'auto' ? undefined : preferredBrain;

  const loadMeshNodes = useCallback(async () => {
    try {
      const res = await authFetch('/api/mesh/nodes');
      if (!res.ok) return;
      const data = (await res.json()) as { nodes?: AuthorizedMeshNode[] };
      if (Array.isArray(data.nodes)) setMeshNodes(data.nodes);
    } catch {
      // Ignore background fetch error
    }
  }, []);

  useEffect(() => {
    if (activeTool === 'netops') {
      void loadMeshNodes();
    }
  }, [activeTool, loadMeshNodes]);

  const runUrlAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim() || loading) return;
    setLoading(true);
    setUrlResult('');
    try {
      const res = await authFetch('/api/tools/url-analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: urlInput.trim(), question: urlQuestion.trim(), preferredBrain: brainArg }),
      });
      const data = (await res.json()) as { result?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'URL analysis failed');
      setUrlResult(data.result || '');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'URL analysis failed');
    } finally {
      setLoading(false);
    }
  };

  const runCodeReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!codeInput.trim() || loading) return;
    setLoading(true);
    setCodeResult('');
    try {
      const res = await authFetch('/api/tools/code-review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: codeInput, focus: codeFocus, preferredBrain: brainArg }),
      });
      const data = (await res.json()) as { result?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Code audit failed');
      setCodeResult(data.result || '');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Code audit failed');
    } finally {
      setLoading(false);
    }
  };

  const runTranslate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!translateInput.trim() || loading) return;
    setLoading(true);
    setTranslateResult('');
    try {
      const res = await authFetch('/api/tools/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: translateInput,
          targetLanguage: targetLang,
          preferredBrain: brainArg,
        }),
      });
      const data = (await res.json()) as { result?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Translation failed');
      setTranslateResult(data.result || '');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Translation failed');
    } finally {
      setLoading(false);
    }
  };

  const runPlanGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goalInput.trim() || loading) return;
    setLoading(true);
    setPlanResult(null);
    try {
      const res = await authFetch('/api/tools/plan-goal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal: goalInput.trim(), addToTasks, preferredBrain: brainArg }),
      });
      const data = (await res.json()) as {
        planSummary?: string;
        steps?: Array<{ title: string; notes: string; priority: string; dueLabel?: string }>;
        createdTasks?: WorkspaceTask[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Goal planning failed');
      setPlanResult({
        planSummary: data.planSummary || '',
        steps: data.steps || [],
      });
      if (Array.isArray(data.createdTasks) && data.createdTasks.length > 0) {
        onTasksAdded(data.createdTasks);
        onNotify(`Added ${data.createdTasks.length} tasks to your board.`);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Goal planning failed');
    } finally {
      setLoading(false);
    }
  };

  const runVisualBlueprint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!visualPrompt.trim() || loading) return;
    setLoading(true);
    setBlueprint(null);
    try {
      const res = await authFetch('/api/visual-hub', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: visualPrompt.trim(), preferredBrain: brainArg }),
      });
      const data = (await res.json()) as { blueprint?: VisualBlueprint; error?: string };
      if (!res.ok || !data.blueprint) throw new Error(data.error || 'Blueprint generation failed');
      setBlueprint(data.blueprint);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Blueprint generation failed');
    } finally {
      setLoading(false);
    }
  };

  const runMediaGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mediaPrompt.trim() || loading) return;
    setLoading(true);
    setGeneratedImageUrl('');
    setGeneratedVideoUrl('');
    try {
      const endpoint = mediaKind === 'image' ? '/api/media/image' : '/api/media/video';
      const res = await authFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: mediaPrompt.trim(),
          aspectRatio: mediaRatio,
          duration: mediaDuration,
          preferredBrain: brainArg,
        }),
      });
      const data = (await res.json()) as {
        imageDataUrl?: string;
        videoUrl?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Media generation failed');
      if (data.imageDataUrl) setGeneratedImageUrl(data.imageDataUrl);
      if (data.videoUrl) setGeneratedVideoUrl(data.videoUrl);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Media generation failed');
    } finally {
      setLoading(false);
    }
  };

  const runNetDiagnostics = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!diagTarget.trim() || loading) return;
    setLoading(true);
    setDiagReport(null);
    try {
      const res = await authFetch('/api/tools/net-diagnostics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: diagTarget.trim() }),
      });
      const data = (await res.json()) as { report?: NetDiagnosticsReport; error?: string };
      if (!res.ok || !data.report) throw new Error(data.error || 'Diagnostics failed');
      setDiagReport(data.report);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Diagnostics failed');
    } finally {
      setLoading(false);
    }
  };

  const handleAddMeshNode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nodeName.trim() || !nodeUrl.trim() || loading) return;
    if (!ownerConfirmed) {
      onNotify('Please confirm endpoint ownership/authorization first.');
      return;
    }
    setLoading(true);
    try {
      const res = await authFetch('/api/mesh/nodes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: nodeName.trim(),
          url: nodeUrl.trim(),
          kind: nodeKind,
          bearerToken: nodeToken.trim() || undefined,
          ownerConfirmed,
        }),
      });
      const data = (await res.json()) as { nodes?: AuthorizedMeshNode[]; error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not add node');
      if (Array.isArray(data.nodes)) setMeshNodes(data.nodes);
      setNodeName('');
      setNodeUrl('');
      setNodeToken('');
      setOwnerConfirmed(false);
      onNotify('Authorized endpoint registered.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not add node');
    } finally {
      setLoading(false);
    }
  };

  const handlePingNode = async (nodeId: string) => {
    setMeshBusyId(nodeId);
    try {
      const res = await authFetch(`/api/mesh/nodes/${encodeURIComponent(nodeId)}/ping`, {
        method: 'POST',
      });
      const data = (await res.json()) as { nodes?: AuthorizedMeshNode[]; node?: AuthorizedMeshNode; error?: string };
      if (!res.ok) throw new Error(data.error || 'Ping failed');
      if (Array.isArray(data.nodes)) setMeshNodes(data.nodes);
      if (data.node?.lastStatus?.message) onNotify(`${data.node.name}: ${data.node.lastStatus.message}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ping failed');
    } finally {
      setMeshBusyId(null);
    }
  };

  const handleDispatchNode = async (nodeId: string) => {
    const command = (dispatchCmdByNode[nodeId] || '').trim();
    if (!command) return;
    setMeshBusyId(nodeId);
    try {
      const res = await authFetch(`/api/mesh/nodes/${encodeURIComponent(nodeId)}/dispatch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command }),
      });
      const data = (await res.json()) as {
        nodes?: AuthorizedMeshNode[];
        statusCode?: number;
        latencyMs?: number;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Dispatch failed');
      if (Array.isArray(data.nodes)) setMeshNodes(data.nodes);
      setDispatchCmdByNode((prev) => ({ ...prev, [nodeId]: '' }));
      onNotify(`Command sent (HTTP ${data.statusCode ?? 200} · ${data.latencyMs ?? 0}ms)`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Dispatch failed');
    } finally {
      setMeshBusyId(null);
    }
  };

  const handleDeleteNode = async (nodeId: string) => {
    setMeshBusyId(nodeId);
    try {
      const res = await authFetch(`/api/mesh/nodes/${encodeURIComponent(nodeId)}`, {
        method: 'DELETE',
      });
      const data = (await res.json()) as { nodes?: AuthorizedMeshNode[]; error?: string };
      if (!res.ok) throw new Error(data.error || 'Delete failed');
      if (Array.isArray(data.nodes)) setMeshNodes(data.nodes);
      onNotify('Node removed.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setMeshBusyId(null);
    }
  };

  const TABS: Array<{ id: ToolTab; label: string; icon: typeof Globe }> = [
    { id: 'url', label: 'URL Intelligence', icon: Globe },
    { id: 'netops', label: 'NetOps & Mesh', icon: ShieldCheck },
    { id: 'code', label: 'Code Auditor', icon: Code2 },
    { id: 'translate', label: 'Translator', icon: Languages },
    { id: 'plan', label: 'Goal Planner', icon: ListChecks },
    { id: 'visual', label: 'Visual Hub', icon: Network },
    { id: 'media', label: 'Media Studio', icon: ImageIcon },
  ];

  return (
    <div className="mx-auto max-w-[1150px] px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
            Smart Tools &amp; Studio
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Dedicated utilities powered by ZARA&apos;s multi-brain routing pipeline.
          </p>
        </div>

        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 dark:border-white/10 dark:bg-[#10141F]">
          <Cpu className="h-4 w-4 text-cyan-500" />
          <select
            value={preferredBrain}
            onChange={(e) => setPreferredBrain(e.target.value as 'auto' | BrainProviderId)}
            aria-label="Tool Brain Route"
            className="bg-transparent text-xs font-medium text-slate-800 focus:outline-none dark:text-slate-200"
          >
            <option value="auto" className="dark:bg-[#090B10]">
              Auto ({primaryBrain} → {secondaryBrain})
            </option>
            {brains.map((b) => (
              <option key={b.id} value={b.id} className="dark:bg-[#090B10]">
                {b.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Tool Tabs */}
      <div className="mt-5 flex flex-wrap gap-2">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTool(id)}
            className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTool === id
                ? 'bg-cyan-500 text-slate-950 font-semibold'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:bg-[#10141F] dark:text-slate-300'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* Active Tool Workbench */}
      <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 dark:border-white/10 dark:bg-[#10141F]">
        {activeTool === 'url' && (
          <form onSubmit={runUrlAnalyze} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://example.com/article"
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-cyan-400 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
              />
              <input
                type="text"
                value={urlQuestion}
                onChange={(e) => setUrlQuestion(e.target.value)}
                placeholder="Optional question about this page..."
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-cyan-400 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !urlInput.trim()}
              className="inline-flex items-center gap-2 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-45"
            >
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Analyze URL</span>
            </button>
            {urlResult && (
              <div className="zara-prose mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-white/10 dark:bg-[#090B10]">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{urlResult}</ReactMarkdown>
              </div>
            )}
          </form>
        )}

        {activeTool === 'netops' && (
          <div className="space-y-8">
            {/* 1. Public Service Diagnostics */}
            <form onSubmit={runNetDiagnostics} className="space-y-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Public Service &amp; Security Diagnostics
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Verify DNS records, TLS/SSL certificate expiry, HTTP latency, and defensive response headers on public domains. Private and internal addresses are blocked automatically.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={diagTarget}
                  onChange={(e) => setDiagTarget(e.target.value)}
                  placeholder="example.com or https://api.example.com/health"
                  className="min-w-[240px] flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-cyan-400 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
                />
                <button
                  type="submit"
                  disabled={loading || !diagTarget.trim()}
                  className="inline-flex items-center gap-2 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-45 whitespace-nowrap"
                >
                  {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Activity className="h-3.5 w-3.5" />}
                  <span>Run Diagnostics</span>
                </button>
              </div>

              {diagReport && (
                <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs dark:border-white/10 dark:bg-[#090B10] md:grid-cols-3">
                  <div className="space-y-1.5">
                    <p className="font-mono text-[11px] font-semibold text-cyan-600 dark:text-cyan-300">
                      HTTP &amp; Latency
                    </p>
                    <p className="font-medium text-slate-900 dark:text-white tabular-nums">
                      HTTP {diagReport.http.status} {diagReport.http.statusText} · {diagReport.http.latencyMs} ms
                    </p>
                    <p className="text-slate-500 dark:text-slate-400">
                      Host: {diagReport.hostname}
                    </p>
                    {diagReport.http.server && (
                      <p className="text-slate-500 dark:text-slate-400">
                        Server: {diagReport.http.server}
                      </p>
                    )}
                    <p className="text-slate-500 dark:text-slate-400 tabular-nums">
                      IPs: {diagReport.resolvedIps.slice(0, 3).join(', ')}
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <p className="font-mono text-[11px] font-semibold text-cyan-600 dark:text-cyan-300">
                      DNS &amp; Email Auth
                    </p>
                    <p className="text-slate-700 dark:text-slate-200 tabular-nums">
                      A: {diagReport.dns.a.length ? diagReport.dns.a.slice(0, 2).join(', ') : 'None'}
                    </p>
                    <p className="text-slate-700 dark:text-slate-200 tabular-nums">
                      AAAA: {diagReport.dns.aaaa.length ? `${diagReport.dns.aaaa.length} record(s)` : 'None'}
                    </p>
                    <p className="text-slate-700 dark:text-slate-200 tabular-nums">
                      MX: {diagReport.dns.mx.length ? diagReport.dns.mx[0].exchange : 'None'}
                    </p>
                    <p className="text-slate-600 dark:text-slate-300">
                      SPF: {diagReport.dns.hasSpf ? 'Present' : 'Missing'} · DMARC: {diagReport.dns.hasDmarc ? 'Present' : 'Missing'}
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <p className="font-mono text-[11px] font-semibold text-cyan-600 dark:text-cyan-300">
                      TLS &amp; Security Headers
                    </p>
                    {diagReport.tls ? (
                      <p className="text-slate-700 dark:text-slate-200 tabular-nums">
                        {diagReport.tls.valid ? 'Valid' : 'Check Needed'} · {diagReport.tls.daysRemaining}d left ({diagReport.tls.issuer})
                      </p>
                    ) : (
                      <p className="text-slate-500 dark:text-slate-400">No TLS (plain HTTP)</p>
                    )}
                    <div className="grid grid-cols-2 gap-1 pt-1">
                      {(
                        [
                          ['HSTS', diagReport.http.securityHeaders.hsts],
                          ['CSP', diagReport.http.securityHeaders.csp],
                          ['No-Sniff', diagReport.http.securityHeaders.xContentTypeOptions],
                          ['Frame-Opt', diagReport.http.securityHeaders.xFrameOptions],
                        ] as const
                      ).map(([label, present]) => (
                        <div key={label} className="inline-flex items-center gap-1 text-[11px]">
                          {present ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                          )}
                          <span className="text-slate-700 dark:text-slate-300">{label}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </form>

            <div className="border-t border-slate-200 pt-6 dark:border-white/10">
              <div className="mb-4">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Authorized Own-Node &amp; Webhook Mesh
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Register your own personal servers, automation webhooks, or smart-device gateways so ZARA can monitor health or dispatch approved commands.
                </p>
              </div>

              <form onSubmit={handleAddMeshNode} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-white/10 dark:bg-[#090B10]">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <input
                    type="text"
                    value={nodeName}
                    onChange={(e) => setNodeName(e.target.value)}
                    placeholder="Node name (e.g., Home Relay)"
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-cyan-400 focus:outline-none dark:border-white/10 dark:bg-[#10141F] dark:text-white"
                  />
                  <input
                    type="url"
                    value={nodeUrl}
                    onChange={(e) => setNodeUrl(e.target.value)}
                    placeholder="https://my-node.example.com/hook"
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-cyan-400 focus:outline-none dark:border-white/10 dark:bg-[#10141F] dark:text-white"
                  />
                  <select
                    value={nodeKind}
                    onChange={(e) => setNodeKind(e.target.value as 'server' | 'webhook' | 'smart_device')}
                    aria-label="Node Type"
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-cyan-400 focus:outline-none dark:border-white/10 dark:bg-[#10141F] dark:text-white"
                  >
                    <option value="server">Server / API</option>
                    <option value="webhook">Automation Webhook</option>
                    <option value="smart_device">Smart Device Gateway</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <input
                    type="password"
                    value={nodeToken}
                    onChange={(e) => setNodeToken(e.target.value)}
                    placeholder="Optional Bearer token (stored encrypted on server)"
                    className="min-w-[240px] flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-cyan-400 focus:outline-none dark:border-white/10 dark:bg-[#10141F] dark:text-white"
                  />
                  <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={ownerConfirmed}
                      onChange={(e) => setOwnerConfirmed(e.target.checked)}
                      className="rounded border-slate-300 text-cyan-500"
                    />
                    <span>I own or am authorized to manage this endpoint</span>
                  </label>
                  <button
                    type="submit"
                    disabled={loading || !nodeName.trim() || !nodeUrl.trim() || !ownerConfirmed}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-45 whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Node</span>
                  </button>
                </div>
              </form>

              <div className="mt-4 space-y-2.5">
                {meshNodes.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-200 py-5 text-center text-xs text-slate-500 dark:border-white/10 dark:text-slate-400">
                    No authorized nodes registered yet.
                  </p>
                ) : (
                  meshNodes.map((node) => {
                    const busy = meshBusyId === node.id;
                    return (
                      <div
                        key={node.id}
                        className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs dark:border-white/10 dark:bg-[#090B10] sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-slate-900 dark:text-white">
                            <span className="font-semibold">{node.name}</span>
                            <span className="text-slate-400">·</span>
                            <span className="font-mono text-[11px] text-cyan-600 dark:text-cyan-300">{node.kind}</span>
                            {node.tokenConfigured && (
                              <>
                                <span className="text-slate-400">·</span>
                                <span className="text-[11px] text-emerald-600 dark:text-emerald-400">Auth Token Saved</span>
                              </>
                            )}
                          </div>
                          <p className="truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {node.url}
                          </p>
                          {node.lastStatus && (
                            <p className={`font-mono text-[11px] tabular-nums ${node.lastStatus.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}`}>
                              {node.lastStatus.message}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handlePingNode(node.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-cyan-400 dark:border-white/10 dark:bg-[#10141F] dark:text-slate-200 disabled:opacity-45"
                          >
                            {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Activity className="h-3 w-3 text-cyan-400" />}
                            <span>Ping</span>
                          </button>

                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              value={dispatchCmdByNode[node.id] || ''}
                              onChange={(e) =>
                                setDispatchCmdByNode((prev) => ({ ...prev, [node.id]: e.target.value }))
                              }
                              placeholder="command..."
                              className="w-28 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-cyan-400 focus:outline-none dark:border-white/10 dark:bg-[#10141F] dark:text-white"
                            />
                            <button
                              type="button"
                              disabled={busy || !(dispatchCmdByNode[node.id] || '').trim()}
                              onClick={() => void handleDispatchNode(node.id)}
                              aria-label={`Send command to ${node.name}`}
                              className="inline-flex items-center gap-1 rounded-lg bg-cyan-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-cyan-500 disabled:opacity-45"
                            >
                              <Send className="h-3 w-3" />
                            </button>
                          </div>

                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDeleteNode(node.id)}
                            aria-label={`Remove ${node.name}`}
                            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:text-rose-500 dark:border-white/10 dark:bg-[#10141F] dark:text-slate-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}

        {activeTool === 'code' && (
          <form onSubmit={runCodeReview} className="space-y-4">
            <input
              type="text"
              value={codeFocus}
              onChange={(e) => setCodeFocus(e.target.value)}
              placeholder="Audit focus (bugs, security, performance...)"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-cyan-400 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
            />
            <textarea
              rows={7}
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              placeholder="Paste source code to review..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-900 focus:border-cyan-400 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
            />
            <button
              type="submit"
              disabled={loading || !codeInput.trim()}
              className="inline-flex items-center gap-2 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-45"
            >
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Run Code Audit</span>
            </button>
            {codeResult && (
              <div className="zara-prose mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-white/10 dark:bg-[#090B10]">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{codeResult}</ReactMarkdown>
              </div>
            )}
          </form>
        )}

        {activeTool === 'translate' && (
          <form onSubmit={runTranslate} className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Target Language:</span>
              <select
                value={targetLang}
                onChange={(e) => setTargetLang(e.target.value as 'Bengali' | 'English' | 'Banglish')}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-white/10 dark:bg-[#090B10] dark:text-white"
              >
                <option value="Bengali">Bengali (বাংলা)</option>
                <option value="English">English</option>
                <option value="Banglish">Banglish</option>
              </select>
            </div>
            <textarea
              rows={4}
              value={translateInput}
              onChange={(e) => setTranslateInput(e.target.value)}
              placeholder="Enter text to translate..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-900 focus:border-cyan-400 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
            />
            <button
              type="submit"
              disabled={loading || !translateInput.trim()}
              className="inline-flex items-center gap-2 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-45"
            >
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Translate</span>
            </button>
            {translateResult && (
              <div className="zara-prose mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-white/10 dark:bg-[#090B10]">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{translateResult}</ReactMarkdown>
              </div>
            )}
          </form>
        )}

        {activeTool === 'plan' && (
          <form onSubmit={runPlanGoal} className="space-y-4">
            <input
              type="text"
              value={goalInput}
              onChange={(e) => setGoalInput(e.target.value)}
              placeholder="Describe your goal (e.g., Launch ZARA Android Companion beta this week)"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-cyan-400 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={addToTasks}
                  onChange={(e) => setAddToTasks(e.target.checked)}
                  className="rounded border-slate-300 text-cyan-500"
                />
                <span>Also add generated steps to Dashboard Tasks</span>
              </label>
              <button
                type="submit"
                disabled={loading || !goalInput.trim()}
                className="inline-flex items-center gap-2 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-45"
              >
                {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Build Action Plan</span>
              </button>
            </div>
            {planResult && (
              <div className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-white/10 dark:bg-[#090B10]">
                {planResult.planSummary && (
                  <p className="text-sm font-medium text-slate-800 dark:text-cyan-200">
                    {planResult.planSummary}
                  </p>
                )}
                <div className="space-y-2">
                  {planResult.steps.map((step, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg border border-slate-200 bg-white p-3 text-xs dark:border-white/10 dark:bg-[#10141F]"
                    >
                      <div className="flex items-center justify-between gap-2 font-semibold text-slate-900 dark:text-white">
                        <span>{idx + 1}. {step.title}</span>
                        <span className="font-mono text-[10px] uppercase text-cyan-500">
                          {step.priority} {step.dueLabel ? `· ${step.dueLabel}` : ''}
                        </span>
                      </div>
                      <p className="mt-1 text-slate-600 dark:text-slate-300">{step.notes}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </form>
        )}

        {activeTool === 'visual' && (
          <form onSubmit={runVisualBlueprint} className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={visualPrompt}
                onChange={(e) => setVisualPrompt(e.target.value)}
                placeholder="Architecture or concept to diagram (e.g., Multi-brain failover pipeline)"
                className="min-w-[240px] flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-cyan-400 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
              />
              <button
                type="submit"
                disabled={loading || !visualPrompt.trim()}
                className="inline-flex items-center gap-2 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-45 whitespace-nowrap"
              >
                {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                <span>Generate Blueprint</span>
              </button>
            </div>
            {blueprint && (
              <div className="mt-4 space-y-4 rounded-xl border border-cyan-400/25 bg-[#060D1C] p-5 text-slate-100">
                <div>
                  <h2 className="font-display text-lg font-semibold text-cyan-300">{blueprint.title}</h2>
                  <p className="text-xs text-slate-400">{blueprint.subtitle}</p>
                </div>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  {[0, 1, 2].map((tier) => (
                    <div key={tier} className="space-y-2">
                      <p className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                        Tier {tier + 1}
                      </p>
                      {blueprint.nodes
                        .filter((n) => n.tier === tier)
                        .map((node) => (
                          <div
                            key={node.id}
                            className="rounded-xl border border-cyan-400/30 bg-[#0A1428] p-3 text-xs"
                          >
                            <p className="font-semibold text-white">{node.label}</p>
                            <p className="mt-1 text-slate-300">{node.detail}</p>
                          </div>
                        ))}
                    </div>
                  ))}
                </div>
                {blueprint.spokenSummary && (
                  <p className="rounded-lg border border-white/10 bg-black/25 p-3 text-xs text-cyan-100">
                    {blueprint.spokenSummary}
                  </p>
                )}
              </div>
            )}
          </form>
        )}

        {activeTool === 'media' && (
          <form onSubmit={runMediaGenerate} className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setMediaKind('image')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
                  mediaKind === 'image'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'border border-slate-200 text-slate-600 dark:border-white/10 dark:text-slate-300'
                }`}
              >
                <ImageIcon className="h-3.5 w-3.5" />
                <span>Image</span>
              </button>
              <button
                type="button"
                onClick={() => setMediaKind('video')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
                  mediaKind === 'video'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'border border-slate-200 text-slate-600 dark:border-white/10 dark:text-slate-300'
                }`}
              >
                <Video className="h-3.5 w-3.5" />
                <span>Video</span>
              </button>

              <select
                value={mediaRatio}
                onChange={(e) => setMediaRatio(e.target.value)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-white/10 dark:bg-[#090B10] dark:text-white"
              >
                <option value="16:9">16:9</option>
                <option value="1:1">1:1</option>
                <option value="9:16">9:16</option>
              </select>

              {mediaKind === 'video' && (
                <select
                  value={mediaDuration}
                  onChange={(e) => setMediaDuration(e.target.value as '5s' | '10s')}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-white/10 dark:bg-[#090B10] dark:text-white"
                >
                  <option value="5s">5 seconds</option>
                  <option value="10s">10 seconds</option>
                </select>
              )}
            </div>

            <textarea
              rows={3}
              value={mediaPrompt}
              onChange={(e) => setMediaPrompt(e.target.value)}
              placeholder={`Describe the ${mediaKind} scene (uses configured external OpenAI/OmniRoute/FreeLLMAPI media route)...`}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-900 focus:border-cyan-400 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
            />
            <button
              type="submit"
              disabled={loading || !mediaPrompt.trim()}
              className="inline-flex items-center gap-2 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-45"
            >
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Generate {mediaKind === 'image' ? 'Image' : 'Video'}</span>
            </button>

            {generatedImageUrl && (
              <div className="mt-4 overflow-hidden rounded-xl border border-white/10">
                <img src={generatedImageUrl} alt="Generated media" className="max-h-96 w-full object-contain bg-black" />
              </div>
            )}
            {generatedVideoUrl && (
              <div className="mt-4 overflow-hidden rounded-xl border border-white/10">
                <video src={generatedVideoUrl} controls className="max-h-96 w-full bg-black" />
              </div>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
