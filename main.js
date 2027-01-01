/* TurboPR PC : processus principal Electron.
 *  - Navigateur INTEGRE (par defaut) : le vrai Chromium d'Electron, dans la fenetre (core/embedded.js : deux WebContentsView pilotees par le debogueur).
 *  - Chrome / Edge / Brave reels (au choix) : le bot pilote le navigateur de l'ordinateur par DevTools (core/cdp.js).
 *  Dans les deux cas le « cerveau » (core/bot.js) est identique et passe par les memes canaux IPC « chrome:* ».
 *  - Jeton (identique a l'APK), liens WhatsApp / Telegram construits ICI a partir de constantes (jamais depuis la fenetre). */
'use strict';
const { app, BrowserWindow, ipcMain, clipboard, session, shell, Notification, WebContentsView, BrowserView } = require('electron');
const path = require('path');
const fs = require('fs');
const { ChromeManager } = require('./core/cdp.js');
const { EmbeddedManager } = require('./core/embedded.js');
const { LicenseManager } = require('./core/license.js');
const { Updater } = require('./core/updater.js');

// pages qui continuent de se dessiner et de tourner meme si la fenetre est recouverte (le robot travaille pendant que vous faites autre chose)
try {
  if (app.commandLine && app.commandLine.appendSwitch) {
    app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
    ['disable-renderer-backgrounding', 'disable-background-timer-throttling', 'disable-backgrounding-occluded-windows'].forEach(f => app.commandLine.appendSwitch(f));
  }
} catch (e) { /* ignore */ }

// ---- constantes (les memes contacts que l'APK)
const PR_URL = 'https://pr.social/tasks';
const TB_URL = 'https://app.turboabonnes.com/tasks';           // TurboAbonnes : meme robot, chaque navigateur choisit son site
const IG_URL = 'https://www.instagram.com/';
const TT_URL = 'https://www.tiktok.com/';
const siteUrl = s => (s === 'turbo' ? TB_URL : PR_URL);
const WA_NUMBER = '261322064574';
const TG_USER = 'afreebotelegram';
const PRODUCT = 'TurboPR';
const IDS = ['1', '2', '3', '4'];                                   // jusqu'a 4 navigateurs, chacun avec SON PR.SOCIAL, SON Instagram, SON robot, SES reglages (un seul jeton)
const partsOf = (id, priv) => priv ? { pr: 'prsocial-priv-' + id, ig: 'instagram-priv-' + id, tt: 'tiktok-priv-' + id }          // fenetre PRIVEE : partition sans « persist: » = en memoire seulement, effacee a la fermeture
  : id === '1' ? { pr: 'persist:prsocial', ig: 'persist:instagram', tt: 'persist:tiktok' } : { pr: 'persist:prsocial-' + id, ig: 'persist:instagram-' + id, tt: 'persist:tiktok-' + id };   // le 1er garde ses connexions d'avant
const profileOf = (id, priv) => path.join(userDir(), priv ? 'chrome-profile-priv-' + id : id === '1' ? 'chrome-profile' : 'chrome-profile-' + id);

let win = null;
const mgrs = {}, mgrKeys = {}, pendingLayouts = {};
const userDir = () => app.getPath('userData');
const lic = new LicenseManager({ dir: userDir(), pubkeyFile: path.join(__dirname, 'assets', 'license_pubkey.txt') });

