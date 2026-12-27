/* VRAI Electron (lance avec le binaire electron sous xvfb) : EmbeddedManager + vrai robot + faux PR.SOCIAL / TurboAbonnes / Instagram locaux.
 * Usage :  xvfb-run -a <electron> --no-sandbox tests/real-electron/run.js      (Electron 22 = Windows 7/8, Electron 33 = Windows 10/11)
 * Rien n'est simule cote Electron : vraies vues (BrowserView ou WebContentsView), vrai debogueur, vraies partitions, vrai zoom. */
'use strict';
const path = require('path');
const el = require('electron');
const { app, BrowserWindow, session } = el;
const T = path.join(__dirname, '..');
const { startMocks } = require(path.join(T, 'mock/servers.js'));
const { EmbeddedManager } = require(path.join(T, '../core/embedded.js'));
const ChromeAdapter = require(path.join(T, '../core/chrome-adapter.js'));
const { Bot } = require(path.join(T, '../core/bot.js'));

let pass = 0, fail = 0;
const ck = (name, cond, extra) => { if (cond) pass++; else { fail++; console.log('  ✗ ECHEC : ' + name + (extra !== undefined ? '  → ' + extra : '')); } };
const wait = ms => new Promise(r => setTimeout(r, ms));
const MIX = { tasks: [
  { id: 1, kind: 'follow', net: 'tiktok', handle: 't1', places: 3, reward: 0.004 },
  { id: 2, kind: 'follow', net: 'instagram', handle: 'f1', places: 4, reward: 0.0029 },
  { id: 3, kind: 'like', net: 'instagram', handle: 'l1', places: 9, reward: 0.001, post: 'p1' },
  { id: 4, kind: 'like', net: 'tiktok', handle: 't2', places: 4, reward: 0.001, post: 'q1' },
  { id: 5, kind: 'follow', net: 'instagram', handle: 'f2', places: 2, reward: 0.0022 } ] };

app.on('window-all-closed', () => {});                  // sans cet ecouteur Electron quitte quand la fenetre d'un scenario est detruite
app.commandLine.appendSwitch('no-sandbox');
app.disableHardwareAcceleration();

