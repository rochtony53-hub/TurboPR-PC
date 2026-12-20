/* TEST DE BOUT EN BOUT « PC pas tout à fait réel » :
 *   interface réelle (renderer/index.html, dans Chromium)  →  contrôleur réel (core/app-core.js : réglages, licence, contacts, robot)
 *   →  CDP  →  un VRAI Chromium (« le navigateur de l'utilisateur », port de débogage + profil dédié)  →  faux PR.SOCIAL + faux Instagram.
 * Seul Electron est remplacé : window.prbot est relié au contrôleur par Playwright (exposeFunction) avec les mêmes noms que preload.js.
 * ATTENTION : faux sites dessinés d'après les captures du client, pas le vrai pr.social ; jetons produits par le VRAI code Java de l'APK. */
'use strict';
const os = require('os'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright-core');
const { startMocks } = require('./mock/servers.js');
const B = require('../core/browser.js');
const { CdpAdapter } = require('../core/adapter-cdp.js');
const { Bot } = require('../core/bot.js');
const { AppCore } = require('../core/app-core.js');
const { launchChrome, chromePath, sleep } = require('./helpers.js');
const fx = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'licence-fixture.json'), 'utf8'));

let pass = 0, fail = 0;
function ck(name, cond, extra) { if (cond) pass++; else { fail++; console.log('  ✗ ECHEC : ' + name + (extra !== undefined ? '  → ' + extra : '')); } }
const tok = n => fx.tokens.find(t => t.name.indexOf(n) === 0).token;
async function until(fn, ms, step) { const t0 = Date.now(); while (Date.now() - t0 < (ms || 20000)) { if (await fn()) return true; await sleep(step || 100); } return false; }

