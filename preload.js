/* TurboPR PC : pont minimal entre la fenetre et le processus principal (aucun acces Node dans la fenetre). */
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

/** Appel IPC : les reponses du processus principal sont { ok, v } ou { ok:false, e } ; l'erreur redevient une vraie Error au message propre. */
async function call(ch, ...args) {
  const r = await ipcRenderer.invoke(ch, ...args);
  if (!r || r.ok !== true) throw new Error(r && r.e ? r.e : 'erreur interne');
  return r.v;
}
const on = (ch, cb) => { const f = (_e, ...a) => cb(...a); ipcRenderer.on(ch, f); return () => ipcRenderer.removeListener(ch, f); };

contextBridge.exposeInMainWorld('prbot', {
  // mode integre : adresses des nouvelles fenetres demandees par un <webview>
  onOpenUrl: cb => on('open-url', cb),
  readClipboard: () => call('clipboard:read'),
  writeClipboard: t => call('clipboard:write', t),

  chrome: {
    open: cfg => call('chrome:open', cfg),
    attach: cfg => call('chrome:attach', cfg),
    status: cfg => call('chrome:status', cfg),
    disconnect: () => call('chrome:disconnect'),
    quit: () => call('chrome:quit'),
    screenshot: (tab, quality) => call('chrome:screenshot', tab, quality),
    onLog: cb => on('chrome:log', cb),
    onDisconnected: cb => on('chrome:disconnected', cb),
    // contrat « io » attendu par core/chrome-adapter.js
    io: {
      send: (tab, method, params, timeoutMs) => call('chrome:send', tab, method, params, timeoutMs),
      probe: tab => call('chrome:probe', tab),
      activate: tab => call('chrome:activate', tab),
      takeNewWindows: () => call('chrome:takeNewWindows'),
      setCapture: on_ => call('chrome:setCapture', !!on_),
      tabUrl: tab => call('chrome:tabUrl', tab),
      readClipboard: () => call('clipboard:read')
    }
  },
  license: {
    info: () => call('license:info'),
    activate: text => call('license:activate', text),
    sync: () => call('license:sync')
  },
  contact: {
    whatsapp: () => call('contact:whatsapp'),
    telegram: () => call('contact:telegram'),
    copyDevice: () => call('contact:copyDevice')
  },
  app: {
    info: () => call('app:info'),
    notify: (title, body) => call('app:notify', title, body),
    fullscreen: on => call('app:fullscreen', !!on)
  }
});
