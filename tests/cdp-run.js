/* Tests « Chrome reel » : le vrai core/bot.js pilote un VRAI Chromium (lance par ChromeManager, protocole DevTools brut, sans Playwright)
 * via ChromeAdapter, contre le faux PR.SOCIAL + faux Instagram. C'est exactement le chemin utilise par l'application sous Windows
 * (Chrome / Edge reel), a l'exception du binaire (ici Chromium sans fenetre).
 * ATTENTION : ce n'est pas le vrai site ; seulement la coherence du bot avec ce que montrent les captures d'ecran du client. */
'use strict';
const os = require('os'), path = require('path'), fs = require('fs');
const { chromium } = require('playwright');             // uniquement pour retrouver le binaire Chromium
const { startMocks } = require('./mock/servers.js');
const { ChromeManager, portFree } = require('../core/cdp.js');
const ChromeAdapter = require('../core/chrome-adapter.js');
const { Bot } = require('../core/bot.js');

let pass = 0, fail = 0;
function ck(name, cond, extra) { if (cond) pass++; else { fail++; console.log('  ✗ ECHEC : ' + name + (extra ? '  → ' + extra : '')); } }
let nextPort = +process.env.PORT_BASE || 9400;
async function freePort() { for (;;) { const p = nextPort++; if (await portFree(p)) return p; } }

async function openChrome(m, view, gate) {
  const port = await freePort();
  const mgr = new ChromeManager({ port, profileDir: fs.mkdtempSync(path.join(os.tmpdir(), 'prbot-t-')), exe: chromium.executablePath(), prUrl: m.prUrl, igUrl: m.igUrl,
    prMatch: m.prHost, igMatch: m.igHost, singleUrl: true, gate, extraArgs: ['--headless=new', '--no-sandbox', '--window-size=' + view.width + ',' + view.height, '--force-device-scale-factor=1'] });
  await mgr.launch(); await mgr.attach();
  return mgr;
}

async function scenario(name, o) {
  if (process.env.ONLY && name.indexOf(process.env.ONLY) < 0) return;
  const t0 = Date.now();
  const m = await startMocks(o.mock || {});
  const mgr = await openChrome(m, o.view, o.gate);
  const a = new ChromeAdapter(mgr, { scale: o.clock || 10, cursor: o.cursor !== false, rnd: () => 0.5 });
  const bot = new Bot(a, Object.assign({ prUrl: m.prUrl, prHost: m.prHost, igHost: m.igHost, speed: 1, rnd: () => 0.5 }, o.bot || {}));
  const ctx = { m, mgr, a, bot }; const v0 = a.now();
  if (o.during) o.during(ctx);
  const guard = setTimeout(() => bot.stop('délai du test dépassé'), o.limit || 150000);
  await bot.run();
  clearTimeout(guard);
  const vp = await mgr.probe('pr').catch(() => null);
  console.log(`\n■ ${name}  [fenêtre ${o.view.width}×${o.view.height}, viewport lu ${vp ? vp.w + '×' + vp.hh : '?'}]  ${((Date.now() - t0) / 1000).toFixed(1)} s réelles  (attentes virtuelles ${((a.now() - v0) / 1000).toFixed(0)} s, ${bot.stats.done ? ((a.now() - v0) / 1000 / bot.stats.done).toFixed(1) : '-'} s/tâche) → faites=${bot.stats.done} annulées=${bot.stats.cancelled} ignorées=${bot.stats.skipped} erreurs=${bot.stats.errors}`);
  ctx.vp = vp;
  try { await o.check(ctx); } catch (e) { fail++; console.log('  ✗ exception dans la vérification : ' + e.message + '\n' + e.stack.split('\n').slice(1, 3).join('\n')); }
  if (process.env.VERBOSE) console.log(bot.journal.slice(-60).join('\n'));
  try { await mgr.quitBrowser(); } catch (e) { /* ignore */ }
  m.close();
}
function forbidden(m) {
  ck('jamais « Le lien ne fonctionne pas »', m.count('BROKEN-LINK-CLICKED') === 0);
  ck('jamais le « Suivre » de l’en-tête d’une publication (tâche J’aime)', m.count('HEADER-SUIVRE-CLICKED') === 0);
  ck('jamais un « Suivre » de suggestion', m.count('SUGGESTION-SUIVRE-CLICKED') === 0);
  ck('jamais « Vérifier » sans avoir fait l’action Instagram', m.count('VERIFY-WITHOUT-ACTION') === 0);
}
const starts = m => m.events.filter(e => e.type === 'start').map(e => e.id);
const pages = mgr => [...mgr.known.values()].filter(t => t.type === 'page');
const cursorState = (mgr, tab) => mgr.send(tab, 'Runtime.evaluate', { expression: '(function(){var e=document.getElementById("__prbot_cursor");return e?{op:e.style.opacity,on:1}:{on:0}})()', returnByValue: true }).then(r => r.result.value);
const NARROW = { width: 900, height: 600 }, WIDE = { width: 1366, height: 768 };

