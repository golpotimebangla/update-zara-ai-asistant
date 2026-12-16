import { execFile, spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import {
  GEMINI_CHAT_MODEL,
  GEMINI_FALLBACK_MODEL,
  isGeminiConfigured,
  withGeminiKeyFailover,
} from '../gemini.js';
import { getStore, makeId, saveStore } from '../store.js';
import type {
  PcActionRecord,
  PcAutomationStep,
  PcControlPermissionsConfig,
  PcControlStatus,
  PcEnvironmentInfo,
  PcInstalledApp,
  PcRunningWindow,
} from '../../src/types.js';

const execFileAsync = promisify(execFile);

const IS_WINDOWS = process.platform === 'win32';

const PROTECTED_PROCESS_NAMES = new Set([
  'csrss',
  'wininit',
  'lsass',
  'smss',
  'services',
  'svchost',
  'winlogon',
  'dwm',
  'system',
  'idle',
  'registry',
  'explorer',
  'systemd',
  'init',
  'launchd',
  'kernel_task',
]);

const BUILTIN_WINDOWS_APPS: PcInstalledApp[] = [
  { name: 'Notepad', launchTarget: 'notepad.exe', source: 'builtin' },
  { name: 'Calculator', launchTarget: 'calc.exe', source: 'builtin' },
  { name: 'Paint', launchTarget: 'mspaint.exe', source: 'builtin' },
  { name: 'File Explorer', launchTarget: 'explorer.exe', source: 'builtin' },
  { name: 'Command Prompt', launchTarget: 'cmd.exe', source: 'builtin' },
  { name: 'Windows PowerShell', launchTarget: 'powershell.exe', source: 'builtin' },
  { name: 'Task Manager', launchTarget: 'taskmgr.exe', source: 'builtin' },
  { name: 'Snipping Tool', launchTarget: 'snippingtool.exe', source: 'builtin' },
  { name: 'WordPad / Write', launchTarget: 'write.exe', source: 'builtin' },
];

const APP_ALIAS_MAP: Record<string, string[]> = {
  notepad: ['notepad', 'notepad.exe'],
  calculator: ['calc', 'calculator', 'calc.exe'],
  calc: ['calc', 'calculator', 'calc.exe'],
  paint: ['paint', 'mspaint', 'mspaint.exe'],
  chrome: ['google chrome', 'chrome', 'chrome.exe'],
  edge: ['microsoft edge', 'msedge', 'msedge.exe'],
  firefox: ['mozilla firefox', 'firefox', 'firefox.exe'],
  word: ['word', 'microsoft word', 'winword', 'winword.exe'],
  excel: ['excel', 'microsoft excel', 'excel.exe'],
  powerpoint: ['powerpoint', 'microsoft powerpoint', 'powerpnt', 'powerpnt.exe'],
  photoshop: ['adobe photoshop', 'photoshop', 'photoshop.exe'],
  premiere: ['adobe premiere', 'premiere pro', 'adobe premiere pro.exe'],
  illustrator: ['adobe illustrator', 'illustrator', 'illustrator.exe'],
  vscode: ['visual studio code', 'vs code', 'code', 'code.exe'],
  vlc: ['vlc media player', 'vlc', 'vlc.exe'],
  obs: ['obs studio', 'obs64', 'obs64.exe', 'obs32.exe'],
  explorer: ['file explorer', 'explorer', 'explorer.exe'],
  terminal: ['windows terminal', 'wt', 'powershell', 'cmd'],
  whatsapp: ['whatsapp'],
  telegram: ['telegram', 'telegram desktop'],
  discord: ['discord'],
  spotify: ['spotify'],
  capcut: ['capcut', 'capcut.exe'],
  davinci: ['davinci resolve', 'resolve.exe'],
  blender: ['blender', 'blender.exe'],
  zoom: ['zoom', 'zoom.exe'],
  teams: ['microsoft teams', 'ms-teams', 'teams'],
  winrar: ['winrar', 'winrar.exe'],
  '7zip': ['7-zip', '7zfm.exe'],
  potplayer: ['potplayer', 'potplayermini64.exe'],
  kmplayer: ['kmplayer', 'kmplayer.exe'],
  acrobat: ['adobe acrobat', 'acrobat', 'acrobat.exe'],
  foxit: ['foxit pdf reader', 'foxitreader.exe'],
  'notepad++': ['notepad++', 'notepad++.exe'],
  sublime: ['sublime text', 'sublime_text.exe'],
  settings: ['ms-settings:', 'settings'],
  control: ['control.exe', 'control panel'],
  store: ['ms-windows-store:', 'microsoft store'],
  camera: ['microsoft.windows.camera:', 'camera'],
};

interface ElectronShellBridge {
  openPath?: (targetPath: string) => Promise<string>;
  openExternal?: (targetUrl: string) => Promise<void>;
}

function getElectronShellBridge(): ElectronShellBridge | undefined {
  return (globalThis as { __zaraElectronShell?: ElectronShellBridge }).__zaraElectronShell;
}

function spawnDetachedVisible(command: string, args: string[]): void {
  const child = spawn(command, args, {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  child.unref();
}

function recordPcAction(entry: Omit<PcActionRecord, 'id' | 'createdAt'>): PcActionRecord {
  const db = getStore();
  const record: PcActionRecord = {
    id: makeId('pc'),
    createdAt: new Date().toISOString(),
    ...entry,
  };
  db.pcControl.actionLogs.unshift(record);
  db.pcControl.actionLogs = db.pcControl.actionLogs.slice(0, 60);
  saveStore();
  return record;
}

export function getPcPermissions(): PcControlPermissionsConfig {
  return getStore().pcControl.permissions;
}

export function updatePcPermissions(
  patch: Partial<PcControlPermissionsConfig>,
): PcControlPermissionsConfig {
  const db = getStore();
  const cur = db.pcControl.permissions;
  db.pcControl.permissions = {
    pcControlEnabled:
      typeof patch.pcControlEnabled === 'boolean' ? patch.pcControlEnabled : cur.pcControlEnabled,
    allowAppLaunchAndClose:
      typeof patch.allowAppLaunchAndClose === 'boolean'
        ? patch.allowAppLaunchAndClose
        : cur.allowAppLaunchAndClose,
    allowGuiAutomation:
      typeof patch.allowGuiAutomation === 'boolean' ? patch.allowGuiAutomation : cur.allowGuiAutomation,
    allowFileSystem:
      typeof patch.allowFileSystem === 'boolean' ? patch.allowFileSystem : cur.allowFileSystem,
    allowTerminalCommands:
      typeof patch.allowTerminalCommands === 'boolean'
        ? patch.allowTerminalCommands
        : cur.allowTerminalCommands,
  };
  saveStore();
  return db.pcControl.permissions;
}

function assertPermission(flag: keyof PcControlPermissionsConfig, label: string): void {
  const perms = getPcPermissions();
  if (!perms.pcControlEnabled) {
    throw new Error('PC Control master switch is currently disabled in PC Control Hub.');
  }
  if (!perms[flag]) {
    throw new Error(`Permission "${label}" is disabled in PC Control Hub.`);
  }
}

async function execPowerShellEncoded(
  scriptBody: string,
  payload?: unknown,
  timeoutMs = 20_000,
): Promise<{ stdout: string; stderr: string }> {
  if (!IS_WINDOWS) {
    throw new Error('Windows PowerShell engine is only available when running on Windows PC.');
  }
  const payloadB64 = Buffer.from(JSON.stringify(payload ?? {}), 'utf8').toString('base64');
  const fullScript = [
    '$ErrorActionPreference = "Stop"',
    "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8",
    `$payloadJson = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${payloadB64}'))`,
    '$payload = if ($payloadJson) { $payloadJson | ConvertFrom-Json } else { $null }',
    scriptBody,
  ].join('\n');

  const encodedCommand = Buffer.from(fullScript, 'utf16le').toString('base64');
  const { stdout, stderr } = await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodedCommand],
    {
      timeout: timeoutMs,
      maxBuffer: 20 * 1024 * 1024,
      windowsHide: true,
    },
  );
  return {
    stdout: String(stdout || '').trim(),
    stderr: String(stderr || '').trim(),
  };
}

export async function getPcEnvironmentInfo(): Promise<PcEnvironmentInfo> {
  const homeDir = os.homedir();
  const userInfo = os.userInfo();
  const info: PcEnvironmentInfo = {
    platform: process.platform,
    isWindows: IS_WINDOWS,
    hostname: os.hostname(),
    username: userInfo.username || 'user',
    arch: process.arch,
    totalMemoryGb: Number((os.totalmem() / (1024 ** 3)).toFixed(1)),
    freeMemoryGb: Number((os.freemem() / (1024 ** 3)).toFixed(1)),
    homeDir,
    desktopDir: path.join(homeDir, 'Desktop'),
    documentsDir: path.join(homeDir, 'Documents'),
    downloadsDir: path.join(homeDir, 'Downloads'),
  };

  if (IS_WINDOWS) {
    try {
      const { stdout } = await execPowerShellEncoded(`
        Add-Type -AssemblyName System.Windows.Forms
        Add-Type @"
          using System;
          using System.Runtime.InteropServices;
          public class ZaraDpi {
            [DllImport("user32.dll")]
            public static extern bool SetProcessDPIAware();
          }
"@
        [void][ZaraDpi]::SetProcessDPIAware()
        $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
        @{ width = $bounds.Width; height = $bounds.Height } | ConvertTo-Json -Compress
      `, {}, 8000);
      const parsed = JSON.parse(stdout) as { width?: number; height?: number };
      if (parsed.width && parsed.height) {
        info.screenWidth = parsed.width;
        info.screenHeight = parsed.height;
      }
    } catch {
      // Screen bounds optional
    }
  }
  return info;
}

export async function getPcStatus(): Promise<PcControlStatus> {
  const db = getStore();
  return {
    environment: await getPcEnvironmentInfo(),
    permissions: db.pcControl.permissions,
    recentLogs: db.pcControl.actionLogs.slice(0, 25),
  };
}

export async function listInstalledApps(query?: string, maxResults = 150): Promise<PcInstalledApp[]> {
  assertPermission('allowAppLaunchAndClose', 'App Launch & Close');
  const needle = String(query || '').trim().toLowerCase();
  const map = new Map<string, PcInstalledApp>();

  const addApp = (app: PcInstalledApp) => {
    const cleanName = app.name.trim();
    if (!cleanName) return;
    const key = cleanName.toLowerCase();
    if (!map.has(key)) {
      map.set(key, { ...app, name: cleanName });
    }
  };

  if (IS_WINDOWS) {
    for (const builtin of BUILTIN_WINDOWS_APPS) addApp(builtin);

    try {
      const { stdout } = await execPowerShellEncoded(`
        $apps = @()
        try {
          Get-StartApps | ForEach-Object {
            if ($_.Name -and $_.AppID) {
              $apps += [PSCustomObject]@{
                name = $_.Name
                appId = $_.AppID
                launchTarget = "shell:AppsFolder\\" + $_.AppID
                source = "start_apps"
              }
            }
          }
        } catch {}

        $appPathsKeys = @(
          "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\*",
          "HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\*"
        )
        foreach ($ap in $appPathsKeys) {
          try {
            Get-ItemProperty $ap -ErrorAction SilentlyContinue | ForEach-Object {
              $exePath = $_.'(default)'
              if ($exePath) {
                $cleanExe = ([string]$exePath).Trim('"')
                if (Test-Path $cleanExe) {
                  $base = [System.IO.Path]::GetFileNameWithoutExtension($cleanExe)
                  $apps += [PSCustomObject]@{
                    name = $base
                    appId = ""
                    launchTarget = $cleanExe
                    source = "registry"
                  }
                }
              }
            }
          } catch {}
        }

        $smDirs = @(
          [Environment]::GetFolderPath("CommonPrograms"),
          [Environment]::GetFolderPath("Programs"),
          [Environment]::GetFolderPath("DesktopDirectory"),
          [Environment]::GetFolderPath("CommonDesktopDirectory")
        ) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -Unique
        foreach ($dir in $smDirs) {
          try {
            Get-ChildItem -Path $dir -Filter "*.lnk" -Recurse -ErrorAction SilentlyContinue | ForEach-Object {
              if ($_.BaseName -notmatch 'uninstall|remove|readme|help') {
                $apps += [PSCustomObject]@{
                  name = $_.BaseName
                  appId = ""
                  launchTarget = $_.FullName
                  source = "shortcut"
                }
              }
            }
          } catch {}
        }

        $regPaths = @(
          "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*",
          "HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*",
          "HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*"
        )
        foreach ($rp in $regPaths) {
          try {
            Get-ItemProperty $rp -ErrorAction SilentlyContinue | ForEach-Object {
              $dn = $_.DisplayName
              if ($dn -and $_.DisplayIcon) {
                $target = ($_.DisplayIcon -replace ',\\d+$','').Trim('"')
                if ($target -match '\\.exe$' -and $target -notmatch 'unins|uninstall|setup|updater' -and (Test-Path $target)) {
                  $apps += [PSCustomObject]@{
                    name = $dn
                    appId = ""
                    launchTarget = $target
                    source = "registry"
                  }
                }
              }
            }
          } catch {}
        }

        $apps | ConvertTo-Json -Depth 3 -Compress
      `, {}, 15_000);

      if (stdout) {
        const rawList = JSON.parse(stdout) as Array<{
          name?: string;
          appId?: string;
          launchTarget?: string;
          source?: string;
        }>;
        const arr = Array.isArray(rawList) ? rawList : [rawList];
        for (const item of arr) {
          if (!item?.name) continue;
          addApp({
            name: String(item.name),
            appId: item.appId ? String(item.appId) : undefined,
            launchTarget: String(item.launchTarget || item.name),
            source:
              item.source === 'registry'
                ? 'registry'
                : item.source === 'shortcut'
                  ? 'shortcut'
                  : 'start_apps',
          });
        }
      }
    } catch {
      // Fallback to built-ins if registry scan partially restricted
    }
  } else {
    const desktopDirs = ['/usr/share/applications', path.join(os.homedir(), '.local/share/applications')];
    for (const dir of desktopDirs) {
      try {
        if (!fs.existsSync(dir)) continue;
        for (const file of fs.readdirSync(dir)) {
          if (!file.endsWith('.desktop')) continue;
          const content = fs.readFileSync(path.join(dir, file), 'utf8');
          const nameMatch = /^Name=(.+)$/m.exec(content);
          const execMatch = /^Exec=(.+)$/m.exec(content);
          if (nameMatch?.[1] && execMatch?.[1]) {
            addApp({
              name: nameMatch[1].trim(),
              launchTarget: execMatch[1].replace(/%[fFuUdDnNickvm]/g, '').trim(),
              source: 'desktop_entry',
            });
          }
        }
      } catch {
        // Ignore inaccessible dirs
      }
    }
  }

  let list = Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  if (needle) {
    list = list.filter(
      (a) =>
        a.name.toLowerCase().includes(needle) ||
        a.launchTarget.toLowerCase().includes(needle) ||
        (a.appId && a.appId.toLowerCase().includes(needle)),
    );
  }
  return list.slice(0, Math.max(1, maxResults));
}

export async function listRunningWindows(): Promise<PcRunningWindow[]> {
  assertPermission('allowAppLaunchAndClose', 'App Launch & Close');

  if (IS_WINDOWS) {
    const { stdout } = await execPowerShellEncoded(`
      $procs = Get-Process | Where-Object { $_.MainWindowTitle -and $_.MainWindowTitle.Trim().Length -gt 0 } |
        Select-Object Id, ProcessName, MainWindowTitle, Responding, @{Name='MemoryMb';Expression={[math]::Round($_.WorkingSet64 / 1MB, 1)}}, @{Name='ExePath';Expression={ try { $_.Path } catch { '' } }}
      if (-not $procs) { "[]" } else { @($procs) | ConvertTo-Json -Depth 3 -Compress }
    `, {}, 10_000);
    if (!stdout || stdout === '[]') return [];
    const parsed = JSON.parse(stdout) as Array<{
      Id?: number;
      ProcessName?: string;
      MainWindowTitle?: string;
      Responding?: boolean;
      MemoryMb?: number;
      ExePath?: string;
    }>;
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    return arr
      .filter((p) => p && typeof p.Id === 'number')
      .map((p) => ({
        pid: Number(p.Id),
        processName: String(p.ProcessName || 'process'),
        windowTitle: String(p.MainWindowTitle || ''),
        memoryMb: Number(p.MemoryMb || 0),
        responding: p.Responding !== false,
        executablePath: p.ExePath ? String(p.ExePath) : undefined,
      }));
  }

  // Non-Windows inspection
  const { stdout } = await execFileAsync('ps', ['-eo', 'pid=,rss=,comm='], { timeout: 5000 });
  return String(stdout || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 40)
    .map((line) => {
      const parts = line.split(/\s+/);
      const pid = Number(parts[0] || 0);
      const rssKb = Number(parts[1] || 0);
      const comm = parts.slice(2).join(' ') || 'process';
      return {
        pid,
        processName: comm,
        windowTitle: comm,
        memoryMb: Number((rssKb / 1024).toFixed(1)),
      };
    })
    .filter((x) => x.pid > 0);
}

function getWindowsDriveRoots(): string[] {
  if (!IS_WINDOWS) return [];
  const roots: string[] = [];
  for (let code = 67; code <= 90; code++) {
    const drive = `${String.fromCharCode(code)}:\\`;
    try {
      if (fs.existsSync(drive)) roots.push(drive);
    } catch {
      // Ignore unavailable drive letters
    }
  }
  return roots;
}

function getKnownUserFolders(): {
  desktop: string[];
  documents: string[];
  downloads: string[];
  pictures: string[];
  music: string[];
  videos: string[];
  home: string;
} {
  const home = path.resolve(os.homedir());
  const oneDrive = path.join(home, 'OneDrive');
  const existing = (candidates: string[]) =>
    [...new Set(candidates.map((c) => path.resolve(c)))].filter((c) => {
      try {
        return fs.existsSync(c) && fs.statSync(c).isDirectory();
      } catch {
        return false;
      }
    });

  return {
    home,
    desktop: existing([path.join(home, 'Desktop'), path.join(oneDrive, 'Desktop')]),
    documents: existing([path.join(home, 'Documents'), path.join(oneDrive, 'Documents')]),
    downloads: existing([path.join(home, 'Downloads'), path.join(oneDrive, 'Downloads')]),
    pictures: existing([path.join(home, 'Pictures'), path.join(oneDrive, 'Pictures')]),
    music: existing([path.join(home, 'Music'), path.join(oneDrive, 'Music')]),
    videos: existing([path.join(home, 'Videos'), path.join(oneDrive, 'Videos')]),
  };
}

function resolveUserAllowedPaths(): string[] {
  const db = getStore();
  const home = path.resolve(os.homedir());
  const drives = IS_WINDOWS ? getWindowsDriveRoots() : [];
  return [
    home,
    ...drives,
    ...db.pcControl.allowedBasePaths.map((p) => path.resolve(p)),
  ];
}

function isSensitiveOrSystemPath(resolvedPath: string): boolean {
  const lower = resolvedPath.toLowerCase();
  const blockedSubstrings = [
    `${path.sep}windows${path.sep}system32`,
    `${path.sep}windows${path.sep}syswow64`,
    `${path.sep}secrets.json`,
    `${path.sep}session.key`,
    `${path.sep}zara-store.json`,
    `${path.sep}.env`,
  ];
  if (blockedSubstrings.some((b) => lower.includes(b))) return true;
  const baseName = path.basename(lower);
  if (baseName === '.env' || baseName.startsWith('.env.') || baseName === 'secrets.json') {
    return true;
  }
  return false;
}

export function resolveConfinedPath(rawInput: string, preferExisting = true): string {
  let clean = String(rawInput || '').trim().replace(/^["']+|["']+$/g, '');
  const folders = getKnownUserFolders();
  const home = folders.home;

  const pickSpecial = (candidates: string[], fallbackName: string, subPath = '') => {
    const fallback = path.join(home, fallbackName, subPath);
    if (!preferExisting) return candidates[0] ? path.join(candidates[0], subPath) : fallback;
    for (const dir of candidates) {
      const candidatePath = subPath ? path.join(dir, subPath) : dir;
      if (fs.existsSync(candidatePath)) return candidatePath;
    }
    return candidates[0] ? path.join(candidates[0], subPath) : fallback;
  };

  if (!clean || clean === '~') {
    clean = home;
  } else if (clean.startsWith('~/') || clean.startsWith('~\\')) {
    clean = path.join(home, clean.slice(2));
  } else if (/^desktop([\\/].*)?$/i.test(clean)) {
    const sub = clean.replace(/^desktop[\\/]?/i, '');
    clean = pickSpecial(folders.desktop, 'Desktop', sub);
  } else if (/^documents?([\\/].*)?$/i.test(clean)) {
    const sub = clean.replace(/^documents?[\\/]?/i, '');
    clean = pickSpecial(folders.documents, 'Documents', sub);
  } else if (/^downloads?([\\/].*)?$/i.test(clean)) {
    const sub = clean.replace(/^downloads?[\\/]?/i, '');
    clean = pickSpecial(folders.downloads, 'Downloads', sub);
  } else if (/^pictures?([\\/].*)?$/i.test(clean)) {
    const sub = clean.replace(/^pictures?[\\/]?/i, '');
    clean = pickSpecial(folders.pictures, 'Pictures', sub);
  } else if (/^music([\\/].*)?$/i.test(clean)) {
    const sub = clean.replace(/^music[\\/]?/i, '');
    clean = pickSpecial(folders.music, 'Music', sub);
  } else if (/^videos?([\\/].*)?$/i.test(clean)) {
    const sub = clean.replace(/^videos?[\\/]?/i, '');
    clean = pickSpecial(folders.videos, 'Videos', sub);
  } else if (/^[a-z]:$/i.test(clean)) {
    clean = `${clean}\\`;
  } else if (!path.isAbsolute(clean)) {
    const searchDirs = [
      ...folders.desktop,
      ...folders.downloads,
      ...folders.documents,
      ...folders.pictures,
      ...folders.videos,
      ...folders.music,
      home,
    ];
    let found = '';
    if (preferExisting) {
      for (const base of searchDirs) {
        const candidate = path.join(base, clean);
        if (fs.existsSync(candidate)) {
          found = candidate;
          break;
        }
      }
    }
    clean = found || path.join(folders.desktop[0] || home, clean);
  }

  const resolved = path.resolve(clean);
  if (isSensitiveOrSystemPath(resolved)) {
    throw new Error('Access to system or sensitive credential files is blocked for safety.');
  }
  const allowedRoots = resolveUserAllowedPaths();
  const insideAllowed = allowedRoots.some(
    (root) => resolved === root || resolved.startsWith(root.endsWith(path.sep) ? root : root + path.sep),
  );
  if (!insideAllowed) {
    throw new Error(
      `Path "${resolved}" is outside your allowed user directories (${home}).`,
    );
  }
  return resolved;
}

export interface FoundLocalEntry {
  name: string;
  path: string;
  kind: 'file' | 'dir';
  sizeBytes: number;
  modifiedAt: string;
}

export function findLocalFiles(
  query: string,
  opts?: { folder?: string; kind?: 'all' | 'file' | 'dir'; limit?: number },
): FoundLocalEntry[] {
  assertPermission('allowFileSystem', 'File System');
  const q = String(query || '').trim().toLowerCase();
  if (!q) throw new Error('File or folder search query is required.');

  const folders = getKnownUserFolders();
  const limit = Math.min(Math.max(Number(opts?.limit || 25), 1), 60);
  const kindFilter = opts?.kind || 'all';

  let roots: string[];
  if (opts?.folder?.trim()) {
    roots = [resolveConfinedPath(opts.folder.trim(), true)];
  } else {
    const extraDrives = IS_WINDOWS
      ? getWindowsDriveRoots().filter((d) => !d.toLowerCase().startsWith('c:'))
      : [];
    roots = [
      ...folders.desktop,
      ...folders.downloads,
      ...folders.documents,
      ...folders.pictures,
      ...folders.videos,
      ...folders.music,
      folders.home,
      ...extraDrives,
    ];
  }
  roots = [...new Set(roots.map((r) => path.resolve(r)))].filter((r) => {
    try {
      return fs.existsSync(r) && fs.statSync(r).isDirectory();
    } catch {
      return false;
    }
  });

  const skipDirs = new Set([
    'node_modules',
    '.git',
    '$recycle.bin',
    'system volume information',
    'appdata',
    'windows',
    'program files',
    'program files (x86)',
    'programdata',
    '.cache',
    '.npm',
  ]);

  const seen = new Set<string>();
  const matches: Array<FoundLocalEntry & { score: number }> = [];
  const startedAt = Date.now();

  const walk = (dir: string, depth: number, maxDepth: number) => {
    if (Date.now() - startedAt > 3500 || matches.length >= limit * 3) return;
    let dirents: fs.Dirent[];
    try {
      dirents = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const d of dirents) {
      if (Date.now() - startedAt > 3500) break;
      const fullPath = path.join(dir, d.name);
      const lowerName = d.name.toLowerCase();
      if (isSensitiveOrSystemPath(fullPath)) continue;

      const isDir = d.isDirectory();
      const entryKind: 'file' | 'dir' = isDir ? 'dir' : 'file';

      if (kindFilter === 'all' || kindFilter === entryKind) {
        const stem = path.parse(lowerName).name;
        let score = 0;
        if (lowerName === q || stem === q) score = 100;
        else if (lowerName.startsWith(q)) score = 80;
        else if (lowerName.includes(q)) score = 60;
        else if (
          q
            .split(/\s+/)
            .filter(Boolean)
            .every((tok) => lowerName.includes(tok))
        ) {
          score = 45;
        }

        if (score > 0 && !seen.has(fullPath.toLowerCase())) {
          seen.add(fullPath.toLowerCase());
          let sizeBytes = 0;
          let modifiedAt = '';
          try {
            const st = fs.statSync(fullPath);
            sizeBytes = isDir ? 0 : st.size;
            modifiedAt = st.mtime.toISOString();
          } catch {
            // Ignore stat failure
          }
          matches.push({
            name: d.name,
            path: fullPath,
            kind: entryKind,
            sizeBytes,
            modifiedAt,
            score: score - depth * 3,
          });
        }
      }

      if (isDir && depth < maxDepth && !skipDirs.has(lowerName) && !lowerName.startsWith('.')) {
        const isRootDrive = /^[a-z]:\\$/i.test(dir);
        walk(fullPath, depth + 1, isRootDrive ? 2 : maxDepth);
      }
    }
  };

  for (const root of roots) {
    walk(root, 0, root === folders.home ? 2 : 4);
  }

  matches.sort((a, b) => b.score - a.score || a.path.length - b.path.length);
  return matches.slice(0, limit).map(({ score: _score, ...rest }) => rest);
}

export async function openLocalFileOrFolder(
  pathOrQuery: string,
  preferredApp?: string,
  requestedBy = 'ZARA Assistant',
): Promise<{ ok: boolean; openedPath: string; kind: 'file' | 'dir'; method: string }> {
  const raw = String(pathOrQuery || '').trim().replace(/^["']+|["']+$/g, '');
  if (!raw) throw new Error('File path, folder name, or search keyword is required.');

  if (/^https?:\/\//i.test(raw)) {
    const out = await openSoftware(raw, undefined, requestedBy);
    return { ok: true, openedPath: out.launched, kind: 'file', method: out.method };
  }

  assertPermission('allowFileSystem', 'File System');

  let resolvedTarget = '';
  // Try direct/special folder resolution first
  try {
    const candidate = resolveConfinedPath(raw, true);
    if (fs.existsSync(candidate)) {
      resolvedTarget = candidate;
    }
  } catch (err) {
    // Re-throw security errors immediately
    if (err instanceof Error && err.message.includes('blocked for safety')) {
      throw err;
    }
  }

  // Fallback: intelligent search across Desktop, OneDrive, Downloads, Documents, Pictures, Videos, Drives
  if (!resolvedTarget) {
    const found = findLocalFiles(raw, { limit: 5 });
    if (found.length > 0) {
      resolvedTarget = found[0].path;
    }
  }

  if (!resolvedTarget || !fs.existsSync(resolvedTarget)) {
    throw new Error(
      `ফাইল বা ফোল্ডারটি খুঁজে পাওয়া যায়নি: "${raw}". অনুগ্রহ করে সঠিক নাম বা পথ (যেমন Desktop/${raw} বা D:\\...) বলুন।`,
    );
  }

  const stat = fs.statSync(resolvedTarget);
  const kind: 'file' | 'dir' = stat.isDirectory() ? 'dir' : 'file';

  if (preferredApp?.trim()) {
    const launched = await openSoftware(preferredApp.trim(), resolvedTarget, requestedBy);
    return {
      ok: true,
      openedPath: resolvedTarget,
      kind,
      method: `app:${launched.launched}`,
    };
  }

  let method = 'system_shell';
  const electronShell = getElectronShellBridge();

  if (electronShell?.openPath) {
    const shellErr = await electronShell.openPath(resolvedTarget);
    if (shellErr) {
      throw new Error(`Unable to open "${resolvedTarget}": ${shellErr}`);
    }
    method = 'electron_shell';
  } else if (IS_WINDOWS) {
    if (kind === 'dir') {
      spawnDetachedVisible('explorer.exe', [resolvedTarget]);
      method = 'windows_explorer';
    } else {
      await execPowerShellEncoded(
        `
          $target = [string]$payload.path
          if (-not (Test-Path -LiteralPath $target)) {
            throw "Target does not exist: $target"
          }
          Start-Process -FilePath $target -WindowStyle Normal
        `,
        { path: resolvedTarget },
        15_000,
      );
      method = 'windows_start_process';
    }
  } else {
    const cmd = process.platform === 'darwin' ? 'open' : 'xdg-open';
    await execFileAsync(cmd, [resolvedTarget], { timeout: 10_000 });
    method = cmd;
  }

  recordPcAction({
    action: kind === 'dir' ? 'open_folder' : 'open_file',
    target: resolvedTarget,
    status: 'completed',
    summary: `Opened ${kind === 'dir' ? 'folder' : 'file'}: ${path.basename(resolvedTarget) || resolvedTarget}`,
    requestedBy,
  });

  return { ok: true, openedPath: resolvedTarget, kind, method };
}

export async function openSoftware(
  appQuery: string,
  argsOrFile?: string,
  requestedBy = 'ZARA Assistant',
): Promise<{ ok: boolean; launched: string; method: string; note?: string }> {
  assertPermission('allowAppLaunchAndClose', 'App Launch & Close');
  const raw = String(appQuery || '').trim().replace(/^["']+|["']+$/g, '');
  if (!raw) throw new Error('Software name or URL is required.');

  // URL opening (http/https only)
  if (/^https?:\/\//i.test(raw)) {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Only http:// and https:// URLs are allowed.');
    }
    const electronShell = getElectronShellBridge();
    if (electronShell?.openExternal) {
      await electronShell.openExternal(parsed.toString());
    } else if (IS_WINDOWS) {
      await execPowerShellEncoded(`Start-Process -FilePath $payload.url`, { url: parsed.toString() });
    } else {
      await execFileAsync(process.platform === 'darwin' ? 'open' : 'xdg-open', [parsed.toString()]);
    }
    recordPcAction({
      action: 'open_url',
      target: parsed.toString(),
      status: 'completed',
      summary: `Opened URL: ${parsed.toString()}`,
      requestedBy,
    });
    return { ok: true, launched: parsed.toString(), method: 'default_browser' };
  }

  // If user actually passed a local file, folder, or drive path to pc_open_app, open it directly!
  const looksLikeFolderKeyword = /^(desktop|documents?|downloads?|pictures?|music|videos?|[a-z]:[\\/]?)$/i.test(raw);
  const looksLikeFileExtension =
    /\.(pdf|docx?|xlsx?|pptx?|txt|md|csv|json|png|jpe?g|webp|gif|mp4|mkv|avi|mov|mp3|wav|zip|rar|7z|html?|py|js|ts|tsx)$/i.test(
      raw,
    );
  const hasPathSeparator = /[\\/]/.test(raw) && !/^shell:/i.test(raw);
  if (!argsOrFile && (looksLikeFolderKeyword || looksLikeFileExtension || hasPathSeparator)) {
    try {
      const fileRes = await openLocalFileOrFolder(raw, undefined, requestedBy);
      return { ok: true, launched: fileRes.openedPath, method: fileRes.method };
    } catch (pathErr) {
      if (looksLikeFolderKeyword || looksLikeFileExtension) {
        throw pathErr;
      }
      if (pathErr instanceof Error && pathErr.message.includes('blocked for safety')) {
        throw pathErr;
      }
    }
  }

  const findExactLocalFallback = (): FoundLocalEntry | undefined => {
    try {
      const hits = findLocalFiles(raw, { limit: 3 });
      const lowerRaw = raw.toLowerCase();
      return hits.find(
        (h) =>
          h.name.toLowerCase() === lowerRaw ||
          path.parse(h.name).name.toLowerCase() === lowerRaw,
      );
    } catch {
      return undefined;
    }
  };

  if (!IS_WINDOWS) {
    const installed = await listInstalledApps(raw);
    const match = installed[0];
    if (!match) {
      if (!argsOrFile) {
        const localFallback = findExactLocalFallback();
        if (localFallback) {
          const fileRes = await openLocalFileOrFolder(localFallback.path, undefined, requestedBy);
          return { ok: true, launched: fileRes.openedPath, method: fileRes.method };
        }
      }
      throw new Error(
        `Running on ${process.platform}: "${raw}" could not be launched in this cloud/Linux environment. Install the ZARA Windows .exe on your Windows PC for full Windows software launch.`,
      );
    }
    const parts = match.launchTarget.split(/\s+/).filter(Boolean);
    await execFileAsync(parts[0], parts.slice(1));
    recordPcAction({
      action: 'open_app',
      target: match.name,
      status: 'completed',
      summary: `Opened ${match.name}`,
      requestedBy,
    });
    return { ok: true, launched: match.name, method: 'desktop_entry' };
  }

  // Windows intelligent app resolution (full catalog without 150-entry truncation)
  const lower = raw.toLowerCase();
  const aliasCandidates = APP_ALIAS_MAP[lower] || [raw];
  const installed = await listInstalledApps(undefined, 2000);

  let matchedApp: PcInstalledApp | undefined;
  for (const cand of aliasCandidates) {
    const c = cand.toLowerCase();
    matchedApp =
      installed.find((a) => a.name.toLowerCase() === c) ||
      installed.find((a) => a.launchTarget.toLowerCase() === c) ||
      installed.find((a) => a.name.toLowerCase().startsWith(c)) ||
      installed.find((a) => a.name.toLowerCase().includes(c));
    if (matchedApp) break;
  }

  let safeArgFile = '';
  if (argsOrFile?.trim()) {
    const trimmedArg = argsOrFile.trim();
    const resolvedArg = resolveConfinedPath(trimmedArg, true);
    if (fs.existsSync(resolvedArg)) {
      safeArgFile = resolvedArg;
    } else {
      const searchHits = findLocalFiles(trimmedArg, { limit: 1 });
      safeArgFile = searchHits[0]?.path || resolvedArg;
    }
  }

  if (matchedApp?.appId && !safeArgFile) {
    spawnDetachedVisible('explorer.exe', [`shell:AppsFolder\\${matchedApp.appId}`]);
    recordPcAction({
      action: 'open_app',
      target: matchedApp.name,
      status: 'completed',
      summary: `Opened ${matchedApp.name} via StartApps`,
      requestedBy,
    });
    return { ok: true, launched: matchedApp.name, method: 'start_apps' };
  }

  const launchTarget =
    matchedApp?.launchTarget ||
    aliasCandidates.find((c) => c.endsWith('.exe') || c.endsWith(':')) ||
    raw;

  let stdout = '';
  try {
    const psRes = await execPowerShellEncoded(
      `
        $target = [string]$payload.target
        $argFile = [string]$payload.argFile
        if ($target -like "shell:AppsFolder\\*") {
          Start-Process "explorer.exe" -ArgumentList $target
          @{ ok = $true; method = "apps_folder" } | ConvertTo-Json -Compress
          exit 0
        }
        if ($target -match '^[a-zA-Z0-9._-]+:$') {
          Start-Process $target
          @{ ok = $true; method = "uri_protocol" } | ConvertTo-Json -Compress
          exit 0
        }
        $resolvedExe = $null
        if (Test-Path -LiteralPath $target) {
          $resolvedExe = $target
        } else {
          $cmdInfo = Get-Command $target -ErrorAction SilentlyContinue
          if ($cmdInfo) { $resolvedExe = $cmdInfo.Source }
        }
        if (-not $resolvedExe) {
          throw "Software '$target' was not found on this Windows PC."
        }
        if ($argFile) {
          Start-Process -FilePath $resolvedExe -ArgumentList ('"' + $argFile + '"') -WindowStyle Normal
        } else {
          Start-Process -FilePath $resolvedExe -WindowStyle Normal
        }
        @{ ok = $true; method = "start_process"; exe = $resolvedExe } | ConvertTo-Json -Compress
      `,
      { target: launchTarget, argFile: safeArgFile },
    );
    stdout = psRes.stdout;
  } catch (psErr) {
    if (!matchedApp && !argsOrFile) {
      const localFallback = findExactLocalFallback();
      if (localFallback) {
        const fileRes = await openLocalFileOrFolder(localFallback.path, undefined, requestedBy);
        return { ok: true, launched: fileRes.openedPath, method: fileRes.method };
      }
    }
    throw psErr;
  }

  recordPcAction({
    action: 'open_app',
    target: matchedApp?.name || raw,
    status: 'completed',
    summary: `Opened ${matchedApp?.name || raw}${safeArgFile ? ` with ${path.basename(safeArgFile)}` : ''}`,
    requestedBy,
  });

  return {
    ok: true,
    launched: matchedApp?.name || raw,
    method: stdout ? 'windows_shell' : 'start_process',
  };
}

export async function focusWindow(
  target: string,
  requestedBy = 'ZARA Assistant',
): Promise<{ ok: boolean; windowTitle: string; pid: number }> {
  assertPermission('allowGuiAutomation', 'GUI & Screen Automation');
  if (!IS_WINDOWS) {
    throw new Error('Window focusing is supported on Windows PC hosts.');
  }
  const needle = String(target || '').trim();
  if (!needle) throw new Error('Window title or process name is required.');

  const { stdout } = await execPowerShellEncoded(
    `
      Add-Type @"
        using System;
        using System.Runtime.InteropServices;
        public class ZaraWin {
          [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
          [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
        }
"@
      $q = ([string]$payload.query).ToLower()
      $proc = Get-Process | Where-Object {
        $_.MainWindowHandle -ne 0 -and (
          $_.MainWindowTitle.ToLower().Contains($q) -or
          $_.ProcessName.ToLower().Contains($q)
        )
      } | Select-Object -First 1
      if (-not $proc) {
        throw "No open window matched '$($payload.query)'."
      }
      [void][ZaraWin]::ShowWindow($proc.MainWindowHandle, 9)
      [void][ZaraWin]::SetForegroundWindow($proc.MainWindowHandle)
      @{ pid = $proc.Id; title = $proc.MainWindowTitle; process = $proc.ProcessName } | ConvertTo-Json -Compress
    `,
    { query: needle },
  );

  const info = JSON.parse(stdout) as { pid: number; title: string };
  recordPcAction({
    action: 'focus_window',
    target: info.title,
    status: 'completed',
    summary: `Focused window "${info.title}"`,
    requestedBy,
  });
  return { ok: true, windowTitle: info.title, pid: info.pid };
}

export async function closeSoftware(
  target: string,
  force = false,
  requestedBy = 'ZARA Assistant',
): Promise<{ ok: boolean; closed: string[]; mode: 'graceful' | 'force' }> {
  assertPermission('allowAppLaunchAndClose', 'App Launch & Close');
  const query = String(target || '').trim().toLowerCase();
  if (!query) throw new Error('Software name, window title, or PID is required.');

  if (PROTECTED_PROCESS_NAMES.has(query.replace(/\.exe$/i, ''))) {
    throw new Error(`Closing critical system process "${target}" is blocked for safety.`);
  }

  if (!IS_WINDOWS) {
    throw new Error('Closing desktop software is supported when running on Windows PC.');
  }

  const { stdout } = await execPowerShellEncoded(
    `
      $q = [string]$payload.query
      $force = [bool]$payload.force
      $selfPid = [int]$payload.selfPid
      $parentPid = [int]$payload.parentPid
      $protected = @('csrss','wininit','lsass','smss','services','svchost','winlogon','dwm','system','idle','registry','explorer')

      $matches = @()
      if ($q -match '^\\d+$') {
        $pidVal = [int]$q
        $matches = Get-Process -Id $pidVal -ErrorAction SilentlyContinue
      } else {
        $matches = Get-Process | Where-Object {
          ($_.ProcessName -and $_.ProcessName.ToLower().Contains($q)) -or
          ($_.MainWindowTitle -and $_.MainWindowTitle.ToLower().Contains($q))
        }
      }

      $closed = @()
      foreach ($p in $matches) {
        if ($p.Id -eq $selfPid -or $p.Id -eq $parentPid) { continue }
        if ($protected -contains $p.ProcessName.ToLower()) { continue }
        if ($force) {
          Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
        } else {
          if ($p.MainWindowHandle -ne 0) {
            [void]$p.CloseMainWindow()
          } else {
            Stop-Process -Id $p.Id -ErrorAction SilentlyContinue
          }
        }
        $closed += "$($p.ProcessName) (PID $($p.Id))"
      }
      @{ closed = $closed } | ConvertTo-Json -Depth 3 -Compress
    `,
    {
      query,
      force,
      selfPid: process.pid,
      parentPid: process.ppid || 0,
    },
  );

  const parsed = JSON.parse(stdout || '{"closed":[]}') as { closed?: string[] | string };
  const closedList = Array.isArray(parsed.closed)
    ? parsed.closed
    : parsed.closed
      ? [parsed.closed]
      : [];

  if (closedList.length === 0) {
    throw new Error(`No closeable running software matched "${target}".`);
  }

  recordPcAction({
    action: 'close_app',
    target,
    status: 'completed',
    summary: `Closed ${closedList.join(', ')} (${force ? 'force' : 'graceful'})`,
    requestedBy,
  });

  return { ok: true, closed: closedList, mode: force ? 'force' : 'graceful' };
}

export async function captureScreenPng(): Promise<{
  ok: boolean;
  width: number;
  height: number;
  mimeType: 'image/png';
  base64Png: string;
  dataUrl: string;
}> {
  assertPermission('allowGuiAutomation', 'GUI & Screen Automation');
  if (!IS_WINDOWS) {
    throw new Error('Live desktop screen capture is available when running on Windows PC.');
  }

  const { stdout } = await execPowerShellEncoded(
    `
      Add-Type -AssemblyName System.Windows.Forms
      Add-Type -AssemblyName System.Drawing
      Add-Type @"
        using System;
        using System.Runtime.InteropServices;
        public class ZaraScreenDpi {
          [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
        }
"@
      [void][ZaraScreenDpi]::SetProcessDPIAware()
      $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
      $bmp = New-Object System.Drawing.Bitmap($bounds.Width, $bounds.Height)
      $graphics = [System.Drawing.Graphics]::FromImage($bmp)
      $graphics.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
      $ms = New-Object System.IO.MemoryStream
      $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
      $b64 = [Convert]::ToBase64String($ms.ToArray())
      $ms.Dispose()
      $graphics.Dispose()
      $bmp.Dispose()
      @{ width = $bounds.Width; height = $bounds.Height; base64 = $b64 } | ConvertTo-Json -Compress
    `,
    {},
    15_000,
  );

  const parsed = JSON.parse(stdout) as { width: number; height: number; base64: string };
  return {
    ok: true,
    width: parsed.width,
    height: parsed.height,
    mimeType: 'image/png',
    base64Png: parsed.base64,
    dataUrl: `data:image/png;base64,${parsed.base64}`,
  };
}

export async function performGuiSteps(
  steps: PcAutomationStep[],
  requestedBy = 'ZARA Assistant',
): Promise<{ ok: boolean; stepsExecuted: number; details: string[] }> {
  assertPermission('allowGuiAutomation', 'GUI & Screen Automation');
  if (!IS_WINDOWS) {
    throw new Error('Mouse & keyboard GUI automation is available when running on Windows PC.');
  }
  if (!Array.isArray(steps) || steps.length === 0) {
    throw new Error('At least one GUI automation step is required.');
  }

  const bounded = steps.slice(0, 25).map((step) => {
    if (step.type === 'wait') {
      return { ...step, ms: Math.min(Math.max(Number(step.ms || 250), 50), 10_000) };
    }
    return step;
  });

  const { stdout } = await execPowerShellEncoded(
    `
      Add-Type -AssemblyName System.Windows.Forms
      Add-Type @"
        using System;
        using System.Runtime.InteropServices;
        public class ZaraInput {
          [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
          [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
          [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);
          [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
          [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
          [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
        }
"@
      [void][ZaraInput]::SetProcessDPIAware()

      function Get-Vk([string]$token) {
        switch ($token.ToLower()) {
          'ctrl' { return 0x11 }
          'control' { return 0x11 }
          'alt' { return 0x12 }
          'shift' { return 0x10 }
          'win' { return 0x5B }
          'enter' { return 0x0D }
          'return' { return 0x0D }
          'tab' { return 0x09 }
          'esc' { return 0x1B }
          'escape' { return 0x1B }
          'space' { return 0x20 }
          'backspace' { return 0x08 }
          'delete' { return 0x2E }
          'del' { return 0x2E }
          'home' { return 0x24 }
          'end' { return 0x23 }
          'pageup' { return 0x21 }
          'pagedown' { return 0x22 }
          'left' { return 0x25 }
          'up' { return 0x26 }
          'right' { return 0x27 }
          'down' { return 0x28 }
          'f1' { return 0x70 }
          'f2' { return 0x71 }
          'f3' { return 0x72 }
          'f4' { return 0x73 }
          'f5' { return 0x74 }
          'f6' { return 0x75 }
          'f7' { return 0x76 }
          'f8' { return 0x77 }
          'f9' { return 0x78 }
          'f10' { return 0x79 }
          'f11' { return 0x7A }
          'f12' { return 0x7B }
          default {
            if ($token.Length -eq 1) {
              $ch = [char]$token.ToUpper()[0]
              return [byte]$ch
            }
            return 0
          }
        }
      }

      function Send-Combo([string]$combo) {
        $parts = $combo -split '\\+' | ForEach-Object { $_.Trim() } | Where-Object { $_ }
        $vks = @()
        foreach ($p in $parts) {
          $vk = Get-Vk $p
          if ($vk -gt 0) { $vks += [byte]$vk }
        }
        foreach ($vk in $vks) {
          [ZaraInput]::keybd_event($vk, 0, 0, [UIntPtr]::Zero)
          Start-Sleep -Milliseconds 25
        }
        for ($i = $vks.Count - 1; $i -ge 0; $i--) {
          [ZaraInput]::keybd_event($vks[$i], 0, 2, [UIntPtr]::Zero)
          Start-Sleep -Milliseconds 25
        }
      }

      $log = @()
      foreach ($step in $payload.steps) {
        switch ($step.type) {
          'focus_window' {
            $q = ([string]$step.target).ToLower()
            $proc = Get-Process | Where-Object {
              $_.MainWindowHandle -ne 0 -and (
                $_.MainWindowTitle.ToLower().Contains($q) -or
                $_.ProcessName.ToLower().Contains($q)
              )
            } | Select-Object -First 1
            if ($proc) {
              [void][ZaraInput]::ShowWindow($proc.MainWindowHandle, 9)
              [void][ZaraInput]::SetForegroundWindow($proc.MainWindowHandle)
              Start-Sleep -Milliseconds 250
              $log += "Focused $($proc.MainWindowTitle)"
            } else {
              $log += "Window not found: $($step.target)"
            }
          }
          'wait' {
            Start-Sleep -Milliseconds ([int]$step.ms)
            $log += "Waited $($step.ms)ms"
          }
          'mouse_move' {
            [void][ZaraInput]::SetCursorPos([int]$step.x, [int]$step.y)
            $log += "Moved mouse to ($($step.x), $($step.y))"
          }
          'mouse_click' {
            if ($null -ne $step.x -and $null -ne $step.y) {
              [void][ZaraInput]::SetCursorPos([int]$step.x, [int]$step.y)
              Start-Sleep -Milliseconds 60
            }
            $btn = if ($step.button) { [string]$step.button } else { 'left' }
            if ($btn -eq 'right') {
              [ZaraInput]::mouse_event(0x0008, 0, 0, 0, [UIntPtr]::Zero)
              [ZaraInput]::mouse_event(0x0010, 0, 0, 0, [UIntPtr]::Zero)
            } elseif ($btn -eq 'double') {
              [ZaraInput]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
              [ZaraInput]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
              Start-Sleep -Milliseconds 70
              [ZaraInput]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
              [ZaraInput]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
            } else {
              [ZaraInput]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
              [ZaraInput]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
            }
            $log += "Clicked ($btn)"
          }
          'mouse_drag' {
            [void][ZaraInput]::SetCursorPos([int]$step.x, [int]$step.y)
            Start-Sleep -Milliseconds 50
            [ZaraInput]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
            Start-Sleep -Milliseconds 80
            [void][ZaraInput]::SetCursorPos([int]$step.toX, [int]$step.toY)
            Start-Sleep -Milliseconds 80
            [ZaraInput]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
            $log += "Dragged ($($step.x),$($step.y)) -> ($($step.toX),$($step.toY))"
          }
          'mouse_scroll' {
            if ($null -ne $step.x -and $null -ne $step.y) {
              [void][ZaraInput]::SetCursorPos([int]$step.x, [int]$step.y)
              Start-Sleep -Milliseconds 50
            }
            [ZaraInput]::mouse_event(0x0800, 0, 0, [int]$step.deltaY, [UIntPtr]::Zero)
            $log += "Scrolled ($($step.deltaY))"
          }
          'type_text' {
            $txt = [string]$step.text
            if ($txt.Length -gt 0) {
              try {
                Set-Clipboard -Value $txt
              } catch {
                [System.Windows.Forms.Clipboard]::SetText($txt)
              }
              Start-Sleep -Milliseconds 80
              Send-Combo 'ctrl+v'
              Start-Sleep -Milliseconds 90
            }
            if ($step.pressEnter) {
              Send-Combo 'enter'
            }
            $log += "Typed $($txt.Length) chars"
          }
          'press_hotkey' {
            Send-Combo ([string]$step.keys)
            $log += "Pressed hotkey $($step.keys)"
          }
        }
        Start-Sleep -Milliseconds 120
      }

      @{ details = $log } | ConvertTo-Json -Depth 3 -Compress
    `,
    { steps: bounded },
    30_000,
  );

  const parsed = JSON.parse(stdout || '{"details":[]}') as { details?: string[] | string };
  const details = Array.isArray(parsed.details)
    ? parsed.details
    : parsed.details
      ? [parsed.details]
      : [];

  recordPcAction({
    action: 'gui_automation',
    status: 'completed',
    summary: `Executed ${bounded.length} GUI step(s): ${details.slice(0, 3).join('; ')}`,
    requestedBy,
  });

  return { ok: true, stepsExecuted: bounded.length, details };
}

export async function getActiveForegroundWindowInfo(): Promise<{
  processName?: string;
  windowTitle?: string;
}> {
  if (!IS_WINDOWS) return {};
  try {
    const { stdout } = await execPowerShellEncoded(
      `
        Add-Type @"
          using System;
          using System.Runtime.InteropServices;
          using System.Text;
          public class ZaraFg {
            [DllImport("user32.dll")]
            public static extern IntPtr GetForegroundWindow();
            [DllImport("user32.dll")]
            public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
            [DllImport("user32.dll")]
            public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
          }
"@
        $hwnd = [ZaraFg]::GetForegroundWindow()
        if ($hwnd -eq [IntPtr]::Zero) { '{}' ; return }
        $sb = New-Object System.Text.StringBuilder 512
        [void][ZaraFg]::GetWindowText($hwnd, $sb, 512)
        [uint32]$fgPid = 0
        [void][ZaraFg]::GetWindowThreadProcessId($hwnd, [ref]$fgPid)
        $procName = ''
        if ($fgPid -gt 0) {
          $p = Get-Process -Id $fgPid -ErrorAction SilentlyContinue
          if ($p) { $procName = $p.ProcessName }
        }
        @{ processName = $procName; windowTitle = $sb.ToString() } | ConvertTo-Json -Compress
      `,
      {},
      4500,
    );
    const parsed = JSON.parse(stdout || '{}') as { processName?: string; windowTitle?: string };
    return {
      processName: parsed.processName?.trim() || undefined,
      windowTitle: parsed.windowTitle?.trim() || undefined,
    };
  } catch {
    return {};
  }
}

export async function automateSoftwareWithVision(opts: {
  goal: string;
  targetApp?: string;
  maxSteps?: number;
  requestedBy?: string;
  onProgress?: (update: { stage: string; detail: string; progressPct?: number; speakHint?: string }) => void;
}): Promise<{
  ok: boolean;
  summary: string;
  roundsCompleted: number;
  actionsTaken: string[];
  latestScreenshotDataUrl?: string;
}> {
  assertPermission('allowGuiAutomation', 'GUI & Screen Automation');
  if (!IS_WINDOWS) {
    throw new Error('Visual A-Z software automation requires Windows desktop runtime.');
  }
  if (!isGeminiConfigured()) {
    throw new Error('Gemini API key is required for visual screen understanding inside software.');
  }

  const actionsTaken: string[] = [];
  if (opts.targetApp?.trim()) {
    opts.onProgress?.({
      stage: 'Focus / Launch App',
      detail: `${opts.targetApp.trim()} সামনে আনা হচ্ছে...`,
      progressPct: 10,
    });
    try {
      await focusWindow(opts.targetApp.trim(), opts.requestedBy);
      actionsTaken.push(`Focused ${opts.targetApp.trim()}`);
    } catch {
      assertPermission('allowAppLaunchAndClose', 'App Launch & Close');
      await openSoftware(opts.targetApp.trim(), undefined, opts.requestedBy);
      actionsTaken.push(`Launched ${opts.targetApp.trim()}`);
      await new Promise((r) => setTimeout(r, 1200));
    }
  }

  const maxRounds = Math.min(Math.max(Number(opts.maxSteps || 5), 1), 8);
  let latestScreenshotDataUrl: string | undefined;
  let finalSummary = '';

  for (let round = 1; round <= maxRounds; round++) {
    const pctBase = Math.round(((round - 1) / maxRounds) * 80) + 12;
    opts.onProgress?.({
      stage: `Vision Round ${round}/${maxRounds}`,
      detail: `স্ক্রিন পর্যবেক্ষণ করছি (ধাপ ${round}/${maxRounds})...`,
      progressPct: pctBase,
    });
    const snap = await captureScreenPng();
    latestScreenshotDataUrl = snap.dataUrl;
    const windows = await listRunningWindows().catch(() => []);
    const winSummary = windows
      .slice(0, 12)
      .map((w) => `${w.processName}: "${w.windowTitle}"`)
      .join('\n');

    const prompt = [
      `You are ZARA PC Operator controlling a Windows ${snap.width}x${snap.height} screen.`,
      `User Goal: ${opts.goal}`,
      `Round ${round} of ${maxRounds}.`,
      `Open Windows:\n${winSummary || 'None detected'}`,
      `Actions taken so far:\n${actionsTaken.join('\n') || 'None yet'}`,
      `Inspect the attached screenshot carefully. Decide the next 1 to 4 concrete GUI steps to progress or complete the goal.`,
      `Return ONLY valid JSON with this exact shape:`,
      `{"status":"continue"|"done"|"blocked","summary":"short progress note","steps":[{"type":"focus_window"|"wait"|"mouse_click"|"mouse_move"|"mouse_scroll"|"type_text"|"press_hotkey","target":"...","x":0,"y":0,"button":"left"|"right"|"double","text":"...","pressEnter":false,"keys":"ctrl+s","deltaY":-300,"ms":400}]}`,
      `Rules:`,
      `- Pixel coordinates (x, y) MUST be within 0..${snap.width} and 0..${snap.height}.`,
      `- Prefer keyboard shortcuts or Clipboard paste ("type_text") when reliable.`,
      `- If the goal is already visibly completed on screen, return status: "done" and empty steps: [].`,
    ].join('\n');

    const rawJson = await withGeminiKeyFailover(async (ai) => {
      try {
        const resp = await ai.models.generateContent({
          model: GEMINI_CHAT_MODEL,
          contents: {
            parts: [
              { inlineData: { mimeType: 'image/png', data: snap.base64Png } },
              { text: prompt },
            ],
          },
          config: {
            responseMimeType: 'application/json',
          },
        });
        return resp.text || '{}';
      } catch {
        const fallbackResp = await ai.models.generateContent({
          model: GEMINI_FALLBACK_MODEL,
          contents: {
            parts: [
              { inlineData: { mimeType: 'image/png', data: snap.base64Png } },
              { text: prompt },
            ],
          },
          config: {
            responseMimeType: 'application/json',
          },
        });
        return fallbackResp.text || '{}';
      }
    });

    let plan: {
      status?: 'continue' | 'done' | 'blocked';
      summary?: string;
      steps?: PcAutomationStep[];
    };
    try {
      plan = JSON.parse(rawJson) as typeof plan;
    } catch {
      finalSummary = 'Could not parse AI visual plan.';
      break;
    }

    if (plan.summary) finalSummary = plan.summary;

    if (plan.status === 'done') {
      opts.onProgress?.({
        stage: `Vision Done`,
        detail: finalSummary || 'সফটওয়্যারের কাজটি সম্পন্ন হয়েছে।',
        progressPct: 100,
      });
      return {
        ok: true,
        summary: finalSummary || 'Software task completed.',
        roundsCompleted: round,
        actionsTaken,
        latestScreenshotDataUrl,
      };
    }

    if (plan.status === 'blocked' || !Array.isArray(plan.steps) || plan.steps.length === 0) {
      return {
        ok: false,
        summary: finalSummary || 'Could not determine safe next action on screen.',
        roundsCompleted: round,
        actionsTaken,
        latestScreenshotDataUrl,
      };
    }

    opts.onProgress?.({
      stage: `Executing Step ${round}/${maxRounds}`,
      detail: plan.summary || `${plan.steps.length}টি GUI ধাপ চালাচ্ছি...`,
      progressPct: Math.min(95, pctBase + 10),
      speakHint: round === 1 && plan.summary ? plan.summary : undefined,
    });
    const stepOut = await performGuiSteps(plan.steps, opts.requestedBy);
    actionsTaken.push(...stepOut.details);
    await new Promise((r) => setTimeout(r, 700));
  }

  return {
    ok: true,
    summary: finalSummary || 'Completed maximum visual automation steps.',
    roundsCompleted: maxRounds,
    actionsTaken,
    latestScreenshotDataUrl,
  };
}

export function listLocalDirectory(rawDirPath = '~'): {
  path: string;
  entries: Array<{ name: string; kind: 'dir' | 'file'; sizeBytes: number }>;
} {
  assertPermission('allowFileSystem', 'File System');
  const resolved = resolveConfinedPath(rawDirPath);
  const dirents = fs.readdirSync(resolved, { withFileTypes: true }).slice(0, 120);
  const entries = dirents.map((d) => {
    const full = path.join(resolved, d.name);
    let sizeBytes = 0;
    try {
      if (d.isFile()) sizeBytes = fs.statSync(full).size;
    } catch {
      // Ignore stat error
    }
    return {
      name: d.name,
      kind: (d.isDirectory() ? 'dir' : 'file') as 'dir' | 'file',
      sizeBytes,
    };
  });
  return { path: resolved, entries };
}

export function readLocalTextFile(rawFilePath: string): { path: string; content: string; truncated: boolean } {
  assertPermission('allowFileSystem', 'File System');
  const resolved = resolveConfinedPath(rawFilePath);
  const stat = fs.statSync(resolved);
  if (!stat.isFile()) throw new Error('Target path is not a file.');
  const maxBytes = 64 * 1024;
  const raw = fs.readFileSync(resolved, 'utf8');
  const truncated = raw.length > maxBytes;
  return {
    path: resolved,
    content: truncated ? raw.slice(0, maxBytes) : raw,
    truncated,
  };
}

export function writeLocalTextFile(
  rawFilePath: string,
  content: string,
  requestedBy = 'ZARA Assistant',
): { ok: boolean; path: string; bytesWritten: number } {
  assertPermission('allowFileSystem', 'File System');
  const resolved = resolveConfinedPath(rawFilePath, false);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, content, 'utf8');
  const bytesWritten = Buffer.byteLength(content, 'utf8');
  recordPcAction({
    action: 'write_file',
    target: resolved,
    status: 'completed',
    summary: `Wrote ${bytesWritten} bytes to ${path.basename(resolved)}`,
    requestedBy,
  });
  return { ok: true, path: resolved, bytesWritten };
}

export async function runAuthorizedCommand(
  command: string,
  requestedBy = 'ZARA Assistant',
): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  assertPermission('allowTerminalCommands', 'Terminal Commands');
  const clean = String(command || '').trim();
  if (!clean) throw new Error('Command text is required.');

  if (IS_WINDOWS) {
    const { stdout, stderr } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', clean],
      { timeout: 25_000, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
    );
    recordPcAction({
      action: 'run_command',
      target: clean.slice(0, 80),
      status: 'completed',
      summary: `Ran PowerShell command: ${clean.slice(0, 60)}`,
      requestedBy,
    });
    return {
      ok: true,
      stdout: String(stdout || '').slice(0, 8000),
      stderr: String(stderr || '').slice(0, 4000),
    };
  }

  const { stdout, stderr } = await execFileAsync('/bin/sh', ['-c', clean], {
    timeout: 25_000,
    maxBuffer: 4 * 1024 * 1024,
  });
  recordPcAction({
    action: 'run_command',
    target: clean.slice(0, 80),
    status: 'completed',
    summary: `Ran shell command: ${clean.slice(0, 60)}`,
    requestedBy,
  });
  return {
    ok: true,
    stdout: String(stdout || '').slice(0, 8000),
    stderr: String(stderr || '').slice(0, 4000),
  };
}
