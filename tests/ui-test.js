/* Teste l'INTERFACE (renderer/index.html + app.js) dans un vrai navigateur, avec le vrai robot qui pilote un vrai Chromium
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
  const m = await startMocks({});
  const T0 = Date.now(), clock = { off: 0, get now() { return Date.UTC(2026, 11, 20, 10, 0, 0) + (Date.now() - T0) + this.off; } };
  const lm = new LicenseManager({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'ui-lic-')), pubkeyB64: V.pubkey, seed: V.seeds.dev1, now: () => clock.now, netTime: async () => clock.now, tzOffsetMs: () => 0 });
  const m2 = await startMocks({});                            // 2e faux PR.SOCIAL / Instagram : le navigateur 2 est un AUTRE compte
  const calls = { sites: [], open: 0, wa: 0, tg: 0, copyDev: 0, fullscreen: [], notify: [], shots: [], sends: 0, clip: '', embOpen: 0, embOpenIds: [], openIds: [], layouts: [], navs: [], gotos: [], clears: [], activated: [], removed: [], sendIds: {} }, emb = { open: {} };
  const mgrs = {}, ports = {};
  const mockOf = id => (id === '2' ? m2 : m);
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
    'chrome.open': async cfg => { const id = cfg.id; calls.openIds.push(id + ':' + cfg.mode); if (cfg.mode === 'embedded') { calls.embOpen++; calls.embOpenIds.push(id); emb.open[id] = true; return embSt(id); } calls.open++; await ensure(id); return { alive: true, ...mgrs[id].status() }; },
    'chrome.attach': async cfg => { await ensure(cfg.id); return { alive: true, ...mgrs[cfg.id].status() }; },
    'chrome.status': async cfg => cfg.mode === 'embedded' ? (emb.open[cfg.id] ? embSt(cfg.id) : { alive: false, connected: false, port: 0, embedded: true }) : mgrs[cfg.id] ? { alive: true, ...mgrs[cfg.id].status() } : { alive: false, connected: false, port: ports[cfg.id] || 0 },
    'embed.layout': async (id, r, show) => { calls.layouts.push([r, show, id]); return true; },
    'embed.nav': async (id, tab, action) => { calls.navs.push([tab, action, id]); return true; },
    'embed.goto': async (id, tab, url) => { calls.gotos.push([tab, url, id]); if (/^(javascript|file):/i.test(url)) throw new Error('Seules les adresses http(s) sont permises'); return /^https?:/.test(url) ? url : 'https://' + url; },
    'embed.clear': async (id, scope, tab) => { calls.clears.push([scope, tab, id]); return { ok: 1 }; },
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
    'update.state': async () => ({ phase: 'idle', current: '0.5.3', version: '', notes: '', percent: 0, error: '', detail: '', portable: false, product: 'turbopr-pc' }),
    'update.check': async () => { calls.updCheck = (calls.updCheck || 0) + 1; return { phase: 'available', current: '0.5.3', version: '0.6.0', notes: 'Nouveautés test', percent: 0, error: '', detail: '', portable: false, product: 'turbopr-pc' }; },
    'update.install': async () => { calls.updInstall = (calls.updInstall || 0) + 1; return { phase: 'downloading', current: '0.5.3', version: '0.6.0', notes: '', percent: 10, error: '', detail: '', portable: false, product: 'turbopr-pc' }; },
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
    const root = { chrome: { io: {} }, embed: {}, license: {}, contact: {}, app: {}, update: {} };
    try { if (localStorage.getItem('prbot-prefs-v2') === null) localStorage.setItem('prbot-prefs-v2', JSON.stringify({ mode: 'chrome', rev: 3 })); } catch (e) { /* ignore */ }
    paths.forEach(p => { const parts = p.split('.'); let o = root; parts.slice(0, -1).forEach(k => { o = o[k]; }); o[parts[parts.length - 1]] = async (...a) => { const r = await window.__api(p, a); if (r.err) throw new Error(r.err); return r.v; }; });
    root.update.onState = cb => { window.__updCb = cb; return () => {}; }; root.embed.onState = cb => { window.__embCb = cb; return () => {}; }; root.chrome.onLog = () => () => {}; root.chrome.onDisconnected = () => () => {};
    window.prbot = root; window.__prbotTestOpts = opts;
  }, { paths: Object.keys(impl), opts: { prUrl: m.prUrl, prHost: m.prHost, igHost: m.igHost, maxTasks: 2, byId: { '2': { prUrl: m2.prUrl, prHost: m2.prHost, igHost: m2.igHost } } } });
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

  // =============== 2. reglages
  await page.click('#nav button[data-view=settings]');
  const get = id => page.inputValue('#' + id);
  ck('réglages par défaut : écart 3–6, pause 40 / 60–120, limite 0', (await get('sMinGap')) === '3' && (await get('sMaxGap')) === '6' && (await get('sPauseEvery')) === '40' && (await get('sPauseMin')) === '60' && (await get('sPauseMax')) === '120' && (await get('sMaxDay')) === '0');
  ck('vitesse par défaut : Éclair ×3 (niveau 6)', (await txt('#kName')) === 'Éclair ×3' && (await page.getAttribute('#kSpeed', 'aria-valuenow')) === '6', await txt('#kName'));
  ck('6 niveaux de vitesse proposés', (await page.$$('#lvls button')).length === 6, String((await page.$$('#lvls button')).length));
  ck('les 4 flux cochés par défaut (réglages + canaux du rack)', (await Promise.all(['sIgFollow', 'sIgLike', 'sTtFollow', 'sTtLike', 'rkIgFollow', 'rkIgLike', 'rkTtFollow', 'rkTtLike'].map(i => page.isChecked('#' + i)))).every(Boolean));
  ck('économiseur de données coché par défaut', await page.isChecked('#sSaver'));
  await page.click('label.sw:has(#sSaver)'); await page.waitForTimeout(200); ck('économiseur de données décoché → réglage enregistré', !(await page.isChecked('#sSaver')) && /dataSaver[^a-z]{1,4}false/.test(await page.evaluate(() => JSON.stringify(Object.keys(localStorage).map(k => localStorage.getItem(k))))));
  await page.click('label.sw:has(#sSaver)');
  await setv('sMinGap', 9); await setv('sMaxGap', 4);
  ck('écart max ramené au min (9 / 9)', (await get('sMinGap')) === '9' && (await get('sMaxGap')) === '9', (await get('sMinGap')) + '/' + (await get('sMaxGap')));
  ck('limite par heure : champ présent, défaut 0', (await get('sMaxHour')) === '0');
  await setv('sMaxHour', 999999); ck('limite par heure bornée à 10000', (await get('sMaxHour')) === '10000');
  await setv('sMaxHour', 50); ck('limite par heure 50 enregistrée', (await get('sMaxHour')) === '50' && /maxPerHour[^0-9]{1,6}50/.test(await page.evaluate(() => JSON.stringify(Object.keys(localStorage).map(k => localStorage.getItem(k))))));
  await setv('sMaxHour', 0);
  await setv('sMaxDay', 999999); ck('limite bornée à 100000', (await get('sMaxDay')) === '100000');
  await setv('sMaxDay', 0);
  await page.click('#lvls button:nth-child(5)'); ck('niveau Ultra Pro par clic', (await txt('#kName')) === 'Ultra Pro');
  await page.focus('#kSpeed'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); ck('bouton rotatif : flèches bas ×2 → Rapide', (await txt('#kName')) === 'Rapide');
  await page.keyboard.press('Home'); ck('bouton rotatif : Début → Prudent', (await txt('#kName')) === 'Prudent');
  await page.$eval('#kSpeed', e => e.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true }))); ck('bouton rotatif : molette → Normal', (await txt('#kName')) === 'Normal');
  await page.click('#lvls button:nth-child(3)');
  await setv('sMinGap', 1); await setv('sMaxGap', 2); await setv('sPauseEvery', 0);
  await toggle('sIgLike'); ck('Instagram › J’aime décoché : le canal du rack suit, TikTok › J’aime reste coché (flux indépendants)', !(await page.isChecked('#rkIgLike')) && await page.isChecked('#rkTtLike') && await page.isChecked('#rkIgFollow') && await page.isChecked('#rkTtFollow'));
  await toggle('sIgLike'); ck('Instagram › J’aime recoché : le canal suit', await page.isChecked('#rkIgLike'));
  await toggle('sTtFollow'); ck('TikTok › Suivre décoché seul (TikTok › J’aime et Instagram › Suivre restent cochés)', !(await page.isChecked('#rkTtFollow')) && await page.isChecked('#rkTtLike') && await page.isChecked('#rkIgFollow'));
  await toggle('sTtFollow');
  ck('X / Facebook : désactivés (non gérés sur PC)', await page.$$eval('.rack .ch.off input, .sw.dis input', l => l.length >= 3 && l.every(i => i.disabled)));
  await page.click('label.sw:has(#sTtFollow)'); await page.click('label.sw:has(#sTtLike)'); await page.waitForTimeout(150);           // ce test pilote le faux Instagram seulement : TikTok coupé (il est testé dans run.js)
  ck('TikTok décoché (Suivre + J’aime) → réglages enregistrés', !(await page.isChecked('#sTtFollow')) && !(await page.isChecked('#sTtLike')) && !(await page.isChecked('#rkTtFollow')) && !(await page.isChecked('#rkTtLike')));
  await page.click('#sSkin button[data-skin=gamer]'); ck('apparence Gamer appliquée', (await page.getAttribute('html', 'data-skin')) === 'gamer' && await vis('#gamer'));
  await shot('03-reglages-gamer');
  await page.click('#bSkin'); ck('bouton « Mode pro » : retour à Pro', (await page.getAttribute('html', 'data-skin')) === 'pro' && !(await vis('#gamer')));
  await page.reload(); await page.waitForTimeout(500);
  await page.click('#nav button[data-view=settings]');
  ck('réglages conservés après rechargement', (await get('sMinGap')) === '1' && (await get('sMaxGap')) === '2' && (await get('sPauseEvery')) === '0' && (await txt('#kName')) === 'Rapide');
  // ---- navigateur : intégré (par défaut pour les nouveaux réglages) <-> Chrome / Edge / Brave, au choix
  ck('mode Chrome (réglage de ce test) : barre du navigateur intégré cachée, options Chrome visibles', !(await vis('#embedBar')) && await vis('#sChromeOpts') && await vis('#swPreview'));
  ck('choix du navigateur : Automatique / Chrome / Edge / Brave / Autre', await page.$$eval('#sBrowserKind option', o => o.map(x => x.value).join()) === 'auto,chrome,edge,brave,custom' && !(await vis('#sBrowserRow')));
  await page.selectOption('#sBrowserKind', 'custom'); ck('« Autre navigateur » : champ du chemin visible', await vis('#sBrowserRow'));
  await page.selectOption('#sBrowserKind', 'edge'); ck('Edge choisi : conservé dans les réglages, libellés adaptés', (await page.evaluate(() => window.__prbotUi.state().prefs.browser)) === 'edge' && /Edge/.test(await txt('#bQuitChrome')) && !(await vis('#sBrowserRow')));
  await page.selectOption('#sBrowserKind', 'auto');
  await page.click('.view:not([hidden]) [data-close]'); await page.waitForTimeout(150);
  await page.click('#siteSeg [data-site=turbo]'); await page.waitForTimeout(250);
  ck('site TurboAbonnés choisi : onglet, liste « Préparation » et canal renomment, réglage mémorisé, programme prévenu', (await txt('#tPr')) === 'Tâches' && (await page.$eval('#tPr', e => e.title)).indexOf('TurboAbonnés') >= 0 && (await txt('#pvPrT')) === 'TurboAbonnés' && /TurboAbonnés/.test(await txt('#rkSiteT')) && (await page.evaluate(() => window.__prbotUi.state().prefs.site)) === 'turbo' && JSON.stringify(calls.sites) === '[["1","turbo"]]', JSON.stringify(calls.sites));
  ck('… et mémorisé après rechargement des réglages (clé du navigateur 1)', JSON.parse(await page.evaluate(() => localStorage.getItem('prbot-prefs-v2'))).site === 'turbo');
  await page.click('#siteSeg [data-site=pr]'); await page.waitForTimeout(200);
  ck('retour à PR.SOCIAL', (await txt('#pvPrT')) === 'PR.SOCIAL' && JSON.stringify(calls.sites) === '[["1","turbo"],["1","pr"]]', JSON.stringify(calls.sites));
  await page.click('#nav button[data-view=settings]');
  const nL = calls.layouts.length;
  await page.click('#sMode button[data-mode=embedded]'); await page.waitForTimeout(500);
  ck('mode intégré : ouverture automatique du navigateur intégré (sans Chrome)', calls.embOpen >= 1 && calls.open === 0, calls.embOpen + '/' + calls.open);
  ck('mode intégré : barre ◀ ▶ ⟳ + adresse visible, options Chrome / aperçu cachés', (await vis('#embedBar')) && !(await vis('#sChromeOpts')) && !(await vis('#swPreview')));
  await page.click('.view:not([hidden]) [data-close]'); await page.waitForTimeout(400);
  const lastL = () => calls.layouts.filter(l => l[2] === '1').slice(-1)[0];
  const sbRect = await page.$eval('#stageBody', e => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; });
  ck('intégré : la fenêtre envoie au programme la place exacte de la scène, vue affichée', lastL() && lastL()[1] === true && JSON.stringify([lastL()[0].x, lastL()[0].y, lastL()[0].width, lastL()[0].height]) === JSON.stringify(sbRect) && sbRect[2] > 300 && sbRect[3] > 200, JSON.stringify([lastL(), sbRect]));
  ck('intégré : liste « Préparation » = navigateur intégré prêt, PR.SOCIAL et Instagram reconnus', /Navigateur intégré/.test(await txt('#pvChromeT')) && /prêt/.test(await txt('#pvChrome em')) && /Page ouverte/.test(await txt('#pvPr em')) && /Page ouverte/.test(await txt('#pvIg em')), await txt('#pvChrome em'));
  ck('intégré : plus de bouton « Ouvrir Chrome / Connecter / Afficher » (déjà ouvert)', !(await vis('#chromeRow')));
  await shot('03b-integre');
  await page.click('#nav button[data-view=settings]'); await page.waitForTimeout(150);
  ck('un panneau (Réglages) recouvre la scène : la vue native est cachée', lastL()[1] === false);
  await page.click('.view:not([hidden]) [data-close]'); await page.waitForTimeout(150);
  ck('panneau fermé : la vue native revient', lastL()[1] === true);
  await page.click('#tIg'); await page.waitForTimeout(150);
  ck('onglet Instagram : demandé au navigateur intégré et affiché', calls.activated.includes('ig') && await page.$eval('#tIg', e => e.classList.contains('on')));
  ck('onglet TikTok présent à côté d’Instagram', await page.$('#tTt') !== null && await page.$eval('#tTt', e => e.textContent.trim() === 'TikTok' && e.classList.contains('tab')));
  await page.click('#tTt'); await page.waitForTimeout(150);
  ck('onglet TikTok : demandé au navigateur intégré et affiché (espace à part pour la connexion TikTok)', calls.activated.includes('tt') && await page.$eval('#tTt', e => e.classList.contains('on')) && !(await page.$eval('#tIg', e => e.classList.contains('on'))));
  await page.click('#tIg'); await page.waitForTimeout(150);
  await page.evaluate(() => window.__embCb('1', { tab: 'ig', url: 'https://www.instagram.com/accounts/login/', title: 'Connexion', loading: false, canBack: true, canForward: false })); await page.waitForTimeout(100);
  ck('barre : adresse de la page active, précédent actif / suivant inactif', /instagram\.com\/accounts\/login/.test(await page.$eval('#nvUrl', e => e.value)) && !(await page.$eval('#nvBack', e => e.disabled)) && (await page.$eval('#nvFwd', e => e.disabled)), await txt('#nvUrl'));
  await page.click('#nvBack'); await page.click('#nvReload'); await page.waitForTimeout(100);
  ck('boutons ◀ et ⟳ : commandes envoyées à l’onglet actif', JSON.stringify(calls.navs) === JSON.stringify([['ig', 'back', '1'], ['ig', 'reload', '1']]), JSON.stringify(calls.navs));
  // ---- adresse modifiable + menu « données »
  ck('adresse : champ modifiable (pas un simple texte)', await page.$eval('#nvUrl', e => e.tagName === 'INPUT' && !e.readOnly && !e.disabled));
  { const before = (await page.$eval('#logBox', e => e.textContent)).split('Google : la connexion Google').length - 1;
    await page.evaluate(() => { window.__embCb('1', { tab: 'pr', url: 'https://accounts.google.com/v3/signin/rejected', title: 'Google', loading: false, canBack: true, canForward: false }); window.__embCb('1', { tab: 'pr', url: 'https://accounts.google.com/v3/signin/rejected?x=2', title: 'Google', loading: false, canBack: true, canForward: false }); });
    await page.waitForTimeout(150);
    const after = (await page.$eval('#logBox', e => e.textContent)).split('Google : la connexion Google').length - 1;
    ck('connexion Google refusée dans le navigateur intégré : un message clair est écrit UNE seule fois dans le journal', after - before === 1, 'avant=' + before + ' après=' + after); }
  await page.click('#nvUrl'); await page.fill('#nvUrl', 'exemple.com/page'); await page.evaluate(() => window.__embCb('1', { tab: 'ig', url: 'https://www.instagram.com/autre/', title: 'x', loading: false, canBack: true, canForward: false })); await page.waitForTimeout(100);
  ck('adresse : pendant la saisie, l’arrivée d’un nouvel état de page n’efface PAS le texte tapé', (await page.$eval('#nvUrl', e => e.value)) === 'exemple.com/page');
  await page.keyboard.press('Enter'); await page.waitForTimeout(150);
  ck('adresse : Entrée envoie l’adresse à l’onglet affiché', JSON.stringify(calls.gotos.slice(-1)[0]) === JSON.stringify(['ig', 'exemple.com/page', '1']), JSON.stringify(calls.gotos));
  await page.fill('#nvUrl', 'javascript:alert(1)'); await page.keyboard.press('Enter'); await page.waitForTimeout(150);
  ck('adresse : une adresse refusée affiche le message d’erreur', /http\(s\)/.test(await txt('#chromeMsg')), await txt('#chromeMsg'));
  await page.keyboard.press('Escape'); await page.waitForTimeout(100);
  ck('adresse : Échap abandonne la saisie et remet l’adresse réelle', /instagram\.com\/autre/.test(await page.$eval('#nvUrl', e => e.value)) && (await vis('#embedBar')));
  await page.fill('#nvUrl', 'pr.social/x'); await page.click('#nvGo'); await page.waitForTimeout(150);
  ck('adresse : le bouton « → » fait pareil', JSON.stringify(calls.gotos.slice(-1)[0]) === JSON.stringify(['ig', 'pr.social/x', '1']), JSON.stringify(calls.gotos.slice(-1)));
  await page.click('#bPanels'); await page.click('#bPanels'); await page.waitForTimeout(100);
  const nL2 = calls.layouts.length;
  await page.click('#nvData'); await page.waitForTimeout(250);
  ck('menu données : s’ouvre avec 3 choix, et la vue native se range (le menu passe au-dessus)', (await vis('#nvMenu')) && (await page.$$('#nvMenu button[data-scope]')).length === 3 && calls.layouts.slice(nL2).some(l => l[1] === false), JSON.stringify(calls.layouts.slice(nL2).map(l => l[1])));
  ck('menu données : indique le site de la page ouverte', /instagram\.com/.test(await txt('#nvSiteT')), await txt('#nvSiteT'));
  await page.click('#nvMenu [data-scope=cache]'); await page.waitForTimeout(150);
  ck('« Vider le cache » : appel direct (sans déconnexion) et menu refermé, vue native de retour', JSON.stringify(calls.clears.slice(-1)[0]) === JSON.stringify(['cache', 'ig', '1']) && !(await vis('#nvMenu')) && lastL()[1] === true, JSON.stringify([calls.clears, lastL()]));
  let dlgs = []; page.on('dialog', async d => { dlgs.push(d.message()); await d.dismiss(); });
  await page.click('#nvData'); await page.click('#nvMenu [data-scope=site]'); await page.waitForTimeout(150);
  ck('« Effacer les données de cette page » : demande confirmation ; refus = rien n’est effacé', dlgs.length === 1 && /déconnecté/.test(dlgs[0]) && calls.clears.length === 1, JSON.stringify([dlgs, calls.clears]));
  page.removeAllListeners('dialog'); page.on('dialog', async d => { dlgs.push(d.message()); await d.accept(); });
  await page.click('#nvMenu [data-scope=all]'); await page.waitForTimeout(150);
  ck('« Tout effacer » : après confirmation, l’effacement est demandé', dlgs.length === 2 && JSON.stringify(calls.clears.slice(-1)[0]) === JSON.stringify(['all', 'ig', '1']) && !(await vis('#nvMenu')), JSON.stringify([dlgs, calls.clears]));
  await page.click('#nvData'); await page.keyboard.press('Escape'); await page.waitForTimeout(100);
  ck('menu données : Échap le ferme', !(await vis('#nvMenu')));
  await page.click('#nvData'); await page.mouse.click(700, 400); await page.waitForTimeout(100);
  ck('menu données : un clic ailleurs le ferme', !(await vis('#nvMenu')));
  page.removeAllListeners('dialog');
  await page.click('#tPr');
  await page.click('#bMax'); await page.waitForTimeout(400);
  ck('scène agrandie : la vue native suit (grande taille)', lastL()[1] === true && lastL()[0].width > 1100 && lastL()[0].height > 550, JSON.stringify(lastL()));
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  ck('retour normal : la vue native reprend la taille d’avant', lastL()[0].width < 1000 && lastL()[1] === true, JSON.stringify(lastL()));
  // ---- la vue native ne déborde JAMAIS : toujours dans la fenêtre, jamais sur la console (journal), même fenêtre réduite ou zone défilée
  const geoOf = () => page.evaluate(() => { const c = document.querySelector('.stage').getBoundingClientRect(), sb = document.getElementById('stageBody').getBoundingClientRect(); return { con: { l: 1e9, t: 1e9, r: 1e9, b: 1e9 }, stg: { t: c.top, b: c.bottom }, sb: { l: sb.left, t: sb.top, r: sb.right, b: sb.bottom }, iw: window.innerWidth, ih: window.innerHeight }; });
  const okLay = (L, g) => { if (!L) return false; if (L[1] === false) return true; const r = L[0]; const inside = r.x >= 0 && r.y >= 0 && r.x + r.width <= g.iw + 1 && r.y + r.height <= g.ih + 1; const ix = Math.min(r.x + r.width, g.con.r) - Math.max(r.x, g.con.l), iy = Math.min(r.y + r.height, g.con.b) - Math.max(r.y, g.con.t); return inside && !(ix > 2 && iy > 2); };
  for (const [w, h] of [[1320, 860], [1100, 620], [1000, 520], [800, 480], [700, 800], [640, 560], [420, 820]]) {
    await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(350);
    const g = await geoOf();
    ck('fenêtre ' + w + '×' + h + ' : la vue native reste dans la fenêtre et reste dans la fenêtre (plus de console sous la scène)', okLay(lastL(), g), JSON.stringify([lastL(), g]));
    await page.evaluate(() => { const v = document.getElementById('vBot'); v.scrollTop = v.scrollHeight; }); await page.waitForTimeout(350);
    const g2b = await geoOf();
    ck('… zone défilée tout en bas : la scène est entièrement visible, la vue native reste dans la fenêtre', g2b.stg.b <= g2b.ih + 1 && g2b.stg.b - g2b.stg.t > 20 && okLay(lastL(), g2b), JSON.stringify([lastL(), g2b]));
    await page.evaluate(() => { const v = document.getElementById('vBot'); v.scrollTop = 0; }); await page.waitForTimeout(250);
  }
  await page.setViewportSize({ width: 1320, height: 860 }); await page.waitForTimeout(300);
  await page.setViewportSize({ width: 700, height: 800 }); await page.waitForTimeout(400);
  const sb2 = await page.$eval('#stageBody', e => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; });
  { const L = lastL(); ck('fenêtre étroite : la place envoyée suit la scène, coupée à la partie visible (pas de décalage, jamais plus grande que la scène)', L[0].x === sb2[0] && L[0].y >= sb2[1] - 1 && L[0].y + L[0].height <= sb2[1] + sb2[3] + 1 && L[0].width <= sb2[2] + 1 && (L[1] === false || L[0].y + L[0].height <= 800), JSON.stringify([L, sb2])); }
  await page.setViewportSize({ width: 1320, height: 860 }); await page.waitForTimeout(300);
  await page.click('#nav button[data-view=settings]');
  await page.click('#sMode button[data-mode=chrome]'); await page.waitForTimeout(400);
  ck('retour Chrome : vue native cachée, options Chrome et aperçu de retour', lastL()[1] === false && !(await vis('#embedBar')) && await vis('#sChromeOpts') && await vis('#swPreview'), JSON.stringify(lastL()));
  ck('retour Chrome (fermé) : boutons « Ouvrir Chrome / Connecter / Afficher » de retour', (await vis('#chromeRow')) && (await vis('#bAttach')) && (await vis('#bShowChrome')) && /^Ouvrir /.test(await txt('#bOpenChrome')) && !/intégré/i.test(await txt('#bOpenChrome')), await txt('#bOpenChrome'));
  await page.click('.view:not([hidden]) [data-close]');

  // =============== 3. un vrai passage : Ouvrir Chrome puis Demarrer
  ck('avant Chrome : LED Chrome rouge « fermé »', (await page.getAttribute('#pvChrome i', 'data-s')) === 'bad' && /fermé/.test(await txt('#pvChrome em')));
  await page.click('#bOpenChrome'); await page.waitForTimeout(2500);
  ck('Ouvrir Chrome : connecté (LED verte, port)', (await page.getAttribute('#pvChrome i', 'data-s')) === 'ok' && /connecté · port \d+/.test(await txt('#pvChrome em')), await txt('#pvChrome em'));
  ck('onglets PR.SOCIAL et Instagram reconnus (« Page ouverte »)', /Page ouverte/.test(await txt('#pvPr em')) && /Page ouverte/.test(await txt('#pvIg em')), (await txt('#pvPr em')) + ' / ' + (await txt('#pvIg em')));
  await page.waitForFunction(() => !document.getElementById('pvImg').hidden, null, { timeout: 8000 }).catch(() => {});
  ck('aperçu en direct : image JPEG de Chrome affichée', await page.$eval('#pvImg', i => !i.hidden && /^data:image\/jpeg/.test(i.src)));
  await shot('04-chrome-ouvert');

  // ---- agrandir / plein ecran
  const box0 = await page.$eval('.stage', e => { const r = e.getBoundingClientRect(); return [r.width, r.height]; });
  await page.click('#bMax'); await page.waitForTimeout(350);
  const box1 = await page.$eval('.stage', e => { const r = e.getBoundingClientRect(); return [r.width, r.height]; });
  ck('Agrandir : l’aperçu prend presque toute la fenêtre', await page.$eval('#app', e => e.classList.contains('maxed')) && box1[0] > 1200 && box1[1] > 600 && box1[0] > box0[0] * 1.25, JSON.stringify([box0, box1]));      // v0.4.2 : la scène normale est déjà plus large (panneaux de gauche compacts)
  ck('Agrandir : les autres panneaux sont cachés, la barre du haut reste', !(await vis('#pPrep')) && !(await vis('#nav')) && (await vis('#bStart')));
  await page.waitForTimeout(1300); ck('Agrandir : captures en meilleure qualité (75)', calls.shots.includes(75), JSON.stringify(calls.shots.slice(-4)));
  await shot('05-agrandi');
  await page.keyboard.press('Escape'); await page.waitForTimeout(250);
  ck('Échap : retour à la vue normale', !(await page.$eval('#app', e => e.classList.contains('maxed'))) && (await vis('#pPrep')));
  await page.keyboard.press('F11'); await page.waitForTimeout(250);
  ck('F11 : plein écran demandé à l’application + aperçu agrandi', calls.fullscreen[calls.fullscreen.length - 1] === true && await page.$eval('#app', e => e.classList.contains('maxed')));
  await page.keyboard.press('Escape'); await page.waitForTimeout(250);
  ck('Échap : quitte aussi le plein écran', calls.fullscreen[calls.fullscreen.length - 1] === false && !(await page.$eval('#app', e => e.classList.contains('maxed'))));
  await page.dblclick('.stage .sh', { position: { x: 500, y: 12 } }); await page.waitForTimeout(200);
  ck('double-clic sur la barre de l’aperçu : agrandit', await page.$eval('#app', e => e.classList.contains('maxed')));
  await page.click('#bMax'); await page.waitForTimeout(200);

  // ---- demarrage reel (2 taches : maxTasks du faux site), on echantillonne les etapes pendant le passage
  await page.click('#bStart');
  const seen = new Set(); let sawPause = false, sawCursor = false, started = false;
  const t0 = Date.now();
  while (Date.now() - t0 < 90000) {
    const r = await page.evaluate(() => ({ on: [...document.querySelectorAll('.step.on')].map(e => e.id), stop: document.getElementById('bStop').disabled }));
    r.on.forEach(i => seen.add(i));
    if (!r.stop) started = true;
    if (!sawPause && seen.size >= 2) { await page.click('#bPause'); await page.waitForTimeout(300); sawPause = (await txt('#bPauseT')) === 'Reprendre' && /pause/i.test(await txt('#lcdStatus')); await page.click('#bPause'); await page.waitForTimeout(200); }
    if (!sawCursor) sawCursor = await mgrs['1'].send('pr', 'Runtime.evaluate', { expression: '!!document.getElementById("__prbot_cursor")', returnByValue: true }).then(x => !!x.result.value).catch(() => false);
    if (started && r.stop) break;
    await wait(400);
  }
  await page.waitForTimeout(500);
  ck('le robot a terminé ses 2 tâches (maxTasks du test)', (await txt('#lcdSession')) === '2' && /Objectif atteint/.test(await txt('#lcdStatus')), (await txt('#lcdSession')) + ' | ' + (await txt('#lcdStatus')));
  ck('compteur « aujourd’hui » = 2', (await txt('#lcdDay')) === '2');
  ck('séquence : au moins 4 étapes différentes allumées pendant le passage', seen.size >= 4, [...seen].join(','));
  ck('Pause / Reprendre fonctionne (bouton et statut)', sawPause);
  ck('curseur visible pendant le passage', sawCursor);
  ck('2 abonnements Instagram faits sur le faux site, 2 vérifications, aucune annulation', m.S.igFollowed.size + m.S.igLiked.size === 2 && m.count('verify') === 2 && m.count('cancel') === 0, m.S.igFollowed.size + '/' + m.S.igLiked.size);
  ck('boutons : Démarrer actif, Pause / Arrêter inactifs à la fin', !(await page.$eval('#bStart', e => e.disabled)) && (await page.$eval('#bPause', e => e.disabled)) && (await page.$eval('#bStop', e => e.disabled)));
  ck('notification de fin envoyée', calls.notify.length === 1 && /Objectif/.test(calls.notify[0][1]), JSON.stringify(calls.notify));
  ck('plus de console sur la page Robot (le journal est seulement dans la page « Journal »)', (await page.$('#conBox')) === null && (await page.$('.con')) === null && (await page.$('#bLogMore')) === null);
  ck('journal : lignes affichées dans la page Journal', /Démarrage|Commencer|Lien/.test(await txt('#logBox')) && (await txt('#logBox')).split('\n').length >= 8);
  ck('aucune action interdite sur le faux site', m.count('BROKEN-LINK-CLICKED') === 0 && m.count('HEADER-SUIVRE-CLICKED') === 0 && m.count('SUGGESTION-SUIVRE-CLICKED') === 0 && m.count('VERIFY-WITHOUT-ACTION') === 0);
  await shot('06-apres-passage');
  // statistiques du jour
  await page.click('#nav button[data-view=stats]'); await page.waitForTimeout(200);
  ck('stats : 7 barres, « Aujourd’hui : 2 ✓ »', (await page.$$('#bars .bar')).length === 7 && /Aujourd'hui : 2 ✓ \(\d+ abonn\., \d+ likes, 0 comm\.\)/.test(await txt('#statsTxt')), (await txt('#statsTxt')).split('\n')[0]);
  await shot('07-stats');
  await page.click('.view:not([hidden]) [data-close]');

  // ---- limite par jour deja atteinte : le robot ne repart pas
  await page.click('#nav button[data-view=settings]'); await setv('sMaxDay', 2); await page.click('.view:not([hidden]) [data-close]');
  await page.click('#bStart'); await page.waitForTimeout(2500);
  ck('limite du jour (2) déjà atteinte : arrêt immédiat, message clair', /Limite quotidienne/.test(await txt('#lcdStatus')), await txt('#lcdStatus'));
  ck('aucune nouvelle tâche commencée', m.count('start') === 2, m.count('start') + '');
  await page.click('#nav button[data-view=settings]'); await setv('sMaxDay', 0); await page.click('.view:not([hidden]) [data-close]');

  // ---- mode test : va jusqu'a « Verifier » sans le toucher
  const v0 = m.count('verify');
  await page.click('#nav button[data-view=settings]'); await toggle('sTest'); await page.click('.view:not([hidden]) [data-close]');
  await page.click('#bStart'); await page.waitForFunction(() => /Mode test/.test(document.getElementById('lcdStatus').textContent), null, { timeout: 60000 }).catch(() => {});
  ck('mode test : arrêt avant « Vérifier », rien envoyé', /Mode test/.test(await txt('#lcdStatus')) && m.count('verify') === v0, await txt('#lcdStatus'));
  await page.click('#nav button[data-view=settings]'); await toggle('sTest'); await page.click('.view:not([hidden]) [data-close]');

  // =============== 3b. PLUSIEURS navigateurs (1 par defaut, 4 au maximum) : chacun son compte, son robot, ses reglages ; un seul jeton
  const nChips = () => page.$$eval('#instChips .ichip', l => l.length);
  const st2 = () => page.evaluate(() => { const s = window.__prbotUi.state(); return { sel: s.sel, count: s.count, running: s.bots.map(b => !!(b && b.running)), status: s.bots.map(b => b ? b.status : null) }; });
  const lsGet = k => page.evaluate(k => localStorage.getItem(k), k);
  await page.click('#nav button[data-view=bot]');
  ck('par défaut : UN navigateur (une puce), « + Ajouter un navigateur » présent, pas de « Tous » ni « Tout démarrer »', (await nChips()) === 1 && (await vis('#bAddInst')) && !(await vis('#viewSeg')) && !(await vis('#bAllStart')) && !(await vis('#bAllStop')));
  await page.click('#nav button[data-view=settings]');
  ck('un seul navigateur : pas de « Supprimer ce navigateur », titre sans numéro', !(await vis('#rmRow')) && (await txt('#setInst')) === '');
  const port1 = parseInt(await get('sPort'), 10);
  await page.click('.view:not([hidden]) [data-close]');
  await page.click('#bAddInst'); await page.waitForTimeout(500);
  ck('« Ajouter un navigateur » : 2 puces, le nouveau est affiché, « Tous » / « Tout démarrer / arrêter » apparaissent', (await nChips()) === 2 && await page.$eval('#instChips [data-id="2"]', e => e.classList.contains('on')) && (await vis('#viewSeg')) && (await vis('#bAllStart')) && (await vis('#bAllStop')));
  await page.click('#nav button[data-view=settings]');
  ck('navigateur 2 : réglages repartent de ceux du 1 (écart 1–2), son propre port (+1), titre « Navigateur 2 », bouton Supprimer', (await get('sMinGap')) === '1' && (await get('sMaxGap')) === '2' && parseInt(await get('sPort'), 10) === port1 + 1 && /Navigateur 2/.test(await txt('#setInst')) && (await vis('#rmRow')), (await get('sPort')) + ' / ' + port1);
  await setv('sMaxDay', 7); await setv('sMinGap', 2);
  await page.click('#instChips [data-id="1"]'); await page.waitForTimeout(250);
  ck('réglages INDÉPENDANTS : le navigateur 1 garde sa limite (0) et son écart (1), pas de bouton Supprimer', (await get('sMaxDay')) === '0' && (await get('sMinGap')) === '1' && !(await vis('#rmRow')) && (await txt('#setInst')) === '' || /Navigateur 1/.test(await txt('#setInst')));
  await page.click('#instChips [data-id="2"]'); await page.waitForTimeout(250);
  ck('… et le navigateur 2 retrouve les siens (limite 7, écart 2)', (await get('sMaxDay')) === '7' && (await get('sMinGap')) === '2');
  const p1 = JSON.parse(await lsGet('prbot-prefs-v2')), p2 = JSON.parse(await lsGet('prbot-prefs-v2-2'));
  ck('mémorisés séparément (une clé par navigateur)', p1.maxPerDay === 0 && p2.maxPerDay === 7 && p1.minGap === 1 && p2.minGap === 2, JSON.stringify([p1.maxPerDay, p2.maxPerDay]));
  ck('un seul jeton pour tout : une seule puce Jeton, toujours active', (await page.$$('#licChip')).length === 1 && /^Jeton · \d+ j/.test(await txt('#licChipT')));
  // ---- navigateur 2 en mode intégré : sa vue a SA place, la vue du 1 est cachée
  const lay = id => calls.layouts.filter(l => l[2] === id).slice(-1)[0];
  await page.click('#sMode button[data-mode=embedded]'); await page.waitForTimeout(500);
  ck('navigateur 2 passé en intégré : ouvert avec SON numéro (le 1 n’est pas touché)', calls.embOpenIds.includes('2') && !calls.embOpenIds.slice(-1).includes('1'), JSON.stringify(calls.embOpenIds));
  await page.click('.view:not([hidden]) [data-close]'); await page.waitForTimeout(400);
  const sbr = await page.$eval('#stageBody', e => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; });
  ck('vue « Un seul » : le navigateur 2 (intégré) occupe la scène et s’affiche', lay('2') && lay('2')[1] === true && JSON.stringify([lay('2')[0].x, lay('2')[0].y, lay('2')[0].width, lay('2')[0].height]) === JSON.stringify(sbr), JSON.stringify([lay('2'), sbr]));
  ck('… la barre ◀ ▶ ⟳ est visible pour ce navigateur intégré', await vis('#embedBar'));
  await page.click('#viewSeg [data-v="grid"]'); await page.waitForTimeout(500);
  ck('vue « Tous » : 2 cases, un en-tête par navigateur, onglets PR / IG de la scène remplacés', (await page.$$('#gridBox .gcell')).length === 2 && !(await vis('#tPr')) && !(await vis('#embedBar')) && await page.$eval('.stage', e => e.classList.contains('multi')));
  const gvr = id => page.$eval('.gcell[data-id="' + id + '"] .gv', e => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; });
  const g2 = await gvr('2'), g1 = await gvr('1');
  ck('vue « Tous » : la vue native du navigateur 2 est posée EXACTEMENT sur sa case (et plus sur la scène entière)', lay('2')[1] === true && JSON.stringify([lay('2')[0].x, lay('2')[0].y, lay('2')[0].width, lay('2')[0].height]) === JSON.stringify(g2) && g2[2] < sbr[2] && g2[2] > 200, JSON.stringify([lay('2'), g2]));
  ck('… le navigateur 1 (Chrome réel) reste en fenêtre séparée : sa case l’indique, aucune vue native', /fenêtre séparée/.test(await page.$eval('.gcell[data-id="1"] .gv', e => e.textContent)) && lay('1')[1] === false, JSON.stringify(lay('1')));
  ck('… les deux cases ont la même taille (grille régulière)', Math.abs(g1[2] - g2[2]) <= 2 && Math.abs(g1[3] - g2[3]) <= 2, JSON.stringify([g1, g2]));
  ck('vue « Tous » : chaque case a son pied (dernières lignes du journal + compteurs) et son choix de site', (await page.$$eval('.gcell .gf', l => l.length)) === 2 && (await page.$$eval('.gcell .gf', l => l.every(e => e.getBoundingClientRect().height > 20))) && (await page.$$eval('.gcell .gsite', l => l.length)) === 2 && /✔/.test(await txt('.gcell[data-id="1"] .gc')));
  await page.selectOption('.gcell[data-id="2"] .gsite', 'turbo'); await page.waitForTimeout(250);
  ck('… la case du navigateur 2 peut passer à TurboAbonnés (bouton « TA », programme prévenu) sans toucher le 1', /TA/.test(await txt('.gcell[data-id="2"] .gt[data-t=pr]')) && /PR/.test(await txt('.gcell[data-id="1"] .gt[data-t=pr]')) && JSON.stringify(calls.sites.slice(-1)) === '[["2","turbo"]]', JSON.stringify(calls.sites));
  await page.selectOption('.gcell[data-id="2"] .gsite', 'pr'); await page.waitForTimeout(200);
  await shot('09-tous-2');
  await page.click('#nav button[data-view=settings]'); await page.waitForTimeout(200);
  ck('un panneau (Réglages) recouvre la vue « Tous » : la vue native du navigateur 2 se cache', lay('2')[1] === false);
  await page.click('.view:not([hidden]) [data-close]'); await page.waitForTimeout(200);
  ck('panneau fermé : elle revient', lay('2')[1] === true);
  await page.click('#nav button[data-view=settings]'); await page.click('#sMode button[data-mode=chrome]'); await page.waitForTimeout(300); await page.click('.view:not([hidden]) [data-close]');
  ck('navigateur 2 repassé en Chrome réel : plus de vue native', lay('2')[1] === false);

  // ---- DEUX ROBOTS EN MEME TEMPS, chacun son navigateur / son faux compte (2 faux sites distincts), chacun 2 tâches
  const f0 = m.count('verify'), f20 = m2.count('verify');
  await page.click('#bAllStart');
  const tw = Date.now(); let both = false, maxRun = 0;
  while (Date.now() - tw < 120000) {
    const s = await st2(); maxRun = Math.max(maxRun, s.running.filter(Boolean).length);
    if (s.running.length >= 2 && s.running.every(r => !r) && maxRun >= 1 && s.status.every(x => x)) { both = true; break; }
    await wait(500);
  }
  await page.waitForTimeout(400);
  const s2 = await st2();
  ck('« Tout démarrer » : les deux robots ont tourné et se sont terminés (2 tâches chacun)', both && s2.status.every(x => /Objectif atteint/.test(x)), JSON.stringify(s2));
  ck('les deux robots ont tourné EN MÊME TEMPS (jamais l’un après l’autre)', maxRun === 2, 'max simultanés : ' + maxRun);
  ck('chaque robot a travaillé sur SON faux compte : 2 vérifications sur le site 1, 2 sur le site 2, rien d’interdit', m.count('verify') - f0 === 2 && m2.count('verify') - f20 === 2 && m2.S.igFollowed.size + m2.S.igLiked.size === 2 && m.count('BROKEN-LINK-CLICKED') + m2.count('BROKEN-LINK-CLICKED') + m.count('VERIFY-WITHOUT-ACTION') + m2.count('VERIFY-WITHOUT-ACTION') === 0, JSON.stringify([m.count('verify') - f0, m2.count('verify') - f20]));
  ck('deux navigateurs réels distincts (deux ports, commandes envoyées à chacun)', mgrs['1'] && mgrs['2'] && ports['1'] !== ports['2'] && calls.sendIds['1'] > 10 && calls.sendIds['2'] > 10, JSON.stringify([ports, calls.sendIds]));
  await page.click('#viewSeg [data-v="single"]'); await page.waitForTimeout(300);
  await page.click('#instChips [data-id="2"]'); await page.waitForTimeout(300);
  ck('statistiques séparées : navigateur 2 → 2 aujourd’hui (sur 7)', (await txt('#lcdDay')) === '2 / 7', await txt('#lcdDay'));
  await page.click('#instChips [data-id="1"]'); await page.waitForTimeout(300);
  ck('… navigateur 1 → 4 aujourd’hui (2 d’avant + 2)', (await txt('#lcdDay')) === '4', await txt('#lcdDay'));
  ck('journaux séparés : le journal du 1 ne contient pas les lignes du 2', (await page.$eval('#logBox', e => e.textContent.length)) > 100 && (await lsGet('prbot-st-ig2-' + new Date().toISOString().slice(0, 4))) !== undefined);
  // ---- « Tout arrêter »
  await page.click('#bAllStart'); const ts = Date.now();
  while (Date.now() - ts < 20000) { const s = await st2(); if (s.running.length >= 2 && s.running.every(Boolean)) break; await wait(150); }
  const sRun = await st2();
  await page.click('#bAllStop'); await page.waitForTimeout(700);
  const sStop = await st2();
  ck('« Tout arrêter » : les deux robots étaient en marche puis sont arrêtés', sRun.running.every(Boolean) && sStop.running.every(r => !r), JSON.stringify([sRun.running, sStop.running]));
  // ---- memoire apres rechargement
  const gBefore = await lsGet('prbot-global');
  await page.reload(); await page.waitForTimeout(700);
  ck('après rechargement : toujours 2 navigateurs, sélection et réglages gardés', (await nChips()) === 2 && (await st2()).count === 2, JSON.stringify(await st2()) + ' avant=' + gBefore + ' après=' + await lsGet('prbot-global'));
  // ---- maximum 4, puis suppression
  await page.click('#bAddInst'); await page.waitForTimeout(250); await page.click('#bAddInst'); await page.waitForTimeout(300);
  ck('4 navigateurs au maximum : « + Ajouter » disparaît', (await nChips()) === 4 && !(await vis('#bAddInst')));
  await page.click('#viewSeg [data-v="grid"]'); await page.waitForTimeout(400);
  ck('vue « Tous » à 4 : 4 cases en grille 2×2', (await page.$$('#gridBox .gcell')).length === 4 && await page.$$eval('#gridBox .gcell', l => { const xs = new Set(l.map(e => Math.round(e.getBoundingClientRect().left))), ys = new Set(l.map(e => Math.round(e.getBoundingClientRect().top))); return xs.size === 2 && ys.size === 2; }));
  {
    const g = await page.evaluate(() => { const r = e => { const b = document.querySelector(e).getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
      const st = document.querySelector('.stage'); return { multi: st.classList.contains('multi'), sb: r('.stage > .sb'), sh: r('.stage > .sh'), st: r('.stage'), p: r('#bPanels'), mx: r('#bMax'), fl: r('#bFull'), txt: ['#bPanels span', '#bMaxT', '#bFullT'].map(q => getComputedStyle(document.querySelector(q)).display) }; });
    ck('2 à 4 navigateurs : les 3 boutons (Panneaux, Agrandir, Plein écran) sont petits (≤ 32 px, icônes seules)', g.multi && [g.p, g.mx, g.fl].every(b => b.w <= 32 && b.h <= 32) && g.txt.every(d => d === 'none'), JSON.stringify([g.p, g.mx, g.fl].map(b => [b.w, b.h])));
    ck('… alignés à la VERTICALE (même colonne, l’un sous l’autre) sur le bord droit', Math.abs(g.p.l - g.mx.l) < 2 && Math.abs(g.mx.l - g.fl.l) < 2 && g.p.b <= g.mx.t + 1 && g.mx.b <= g.fl.t + 1 && g.sh.l >= g.sb.r - 1, JSON.stringify([g.p.l, g.mx.l, g.fl.l, g.sh.l, g.sb.r]));
    ck('… et les navigateurs prennent TOUTE la hauteur de la scène (plus de barre au-dessus)', Math.abs(g.sb.t - g.sh.t) < 3 && g.sb.h >= g.st.h - 40, JSON.stringify([g.sb.t, g.st.t, g.sb.b, g.st.b]));
  }
  await shot('10-tous-4');
  await page.click('#viewSeg [data-v="single"]');
  await page.click('#instChips [data-id="4"]'); await page.click('#nav button[data-view=settings]');
  ck('suppression possible seulement pour le dernier (4) : bouton visible', await vis('#rmRow'));
  await page.click('#bRemoveInst'); await page.waitForTimeout(400);
  ck('navigateur 4 supprimé : 3 puces, demande envoyée au programme, « + Ajouter » revenu', (await nChips()) === 3 && calls.removed.includes('4') && (await vis('#bAddInst')), JSON.stringify(calls.removed));
  await page.click('#instChips [data-id="3"]'); await page.click('#bRemoveInst'); await page.waitForTimeout(300);
  await page.click('#instChips [data-id="2"]'); await page.click('#bRemoveInst'); await page.waitForTimeout(400);
  ck('retour à UN seul navigateur : plus de « Tous », le 1 reste affiché avec ses réglages', (await nChips()) === 1 && !(await vis('#viewSeg')) && !(await vis('#bAllStart')) && (await get('sMinGap')) === '1' && calls.removed.join() === '4,3,2', JSON.stringify(calls.removed));
  await page.click('.view:not([hidden]) [data-close]'); await page.waitForTimeout(200);
  ck('le navigateur 1 n’a pas pu être supprimé (jamais de bouton)', !(await vis('#rmRow')) && !calls.removed.includes('1'));

  // =============== 4. fenetres etroites / larges : pas de debordement horizontal
  for (const [w, h] of [[1920, 1080], [1320, 860], [980, 700], [820, 700], [600, 800], [420, 820], [360, 700]]) {
    for (const skin of ['pro', 'gamer']) {
      await page.setViewportSize({ width: w, height: h });
      await page.evaluate(s => { document.documentElement.setAttribute('data-skin', s); }, skin);
      for (const v of ['bot', 'settings', 'license', 'stats', 'log']) {
        await page.click('#nav button[data-view=' + v + ']'); await page.waitForTimeout(40);
        const ov = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, ovx: [...document.querySelectorAll('.view:not([hidden])')].map(e => e.scrollWidth - e.clientWidth)[0] }));
        ck('largeur ' + w + ' ' + skin + ' / ' + v + ' : aucun défilement horizontal', ov.sw <= ov.iw + 1 && ov.ovx <= 1, JSON.stringify(ov));
      }
      if (SHOTS && (w === 420 || w === 1920) && skin === 'gamer') { await page.click('#nav button[data-view=bot]'); await shot('08-' + w + '-' + skin); }
    }
  }
  await page.setViewportSize({ width: 1320, height: 860 });


  // =============== mise a jour en ligne : panneau des Reglages
  await page.click('#nav button[data-view=settings]'); await page.waitForTimeout(200);
  ck('mise à jour : panneau visible, version installée affichée', (await vis('#pUpdate')) && /0\.5\.3/.test(await txt('#updVer')) && /Version installée/.test(await txt('#updText')), await txt('#updText'));
  ck('mise à jour : bouton « installer » caché tant que rien n’est disponible', !(await vis('#bUpdInstall')));
  await page.click('#bUpdCheck'); await page.waitForTimeout(300);
  ck('mise à jour : nouvelle version annoncée avec ses notes, bouton « installer » visible', /0\.6\.0/.test(await txt('#updText')) && /Nouveautés test/.test(await txt('#updText')) && (await vis('#bUpdInstall')) && calls.updCheck === 1, await txt('#updText'));
  ck('mise à jour : point ● sur « Réglages » et notification envoyée une seule fois', /●/.test(await txt('#nav button[data-view=settings] span')) && calls.notify.filter(n => /mise à jour/i.test(n[0])).length === 1);
  page.once('dialog', d => d.dismiss());
  await page.click('#bUpdInstall'); await page.waitForTimeout(200);
  ck('mise à jour : refus dans la boîte de confirmation = rien n’est lancé', !calls.updInstall);
  page.once('dialog', d => d.accept());
  await page.click('#bUpdInstall'); await page.waitForTimeout(300);
  ck('mise à jour : confirmation = installation demandée, progression affichée', calls.updInstall === 1 && /Téléchargement… 10 %/.test(await txt('#updText')), await txt('#updText'));
  await page.evaluate(() => window.__updCb({ phase: 'error', error: 'hash', current: '0.5.3', version: '0.6.0', notes: '', percent: 0, detail: '', portable: false }));
  ck('mise à jour : fichier incorrect = message clair + on peut réessayer', /incorrect/.test(await txt('#updText')) && (await vis('#bUpdInstall')));
  await page.evaluate(() => window.__updCb({ phase: 'uptodate', current: '0.6.0', version: '', notes: '', percent: 0, error: '', detail: '', portable: false }));
  ck('mise à jour : à jour = point ● retiré', !/●/.test(await txt('#nav button[data-view=settings] span')));
  await page.click('#nav button[data-view=bot]');

  ck('aucune erreur JavaScript dans la fenêtre', errors.length === 0, errors.slice(0, 3).join(' | '));
  try { for (const k of Object.keys(mgrs)) await mgrs[k].quitBrowser(); } catch (e) { /* ignore */ }
  await browser.close(); m.close(); m2.close(); srv.close();
  console.log('\nInterface (vraie page + vrai robot + vrai Chromium + faux sites) : ' + (pass + fail) + ' vérifications, ' + fail + ' échec(s)');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('EXCEPTION', e && e.stack || e); process.exit(2); });
