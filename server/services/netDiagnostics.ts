import dns from 'node:dns/promises';
import net from 'node:net';
import tls from 'node:tls';
import { getStore, makeId, saveStore } from '../store.js';
import {
  deleteMeshNodeToken,
  getMeshNodeToken,
  saveMeshNodeToken,
} from './secretsVault.js';
import type { AuthorizedMeshNode, NetDiagnosticsReport } from '../../src/types.js';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata.goog',
  'metadata.azure.internal',
]);

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true; // 0.0.0.0/8, 10.0.0.0/8, 127.0.0.0/8
  if (a === 169 && b === 254) return true; // Link-local / Cloud metadata 169.254.0.0/16
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true;
  if (a === 198 && (b === 18 || b === 19 || (b === 51 && parts[2] === 100))) return true;
  if (a === 203 && b === 0 && parts[2] === 113) return true;
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().split('%')[0];
  const ver = net.isIP(ip);
  if (ver === 4) {
    return isPrivateIpv4(ip);
  }
  if (ver === 6) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('::ffff:')) {
      return isPrivateIpv4(ip.slice(7));
    }
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // Unique local fc00::/7
    if (ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) {
      return true; // Link-local fe80::/10
    }
    if (ip.startsWith('ff')) return true; // Multicast
    return false;
  }
  return true;
}

export async function assertSafePublicUrl(rawInput: string): Promise<{
  parsed: URL;
  resolvedIps: string[];
}> {
  let candidate = String(rawInput || '').trim();
  if (!candidate) {
    throw new Error('Please enter a valid domain or https:// URL.');
  }
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('Invalid URL or domain format.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// endpoints are permitted.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Embedded URL credentials are not allowed.');
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) {
    throw new Error('Hostname is required.');
  }
  if (
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    throw new Error('Local, internal, and cloud-metadata hostnames are blocked for safety.');
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Private, loopback, and reserved IP ranges are blocked.');
    }
    return { parsed, resolvedIps: [host] };
  }

  let lookups: Array<{ address: string; family: number }>;
  try {
    lookups = await dns.lookup(host, { all: true, verbatim: true });
  } catch {
    throw new Error(`DNS resolution failed for ${host}.`);
  }

  if (!lookups.length) {
    throw new Error(`No DNS records resolved for ${host}.`);
  }

  for (const rec of lookups) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error('Resolved endpoint points to a private or reserved network address.');
    }
  }

  return {
    parsed,
    resolvedIps: [...new Set(lookups.map((l) => l.address))],
  };
}

