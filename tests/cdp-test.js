/* Test de l'adapter « vrai navigateur » : un VRAI Chromium est lance comme le fera l'application (port de debogage + profil dedie), puis
 * core/browser.js s'y connecte et core/adapter-cdp.js pilote le vrai core/bot.js contre le faux PR.SOCIAL + faux Instagram.
 * Verifie aussi : le curseur visible, l'interception des nouveaux onglets, et que le navigateur reste ouvert apres l'arret du robot.
 * ATTENTION : faux sites dessines d'apres les captures du client, pas le vrai pr.social. */
'use strict';
const os = require('os'), fs = require('fs'), path = require('path');
const { startMocks } = require('./mock/servers.js');
const B = require('../core/browser.js');
const { CdpAdapter } = require('../core/adapter-cdp.js');
const { Bot } = require('../core/bot.js');

let pass = 0, fail = 0;
function ck(name, cond, extra) { if (cond) pass++; else { fail++; console.log('  ✗ ECHEC : ' + name + (extra ? '  → ' + extra : '')); } }
const { launchChrome, sleep } = require('./helpers.js');

(async () => {
  const port = 9300 + Math.floor(Math.random() * 400);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'prbot-prof-'));
  const chrome = await launchChrome(port, profile);
  const m = await startMocks({});
  let link = null;
  try {
    // --- le navigateur est ouvert (comme apres « Ouvrir le navigateur »), l'utilisateur est « connecte » : l'onglet PR.SOCIAL est deja la
    ck('navigateur joignable sur le port de débogage', await B.isUp(port));
    ck('open() ne relance pas un navigateur deja ouvert', (await B.open({ port, profileDir: profile })).started === false);
    link = await B.attach({ port, prUrl: m.prUrl, prHost: m.prHost, igHost: m.igHost, igUrl: m.igUrl || m.prUrl });
    ck('onglets PR.SOCIAL et Instagram trouvés / ouverts', !!link.pages.pr && !!link.pages.ig && link.pages.pr !== link.pages.ig);
    const adapter = await new CdpAdapter(link.context, link.pages, { prHost: m.prHost, rnd: () => 0.5 }).prepare();
    const nPages0 = link.context.pages().length;
    const bot = new Bot(adapter, { prUrl: m.prUrl, prHost: m.prHost, igHost: m.igHost, speed: 0.15, rnd: () => 0.5, maxTasks: 5 });
    const guard = setTimeout(() => bot.stop('délai du test dépassé'), 170000);
    await bot.run();
    clearTimeout(guard);
    console.log('\n■ Flux complet dans un vrai Chromium (CDP) → faites=' + bot.stats.done + ' annulées=' + bot.stats.cancelled + ' ignorées=' + bot.stats.skipped + ' erreurs=' + bot.stats.errors);
    const starts = m.events.filter(e => e.type === 'start').map(e => e.id).sort();
    ck('5 tâches faites', bot.stats.done === 5, 'faites=' + bot.stats.done);
    ck('seulement abonnements / J’aime Instagram commencés (3,4,5,6,8)', JSON.stringify(starts) === JSON.stringify([3, 4, 5, 6, 8]), JSON.stringify(starts));
    ck('3 abonnements et 2 J’aime faits', ['f1', 'f2', 'f3'].every(h => m.S.igFollowed.has(h)) && m.S.igLiked.has('p1') && m.S.igLiked.has('p2'));
    ck('5 vérifications envoyées, aucune annulation', m.count('verify') === 5 && m.count('cancel') === 0);
    ck('jamais « Le lien ne fonctionne pas »', m.count('BROKEN-LINK-CLICKED') === 0);
    ck('jamais le Suivre de l’en-tête / d’une suggestion', m.count('HEADER-SUIVRE-CLICKED') === 0 && m.count('SUGGESTION-SUIVRE-CLICKED') === 0);
    ck('jamais Vérifier sans action Instagram', m.count('VERIFY-WITHOUT-ACTION') === 0);
    ck('aucun onglet parasite laissé ouvert', link.context.pages().length === nPages0, link.context.pages().length + ' ≠ ' + nPages0);

    // --- curseur visible
    const info = async tab => link.pages[tab].evaluate(() => ({ has: !!document.getElementById('__prbot_cursor'), pulses: window.__prcur ? window.__prcur.pulses : -1, moves: window.__prcur ? window.__prcur.moves : -1,
      parent: document.getElementById('__prbot_cursor') ? document.getElementById('__prbot_cursor').parentElement.tagName : '', pe: document.getElementById('__prbot_cursor') ? getComputedStyle(document.getElementById('__prbot_cursor')).pointerEvents : '' }));
    const ip = await info('pr'), ii = await info('ig');
    ck('curseur visible présent sur PR.SOCIAL (sous <html>, sans réaction aux appuis)', ip.has && ip.parent === 'HTML' && ip.pe === 'none', JSON.stringify(ip));
    ck('curseur : plusieurs déplacements et ondes de clic sur PR.SOCIAL', ip.moves >= 5 && ip.pulses >= 5, JSON.stringify(ip));
    ck('curseur aussi sur Instagram', ii.has && ii.pulses >= 1, JSON.stringify(ii));
    const lastPr = adapter.clicksLog.filter(c => c[0] === 'pr').pop();
    const pos = await link.pages.pr.evaluate(() => ({ x: window.__prcur.x, y: window.__prcur.y }));
    ck('le curseur est resté au dernier point touché', lastPr && Math.abs(pos.x - lastPr[1]) < 1.5 && Math.abs(pos.y - lastPr[2]) < 1.5, JSON.stringify([pos, lastPr]));
    const snap = await adapter.snap('pr');
    ck('le robot ne « lit » jamais le curseur (aucun élément __prbot)', !snap.items.some(i => /prbot/i.test(i.t)));

    // --- nouvel onglet target=_blank ouvert par PR.SOCIAL : adresse notee, onglet referme
    await link.pages.pr.evaluate(u => { const a = document.createElement('a'); a.href = u; a.target = '_blank'; a.rel = 'opener'; a.textContent = 'x'; document.body.appendChild(a); a.click(); }, 'http://127.0.0.1:' + port + '/json/version?stray=1');
    await sleep(1800);
    const got = await adapter.takeNewWindows();
    ck('adresse du nouvel onglet interceptée', got.some(u => u.indexOf('stray=1') >= 0), JSON.stringify(got));
    ck('le nouvel onglet est refermé', link.context.pages().length === nPages0, String(link.context.pages().length));

    // --- l'appli réelle (main.js) ne passe pas « rnd » : un clic ne doit pas échouer (régression : « rnd is not a function »)
    const a2 = new CdpAdapter(link.context, link.pages, { prHost: m.prHost, rnd: undefined, cursor: false });
    let clickErr = ''; try { await a2.click('pr', 5, 5); } catch (e) { clickErr = e.message; }
    a2.dispose();
    ck('clic de l’adapter sans option « rnd » (comme dans l’appli réelle)', clickErr === '', clickErr);

    // --- fin : on se deconnecte, le navigateur doit rester ouvert avec ses onglets
    adapter.dispose();
    await link.browser.close();
    link = null;
    await sleep(400);
    ck('le navigateur reste ouvert après la déconnexion du robot', await B.isUp(port));
    const re = await B.attach({ port, prUrl: m.prUrl, prHost: m.prHost, igHost: m.igHost, igUrl: m.igUrl || m.prUrl });
    ck('les onglets sont toujours là (reconnexion possible)', re.context.pages().length >= 2);
    await re.browser.close();
  } finally {
    try { if (link) await link.browser.close(); } catch (e) { /* ignore */ }
    m.close();
    chrome.kill('SIGKILL');
    await sleep(300);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
  console.log('\nAdapter CDP : ' + pass + ' vérifications, ' + fail + ' échec(s)');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
