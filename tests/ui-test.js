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
const INDEX = 'file://' + path.resolve(__dirname, '..', 'renderer', 'index.html');

(async () => {
  const m = await startMocks({});
  const T0 = Date.now(), clock = { off: 0, get now() { return Date.UTC(2026, 11, 20, 10, 0, 0) + (Date.now() - T0) + this.off; } };
  const lm = new LicenseManager({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'ui-lic-')), pubkeyB64: V.pubkey, seed: V.seeds.dev1, now: () => clock.now, netTime: async () => clock.now, tzOffsetMs: () => 0 });
  const calls = { open: 0, wa: 0, tg: 0, copyDev: 0, fullscreen: [], notify: [], shots: [], sends: 0, clip: '' };
  let mgr = null, port = 0;
  const ensure = async () => {
    if (mgr && mgr.isConnected()) return;
    for (port = 9800; !(await portFree(port)); port++);
    mgr = new ChromeManager({ port, profileDir: fs.mkdtempSync(path.join(os.tmpdir(), 'prbot-ui-')), exe: chromium.executablePath(), prUrl: m.prUrl, igUrl: m.igUrl, prMatch: m.prHost, igMatch: m.igHost,
      singleUrl: true, gate: () => lm.gateMessage(), extraArgs: ['--headless=new', '--no-sandbox', '--window-size=1000,700', '--force-device-scale-factor=1'] });
    await mgr.launch(); await mgr.attach();
  };
  const impl = {
    'readClipboard': async () => calls.clip, 'writeClipboard': async t => { calls.clip = t; return true; },
    'chrome.open': async () => { calls.open++; await ensure(); return { alive: true, ...mgr.status() }; },
    'chrome.attach': async () => { await ensure(); return { alive: true, ...mgr.status() }; },
    'chrome.status': async () => mgr ? { alive: true, ...mgr.status() } : { alive: false, connected: false, port },
    'chrome.disconnect': async () => { if (mgr) mgr.disconnect(); return true; },
    'chrome.quit': async () => { if (mgr) await mgr.quitBrowser(); mgr = null; return true; },
    'chrome.screenshot': async (tab, q) => { calls.shots.push(q); return mgr.screenshot(tab, q); },
    'chrome.io.send': async (tab, method, params, t) => { calls.sends++; return mgr.send(tab, method, params || {}, t); },
    'chrome.io.probe': async tab => mgr.probe(tab), 'chrome.io.activate': async tab => mgr.activate(tab), 'chrome.io.takeNewWindows': async () => mgr.takeNewWindows(),
    'chrome.io.setCapture': async on => { mgr.setCapture(!!on); return true; }, 'chrome.io.tabUrl': async tab => mgr.tabUrl(tab), 'chrome.io.readClipboard': async () => calls.clip,
    'license.info': async () => lm.info(), 'license.activate': async t => lm.activate(t), 'license.sync': async () => lm.info(),
    'contact.whatsapp': async () => { calls.wa++; return {}; }, 'contact.telegram': async () => { calls.tg++; return { copied: true }; }, 'contact.copyDevice': async () => { calls.copyDev++; return lm.deviceCode(); },
    'app.info': async () => ({ version: '0.2.0' }), 'app.notify': async (t, b) => { calls.notify.push([t, b]); return true; }, 'app.fullscreen': async on => { calls.fullscreen.push(!!on); return !!on; }
  };

  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 1320, height: 860 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
  page.on('console', c => { if (c.type() === 'error' && !/favicon|ERR_FILE_NOT_FOUND/.test(c.text())) errors.push('CONSOLE ' + c.text()); });
  await page.exposeFunction('__api', async (p, args) => { try { return { v: await impl[p](...args) }; } catch (e) { return { err: String(e && e.message || e) }; } });
  await page.addInitScript(({ paths, opts }) => {
    const root = { chrome: { io: {} }, license: {}, contact: {}, app: {} };
    paths.forEach(p => { const parts = p.split('.'); let o = root; parts.slice(0, -1).forEach(k => { o = o[k]; }); o[parts[parts.length - 1]] = async (...a) => { const r = await window.__api(p, a); if (r.err) throw new Error(r.err); return r.v; }; });
    root.onOpenUrl = () => () => {}; root.chrome.onLog = () => () => {}; root.chrome.onDisconnected = () => () => {};
    window.prbot = root; window.__prbotTestOpts = opts;
  }, { paths: Object.keys(impl), opts: { prUrl: m.prUrl, prHost: m.prHost, igHost: m.igHost, maxTasks: 2 } });
  const shot = async n => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, n + '.png') }); };
  const txt = sel => page.$eval(sel, e => e.textContent);
  const toggle = id => page.click('label:has(#' + id + ')');
  const setv = async (id, v) => { await page.fill('#' + id, String(v)); await page.dispatchEvent('#' + id, 'change'); };
  const vis = sel => page.$eval(sel, e => !e.hidden && e.getClientRects().length > 0);

  // =============== 1. demarrage : licence absente -> section Licence, Start refuse
  await page.goto(INDEX); await page.waitForTimeout(500);
  ck('titre de la fenêtre', (await page.title()) === 'TurboPR PC');
  ck('logo OneSpace complet dans l’en-tête (image chargée)', await page.$eval('.brand img', i => i.complete && i.naturalWidth >= 64 && /logo-mark/.test(i.src)));
  ck('sans licence : la section Licence s’ouvre d’elle-même', await vis('#vLicense'));
  ck('puce licence : « Licence requise », voyant non vert', (await txt('#licChipT')) === 'Licence requise' && (await page.getAttribute('#licLed', 'data-s')) !== 'ok', (await txt('#licChipT')) + ' / ' + (await page.getAttribute('#licLed', 'data-s')));
  ck('code appareil de ce PC affiché (TB-…)', (await txt('#devCode')) === 'TB-' + V.codes.dev1, await txt('#devCode'));
  await page.click('#nav button[data-view=bot]'); await page.click('#bStart'); await page.waitForTimeout(300);
  ck('« Démarrer » sans licence : renvoyé vers Licence, Chrome jamais ouvert', (await vis('#vLicense')) && calls.open === 0 && calls.sends === 0);
  await shot('01-licence');

  // ---- jeton : refus puis acceptation
  await page.fill('#tokenBox', 'jeton invalide'); await page.click('#bActivate'); await page.waitForTimeout(300);
  ck('jeton illisible : message d’erreur rouge', /illisible|invalide/i.test(await txt('#tokenMsg')) && (await page.$eval('#tokenMsg', e => e.classList.contains('bad'))));
  await page.fill('#tokenBox', tok('until_2030_dev2')); await page.click('#bActivate'); await page.waitForTimeout(300);
  ck('jeton d’un autre appareil : message clair', /autre appareil/i.test(await txt('#tokenMsg')), await txt('#tokenMsg'));
  calls.clip = tok('until_2030_dev1'); await page.click('#bPaste'); await page.waitForTimeout(200);
  ck('bouton Coller : le jeton arrive dans la case', (await page.inputValue('#tokenBox')) === tok('until_2030_dev1'));
  await page.click('#bActivate'); await page.waitForTimeout(600);
  ck('jeton valide : « accepté », vert', /accepté/i.test(await txt('#tokenMsg')) && (await page.$eval('#tokenMsg', e => e.classList.contains('ok'))), await txt('#tokenMsg'));
  ck('puce licence : active avec durée, voyant vert', /^Licence · \d+ j/.test(await txt('#licChipT')) && (await page.getAttribute('#licLed', 'data-s')) === 'ok', await txt('#licChipT'));
  ck('la case jeton est vidée après succès', (await page.inputValue('#tokenBox')) === '');
  await page.click('#bWa'); await page.click('#bTg'); await page.click('#bCopyDev'); await page.waitForTimeout(200);
  ck('boutons WhatsApp / Telegram / Copier le code appellent l’application', calls.wa === 1 && calls.tg === 1 && calls.copyDev === 1);
  ck('messages de confirmation WhatsApp / Telegram', /WhatsApp ouvert/.test(await txt('#contactMsg')) || /Telegram ouvert/.test(await txt('#contactMsg')));
  await shot('02-licence-ok');

  // =============== 2. reglages
  await page.click('#nav button[data-view=settings]');
  const get = id => page.inputValue('#' + id);
  ck('réglages par défaut : écart 3–6, pause 40 / 60–120, limite 0', (await get('sMinGap')) === '3' && (await get('sMaxGap')) === '6' && (await get('sPauseEvery')) === '40' && (await get('sPauseMin')) === '60' && (await get('sPauseMax')) === '120' && (await get('sMaxDay')) === '0');
  ck('vitesse par défaut : Rapide', (await txt('#kName')) === 'Rapide' && (await page.getAttribute('#kSpeed', 'aria-valuenow')) === '3');
  await setv('sMinGap', 9); await setv('sMaxGap', 4);
  ck('écart max ramené au min (9 / 9)', (await get('sMinGap')) === '9' && (await get('sMaxGap')) === '9', (await get('sMinGap')) + '/' + (await get('sMaxGap')));
  await setv('sMaxDay', 999999); ck('limite bornée à 100000', (await get('sMaxDay')) === '100000');
  await setv('sMaxDay', 0);
  await page.click('#lvls button:nth-child(5)'); ck('niveau Ultra Pro par clic', (await txt('#kName')) === 'Ultra Pro');
  await page.focus('#kSpeed'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); ck('bouton rotatif : flèches bas ×2 → Rapide', (await txt('#kName')) === 'Rapide');
  await page.keyboard.press('Home'); ck('bouton rotatif : Début → Prudent', (await txt('#kName')) === 'Prudent');
  await page.$eval('#kSpeed', e => e.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true }))); ck('bouton rotatif : molette → Normal', (await txt('#kName')) === 'Normal');
  await page.click('#lvls button:nth-child(3)');
  await setv('sMinGap', 1); await setv('sMaxGap', 2); await setv('sPauseEvery', 0);
  await toggle('sKindLike'); ck('J’aime décoché : le canal du rack suit', !(await page.isChecked('#rkLike')));
  await toggle('sKindLike'); ck('J’aime recoché : le canal suit', await page.isChecked('#rkLike'));
  ck('TikTok / X / Facebook : désactivés (non gérés sur PC)', await page.$$eval('.rack .ch.off input, .sw.dis input', l => l.length >= 4 && l.every(i => i.disabled)));
  await page.click('#sSkin button[data-skin=gamer]'); ck('apparence Gamer appliquée', (await page.getAttribute('html', 'data-skin')) === 'gamer' && await vis('#gamer'));
  await shot('03-reglages-gamer');
  await page.click('#bSkin'); ck('bouton « Mode pro » : retour à Pro', (await page.getAttribute('html', 'data-skin')) === 'pro' && !(await vis('#gamer')));
  await page.reload(); await page.waitForTimeout(500);
  await page.click('#nav button[data-view=settings]');
  ck('réglages conservés après rechargement', (await get('sMinGap')) === '1' && (await get('sMaxGap')) === '2' && (await get('sPauseEvery')) === '0' && (await txt('#kName')) === 'Rapide');
  await page.click('#sMode button[data-mode=integrated]'); await page.waitForTimeout(200);
  ck('mode fenêtre intégrée : 2 <webview> créées, boutons Chrome cachés', (await page.$$('#stageBody webview')).length === 2 && !(await vis('#chromeRow')));
  await page.click('#sMode button[data-mode=chrome]'); await page.waitForTimeout(200);
  ck('retour mode Chrome : boutons Chrome visibles, webviews cachées', (await vis('#chromeRow')) && await page.$$eval('#stageBody webview', l => l.every(w => w.style.display === 'none')));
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
  ck('Agrandir : l’aperçu prend presque toute la fenêtre', await page.$eval('#app', e => e.classList.contains('maxed')) && box1[0] > 1200 && box1[1] > 600 && box1[0] > box0[0] * 1.5, JSON.stringify([box0, box1]));
  ck('Agrandir : les autres panneaux sont cachés, la barre du haut reste', !(await vis('#pPrep')) && !(await vis('#nav')) && (await vis('#bStart')));
  await page.waitForTimeout(1300); ck('Agrandir : captures en meilleure qualité (75)', calls.shots.includes(75), JSON.stringify(calls.shots.slice(-4)));
  await shot('05-agrandi');
  await page.keyboard.press('Escape'); await page.waitForTimeout(250);
  ck('Échap : retour à la vue normale', !(await page.$eval('#app', e => e.classList.contains('maxed'))) && (await vis('#pPrep')));
  await page.keyboard.press('F11'); await page.waitForTimeout(250);
  ck('F11 : plein écran demandé à l’application + aperçu agrandi', calls.fullscreen[calls.fullscreen.length - 1] === true && await page.$eval('#app', e => e.classList.contains('maxed')));
  await page.keyboard.press('Escape'); await page.waitForTimeout(250);
  ck('Échap : quitte aussi le plein écran', calls.fullscreen[calls.fullscreen.length - 1] === false && !(await page.$eval('#app', e => e.classList.contains('maxed'))));
  await page.dblclick('.stage .sh', { position: { x: 330, y: 12 } }); await page.waitForTimeout(200);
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
    if (!sawCursor) sawCursor = await mgr.send('pr', 'Runtime.evaluate', { expression: '!!document.getElementById("__prbot_cursor")', returnByValue: true }).then(x => !!x.result.value).catch(() => false);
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
  ck('console : lignes du journal affichées', /Démarrage|Commencer|Lien/.test(await txt('#conBox')) && (await txt('#logBox')).split('\n').length >= 8);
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

  ck('aucune erreur JavaScript dans la fenêtre', errors.length === 0, errors.slice(0, 3).join(' | '));
  try { if (mgr) await mgr.quitBrowser(); } catch (e) { /* ignore */ }
  await browser.close(); m.close();
  console.log('\nInterface (vraie page + vrai robot + vrai Chromium + faux sites) : ' + (pass + fail) + ' vérifications, ' + fail + ' échec(s)');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('EXCEPTION', e && e.stack || e); process.exit(2); });
