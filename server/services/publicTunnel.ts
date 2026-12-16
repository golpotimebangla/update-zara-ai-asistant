import { spawn, type ChildProcess } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { PublicTunnelStatus } from '../../src/types.js';

const DATA_DIR = process.env.ZARA_DATA_DIR?.trim()
  ? path.resolve(process.env.ZARA_DATA_DIR.trim())
  : path.resolve(process.cwd(), 'data');
const BIN_DIR = path.join(DATA_DIR, 'bin');

let activeProc: ChildProcess | null = null;
let stopRequested = false;
let state: PublicTunnelStatus = {
  provider: 'none',
  status: 'stopped',
};
let statusListener: ((next: PublicTunnelStatus) => void) | null = null;

export function setPublicTunnelListener(cb: (next: PublicTunnelStatus) => void): void {
  statusListener = cb;
}

function setState(patch: Partial<PublicTunnelStatus>): PublicTunnelStatus {
  state = { ...state, ...patch };
  statusListener?.({ ...state });
  return { ...state };
}

export function getPublicTunnelStatus(): PublicTunnelStatus {
  return { ...state };
}

export function isLoopbackUrl(rawUrl: string | undefined): boolean {
  if (!rawUrl) return true;
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    return (
      host === '127.0.0.1' ||
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '[::1]'
    );
  } catch {
    return true;
  }
}

export function getLanUrls(port: number): string[] {
  const ifaces = os.networkInterfaces();
  const urls: string[] = [];
  for (const entries of Object.values(ifaces)) {
    if (!entries) continue;
    for (const addr of entries) {
      if (addr.family === 'IPv4' && !addr.internal) {
        urls.push(`http://${addr.address}:${port}`);
      }
    }
  }
  return Array.from(new Set(urls));
}

function getLocalCloudflaredPath(): string {
  const exeName = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
  return path.join(BIN_DIR, exeName);
}

function getOfficialCloudflaredDownloadUrl(): string | null {
  const arch = process.arch;
  if (process.platform === 'win32') {
    return arch === 'ia32'
      ? 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-386.exe'
      : 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe';
  }
  if (process.platform === 'linux') {
    if (arch === 'arm64') {
      return 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-arm64';
    }
    if (arch === 'arm') {
      return 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-arm';
    }
    return 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64';
  }
  if (process.platform === 'darwin') {
    return arch === 'arm64'
      ? 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-darwin-arm64.tgz'
      : 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-darwin-amd64.tgz';
  }
  return null;
}

function commandExistsInPath(cmd: string): Promise<boolean> {
  return new Promise((resolve) => {
    const proc = spawn(cmd, ['--version'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    proc.on('error', () => resolve(false));
    proc.on('exit', (code) => resolve(code === 0));
  });
}

async function resolveCloudflaredExecutable(): Promise<string | null> {
  if (await commandExistsInPath('cloudflared')) {
    return 'cloudflared';
  }
  const localBin = getLocalCloudflaredPath();
  if (fs.existsSync(localBin)) {
    return localBin;
  }

  const downloadUrl = getOfficialCloudflaredDownloadUrl();
  if (!downloadUrl || downloadUrl.endsWith('.tgz')) {
    return null;
  }

  setState({
    provider: 'cloudflared',
    status: 'installing',
    error: undefined,
  });

  try {
    fs.mkdirSync(BIN_DIR, { recursive: true });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 90_000);
    const resp = await fetch(downloadUrl, {
      redirect: 'follow',
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.length < 1_000_000) {
      throw new Error('Downloaded cloudflared binary appeared incomplete.');
    }
    const tmpPath = `${localBin}.tmp`;
    fs.writeFileSync(tmpPath, buf);
    if (process.platform !== 'win32') {
      fs.chmodSync(tmpPath, 0o755);
    }
    fs.renameSync(tmpPath, localBin);
    return localBin;
  } catch (err) {
    setState({
      provider: 'none',
      status: 'error',
      error: `Could not install cloudflared automatically: ${err instanceof Error ? err.message : 'download failed'}`,
    });
    return null;
  }
}

function spawnCloudflaredQuickTunnel(bin: string, localPort: number): Promise<PublicTunnelStatus> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (next: PublicTunnelStatus) => {
      if (settled) return;
      settled = true;
      resolve(next);
    };

    const proc = spawn(
      bin,
      ['tunnel', '--url', `http://127.0.0.1:${localPort}`, '--no-autoupdate'],
      {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      },
    );
    activeProc = proc;
    setState({
      provider: 'cloudflared',
      status: 'starting',
      publicUrl: undefined,
      error: undefined,
    });

    const timeout = setTimeout(() => {
      if (!settled && activeProc === proc) {
        try {
          proc.kill();
        } catch {
          // ignore
        }
        finish(
          setState({
            provider: 'cloudflared',
            status: 'error',
            error: 'Timed out waiting for public HTTPS tunnel URL.',
          }),
        );
      }
    }, 30_000);

    let lastOutput = '';
    const inspectChunk = (chunk: Buffer) => {
      const text = chunk.toString('utf-8');
      lastOutput = (lastOutput + '\n' + text).slice(-1200);
      const match = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i.exec(text);
      if (match) {
        clearTimeout(timeout);
        finish(
          setState({
            provider: 'cloudflared',
            status: 'running',
            publicUrl: match[0],
            startedAt: new Date().toISOString(),
            error: undefined,
          }),
        );
      }
    };

    proc.stdout?.on('data', inspectChunk);
    proc.stderr?.on('data', inspectChunk);

    proc.on('error', (err) => {
      clearTimeout(timeout);
      if (activeProc === proc) activeProc = null;
      finish(
        setState({
          provider: 'cloudflared',
          status: 'error',
          publicUrl: undefined,
          error: err.message,
        }),
      );
    });

    proc.on('exit', (code) => {
      clearTimeout(timeout);
      if (activeProc === proc) activeProc = null;
      if (stopRequested) {
        finish(
          setState({
            provider: 'none',
            status: 'stopped',
            publicUrl: undefined,
            error: undefined,
          }),
        );
        return;
      }
      const nextErr =
        code === 0
          ? 'Public tunnel closed.'
          : lastOutput.trim().split('\n').pop()?.slice(0, 180) ||
            `Tunnel exited with code ${code ?? 'unknown'}.`;
      finish(
        setState({
          provider: 'cloudflared',
          status: 'error',
          publicUrl: undefined,
          error: nextErr,
        }),
      );
    });
  });
}

