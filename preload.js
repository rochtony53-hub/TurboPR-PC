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
  readClipboard: () => call('clipboard:read'),
  writeClipboard: t => call('clipboard:write', t),

  // chaque navigateur (1 a 4) a son identifiant « id » : premier argument de tous les appels
  chrome: {
    open: cfg => call('chrome:open', cfg),
    attach: cfg => call('chrome:attach', cfg),
    status: cfg => call('chrome:status', cfg),
    disconnect: id => call('chrome:disconnect', id),
    quit: id => call('chrome:quit', id),
    remove: id => call('chrome:remove', id),
    site: (id, site) => call('site:set', id, site),
    screenshot: (id, tab, quality) => call('chrome:screenshot', id, tab, quality),
    onLog: cb => on('chrome:log', cb),
    onDisconnected: cb => on('chrome:disconnected', cb),
    // contrat « io » attendu par core/chrome-adapter.js (la fenetre le lie a un id : voir ioFor dans renderer/app.js)
    io: {
      send: (id, tab, method, params, timeoutMs) => call('chrome:send', id, tab, method, params, timeoutMs),
      probe: (id, tab) => call('chrome:probe', id, tab),
      activate: (id, tab) => call('chrome:activate', id, tab),
      takeNewWindows: id => call('chrome:takeNewWindows', id),
      setCapture: (id, on_) => call('chrome:setCapture', id, !!on_),
      setSaver: (id, on_) => call('chrome:setSaver', id, !!on_),
      tabUrl: (id, tab) => call('chrome:tabUrl', id, tab),
      readClipboard: () => call('clipboard:read')
    }
  },
  // navigateur integre : place de la scene dans la fenetre (pixels) ; precedent / suivant / recharger ; etat des adresses
  embed: {
    layout: (id, rect, show) => call('embed:layout', id, rect, !!show),
    nav: (id, tab, action) => call('embed:nav', id, tab, action),
    goto: (id, tab, url) => call('embed:goto', id, tab, url),
    clear: (id, scope, tab) => call('embed:clear', id, scope, tab),
    onState: cb => on('embed:state', cb)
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
  update: {
    state: () => call('update:state'),
    check: () => call('update:check'),
    install: () => call('update:install'),
    onState: cb => on('update:state', cb)
  },
  app: {
    info: () => call('app:info'),
    notify: (title, body) => call('app:notify', title, body),
    fullscreen: on => call('app:fullscreen', !!on)
  }
});
