/* Teste main.js + preload.js SANS Electron (indisponible ici) : un faux module « electron » enregistre les gestionnaires IPC,
 * le vrai preload.js construit l'API de la fenetre au-dessus, et on l'appelle comme le ferait la fenetre.
 * Le navigateur est un VRAI Chromium sans fenetre (lance par ChromeManager via un petit script), reseau coupe.
 * La licence utilise une cle de TEST (jetons signes par le vrai LicenseCodec Java). Lancer : NODE_PATH=... node tests/main-ipc-test.js */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const Module = require('module');
const { chromium } = require('playwright');
const { portFree } = require('../core/cdp.js');
const LIC = require('../core/license.js');
const V = JSON.parse(fs.readFileSync(path.join(__dirname, 'vectors', 'license-vectors.json'), 'utf8'));
let pass = 0, fail = 0;
function ck(name, cond, extra) { if (cond) pass++; else { fail++; console.log('  ✗ ECHEC : ' + name + (extra !== undefined ? '  → ' + extra : '')); } }
const tmp = p => fs.mkdtempSync(path.join(os.tmpdir(), p));
const tok = n => V.tokens.find(t => t.name === n).token;

// ---- copie du projet (la cle de test n'est JAMAIS ecrite dans le vrai dossier)
const SRC = path.join(__dirname, '..'), WORK = tmp('prbot-main-');
const APP = path.join(WORK, 'app'); fs.mkdirSync(APP);
for (const f of ['main.js', 'preload.js', 'package.json']) fs.copyFileSync(path.join(SRC, f), path.join(APP, f));
for (const d of ['core', 'renderer', 'build']) cp.execSync('cp -r ' + JSON.stringify(path.join(SRC, d)) + ' ' + JSON.stringify(APP));
const USER = path.join(WORK, 'userData'); fs.mkdirSync(USER);

// ---- faux electron
const handlers = {}, appOn = {}, opened = [], notes = [], exposed = {}, windows = [], contentsCreated = [];
let clip = '', aumid = '', quit = false, lock = true;
const fakeElectron = {
  app: { getPath: () => USER, getVersion: () => '0.2.0', isPackaged: false, setAppUserModelId: n => { aumid = n; }, requestSingleInstanceLock: () => lock, on: (e, f) => { appOn[e] = f; }, whenReady: () => Promise.resolve(), quit: () => { quit = true; } },
  BrowserWindow: class {
    constructor(o) { this.opts = o; this.sent = []; this.wcOn = {}; this.winOn = {}; this.loaded = ''; windows.push(this);
      this.webContents = { on: (e, f) => { this.wcOn[e] = f; }, setWindowOpenHandler: f => { this.openHandler = f; }, send: (...a) => this.sent.push(a) }; }
    setMenuBarVisibility() {} setFullScreen(on) { this.full = !!on; } loadFile(f) { this.loaded = f; } on(e, f) { this.winOn[e] = f; } isDestroyed() { return false; } isMinimized() { return false; } focus() {} restore() {}
    static getAllWindows() { return windows; }
  },
  ipcMain: { handle: (ch, fn) => { handlers[ch] = fn; } },
  clipboard: { readText: () => clip, writeText: t => { clip = t; } },
  session: { fromPartition: p => ({ setUserAgent() {}, setPermissionRequestHandler(f) { this.perm = f; }, p }) },
  shell: { openExternal: async u => { opened.push(u); }, beep() {} },
  Notification: class { static isSupported() { return true; } constructor(o) { notes.push(o); } show() {} },
  ipcRenderer: { invoke: async (ch, ...a) => { if (!handlers[ch]) throw new Error('canal inconnu ' + ch); return handlers[ch]({}, ...a); }, on() {}, removeListener() {} },
  contextBridge: { exposeInMainWorld: (n, api) => { exposed[n] = api; } }
};
const origLoad = Module._load;
Module._load = function (req, parent, isMain) { if (req === 'electron') return fakeElectron; return origLoad.call(this, req, parent, isMain); };

