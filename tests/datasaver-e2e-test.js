/* Économiseur de données : session Electron (EmbeddedManager), Chrome (CDP Network.setBlockedURLs) et Chromium réel. Demande Playwright (npm test, pas test:unit). */
'use strict';
const { chromium } = require('playwright');
const { EmbeddedManager } = require('../core/embedded.js');
const { ChromeManager } = require('../core/cdp.js');
const { makeElectron } = require('./fake-electron.js');
let pass = 0, fail = 0;
function ck(name, cond, extra) { if (cond) pass++; else { fail++; console.log('  ✗ ECHEC : ' + name + (extra !== undefined ? '  → ' + extra : '')); } }

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  // ---- navigateur intégré : le filtre webRequest suit setSaver
  {
    const { E, win, log } = makeElectron(browser);
    const mgr = new EmbeddedManager({ electron: E, getWindow: () => win, prUrl: 'about:blank', igUrl: 'about:blank', gate: () => '', version: '33.2.1' });
    await mgr.launch();
    const parts = Object.keys(log.ses);
    ck('un filtre de requêtes par partition (3 : PR.SOCIAL, Instagram, TikTok)', parts.length === 3 && parts.every(p => typeof log.ses[p].wr === 'function'), parts.join(','));
    const igPart = parts.find(p => /ig|insta/i.test(p)) || parts[1];
    const run = (p, d) => new Promise(r => log.ses[p].wr(d, res => r(res.cancel)));
    const img = { url: 'https://scontent-cdg4-1.cdninstagram.com/v/t51/1_n.jpg', resourceType: 'image' };
    ck('économiseur éteint : rien n’est coupé', (await run(igPart, img)) === false);
    await mgr.setSaver(true);
    ck('économiseur allumé : la photo Instagram est coupée', (await run(igPart, img)) === true);
    ck('économiseur allumé : la vidéo est coupée', (await run(igPart, { url: 'https://scontent.cdninstagram.com/o1/v/t16/f1/a.mp4', resourceType: 'media' })) === true);
    ck('économiseur allumé : le script Instagram passe', (await run(igPart, { url: 'https://static.cdninstagram.com/rsrc.php/app.js', resourceType: 'script' })) === false);
    await mgr.setSaver(false);
    ck('économiseur éteint de nouveau : la photo passe', (await run(igPart, img)) === false);
  }
  // ---- Chrome (CDP) : setSaver envoie Network.setBlockedURLs aux deux onglets
  {
    const sent = [];
    const cm = Object.create(ChromeManager.prototype);
    cm.log = () => {}; cm.isConnected = () => true; cm._tab = async k => ({ sessionId: 'S-' + k });
    cm.client = { send: async (m, p, sid) => { sent.push([m, p, sid]); return {}; } };
    await cm.setSaver(true);
    const blk = sent.filter(x => x[0] === 'Network.setBlockedURLs');
    ck('CDP : 2 onglets reçoivent des motifs à bloquer', blk.length === 2 && blk.every(x => x[1].urls.length > 0), JSON.stringify(sent.map(x => x[0])));
    ck('CDP : Network.enable envoyé avant', sent.filter(x => x[0] === 'Network.enable').length === 2);
    sent.length = 0; cm.tabs = { pr: {}, ig: {}, tt: {} }; await cm.setSaver(true);
    ck('CDP : l’onglet TikTok (s’il existe) reçoit aussi les motifs (3 onglets)', sent.filter(x => x[0] === 'Network.setBlockedURLs').length === 3 && sent.some(x => x[2] === 'S-tt'), JSON.stringify(sent.map(x => x[2])));
    cm.tabs = null; sent.length = 0; await cm.setSaver(false);
    ck('CDP : économiseur éteint → liste vide', sent.filter(x => x[0] === 'Network.setBlockedURLs').every(x => x[1].urls.length === 0) && sent.length === 4);
    const cm2 = Object.create(ChromeManager.prototype); cm2.log = () => {}; cm2.isConnected = () => false;
    let thrown = false; try { await cm2.setSaver(true); } catch (e) { thrown = true; }
    ck('CDP : déconnecté → aucune exception', !thrown);
    const cm3 = Object.create(ChromeManager.prototype); cm3.log = () => {}; cm3.isConnected = () => true; cm3._tab = async () => { throw new Error('pas d’onglet'); }; cm3.client = {};
    thrown = false; try { await cm3.setSaver(true); } catch (e) { thrown = true; }
    ck('CDP : onglet introuvable → erreur journalisée, pas levée', !thrown);
  }
  // ---- Chromium réel : Network.setBlockedURLs coupe vraiment les requêtes qui correspondent
  {
    const http = require('http'); let hits = { img: 0, vid: 0 };
    const srv = http.createServer((q, r) => { if (q.url.startsWith('/a.jpg')) { hits.img++; r.writeHead(200, { 'content-type': 'image/gif' }); r.end(Buffer.from('R0lGODlhAQABAAAAACw=', 'base64')); } else if (q.url.startsWith('/b.mp4')) { hits.vid++; r.writeHead(200, { 'content-type': 'video/mp4' }); r.end('x'); } else { r.writeHead(200, { 'content-type': 'text/html' }); r.end('<img src="/a.jpg"><video src="/b.mp4" preload="auto"></video>'); } }).listen(0);
    const port = srv.address().port, ctx = await browser.newContext(), pg = await ctx.newPage(), cdp = await ctx.newCDPSession(pg);
    await cdp.send('Network.enable'); await cdp.send('Network.setBlockedURLs', { urls: ['*.mp4*', '*.jpg*'] });
    await pg.goto('http://127.0.0.1:' + port + '/'); await pg.waitForTimeout(800);
    ck('Chromium réel : image et vidéo bloquées par les motifs', hits.img === 0 && hits.vid === 0, JSON.stringify(hits));
    await cdp.send('Network.setBlockedURLs', { urls: [] }); await pg.reload(); await pg.waitForTimeout(800);
    ck('Chromium réel : motifs vidés → l’image repasse', hits.img >= 1, JSON.stringify(hits));
    srv.close(); await ctx.close();
  }
  await browser.close();
  console.log(`\nÉconomiseur de données (navigateurs) : ${pass} vérifications, ${fail} échec(s)`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
