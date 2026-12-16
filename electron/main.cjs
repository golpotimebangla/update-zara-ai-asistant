const {
  app,
  BrowserWindow,
  Menu,
  Notification,
  Tray,
  dialog,
  globalShortcut,
  ipcMain,
  nativeImage,
  session,
  shell,
} = require('electron');
const path = require('path');
const net = require('net');
const http = require('http');
const { pathToFileURL } = require('url');

let mainWindow = null;
let tray = null;
let closingConfirmed = false;
let isShuttingDown = false;
let forceQuit = false;
let shownTrayHint = false;
let fadeTimer = null;

function clearFadeTimer() {
  if (fadeTimer) {
    clearInterval(fadeTimer);
    fadeTimer = null;
  }
}

function animateWindowOpacity(win, from, to, durationMs, onDone) {
  clearFadeTimer();
  if (!win || win.isDestroyed()) {
    onDone?.();
    return;
  }
  const steps = Math.max(8, Math.round(durationMs / 16));
  let step = 0;
  try {
    win.setOpacity(from);
  } catch {
    onDone?.();
    return;
  }
  fadeTimer = setInterval(() => {
    if (!win || win.isDestroyed()) {
      clearFadeTimer();
      onDone?.();
      return;
    }
    step += 1;
    const t = Math.min(1, step / steps);
    // Cubic ease-out
    const eased = 1 - Math.pow(1 - t, 3);
    const nextOpacity = from + (to - from) * eased;
    try {
      win.setOpacity(Math.max(0, Math.min(1, nextOpacity)));
    } catch {
      clearFadeTimer();
      onDone?.();
      return;
    }
    if (t >= 1) {
      clearFadeTimer();
      onDone?.();
    }
  }, 16);
}

function findFreePort(preferredPort = 3000) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', () => {
      const fallback = net.createServer();
      fallback.unref();
      fallback.on('error', reject);
      fallback.listen(0, '127.0.0.1', () => {
        const addr = fallback.address();
        const port = typeof addr === 'object' && addr ? addr.port : 3000;
        fallback.close(() => resolve(port));
      });
    });
    server.listen(preferredPort, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : preferredPort;
      server.close(() => resolve(port));
    });
  });
}

function waitForServer(url, timeoutMs = 15000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const req = http.get(`${url}/api/version`, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode >= 200 && res.statusCode < 500) {
          resolve();
        } else if (Date.now() - started > timeoutMs) {
          reject(new Error(`Server responded with ${res.statusCode}`));
        } else {
          setTimeout(attempt, 200);
        }
      });
      req.on('error', () => {
        if (Date.now() - started > timeoutMs) {
          reject(new Error('Timed out waiting for local ZARA server'));
        } else {
          setTimeout(attempt, 200);
        }
      });
    };
    attempt();
  });
}

async function startEmbeddedServer() {
  const port = await findFreePort(3000);
  const appRoot = path.resolve(__dirname, '..');
  const distDir = path.join(appRoot, 'dist');
  const serverEntry = path.join(appRoot, 'dist-server', 'server.mjs');
  const dataDir = path.join(app.getPath('userData'), 'data');

  process.env.NODE_ENV = 'production';
  process.env.HOST = '0.0.0.0';
  process.env.PORT = String(port);
  process.env.ZARA_DATA_DIR = dataDir;
  process.env.ZARA_DIST_DIR = distDir;
  if (!process.env.APP_URL) {
    process.env.APP_URL = `http://127.0.0.1:${port}`;
  }

  globalThis.__zaraElectronShell = shell;
  await import(pathToFileURL(serverEntry).href);
  const baseUrl = `http://127.0.0.1:${port}`;
  await waitForServer(baseUrl);
  return baseUrl;
}

function showOrFocusWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    const port = process.env.PORT || '3000';
    createWindow(`http://127.0.0.1:${port}`);
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.setOpacity(1);
  mainWindow.focus();
}

function showNativeNotification(title, body) {
  if (!Notification || !Notification.isSupported()) return;
  try {
    const iconPath = path.join(__dirname, '..', 'public', 'pwa-512x512.png');
    const n = new Notification({
      title: String(title || 'ZARA AI').slice(0, 80),
      body: String(body || '').slice(0, 220),
      icon: iconPath,
      silent: false,
    });
    n.on('click', () => {
      showOrFocusWindow();
    });
    n.show();
  } catch {
    // Ignore OS notification errors
  }
}

function ensureTray() {
  if (tray) return;
  try {
    const iconPath = path.join(__dirname, '..', 'public', 'pwa-512x512.png');
    const iconImg = nativeImage.createFromPath(iconPath);
    tray = new Tray(iconImg.isEmpty() ? iconPath : iconImg.resize({ width: 16, height: 16 }));
    tray.setToolTip('ZARA AI — Autonomous Jarvis Assistant (Ctrl+Shift+Z)');
    const menu = Menu.buildFromTemplate([
      {
        label: 'Show / Focus ZARA (Ctrl+Shift+Z)',
        click: () => showOrFocusWindow(),
      },
      {
        label: 'Hide to Background Tray',
        click: () => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.hide();
          }
        },
      },
      { type: 'separator' },
      {
        label: 'Quit ZARA Completely',
        click: () => {
          forceQuit = true;
          app.quit();
        },
      },
    ]);
    tray.setContextMenu(menu);
    tray.on('double-click', () => showOrFocusWindow());
    tray.on('click', () => showOrFocusWindow());
  } catch {
    // Ignore tray setup errors on headless Linux environments
  }
}

