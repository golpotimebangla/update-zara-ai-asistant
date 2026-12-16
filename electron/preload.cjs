const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('zaraDesktop', {
  platform: process.platform,
  isElectron: true,
  onAppClosing: (cb) => {
    if (typeof cb !== 'function') return () => {};
    const handler = () => cb();
    ipcRenderer.on('zara:app-closing', handler);
    return () => ipcRenderer.removeListener('zara:app-closing', handler);
  },
  requestAppClose: (forceQuit = true) => {
    ipcRenderer.send('zara:request-close', { forceQuit: Boolean(forceQuit) });
  },
  confirmAppClosed: () => {
    ipcRenderer.send('zara:confirm-close');
  },
  minimizeToTray: () => {
    ipcRenderer.send('zara:minimize-tray');
  },
  notifyNative: (title, body) => {
    ipcRenderer.send('zara:native-notify', { title, body });
  },
  setWindowSize: (mode) => {
    ipcRenderer.send('zara:set-window-size', mode);
  },
});
