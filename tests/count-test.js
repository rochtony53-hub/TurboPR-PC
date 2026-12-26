/* v0.4.1 : teste le choix « Comptes en meme temps » 1 / 2 / 3 / 4 : cases, mise en page, ouverture, et 2 / 3 / 4 ROBOTS QUI TRAVAILLENT VRAIMENT EN MEME TEMPS
 * (chacun son vrai Chromium, son faux PR.SOCIAL / faux Instagram). Meme principe que ui-test.js. Lancer : NODE_PATH=/opt/npm-tools/node_modules node tests/count-test.js
 * (ancien texte de ui-test.js) Teste l'INTERFACE (renderer/index.html + app.js) dans un vrai navigateur, avec le vrai robot qui pilote un vrai Chromium
 * (via ChromeManager + ChromeAdapter) contre le FAUX PR.SOCIAL / FAUX Instagram. La couche « preload » est remplacee par un pont :
 * la fenetre appelle window.prbot.* -> Node (licence reelle avec cle de TEST, contacts enregistres, Chrome reel).
 * Ce n'est ni Electron ni le vrai site. Lancer : NODE_PATH=/opt/npm-tools/node_modules node tests/ui-test.js  (SHOTS=dossier pour garder des captures) */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { chromium } = require('playwright');
const { startMocks } = require('./mock/servers.js');
const { ChromeManager, portFree } = require('../core/cdp.js');
const { LicenseManager } = require('../core/license.js');
const V = JSON.parse(fs.readFileSync(path.join(__dirname, 'vectors', 'license-vectors.json'), 'utf8'));
const tok = n => V.tokens.find(t => t.name === n).token;
let pass = 0, fail = 0;
function ck(name, cond, extra) { if (cond) pass++; else { fail++; console.log('  ✗ ECHEC : ' + name + (extra !== undefined ? '  → ' + extra : '')); } }
const wait = ms => new Promise(r => setTimeout(r, ms));
const SHOTS = process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
// la page est servie en http local (et non file://) : le localStorage de file:// perd parfois ses donnees au rechargement dans Chromium de test (aucun lien avec l'application)
const http = require('http'), RDIR = path.resolve(__dirname, '..'), MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split('?')[0]), f = path.join(RDIR, u); if (!f.startsWith(RDIR)) { r.writeHead(403); return r.end(); }
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); r.end(d); } }); });
let INDEX = '';