// ---- horloge et appareil de TEST pour la licence (le vrai LicenseManager, seulement seed / heure / reseau injectes)
const T0 = Date.now(), clock = { off: 0, get now() { return Date.UTC(2026, 11, 20, 10, 0, 0) + (Date.now() - T0) + this.off; } };   // horloge qui avance, avec un decalage reglable
function patchLicense() {
  const p = path.join(APP, 'core', 'license.js'); delete require.cache[p];
  const real = require(p);
  class TestLM extends real.LicenseManager { constructor(o) { super(Object.assign({}, o, { seed: V.seeds.dev1, now: () => clock.now, netTime: async () => clock.now, tzOffsetMs: () => 0 })); } }
  require.cache[p].exports = Object.assign({}, real, { LicenseManager: TestLM });
}
function loadMain() {
  for (const k of Object.keys(require.cache)) if (k.startsWith(APP)) delete require.cache[k];
  for (const k of Object.keys(handlers)) delete handlers[k];
  windows.length = 0; patchLicense();
  const m = require(path.join(APP, 'main.js'));
  delete require.cache[path.join(APP, 'preload.js')]; require(path.join(APP, 'preload.js'));
  return m;
}
const api = () => exposed.prbot;
const wait = ms => new Promise(r => setTimeout(r, ms));
async function fails(p) { try { await p; return null; } catch (e) { return e.message; } }

// ---- navigateur de test : Chromium sans fenetre, sans reseau, une seule page au lancement
const wrapper = path.join(WORK, 'chrome-test.sh');
fs.writeFileSync(wrapper, '#!/bin/sh\nargs=""\nfor a in "$@"; do case "$a" in --*) args="$args $a";; esac; done\nexec ' + chromium.executablePath() + ' --headless=new --no-sandbox --host-resolver-rules="MAP * ~NOTFOUND" $args\n', { mode: 0o755 });