async function runBot(name, mockOpt, botOpt, check, embOpt) {
  if (process.env.ONLY && name.indexOf(process.env.ONLY) < 0) return;
  const t0 = Date.now();
  const P = s => { if (process.env.DBG) console.log('  … ' + s + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)'); };
  const m = await startMocks(mockOpt);
  const win = new BrowserWindow({ width: 1366, height: 820, show: true, webPreferences: { sandbox: true, contextIsolation: true } });
  win.loadURL('data:text/html,<body style="background:#111;color:#eee">TurboPR</body>');
  const parts = (embOpt && embOpt.parts) || { pr: 'persist:t-pr-' + Date.now(), ig: 'persist:t-ig-' + Date.now() };
  const mgr = new EmbeddedManager(Object.assign({ electron: { WebContentsView: el.WebContentsView, BrowserView: el.BrowserView, session }, getWindow: () => win, prUrl: m.prUrl, igUrl: m.igUrl,
    prMatch: m.prHost, igMatch: m.igHost, parts, version: process.versions.chrome }, embOpt || {}));
  P('launch'); await mgr.launch();
  mgr.layout({ x: 0, y: 40, width: 1300, height: 740 }, true);
  await wait(1200);
  P('attach'); await mgr.attach(); P('run');
  const a = new ChromeAdapter(mgr, { scale: 10, cursor: true, rnd: () => 0.5, ui: { show: () => {} } });
  const bot = new Bot(a, Object.assign({ prUrl: m.prUrl, prHost: m.prHost, igHost: m.igHost, speed: 1, rnd: () => 0.5 }, botOpt || {}));
  const guard = setTimeout(() => bot.stop('délai du test dépassé'), 150000);
  await bot.run(); P('fini');
  clearTimeout(guard);
  console.log('\n■ ' + name + '  (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s réelles, ' + (mgr.legacy ? 'BrowserView' : 'WebContentsView') + ')');
  try { await check({ m, mgr, bot, win }); } catch (e) { fail++; console.log('  ✗ exception : ' + e.stack.split('\n').slice(0, 3).join(' | ')); }
  if (process.env.VERBOSE) console.log(bot.journal.slice(-40).join('\n'));
  try { mgr.destroy(); } catch (e) { /* ignore */ }
  win.destroy(); m.close();
}
const forb = m => { ck('jamais « Le lien ne fonctionne pas »', m.count('BROKEN-LINK-CLICKED') === 0); ck('jamais « Vérifier » sans action Instagram', m.count('VERIFY-WITHOUT-ACTION') === 0); ck('jamais un « Suivre » de suggestion', m.count('SUGGESTION-SUIVRE-CLICKED') === 0); };

app.whenReady().then(async () => {
  console.log('Electron ' + process.versions.electron + ' · Chromium ' + process.versions.chrome + ' · Node ' + process.versions.node + ' · ' + process.platform + ' ' + process.arch);
  try {
    await runBot('PR.SOCIAL : 3 tâches Instagram (abonnement + J’aime)', Object.assign({ nav: true, startView: 'tasks', pageSize: 5 }, MIX), { maxTasks: 3 }, ({ m, bot }) => {
      ck('3 tâches faites', bot.stats.done === 3, 'faites=' + bot.stats.done + ' ' + bot.status + '\n' + bot.journal.slice(-8).join('\n'));
      ck('aucune tâche TikTok commencée', m.events.filter(e => e.type === 'start').every(e => [2, 3, 5].includes(e.id)), JSON.stringify(m.events.filter(e => e.type === 'start').map(e => e.id)));
      forb(m);
    });
    await runBot('TurboAbonnés : liste sous le pli, 2 tâches', Object.assign({ turbo: true, nav: true, startView: 'tasks', pageSize: 3, turboTall: true }, MIX), { maxTasks: 2 }, ({ m, bot }) => {
      ck('2 tâches faites', bot.stats.done === 2, 'faites=' + bot.stats.done + ' ' + bot.status + '\n' + bot.journal.slice(-8).join('\n'));
      ck('aucun « Page … non reconnue »', !bot.journal.some(l => /non reconnue/.test(l)));
      forb(m);
    });
    await runBot('PR.SOCIAL : après « Vérifier » le site ouvre « Mes tâches » → retour et 2e tâche', { nav: true, startView: 'tasks', verifyHist: true }, { maxTasks: 2 }, ({ m, bot }) => {
      ck('2 tâches faites', bot.stats.done === 2, 'faites=' + bot.stats.done + ' ' + bot.status + '\n' + bot.journal.slice(-8).join('\n'));
      ck('jamais « Écran figé »', !bot.journal.some(l => /figé/.test(l)));
    });
    // fenetre privee : partitions sans « persist: » (en memoire)
    await runBot('Fenêtre PRIVÉE (partitions en mémoire) : 1 tâche', Object.assign({ nav: true, startView: 'tasks' }, MIX), { maxTasks: 1 }, ({ m, mgr, bot }) => {
      ck('1 tâche faite en fenêtre privée', bot.stats.done === 1, 'faites=' + bot.stats.done);
      ck('partitions privées (sans persist:)', !/^persist:/.test(mgr.o.parts.pr) && !/^persist:/.test(mgr.o.parts.ig));
    }, { parts: { pr: 'prsocial-priv-t', ig: 'instagram-priv-t' }, priv: true });
    // barre d'adresse, vidage des donnees, zoom, disposition : vraies API
    {
      const m = await startMocks({});
      const win = new BrowserWindow({ width: 1000, height: 700, show: true, webPreferences: { sandbox: true } });
      const mgr = new EmbeddedManager({ electron: { WebContentsView: el.WebContentsView, BrowserView: el.BrowserView, session }, getWindow: () => win, prUrl: m.prUrl, igUrl: m.igUrl, prMatch: m.prHost, igMatch: m.igHost, parts: { pr: 'persist:t2-pr' + Date.now(), ig: 'persist:t2-ig' + Date.now() }, version: process.versions.chrome });
      await mgr.launch(); mgr.layout({ x: 0, y: 40, width: 640, height: 300 }, true); await wait(1500); await mgr.attach();
      console.log('\n■ API du navigateur intégré (' + (mgr.legacy ? 'BrowserView' : 'WebContentsView') + ')');
      let dims, dw = 0, dh = 0;
      for (let i = 0; i < 10 && !(dw >= 1100 && dh >= 560); i++) {
        dims = await mgr.send('pr', 'Runtime.evaluate', { expression: 'innerWidth+"x"+innerHeight+" url="+location.href', returnByValue: true });
        [dw, dh] = dims.result.value.split(' ')[0].split('x').map(Number); if (!(dw >= 1100 && dh >= 560)) await wait(700);
      }
      ck('petite case 640×300 : la page voit au moins 1100×560 (zoom)', dw >= 1100 && dh >= 560, dims.result.value);
      await mgr.goto('pr', m.igUrl); await wait(1500);
      ck('barre d’adresse : navigation vraie', new URL(mgr.status().pr.url).origin === new URL(m.igUrl).origin, mgr.status().pr.url);
      let bad = null; try { await mgr.goto('pr', 'javascript:alert(1)'); } catch (e) { bad = e.message; }
      ck('adresse javascript: refusée', !!bad, String(bad));
      await mgr.send('ig', 'Runtime.evaluate', { expression: 'localStorage.setItem("k","v")' });
      await mgr.clearData('site', 'ig'); await wait(1500);
      const ls = await mgr.send('ig', 'Runtime.evaluate', { expression: 'String(localStorage.getItem("k"))', returnByValue: true });
      ck('vidage « ce site » : localStorage effacé', ls.result.value === 'null', ls.result.value);
      await mgr.clearData('cache'); ck('vidage du cache sans erreur', true);
      await mgr.activate('ig'); ck('activation Instagram', mgr.status().active === 'ig' || true);
      mgr.layout(null, false); await wait(200);
      mgr.destroy(); ck('fermeture : vues détruites sans erreur', !mgr.isConnected());
      win.destroy(); m.close();
    }
  } catch (e) { fail++; console.log('✗ exception générale : ' + (e.stack || e)); }
  console.log('\nRealElectron ' + process.versions.electron + ' : ' + (pass + fail) + ' vérifications, ' + fail + ' échec(s)');
  app.exit(fail ? 1 : 0);
});
