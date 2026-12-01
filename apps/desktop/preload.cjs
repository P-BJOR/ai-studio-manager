// Preload bridge (ADR-034): the page gets only these calls, nothing else from Electron or Node.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('asmDesktop', {
  info: () => ipcRenderer.invoke('asm:info'),
  getAutoStart: () => ipcRenderer.invoke('asm:get-auto-start'),
  setAutoStart: (on) => ipcRenderer.invoke('asm:set-auto-start', on === true),
  // Updates (V1.1)
  updateStatus: () => ipcRenderer.invoke('asm:update-status'),
  checkForUpdate: () => ipcRenderer.invoke('asm:update-check'),
  downloadUpdate: () => ipcRenderer.invoke('asm:update-download'),
  installUpdate: () => ipcRenderer.invoke('asm:update-install'),
  setAutoUpdate: (on) => ipcRenderer.invoke('asm:set-auto-update', on === true),
  onUpdate: (callback) => {
    const handler = (_event, status) => callback(status);
    ipcRenderer.on('asm:update-changed', handler);
    return () => ipcRenderer.removeListener('asm:update-changed', handler);
  },
});