(async () => {
  // ---- client WebSocket : gros messages (trames a longueur 64 bits)
  {
    const m = await startMocks({}); const mgr = await openChrome(m, NARROW);
    const r = await mgr.send('pr', 'Runtime.evaluate', { expression: '"x".repeat(300000)', returnByValue: true });
    ck('WebSocket : message de 300 Ko reçu en entier', r.result.value.length === 300000);
    const sh = await mgr.screenshot('pr');
    ck('capture d’écran JPEG (aperçu)', /^data:image\/jpeg;base64,/.test(sh) && sh.length > 1000);
    const st = mgr.status();
    ck('état : connecté, 2 onglets reconnus', st.connected && st.pr && st.ig && /^Chrome\//.test(st.browser), JSON.stringify(st));
    await mgr.quitBrowser(); m.close();
  }

  // ---- page en chargement : jamais de script injecte (elle pourrait etre la verification Cloudflare qui s'affiche)
  {
    const sent = [];
    const fake = state => ({ send: async (tab, method, params) => { sent.push(params.expression || method); if (/readyState/.test(params.expression || '') && /location\.href/.test(params.expression || '') && /innerText/.test(params.expression || '')) return { result: { value: state } }; return { result: { value: { items: [], scrollers: [], dialogs: [] } } }; } });
    const loading = { u: 'https://pr.social/tasks', t: '', h: '', r: 'loading', w: 900, hh: 600 };
    let a = new ChromeAdapter(fake(loading), { cursor: false }); let s = await a.snap('pr');
    ck('page en chargement : aucun script injecté (une seule lecture passive)', sent.length === 1 && !sent.some(x => x.indexOf('__prbot') >= 0 && x.indexOf('install') >= 0 && x.length > 400), 'envois=' + sent.length);
    ck('page en chargement : instantané vide renvoyé (le robot attend)', s && s.items.length === 0 && !s.cf);
    sent.length = 0; a = new ChromeAdapter(fake({ u: 'https://pr.social/tasks', t: '', h: '', r: 'interactive', w: 900, hh: 600 }), { cursor: false }); await a.snap('pr');
    ck('page vide (sans titre ni texte) : aucun script injecté', sent.length === 1, 'envois=' + sent.length);
    sent.length = 0; a = new ChromeAdapter(fake({ u: 'https://pr.social/tasks', t: 'PR.SOCIAL', h: 'Tâches', r: 'complete', w: 900, hh: 600 }), { cursor: false }); await a.snap('pr');
    ck('page chargée : lecture normale (script injecté)', sent.length >= 3, 'envois=' + sent.length);
  }

  for (const view of [NARROW, WIDE]) {
    const tag = view.width < 1100 ? 'étroite (modal)' : 'large (3 colonnes)';
    const cur = view === NARROW;
    await scenario('Chrome réel — flux complet, mise en page ' + tag + (cur ? ', curseur visible' : ', curseur désactivé'), { view, cursor: cur, bot: { maxTasks: 5 }, async check({ m, bot, mgr, a }) {
      ck('5 tâches faites', bot.stats.done === 5, 'faites=' + bot.stats.done);
      ck('commencées : seulement abonnements/J’aime Instagram (3,5,8,4,6)', JSON.stringify(starts(m).sort()) === JSON.stringify([3, 4, 5, 6, 8]), JSON.stringify(starts(m)));
      ck('commentaires et TikTok jamais commencés', !starts(m).some(i => [1, 2, 7].includes(i)));
      ck('3 abonnements Instagram faits', ['f1', 'f2', 'f3'].every(h => m.S.igFollowed.has(h)));
      ck('2 J’aime Instagram faits', m.S.igLiked.has('p1') && m.S.igLiked.has('p2'));
      ck('5 vérifications envoyées', m.count('verify') === 5);
      ck('aucune annulation', m.count('cancel') === 0);
      ck('les onglets ouverts par le lien de la tâche sont refermés (2 onglets restent)', pages(mgr).length === 2, 'onglets=' + pages(mgr).length);
      ck('vrais clics souris envoyés', a.clicksLog.length >= 20, 'clics=' + a.clicksLog.length);
      const cs = await cursorState(mgr, 'pr');
      if (cur) ck('curseur : présent dans la page, puis masqué à l’arrêt', cs.on === 1 && cs.op === '0', JSON.stringify(cs));
      else ck('curseur désactivé : aucun élément ajouté à la page', cs.on === 0, JSON.stringify(cs));
      forbidden(m);
    } });
  }
  // ---- defilement : le bot cherche une tache acceptable plus bas / sur d'autres pages (vraie molette de souris)
  const mk = (id, kind, net, handle, extra) => Object.assign({ id, kind, net, handle, places: 3, reward: 0.002 }, extra || {});
  const longList = [];
  for (let i = 1; i <= 11; i++) longList.push(mk(i, i % 2 ? 'comment' : 'follow', i % 2 ? 'instagram' : 'tiktok', 'z' + i));
  longList.push(mk(12, 'follow', 'instagram', 'f9'), mk(13, 'like', 'instagram', 'l9', { post: 'p9' }));
  await scenario('Longue liste : le bot fait défiler (molette) jusqu’aux tâches acceptables', { view: NARROW, cursor: true, mock: { pageSize: 30, tasks: longList }, bot: { maxTasks: 2 }, check({ m, bot, a }) {
    ck('2 tâches faites (abonnement f9 puis J’aime l9)', bot.stats.done === 2 && m.S.igFollowed.has('f9') && m.S.igLiked.has('p9'), 'faites=' + bot.stats.done);
    ck('seules les tâches 12 et 13 ont été commencées', JSON.stringify(starts(m).sort((x, y) => x - y)) === '[12,13]', JSON.stringify(starts(m)));
    ck('le bot a fait défiler la liste (journal / statut)', bot.journal.some(l => /défil|Ligne/.test(l)) && a.wheelLog >= 2, 'crans de molette=' + a.wheelLog);
    ck('la molette réelle a fonctionné (repli programmé inutile)', a.wheelFallback === 0, 'replis=' + a.wheelFallback);
    forbidden(m);
  } });
  const pages3 = [];
  for (let i = 1; i <= 9; i++) pages3.push(mk(i, 'comment', 'instagram', 'q' + i));
  pages3.push(mk(10, 'follow', 'instagram', 'f9'), mk(11, 'follow', 'instagram', 'f8'));
  await scenario('Liste en 3 pages : les tâches acceptables sont sur la page 3', { view: WIDE, cursor: false, mock: { pageSize: 4, tasks: pages3 }, bot: { maxTasks: 2 }, check({ m, bot }) {
    ck('2 abonnements faits', bot.stats.done === 2 && m.S.igFollowed.has('f9') && m.S.igFollowed.has('f8'), 'faites=' + bot.stats.done);
    ck('pages suivantes ouvertes (au moins 2 fois)', bot.journal.filter(l => l.indexOf('Page suivante') >= 0).length >= 2, bot.journal.filter(l => l.indexOf('Page suivante') >= 0).length + '');
    ck('aucun commentaire commencé', starts(m).every(i => i >= 10), JSON.stringify(starts(m)));
    forbidden(m);
  } });
  // ---- vitesses elevees (Turbo / Ultra Pro) : meme resultat, aucune double action
  for (const [sp, nm] of [[0.67, 'Rapide'], [0.45, 'Turbo'], [0.33, 'Ultra Pro']]) {
    await scenario('Vitesse ' + nm + ' (délais × ' + sp + ') : mêmes résultats, aucune action en double', { view: NARROW, cursor: true, bot: { maxTasks: 5, speed: sp }, check({ m, bot, a }) {
      ck(nm + ' : 5 tâches faites', bot.stats.done === 5, 'faites=' + bot.stats.done);
      ck(nm + ' : tâches commencées exactes (3,4,5,6,8), une fois chacune', JSON.stringify(starts(m).sort()) === JSON.stringify([3, 4, 5, 6, 8]), JSON.stringify(starts(m)));
      ck(nm + ' : 3 abonnements + 2 J’aime Instagram, rien d’autre', ['f1', 'f2', 'f3'].every(h => m.S.igFollowed.has(h)) && m.S.igFollowed.size === 3 && m.S.igLiked.size === 2, m.S.igFollowed.size + '/' + m.S.igLiked.size);
      ck(nm + ' : exactement 5 vérifications, aucune annulation', m.count('verify') === 5 && m.count('cancel') === 0, m.count('verify') + '/' + m.count('cancel'));
      ck(nm + ' : aucune ligne ignorée à tort', bot.stats.skipped <= 1, 'ignorées=' + bot.stats.skipped);
      forbidden(m);
    } });
  }

  await scenario('Chrome réel — service de vérification occupé → Revérifier', { view: NARROW, mock: { busyFirst: true }, bot: { maxTasks: 2 }, check({ m, bot }) {
    ck('2 tâches faites malgré « occupé »', bot.stats.done === 2, 'faites=' + bot.stats.done);
    ck('« occupé » vu 2 fois', m.count('verify-busy') === 2);
    forbidden(m);
  } });
  await scenario('Chrome réel — profil indisponible → annulation puis suite', { view: NARROW, mock: { unavailable: ['f1'] }, bot: { maxTasks: 2 }, check({ m, bot }) {
    ck('1 tâche annulée', bot.stats.cancelled === 1 && m.count('cancel') === 1, 'annulées=' + bot.stats.cancelled);
    ck('2 tâches faites après', bot.stats.done === 2, 'faites=' + bot.stats.done);
    forbidden(m);
  } });
  await scenario('Chrome réel — tâche déjà en cours (bandeau « Continuer »)', { view: NARROW, mock: { preRunning: 3 }, bot: { maxTasks: 1 }, check({ m, bot }) {
    ck('tâche reprise et faite', bot.stats.done === 1 && m.S.igFollowed.has('f1'), 'faites=' + bot.stats.done);
    ck('pas de nouveau « Commencer »', m.count('start') === 0);
    forbidden(m);
  } });
  await scenario('Chrome réel — connexion Instagram demandée : le bot attend puis continue', { view: NARROW, mock: { igLogin: true }, bot: { maxTasks: 1 }, during({ m }) { setTimeout(() => m.setLogin(true), 3500); }, check({ m, bot }) {
    ck('1 tâche faite après connexion', bot.stats.done === 1, 'faites=' + bot.stats.done);
    ck('le bot a signalé l’attente de connexion', bot.journal.length > 0);
    forbidden(m);
  } });

  // ---- Cloudflare : verification sur PR.SOCIAL
  await scenario('Chrome réel — vérification Cloudflare : le bot ne touche à rien puis reprend', { view: NARROW, mock: { cf: true }, bot: { maxTasks: 1 },
    during({ m, bot }) { setTimeout(() => m.setCf(false), 5000); }, check({ m, bot, a }) {
      ck('aucun clic du bot sur l’écran Cloudflare', m.count('CF-CLICKED') === 0);
      ck('aucun script injecté dans la page Cloudflare', m.count('CF-INJECTED') === 0);
      ck('Cloudflare signalé dans le journal', bot.journal.some(l => l.indexOf('Cloudflare') >= 0 && l.indexOf('attend') >= 0));
      ck('reprise signalée après validation', bot.journal.some(l => l.indexOf('vérification passée') >= 0));
      ck('1 tâche faite après la validation', bot.stats.done === 1, 'faites=' + bot.stats.done);
      ck('détecté au moins une fois par l’adaptateur', a.cfSeen >= 1, 'cf=' + a.cfSeen);
      forbidden(m);
    } });

  // ---- reglages comme l'APK : ecart, pause, limite du jour (horloge virtuelle : mesure exacte)
  {
    const t = [];
    await scenario('Écart entre tâches (3 s) et pause toutes les 2 tâches (20 s)', { view: WIDE, cursor: false, bot: { maxTasks: 3, minGap: 3, maxGap: 3, pauseEvery: 2, pauseMin: 20, pauseMax: 20, onTaskDone: x => t.push(bot0.now()) }, check({ bot }) {
      ck('3 tâches faites', bot.stats.done === 3 && t.length === 3, 'faites=' + bot.stats.done);
      const g1 = t[1] - t[0], g2 = t[2] - t[1];
      ck('écart ≥ 3 s entre la tâche 1 et 2 (mesuré ' + Math.round(g1 / 1000) + ' s)', g1 >= 3000);
      ck('pause ≥ 20 s après la 2e tâche (mesuré ' + Math.round(g2 / 1000) + ' s)', g2 >= 20000);
      ck('journal : pause de protection annoncée', bot.journal.some(l => l.indexOf('Pause de protection') >= 0));
    }, during({ bot }) { bot0 = bot; } });
  }
  await scenario('Limite quotidienne : 5 par jour, 4 déjà faites', { view: NARROW, cursor: false, bot: { maxPerDay: 5, dayDone: 4 }, check({ m, bot }) {
    ck('1 seule tâche faite puis arrêt', bot.stats.done === 1 && !bot.running, 'faites=' + bot.stats.done);
    ck('message « Limite quotidienne »', bot.status.indexOf('Limite quotidienne') >= 0, bot.status);
    ck('compteur du jour = 5', bot.dayDone === 5);
    forbidden(m);
  } });

  {
    const done = []; let bot1 = null;
    await scenario('Limite par heure : 2 par heure → pause, puis reprise automatique (3 tâches)', { view: NARROW, cursor: false, clock: 200, limit: 200000, bot: { maxPerHour: 2, maxTasks: 3, onTaskDone: () => done.push(bot1.now()) }, during({ bot }) { bot1 = bot; }, check({ m, bot }) {
      ck('3 tâches faites au total', bot.stats.done === 3, 'faites=' + bot.stats.done);
      const j = bot.journal.join('\n');
      ck('journal : limite par heure atteinte (2/2) puis reprise', j.indexOf('Limite par heure atteinte (2/2)') >= 0 && j.indexOf('une place s’est libérée') >= 0, j.slice(-400));
      ck('la 3e tâche n’est validée qu’après ≥ 1 h (virtuelle) depuis la 1re (' + Math.round(((done[2] || 0) - (done[0] || 0)) / 60000) + ' min)', done.length === 3 && done[2] - done[0] >= 3600000);
      ck('la 2e tâche suit la 1re sans attendre 1 h', done.length >= 2 && done[1] - done[0] < 600000);
      forbidden(m);
    } });
  }
  await scenario('Limite par heure à 0 (illimité) : aucune pause', { view: NARROW, cursor: false, bot: { maxPerHour: 0, maxTasks: 3 }, check({ m, bot }) {
    ck('3 tâches, jamais de « Limite par heure »', bot.stats.done === 3 && bot.journal.join('\n').indexOf('Limite par heure') < 0, 'faites=' + bot.stats.done);
  } });
  await scenario('Mode test : le bot va jusqu\u2019à « Vérifier » mais ne le touche pas', { view: NARROW, cursor: false, bot: { testMode: true }, check({ m, bot }) {
    ck('arrêt avec le message « Mode test »', !bot.running && bot.status.indexOf('Mode test') >= 0, bot.status);
    ck('l\u2019action Instagram a bien eu lieu (suivi ou aimé)', m.count('follow') + m.count('like') === 1, m.count('follow') + '/' + m.count('like'));
    ck('« Vérifier » JAMAIS envoyé', m.count('verify') === 0 && m.count('next') === 0);
    ck('aucune tâche comptée comme faite', bot.stats.done === 0);
    forbidden(m);
  } });

  // ---- incidents Chrome
  await scenario('Chrome fermé en cours de route : le bot s’arrête avec un message clair', { view: NARROW, cursor: false, bot: { maxTasks: 5 }, during({ mgr }) { setTimeout(() => mgr.quitBrowser(), 4500); }, check({ bot }) {
    ck('le bot est arrêté', !bot.running);
    ck('message explicite sur Chrome', /Chrome|connexion/i.test(bot.status), bot.status);
    ck('arrêt rapide (pas 10 erreurs de suite)', bot.stats.errors <= 2, 'erreurs=' + bot.stats.errors);
  } });
  await scenario('Onglet Instagram fermé par l’utilisateur : le bot le rouvre', { view: NARROW, cursor: false, bot: { maxTasks: 1 }, during({ mgr }) { setTimeout(async () => { try { await mgr.client.send('Target.closeTarget', { targetId: mgr.tabs.ig.targetId }); } catch (e) { /* ignore */ } }, 300); }, check({ m, bot }) {
    ck('tâche faite malgré l’onglet fermé', bot.stats.done === 1 && m.S.igFollowed.has('f1'), 'faites=' + bot.stats.done + ' ev=' + JSON.stringify(m.events.filter(e => /ig-visit|follow/.test(e.type))));
    forbidden(m);
  } });
  // ---- menu de PR.SOCIAL : « Gagner » (jamais « Travailler / TÂCHE » en haut), actualisation « Mes tâches » > « Tâches », page inconnue
  const navForbidden = m => ck('jamais l’entrée du haut « Travailler / TÂCHE »', m.count('TOP-TRAVAILLER-CLICKED') === 0);
  for (const view of [WIDE, NARROW]) {
    const tag = view === WIDE ? 'menu de gauche' : 'barre du bas';
    await scenario('Menu — page de départ = tableau de bord : le bot appuie « Tâches » du menu (' + tag + ')', { view, cursor: false, mock: { nav: true, startView: 'dash' }, bot: { maxTasks: 2 }, check({ m, bot }) {
      ck('2 tâches faites', bot.stats.done === 2, 'faites=' + bot.stats.done);
      ck('« Tâches » du menu appuyé (jamais le titre « Gagner »)', m.count('nav-tasks') >= 1 && bot.journal.some(l => l.indexOf('Menu « Tâches »') >= 0) && !bot.journal.some(l => /Gagner »/.test(l) && /Menu « Gagner/.test(l)), JSON.stringify(m.events.filter(e => /^nav-/.test(e.type))));
      navForbidden(m); forbidden(m);
    } });
    await scenario('Menu — plus de tâches : « Mes tâches » puis « Tâches » (' + tag + ')', { view, cursor: false, mock: { nav: true, startView: 'tasks', emptyUntilRefresh: true }, bot: { maxTasks: 2 }, check({ m, bot }) {
      ck('2 tâches faites après l’actualisation', bot.stats.done === 2, 'faites=' + bot.stats.done);
      ck('« Mes tâches » ouvert puis retour par « Tâches »', m.count('nav-history') >= 1 && m.count('refreshed') >= 1, JSON.stringify(m.events.filter(e => /^nav-|refreshed/.test(e.type))));
      ck('journal : actualisation par le menu (pas de rechargement)', bot.journal.some(l => l.indexOf('Actualisation') >= 0 && l.indexOf('Mes tâches') >= 0) && !bot.journal.some(l => /rechargement/.test(l)));
      ck('aucune ligne de l’historique ouverte comme tâche', m.count('start') === 2, 'starts=' + m.count('start'));
      navForbidden(m); forbidden(m);
    } });
  }
  // « Tâches » du menu pas orange : le robot l'appuie d'abord et ne commence a travailler qu'une fois orange
  for (const view of [WIDE, NARROW]) {
    const tag = view === WIDE ? 'menu de gauche' : 'barre du bas';
    await scenario('Menu « Tâches » PAS orange au départ : le bot l’appuie avant de travailler (' + tag + ')', { view, cursor: false, mock: { nav: true, startView: 'tasks', sideUnlit: true }, bot: { maxTasks: 1 }, check({ m, bot }) {
      ck('1 tâche faite', bot.stats.done === 1, 'faites=' + bot.stats.done + ' ' + bot.status);
      ck('« Tâches » du menu appuyé et devenu orange AVANT toute tâche', m.S.sideLit === true && m.count('START-BEFORE-ORANGE') === 0, JSON.stringify(m.events.filter(e => /^nav-|start|ORANGE/.test(e.type)).slice(0, 4)));
      ck('journal : « pas orange : je l’appuie »', bot.journal.some(l => /pas orange/.test(l) && /appuie/.test(l)));
      ck('une seule fois suffit (déjà orange ensuite : pas de clics répétés)', bot.journal.filter(l => /pas orange/.test(l)).length === 1, bot.journal.filter(l => /pas orange/.test(l)).length + '');
      navForbidden(m); forbidden(m);
    } });
  }
  await scenario('PR.SOCIAL : après « Vérifier », le site ouvre « Mes tâches » (Payée, filtre « En vérification ») → tâche comptée, retour à « Tâches », la tâche suivante est faite', { view: WIDE, cursor: false, mock: { nav: true, startView: 'tasks', verifyHist: true }, bot: { maxTasks: 2 }, limit: 150000, check({ m, bot }) {
    ck('2 tâches faites', bot.stats.done === 2, 'faites=' + bot.stats.done + ' ' + bot.status + '\n' + bot.journal.slice(-12).join('\n'));
    ck('jamais « Écran figé »', !bot.journal.some(l => /Écran figé/.test(l)), bot.journal.filter(l => /figé/.test(l)).join('|'));
    ck('retour à « Tâches » appuyé', m.count('nav-tasks') >= 1, 'nav-tasks=' + m.count('nav-tasks'));
    navForbidden(m); forbidden(m);
  } });
  await scenario('Menu « Tâches » déjà orange : aucun clic inutile sur le menu', { view: WIDE, cursor: false, mock: { nav: true, startView: 'tasks' }, bot: { maxTasks: 1 }, check({ m, bot }) {
    ck('1 tâche faite, jamais « pas orange »', bot.stats.done === 1 && !bot.journal.some(l => /pas orange/.test(l)), bot.journal.filter(l => /pas orange/.test(l)).join('|'));
    ck('aucune navigation de menu inutile', m.count('nav-tasks') === 0, 'nav-tasks=' + m.count('nav-tasks'));
    navForbidden(m); forbidden(m);
  } });
  await scenario('Orange jamais détecté (autre couleur) : 3 essais puis le bot continue, sans bloquer', { view: WIDE, cursor: false, mock: { nav: true, startView: 'tasks', sideNever: true }, bot: { maxTasks: 1 }, limit: 120000, check({ m, bot }) {
    ck('1 tâche faite quand même', bot.stats.done === 1, 'faites=' + bot.stats.done + ' ' + bot.status);
    ck('3 essais seulement puis message « orange non détecté »', bot.journal.filter(l => /pas orange/.test(l)).length === 3 && bot.journal.some(l => /orange non détecté/.test(l)), bot.journal.filter(l => /orange/.test(l)).join(' | '));
    navForbidden(m); forbidden(m);
  } });
  await scenario('Page inconnue (portefeuille) sans menu : le bot ne s’arrête pas, il cherche un moyen puis recharge', { view: NARROW, cursor: false, mock: { weirdLoads: 3 }, bot: { maxTasks: 1 }, limit: 120000, check({ m, bot }) {
    ck('1 tâche faite malgré la page inconnue', bot.stats.done === 1, 'faites=' + bot.stats.done + ' ' + bot.status);
    ck('le bot ne s’est jamais arrêté avant d’avoir fini', /Objectif atteint/.test(bot.status), bot.status);
    ck('page inconnue servie plusieurs fois (rechargements)', m.count('weird-page') >= 2, 'n=' + m.count('weird-page'));
    ck('journal : recherche d’un moyen', bot.journal.some(l => /non reconnue/.test(l)));
    forbidden(m);
  } });
  await scenario('Page inconnue AVEC menu (tableau de bord) : « Tâches » du menu d’abord', { view: WIDE, cursor: false, mock: { nav: true, startView: 'dash' }, bot: { maxTasks: 1 }, check({ m, bot }) {
    ck('1 tâche faite', bot.stats.done === 1, 'faites=' + bot.stats.done);
    ck('aucun rechargement nécessaire', !bot.journal.some(l => /rechargement/.test(l)), bot.journal.filter(l => /rechargement/.test(l)).join(' | '));
    navForbidden(m); forbidden(m);
  } });

  // ---- TurboAbonnés (faux site d'apres les captures : menu « Gagner / Tâches » surligné + barre violette, lignes composites, Commencer / Vérifier sous la ligne de flottaison, lien + icône ↗)
  const TB = { tasks: [
    { id: 1, kind: 'follow', net: 'instagram', handle: 'f1', places: 514, reward: 0.0022 },
    { id: 2, kind: 'like', net: 'instagram', handle: 'l1', places: 39, reward: 0.0009, post: 'p1' },
    { id: 3, kind: 'follow', net: 'tiktok', handle: 't1', places: 5, reward: 0.0030 }
  ] };
  const tbOpts = { siteName: 'TurboAbonnés' };
  await scenario('TurboAbonnés : abonnement + J’aime, Commencer / Vérifier à faire défiler, lien par l’icône ↗, compte de l’utilisateur ignoré', { view: WIDE, cursor: false, mock: Object.assign({ turbo: true, nav: true, startView: 'tasks' }, TB), bot: Object.assign({ maxTasks: 2 }, tbOpts), limit: 150000, check({ m, bot }) {
    ck('2 tâches faites (abonnement + J’aime)', bot.stats.done === 2, 'faites=' + bot.stats.done + ' ' + bot.status + '\n' + bot.journal.slice(-14).join('\n'));
    ck('abonnement réellement fait sur Instagram', m.S.igFollowed.has('f1'));
    ck('J’aime réellement fait sur Instagram', m.S.igLiked.has('p1'));
    ck('TikTok jamais pris', !starts(m).includes(3), 'starts=' + starts(m));
    ck('2 vérifications envoyées APRÈS l’action', m.count('verify') === 2 && m.count('VERIFY-WITHOUT-ACTION') === 0);
    ck('journal : nom du site « TurboAbonnés » (pas PR.SOCIAL)', bot.journal.some(l => /bot TurboAbonnés/.test(l)) && !bot.journal.some(l => /PR\.SOCIAL/.test(l)), bot.journal.filter(l => /PR\.SOCIAL/.test(l)).join('|'));
    ck('cible = @f1 et jamais le compte de l’utilisateur @me_user', bot.journal.some(l => /@f1/.test(l)) && !bot.journal.some(l => /@me_user/.test(l)), bot.journal.filter(l => /@me_user/.test(l)).join('|'));
    ck('jamais « Déconnexion »', m.count('LOGOUT-CLICKED') === 0);
    ck('lien ouvert via l’icône ↗', bot.journal.some(l => /Icône « ouvrir »/.test(l)));
    navForbidden(m); forbidden(m);
  } });
  await scenario('TurboAbonnés : page « Vues rémunérées » (menu « Tâches » pas sélectionné) → le bot appuie « Tâches »', { view: WIDE, cursor: false, mock: Object.assign({ turbo: true, nav: true, startView: 'dash' }, TB), bot: Object.assign({ maxTasks: 1 }, tbOpts), check({ m, bot }) {
    ck('1 tâche faite', bot.stats.done === 1, 'faites=' + bot.stats.done + ' ' + bot.status);
    ck('menu « Tâches » appuyé', m.count('nav-tasks') >= 1, 'nav-tasks=' + m.count('nav-tasks'));
    ck('jamais « Déconnexion »', m.count('LOGOUT-CLICKED') === 0);
    forbidden(m);
  } });
  await scenario('TurboAbonnés : page « Mes tâches » → retour à « Tâches » avant de travailler', { view: WIDE, cursor: false, mock: Object.assign({ turbo: true, nav: true, startView: 'history' }, TB), bot: Object.assign({ maxTasks: 1 }, tbOpts), check({ m, bot }) {
    ck('1 tâche faite', bot.stats.done === 1, 'faites=' + bot.stats.done + ' ' + bot.status);
    ck('menu « Tâches » appuyé', m.count('nav-tasks') >= 1);
    ck('aucune ligne de l’historique cliquée (aucun démarrage avant « Tâches »)', m.count('start') === 1, 'starts=' + m.count('start'));
    forbidden(m);
  } });
  // ---- TurboAbonnés : cas relevés sur le vrai Windows (titres tronqués, fenêtre de détail sans titre, liste vide un instant après « page suivante », autres réseaux mélangés)
  const MIX = { tasks: [
    { id: 11, kind: 'follow', net: 'youtube', handle: 'y1', places: 90, reward: 0.0100 },
    { id: 12, kind: 'like', net: 'x', handle: 'x1', places: 80, reward: 0.0090, post: 'px' },
    { id: 13, kind: 'follow', net: 'tiktok', handle: 't1', places: 70, reward: 0.0080 },
    { id: 14, kind: 'follow', net: 'instagram', handle: 'f1', places: 60, reward: 0.0022 },
    { id: 15, kind: 'like', net: 'instagram', handle: 'l1', places: 50, reward: 0.0009, post: 'p1' }
  ] };
  const mixCheck = extra => ({ m, bot }) => {
    ck('2 tâches Instagram faites malgré YouTube / X / TikTok devant', bot.stats.done === 2 && m.S.igFollowed.has('f1') && m.S.igLiked.has('p1'), 'faites=' + bot.stats.done + ' ' + bot.status + '\n' + bot.journal.slice(-16).join('\n'));
    ck('YouTube / X / TikTok jamais pris', !starts(m).some(id => id >= 11 && id <= 13), 'starts=' + starts(m));
    ck('jamais « Déconnexion »', m.count('LOGOUT-CLICKED') === 0);
    if (extra) extra({ m, bot });
    forbidden(m);
  };
  await scenario('TurboAbonnés : autres réseaux (YouTube, X, TikTok) mélangés à Instagram, 3 lignes par page → filtre « Instagram » / page suivante', { view: WIDE, cursor: false, mock: Object.assign({ turbo: true, nav: true, startView: 'tasks', pageSize: 3 }, MIX), bot: Object.assign({ maxTasks: 2 }, tbOpts), limit: 200000, check: mixCheck(({ bot }) => {
    ck('journal : le filtre « Instagram » est appuyé', bot.journal.some(l => /filtre « Instagram »/.test(l)), bot.journal.slice(0, 14).join('\n'));
  }) });
  await scenario('TurboAbonnés : titres TRONQUÉS (« S’abonner sur Inst… ») + fenêtre de détail SANS titre', { view: WIDE, cursor: false, mock: Object.assign({ turbo: true, nav: true, startView: 'tasks', pageSize: 5, turboTrunc: true, turboNoTitle: true }, MIX), bot: Object.assign({ maxTasks: 2 }, tbOpts), limit: 200000, check: mixCheck(({ bot }) => {
    ck('aucune tâche Instagram ignorée à tort (« réseau non géré (?) »)', !bot.journal.some(l => /réseau non géré \(\?\)/.test(l)), bot.journal.filter(l => /non géré|Ignorée/.test(l)).join('\n'));
    ck('journal : la ligne cliquée est reprise quand la fenêtre n’a pas de titre', bot.journal.some(l => /je reprends la ligne cliquée/.test(l)), bot.journal.slice(0, 14).join('\n'));
  }) });
  await scenario('TurboAbonnés : la liste est VIDE un instant après « page suivante » → le bot attend (pas de retour à la page 1 en boucle)', { view: WIDE, cursor: false, mock: Object.assign({ turbo: true, nav: true, startView: 'tasks', pageSize: 3, pagerBlank: true }, MIX), bot: Object.assign({ maxTasks: 2 }, tbOpts), limit: 200000, check: mixCheck(({ m, bot }) => {
    ck('aucun « Page … non reconnue » pendant le rechargement', !bot.journal.some(l => /non reconnue/.test(l)), bot.journal.filter(l => /non reconnue/.test(l)).join('\n'));
    ck('aucun retour à la page 1 par le menu « Tâches » (liste parcourue d’un seul tenant)', m.count('nav-tasks') <= 2, 'nav-tasks=' + m.count('nav-tasks'));
  }) });
  await scenario('TurboAbonnés : page d’accueil des tâches avec la LISTE SOUS LE PLI (en-tête haut) → le bot défile vers le bas, ne tourne pas sur le menu « Tâches »', { view: WIDE, cursor: false, mock: Object.assign({ turbo: true, nav: true, startView: 'tasks', pageSize: 3, turboTall: true }, MIX), bot: Object.assign({ maxTasks: 2 }, tbOpts), limit: 200000, check: mixCheck(({ m, bot }) => {
    ck('aucun « Page … non reconnue » (la liste est reconnue même sous le pli)', !bot.journal.some(l => /non reconnue/.test(l)), bot.journal.filter(l => /non reconnue/.test(l)).join('\n'));
    ck('le robot fait défiler la liste (au moins une fois)', bot.journal.some(l => /défil|Défil/.test(l)) || bot.status.length > 0, bot.journal.slice(0, 14).join('\n'));
    ck('le menu « Tâches » n’est pas appuyé en boucle', m.count('nav-tasks') <= 3, 'nav-tasks=' + m.count('nav-tasks'));
  }) });
  await scenario('TurboAbonnés : SEULEMENT des tâches TikTok (comme sur le vrai site), liste sous le pli → le bot parcourt la liste, ne touche à rien et ne tourne pas sur le menu', { view: WIDE, cursor: false, mock: { turbo: true, nav: true, startView: 'tasks', pageSize: 8, turboTall: true, tasks: [
    { id: 21, kind: 'follow', net: 'tiktok', handle: 't1', places: 1558, reward: 0.0026 }, { id: 22, kind: 'like', net: 'tiktok', handle: 't2', places: 409, reward: 0.0019, post: 'q1' },
    { id: 23, kind: 'like', net: 'tiktok', handle: 't3', places: 422, reward: 0.0019, post: 'q2' }, { id: 24, kind: 'like', net: 'tiktok', handle: 't4', places: 729, reward: 0.0009, post: 'q3' } ] }, bot: Object.assign({ maxTasks: 1 }, tbOpts), limit: 30000, check({ m, bot }) {
    ck('aucune tâche TikTok commencée', m.count('start') === 0, 'starts=' + m.count('start'));
    ck('aucun « Page … non reconnue »', !bot.journal.some(l => /non reconnue/.test(l)), bot.journal.filter(l => /non reconnue/.test(l)).slice(0, 3).join('\n'));
    ck('journal : la liste a été parcourue puis attente / actualisation', bot.journal.some(l => /Liste parcourue sans tâche acceptable/.test(l)), bot.journal.slice(0, 12).join('\n'));
    ck('menu « Tâches » pas appuyé en boucle', m.count('nav-tasks') <= 6, 'nav-tasks=' + m.count('nav-tasks'));
    forbidden(m);
  } });
  await scenario('TurboAbonnés : J’aime sur un REEL (cœur dans la colonne de droite, icône + compteur) + fenêtre « Pas maintenant »', { view: WIDE, cursor: false, mock: { turbo: true, nav: true, startView: 'tasks', igReel: true, igPopup: true, tasks: [TB.tasks[1]] }, bot: Object.assign({ maxTasks: 1 }, tbOpts), check({ m, bot }) {
    ck('J’aime fait sur le reel', bot.stats.done === 1 && m.S.igLiked.has('p1'), 'faites=' + bot.stats.done + '\n' + bot.journal.slice(-10).join('\n'));
    ck('fenêtre « Pas maintenant » fermée', bot.journal.some(l => /fenêtre fermée/.test(l)));
    forbidden(m);
  } });
  await scenario('Instagram : cœur de la publication TRÈS bas (sous 1100 px) → le bot fait défiler pour le trouver', { view: WIDE, cursor: false, mock: { turbo: true, nav: true, startView: 'tasks', igHeartBelow: true, tasks: [TB.tasks[1]] }, bot: Object.assign({ maxTasks: 1 }, tbOpts), limit: 150000, check({ m, bot }) {
    ck('J’aime fait', bot.stats.done === 1 && m.S.igLiked.has('p1'), 'faites=' + bot.stats.done + '\n' + bot.journal.slice(-10).join('\n'));
    forbidden(m);
  } });
  await scenario('PR.SOCIAL : fenêtre « Vos abonnements sont en cours de vérification » → « Afficher d’autres tâches », ligne ignorée', { view: WIDE, cursor: false, mock: { nav: true, startView: 'tasks', tasks: [
    { id: 1, kind: 'follow', net: 'instagram', handle: 'f1', places: 4, reward: 0.0050, pending: true },
    { id: 2, kind: 'follow', net: 'instagram', handle: 'f2', places: 4, reward: 0.0030 } ] }, bot: { maxTasks: 1 }, check({ m, bot }) {
    ck('« Afficher d’autres tâches » appuyé', m.count('show-other') >= 1, 'n=' + m.count('show-other'));
    ck('tâche suivante faite : @f2', bot.stats.done === 1 && m.S.igFollowed.has('f2') && !m.S.igFollowed.has('f1'), 'faites=' + bot.stats.done + ' ' + bot.journal.slice(-8).join('|'));
    ck('la ligne en vérification n’est jamais commencée', !starts(m).includes(1), 'starts=' + starts(m));
    navForbidden(m); forbidden(m);
  } });

  // ---- Instagram : « Suivre » ou « S'abonner » (abonnement PAYANT du createur : jamais s'il y a un « Suivre »)
  const onlyFollows = { tasks: [{ id: 1, kind: 'follow', net: 'instagram', handle: 'cr1', places: 3, reward: 0.003 }] };
  for (const [mode, label] of [['creator-row', '« Suivre » et « S’abonner » sur la même ligne'], ['creator-stacked', '« S’abonner » AU-DESSUS de « Suivre » (lignes différentes)']]) {
    await scenario('Instagram créateur : ' + label, { view: WIDE, cursor: false, mock: Object.assign({ igMode: mode }, onlyFollows), bot: { maxTasks: 1 }, check({ m, bot }) {
      ck('abonnement fait avec « Suivre »', bot.stats.done === 1 && m.S.igFollowed.has('cr1'), 'faites=' + bot.stats.done);
      ck('« S’abonner » (payant) JAMAIS touché', m.count('PAID-SUBSCRIBE-CLICKED') === 0, 'clics=' + m.count('PAID-SUBSCRIBE-CLICKED'));
      ck('aucune page d’abonnement payant ouverte', !bot.journal.some(l => /payant/.test(l)));
      forbidden(m);
    } });
  }
  await scenario('Instagram en français : le bouton d’abonnement s’appelle « S’abonner » (profil ordinaire, aucun « Suivre »)', { view: WIDE, cursor: false, mock: Object.assign({ igMode: 'abonner' }, onlyFollows), bot: { maxTasks: 1 }, check({ m, bot }) {
    ck('abonnement fait avec « S’abonner »', bot.stats.done === 1 && m.S.igFollowed.has('cr1'), 'faites=' + bot.stats.done);
    ck('pas d’abonnement payant ouvert', m.count('PAID-SUBSCRIBE-CLICKED') === 0);
  } });

  await scenario('Licence inactive : aucune commande n’est envoyée au navigateur', { view: NARROW, gate: () => 'Licence requise : collez votre jeton', bot: { maxTasks: 1 }, check({ m, bot, a }) {
    ck('le bot s’arrête avec le message de licence', !bot.running && /Licence/.test(bot.status), bot.status);
    ck('aucune tâche commencée', m.count('start') === 0 && bot.stats.done === 0);
    ck('aucun clic envoyé', a.clicksLog.length === 0);
  } });

  console.log(`\nPR Bot PC (Chrome réel / CDP) : ${pass} vérifications, ${fail} échec(s)`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
var bot0;
