/* Navigateur INTEGRE : core/embedded.js (EmbeddedManager) avec un FAUX module « electron » dont les vues (WebContentsView) sont portees par un VRAI Chromium
 * (Playwright). Le vrai robot (core/bot.js + core/chrome-adapter.js) pilote le faux PR.SOCIAL / faux Instagram a travers EmbeddedManager.
 * ATTENTION : Electron lui-meme n'est pas lance ici ; seule la logique du gestionnaire est verifiee (les appels Electron sont ceux de la doc : WebContentsView,
 * contentView.addChildView, setBounds, webContents.debugger.attach / sendCommand, setWindowOpenHandler). */
'use strict';
const { chromium } = require('playwright');
const { startMocks } = require('./mock/servers.js');
const { EmbeddedManager, OFF } = require('../core/embedded.js');
const ChromeAdapter = require('../core/chrome-adapter.js');
const { Bot } = require('../core/bot.js');

let pass = 0, fail = 0;
function ck(name, cond, extra) { if (cond) pass++; else { fail++; console.log('  ✗ ECHEC : ' + name + (extra !== undefined ? '  → ' + extra : '')); } }
const wait = ms => new Promise(r => setTimeout(r, ms));

const { makeElectron } = require('./fake-electron.js');

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });

  // ===== 1. cycle de vie, disposition, activation =====
  {
    const m = await startMocks({}); const { E, win, log } = makeElectron(browser);
    let gateMsg = '';
    const mgr = new EmbeddedManager({ electron: E, getWindow: () => win, prUrl: m.prUrl, igUrl: m.igUrl, ttUrl: 'http://127.0.0.1:' + m.ttPort + '/', gate: () => gateMsg, version: '33.2.1' });
    ck('avant ouverture : non connecté', !mgr.isConnected() && (await mgr.alive()));
    let e = null; try { await mgr.send('pr', 'Runtime.evaluate', { expression: '1' }); } catch (x) { e = x.message; }
    ck('commande avant ouverture : refusée (« pas connecté »)', /pas connecté/.test(e || ''), e);
    const r1 = await mgr.launch();
    ck('ouverture : 3 vues créées (PR.SOCIAL, Instagram, TikTok), ajoutées à la fenêtre', r1.reused === false && win.children.length === 3 && log.views.length === 3);
    ck('partitions persistantes distinctes (connexions gardées)', log.parts[0] === 'persist:prsocial' && log.parts[1] === 'persist:instagram' && log.parts[2] === 'persist:tiktok', log.parts.join());
    ck('TikTok : vue à part, pas encore chargée (chargement à la première utilisation)', log.views.length === 3 && !/127\.0\.0\.1/.test(mgr._wc('tt').getURL() || ''));
    ck('vues isolées : sandbox, pas de node, pas de précharge, pas de gel en arrière-plan', log.views.every(v => v.opts.webPreferences.sandbox === true && v.opts.webPreferences.nodeIntegration === false && v.opts.webPreferences.contextIsolation === true && v.opts.webPreferences.backgroundThrottling === false && !v.opts.webPreferences.preload));
    ck('permissions caméra / micro / notifications refusées', log.perms === 3);
    ck('2e ouverture : réutilisée (rien de recréé)', (await mgr.launch()).reused === true && win.children.length === 3);
    await Promise.all(log.views.map(v => v.ready)); await wait(600);
    const st = await mgr.attach();
    ck('attache : connecté, 2 pages, version affichée', st.connected && st.pr && st.ig && /Chromium intégré 33\.2\.1/.test(st.browser) && st.embedded === true, JSON.stringify(st));
    ck('PR.SOCIAL et Instagram chargés dans leurs vues', /\/tasks$/.test(st.pr.url) && st.ig.url.indexOf(String(m.igPort)) > 0, st.pr.url + ' | ' + st.ig.url);
    ck('débogueur attaché une fois par vue', log.attached === 3, String(log.attached));
    // disposition : vue active à l'écran, l'autre hors écran (reste vivante)
    mgr.layout({ x: 420, y: 130, width: 860, height: 520 }, true);
    const [vp, vi] = log.views;
    ck('PR.SOCIAL à l’écran aux bonnes dimensions', vp.bounds.x === 420 && vp.bounds.y === 130 && vp.bounds.width === 860 && vp.bounds.height === 520, JSON.stringify(vp.bounds));
    ck('Instagram hors écran (mêmes dimensions, jamais masqué)', vi.bounds.x >= OFF && vi.bounds.width === 860 && vi.bounds.height === 520, JSON.stringify(vi.bounds));
    await mgr.activate('ig');
    ck('activation d’Instagram : échange des vues', vi.bounds.x === 420 && vp.bounds.x >= OFF);
    await mgr.activate('tt');
    const vt = log.views[2];
    ck('activation de TikTok : vue à l’écran, les autres hors écran', vt.bounds.x === 420 && vp.bounds.x >= OFF && vi.bounds.x >= OFF && vt.bounds.width === 860);
    for (let i = 0; i < 40 && !/127\.0\.0\.1/.test(mgr._wc('tt').getURL() || ''); i++) await wait(150);
    ck('TikTok chargé à la première activation', new URL(mgr._wc('tt').getURL()).port === String(m.ttPort), mgr._wc('tt').getURL());
    { const ua = require('../core/embedded').cleanUA('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) turbopr-pc/0.5.2 Chrome/130.0.0.0 Electron/33.2.1 Safari/537.36'); ck('agent utilisateur TikTok nettoyé (ni Electron ni nom de l’appli)', !/Electron|turbopr/i.test(ua) && /Chrome\/130/.test(ua), ua); }
    await mgr.activate('ig');
    mgr.layout(null, false);
    ck('masqué (réglages ouverts) : les deux hors écran, taille gardée', vi.bounds.x >= OFF && vp.bounds.x >= OFF && vi.bounds.width === 860);
    mgr.layout({ x: 400, y: 100, width: 900, height: 600 }, true);
    await wait(300);
    const dims = await mgr.send('ig', 'Runtime.evaluate', { expression: 'innerWidth+"x"+innerHeight', returnByValue: true });
    ck('scène 900×600 < 1366×800 : zoom 0,658 → la page voit une fenêtre virtuelle de 1368×912 (mise en page LARGE)', dims.result.value === '1368x912' && vi.webContents.zoom === 0.658, dims.result.value + ' zoom=' + vi.webContents.zoom);
    // plusieurs tailles : site entier visible (≥ 1100×560) ; grande scène = zoom 1 (rien ne change) ; case de grille minuscule = zoom réduit mais plancher 0,3
    const FZ = require('../core/embedded.js').fitZoom;
    ck('fitZoom : 1366×800 → 1 ; 1366×700 → 0,875 ; 1250×430 → 0,537 ; 650×255 → 0,318 ; 120×80 → plancher 0,3', FZ(1366, 800) === 1 && FZ(1366, 700) === 0.875 && FZ(1250, 430) === 0.537 && FZ(650, 255) === 0.318 && FZ(120, 80) === 0.3, [FZ(1250, 430), FZ(650, 255), FZ(120, 80)].join());
    mgr.layout({ x: 400, y: 100, width: 640, height: 250 }, true); await wait(300);
    const dsm = await mgr.send('ig', 'Runtime.evaluate', { expression: 'innerWidth+"x"+innerHeight', returnByValue: true });
    const [dw, dh] = dsm.result.value.split('x').map(Number);
    ck('petite case 640×250 : la page voit au moins 1366×800 (site entier : menu, liste, panneau)', dw >= 1366 && dh >= 800, dsm.result.value + ' zoom=' + vi.webContents.zoom);
    ck('… les deux vues (PR.SOCIAL et Instagram) ont le même zoom', vi.webContents.zoom === vp.webContents.zoom && vi.webContents.zoom < 1);
    const nz = vi.webContents.zooms.length; mgr.layout({ x: 400, y: 100, width: 640, height: 250 }, true);
    ck('même taille : le zoom n’est pas réappliqué (pas de clignotement)', vi.webContents.zooms.length === nz);
    mgr.layout({ x: 400, y: 100, width: 900, height: 600 }, true); await wait(300);
    // jeton
    gateMsg = 'Jeton requis : collez votre jeton';
    e = null; try { await mgr.send('pr', 'Runtime.evaluate', { expression: '1' }); } catch (x) { e = x.message; }
    ck('jeton inactif : aucune commande envoyée à la page', /^Jeton requis/.test(e || ''), e);
    gateMsg = '';
    ck('sondage passif (probe) : titre et adresse lus', !!(await mgr.probe('pr')).u);
    // fenêtre ouverte par la page
    mgr.setCapture(true);
    await mgr.send('pr', 'Runtime.evaluate', { expression: '(window.open("' + m.igUrl + 'abc", "_blank"), 1)', returnByValue: true });
    let wins = []; for (let i = 0; i < 20 && !wins.length; i++) { await wait(200); wins = await mgr.takeNewWindows(); }
    ck('nouvelle fenêtre : refusée, adresse donnée au robot', wins.length === 1 && /\/abc$/.test(wins[0]), JSON.stringify(wins));
    ck('aucune vue supplémentaire créée', win.children.length === 3);
    mgr.setCapture(false);
    await mgr.send('pr', 'Runtime.evaluate', { expression: '(window.open("' + m.igUrl + 'zzz", "_blank"), 1)', returnByValue: true });
    await wait(1500);
    ck('hors tâche : une fenêtre demandée s’ouvre dans la MÊME vue (jamais de fenêtre en plus)', win.children.length === 3 && /zzz$/.test(mgr._wc('pr').getURL()), mgr._wc('pr').getURL());
    // précédent / recharger
    let ok = true; try { mgr.nav('pr', 'reload'); mgr.nav('pr', 'back'); mgr.nav('ig', 'home'); } catch (x) { ok = false; }
    ck('boutons précédent / recharger / accueil sans erreur', ok);
    e = null; try { mgr.nav('pr', 'format'); } catch (x) { e = x.message; }
    ck('action de navigation inconnue refusée', /inconnue/.test(e || ''));
    // adresse tapée + menu « données »
    const NU = require('../core/embedded.js').EmbeddedManager.normalizeUrl;
    ck('adresse : « exemple.com/a » devient https://exemple.com/a', NU('exemple.com/a') === 'https://exemple.com/a', NU('exemple.com/a'));
    ck('adresse : http(s) gardé, espaces autour retirés', NU('  http://127.0.0.1:8080/x ') === 'http://127.0.0.1:8080/x' && NU('https://pr.social/tasks') === 'https://pr.social/tasks');
    ck('adresse : localhost:3000 accepté', NU('localhost:3000/x') === 'https://localhost:3000/x', NU('localhost:3000/x'));
    const bad = ['', '   ', 'javascript:alert(1)', 'file:///C:/x', 'data:text/html,hi', 'about:blank', 'chrome://settings', 'a b.com', 'monsite', 'ftp://x.com'];
    ck('adresse : javascript: / file: / data: / about: / chrome: / sans point / espaces refusés', bad.every(b => { try { NU(b); return false; } catch (x) { return true; } }), bad.filter(b => { try { NU(b); return true; } catch (x) { return false; } }).join('|'));
    const goUrl = mgr.goto('pr', m.igUrl);
    for (let i = 0; i < 40 && mgr._wc('pr').getURL().indexOf(new URL(m.igUrl).origin) !== 0; i++) await wait(150);
    ck('goto : la vue du site charge l’adresse tapée', goUrl === m.igUrl && mgr._wc('pr').getURL().indexOf(new URL(m.igUrl).origin) === 0, goUrl + ' / ' + mgr._wc('pr').getURL());
    e = null; try { mgr.goto('pr', 'javascript:alert(1)'); } catch (x) { e = x.message; }
    ck('goto : adresse dangereuse refusée, page inchangée', /http/.test(e || '') && mgr._wc('pr').getURL().indexOf(new URL(m.igUrl).origin) === 0, e);
    const sesPr = log.ses['persist:prsocial'] || Object.values(log.ses)[0], sesIg = Object.values(log.ses).filter(x => x !== sesPr)[0];
    const prHost = new URL(m.prUrl).hostname;
    sesPr.cookieList = [{ domain: prHost, path: '/', name: 'sid', secure: false }, { domain: 'autre-site.org', path: '/', name: 'zz', secure: true }];
    let r = await mgr.clearData('cache', 'pr');
    ck('menu « Vider le cache » : cache des deux onglets vidé, rien d’autre', r.cleared && sesPr.calls.some(c => c[0] === 'cache') && sesIg.calls.some(c => c[0] === 'cache') && !sesPr.calls.some(c => c[0] === 'storage' || c[0] === 'cookie'), JSON.stringify(sesPr.calls));
    sesPr.calls.length = 0; sesIg.calls.length = 0;
    r = await mgr.clearData('site', 'pr');
    ck('menu « Effacer les données de cette page » : stockage de CE site + ses cookies seulement', r.host === prHost && sesPr.calls.some(c => c[0] === 'storage' && c[1] === new URL(m.igUrl).origin) && sesPr.calls.filter(c => c[0] === 'cookie').length === 1 && sesPr.calls.find(c => c[0] === 'cookie')[2] === 'sid' && sesIg.calls.length === 0, JSON.stringify([sesPr.calls, sesIg.calls]));
    sesPr.calls.length = 0; sesIg.calls.length = 0;
    r = await mgr.clearData('all', 'pr');
    ck('menu « Tout effacer » : les deux sessions vidées puis les deux pages rechargées à l’accueil', sesPr.calls.some(c => c[0] === 'storage' && c[1] === 'all') && sesIg.calls.some(c => c[0] === 'storage' && c[1] === 'all'), JSON.stringify([sesPr.calls, sesIg.calls]));
    await wait(1200);
    ck('après « Tout effacer » : retour à l’accueil du site', mgr._wc('pr').getURL().replace(/\/$/, '') === m.prUrl.replace(/\/$/, ''), mgr._wc('pr').getURL());
    e = null; try { await mgr.clearData('rien', 'pr'); } catch (x) { e = x.message; }
    ck('menu : choix inconnu refusé', /inconnu/.test(e || ''));
    // détachement : les vues restent
    mgr.disconnect();
    ck('déconnexion du robot : les vues restent ouvertes', mgr.isConnected() && win.children.length === 3);
    ck('re-branchement automatique du débogueur à la commande suivante', (await mgr.send('pr', 'Runtime.evaluate', { expression: '1+1', returnByValue: true })).result.value === 2 && log.attached === 4, String(log.attached));
    await mgr.quitBrowser();
    ck('fermeture : vues retirées de la fenêtre', !mgr.isConnected() && win.children.length === 0);
    m.close();
  }

  // ===== 2. le vrai robot pilote le navigateur intégré =====
  for (const [label, mockOpt, max, check, rect] of [
    ['flux complet (3 tâches)', {}, 3, (m, bot) => {
      ck('3 tâches faites', bot.stats.done === 3, 'faites=' + bot.stats.done);
      ck('abonnements / J’aime Instagram faits, rien d’autre', m.S.igFollowed.size + m.S.igLiked.size === 3, m.S.igFollowed.size + '/' + m.S.igLiked.size);
      ck('jamais « Le lien ne fonctionne pas »', m.count('BROKEN-LINK-CLICKED') === 0);
      ck('jamais « Vérifier » sans action Instagram', m.count('VERIFY-WITHOUT-ACTION') === 0);
    }],
    ['menu « Gagner » puis actualisation « Mes tâches » › « Tâches »', { nav: true, startView: 'dash', emptyUntilRefresh: true }, 2, (m, bot) => {
      ck('2 tâches faites', bot.stats.done === 2, 'faites=' + bot.stats.done);
      ck('menu « Gagner » et « Mes tâches » utilisés, jamais « Travailler / TÂCHE »', m.count('nav-tasks') >= 1 && m.count('nav-history') >= 1 && m.count('refreshed') >= 1 && m.count('TOP-TRAVAILLER-CLICKED') === 0);
    }],
    ['PETITE case 640×250 (zoom réduit, site entier visible) : flux complet', {}, 3, (m, bot) => {
      ck('3 tâches faites dans une case minuscule', bot.stats.done === 3, 'faites=' + bot.stats.done);
      ck('jamais « Le lien ne fonctionne pas » / jamais « Vérifier » sans action', m.count('BROKEN-LINK-CLICKED') === 0 && m.count('VERIFY-WITHOUT-ACTION') === 0);
    }, { width: 640, height: 250 }],
    ['PETITE case 420×230 : « en cours de vérification » refusé → J’aime via défilement + page suivante', { blockFollow: true, pageSize: 5, tasks: (() => { const T = []; for (let i = 1; i <= 12; i++) T.push({ id: 100 + i, kind: 'follow', net: 'instagram', handle: 'b' + i, places: 9, reward: 0.002 }); T.push({ id: 201, kind: 'like', net: 'instagram', handle: 'l1', post: 'p1', places: 9, reward: 0.001 }, { id: 202, kind: 'like', net: 'instagram', handle: 'l2', post: 'p2', places: 9, reward: 0.001 }); return T; })() }, 2, (m, bot) => {
      ck('2 J’aime faits', bot.stats.done === 2 && m.S.igLiked.has('p1') && m.S.igLiked.has('p2'), 'faites=' + bot.stats.done);
      ck('au plus 3 refus puis types de côté ; page suivante utilisée', m.count('start-blocked') <= 3 && bot.journal.some(l => /Page suivante de la liste/.test(l)), 'refus=' + m.count('start-blocked'));
    }, { width: 420, height: 230 }]
  ]) {
    const m = await startMocks(mockOpt); const { E, win, log } = makeElectron(browser);
    const mgr = new EmbeddedManager({ electron: E, getWindow: () => win, prUrl: m.prUrl, igUrl: m.igUrl });
    await mgr.launch(); await Promise.all(log.views.map(v => v.ready)); await wait(500); await mgr.attach();
    mgr.layout({ x: 400, y: 100, width: rect ? rect.width : 1100, height: rect ? rect.height : 650 }, true); await wait(300);
    const a = new ChromeAdapter(mgr, { scale: 10, cursor: true, rnd: () => 0.5, ui: { show: t => {} } });
    const bot = new Bot(a, { prUrl: m.prUrl, prHost: m.prHost, igHost: m.igHost, speed: 1, rnd: () => 0.5, maxTasks: max });
    const guard = setTimeout(() => bot.stop('délai du test dépassé'), 120000);
    await bot.run(); clearTimeout(guard);
    console.log('\n■ Navigateur intégré — ' + label + ' → faites=' + bot.stats.done + ' erreurs=' + bot.stats.errors);
    ck('aucune erreur du robot', bot.stats.errors === 0, 'erreurs=' + bot.stats.errors);
    ck('vrais clics souris envoyés par le débogueur', a.clicksLog.length >= 10, 'clics=' + a.clicksLog.length);
    ck('aucune vue en trop à la fin', win.children.length === 3, 'vues=' + win.children.length);
    check(m, bot);
    await mgr.quitBrowser(); m.close();
  }

  // ===== 3. Electron 22 (Windows 7/8) : BrowserView + win.addBrowserView (pas de WebContentsView ni de win.contentView) =====
  {
    const m = await startMocks({}); const { E, win, log } = makeElectron(browser, true);
    const mgr = new EmbeddedManager({ electron: E, getWindow: () => win, prUrl: m.prUrl, igUrl: m.igUrl, version: '22.3.27' });
    await mgr.launch();
    ck('Electron 22 : mode BrowserView détecté, 3 vues ajoutées à la fenêtre', mgr.legacy === true && win.children.length === 3 && log.views.length === 3);
    await Promise.all(log.views.map(v => v.ready)); await wait(500); await mgr.attach();
    mgr.layout({ x: 400, y: 100, width: 1100, height: 650 }, true); await wait(300);
    ck('Electron 22 : vue active à l’écran, l’autre hors écran', log.views[0].bounds.x === 400 && log.views[1].bounds.x >= OFF);
    const a = new ChromeAdapter(mgr, { scale: 10, cursor: true, rnd: () => 0.5, ui: { show: t => {} } });
    const bot = new Bot(a, { prUrl: m.prUrl, prHost: m.prHost, igHost: m.igHost, speed: 1, rnd: () => 0.5, maxTasks: 3 });
    const guard = setTimeout(() => bot.stop('délai du test dépassé'), 120000);
    await bot.run(); clearTimeout(guard);
    console.log('\n■ Navigateur intégré (Electron 22 / BrowserView) → faites=' + bot.stats.done + ' erreurs=' + bot.stats.errors);
    ck('Electron 22 : 3 tâches faites sans erreur', bot.stats.done === 3 && bot.stats.errors === 0, 'faites=' + bot.stats.done + ' erreurs=' + bot.stats.errors);
    await mgr.quitBrowser();
    ck('Electron 22 : fermeture = vues retirées de la fenêtre', win.children.length === 0, 'vues=' + win.children.length);
    m.close();
    let err = null; try { await new EmbeddedManager({ electron: { WebContentsView: class {} }, getWindow: () => ({}), prUrl: m.prUrl, igUrl: m.igUrl }).launch(); } catch (e) { err = e.message; }
    ck('ni WebContentsView ni BrowserView utilisable : erreur claire', !!err, String(err));
  }

  await browser.close();
  console.log('\nNavigateur intégré (faux Electron + vrai Chromium) : ' + pass + ' vérifications, ' + fail + ' échec(s)');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