async function inspectTlsCertificate(hostname: string, port: number): Promise<NetDiagnosticsReport['tls'] | undefined> {
  return new Promise((resolve) => {
    const socket = tls.connect(
      {
        host: hostname,
        port,
        servername: net.isIP(hostname) ? undefined : hostname,
        rejectUnauthorized: false,
      },
      () => {
        try {
          const cert = socket.getPeerCertificate();
          const protocol = socket.getProtocol() || 'TLS';
          const authorized = socket.authorized;
          socket.end();
          if (!cert || !cert.valid_to) {
            resolve(undefined);
            return;
          }
          const validToDate = new Date(cert.valid_to);
          const daysRemaining = Math.floor((validToDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
          const issuer = String(cert.issuer?.O || cert.issuer?.CN || 'Unknown Issuer');
          const subject = String(cert.subject?.CN || hostname);
          resolve({
            valid: authorized && daysRemaining > 0,
            issuer,
            subject,
            validTo: validToDate.toISOString(),
            daysRemaining,
            protocol,
          });
        } catch {
          socket.destroy();
          resolve(undefined);
        }
      },
    );

    socket.setTimeout(5500, () => {
      socket.destroy();
      resolve(undefined);
    });
    socket.on('error', () => {
      socket.destroy();
      resolve(undefined);
    });
  });
}

async function fetchPublicSafe(
  startUrl: URL,
  init: RequestInit,
  maxRedirects = 2,
): Promise<{ response: Response; latencyMs: number; finalUrl: string }> {
  let currentUrl = startUrl;
  const startedAt = Date.now();

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const res = await fetch(currentUrl.toString(), {
      ...init,
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (location && hop < maxRedirects) {
        await res.body?.cancel().catch(() => {});
        const nextUrl = new URL(location, currentUrl);
        if (nextUrl.origin !== currentUrl.origin && init.headers) {
          const sanitized = new Headers(init.headers);
          sanitized.delete('authorization');
          init = { ...init, headers: sanitized };
        }
        const verified = await assertSafePublicUrl(nextUrl.toString());
        currentUrl = verified.parsed;
        continue;
      }
    }

    return {
      response: res,
      latencyMs: Date.now() - startedAt,
      finalUrl: currentUrl.toString(),
    };
  }

  throw new Error('Too many redirects while probing endpoint.');
}

export async function runPublicDiagnostics(target: string): Promise<NetDiagnosticsReport> {
  const { parsed, resolvedIps } = await assertSafePublicUrl(target);
  const hostname = parsed.hostname;

  const [aRes, aaaaRes, mxRes, txtRes, dmarcRes, tlsInfo, httpProbe] = await Promise.all([
    dns.resolve4(hostname).catch(() => [] as string[]),
    dns.resolve6(hostname).catch(() => [] as string[]),
    dns.resolveMx(hostname).catch(() => [] as Array<{ exchange: string; priority: number }>),
    dns.resolveTxt(hostname).catch(() => [] as string[][]),
    dns.resolveTxt(`_dmarc.${hostname}`).catch(() => [] as string[][]),
    parsed.protocol === 'https:'
      ? inspectTlsCertificate(hostname, parsed.port ? Number(parsed.port) : 443)
      : Promise.resolve(undefined),
    fetchPublicSafe(parsed, {
      method: 'GET',
      headers: {
        'User-Agent': 'ULTRON-ZARA-Diagnostics/1.0',
        Accept: 'text/html,application/json;q=0.9,*/*;q=0.8',
      },
    }),
  ]);

  const spfRecords = txtRes.map((chunks) => chunks.join('')).filter((s) => /v=spf1/i.test(s));
  const dmarcRecords = dmarcRes.map((chunks) => chunks.join('')).filter((s) => /v=dmarc1/i.test(s));
  const headers = httpProbe.response.headers;

  // Drain response body safely without buffering large payloads
  try {
    await httpProbe.response.body?.cancel();
  } catch {
    // Ignore stream cancellation error
  }

  return {
    targetUrl: httpProbe.finalUrl,
    hostname,
    resolvedIps,
    dns: {
      a: aRes.slice(0, 8),
      aaaa: aaaaRes.slice(0, 6),
      mx: mxRes.slice(0, 6).sort((x, y) => x.priority - y.priority),
      hasSpf: spfRecords.length > 0,
      hasDmarc: dmarcRecords.length > 0,
    },
    tls: tlsInfo,
    http: {
      ok: httpProbe.response.ok,
      status: httpProbe.response.status,
      statusText: httpProbe.response.statusText || '',
      latencyMs: httpProbe.latencyMs,
      server: headers.get('server') || undefined,
      securityHeaders: {
        hsts: headers.has('strict-transport-security'),
        csp: headers.has('content-security-policy'),
        xContentTypeOptions: headers.has('x-content-type-options'),
        xFrameOptions: headers.has('x-frame-options'),
        referrerPolicy: headers.has('referrer-policy'),
      },
    },
    checkedAt: new Date().toISOString(),
  };
}

export function listMeshNodes(): AuthorizedMeshNode[] {
  return getStore().meshNodes;
}

export async function registerMeshNode(input: {
  name: string;
  url: string;
  kind?: 'server' | 'webhook' | 'smart_device';
  bearerToken?: string;
  ownerConfirmed: boolean;
}): Promise<AuthorizedMeshNode> {
  if (!input.ownerConfirmed) {
    throw new Error('Please confirm that you own or are authorized to manage this endpoint.');
  }
  const cleanName = String(input.name || '').trim().slice(0, 60);
  if (!cleanName) {
    throw new Error('Node name is required.');
  }

  const { parsed } = await assertSafePublicUrl(input.url);
  const kind =
    input.kind === 'webhook' || input.kind === 'smart_device' ? input.kind : 'server';

  const id = makeId('node');
  const token = String(input.bearerToken || '').trim();
  if (token) {
    saveMeshNodeToken(id, token);
  }

  const node: AuthorizedMeshNode = {
    id,
    name: cleanName,
    url: parsed.toString(),
    kind,
    tokenConfigured: Boolean(token),
    createdAt: new Date().toISOString(),
  };

  const db = getStore();
  db.meshNodes.unshift(node);
  saveStore();
  return node;
}

export function removeMeshNode(id: string): boolean {
  const db = getStore();
  const idx = db.meshNodes.findIndex((n) => n.id === id);
  if (idx === -1) return false;
  db.meshNodes.splice(idx, 1);
  saveStore();
  deleteMeshNodeToken(id);
  return true;
}

export async function pingMeshNode(nodeId: string): Promise<AuthorizedMeshNode> {
  const db = getStore();
  const node = db.meshNodes.find((n) => n.id === nodeId);
  if (!node) {
    throw new Error('Authorized node not found.');
  }

  const { parsed } = await assertSafePublicUrl(node.url);
  const token = getMeshNodeToken(node.id);
  const headers: Record<string, string> = {
    'User-Agent': 'ULTRON-ZARA-Mesh/1.0',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  try {
    const { response, latencyMs } = await fetchPublicSafe(parsed, {
      method: 'GET',
      headers,
    });
    try {
      await response.body?.cancel();
    } catch {
      // Ignore stream cancel
    }
    node.lastStatus = {
      ok: response.ok,
      statusCode: response.status,
      latencyMs,
      checkedAt: new Date().toISOString(),
      message: `HTTP ${response.status} (${latencyMs} ms)`,
    };
  } catch (err) {
    node.lastStatus = {
      ok: false,
      checkedAt: new Date().toISOString(),
      message: err instanceof Error ? err.message : 'Ping failed',
    };
  }

  saveStore();
  return node;
}

export async function dispatchMeshCommand(input: {
  nodeId: string;
  command: string;
  payload?: Record<string, unknown>;
}): Promise<{
  ok: boolean;
  node: AuthorizedMeshNode;
  statusCode?: number;
  latencyMs?: number;
  responsePreview?: string;
}> {
  const db = getStore();
  const node = db.meshNodes.find((n) => n.id === input.nodeId);
  if (!node) {
    throw new Error('Authorized node not found.');
  }
  const cleanCmd = String(input.command || '').trim().slice(0, 120);
  if (!cleanCmd) {
    throw new Error('Command name is required.');
  }

  const { parsed } = await assertSafePublicUrl(node.url);
  const token = getMeshNodeToken(node.id);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'ULTRON-ZARA-Mesh/1.0',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const bodyJson = JSON.stringify({
    source: 'ULTRON-ZARA',
    nodeId: node.id,
    command: cleanCmd,
    payload: input.payload ?? {},
    timestamp: new Date().toISOString(),
  });
  if (Buffer.byteLength(bodyJson, 'utf-8') > 16 * 1024) {
    throw new Error('Command payload exceeds the 16 KB safety limit.');
  }

  try {
    const { response, latencyMs } = await fetchPublicSafe(
      parsed,
      {
        method: 'POST',
        headers,
        body: bodyJson,
      },
      0,
    );
    const rawText = (await response.text()).slice(0, 600);
    node.lastStatus = {
      ok: response.ok,
      statusCode: response.status,
      latencyMs,
      checkedAt: new Date().toISOString(),
      message: `Dispatched "${cleanCmd}" · HTTP ${response.status}`,
    };
    saveStore();
    return {
      ok: response.ok,
      node,
      statusCode: response.status,
      latencyMs,
      responsePreview: rawText || undefined,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Dispatch failed';
    node.lastStatus = {
      ok: false,
      checkedAt: new Date().toISOString(),
      message: msg,
    };
    saveStore();
    throw new Error(msg);
  }
}
