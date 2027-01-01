/* Tests de bout en bout : le vrai core/bot.js pilote de faux PR.SOCIAL + Instagram (Chromium / Playwright), en mise en page ETROITE et LARGE.
 * Ce n'est PAS le vrai site : seulement la coherence du bot avec ce que montrent les captures d'ecran du client. */
'use strict';
const { chromium } = require('playwright');
const { startMocks } = require('./mock/servers.js');
const { PWAdapter } = require('./adapter-pw.js');
const { Bot } = require('../core/bot.js');

let pass = 0, fail = 0;
function ck(name, cond, extra) { if (cond) pass++; else { fail++; console.log('  ✗ ECHEC : ' + name + (extra ? '  → ' + extra : '')); } }

async function scenario(browser, name, o) {
  if (process.env.ONLY && name.indexOf(process.env.ONLY) < 0) return;
  const t0 = Date.now();
  const m = await startMocks(o.mock || {});
  const ctx = await browser.newContext({ viewport: o.view });
  await ctx.addInitScript(() => { window.__opened = []; window.open = function (u) { window.__opened.push(String(u)); return null; }; });
  const pr = await ctx.newPage(), ig = await ctx.newPage(), tt = await ctx.newPage();
  await ig.setViewportSize({ width: 1000, height: 700 }); await tt.setViewportSize({ width: 1000, height: 700 });
  await pr.goto(m.prUrl, { waitUntil: 'domcontentloaded' });
  const a = new PWAdapter(pr, ig, o.clock || 10, tt);
  const bot = new Bot(a, Object.assign({ prUrl: m.prUrl, prHost: m.prHost, igHost: m.igHost, ttHost: m.ttHost, speed: 1, rnd: () => 0.5 }, o.bot || {}));
  if (o.during) o.during(m, bot, a);
  const guard = setTimeout(() => bot.stop('délai du test dépassé'), o.limit || 120000);
  await bot.run();
  clearTimeout(guard);
  console.log(`\n■ ${name}  [${o.view.width}×${o.view.height}]  ${((Date.now() - t0) / 1000).toFixed(1)} s réelles  → faites=${bot.stats.done} annulées=${bot.stats.cancelled} ignorées=${bot.stats.skipped} erreurs=${bot.stats.errors}`);
  try { o.check(m, bot, a); } catch (e) { fail++; console.log('  ✗ exception dans la vérification : ' + e.message); }
  if (process.env.VERBOSE) console.log(bot.journal.slice(-(+process.env.VERBOSE_N || 60)).join('\n'));
  await ctx.close(); m.close();
  return { m, bot };
}

// verifications communes : jamais les interdits
function forbidden(m) {
  ck('jamais « Le lien ne fonctionne pas »', m.count('BROKEN-LINK-CLICKED') === 0);
  ck('jamais le « Suivre » de l’en-tête d’une publication (tâche J’aime)', m.count('HEADER-SUIVRE-CLICKED') === 0);
  ck('jamais un « Suivre » de suggestion', m.count('SUGGESTION-SUIVRE-CLICKED') === 0);
  ck('TikTok : le robot ne se promène jamais (jamais « Message », jamais une vidéo du profil)', m.count('TT-WANDER') === 0, 'balades=' + m.count('TT-WANDER'));
  ck('jamais « Vérifier » sans avoir fait l’action Instagram', m.count('VERIFY-WITHOUT-ACTION') === 0);
}
const starts = m => m.events.filter(e => e.type === 'start').map(e => e.id);

