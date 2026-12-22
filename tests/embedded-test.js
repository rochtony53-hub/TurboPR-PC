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
    const mgr = new EmbeddedManager({ electron: E, getWindow: () => win, prUrl: m.prUrl, igUrl: m.igUrl, gate: () => gateMsg, version: '33.2.1' });
    ck('avant ouverture : non connecté', !mgr.isConnected() && (await mgr.alive()));
    let e = null; try { await mgr.send('pr', 'Runtime.evaluate', { expression: '1' }); } catch (x) { e = x.message; }
    ck('commande avant ouverture : refusée (« pas connecté »)', /pas connecté/.test(e || ''), e);
    const r1 = await mgr.launch();
    ck('ouverture : 2 vues créées, ajoutées à la fenêtre', r1.reused === false && win.children.length === 2 && log.views.length === 2);
    ck('partitions persistantes distinctes (connexions gardées)', log.parts[0] === 'persist:prsocial' && log.parts[1] === 'persist:instagram', log.parts.join());
    ck('vues isolées : sandbox, pas de node, pas de précharge, pas de gel en arrière-plan', log.views.every(v => v.opts.webPreferences.sandbox === true && v.opts.webPreferences.nodeIntegration === false && v.opts.webPreferences.contextIsolation === true && v.opts.webPreferences.backgroundThrottling === false && !v.opts.webPreferences.preload));
    ck('permissions caméra / micro / notifications refusées', log.perms === 2);
    ck('2e ouverture : réutilisée (rien de recréé)', (await mgr.launch()).reused === true && win.children.length === 2);
    await Promise.all(log.views.map(v => v.ready)); await wait(600);
    const st = await mgr.attach();
    ck('attache : connecté, 2 pages, version affichée', st.connected && st.pr && st.ig && /Chromium intégré 33\.2\.1/.test(st.browser) && st.embedded === true, JSON.stringify(st));
    ck('PR.SOCIAL et Instagram chargés dans leurs vues', /\/tasks$/.test(st.pr.url) && st.ig.url.indexOf(String(m.igPort)) > 0, st.pr.url + ' | ' + st.ig.url);
    ck('débogueur attaché une fois par vue', log.attached === 2, String(log.attached));
    // disposition : vue active à l'écran, l'autre hors écran (reste vivante)
    mgr.layout({ x: 420, y: 130, width: 860, height: 520 }, true);
    const [vp, vi] = log.views;
    ck('PR.SOCIAL à l’écran aux bonnes dimensions', vp.bounds.x === 420 && vp.bounds.y === 130 && vp.bounds.width === 860 && vp.bounds.height === 520, JSON.stringify(vp.bounds));
    ck('Instagram hors écran (mêmes dimensions, jamais masqué)', vi.bounds.x >= OFF && vi.bounds.width === 860 && vi.bounds.height === 520, JSON.stringify(vi.bounds));
    await mgr.activate('ig');
    ck('activation d’Instagram : échange des vues', vi.bounds.x === 420 && vp.bounds.x >= OFF);
    mgr.layout(null, false);
    ck('masqué (réglages ouverts) : les deux hors écran, taille gardée', vi.bounds.x >= OFF && vp.bounds.x >= OFF && vi.bounds.width === 860);
    mgr.layout({ x: 400, y: 100, width: 900, height: 600 }, true);
    await wait(300);
    const dims = await mgr.send('ig', 'Runtime.evaluate', { expression: 'innerWidth+"x"+innerHeight', returnByValue: true });
    ck('la page voit la taille de la scène (900×600)', dims.result.value === '900x600', dims.result.value);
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
    ck('aucune vue supplémentaire créée', win.children.length === 2);
    mgr.setCapture(false);
    await mgr.send('pr', 'Runtime.evaluate', { expression: '(window.open("' + m.igUrl + 'zzz", "_blank"), 1)', returnByValue: true });
    await wait(1500);
    ck('hors tâche : une fenêtre demandée s’ouvre dans la MÊME vue (jamais de fenêtre en plus)', win.children.length === 2 && /zzz$/.test(mgr._wc('pr').getURL()), mgr._wc('pr').getURL());
    // précédent / recharger
    let ok = true; try { mgr.nav('pr', 'reload'); mgr.nav('pr', 'back'); mgr.nav('ig', 'home'); } catch (x) { ok = false; }
    ck('boutons précédent / recharger / accueil sans erreur', ok);
    e = null; try { mgr.nav('pr', 'format'); } catch (x) { e = x.message; }
    ck('action de navigation inconnue refusée', /inconnue/.test(e || ''));
    // détachement : les vues restent
    mgr.disconnect();
    ck('déconnexion du robot : les vues restent ouvertes', mgr.isConnected() && win.children.length === 2);
    ck('re-branchement automatique du débogueur à la commande suivante', (await mgr.send('pr', 'Runtime.evaluate', { expression: '1+1', returnByValue: true })).result.value === 2 && log.attached === 3, String(log.attached));
    await mgr.quitBrowser();
    ck('fermeture : vues retirées de la fenêtre', !mgr.isConnected() && win.children.length === 0);
    m.close();
  }

  // ===== 2. le vrai robot pilote le navigateur intégré =====
  for (const [label, mockOpt, max, check] of [
    ['flux complet (3 tâches)', {}, 3, (m, bot) => {
      ck('3 tâches faites', bot.stats.done === 3, 'faites=' + bot.stats.done);
      ck('abonnements / J’aime Instagram faits, rien d’autre', m.S.igFollowed.size + m.S.igLiked.size === 3, m.S.igFollowed.size + '/' + m.S.igLiked.size);
      ck('jamais « Le lien ne fonctionne pas »', m.count('BROKEN-LINK-CLICKED') === 0);
      ck('jamais « Vérifier » sans action Instagram', m.count('VERIFY-WITHOUT-ACTION') === 0);
    }],
    ['menu « Gagner » puis actualisation « Mes tâches » › « Tâches »', { nav: true, startView: 'dash', emptyUntilRefresh: true }, 2, (m, bot) => {
      ck('2 tâches faites', bot.stats.done === 2, 'faites=' + bot.stats.done);
      ck('menu « Gagner » et « Mes tâches » utilisés, jamais « Travailler / TÂCHE »', m.count('nav-tasks') >= 1 && m.count('nav-history') >= 1 && m.count('refreshed') >= 1 && m.count('TOP-TRAVAILLER-CLICKED') === 0);
    }]
  ]) {
    const m = await startMocks(mockOpt); const { E, win, log } = makeElectron(browser);
    const mgr = new EmbeddedManager({ electron: E, getWindow: () => win, prUrl: m.prUrl, igUrl: m.igUrl });
    await mgr.launch(); await Promise.all(log.views.map(v => v.ready)); await wait(500); await mgr.attach();
    mgr.layout({ x: 400, y: 100, width: 1100, height: 650 }, true); await wait(300);
    const a = new ChromeAdapter(mgr, { scale: 10, cursor: true, rnd: () => 0.5, ui: { show: t => {} } });
    const bot = new Bot(a, { prUrl: m.prUrl, prHost: m.prHost, igHost: m.igHost, speed: 1, rnd: () => 0.5, maxTasks: max });
    const guard = setTimeout(() => bot.stop('délai du test dépassé'), 120000);
    await bot.run(); clearTimeout(guard);
    console.log('\n■ Navigateur intégré — ' + label + ' → faites=' + bot.stats.done + ' erreurs=' + bot.stats.errors);
    ck('aucune erreur du robot', bot.stats.errors === 0, 'erreurs=' + bot.stats.errors);
    ck('vrais clics souris envoyés par le débogueur', a.clicksLog.length >= 10, 'clics=' + a.clicksLog.length);
    ck('aucune vue en trop à la fin', win.children.length === 2, 'vues=' + win.children.length);
    check(m, bot);
    await mgr.quitBrowser(); m.close();
  }

  await browser.close();
  console.log('\nNavigateur intégré (faux Electron + vrai Chromium) : ' + pass + ' vérifications, ' + fail + ' échec(s)');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