(async () => {
  const port = 9300 + Math.floor(Math.random() * 400);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'prbot-prof-'));
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prbot-data-'));
  const chrome = await launchChrome(port, profile);
  const m = await startMocks({});
  const uiBrowser = await chromium.launch({ executablePath: chromePath(), args: ['--no-sandbox', '--disable-gpu'] });
  const page = await uiBrowser.newPage({ viewport: { width: 1120, height: 760 } });
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', c => { if (c.type() === 'error') errors.push('console: ' + c.text()); });

  const t0 = Date.now();
  let clockJump = 0, opened = [], clip = '';
  const mkCore = () => new AppCore({
    dir: dataDir, B, CdpAdapter, Bot, version: '0.2.0', port, prUrl: m.prUrl, igUrl: m.igUrl || m.prUrl, prHost: m.prHost, igHost: m.igHost,
    machineId: 'pc-seed-1', pubKeyText: '',
    now: () => fx.now + (Date.now() - t0) + clockJump, netTime: async () => fx.now + (Date.now() - t0) + clockJump,
    clipboard: { read: () => clip, write: t => { clip = t; } }, openExternal: async u => { opened.push(u); },
    licenseCheckMs: 700, botExtra: { speed: 0.12, rnd: () => 0.5 },
    emit: (ch, d) => { page.evaluate(([c, x]) => window.__emit && window.__emit(c, x), [ch, d]).catch(() => {}); }
  });
  let core = mkCore();

  // ---- le « preload » : window.prbot relié au contrôleur
  const API = ['getAll', 'saveSettings', 'openBrowser', 'browserStatus', 'start', 'pause', 'resume', 'stop', 'activateToken', 'setLicenseKey', 'contact', 'copy'];
  await page.exposeFunction('__call', (name, args) => { if (!API.includes(name)) throw new Error('API inconnue : ' + name); return core[name](...args); });
  await page.addInitScript(names => {
    const L = []; window.__emit = (c, d) => L.forEach(f => f(c, d));
    const o = { onEvent: f => L.push(f) };
    names.forEach(n => { o[n] = (...a) => window.__call(n, a); });
    window.prbot = o;
  }, API);
  await page.goto('file://' + path.join(__dirname, '..', 'renderer', 'index.html'));
  await page.waitForFunction(() => document.getElementById('devCode').textContent.startsWith('TB-'));
  const txt = async sel => (await page.locator(sel).first().textContent()) || '';
  const cls = async sel => (await page.locator(sel).first().getAttribute('class')) || '';
  const tabOn = async () => page.evaluate(() => document.querySelector('.tab.on').id);

  // ================= chargement
  ck('l’interface se charge sans erreur', errors.length === 0, errors.join(' | '));
  ck('titre, version, logo OneSpace', (await page.title()).includes('OneSpace') && (await txt('#ver')) === '0.2.0' && await page.evaluate(() => document.getElementById('logo').naturalWidth > 100));
  ck('icône du rack + logo du panneau chargés', await page.evaluate(() => [...document.images].every(i => i.complete && i.naturalWidth > 0)));
  ck('code appareil affiché (même algorithme que l’APK)', (await txt('#devCode')) === 'TB-' + fx.tags['pc-seed-1'], await txt('#devCode'));
  ck('au départ : pas de licence, pas de clé', /non installée/.test(await txt('#keyState')) && (await cls('#ledKey')).includes('bad') && (await cls('#ledLic')).includes('bad'));
  ck('thème gamer par défaut ; 4 réseaux dans le rack, seul Instagram actif', (await page.getAttribute('html', 'data-theme')) === 'gamer' && await page.locator('.rrow').count() === 4 && await page.locator('.rrow.lock .pad:not([disabled])').count() === 0);
  ck('navigateur : pas encore ouvert dans l’appli, mais le Chromium de test tourne', await B.isUp(port));

  // ================= démarrer sans licence : refus et bascule sur l’onglet Licence
  await page.click('#bStart');
  ck('Démarrer sans licence : refus + onglet Licence ouvert', await until(async () => (await tabOn()) === 'tab-licence', 4000), await tabOn());
  ck('message « Licence requise » affiché', /Licence requise/.test(await txt('#lStatus')), await txt('#lStatus'));
  ck('aucune tâche lancée', m.count('start') === 0);

  // ================= clé publique
  await page.fill('#keyIn', 'ceci n’est pas une clé'); await page.click('#bKey');
  ck('clé invalide refusée', await until(async () => /invalide/.test(await txt('#keyMsg')), 4000) && (await cls('#keyMsg')).includes('bad'));
  await page.fill('#keyIn', fx.pub + '\n'); await page.click('#bKey');
  ck('clé valide installée (voyant vert)', await until(async () => (await cls('#ledKey')).includes('ok'), 4000) && /installée ✔/.test(await txt('#keyState')));
  ck('clé enregistrée dans le dossier de données', fs.existsSync(path.join(dataDir, 'license_pubkey.txt')));

  // ================= jeton
  await page.click('#bTok');
  ck('jeton vide : message', /Collez/.test(await txt('#tokMsg')));
  const tryTok = async (t, re, label) => { await page.fill('#tokIn', t); await page.click('#bTok'); const ok = await until(async () => re.test(await txt('#tokMsg')), 5000); ck('jeton « ' + label + ' » → ' + re, ok, await txt('#tokMsg')); };
  await tryTok('n’importe quoi 123', /illisible/, 'illisible');
  await tryTok(tok('signe par une autre'), /invalide/, 'autre clé');
  await tryTok(tok('autre appareil'), /autre appareil/, 'autre appareil');
  await tryTok(tok('date depassee'), /dépassée/, 'date dépassée');
  await tryTok(tok('ancien format duree'), /ancien format/, 'ancien format');
  ck('aucun refus n’a activé la licence', (await cls('#licStat')).includes('warn') || (await cls('#licStat')).includes('bad'));
  await tryTok(tok('v5 date + heure limite'), /accepté/, 'valable (v5, 12:00)');
  ck('licence active : bandeau vert, voyants, jours restants', (await cls('#licStat')).includes('ok') && /Licence active/.test(await txt('#licStat')) && (await cls('#ledLic')).includes('ok') && /licence \d+ j/.test(await txt('#licTxt')), await txt('#licTxt'));
  ck('champ jeton vidé après succès', (await page.inputValue('#tokIn')) === '');
  const licExp = core.lic.expiresAt();
  await tryTok(tok('v4 date limite'), /accepté/, 'v4 (fin de journée) : prolonge');
  ck('un jeton plus long prolonge la licence', core.lic.expiresAt() > licExp);

  // ================= réglages (potentiomètres, pads, interrupteurs)
  await page.click('[data-tab=reglages]');
  const knob = k => page.locator('.knobbox[data-key=' + k + '] .knob');
  const num = k => page.locator('.knobbox[data-key=' + k + '] input');
  const rd = k => page.locator('.knobbox[data-key=' + k + '] .rd');
  await knob('speed').focus(); await page.keyboard.press('ArrowUp');
  ck('vitesse : flèche haut → « Rapide » (niveau 3)', await until(() => core.settings.speed === 3, 3000) && (await txt('#lSpeed')) === 'Rapide' && (await rd('speed').textContent()) === 'Rapide');
  await page.keyboard.press('End');
  ck('vitesse : Fin → « Ultra Pro »', await until(() => core.settings.speed === 5, 3000) && (await txt('#lSpeed')) === 'Ultra Pro');
  await page.keyboard.press('Home');
  ck('vitesse : Début → « Prudent »', await until(() => core.settings.speed === 1, 3000));
  for (let i = 0; i < 1; i++) await page.keyboard.press('ArrowUp');
  ck('vitesse : retour à « Normal »', await until(() => core.settings.speed === 2, 3000));
  const box = await knob('minGapS').boundingBox();
  const v0 = +(await num('minGapS').inputValue());
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 70, { steps: 8 }); await page.mouse.up();
  const v1 = +(await num('minGapS').inputValue());
  ck('potentiomètre « attente min » : glisser vers le haut augmente la valeur (' + v0 + ' → ' + v1 + ')', v1 > v0 && await until(() => core.settings.minGapS === v1 || core.settings.minGapS >= v0, 3000));
  await knob('minGapS').hover(); await page.mouse.wheel(0, 120);
  ck('molette : diminue la valeur', await until(async () => +(await num('minGapS').inputValue()) < v1, 3000));
  await num('minGapS').fill('1'); await num('minGapS').dispatchEvent('change');
  await num('maxGapS').fill('1'); await num('maxGapS').dispatchEvent('change');
  ck('attente min/max saisies à 1 s (enregistrées)', await until(() => core.settings.minGapS === 1 && core.settings.maxGapS === 1, 3000) && (await rd('minGapS').textContent()) === '1 s');
  await num('maxGapS').fill('0'); await num('maxGapS').dispatchEvent('change');
  ck('valeur hors limites corrigée (max ≥ 1)', await until(async () => core.settings.maxGapS >= 1 && +(await num('maxGapS').inputValue()) >= 1, 3000));
  await num('maxGapS').fill('1'); await num('maxGapS').dispatchEvent('change');
  await num('pauseEvery').fill('0'); await num('pauseEvery').dispatchEvent('change');
  ck('« pause toutes les » à 0 = jamais', await until(() => core.settings.pauseEvery === 0, 3000) && (await rd('pauseEvery').textContent()) === 'jamais');
  await num('maxPerDay').fill('3'); await num('maxPerDay').dispatchEvent('change');
  ck('limite par jour = 3', await until(() => core.settings.maxPerDay === 3, 3000) && (await rd('maxPerDay').textContent()).startsWith('3'));
  await page.check('#oCursor', { force: true }).catch(() => {});
  await page.locator('label:has(#oOnTop)').click(); await page.locator('label:has(#oSound)').click();
  ck('interrupteurs : toujours au-dessus activé, sons coupés', await until(() => core.settings.onTop === true && core.settings.sound === false, 3000));
  await page.selectOption('#oTheme', 'studio');
  ck('thème Studio appliqué à l’interface et enregistré', (await page.getAttribute('html', 'data-theme')) === 'studio' && await until(() => core.settings.theme === 'studio', 3000));
  await page.selectOption('#oTheme', 'gamer');
  await page.click('[data-tab=robot]');
  await page.selectOption('#oBrowser', 'Edge');
  ck('navigateur préféré enregistré', await until(() => core.settings.browser === 'Edge', 3000));
  await page.selectOption('#oBrowser', 'auto');
  await page.click('[data-tab=reglages]');
  await page.screenshot({ path: path.join(os.tmpdir(), 'prbot-ui-reglages.png') });
  const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'settings.json'), 'utf8'));
  ck('settings.json écrit sur disque', saved.maxPerDay === 3 && saved.minGapS === 1 && saved.onTop === true && saved.theme === 'gamer');
  await page.click('#bReset');
  ck('« Valeurs par défaut » : tout revient comme l’APK', await until(() => core.settings.maxPerDay === 0 && core.settings.minGapS === 3 && core.settings.pauseEvery === 40 && core.settings.speed === 2 && core.settings.onTop === false, 3000));
  // on remet l'essentiel pour les essais en vrai navigateur
  await num('minGapS').fill('1'); await num('minGapS').dispatchEvent('change'); await num('maxGapS').fill('1'); await num('maxGapS').dispatchEvent('change');
  await num('pauseEvery').fill('0'); await num('pauseEvery').dispatchEvent('change'); await num('maxPerDay').fill('3'); await num('maxPerDay').dispatchEvent('change');
  await page.locator('label:has(#oSound)').click();
  await until(() => core.settings.maxPerDay === 3 && core.settings.minGapS === 1 && core.settings.sound === false, 3000);

  // ================= contact WhatsApp / Telegram
  await page.click('[data-tab=licence]');
  await page.click('#bWa2');
  ck('WhatsApp : lien wa.me avec le message ET le code appareil', await until(() => opened.length === 1, 3000) && opened[0].startsWith('https://wa.me/') && decodeURIComponent(opened[0]).includes('TB-' + fx.tags['pc-seed-1']) && /\/wa\.me\/\d{8,15}\?text=/.test(opened[0]), opened[0]);
  await page.click('#bTg');
  ck('Telegram : t.me ouvert et message copié (avec le code appareil)', await until(() => opened.length === 2, 3000) && /^https:\/\/t\.me\/[A-Za-z0-9_]+$/.test(opened[1]) && clip.includes('TB-' + fx.tags['pc-seed-1']), opened[1] + ' | ' + clip);
  await page.click('#bCopyDev');
  ck('bouton Copier : code appareil dans le presse-papiers', await until(() => clip === 'TB-' + fx.tags['pc-seed-1'], 3000));
  const bad = await core.contact('http://evil.example/x');
  ck('seuls WhatsApp / Telegram sont ouvrables (liste blanche)', bad.ok === false && opened.length === 2);

  // ================= navigateur
  await page.click('[data-tab=robot]');
  await page.click('#bOpen');
  ck('« Ouvrir le navigateur » : déjà ouvert → message, pas de second navigateur', await until(async () => /déjà ouvert/.test(await txt('#miniLog')), 6000));
  ck('voyant navigateur vert', await until(async () => (await cls('#ledBr')).includes('ok') && /ouvert/.test(await txt('#brTxt')), 6000));

  // ================= robot : 1re série (limite du jour = 3)
  const nPages0 = (await (async () => { const l = await B.attach({ port, prUrl: m.prUrl, prHost: m.prHost, igHost: m.igHost, igUrl: m.igUrl || m.prUrl }); const n = l.context.pages().length; await l.browser.close(); return n; })());
  await page.click('#bStart');
  ck('le robot démarre (statut « en marche », Démarrer grisé, Pause/Stop actifs)', await until(async () => /en marche/.test(await txt('#fStat')), 20000) && await page.isDisabled('#bStart') && !(await page.isDisabled('#bPause')) && !(await page.isDisabled('#bStop')), await txt('#fStat'));
  ck('séquenceur : une phase est allumée', await until(async () => (await page.locator('.ph-pad.on').count()) === 1, 15000));
  ck('l’attente entre deux tâches (réglage APK) est visible dans le statut', await until(async () => /Attente de 1 s/.test(await txt('#lStatus')) || core.counters.count >= 1, 90000, 50));
  const ended = await until(async () => !core.bot.running, 170000, 250);
  ck('la limite du jour (3) arrête le robot', ended && core.bot.stats.done === 3, 'faites=' + (core.bot && core.bot.stats.done) + ' statut=' + (core.bot && core.bot.status));
  ck('statut « Objectif atteint » affiché', /Objectif atteint/.test(await txt('#lStatus')), await txt('#lStatus'));
  await page.waitForFunction(() => !document.getElementById('bStart').disabled, null, { timeout: 8000 }).catch(() => {});
  ck('Démarrer de nouveau actif, Pause / Stop grisés', !(await page.isDisabled('#bStart')) && await page.isDisabled('#bPause') && await page.isDisabled('#bStop'));
  ck('compteur « Aujourd’hui » = 3 (écran et disque)', (await txt('#lToday')) === '3' && core.counters.count === 3 && JSON.parse(fs.readFileSync(path.join(dataDir, 'counters.json'), 'utf8')).count === 3, await txt('#lToday'));
  ck('VU-mètre « Faites » = 3', (await txt('#cDone')) === '3');
  const started1 = m.events.filter(e => e.type === 'start').map(e => e.id).sort();
  ck('seulement des tâches Instagram (abonnement / J’aime) : ids 3, 5, 8 (les mieux payés d’abord)', JSON.stringify(started1) === JSON.stringify([3, 5, 8]), JSON.stringify(started1));
  ck('3 vérifications envoyées, aucune annulation', m.count('verify') === 3 && m.count('cancel') === 0);
  ck('jamais « Le lien ne fonctionne pas », jamais Suivre d’en-tête / de suggestion', m.count('BROKEN-LINK-CLICKED') === 0 && m.count('HEADER-SUIVRE-CLICKED') === 0 && m.count('SUGGESTION-SUIVRE-CLICKED') === 0 && m.count('VERIFY-WITHOUT-ACTION') === 0);
  ck('le navigateur reste ouvert après l’arrêt du robot, sans onglet parasite', await B.isUp(port));
  const linkChk = await B.attach({ port, prUrl: m.prUrl, prHost: m.prHost, igHost: m.igHost, igUrl: m.igUrl || m.prUrl });
  ck('onglets PR.SOCIAL / Instagram toujours là, pas d’onglet en trop', linkChk.context.pages().length === nPages0, linkChk.context.pages().length + ' ≠ ' + nPages0 + ' : ' + linkChk.context.pages().map(p => p.url()).join(' | '));
  const cur = await linkChk.pages.pr.evaluate(() => ({ has: !!document.getElementById('__prbot_cursor'), moves: window.__prcur ? window.__prcur.moves : 0 }));
  ck('le curseur visible était bien actif dans le navigateur (réglage « Curseur visible »)', cur.has && cur.moves >= 3, JSON.stringify(cur));
  await linkChk.browser.close();
  ck('journal : lignes du robot recopiées dans l’interface', /Démarrage du bot PR\.SOCIAL/.test(await page.evaluate(() => document.getElementById('logbox').textContent)) && /Tâche envoyée/.test(await page.evaluate(() => document.getElementById('logbox').textContent)));
  await page.screenshot({ path: path.join(os.tmpdir(), 'prbot-ui-robot-fin.png') });

  // ================= limite atteinte : un nouveau Démarrer est refusé
  await page.click('#bStart');
  ck('limite du jour atteinte : démarrage refusé avec message', await until(async () => /Limite du jour/.test(await txt('#lStatus')), 6000) && !core.bot.running, await txt('#lStatus'));

  // ================= 2e série : « J’aime » décoché → rien à faire (il ne reste que des J’aime), le robot n’en fait aucun
  const likes0 = m.S.igLiked.size, starts0 = m.count('start');
  await page.click('[data-tab=reglages]'); await num('maxPerDay').fill('0'); await num('maxPerDay').dispatchEvent('change');
  await page.click('[data-tab=robot]'); await page.click('#oLike');
  ck('J’aime décoché (pad éteint, enregistré)', (await page.getAttribute('#oLike', 'aria-pressed')) === 'false' && await until(() => core.settings.kindLike === false, 3000));
  await until(() => core.settings.maxPerDay === 0, 3000);
  await page.click('#bStart');
  ck('2e série : le robot redémarre (limite du jour supprimée)', await until(async () => /en marche/.test(await txt('#fStat')), 20000));
  await sleep(9000);
  ck('sans « J’aime » : aucune tâche J’aime commencée ni faite', m.count('start') === starts0 && m.S.igLiked.size === likes0, starts0 + '→' + m.count('start') + ' / ' + likes0 + '→' + m.S.igLiked.size);
  await page.click('#bStop');
  ck('Stop : « Arrêté par l’utilisateur », boutons remis', await until(async () => /Arrêté par l’utilisateur/.test(await txt('#lStatus')) && !core.bot.running, 20000) && await until(async () => !(await page.isDisabled('#bStart')), 8000));

  // ================= 3e série : « J’aime » recoché, Pause / Reprendre / Stop
  await page.click('#oLike');
  ck('J’aime de nouveau coché', (await page.getAttribute('#oLike', 'aria-pressed')) === 'true' && await until(() => core.settings.kindLike === true, 3000));
  await page.click('#bStart');
  ck('3e série : le robot redémarre', await until(async () => /en marche/.test(await txt('#fStat')), 20000));
  await page.click('#bPause');
  ck('Pause : statut « En pause », bouton « Reprendre »', await until(async () => /pause/i.test(await txt('#lStatus')) && (await txt('#bPauseT')) === 'Reprendre', 8000) && (await txt('#fStat')) === 'Robot en pause');
  const likesP = m.S.igLiked.size; await sleep(3500);
  ck('pendant la pause : aucun nouveau « J’aime »', m.S.igLiked.size === likesP, likesP + ' → ' + m.S.igLiked.size);
  await page.click('#bPause');
  ck('Reprendre : le robot repart', await until(async () => (await txt('#bPauseT')) === 'Pause' && (await txt('#fStat')) === 'Robot en marche', 8000));
  ck('les deux « J’aime » restants sont faits (ids 4 et 6)', await until(() => m.S.igLiked.has('p1') && m.S.igLiked.has('p2'), 120000, 200), JSON.stringify([...m.S.igLiked]));
  await until(() => core.counters.count >= 5, 60000, 200);
  await page.click('#bStop');
  ck('Stop pendant que le robot tourne', await until(async () => /Arrêté par l’utilisateur/.test(await txt('#lStatus')) && !core.bot.running, 20000) && await until(async () => !(await page.isDisabled('#bStart')), 8000));
  ck('le navigateur est toujours ouvert après Stop', await B.isUp(port));
  ck('compteur du jour = 5 tâches (3 abonnements + 2 J’aime)', core.counters.count === 5 && core.counters.total === 5, core.counters.count + '/' + core.counters.total);

  // ================= persistance après redémarrage de l’application (licence encore valide)
  await core.shutdown();
  core = mkCore();
  const all = await core.getAll();
  ck('redémarrage : réglages, compteurs, clé et licence conservés', all.settings.kindLike === true && all.settings.minGapS === 1 && all.today === 5 && all.license.hasKey && all.license.deviceCode === 'TB-' + fx.tags['pc-seed-1'] && all.license.active === true, JSON.stringify([all.settings.minGapS, all.today, all.license.active]));

  // ================= expiration de la licence PENDANT que le robot tourne
  await page.click('[data-tab=robot]');
  await page.click('#bStart');
  ck('4e série : le robot redémarre', await until(async () => /en marche/.test(await txt('#fStat')), 20000));
  clockJump = core.lic.expiresAt() - fx.now + 3600 * 1000 - (Date.now() - t0);      // l'horloge saute 1 h après la fin de licence
  ck('licence expirée en cours de route : le robot s’arrête tout seul', await until(async () => !core.bot.running && /Licence expirée/.test(core.bot.status), 15000, 200), core.bot.status + ' running=' + core.bot.running);
  await sleep(1200);
  ck('le statut « Licence expirée » reste affiché (pas écrasé par une tâche en vol)', /Licence expirée/.test(core.bot.status), core.bot.status);
  ck('interface : licence rouge « requise », message d’expiration', await until(async () => (await cls('#ledLic')).includes('bad') && /requise/.test(await txt('#licTxt')), 8000) && /expirée/.test(await txt('#licStat')), await txt('#licStat'));
  await page.click('#bStart');
  ck('Démarrer refusé tant que la licence est expirée', await until(async () => (await tabOn()) === 'tab-licence' && /Licence requise/.test(await txt('#lStatus')), 6000));
  clockJump = 0;
  await core.shutdown();
  core = mkCore();
  const all2 = await core.getAll();
  ck('après redémarrage et horloge « revenue en arrière » : licence toujours refusée (anti-retour d’horloge), clé conservée', all2.license.hasKey && all2.license.active === false, JSON.stringify([all2.license.hasKey, all2.license.active, all2.license.text]));
  ck('aucune erreur JavaScript pendant tout le test', errors.length === 0, errors.join(' | '));

  await page.screenshot({ path: path.join(os.tmpdir(), 'prbot-ui-final.png') });
  await uiBrowser.close(); m.close(); chrome.kill('SIGKILL'); await sleep(300);
  for (const d of [profile, dataDir]) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* ignore */ } }
  console.log('\nInterface + contrôleur + vrai navigateur : ' + pass + ' vérifications, ' + fail + ' échec(s)');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