(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); INDEX = 'http://127.0.0.1:' + srv.address().port + '/renderer/index.html';
  const MANY = []; for (let i = 1; i <= 24; i++) { MANY.push({ id: 100 + i, kind: 'follow', net: 'instagram', handle: 'f' + i, places: 9, reward: 0.002 }); MANY.push({ id: 200 + i, kind: 'like', net: 'instagram', handle: 'l' + i, post: 'p' + i, places: 9, reward: 0.001 }); }
  const m = await startMocks({ tasks: MANY });
  const T0 = Date.now(), clock = { off: 0, get now() { return Date.UTC(2026, 11, 20, 10, 0, 0) + (Date.now() - T0) + this.off; } };
  const lm = new LicenseManager({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'ui-lic-')), pubkeyB64: V.pubkey, seed: V.seeds.dev1, now: () => clock.now, netTime: async () => clock.now, tzOffsetMs: () => 0 });
  const m2 = await startMocks({ tasks: MANY }), m3 = await startMocks({ tasks: MANY }), m4 = await startMocks({ tasks: MANY });                            // 2e faux PR.SOCIAL / Instagram : le navigateur 2 est un AUTRE compte
  const calls = { sites: [], open: 0, wa: 0, tg: 0, copyDev: 0, fullscreen: [], notify: [], shots: [], sends: 0, clip: '', embOpen: 0, embOpenIds: [], openIds: [], layouts: [], navs: [], activated: [], removed: [], sendIds: {} }, emb = { open: {} };
  const mgrs = {}, ports = {};
  const mockOf = id => (id === '2' ? m2 : id === '3' ? m3 : id === '4' ? m4 : m);
  const ensure = async id => {
    if (mgrs[id] && mgrs[id].isConnected()) return;
    let port = 9800; for (; !(await portFree(port)) || Object.values(ports).includes(port); port++);
    ports[id] = port; const mk = mockOf(id);
    mgrs[id] = new ChromeManager({ port, profileDir: fs.mkdtempSync(path.join(os.tmpdir(), 'prbot-ui-' + id + '-')), exe: chromium.executablePath(), prUrl: mk.prUrl, igUrl: mk.igUrl, prMatch: mk.prHost, igMatch: mk.igHost,
      singleUrl: true, gate: () => lm.gateMessage(), extraArgs: ['--headless=new', '--no-sandbox', '--window-size=1000,700', '--force-device-scale-factor=1'] });
    await mgrs[id].launch(); await mgrs[id].attach();
  };
  const mg = id => { if (!mgrs[id]) throw new Error('Le navigateur n’est pas connecté'); return mgrs[id]; };
  const embSt = id => ({ alive: true, connected: true, embedded: true, port: 0, browser: 'Chromium intégré 33', pr: { url: mockOf(id).prUrl, title: 'PR' }, ig: { url: mockOf(id).igUrl, title: 'Instagram' } });
  const impl = {
    'readClipboard': async () => calls.clip, 'writeClipboard': async t => { calls.clip = t; return true; },
    // navigateur integre : simule par le pont (la vraie logique est testee dans embedded-test.js et main-ipc-test.js) ; Chrome reel pour le mode Chrome
    'chrome.open': async cfg => { const id = cfg.id; calls.openIds.push(id + ':' + cfg.mode); (calls.openCfgs = calls.openCfgs || []).push({ id: id, priv: cfg.priv, mode: cfg.mode }); if (cfg.mode === 'embedded') { calls.embOpen++; calls.embOpenIds.push(id); emb.open[id] = true; return embSt(id); } calls.open++; await ensure(id); return { alive: true, ...mgrs[id].status() }; },
    'chrome.attach': async cfg => { await ensure(cfg.id); return { alive: true, ...mgrs[cfg.id].status() }; },
    'chrome.status': async cfg => cfg.mode === 'embedded' ? (emb.open[cfg.id] ? embSt(cfg.id) : { alive: false, connected: false, port: 0, embedded: true }) : mgrs[cfg.id] ? { alive: true, ...mgrs[cfg.id].status() } : { alive: false, connected: false, port: ports[cfg.id] || 0 },
    'embed.layout': async (id, r, show) => { calls.layouts.push([r, show, id]); return true; },
    'embed.nav': async (id, tab, action) => { calls.navs.push([tab, action, id]); return true; },
    'chrome.site': async (id, site) => { calls.sites.push([id, site]); return true; },
    'chrome.disconnect': async id => { if (mgrs[id]) mgrs[id].disconnect(); return true; },
    'chrome.quit': async id => { if (mgrs[id]) await mgrs[id].quitBrowser(); delete mgrs[id]; return true; },
    'chrome.remove': async id => { calls.removed.push(id); if (mgrs[id]) await mgrs[id].quitBrowser().catch(() => {}); delete mgrs[id]; delete emb.open[id]; return true; },
    'chrome.screenshot': async (id, tab, q) => { calls.shots.push(q); return mg(id).screenshot(tab, q); },
    'chrome.io.send': async (id, tab, method, params, t) => { calls.sends++; calls.sendIds[id] = (calls.sendIds[id] || 0) + 1; return mg(id).send(tab, method, params || {}, t); },
    'chrome.io.probe': async (id, tab) => mg(id).probe(tab), 'chrome.io.activate': async (id, tab) => { calls.activated.push(tab); return mgrs[id] && mgrs[id].isConnected() ? mgrs[id].activate(tab) : true; }, 'chrome.io.takeNewWindows': async id => mg(id).takeNewWindows(),
    'chrome.io.setCapture': async (id, on) => { mg(id).setCapture(!!on); return true; }, 'chrome.io.tabUrl': async (id, tab) => mg(id).tabUrl(tab), 'chrome.io.readClipboard': async () => calls.clip,
    'license.info': async () => lm.info(), 'license.activate': async t => lm.activate(t), 'license.sync': async () => lm.info(),
    'contact.whatsapp': async () => { calls.wa++; return {}; }, 'contact.telegram': async () => { calls.tg++; return { copied: true }; }, 'contact.copyDevice': async () => { calls.copyDev++; return lm.deviceCode(); },
    'app.info': async () => ({ version: '0.3.0' }), 'app.notify': async (t, b) => { calls.notify.push([t, b]); return true; }, 'app.fullscreen': async on => { calls.fullscreen.push(!!on); return !!on; }
  };

  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 1320, height: 860 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => { errors.push('PAGEERROR ' + e.message); console.log('PAGEERROR', e.message); });
  page.on('console', c => { if (c.type() === 'error' && !/favicon|ERR_FILE_NOT_FOUND/.test(c.text())) errors.push('CONSOLE ' + c.text()); });
  await page.exposeFunction('__api', async (p, args) => { try { return { v: await impl[p](...args) }; } catch (e) { return { err: String(e && e.message || e) }; } });
  await page.addInitScript(({ paths, opts }) => {
    const root = { chrome: { io: {} }, embed: {}, license: {}, contact: {}, app: {} };
    try { if (localStorage.getItem('prbot-prefs-v2') === null) localStorage.setItem('prbot-prefs-v2', JSON.stringify({ mode: 'chrome', rev: 3 })); } catch (e) { /* ignore */ }
    paths.forEach(p => { const parts = p.split('.'); let o = root; parts.slice(0, -1).forEach(k => { o = o[k]; }); o[parts[parts.length - 1]] = async (...a) => { const r = await window.__api(p, a); if (r.err) throw new Error(r.err); return r.v; }; });
    root.embed.onState = cb => { window.__embCb = cb; return () => {}; }; root.chrome.onLog = () => () => {}; root.chrome.onDisconnected = () => () => {};
    window.prbot = root; window.__prbotTestOpts = opts;
  }, { paths: Object.keys(impl), opts: { prUrl: m.prUrl, prHost: m.prHost, igHost: m.igHost, maxTasks: 2, byId: { '2': { prUrl: m2.prUrl, prHost: m2.prHost, igHost: m2.igHost }, '3': { prUrl: m3.prUrl, prHost: m3.prHost, igHost: m3.igHost }, '4': { prUrl: m4.prUrl, prHost: m4.prHost, igHost: m4.igHost } } } });
  const shot = async n => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, n + '.png') }); };
  const txt = sel => page.$eval(sel, e => e.textContent);
  const toggle = id => page.click('label:has(#' + id + ')');
  const setv = async (id, v) => { await page.fill('#' + id, String(v)); await page.dispatchEvent('#' + id, 'change'); };
  const vis = sel => page.$eval(sel, e => !e.hidden && e.getClientRects().length > 0);

  // =============== 1. demarrage : licence absente -> section Licence, Start refuse
  await page.goto(INDEX); await page.waitForTimeout(500);
  ck('titre de la fenêtre', (await page.title()) === 'TurboPR PC');
  ck('logo OneSpace complet dans l’en-tête (image chargée)', await page.$eval('.brand img', i => i.complete && i.naturalWidth >= 64 && /logo-mark/.test(i.src)));
  ck('sans jeton : la section Jeton s’ouvre d’elle-même', await vis('#vLicense'));
  ck('puce jeton : « Jeton requis », voyant non vert', (await txt('#licChipT')) === 'Jeton requis' && (await page.getAttribute('#licLed', 'data-s')) !== 'ok', (await txt('#licChipT')) + ' / ' + (await page.getAttribute('#licLed', 'data-s')));
  ck('code appareil de ce PC affiché (TB-…)', (await txt('#devCode')) === 'TB-' + V.codes.dev1, await txt('#devCode'));
  await page.click('#nav button[data-view=bot]'); await page.click('#bStart'); await page.waitForTimeout(300);
  ck('« Démarrer » sans jeton : renvoyé vers Jeton, navigateur jamais ouvert pour le robot', (await vis('#vLicense')) && calls.open === 0 && calls.sends === 0);
  await shot('01-jeton');
  ck('aucun mot « licence » dans l’interface (textes, infobulles)', !/licence/i.test(await page.evaluate(() => document.body.textContent + ' ' + [...document.querySelectorAll('[title],[aria-label],[placeholder]')].map(e => (e.title || '') + (e.getAttribute('aria-label') || '') + (e.placeholder || '')).join(' '))));
  ck('TurboAbonnés n’est plus « bientôt » : plus d’entrée de menu dédiée, plus de page « bientôt disponible »', !(await page.$('#nav [data-view=turbo]')) && !(await page.$('#vTurbo')) && !(await page.$('.rack .ch.soon')) && !/bientôt disponible/i.test(await page.evaluate(() => document.body.textContent)));
  ck('choix du site de ce navigateur : PR.SOCIAL / TurboAbonnés, PR.SOCIAL par défaut', await page.$$eval('#siteSeg button', b => b.map(x => x.textContent).join()) === 'PR.SOCIAL,TurboAbonnés' && (await txt('#tPr')) === 'Tâches' && /PR\.SOCIAL/.test(await txt('#rkSiteT')) && (await txt('#pvPrT')) === 'PR.SOCIAL' && (await page.$eval('#siteSeg [data-site=pr]', e => e.classList.contains('on'))));
  await page.click('#nav button[data-view=license]');

  // ---- jeton : refus puis acceptation
  await page.fill('#tokenBox', 'jeton invalide'); await page.click('#bActivate'); await page.waitForTimeout(300);
  ck('jeton illisible : message d’erreur rouge', /illisible|invalide/i.test(await txt('#tokenMsg')) && (await page.$eval('#tokenMsg', e => e.classList.contains('bad'))));
  await page.fill('#tokenBox', tok('until_2030_dev2')); await page.click('#bActivate'); await page.waitForTimeout(300);
  ck('jeton d’un autre appareil : message clair', /autre appareil/i.test(await txt('#tokenMsg')), await txt('#tokenMsg'));
  calls.clip = tok('until_2030_dev1'); await page.click('#bPaste'); await page.waitForTimeout(200);
  ck('bouton Coller : le jeton arrive dans la case', (await page.inputValue('#tokenBox')) === tok('until_2030_dev1'));
  await page.click('#bActivate'); await page.waitForTimeout(600);
  ck('jeton valide : « accepté », vert', /accepté/i.test(await txt('#tokenMsg')) && (await page.$eval('#tokenMsg', e => e.classList.contains('ok'))), await txt('#tokenMsg'));
  ck('puce jeton : actif avec durée, voyant vert', /^Jeton · \d+ j/.test(await txt('#licChipT')) && (await page.getAttribute('#licLed', 'data-s')) === 'ok', await txt('#licChipT'));
  ck('la case jeton est vidée après succès', (await page.inputValue('#tokenBox')) === '');
  await page.click('#bWa'); await page.click('#bTg'); await page.click('#bCopyDev'); await page.waitForTimeout(200);
  ck('boutons WhatsApp / Telegram / Copier le code appellent l’application', calls.wa === 1 && calls.tg === 1 && calls.copyDev === 1);
  ck('messages de confirmation WhatsApp / Telegram', /WhatsApp ouvert/.test(await txt('#contactMsg')) || /Telegram ouvert/.test(await txt('#contactMsg')));
  await shot('02-licence-ok');

  // =============== v0.4.1 : « Comptes en même temps » 1 / 2 / 3 / 4
  const nChips = () => page.$$eval('#instChips .ichip', l => l.length);
  const st2 = () => page.evaluate(() => { const s = window.__prbotUi.state(); return { sel: s.sel, count: s.count, running: s.bots.map(b => !!(b && b.running)), status: s.bots.map(b => b ? b.status : null) }; });
  const lsGet = k => page.evaluate(k => localStorage.getItem(k), k);
  const cntOn = () => page.$eval('#cntSeg button.on', e => e.getAttribute('data-n')).catch(() => '');
  const rects = sel => page.$$eval(sel, l => l.map(e => { const r = e.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), r: Math.round(r.right), b: Math.round(r.bottom) }; }));
  await page.click('#nav button[data-view=bot]');
  ck('sélecteur « Comptes en même temps » : boutons 1 2 3 4, « 1 » actif, UN navigateur', (await page.$$eval('#cntSeg button', b => b.map(x => x.textContent).join())) === '1,2,3,4' && (await cntOn()) === '1' && (await nChips()) === 1 && (await vis('#cntSeg')));
  ck('… avec un seul compte : pas de « Tous » ni « Tout démarrer »', !(await vis('#viewSeg')) && !(await vis('#bAllStart')));

  // ---- rondes : 2, puis 3, puis 4 comptes ; chaque ronde = « Tout démarrer » -> tous les robots tournent EN MÊME TEMPS sur leur propre faux compte
  const MS = { '1': m, '2': m2, '3': m3, '4': m4 };
  const forbidden = () => Object.values(MS).reduce((a, x) => a + x.count('BROKEN-LINK-CLICKED') + x.count('VERIFY-WITHOUT-ACTION'), 0);
  let round = 0;
  for (const N of [2, 3, 4]) {
    round++;
    const before = {}; for (const id of Object.keys(MS)) before[id] = MS[id].count('verify');
    const eo = calls.embOpenIds.length, sends0 = { ...calls.sendIds };
    await page.click('#cntSeg [data-n="' + N + '"]'); await page.waitForTimeout(900);
    ck('choisir ' + N + ' : ' + N + ' puces, bouton « ' + N + ' » actif, « Tous » + « Tout démarrer / arrêter » visibles', (await nChips()) === N && (await cntOn()) === String(N) && (await vis('#viewSeg')) && (await vis('#bAllStart')) && (await vis('#bAllStop')));
    ck('… vue « Tous » avec ' + N + ' cases', (await page.$$('#gridBox .gcell')).length === N && await page.$eval('#gridBox', e => !e.hidden));
    const cells = await rects('#gridBox .gcell');
    if (N === 2) ck('… 2 cases côte à côte, même taille, remplissent la scène', cells[0].t === cells[1].t && cells[0].r <= cells[1].l + 12 && Math.abs(cells[0].w - cells[1].w) <= 2 && Math.abs(cells[0].h - cells[1].h) <= 2, JSON.stringify(cells));
    if (N === 3) ck('… 3 cases : 2 en haut, la 3e en bas sur TOUTE la largeur (aucune case vide)', cells[0].t === cells[1].t && cells[2].t > cells[0].t && cells[2].l === cells[0].l && Math.abs(cells[2].r - cells[1].r) <= 2 && cells[2].h > 40, JSON.stringify(cells));
    if (N === 4) ck('… 4 cases en grille 2×2', new Set(cells.map(c => c.l)).size === 2 && new Set(cells.map(c => c.t)).size === 2 && cells.every(c => Math.abs(c.w - cells[0].w) <= 2 && Math.abs(c.h - cells[0].h) <= 2), JSON.stringify(cells));
    ck('… aucune case ne déborde de la fenêtre', cells.every(c => c.l >= 0 && c.t >= 0 && c.r <= 1320 && c.b <= 860), JSON.stringify(cells));
    // chaque nouveau navigateur reçoit son numéro de site de test (Chrome réel par défaut, comme le 1) : on ouvre ceux qui manquent
    for (let id = 1; id <= N; id++) { if (!mgrs[String(id)]) { await page.click('#instChips [data-id="' + id + '"]'); await page.click('#bOpenChrome').catch(() => {}); await page.waitForTimeout(100); } }
    for (let t0 = Date.now(); Date.now() - t0 < 30000 && !Array.from({ length: N }, (_, i) => mgrs[String(i + 1)] && mgrs[String(i + 1)].isConnected()).every(Boolean); ) await wait(200);
    ck('… ' + N + ' vrais navigateurs distincts, connectés, sur ' + N + ' ports différents', Array.from({ length: N }, (_, i) => !!(mgrs[String(i + 1)] && mgrs[String(i + 1)].isConnected())).every(Boolean) && new Set(Object.values(ports)).size === Object.keys(ports).length, JSON.stringify(ports));
    await page.click('#bAllStart');
    const tw = Date.now(); let ok = false, maxRun = 0, s = null;
    while (Date.now() - tw < 150000) {
      s = await st2(); maxRun = Math.max(maxRun, s.running.filter(Boolean).length);
      if (s.running.length >= N && s.running.every(r => !r) && s.status.length >= N && s.status.every(x => x) && maxRun >= 1) { ok = true; break; }
      await wait(400);
    }
    await page.waitForTimeout(300); s = await st2();
    ck('Tout démarrer à ' + N + ' : les ' + N + ' robots ont tourné puis se sont terminés (2 tâches chacun)', ok && s.count === N && s.status.slice(0, N).every(x => /Objectif atteint/.test(x)), JSON.stringify(s));
    ck('… ils ont tourné EN MÊME TEMPS (jamais l’un après l’autre) : ' + N + ' simultanés', maxRun === N, 'max simultanés : ' + maxRun);
    const dv = Object.keys(MS).slice(0, N).map(id => MS[id].count('verify') - before[id]);
    ck('… chaque robot a travaillé sur SON faux compte : 2 vérifications chacun', dv.every(x => x === 2), JSON.stringify(dv));
    { const lm = await page.$$eval('#lcdMulti .lm', els => els.map(e => ({ id: e.getAttribute('data-id'), d: e.querySelector('.d').textContent, s: e.querySelector('.s').textContent, g: e.querySelector('.g').textContent, w: Math.round(e.getBoundingClientRect().width), h: Math.round(e.getBoundingClientRect().height) })));
      const box = await page.$eval('#lcdMulti', e => { const r = e.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), hid: e.hidden }; });
      ck('plusieurs comptes (' + N + ') : UN petit afficheur par navigateur (aujourd’hui · session · écart), les 3 grands afficheurs uniques sont remplacés', lm.length === N && !box.hid && !(await vis('#lcdDay')) && !(await vis('#lcdSession')) && !(await vis('#lcdGap')), JSON.stringify([lm, box]));
      ck('… chacun a SON compte du jour et SA session (2 tâches chacun)', lm.every(x => parseInt(x.d, 10) >= 2 && x.s === '2'), JSON.stringify(lm));
      ck('… et reste petit : moins de 70 px de haut, moins de 215 px chacun, rien ne déborde de la fenêtre', box.h <= 70 && lm.every(x => x.w <= 215 && x.h <= 48) && (await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)), JSON.stringify([box, lm.map(x => [x.w, x.h])])); }
    if (SHOTS && N >= 2) await page.screenshot({ path: path.join(SHOTS, 'multi-' + N + '.png') });
    ck('… chaque robot a envoyé des commandes à SON navigateur', Array.from({ length: N }, (_, i) => (calls.sendIds[String(i + 1)] || 0) - (sends0[String(i + 1)] || 0) > 10).every(Boolean), JSON.stringify([sends0, calls.sendIds]));
    ck('… rien d’interdit (jamais « lien ne marche pas », jamais vérifier sans avoir agi)', forbidden() === 0, forbidden() + '');
    await shot('11-comptes-' + N);
  }

  // ---- « Tout arrêter » à 4 : les 4 tournent, puis tous s'arrêtent
  await page.click('#bAllStart'); { const ts = Date.now(); while (Date.now() - ts < 25000) { const s = await st2(); if (s.running.length >= 4 && s.running.every(Boolean)) break; await wait(150); } }
  const sRun = await st2();
  await page.click('#bAllStop'); await page.waitForTimeout(900);
  const sStop = await st2();
  ck('« Tout arrêter » à 4 : les 4 robots étaient en marche, puis les 4 sont arrêtés', sRun.running.length === 4 && sRun.running.every(Boolean) && sStop.running.every(r => !r), JSON.stringify([sRun.running, sStop.running]));

  // ---- réduire : 4 -> 3 -> 2 -> 1 (avec robot arrêté) ; refus si un robot du navigateur à retirer tourne
  await page.click('#cntSeg [data-n="3"]'); await page.waitForTimeout(600);
  ck('4 → 3 : 3 puces, demande de suppression du navigateur 4 envoyée, « 3 » actif, « 3 » cases', (await nChips()) === 3 && calls.removed.includes('4') && (await cntOn()) === '3' && (await page.$$('#gridBox .gcell')).length === 3, JSON.stringify(calls.removed));
  await page.click('#instChips [data-id="3"]'); await page.click('#gridBox .gcell[data-id="3"] .gplay'); { const ts = Date.now(); while (Date.now() - ts < 20000) { const s = await st2(); if (s.running[2]) break; await wait(100); } }
  await page.click('#cntSeg [data-n="1"]'); await page.waitForTimeout(500);
  const sRef = await st2();
  ck('3 → 1 pendant que le robot 3 tourne : REFUSÉ (rien n’est supprimé, le robot continue), message clair', sRef.count === 3 && sRef.running[2] && (await nChips()) === 3 && /Arrêtez d’abord/.test(await txt('#chromeMsg')) && !calls.removed.includes('3'), JSON.stringify([sRef, await txt('#chromeMsg')]));
  await page.click('#gridBox .gcell[data-id="3"] .gstop'); await page.waitForTimeout(800);
  await page.click('#cntSeg [data-n="2"]'); await page.waitForTimeout(600);
  ck('robot 3 arrêté : 3 → 2 accepté, la case 3 disparaît, 2 cases côte à côte', (await nChips()) === 2 && calls.removed.includes('3') && (await page.$$('#gridBox .gcell')).length === 2, JSON.stringify(calls.removed));
  await page.reload(); await page.waitForTimeout(900);
  ck('après rechargement : le choix « 2 » est gardé (2 puces, « 2 » actif)', (await nChips()) === 2 && (await cntOn()) === '2', JSON.stringify(await lsGet('prbot-global')));
  // fenêtre normale / privée, par navigateur (2 comptes ici)
  await page.click('#instChips [data-id="1"]'); await page.click('#nav button[data-view=settings]'); await page.waitForTimeout(200);
  ck('réglages : choix « Normale / Privée », « Normale » par défaut', (await page.$$eval('#sPriv button', b => b.map(x => x.textContent).join())) === 'Normale,Privée' && (await page.$eval('#sPriv button.on', e => e.getAttribute('data-priv'))) === '0');
  await page.click('#sPriv [data-priv="1"]'); await page.waitForTimeout(400);
  ck('« Privée » : choix gardé pour CE navigateur seulement, texte explicatif, libellé « PRIVÉ » sur son afficheur', (await page.$eval('#sPriv button.on', e => e.getAttribute('data-priv'))) === '1' && /effacée|rien n/.test(await txt('#sPrivHint')) && /PRIVÉ/.test(await page.$eval('#lcdMulti .lm[data-id="1"] .lmh', e => e.textContent)) && !/PRIVÉ/.test(await page.$eval('#lcdMulti .lm[data-id="2"] .lmh', e => e.textContent)), await txt('#sPrivHint'));
  await page.click('#nav button[data-view=bot]'); await page.click('#instChips [data-id="1"]'); await page.click('#bOpenChrome').catch(() => {}); await page.waitForTimeout(400);
  ck('ouvrir un navigateur en fenêtre privée : la demande d’ouverture porte « priv » pour lui seul', calls.openCfgs && calls.openCfgs.slice(-1)[0].id === '1' && calls.openCfgs.slice(-1)[0].priv === true && !calls.openCfgs.filter(c => c.id === '2').some(c => c.priv), JSON.stringify(calls.openCfgs && calls.openCfgs.slice(-3)));
  await page.click('#nav button[data-view=settings]'); await page.click('#sPriv [data-priv="0"]'); await page.waitForTimeout(400); await page.click('#nav button[data-view=bot]');
  ck('retour en « Normale » : libellé « PRIVÉ » disparu', !/PRIVÉ/.test(await page.$eval('#lcdMulti .lm[data-id="1"] .lmh', e => e.textContent)));
  await page.click('#cntSeg [data-n="1"]'); await page.waitForTimeout(600);
  ck('2 → 1 : un seul navigateur, plus de « Tous » ni « Tout démarrer », le navigateur 1 n’est jamais retiré', (await nChips()) === 1 && (await cntOn()) === '1' && !(await vis('#viewSeg')) && !(await vis('#bAllStart')) && !calls.removed.includes('1'), JSON.stringify(calls.removed));
  await page.click('#cntSeg [data-n="1"]'); await page.waitForTimeout(200);
  ck('re-cliquer « 1 » ne change rien', (await nChips()) === 1);

  // ---- v0.4.2 : page Robot centrée sur le navigateur : panneaux de gauche compacts, masquables
  const stW = () => page.$eval('.stage', e => Math.round(e.getBoundingClientRect().width));
  const colW = () => page.$eval('.col-l', e => Math.round(e.getBoundingClientRect().width));
  const conH = () => page.$eval('.con', e => Math.round(e.getBoundingClientRect().height));
  const w1 = await stW(), cw = await colW(), ch = await conH();
  ck('page Robot : colonne de gauche compacte (≤ 275 px), scène large (> 3× la colonne), console basse (≤ 130 px)', cw <= 275 && w1 > cw * 3 && ch <= 130, JSON.stringify([cw, w1, ch]));
  ck('bouton « Panneaux » actif (panneaux visibles)', await page.$eval('#bPanels', e => e.classList.contains('on') && e.getAttribute('aria-pressed') === 'true'));
  await page.click('#bPanels'); await page.waitForTimeout(400);
  const w2 = await stW();
  ck('« Panneaux » masqués : Préparation / Séquence / Canaux cachés, la scène prend toute la largeur', !(await vis('#pPrep')) && w2 > w1 + 200 && !(await page.$eval('#bPanels', e => e.classList.contains('on'))), JSON.stringify([w1, w2]));
  await page.reload(); await page.waitForTimeout(900);
  ck('après rechargement : panneaux toujours masqués (choix gardé)', !(await vis('#pPrep')) && (await stW()) > w1 + 200);
  await page.click('#bPanels'); await page.waitForTimeout(400);
  ck('« Panneaux » réaffichés', (await vis('#pPrep')) && (await stW()) === w1, JSON.stringify([w1, await stW()]));
  await shot('12-robot-compact');

  // ---- fenêtres étroites : le sélecteur ne déborde pas
  for (const [w, h] of [[1320, 860], [820, 700], [420, 820], [360, 700]]) {
    await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(150);
    const ov = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    ck('largeur ' + w + ' : sélecteur visible, aucun défilement horizontal', ov.sw <= ov.iw + 1 && (await vis('#cntSeg')), JSON.stringify(ov));
  }
  await page.setViewportSize({ width: 1320, height: 860 });

  ck('aucune erreur JavaScript dans la fenêtre', errors.length === 0, errors.slice(0, 3).join(' | '));
  try { for (const k of Object.keys(mgrs)) await mgrs[k].quitBrowser(); } catch (e) { /* ignore */ }
  await browser.close(); m.close(); m2.close(); m3.close(); m4.close(); srv.close();
  console.log('\nComptes en même temps (1 à 4) : ' + (pass + fail) + ' vérifications, ' + fail + ' échec(s)');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('EXCEPTION', e && e.stack || e); process.exit(2); });
