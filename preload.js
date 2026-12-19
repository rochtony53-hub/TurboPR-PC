'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('prbot', {
  onOpenUrl: cb => ipcRenderer.on('open-url', (_e, url) => cb(url)),
  readClipboard: () => ipcRenderer.invoke('clipboard:read'),
  writeClipboard: t => ipcRenderer.invoke('clipboard:write', t)
});
