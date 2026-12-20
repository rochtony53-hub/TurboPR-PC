/* TurboPR PC : processus principal Electron.
 *  - Mode « Chrome » (conseille) : le bot pilote le VRAI Chrome / Edge par DevTools (core/cdp.js tourne ici, pas dans la fenetre).
 *  - Mode « integre » (secours) : deux <webview> dans la fenetre (Cloudflare peut les bloquer).
 *  - Licence par jeton (identique a l'APK), liens WhatsApp / Telegram construits ICI a partir de constantes (jamais depuis la fenetre). */
'use strict';
const { app, BrowserWindow, ipcMain, clipboard, session, shell, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const { ChromeManager } = require('./core/cdp.js');
const { LicenseManager } = require('./core/license.js');

// ---- constantes (les memes contacts que l'APK)
const PR_URL = 'https://pr.social/tasks';
const IG_URL = 'https://www.instagram.com/';
const WA_NUMBER = '261322064574';
const TG_USER = 'afreebotelegram';
const PRODUCT = 'TurboPR';
const PARTS = ['persist:prsocial', 'persist:instagram'];
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/' + (process.versions.chrome || '130.0.0.0') + ' Safari/537.36';
const ALLOWED = /^(https:\/\/([a-z0-9-]+\.)*(pr\.social|instagram\.com)(\/|$)|https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)|about:blank)/i;

let win = null, mgr = null, mgrKey = '';
const userDir = () => app.getPath('userData');
const lic = new LicenseManager({ dir: userDir(), pubkeyFile: path.join(__dirname, 'assets', 'license_pubkey.txt') });