(async () => {
  const browser = await chromium.launch();
  const NARROW = { width: 900, height: 600 }, WIDE = { width: 1366, height: 768 };
  for (const view of [NARROW, WIDE]) {
    const tag = view.width < 1100 ? 'étroite (modal)' : 'large (3 colonnes)';
    await scenario(browser, 'Flux complet, mise en page ' + tag, { view, bot: { maxTasks: 5 }, check(m, bot) {
      ck('5 tâches faites', bot.stats.done === 5, 'faites=' + bot.stats.done);
      ck('commencées : seulement abonnements/J’aime Instagram (3,5,8,4,6)', JSON.stringify(starts(m).sort()) === JSON.stringify([3, 4, 5, 6, 8]), JSON.stringify(starts(m)));
      ck('commentaires et TikTok jamais commencés', !starts(m).some(i => [1, 2, 7].includes(i)));
      ck('3 abonnements Instagram faits (f1,f2,f3)', ['f1', 'f2', 'f3'].every(h => m.S.igFollowed.has(h)));
      ck('2 J’aime Instagram faits (p1,p2)', m.S.igLiked.has('p1') && m.S.igLiked.has('p2'));
      ck('5 vérifications envoyées', m.count('verify') === 5);
      ck('aucune annulation', m.count('cancel') === 0);
      forbidden(m);
    } });
  }
  await scenario(browser, 'Service de vérification occupé → Revérifier', { view: NARROW, mock: { busyFirst: true }, bot: { maxTasks: 2 }, check(m, bot) {
    ck('2 tâches faites malgré « occupé »', bot.stats.done === 2, 'faites=' + bot.stats.done);
    ck('« occupé » vu 2 fois (1 par tâche)', m.count('verify-busy') === 2);
    ck('vérification finale 2 fois', m.count('verify') === 2);
    forbidden(m);
  } });
  await scenario(browser, 'Pagination : tâches utiles seulement en pages suivantes', { view: WIDE, mock: { pageSize: 2 }, bot: { maxTasks: 3, follow: true, like: false }, check(m, bot) {
    ck('3 abonnements faits', bot.stats.done === 3, 'faites=' + bot.stats.done);
    ck('J’aime ignorés (option désactivée)', !starts(m).includes(4) && !starts(m).includes(6));
    ck('bouton « page suivante » réellement utilisé', bot.journal.some(l => l.indexOf('Page suivante') >= 0));
    forbidden(m);
  } });
  await scenario(browser, 'Profil indisponible → annulation de la tâche puis suite', { view: NARROW, mock: { unavailable: ['f1'] }, bot: { maxTasks: 2 }, check(m, bot) {
    ck('1 tâche annulée (profil indisponible)', bot.stats.cancelled === 1 && m.count('cancel') === 1, 'annulées=' + bot.stats.cancelled);
    ck('2 tâches faites après', bot.stats.done === 2, 'faites=' + bot.stats.done);
    forbidden(m);
  } });
  await scenario(browser, 'Tâche déjà en cours (bandeau « Continuer »)', { view: NARROW, mock: { preRunning: 3 }, bot: { maxTasks: 1 }, check(m, bot) {
    ck('tâche reprise et faite', bot.stats.done === 1 && m.S.igFollowed.has('f1'), 'faites=' + bot.stats.done);
    ck('pas de nouveau « Commencer » (déjà commencée)', m.count('start') === 0);
    forbidden(m);
  } });
  await scenario(browser, 'Fenêtre sans role=dialog (repli : lignes recouvertes par le voile)', { view: NARROW, mock: { norole: true, nextOpens: true }, bot: { maxTasks: 3 }, check(m, bot) {
    ck('3 tâches faites', bot.stats.done === 3, 'faites=' + bot.stats.done);
    ck('commentaires/TikTok jamais commencés', !starts(m).some(i => [1, 2, 7].includes(i)), JSON.stringify(starts(m)));
    forbidden(m);
  } });
  await scenario(browser, 'Connexion Instagram demandée : le bot attend puis continue', { view: NARROW, mock: { igLogin: true }, bot: { maxTasks: 1 }, during(m, bot) { setTimeout(() => m.setLogin(true), 2500); }, check(m, bot) {
    ck('1 tâche faite après connexion', bot.stats.done === 1, 'faites=' + bot.stats.done);
    forbidden(m);
  } });
  await scenario(browser, 'Suivre ignoré la 1re fois (flaky) : retour au profil puis nouvel appui', { view: WIDE, mock: { flaky: true }, bot: { maxTasks: 1, like: false }, check(m, bot) {
    ck('1 tâche faite', bot.stats.done === 1, 'faites=' + bot.stats.done);
    ck('1er appui sans effet vu', m.count('follow-ignored') >= 1);
    forbidden(m);
  } });
  // ---- v0.4.2 : « Vos abonnements sont en cours de vérification » refusé : on cherche d'autres tâches (défilement, page suivante), sans marteler « Afficher d'autres tâches »
  const MANYF = []; for (let i = 1; i <= 12; i++) MANYF.push({ id: 100 + i, kind: 'follow', net: 'instagram', handle: 'b' + i, places: 9, reward: 0.002 });
  MANYF.push({ id: 201, kind: 'like', net: 'instagram', handle: 'l1', post: 'p1', places: 9, reward: 0.001 }, { id: 202, kind: 'like', net: 'instagram', handle: 'l2', post: 'p2', places: 9, reward: 0.001 });
  for (const keeps of [false, true]) {
    await scenario(browser, 'Vérification en cours refusée 3 fois' + (keeps ? ' (la fenêtre RESTE ouverte après « Afficher d’autres tâches »)' : '') + ' : autres tâches via défilement + page suivante', { view: WIDE, mock: { blockFollow: true, otherKeeps: keeps, tasks: MANYF, pageSize: 5 }, bot: { maxTasks: 2 }, limit: 150000, check(m, bot) {
      ck('2 J’aime faits (les abonnements étaient refusés)', bot.stats.done === 2 && m.S.igLiked.has('p1') && m.S.igLiked.has('p2'), 'faites=' + bot.stats.done);
      ck('refus « en cours de vérification » : au plus 3, puis le type est mis de côté (pas de marteau sur les 12 abonnements)', m.count('start-blocked') >= 1 && m.count('start-blocked') <= 3, 'refus=' + m.count('start-blocked'));
      ck('seuls les J’aime ont été commencés', JSON.stringify(starts(m).sort()) === JSON.stringify([201, 202]), JSON.stringify(starts(m)));
      ck('« Afficher d’autres tâches » : jamais plus de 8 appuis au total', m.count('show-other') <= 8, 'appuis=' + m.count('show-other'));
      ck('le journal dit : refusé 3 fois → d’autres tâches', bot.journal.some(l => /refusé 3 fois/.test(l)));
      ck('la liste a été parcourue (page suivante utilisée)', bot.journal.some(l => /Page suivante de la liste/.test(l)));
      forbidden(m);
    } });
  }
  // ---- v0.4.3 : feuille Instagram « Connaissez-vous X ? » et profil restreint (âge minimum)
  await scenario(browser, 'Instagram « Connaissez-vous X ? » : le bot appuie « Suivre quand même », jamais « Annuler »', { view: WIDE, mock: { knowSheet: true }, bot: { maxTasks: 2 }, check(m, bot) {
    ck('2 tâches faites malgré la feuille de confirmation', bot.stats.done === 2 && m.S.igFollowed.size >= 1, 'faites=' + bot.stats.done + ' ' + [...m.S.igFollowed]);
    ck('jamais « Annuler » (qui abandonne l’abonnement)', m.count('CANCEL-CLICKED') === 0, 'annuler=' + m.count('CANCEL-CLICKED'));
    ck('journal : « Suivre quand même » appuyé', bot.journal.some(l => /Suivre quand même/.test(l)));
    forbidden(m);
  } });
  await scenario(browser, 'Instagram « Profil restreint (20 ans) » : tâche laissée, le bot continue avec les suivantes', { view: WIDE, mock: { restricted: ['f1'] }, bot: { maxTasks: 2 }, check(m, bot) {
    ck('le profil restreint n’est pas abonné, la suite est faite (2 tâches)', !m.S.igFollowed.has('f1') && bot.stats.done === 2, 'faites=' + bot.stats.done + ' ' + [...m.S.igFollowed]);
    ck('journal : profil restreint reconnu', bot.journal.some(l => /Profil restreint/.test(l)));
    forbidden(m);
  } });
  // ---- v0.4.2 : Instagram limite l'action → PAUSE puis reprise automatique (au lieu d'arrêter le bot)
  await scenario(browser, 'Instagram limite l’action une fois : pause 5 min puis le bot reprend et finit', { view: WIDE, clock: 40, mock: { igLimit: 1 }, bot: { maxTasks: 1 }, limit: 150000, check(m, bot) {
    ck('Instagram a bien limité l’action une fois', m.count('ig-limit') === 1);
    ck('journal : pause de 5 min annoncée, puis « Fin de la pause »', bot.journal.some(l => /pause de 5 min/.test(l)) && bot.journal.some(l => /Fin de la pause/.test(l)));
    ck('le bot n’a PAS été arrêté : 1 tâche faite après la pause', bot.stats.done === 1, 'faites=' + bot.stats.done);
    ck('aucun « Arrêt : Instagram a limité »', !bot.journal.some(l => /Arrêt : Instagram/.test(l)));
    ck('compteur de pauses remis à zéro après la tâche réussie', bot.coolN === 0, 'coolN=' + bot.coolN);
    forbidden(m);
  } });
  await scenario(browser, 'Instagram limite toujours : pauses 5, 10, 20, 30, 30 min puis arrêt de sécurité', { view: WIDE, clock: 1500, mock: { igLimit: 99 }, bot: { maxTasks: 3 }, limit: 150000, check(m, bot) {
    const pauses = bot.journal.filter(l => /pause de \d+ min/.test(l)).map(l => +/pause de (\d+) min/.exec(l)[1]);
    ck('5 pauses croissantes 5,10,20,30,30', JSON.stringify(pauses) === JSON.stringify([5, 10, 20, 30, 30]), JSON.stringify(pauses));
    ck('puis arrêt de sécurité', !bot.running && bot.journal.some(l => /arrêt de sécurité/.test(l)));
    ck('aucune tâche comptée', bot.stats.done === 0);
    forbidden(m);
  } });
  // ---- v0.5.2 : après « Commencer » le site referme la fenêtre et n'affiche « Continuer » qu'un peu plus tard : le bot attend SA tâche (jamais une autre ligne)
  for (const view of [NARROW, WIDE]) {
    for (const speed of [1, 0.11]) {
      await scenario(browser, 'Commencer referme la fenêtre, bandeau « Continuer » tardif (vitesse ' + (speed === 1 ? 'normale' : 'Éclair ×3') + ')', { view, mock: { startCloses: true, bannerDelay: 1500 }, bot: { maxTasks: 3, speed }, check(m, bot) {
        ck('3 tâches faites', bot.stats.done === 3, 'faites=' + bot.stats.done);
        ck('JAMAIS « autre tâche déjà en cours » (pas de clic sur une autre ligne après Commencer)', m.count('start-refused') === 0, 'refus=' + m.count('start-refused'));
        ck('chaque tâche commencée une seule fois', new Set(starts(m)).size === starts(m).length, JSON.stringify(starts(m)));
        ck('lien Instagram ouvert une seule fois par tâche', m.events.filter(e => e.type === 'link-open').length === 3, 'liens=' + m.events.filter(e => e.type === 'link-open').length);
        ck('3 vérifications', m.count('verify') === 3);
        forbidden(m);
      } });
    }
  }
  // ---- v0.5.3 : après « Commencer » le compte à rebours de « Vérifier » est affiché (« Vérifier dans N s ») : le bot ouvre le lien TOUT DE SUITE, il n'attend ces secondes qu'après son retour d'Instagram
  for (const view of [NARROW, WIDE]) {
    await scenario(browser, 'Compte à rebours « Vérifier dans N s » : lien ouvert sans attendre, attente seulement au retour [' + (view.width < 1100 ? 'étroite' : 'large') + ']', { view, mock: { vCount: 8 }, bot: { maxTasks: 2, speed: 0.11 }, check(m, bot) {
      ck('2 tâches faites', bot.stats.done === 2, 'faites=' + bot.stats.done);
      const st = m.events.filter(e => e.type === 'start'), lk = m.events.filter(e => e.type === 'link-open'), vf = m.events.filter(e => e.type === 'verify');
      ck('lien ouvert avant la fin du compte à rebours (moins de 4 s après « Commencer »)', st.length === 2 && lk.length === 2 && st.every((e, i) => lk[i] && lk[i].at - e.at < 4000), JSON.stringify(st.map((e, i) => lk[i] ? lk[i].at - e.at : -1)));
      ck('« Vérifier » jamais appuyé avant la fin du compte à rebours', m.count('EARLY-VERIFY') === 0, 'trop tôt=' + m.count('EARLY-VERIFY'));
      ck('vérifications envoyées après le compte à rebours (8 s)', vf.length === 2 && vf.every((e, i) => e.at - st[i].at >= 8000), JSON.stringify(vf.map((e, i) => st[i] ? e.at - st[i].at : -1)));
      forbidden(m);
    } });
  }
  // ---- v0.5.2 : plus aucune tâche à faire : le bot ACTUALISE la liste, il ne rentre pas dans les tâches déjà faites
  const TWO = [{ id: 3, kind: 'follow', net: 'instagram', handle: 'f1', places: 4, reward: 0.0029 }, { id: 5, kind: 'follow', net: 'instagram', handle: 'f2', places: 2, reward: 0.0022 }];
  for (const ghost of [false, true]) {
    for (const view of [NARROW, WIDE]) {
      await scenario(browser, 'Plus de tâche : actualisation de la liste' + (ghost ? ', bandeau « Continuer » fantôme sur une tâche déjà faite' : '') + ' [' + (view.width < 1100 ? 'étroite' : 'large') + ']', { view, mock: { tasks: TWO, nav: true, startView: 'tasks', ghostBanner: ghost }, limit: 60000, during(m, bot) { const t = setInterval(() => { if (bot.stats.done >= 2 && Date.now() - (bot.__t || (bot.__t = Date.now())) > 15000) { clearInterval(t); bot.stop('fin du test'); } }, 500); }, check(m, bot) {
        ck('les 2 tâches ont été faites', bot.stats.done === 2, 'faites=' + bot.stats.done);
        const links = m.events.filter(e => e.type === 'link-open').map(e => e.id);
        ck('aucune tâche déjà faite n’est rouverte (1 lien par tâche)', links.length === 2 && new Set(links).size === 2, JSON.stringify(links));
        ck('exactement 2 vérifications (pas de re-vérification)', m.count('verify') === 2, 'verify=' + m.count('verify'));
        ck('le bot actualise la liste au lieu de rester dans une tâche', m.S.refreshes >= 1 || bot.journal.some(l => /ctualis|echarg|Rechargement|recharg/.test(l)), 'refreshes=' + m.S.refreshes);
        if (ghost) ck('le bandeau fantôme a bien été montré par le faux site', m.count('ghost-banner') > 0, 'n=' + m.count('ghost-banner'));
        forbidden(m);
      } });
    }
  }
  // ---- v0.5.2 : TikTok (Suivre + J'aime), lu comme Instagram : on choisit la tâche, Commencer, lien direct, action, retour, vérification
  const TT = [{ id: 11, kind: 'follow', net: 'tiktok', handle: 'tf1', places: 4, reward: 0.0048 }, { id: 12, kind: 'like', net: 'tiktok', handle: 'tl1', places: 9, reward: 0.001, post: '7001' },
    { id: 13, kind: 'follow', net: 'instagram', handle: 'f1', places: 4, reward: 0.0029 }, { id: 14, kind: 'follow', net: 'tiktok', handle: 'tf2', places: 3, reward: 0.0021 }];
  for (const view of [NARROW, WIDE]) {
    const vn = view.width < 1100 ? 'étroite' : 'large';
    await scenario(browser, 'TikTok : Suivre + J’aime + Instagram mélangés [' + vn + ']', { view, mock: { tasks: TT, nav: true, startView: 'tasks' }, bot: { netTt: true, maxTasks: 4 }, check(m, bot, a) {
      ck('TikTok ouvert dans SON onglet (espace TikTok), Instagram dans le sien', a.pages.tt.url().indexOf(String(m.ttPort)) >= 0 && a.pages.ig.url().indexOf(String(m.ttPort)) < 0 && a.pages.ig.url().indexOf(String(m.igPort)) >= 0, a.pages.tt.url() + ' | ' + a.pages.ig.url());
      ck('4 tâches faites (3 TikTok + 1 Instagram)', bot.stats.done === 4, 'faites=' + bot.stats.done);
      const fl = m.events.filter(e => e.type === 'follow' && e.net === 'tiktok').map(e => e.h).sort();
      ck('Suivre TikTok fait sur tf1 et tf2', JSON.stringify(fl) === '["tf1","tf2"]', JSON.stringify(fl));
      ck('J’aime TikTok fait sur la vidéo 7001', m.events.some(e => e.type === 'like' && e.net === 'tiktok' && e.p === '7001'));
      ck('Suivre Instagram fait sur f1', m.events.some(e => e.type === 'follow' && e.h === 'f1' && !e.net));
      ck('4 vérifications', m.count('verify') === 4, 'verify=' + m.count('verify'));
      ck('un seul lien ouvert par tâche', m.count('link-open') === 4, 'liens=' + m.count('link-open'));
      ck('jamais « autre tâche déjà en cours »', m.count('start-refused') === 0);
      forbidden(m);
    } });
  }
  await scenario(browser, 'TikTok : J’aime sans information d’état (ni aria-pressed)', { view: WIDE, mock: { tasks: [TT[1]], nav: true, startView: 'tasks', ttNoState: true }, bot: { netTt: true, maxTasks: 1 }, check(m, bot) {
    ck('J’aime fait puis vérifié', bot.stats.done === 1 && m.count('verify') === 1, 'faites=' + bot.stats.done);
    ck('le cœur est appuyé une seule fois', m.events.filter(e => e.type === 'like').length === 1, 'likes=' + m.events.filter(e => e.type === 'like').length);
    forbidden(m);
  } });
  await scenario(browser, 'TikTok : bandeau cookies (« Refuser tout »)', { view: WIDE, mock: { tasks: [TT[0], TT[1]], nav: true, startView: 'tasks', ttCookie: true }, bot: { netTt: true, maxTasks: 2 }, check(m, bot) {
    ck('2 tâches faites malgré le bandeau', bot.stats.done === 2, 'faites=' + bot.stats.done);
    ck('cookies jamais acceptés', m.count('COOKIE-ACCEPTED') === 0);
    forbidden(m);
  } });
  await scenario(browser, 'TikTok : compte non connecté → tâche laissée, le robot continue avec Instagram', { view: WIDE, mock: { tasks: [TT[0], TT[2], TT[3]], nav: true, startView: 'tasks', ttLogin: true }, bot: { netTt: true, maxTasks: 1 }, check(m, bot) {
    ck('la tâche Instagram est faite', bot.stats.done === 1 && m.events.some(e => e.type === 'follow' && e.h === 'f1'), 'faites=' + bot.stats.done);
    ck('aucune action TikTok sans connexion', !m.events.some(e => e.net === 'tiktok' && (e.type === 'follow' || e.type === 'like')));
    ck('TikTok mis de côté : une seule visite de profil TikTok', m.events.filter(e => e.type === 'tt-visit').length === 1, 'visites=' + m.events.filter(e => e.type === 'tt-visit').length);
    ck('la tâche TikTok est annulée proprement (jamais « Le lien ne fonctionne pas »)', m.count('cancel') >= 1 && m.count('BROKEN-LINK-CLICKED') === 0);
    forbidden(m);
  } });
  await scenario(browser, 'TikTok désactivé (par défaut du robot) : tâches TikTok ignorées', { view: WIDE, mock: { tasks: [TT[0], TT[2]], nav: true, startView: 'tasks' }, bot: { maxTasks: 1 }, check(m, bot) {
    ck('Instagram fait, TikTok jamais visité', bot.stats.done === 1 && m.events.filter(e => e.type === 'tt-visit').length === 0, 'faites=' + bot.stats.done);
    forbidden(m);
  } });
    // ---- v0.6.2 : 4 flux indépendants (comme le menu HUD de l'APK) : TikTok › Suivre décoché = ces tâches sont ignorées, TikTok › J'aime continue
  await scenario(browser, 'Flux indépendants : TikTok › Suivre décoché, TikTok › J’aime coché', { view: WIDE, mock: { tasks: [TT[0], TT[1], TT[3]], nav: true, startView: 'tasks' }, bot: { netTt: true, ttFollow: false, ttLike: true, igFollow: true, igLike: true, follow: true, like: true, maxTasks: 1 }, check(m, bot) {
    const st = starts(m);
    ck('seule la tâche « J’aime TikTok » est commencée', st.length === 1 && st[0] === 12, JSON.stringify(st));
    ck('aucun abonnement TikTok fait', m.events.filter(e => e.type === 'follow' && e.net === 'tiktok').length === 0);
    forbidden(m);
  } });
  await scenario(browser, 'Flux indépendants : Instagram › Suivre décoché, TikTok › Suivre coché', { view: WIDE, mock: { tasks: [TT[2], TT[0]], nav: true, startView: 'tasks' }, bot: { netTt: true, igFollow: false, igLike: true, ttFollow: true, ttLike: true, follow: true, like: true, maxTasks: 1 }, check(m, bot) {
    const st = starts(m);
    ck('seule la tâche « Suivre TikTok » est commencée (pas l’abonnement Instagram)', st.length === 1 && st[0] === 11, JSON.stringify(st));
    forbidden(m);
  } });
await browser.close();
  console.log(`\nPR Bot PC : ${pass} vérifications, ${fail} échec(s)`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
