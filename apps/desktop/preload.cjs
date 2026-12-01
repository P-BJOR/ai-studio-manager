// Preload bridge (ADR-034): the page gets only these calls, nothing else from Electron or Node.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('asmDesktop', {
  info: () => ipcRenderer.invoke('asm:info'),
  getAutoStart: () => ipcRenderer.invoke('asm:get-auto-start'),
  setAutoStart: (on) => ipcRenderer.invoke('asm:set-auto-start', on === true),
});
