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
  requestAppClose: () => {
    ipcRenderer.send('zara:request-close');
  },
  confirmAppClosed: () => {
    ipcRenderer.send('zara:confirm-close');
  },
  setWindowSize: (mode) => {
    ipcRenderer.send('zara:set-window-size', mode);
  },
});