// ---- fenetre
function createWindow() {
  const icon = path.join(__dirname, 'build', 'icon.png');
  win = new BrowserWindow({
    width: 1320, height: 860, minWidth: 380, minHeight: 520, title: 'TurboPR PC', backgroundColor: '#0b0d12', autoHideMenuBar: true,
    icon: fs.existsSync(icon) ? icon : undefined,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), webviewTag: true, contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // la fenetre elle-meme ne quitte jamais l'interface (liens, glisser-deposer d'une adresse...) ; rien ne s'ouvre ailleurs
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // les <webview> (mode integre) : pas de preload / node, uniquement PR.SOCIAL et Instagram (ou un faux site local pour les essais)
  win.webContents.on('will-attach-webview', (event, webPreferences, params) => {
    delete webPreferences.preload; delete webPreferences.preloadURL;
    webPreferences.nodeIntegration = false; webPreferences.contextIsolation = true; webPreferences.sandbox = true;
    if (!ALLOWED.test(params.src || 'about:blank')) event.preventDefault();
  });
  win.on('closed', () => { win = null; });
}
const toRenderer = (ch, ...a) => { try { if (win && !win.isDestroyed()) win.webContents.send(ch, ...a); } catch (e) { /* fenetre fermee */ } };

// toute ouverture de nouvelle fenetre dans un webview : REFUSEE, l'adresse est envoyee au bot
app.on('web-contents-created', (_e, contents) => {
  if (contents.getType() === 'webview') {
    contents.setWindowOpenHandler(({ url }) => { toRenderer('open-url', url); return { action: 'deny' }; });
  }
});

// ---- IPC : chaque reponse est { ok:true, v } ou { ok:false, e } (le message d'erreur arrive propre dans la fenetre)
function h(channel, fn) {
  ipcMain.handle(channel, async (_e, ...args) => {
    try { return { ok: true, v: await fn(...args) }; }
    catch (e) { return { ok: false, e: String(e && e.message ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') }; }
  });
}

// ---- navigateur (mode Chrome)
function cfgOf(c) {
  c = c || {};
  const port = Math.max(1024, Math.min(65535, parseInt(c.port, 10) || 9223));
  let custom = typeof c.browserPath === 'string' ? c.browserPath.replace(/[\r\n"]/g, '').trim() : '';
  if (custom && (!path.isAbsolute(custom) || (process.platform === 'win32' && !/\.exe$/i.test(custom)))) custom = '';       // un chemin absolu (.exe sous Windows) seulement
  return { port, custom };
}
function manager(c) {
  const cfg = cfgOf(c), key = cfg.port + '|' + cfg.custom;
  if (!mgr || (key !== mgrKey && !mgr.isConnected())) {
    if (mgr) mgr.disconnect();
    mgrKey = key;
    mgr = new ChromeManager({ port: cfg.port, custom: cfg.custom, profileDir: path.join(userDir(), 'chrome-profile'), prUrl: PR_URL, igUrl: IG_URL,
      log: m => toRenderer('chrome:log', m), gate: () => lic.gateMessage() });
    mgr.on('disconnected', () => toRenderer('chrome:disconnected'));
  }
  return mgr;
}
const need = () => { if (!mgr) throw new Error('Chrome n’est pas connecté : cliquez sur « Ouvrir Chrome »'); return mgr; };

h('chrome:open', async c => { const m = manager(c); await m.launch(); return m.attach(); });          // ouvre (ou reutilise) Chrome puis s'y connecte
h('chrome:attach', async c => manager(c).attach());
h('chrome:status', async c => { const m = manager(c); return { alive: await m.alive(), ...m.status() }; });
h('chrome:send', async (tab, method, params, timeoutMs) => {
  if (tab !== 'pr' && tab !== 'ig') throw new Error('onglet inconnu');
  if (typeof method !== 'string' || !/^[A-Z][A-Za-z]+\.[a-zA-Z]+$/.test(method)) throw new Error('commande refusée');
  return need().send(tab, method, params || {}, timeoutMs);
});
h('chrome:probe', async tab => need().probe(tab === 'ig' ? 'ig' : 'pr'));
h('chrome:activate', async tab => need().activate(tab === 'ig' ? 'ig' : 'pr'));
h('chrome:takeNewWindows', async () => need().takeNewWindows());
h('chrome:setCapture', async on => { if (mgr) mgr.setCapture(!!on); return true; });
h('chrome:tabUrl', async tab => (mgr ? mgr.tabUrl(tab === 'ig' ? 'ig' : 'pr') : ''));
h('chrome:screenshot', async (tab, q) => need().screenshot(tab === 'ig' ? 'ig' : 'pr', Math.max(20, Math.min(90, parseInt(q, 10) || 40))));
h('chrome:disconnect', async () => { if (mgr) mgr.disconnect(); return true; });
h('chrome:quit', async () => { if (mgr) await mgr.quitBrowser(); return true; });

// ---- licence
h('license:info', async () => lic.info());
h('license:activate', async text => lic.activate(String(text || '')));
h('license:sync', async () => { await lic.sync(); return lic.info(); });

// ---- contacts : WhatsApp / Telegram (numero et pseudo = constantes ci-dessus)
const requestMessage = () => 'Bonjour, je souhaite obtenir un jeton ' + PRODUCT + '.\nCode appareil : ' + lic.deviceCode();
h('contact:whatsapp', async () => { const url = 'https://wa.me/' + WA_NUMBER + '?text=' + encodeURIComponent(requestMessage()); await shell.openExternal(url); return { url }; });
h('contact:telegram', async () => {      // Telegram n'accepte pas de texte pre-rempli : le message est copie, il suffit de le coller
  clipboard.writeText(requestMessage());
  const url = 'https://t.me/' + TG_USER; await shell.openExternal(url); return { url, copied: true };
});
h('contact:copyDevice', async () => { clipboard.writeText(lic.deviceCode()); return lic.deviceCode(); });

// ---- divers
h('clipboard:read', async () => clipboard.readText());
h('clipboard:write', async t => { clipboard.writeText(String(t || '')); return true; });
h('app:info', async () => ({ version: app.getVersion(), platform: process.platform, packaged: !!app.isPackaged, electron: process.versions.electron || '', chrome: process.versions.chrome || '', userData: userDir() }));
h('app:fullscreen', async on => { if (win && !win.isDestroyed()) { win.setFullScreen(!!on); return !!on; } return false; });
h('app:notify', async (title, body) => {
  try { if (Notification && Notification.isSupported && Notification.isSupported()) new Notification({ title: String(title || 'TurboPR PC').slice(0, 80), body: String(body || '').slice(0, 200), silent: false }).show(); } catch (e) { /* ignore */ }
  try { if (shell.beep) shell.beep(); } catch (e) { /* ignore */ }
  return true;
});

// ---- demarrage
function start() {
  if (app.setAppUserModelId) app.setAppUserModelId('mg.prbot.pc');
  if (app.requestSingleInstanceLock && !app.requestSingleInstanceLock()) { app.quit(); return; }       // une seule fenetre : la 2e relance ramene la 1re devant
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    for (const p of PARTS) {
      const ses = session.fromPartition(p);
      ses.setUserAgent(UA);
      ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));      // camera, micro, notifications, localisation : refuses
    }
    createWindow();
    lic.sync().catch(() => {});
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  // Chrome reste ouvert quand on quitte l'appli (le profil et les connexions sont conserves)
  app.on('window-all-closed', () => { if (mgr) mgr.disconnect(); if (process.platform !== 'darwin') app.quit(); });
}
start();

module.exports = { PR_URL, IG_URL, WA_NUMBER, TG_USER, ALLOWED, cfgOf, requestMessage };