function finalizeWindowClose() {
  if (closingConfirmed) return;
  closingConfirmed = true;
  clearFadeTimer();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.destroy();
  }
}

function createWindow(serverUrl) {
  closingConfirmed = false;
  isShuttingDown = false;

  mainWindow = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 540,
    minHeight: 420,
    resizable: true,
    minimizable: true,
    maximizable: true,
    show: false,
    opacity: 0,
    title: 'ZARA AI — Personal Assistant',
    backgroundColor: '#040914',
    autoHideMenuBar: true,
    icon: path.join(__dirname, '..', 'public', 'pwa-512x512.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.show();
    animateWindowOpacity(mainWindow, 0, 1, 260);
  });

  mainWindow.on('close', (ev) => {
    if (closingConfirmed) return;
    if (!forceQuit && tray) {
      ev.preventDefault();
      mainWindow.hide();
      if (!shownTrayHint) {
        shownTrayHint = true;
        showNativeNotification(
          'ZARA AI ব্যাকগ্রাউন্ডে সচল রয়েছে',
          'জার্ভিস ইঞ্জিন ব্যাকগ্রাউন্ডে চলছে। আবার খুলতে ট্রে আইকনে ক্লিক করুন বা Ctrl+Shift+Z চাপুন।',
        );
      }
      return;
    }
    ev.preventDefault();
    if (isShuttingDown) return;
    isShuttingDown = true;

    try {
      mainWindow.webContents.send('zara:app-closing');
    } catch {
      // Ignore if renderer already detached
    }

    // Smoothly fade window out while renderer plays closing collapse animation
    animateWindowOpacity(mainWindow, 1, 0, 400);
    setTimeout(() => {
      finalizeWindowClose();
    }, 440);
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (
      url.startsWith(serverUrl) ||
      /accounts\.google\.com|facebook\.com|instagram\.com|threads\.net|twitter\.com|x\.com|linkedin\.com|tiktok\.com|discord\.com|reddit\.com/i.test(
        url,
      )
    ) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 620,
          height: 760,
          autoHideMenuBar: true,
          backgroundColor: '#040914',
        },
      };
    }
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  void mainWindow.loadURL(serverUrl);
  mainWindow.on('closed', () => {
    clearFadeTimer();
    mainWindow = null;
  });
}

ipcMain.on('zara:request-close', (_ev, opts) => {
  if (opts && opts.forceQuit === true) {
    forceQuit = true;
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.close();
  }
});

ipcMain.on('zara:confirm-close', () => {
  finalizeWindowClose();
});

ipcMain.on('zara:minimize-tray', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.hide();
  }
});

ipcMain.on('zara:native-notify', (_ev, payload) => {
  if (payload && typeof payload === 'object') {
    showNativeNotification(payload.title, payload.body);
  }
});

ipcMain.on('zara:set-window-size', (_ev, mode) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mode === 'compact') {
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    mainWindow.setSize(780, 560, true);
    mainWindow.center();
  } else if (mode === 'standard') {
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    mainWindow.setSize(1280, 820, true);
    mainWindow.center();
  } else if (mode === 'expanded') {
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
  }
});

app.whenReady().then(async () => {
  if (process.platform === 'win32') {
    try {
      app.setAppUserModelId('com.zara.assistant.desktop');
    } catch {
      // Ignore if unsupported
    }
  }

  const allowedPermissions = new Set([
    'media',
    'microphone',
    'camera',
    'notifications',
    'geolocation',
    'clipboard-sanitized-write',
    'mediaKeySystem',
  ]);
  session.defaultSession.setPermissionCheckHandler((_webContents, permission) =>
    allowedPermissions.has(permission),
  );
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(allowedPermissions.has(permission));
  });

  try {
    const serverUrl = await startEmbeddedServer();
    ensureTray();
    createWindow(serverUrl);
    try {
      globalShortcut.register('CommandOrControl+Shift+Z', () => {
        if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && mainWindow.isFocused()) {
          mainWindow.hide();
        } else {
          showOrFocusWindow();
        }
      });
    } catch {
      // Ignore global shortcut registration conflicts
    }
  } catch (err) {
    dialog.showErrorBox(
      'ZARA AI Startup Error',
      err instanceof Error ? err.message : 'Unable to start ZARA AI local server.',
    );
    app.quit();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      const port = process.env.PORT || '3000';
      createWindow(`http://127.0.0.1:${port}`);
    } else {
      showOrFocusWindow();
    }
  });
});

app.on('before-quit', () => {
  forceQuit = true;
});

app.on('will-quit', () => {
  try {
    globalShortcut.unregisterAll();
  } catch {
    // Ignore
  }
});

app.on('window-all-closed', () => {
  if (forceQuit || !tray) {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  }
});