(async () => {
  // =============== 1. sans cle de licence : verrouille ===============
  let m = loadMain(); await wait(50);
  ck('AppUserModelId défini (mg.prbot.pc)', aumid === 'mg.prbot.pc', aumid);
  ck('une fenêtre est créée', windows.length === 1);
  const w = windows[0];
  ck('titre, icône, isolation, pas de node, sandbox', w.opts.title === 'TurboPR PC' && fs.existsSync(w.opts.icon) && w.opts.webPreferences.contextIsolation === true && w.opts.webPreferences.nodeIntegration === false && w.opts.webPreferences.sandbox === true, JSON.stringify(w.opts.webPreferences));
  ck('icône = build/icon.png (logo OneSpace)', /build[\\/]icon\.png$/.test(w.opts.icon || ''));
  ck('charge renderer/index.html', /renderer[\\/]index\.html$/.test(w.loaded));
  let ev = { prevented: false, preventDefault() { this.prevented = true; } };
  w.wcOn['will-navigate'](ev); ck('la fenêtre ne navigue jamais ailleurs', ev.prevented);
  ck('window.open de la fenêtre refusé', w.openHandler({ url: 'https://x' }).action === 'deny');
  const att = (src) => { const e = { prevented: false, preventDefault() { this.prevented = true; } }, wp = { preload: 'x.js', nodeIntegration: true }; w.wcOn['will-attach-webview'](e, wp, { src }); return { e, wp }; };
  let a1 = att('https://pr.social/tasks'); ck('webview PR.SOCIAL autorisé, sans preload ni node', !a1.e.prevented && !a1.wp.preload && a1.wp.nodeIntegration === false && a1.wp.sandbox === true);
  ck('webview Instagram autorisé', !att('https://www.instagram.com/').e.prevented);
  ck('webview faux site local autorisé (essais)', !att('http://127.0.0.1:8123/').e.prevented);
  ck('webview autre site REFUSÉ', att('https://evil.example.com/').e.prevented && att('https://pr.social.evil.com/').e.prevented && att('file:///etc/passwd').e.prevented);
  const wc = { getType: () => 'webview', setWindowOpenHandler(f) { this.f = f; } };      // 'web-contents-created' est enregistre via app.on : on le declenche
  appOn['web-contents-created']({}, wc); const r0 = wc.f({ url: 'https://www.instagram.com/p/1/' });
  ck('popup d’un webview : refusée et adresse envoyée au bot', r0.action === 'deny' && w.sent.some(s => s[0] === 'open-url' && s[1] === 'https://www.instagram.com/p/1/'));

  let li = await api().license.info();
  ck('sans clé : « Licence non configurée » (verrouillé)', li.status === LIC.NO_KEY && !li.active && /non configurée/i.test(li.title), li.status);
  ck('code appareil affiché TB-XXXX-XXXX', /^TB-[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(li.device), li.device);

  // =============== 2. avec la cle de TEST ===============
  fs.mkdirSync(path.join(APP, 'assets'), { recursive: true }); fs.writeFileSync(path.join(APP, 'assets', 'license_pubkey.txt'), V.pubkey + '\n');
  m = loadMain(); await wait(50);
  li = await api().license.info();
  ck('clé présente, pas de jeton : « Licence requise »', li.status === LIC.NONE && !li.active && /requise/i.test(li.title), li.status);
  ck('code appareil = celui de Java pour cet appareil de test', li.device === 'TB-' + V.codes.dev1, li.device);

  // ---- licence : refus avant activation
  let e = await fails(api().chrome.io.send('pr', 'Runtime.evaluate', { expression: '1' }));
  ck('commande avant connexion : refusée proprement', /pas connecté/i.test(e || ''), e);
  ck('méthode CDP invalide refusée', /commande refusée/.test(await fails(api().chrome.io.send('pr', 'rm -rf /', {})) || ''));
  ck('onglet inconnu refusé', /onglet inconnu/.test(await fails(api().chrome.io.send('zz', 'Page.reload', {})) || ''));

  // ---- activation
  let r = await api().license.activate('n’importe quoi');
  ck('jeton illisible refusé', !r.ok && /illisible|invalide/i.test(r.message), r.message);
  r = await api().license.activate(tok('signed_by_other_key')); ck('jeton signé par une autre clé refusé', !r.ok && /invalide/i.test(r.message), r.message);
  r = await api().license.activate(tok('until_2030_dev2')); ck('jeton d’un autre appareil refusé (message clair)', !r.ok && /autre appareil/i.test(r.message), r.message);
  r = await api().license.activate(tok('until_2026-12-10_dev1_passed')); ck('jeton dépassé refusé', !r.ok && /plus valable|dépassée/i.test(r.message), r.message);
  r = await api().license.activate(tok('legacy_until_v2_dev1')); ck('ancien format refusé', !r.ok && /ancien format/i.test(r.message), r.message);
  li = await api().license.info(); ck('toujours verrouillé après les refus', !li.active);

  // ---- navigateur (Chromium de test) : ouverture autorisee, commandes de page verrouillees tant que pas de licence
  const port = await (async () => { for (let p = 9660; p < 9760; p++) if (await portFree(p)) return p; })();
  process.env.PRBOT_BROWSER = wrapper;
  const cfg = { port, browserPath: '' };
  let st = await api().chrome.status(cfg); ck('Chrome fermé : alive=false connected=false', st.alive === false && st.connected === false);
  st = await api().chrome.open(cfg);
  ck('Ouvrir Chrome : connecté, port, onglets PR.SOCIAL et Instagram', st.connected && st.port === port && !!st.pr && !!st.ig, JSON.stringify(st));
  await wait(800); st = await api().chrome.status(cfg);
  ck('les deux onglets ont bien reçu leur adresse (PR.SOCIAL / Instagram)', /pr\.social|chrome-error/.test(st.pr.url) && /instagram\.com|chrome-error/.test(st.ig.url), JSON.stringify(st));
  st = await api().chrome.status(cfg); ck('statut : alive + connecté', st.alive && st.connected);
  e = await fails(api().chrome.io.send('pr', 'Runtime.evaluate', { expression: '1+1', returnByValue: true }));
  ck('SANS licence : commande de page refusée (« Licence requise »)', /^Licence requise/.test(e || ''), e);
  ck('SANS licence : lecture de l’aperçu refusée aussi', /^Licence requise/.test(await fails(api().chrome.screenshot('pr')) || ''));
  const wins = await api().chrome.io.takeNewWindows(); ck('takeNewWindows (sans licence) fonctionne', Array.isArray(wins));

  r = await api().license.activate(tok('until_2030_dev1'));
  ck('jeton valide : licence activée', r.ok && r.info.active && /accepté/i.test(r.message), r.message);
  ck('info : date de fin et durée restante', r.info.expiresAt > clock.now && /Expire le/.test(r.info.text) && r.info.color === 'green', r.info.text);
  await wait(5200);                                                     // le cache « isActive » dure 5 s
  const ev2 = await api().chrome.io.send('pr', 'Runtime.evaluate', { expression: '1+1', returnByValue: true });
  ck('AVEC licence : commande de page acceptée (1+1 = 2)', ev2.result && ev2.result.value === 2, JSON.stringify(ev2));
  const probe = await api().chrome.io.probe('pr'); ck('probe lit titre / adresse sans rien injecter', probe && typeof probe.u === 'string' && typeof probe.t === 'string', JSON.stringify(probe));
  const shot = await api().chrome.screenshot('pr'); ck('aperçu : image JPEG en data-URL', /^data:image\/jpeg;base64,/.test(shot) && shot.length > 500, shot.slice(0, 40));
  await api().chrome.io.setCapture(true); ck('setCapture sans erreur', true);
  ck('tabUrl lit l’adresse de l’onglet', /pr\.social|chrome-error|about:/.test(await api().chrome.io.tabUrl('pr')));

  // ---- horloge reculee : verrouille
  clock.off -= 3 * 86400000; await wait(5200);
  li = await api().license.info(); ck('heure du PC reculée : licence refusée', !li.active && li.status === LIC.CLOCK, li.status);
  e = await fails(api().chrome.io.send('pr', 'Runtime.evaluate', { expression: '2' })); ck('heure reculée : commandes de page refusées', /^Licence requise/.test(e || ''), e);
  clock.off += 3 * 86400000; await wait(5200);
  li = await api().license.info(); ck('heure remise : licence de nouveau active', li.active, li.status);

  // ---- déconnexion / fermeture
  await api().chrome.disconnect(); st = await api().chrome.status(cfg); ck('déconnecté : Chrome reste ouvert (alive) mais non connecté', st.alive && !st.connected);
  st = await api().chrome.attach(cfg); ck('Connecter : se rebranche sur le Chrome déjà ouvert', st.connected);
  await api().chrome.quit(); await wait(600); st = await api().chrome.status(cfg); ck('Fermer Chrome : plus rien sur le port', !st.alive && !st.connected);
  e = await fails(api().chrome.attach(cfg)); ck('Connecter sans Chrome : message clair', /Ouvrir Chrome/.test(e || ''), e);

  // =============== 3. contacts ===============
  const msg = 'Bonjour, je souhaite obtenir un jeton TurboPR.\nCode appareil : TB-' + V.codes.dev1;
  await api().contact.whatsapp();
  ck('WhatsApp : https://wa.me/261322064574?text=<message>', opened[opened.length - 1] === 'https://wa.me/261322064574?text=' + encodeURIComponent(msg), opened[opened.length - 1]);
  ck('WhatsApp : le message contient le code appareil', decodeURIComponent(opened[opened.length - 1].split('?text=')[1]).indexOf('TB-' + V.codes.dev1) > 0);
  const t = await api().contact.telegram();
  ck('Telegram : https://t.me/afreebotelegram', opened[opened.length - 1] === 'https://t.me/afreebotelegram' && t.copied === true, opened[opened.length - 1]);
  ck('Telegram : message copié dans le presse-papiers', clip === msg, clip);
  const cw = windows[0];      // la fenetre courante (main.js a ete recharge)
  await api().app.fullscreen(true); ck('plein écran : la fenêtre passe en plein écran', cw.full === true);
  await api().app.fullscreen(false); ck('plein écran : retour fenêtre', cw.full === false);
  const dc = await api().contact.copyDevice(); ck('copier le code appareil', dc === 'TB-' + V.codes.dev1 && clip === dc);
  await api().writeClipboard('abc'); ck('presse-papiers écrire / lire', (await api().readClipboard()) === 'abc');
  const ai = await api().app.info(); ck('app:info', ai.version === '0.2.0' && ai.userData === USER);
  await api().app.notify('TurboPR PC', 'fini'); ck('notification affichée', notes.length === 1 && notes[0].title === 'TurboPR PC' && notes[0].body === 'fini');
  ck('aucune URL ouverte hors WhatsApp / Telegram', opened.every(u => /^https:\/\/(wa\.me\/261322064574\?text=|t\.me\/afreebotelegram$)/.test(u)), opened.join(' | '));

  // =============== 4. validations de reglages ===============
  const cf = m.cfgOf;
  ck('port borné', cf({ port: 1 }).port === 1024 && cf({ port: 99999 }).port === 65535 && cf({}).port === 9223);
  ck('chemin relatif refusé', cf({ browserPath: 'chrome.exe' }).custom === '' && cf({ browserPath: '..\\x\\y.exe' }).custom === '');
  ck('chemin absolu accepté (.exe sous Windows, tout sous Linux)', cf({ browserPath: process.platform === 'win32' ? 'C:\\Chrome\\chrome.exe' : '/usr/bin/chromium' }).custom !== '');
  ck('guillemets et retours supprimés', cf({ browserPath: '/a/b"c\n' }).custom.indexOf('"') < 0);

  // =============== 5. instance unique ===============
  lock = false; quit = false; loadMain(); await wait(30);
  ck('2e instance : l’application se ferme (la 1re reste)', quit === true);
  lock = true;
  appOn['window-all-closed']();

  Module._load = origLoad;
  console.log('\nmain.js + preload.js (IPC, faux electron + vrai Chromium) : ' + (pass + fail) + ' vérifications, ' + fail + ' échec(s)');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('EXCEPTION', e && e.stack || e); process.exit(2); });
