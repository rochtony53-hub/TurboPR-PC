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
  const pr = await ctx.newPage(), ig = await ctx.newPage();
  await ig.setViewportSize({ width: 1000, height: 700 });
  await pr.goto(m.prUrl, { waitUntil: 'domcontentloaded' });
  const a = new PWAdapter(pr, ig, o.clock || 10);
  const bot = new Bot(a, Object.assign({ prUrl: m.prUrl, prHost: m.prHost, igHost: m.igHost, speed: 1, rnd: () => 0.5 }, o.bot || {}));
  if (o.during) o.during(m, bot, a);
  const guard = setTimeout(() => bot.stop('délai du test dépassé'), o.limit || 120000);
  await bot.run();
  clearTimeout(guard);
  console.log(`\n■ ${name}  [${o.view.width}×${o.view.height}]  ${((Date.now() - t0) / 1000).toFixed(1)} s réelles  → faites=${bot.stats.done} annulées=${bot.stats.cancelled} ignorées=${bot.stats.skipped} erreurs=${bot.stats.errors}`);
  try { o.check(m, bot, a); } catch (e) { fail++; console.log('  ✗ exception dans la vérification : ' + e.message); }
  if (process.env.VERBOSE) console.log(bot.journal.slice(-60).join('\n'));
  await ctx.close(); m.close();
  return { m, bot };
}

// verifications communes : jamais les interdits
function forbidden(m) {
  ck('jamais « Le lien ne fonctionne pas »', m.count('BROKEN-LINK-CLICKED') === 0);
  ck('jamais le « Suivre » de l’en-tête d’une publication (tâche J’aime)', m.count('HEADER-SUIVRE-CLICKED') === 0);
  ck('jamais un « Suivre » de suggestion', m.count('SUGGESTION-SUIVRE-CLICKED') === 0);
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
  await browser.close();
  console.log(`\nPR Bot PC : ${pass} vérifications, ${fail} échec(s)`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