// ---- fenetre
function createWindow() {
  const icon = path.join(__dirname, 'build', 'icon.png');
  win = new BrowserWindow({
    width: 1320, height: 860, minWidth: 380, minHeight: 520, title: 'TurboPR PC', backgroundColor: '#0a0a0f', autoHideMenuBar: true,
    icon: fs.existsSync(icon) ? icon : undefined,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // la fenetre elle-meme ne quitte jamais l'interface (liens, glisser-deposer d'une adresse...) ; rien ne s'ouvre ailleurs
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.on('closed', () => { for (const id of IDS) { const m = mgrs[id]; if (m && m.destroy) { try { m.destroy(); } catch (e) { /* ignore */ } } } win = null; });
}
const toRenderer = (ch, ...a) => { try { if (win && !win.isDestroyed()) win.webContents.send(ch, ...a); } catch (e) { /* fenetre fermee */ } };

// ---- mise a jour en ligne (v0.6.0) : manifeste signe lu sur GitHub, installateur verifie (taille + SHA-256) puis lance
const updater = new Updater({
  pubkeyFile: path.join(__dirname, 'assets', 'license_pubkey.txt'), version: app.getVersion(), electronVersion: process.versions.electron,
  tempDir: app.getPath('temp'), portable: !!process.env.PORTABLE_EXECUTABLE_FILE,
  onState: s => toRenderer('update:state', s), onQuit: () => app.quit()
});

// ---- IPC : chaque reponse est { ok:true, v } ou { ok:false, e } (le message d'erreur arrive propre dans la fenetre)
function h(channel, fn) {
  ipcMain.handle(channel, async (_e, ...args) => {
    try { return { ok: true, v: await fn(...args) }; }
    catch (e) { return { ok: false, e: String(e && e.message ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') }; }
  });
}

// ---- navigateur : integre (defaut) ou Chrome / Edge / Brave reel
const BROWSERS = ['chrome', 'edge', 'brave'];
function cfgOf(c) {
  c = c || {};
  const port = Math.max(1024, Math.min(65535, parseInt(c.port, 10) || 9223));
  let custom = typeof c.browserPath === 'string' ? c.browserPath.replace(/[\r\n"]/g, '').trim() : '';
  if (custom && (!path.isAbsolute(custom) || (process.platform === 'win32' && !/\.exe$/i.test(custom)))) custom = '';       // un chemin absolu (.exe sous Windows) seulement
  const browser = c.browser === 'custom' || BROWSERS.indexOf(c.browser) >= 0 ? c.browser : 'auto';
  if (browser !== 'custom' && c.browser !== undefined) custom = '';                                                        // un chemin n'est utilise que pour « Autre navigateur »
  const prefer = BROWSERS.indexOf(browser) >= 0 ? browser : '';
  return { port, custom, prefer, mode: c.mode === 'chrome' ? 'chrome' : 'embedded', site: c.site === 'turbo' ? 'turbo' : 'pr', priv: c.priv === true };
}
const idOf = v => { const id = String(v === undefined || v === null ? '1' : v); if (IDS.indexOf(id) < 0) throw new Error('navigateur inconnu'); return id; };
function manager(c) {
  const id = idOf(c && c.id), cfg = cfgOf(c), emb = cfg.mode === 'embedded';
  const key = cfg.mode + '|' + (cfg.priv ? 'priv' : 'normal') + '|' + (emb ? '' : cfg.port + '|' + cfg.custom + '|' + cfg.prefer);
  let mgr = mgrs[id];
  const wrong = mgr && (mgr instanceof EmbeddedManager) !== emb;                       // le choix « intégré / Chrome » a change
  if (wrong) { try { mgr.disconnect(); if (mgr.destroy) mgr.destroy(); } catch (e) { /* ignore */ } mgr = mgrs[id] = null; }
  if (!mgr || (key !== mgrKeys[id] && !mgr.isConnected())) {
    if (mgr) mgr.disconnect();
    mgrKeys[id] = key;
    const log = m => toRenderer('chrome:log', id, m), gate = () => lic.gateMessage();
    if (emb) {
      mgr = new EmbeddedManager({ electron: { WebContentsView, BrowserView, session }, getWindow: () => win, prUrl: siteUrl(cfg.site), igUrl: IG_URL, ttUrl: TT_URL, parts: partsOf(id, cfg.priv), priv: cfg.priv,
        log, gate, version: process.versions.chrome || '' });
      mgr.on('state', s => toRenderer('embed:state', id, s));
      const pl = pendingLayouts[id]; if (pl) mgr.layout(pl.rect, pl.show);
    } else {
      mgr = new ChromeManager({ port: cfg.port, custom: cfg.custom, prefer: cfg.prefer, profileDir: profileOf(id, cfg.priv), extraArgs: cfg.priv ? ['--incognito', '--inprivate'] : [], prUrl: siteUrl(cfg.site), prMatch: ['pr.social', 'turboabonnes.com'], igUrl: IG_URL, ttUrl: TT_URL, log, gate });
    }
    mgr.on('disconnected', () => toRenderer('chrome:disconnected', id));
    mgrs[id] = mgr;
  }
  if (c && c.site && mgr.o) mgr.o.prUrl = siteUrl(cfg.site);             // « Accueil » et les onglets crees ensuite suivent le site choisi
  return mgr;
}
const need = id => { const m = mgrs[idOf(id)]; if (!m) throw new Error('Le navigateur n’est pas connecté : cliquez sur « Ouvrir le navigateur »'); return m; };
const tabOf = t => (t === 'ig' || t === 'tt' ? t : 'pr');

h('chrome:open', async c => { const m = manager(c); await m.launch(); return m.attach(); });          // ouvre (ou reutilise) le navigateur puis s'y connecte
h('chrome:attach', async c => manager(c).attach());
h('chrome:status', async c => { const m = manager(c); return { alive: await m.alive(), ...m.status() }; });
h('chrome:send', async (id, tab, method, params, timeoutMs) => {
  if (tab !== 'pr' && tab !== 'ig' && tab !== 'tt') throw new Error('onglet inconnu');
  if (typeof method !== 'string' || !/^[A-Z][A-Za-z]+\.[a-zA-Z]+$/.test(method)) throw new Error('commande refusée');
  return need(id).send(tab, method, params || {}, timeoutMs);
});
h('site:set', async (id, site) => {                      // change de site (PR.SOCIAL <-> TurboAbonnes) : le 1er onglet navigue vers l'autre site (memes connexions, memes reglages)
  id = idOf(id); const url = siteUrl(site === 'turbo' ? 'turbo' : 'pr'), m = mgrs[id];
  if (!m) return false;
  m.o.prUrl = url;
  if (m.isConnected()) {
    if (m instanceof EmbeddedManager) m.nav('pr', 'home');
    else await m.send('pr', 'Page.navigate', { url });
  }
  return true;
});
h('chrome:probe', async (id, tab) => need(id).probe(tabOf(tab)));
h('chrome:activate', async (id, tab) => need(id).activate(tabOf(tab)));
h('chrome:takeNewWindows', async id => need(id).takeNewWindows());
h('chrome:setCapture', async (id, on) => { const m = mgrs[idOf(id)]; if (m) m.setCapture(!!on); return true; });
h('chrome:setSaver', async (id, on) => { const m = mgrs[idOf(id)]; if (m && m.setSaver) await m.setSaver(!!on); return true; });
h('chrome:tabUrl', async (id, tab) => { const m = mgrs[idOf(id)]; return m ? m.tabUrl(tabOf(tab)) : ''; });
h('chrome:screenshot', async (id, tab, q) => need(id).screenshot(tabOf(tab), Math.max(20, Math.min(90, parseInt(q, 10) || 40))));
h('chrome:disconnect', async id => { const m = mgrs[idOf(id)]; if (m) m.disconnect(); return true; });
h('chrome:quit', async id => { const m = mgrs[idOf(id)]; if (m) await m.quitBrowser(); return true; });
h('chrome:remove', async id => {                       // « Supprimer ce navigateur » : ferme tout et oublie le gestionnaire (les connexions restent dans leur profil)
  id = idOf(id); const m = mgrs[id];
  if (m) { try { m.disconnect(); if (m.destroy) m.destroy(); } catch (e) { /* ignore */ } }
  delete mgrs[id]; delete mgrKeys[id]; delete pendingLayouts[id]; return true;
});

// ---- navigateur integre : place de la scene dans la fenetre, boutons precedent / suivant / recharger
const num = v => (typeof v === 'number' && isFinite(v) ? v : 0);
h('embed:layout', async (id, rect, show) => {
  id = idOf(id);
  const r = rect && typeof rect === 'object' ? { x: num(rect.x), y: num(rect.y), width: num(rect.width), height: num(rect.height) } : null;
  const good = !!(r && r.width > 0 && r.height > 0);
  pendingLayouts[id] = { rect: good ? r : null, show: !!show && good };
  const m = mgrs[id]; if (m && m.layout) m.layout(pendingLayouts[id].rect, pendingLayouts[id].show);
  return true;
});
h('embed:nav', async (id, tab, action) => {
  const m = need(id); if (!m.nav) throw new Error('Le navigateur intégré n’est pas utilisé');
  return m.nav(tabOf(tab), String(action || ''));
});

h('embed:goto', async (id, tab, url) => {
  const m = need(id); if (!m.goto) throw new Error('Le navigateur intégré n’est pas utilisé');
  return m.goto(tabOf(tab), String(url == null ? '' : url).slice(0, 2000));
});
h('embed:clear', async (id, scope, tab) => {
  const m = need(id); if (!m.clearData) throw new Error('Le navigateur intégré n’est pas utilisé');
  return m.clearData(String(scope || ''), tabOf(tab));
});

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
h('update:state', async () => updater.snapshot());
h('update:check', async () => updater.check(true));
h('update:install', async () => { updater.install().catch(() => {}); return updater.snapshot(); });        // la progression arrive par « update:state »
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
    for (const id of IDS) for (const p of [partsOf(id).pr, partsOf(id).ig, partsOf(id).tt, partsOf(id, true).pr, partsOf(id, true).ig, partsOf(id, true).tt]) {
      const ses = session.fromPartition(p);
      ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));      // camera, micro, notifications, localisation : refuses
    }
    createWindow();
    lic.sync().catch(() => {});
    if (app.isPackaged) { setTimeout(() => updater.check(false).catch(() => {}), 15000); const t = setInterval(() => updater.check(false).catch(() => {}), 30 * 60 * 1000); if (t.unref) t.unref(); }      // la verification elle-meme est limitee a 1 fois / 6 h
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  // Chrome reste ouvert quand on quitte l'appli (le profil et les connexions sont conserves) ; le navigateur integre se ferme avec la fenetre
  app.on('window-all-closed', () => { for (const id of IDS) if (mgrs[id]) mgrs[id].disconnect(); if (process.platform !== 'darwin') app.quit(); });
}
start();

module.exports = { PR_URL, TB_URL, IG_URL, TT_URL, WA_NUMBER, TG_USER, IDS, partsOf, cfgOf, requestMessage };