function spawnSshLocalhostRunTunnel(localPort: number): Promise<PublicTunnelStatus> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (next: PublicTunnelStatus) => {
      if (settled) return;
      settled = true;
      resolve(next);
    };

    const proc = spawn(
      'ssh',
      [
        '-o',
        'StrictHostKeyChecking=no',
        '-o',
        'ServerAliveInterval=30',
        '-o',
        'ExitOnForwardFailure=yes',
        '-R',
        `80:127.0.0.1:${localPort}`,
        'nokey@localhost.run',
      ],
      {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      },
    );
    activeProc = proc;
    setState({
      provider: 'ssh_localhost_run',
      status: 'starting',
      publicUrl: undefined,
      error: undefined,
    });

    const timeout = setTimeout(() => {
      if (!settled && activeProc === proc) {
        try {
          proc.kill();
        } catch {
          // ignore
        }
        finish(
          setState({
            provider: 'ssh_localhost_run',
            status: 'error',
            error: 'Timed out waiting for SSH public tunnel URL.',
          }),
        );
      }
    }, 22_000);

    const inspectChunk = (chunk: Buffer) => {
      const text = chunk.toString('utf-8');
      const match = /https:\/\/[a-z0-9.-]+\.(?:lhr\.life|localhost\.run)/i.exec(text);
      if (match) {
        clearTimeout(timeout);
        finish(
          setState({
            provider: 'ssh_localhost_run',
            status: 'running',
            publicUrl: match[0],
            startedAt: new Date().toISOString(),
            error: undefined,
          }),
        );
      }
    };

    proc.stdout?.on('data', inspectChunk);
    proc.stderr?.on('data', inspectChunk);

    proc.on('error', (err) => {
      clearTimeout(timeout);
      if (activeProc === proc) activeProc = null;
      finish(
        setState({
          provider: 'none',
          status: 'error',
          publicUrl: undefined,
          error: err.message,
        }),
      );
    });

    proc.on('exit', () => {
      clearTimeout(timeout);
      if (activeProc === proc) activeProc = null;
      finish(
        setState({
          provider: 'none',
          status: stopRequested ? 'stopped' : 'error',
          publicUrl: undefined,
          error: stopRequested ? undefined : 'Public tunnel disconnected.',
        }),
      );
    });
  });
}

export async function startPublicTunnel(localPort: number): Promise<PublicTunnelStatus> {
  if (activeProc && state.status === 'running' && state.publicUrl) {
    return getPublicTunnelStatus();
  }
  stopPublicTunnel();
  stopRequested = false;

  const cfBin = await resolveCloudflaredExecutable();
  if (cfBin) {
    const cfResult = await spawnCloudflaredQuickTunnel(cfBin, localPort);
    if (cfResult.status === 'running' && cfResult.publicUrl) {
      return cfResult;
    }
  }

  if (await commandExistsInPath('ssh')) {
    const sshResult = await spawnSshLocalhostRunTunnel(localPort);
    if (sshResult.status === 'running' && sshResult.publicUrl) {
      return sshResult;
    }
  }

  return setState({
    status: 'error',
    publicUrl: undefined,
    error:
      state.error ||
      'Unable to establish a public HTTPS tunnel. Use a Public Cloud Relay URL or verify internet access.',
  });
}

export function stopPublicTunnel(): PublicTunnelStatus {
  stopRequested = true;
  if (activeProc) {
    try {
      activeProc.kill();
    } catch {
      // ignore
    }
    activeProc = null;
  }
  return setState({
    provider: 'none',
    status: 'stopped',
    publicUrl: undefined,
    error: undefined,
  });
}
