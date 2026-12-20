'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const call = name => (...a) => ipcRenderer.invoke(name, ...a);
contextBridge.exposeInMainWorld('prbot', {
  getAll: call('getAll'), saveSettings: call('saveSettings'), openBrowser: call('openBrowser'), browserStatus: call('browserStatus'),
  start: call('start'), pause: call('pause'), resume: call('resume'), stop: call('stop'),
  activateToken: call('activateToken'), setLicenseKey: call('setLicenseKey'), contact: call('contact'), copy: call('copy'),
  onEvent: cb => ipcRenderer.on('ev', (_e, ch, data) => cb(ch, data))
});
