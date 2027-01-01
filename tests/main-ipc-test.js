/* Teste main.js + preload.js SANS Electron (indisponible ici) : un faux module « electron » enregistre les gestionnaires IPC,
 * le vrai preload.js construit l'API de la fenetre au-dessus, et on l'appelle comme le ferait la fenetre.
 * Mode Chrome : un VRAI Chromium sans fenetre (lance par ChromeManager via un petit script), reseau coupe.
 * Mode INTEGRE : faux WebContentsView portees par un vrai Chromium (tests/fake-electron.js).
 * Le jeton utilise une cle de TEST (jetons signes par le vrai LicenseCodec Java). Lancer : NODE_PATH=... node tests/main-ipc-test.js */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const Module = require('module');
const { chromium } = require('playwright');
const { portFree } = require('../core/cdp.js');
const { makeElectron } = require('./fake-electron.js');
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
const handlers = {}, appOn = {}, opened = [], notes = [], exposed = {}, windows = [];
let clip = '', aumid = '', quit = false, lock = true, embedded = null;      // embedded : faux electron du navigateur integre (cree apres le lancement de Chromium)
const fakeElectron = {
  app: { getPath: () => USER, getVersion: () => '0.4.0', isPackaged: false, setAppUserModelId: n => { aumid = n; }, requestSingleInstanceLock: () => lock, on: (e, f) => { appOn[e] = f; }, whenReady: () => Promise.resolve(), quit: () => { quit = true; } },
  BrowserWindow: class {
    constructor(o) { this.opts = o; this.sent = []; this.wcOn = {}; this.winOn = {}; this.loaded = ''; windows.push(this);
      this.webContents = { on: (e, f) => { this.wcOn[e] = f; }, setWindowOpenHandler: f => { this.openHandler = f; }, send: (...a) => this.sent.push(a) };
      this.children = []; this.contentView = { addChildView: v => { this.children.push(v); }, removeChildView: v => { this.children = this.children.filter(x => x !== v); } }; }
    setMenuBarVisibility() {} setFullScreen(on) { this.full = !!on; } loadFile(f) { this.loaded = f; } on(e, f) { this.winOn[e] = f; } isDestroyed() { return false; } isMinimized() { return false; } focus() {} restore() {}
    static getAllWindows() { return windows; }
  },
  ipcMain: { handle: (ch, fn) => { handlers[ch] = fn; } },
  clipboard: { readText: () => clip, writeText: t => { clip = t; } },
  get WebContentsView() { return embedded.E.WebContentsView; },
  get session() { return embedded.E.session; },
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
  const pwb = await chromium.launch({ args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND'] });     // reseau coupe : les vraies adresses ne se chargent pas
  embedded = makeElectron(pwb);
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
  ck('plus de <webview> : aucune balise ni écouteur « webview » dans la fenêtre', w.opts.webPreferences.webviewTag !== true && !w.wcOn['will-attach-webview'] && !appOn['web-contents-created']);
  ck('fenêtre : fond sombre, taille minimale raisonnable', w.opts.backgroundColor === '#0a0a0f' && w.opts.minWidth <= 400);

  let li = await api().license.info();
  ck('sans clé : « Clé de l’administrateur absente » (verrouillé)', li.status === LIC.NO_KEY && !li.active && /absente/i.test(li.title) && !/licence/i.test(li.title + li.text), li.title + ' | ' + li.text);
  ck('code appareil affiché TB-XXXX-XXXX', /^TB-[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(li.device), li.device);

  // =============== 2. avec la cle de TEST ===============
  fs.mkdirSync(path.join(APP, 'assets'), { recursive: true }); fs.writeFileSync(path.join(APP, 'assets', 'license_pubkey.txt'), V.pubkey + '\n');
  m = loadMain(); await wait(50);
  li = await api().license.info();
  ck('clé présente, pas de jeton : « Jeton requis » (le mot « licence » n’apparaît nulle part)', li.status === LIC.NONE && !li.active && /Jeton requis/.test(li.title) && !/licence/i.test(li.title + li.text), li.title + ' | ' + li.text);
  ck('code appareil = celui de Java pour cet appareil de test', li.device === 'TB-' + V.codes.dev1, li.device);

  // ---- licence : refus avant activation
  let e = await fails(api().chrome.io.send('1', 'pr', 'Runtime.evaluate', { expression: '1' }));
  ck('commande avant connexion : refusée proprement', /pas connecté/i.test(e || ''), e);
  ck('méthode CDP invalide refusée', /commande refusée/.test(await fails(api().chrome.io.send('1', 'pr', 'rm -rf /', {})) || ''));
  ck('onglet inconnu refusé', /onglet inconnu/.test(await fails(api().chrome.io.send('1', 'zz', 'Page.reload', {})) || ''));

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
  const cfg = { port, browserPath: '', mode: 'chrome', browser: 'auto' };
  let st = await api().chrome.status(cfg); ck('Chrome fermé : alive=false connected=false', st.alive === false && st.connected === false);
  st = await api().chrome.open(cfg);
  ck('Ouvrir Chrome : connecté, port, onglets PR.SOCIAL et Instagram', st.connected && st.port === port && !!st.pr && !!st.ig, JSON.stringify(st));
  await wait(800); st = await api().chrome.status(cfg);
  ck('les deux onglets ont bien reçu leur adresse (PR.SOCIAL / Instagram)', /pr\.social|chrome-error/.test(st.pr.url) && /instagram\.com|chrome-error/.test(st.ig.url), JSON.stringify(st));
  st = await api().chrome.status(cfg); ck('statut : alive + connecté', st.alive && st.connected);
  e = await fails(api().chrome.io.send('1', 'pr', 'Runtime.evaluate', { expression: '1+1', returnByValue: true }));
  ck('SANS jeton : commande de page refusée (« Jeton requis »)', /^Jeton requis/.test(e || ''), e);
  ck('SANS jeton : lecture de l’aperçu refusée aussi', /^Jeton requis/.test(await fails(api().chrome.screenshot('1', 'pr')) || ''));
  const wins = await api().chrome.io.takeNewWindows('1'); ck('takeNewWindows (sans licence) fonctionne', Array.isArray(wins));

  r = await api().license.activate(tok('until_2030_dev1'));
  ck('jeton valide : jeton activé', r.ok && r.info.active && /Jeton accepté/.test(r.message) && !/licence/i.test(r.message), r.message);
  ck('info : date de fin et durée restante', r.info.expiresAt > clock.now && /Expire le/.test(r.info.text) && r.info.color === 'green', r.info.text);
  await wait(5200);                                                     // le cache « isActive » dure 5 s
  const ev2 = await api().chrome.io.send('1', 'pr', 'Runtime.evaluate', { expression: '1+1', returnByValue: true });
  ck('AVEC jeton : commande de page acceptée (1+1 = 2)', ev2.result && ev2.result.value === 2, JSON.stringify(ev2));
  const probe = await api().chrome.io.probe('1', 'pr'); ck('probe lit titre / adresse sans rien injecter', probe && typeof probe.u === 'string' && typeof probe.t === 'string', JSON.stringify(probe));
  const shot = await api().chrome.screenshot('1', 'pr'); ck('aperçu : image JPEG en data-URL', /^data:image\/jpeg;base64,/.test(shot) && shot.length > 500, shot.slice(0, 40));
  await api().chrome.io.setCapture('1', true); ck('setCapture sans erreur', true);
  ck('tabUrl lit l’adresse de l’onglet', /pr\.social|chrome-error|about:/.test(await api().chrome.io.tabUrl('1', 'pr')));

  // ---- horloge reculee : verrouille
  clock.off -= 3 * 86400000; await wait(5200);
  li = await api().license.info(); ck('heure du PC reculée : jeton refusé', !li.active && li.status === LIC.CLOCK, li.status);
  e = await fails(api().chrome.io.send('1', 'pr', 'Runtime.evaluate', { expression: '2' })); ck('heure reculée : commandes de page refusées', /^Jeton requis/.test(e || ''), e);
  clock.off += 3 * 86400000; await wait(5200);
  li = await api().license.info(); ck('heure remise : jeton de nouveau actif', li.active, li.status);

  // ---- déconnexion / fermeture
  await api().chrome.disconnect('1'); st = await api().chrome.status(cfg); ck('déconnecté : Chrome reste ouvert (alive) mais non connecté', st.alive && !st.connected);
  st = await api().chrome.attach(cfg); ck('Connecter : se rebranche sur le Chrome déjà ouvert', st.connected);
  await api().chrome.quit('1'); await wait(600); st = await api().chrome.status(cfg); ck('Fermer Chrome : plus rien sur le port', !st.alive && !st.connected);
  e = await fails(api().chrome.attach(cfg)); ck('Connecter sans Chrome : message clair', /Ouvrir Chrome/.test(e || ''), e);
  ck('mode Chrome : aucune vue intégrée créée', windows[0].children.length === 0);

  // =============== 2b. navigateur INTEGRE (choix par defaut) ===============
  {
    const { OFF } = require('../core/embedded.js'), cw0 = windows[0], emb = { port, browserPath: '', mode: 'embedded', browser: 'auto' };
    const before = embedded.log.views.length;
    await api().embed.layout('1', { x: 410, y: 140, width: 860, height: 520 }, true);         // la fenetre envoie la place de la scene (avant meme l'ouverture)
    st = await api().chrome.open(emb);
    const vs = embedded.log.views.slice(before);
    ck('intégré : ouvert et connecté (« Chromium intégré »), 3 vues dans la fenêtre', st.connected && st.embedded === true && /Chromium intégré/.test(st.browser) && vs.length === 3 && cw0.children.length === 3, JSON.stringify(st));
    ck('intégré : le mode Chrome précédent a été remplacé (un seul navigateur à la fois)', st.port === 0);
    ck('intégré : la vue PR.SOCIAL occupe la scène (position envoyée par la fenêtre), Instagram hors écran', vs[0].bounds.x === 410 && vs[0].bounds.y === 140 && vs[0].bounds.width === 860 && vs[0].bounds.height === 520 && vs[1].bounds.x >= OFF, JSON.stringify(vs.map(v => v.bounds)));
    ck('intégré : partitions persistantes (connexions gardées) et vues isolées', vs[0].opts.webPreferences.partition === 'persist:prsocial' && vs[1].opts.webPreferences.partition === 'persist:instagram' && vs.every(v => v.opts.webPreferences.sandbox === true && v.opts.webPreferences.nodeIntegration === false));
    await wait(800);
    const e2 = await api().chrome.io.send('1', 'pr', 'Runtime.evaluate', { expression: '6*7', returnByValue: true });
    ck('intégré + jeton actif : commande de page acceptée (6×7 = 42)', e2.result && e2.result.value === 42, JSON.stringify(e2));
    ck('intégré : sondage et adresse lus', typeof (await api().chrome.io.probe('1', 'pr')).u === 'string' && typeof (await api().chrome.io.tabUrl('1', 'pr')) === 'string');
    ck('intégré : la fenêtre reçoit l’état des pages (adresse, précédent / suivant)', cw0.sent.some(a => a[0] === 'embed:state' && a[1] === '1' && (a[2].tab === 'pr' || a[2].tab === 'ig') && 'canBack' in a[2]), JSON.stringify(cw0.sent.filter(a => a[0] === 'embed:state').slice(-1)));
    ck('intégré : pas d’aperçu par captures (inutile)', /inutile/i.test(await fails(api().chrome.screenshot('1', 'pr')) || ''));
    await api().chrome.io.activate('1', 'ig'); ck('intégré : onglet Instagram devant', vs[1].bounds.x === 410 && vs[0].bounds.x >= OFF, JSON.stringify(vs.map(v => v.bounds.x)));
    await api().chrome.io.activate('1', 'pr');
    ck('boutons ◀ ▶ ⟳ : « recharger », « précédent », « suivant » acceptés sans erreur', (await fails(api().embed.nav('1', 'pr', 'reload'))) === null && (await fails(api().embed.nav('1', 'pr', 'back'))) === null && (await fails(api().embed.nav('1', 'ig', 'forward'))) === null);
    ck('… action inconnue refusée', /inconnue/.test(await fails(api().embed.nav('1', 'pr', 'zzz')) || ''));
    const gu = await api().embed.goto('1', 'pr', 'localhost:9/tasks?ipc=1');
    ck('adresse tapée : « embed.goto » ouvre l’adresse (https:// ajouté si absent)', /^https:\/\/localhost:9\/tasks\?ipc=1$/.test(gu), String(gu));
    ck('adresse tapée : javascript: / file: refusés par le programme principal', /http/.test(await fails(api().embed.goto('1', 'pr', 'javascript:alert(1)')) || '') && /http/.test(await fails(api().embed.goto('1', 'pr', 'file:///C:/Windows/win.ini')) || ''));
    ck('menu données : « cache » accepté, choix inconnu refusé', (await fails(api().embed.clear('1', 'cache', 'pr'))) === null && /inconnu/.test(await fails(api().embed.clear('1', 'zzz', 'pr')) || ''));
    ck('menu données : « cache » vide le cache des 2 sessions du navigateur 1 seulement', ['persist:prsocial', 'persist:instagram'].every(p => embedded.log.ses[p] && embedded.log.ses[p].calls.some(c => c[0] === 'cache')) && !Object.keys(embedded.log.ses).some(p => /-2$|-3$/.test(p) && embedded.log.ses[p].calls.some(c => c[0] === 'cache')), JSON.stringify(Object.keys(embedded.log.ses)));
    await api().embed.layout('1', { x: 410, y: 140, width: 860, height: 520 }, false);
    ck('panneau ouvert (Réglages…) : les vues sont cachées hors écran, taille gardée', vs[0].bounds.x >= OFF && vs[1].bounds.x >= OFF && vs[0].bounds.width === 860);
    await api().embed.layout('1', { x: 'a', y: 0, width: -5, height: 'zz' }, true);
    ck('mesures absurdes : rien n’est affiché (pas d’erreur)', vs[0].bounds.x >= OFF && vs[1].bounds.x >= OFF);
    await api().embed.layout('1', { x: 300, y: 120, width: 1000, height: 600 }, true);
    ck('mesures valides : de nouveau affiché', vs[0].bounds.x === 300 && vs[0].bounds.width === 1000);
    // retour a Chrome / Edge / Brave : les vues integrees sont retirees
    const sc = await api().chrome.status(cfg);
    ck('choix Chrome : les vues intégrées sont retirées, le manager change', cw0.children.length === 0 && sc.embedded !== true && sc.connected === false, JSON.stringify(sc));
    ck('choix du navigateur transmis (edge / brave / chrome seulement, sinon auto)', m.cfgOf({ browser: 'edge' }).prefer === 'edge' && m.cfgOf({ browser: 'brave' }).prefer === 'brave' && m.cfgOf({ browser: 'chrome' }).prefer === 'chrome' && m.cfgOf({ browser: 'firefox' }).prefer === '' && m.cfgOf({}).mode === 'embedded' && m.cfgOf({ mode: 'chrome' }).mode === 'chrome');
    ck('« Autre navigateur » : le chemin n’est pris que dans ce cas', m.cfgOf({ browser: 'custom', browserPath: process.platform === 'win32' ? 'C:\\\\x\\\\y.exe' : '/usr/bin/chromium' }).custom !== '' && m.cfgOf({ browser: 'edge', browserPath: '/usr/bin/chromium' }).custom === '');
  }

  // =============== 2c. PLUSIEURS navigateurs (jusqu'a 4) : sessions, vues, ports et robots separes ===============
  {
    const { OFF } = require('../core/embedded.js'), cw0 = windows[0];
    const before = embedded.log.views.length;
    const c2 = { id: '2', port: 9301, browserPath: '', mode: 'embedded', browser: 'auto' }, c3 = { id: '3', port: 9302, browserPath: '', mode: 'embedded', browser: 'auto' };
    ck('partitions : navigateur 1 garde ses noms d’origine (connexions conservées), les autres ont les leurs', JSON.stringify(m.partsOf('1')) === JSON.stringify({ pr: 'persist:prsocial', ig: 'persist:instagram', tt: 'persist:tiktok' }) && m.partsOf('2').pr === 'persist:prsocial-2' && m.partsOf('4').ig === 'persist:instagram-4', JSON.stringify([m.partsOf('1'), m.partsOf('2'), m.partsOf('4')]));
    ck('nombre maximum : 4 navigateurs', JSON.stringify(m.IDS) === '["1","2","3","4"]');
    ck('navigateur inconnu refusé (5, abc, ../x)', /inconnu/.test(await fails(api().chrome.open(Object.assign({}, c2, { id: '5' }))) || '') && /inconnu/.test(await fails(api().chrome.io.probe('abc', 'pr')) || '') && /inconnu/.test(await fails(api().embed.layout('../x', { x: 0, y: 0, width: 10, height: 10 }, true)) || ''));
    await api().embed.layout('1', { x: 410, y: 140, width: 860, height: 520 }, true);
    const s1 = await api().chrome.open({ id: '1', port, browserPath: '', mode: 'embedded', browser: 'auto' });
    await api().embed.layout('2', { x: 10, y: 20, width: 400, height: 300 }, true);
    const s2 = await api().chrome.open(c2);
    const vs = embedded.log.views.slice(before);
    ck('deux navigateurs intégrés ouverts en même temps : 6 vues dans la fenêtre', s1.connected && s2.connected && vs.length === 6 && cw0.children.length === 6, vs.length + ' / ' + cw0.children.length);
    ck('chacun a SES partitions (sessions, cookies, connexions) : aucune partagée', vs[3].opts.webPreferences.partition === 'persist:prsocial-2' && vs[4].opts.webPreferences.partition === 'persist:instagram-2' && vs[0].opts.webPreferences.partition === 'persist:prsocial' && new Set(vs.map(v => v.opts.webPreferences.partition)).size === 6 && vs[2].opts.webPreferences.partition === 'persist:tiktok' && vs[5].opts.webPreferences.partition === 'persist:tiktok-2');
    ck('chacun a SA place : navigateur 1 sur sa scène, navigateur 2 sur la sienne', vs[0].bounds.x === 410 && vs[3].bounds.x === 10 && vs[3].bounds.width === 400 && vs[1].bounds.x >= OFF && vs[4].bounds.x >= OFF, JSON.stringify(vs.map(v => v.bounds)));
    await wait(800);
    const a1 = await api().chrome.io.send('1', 'pr', 'Runtime.evaluate', { expression: 'window.__who = "un"', returnByValue: true });
    const a2 = await api().chrome.io.send('2', 'pr', 'Runtime.evaluate', { expression: 'window.__who = "deux"', returnByValue: true });
    const b1 = await api().chrome.io.send('1', 'pr', 'Runtime.evaluate', { expression: 'window.__who', returnByValue: true });
    const b2 = await api().chrome.io.send('2', 'pr', 'Runtime.evaluate', { expression: 'window.__who', returnByValue: true });
    ck('les commandes vont au BON navigateur (pages séparées : « un » / « deux »)', b1.result.value === 'un' && b2.result.value === 'deux', JSON.stringify([b1.result, b2.result]));
    // ---- site de chaque navigateur : PR.SOCIAL ou TurboAbonnés
    ck('sites : adresses des deux sites, « turbo » seulement si demandé', m.PR_URL === 'https://pr.social/tasks' && m.TB_URL === 'https://app.turboabonnes.com/tasks' && m.cfgOf({ site: 'turbo' }).site === 'turbo' && m.cfgOf({ site: 'x' }).site === 'pr' && m.cfgOf({}).site === 'pr');
    ck('site:set sur un navigateur connecté : accepté (le 1er onglet navigue vers l’autre site)', (await fails(api().chrome.site('2', 'turbo'))) === null && (await fails(api().chrome.site('2', 'pr'))) === null);
    ck('site:set : navigateur inconnu refusé', /inconnu/.test(await fails(api().chrome.site('9', 'turbo')) || ''));
    await api().chrome.io.activate('2', 'ig');
    ck('onglet Instagram du navigateur 2 devant sans toucher au navigateur 1', vs[4].bounds.x === 10 && vs[3].bounds.x >= OFF && vs[0].bounds.x === 410, JSON.stringify(vs.map(v => v.bounds.x)));
    await api().chrome.io.activate('2', 'pr');
    await api().embed.layout('2', { x: 10, y: 20, width: 400, height: 300 }, false);
    ck('cacher le navigateur 2 ne cache pas le navigateur 1', vs[3].bounds.x >= OFF && vs[0].bounds.x === 410);
    await api().embed.layout('2', { x: 10, y: 20, width: 400, height: 300 }, true);
    const sa = await api().chrome.status(c2), sb = await api().chrome.status({ id: '3', mode: 'embedded' });
    ck('statut séparé : navigateur 2 connecté, navigateur 3 pas encore ouvert', sa.connected && sa.embedded && !sb.connected && !sb.pr, JSON.stringify([sa, sb]));
    // un navigateur ferme, l'autre continue
    await api().chrome.quit('2');
    const sa2 = await api().chrome.status(c2), s1b = await api().chrome.status({ id: '1', mode: 'embedded' });
    ck('fermer le navigateur 2 laisse le 1 connecté, ses vues sont retirées', !sa2.connected && s1b.connected && cw0.children.length === 3, String(cw0.children.length));
    ck('navigateur 2 fermé : ses commandes sont refusées, celles du 1 passent', /pas connecté/.test(await fails(api().chrome.io.send('2', 'pr', 'Runtime.evaluate', { expression: '1' })) || '') && (await api().chrome.io.send('1', 'pr', 'Runtime.evaluate', { expression: '1+1', returnByValue: true })).result.value === 2);
    const s2b = await api().chrome.open(c2); await wait(500);
    ck('… et on peut le rouvrir (6 vues de nouveau)', s2b.connected && cw0.children.length === 6, String(cw0.children.length));
    // navigateur 3 en mode Chrome (profil et port a lui)
    const s3 = await api().chrome.open(Object.assign({}, c3, { mode: 'chrome', port: await (async () => { for (let q = 9770; q < 9860; q++) if (await portFree(q)) return q; })() }));
    ck('navigateur 3 en mode Chrome : connecté à son propre port, sans vue intégrée de plus', s3.connected && !s3.embedded && s3.port > 0 && cw0.children.length === 6, JSON.stringify(s3) + ' / ' + cw0.children.length);
    await api().chrome.quit('3'); await wait(500);
    const s3p = await api().chrome.open(Object.assign({}, c3, { priv: true, mode: 'chrome', port: await (async () => { for (let q = 9770; q < 9860; q++) if (await portFree(q)) return q; })() })); await wait(300);
    const pids = require('child_process').execSync("ps -eo args | grep -- '--user-data-dir=.*chrome-profile-priv-3' | grep -v grep || true").toString();
    ck('mode Chrome + fenêtre privée : lancé en incognito avec son profil privé à part', s3p.connected && /--incognito/.test(pids) && /chrome-profile-priv-3/.test(pids), pids.slice(0, 300));
    await api().chrome.quit('3'); await wait(500);
    ck('fermer le navigateur 3 ne touche pas le navigateur 1', (await api().chrome.status({ id: '1', mode: 'embedded' })).connected);
    // suppression d'un navigateur
    await api().chrome.remove('2');
    ck('Supprimer le navigateur 2 : ses vues sont retirées de la fenêtre, le 1 reste', cw0.children.length === 3 && !(await api().chrome.status(c2)).connected && (await api().chrome.status({ id: '1', mode: 'embedded' })).connected, String(cw0.children.length));
    ck('événements : l’état des pages porte le numéro du navigateur', cw0.sent.some(a => a[0] === 'embed:state' && a[1] === '1') && cw0.sent.some(a => a[0] === 'embed:state' && a[1] === '2'), JSON.stringify([...new Set(cw0.sent.filter(a => a[0] === 'embed:state').map(a => a[1]))]));
    // fenêtre PRIVÉE : partitions en mémoire (sans « persist: »), effacées à la fermeture
    ck('fenêtre privée : partitions en mémoire, propres à chaque navigateur, sans « persist: »', JSON.stringify(m.partsOf('2', true)) === JSON.stringify({ pr: 'prsocial-priv-2', ig: 'instagram-priv-2', tt: 'tiktok-priv-2' }) && !/persist/.test(JSON.stringify(m.partsOf('4', true))) && m.cfgOf({ priv: true }).priv === true && m.cfgOf({ priv: 'oui' }).priv === false && m.cfgOf({}).priv === false);
    const c4 = { id: '4', port: 9303, browserPath: '', mode: 'embedded', browser: 'auto', priv: true };
    const s4 = await api().chrome.open(c4); await wait(500);
    ck('navigateur 4 ouvert en fenêtre privée : connecté, libellé « privé », sessions en mémoire', s4.connected && /privé/.test(s4.browser) && embedded.log.parts.slice(-3).join() === 'prsocial-priv-4,instagram-priv-4,tiktok-priv-4', JSON.stringify([s4.browser, embedded.log.parts.slice(-3)]));
    await api().chrome.quit('4'); await wait(300);
    ck('fermer la fenêtre privée efface tout ce qu’elle avait retenu', ['prsocial-priv-4', 'instagram-priv-4', 'tiktok-priv-4'].every(p => embedded.log.ses[p].calls.some(c => c[0] === 'storage' && c[1] === 'all') && embedded.log.ses[p].calls.some(c => c[0] === 'cache')), JSON.stringify(embedded.log.ses['prsocial-priv-4'].calls));
    const s4n = await api().chrome.open(Object.assign({}, c4, { priv: false })); await wait(500);
    ck('même navigateur rouvert en fenêtre normale : retrouve ses connexions d’origine (persist:)', s4n.connected && !/privé/.test(s4n.browser) && embedded.log.parts.slice(-3).join() === 'persist:prsocial-4,persist:instagram-4,persist:tiktok-4', JSON.stringify([s4n.browser, embedded.log.parts.slice(-3)]));
    await api().chrome.quit('4');
    await api().chrome.remove('1'); ck('tous retirés : plus aucune vue', cw0.children.length === 0);
  }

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
  const ai = await api().app.info(); ck('app:info', ai.version === '0.4.0' && ai.userData === USER);
  const us = await api().update.state(); ck('update:state (canal + pont)', us.phase === 'idle' && us.product === 'turbopr-pc' && us.current === '0.4.0', JSON.stringify(us));
  const ui2 = await api().update.install(); ck('update:install sans mise a jour : rien ne se passe', ui2.phase === 'idle');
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
  await pwb.close();
  console.log('\nmain.js + preload.js (IPC, faux electron + vrai Chromium) : ' + (pass + fail) + ' vérifications, ' + fail + ' échec(s)');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('EXCEPTION', e && e.stack || e); process.exit(2); });
