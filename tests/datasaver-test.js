/* Économiseur de données : règles (core/datasaver.js), session Electron (EmbeddedManager) et Chrome (CDP Network.setBlockedURLs). */
'use strict';
const { chromium } = require('playwright');
const DS = require('../core/datasaver.js');
const { EmbeddedManager } = require('../core/embedded.js');
const { ChromeManager } = require('../core/cdp.js');
const { makeElectron } = require('./fake-electron.js');
let pass = 0, fail = 0;
function ck(name, cond, extra) { if (cond) pass++; else { fail++; console.log('  ✗ ECHEC : ' + name + (extra !== undefined ? '  → ' + extra : '')); } }
const IG = 'https://www.instagram.com/someone/';

// ---- règles
const B = (u, t, ig, pg) => DS.shouldBlock(u, t, ig, pg || IG);
ck('photo de contenu Instagram coupée', B('https://scontent-cdg4-1.cdninstagram.com/v/t51.2885-15/123_n.jpg?x=1', 'image', true));
ck('photo fbcdn coupée', B('https://scontent.xx.fbcdn.net/v/t39.30808-6/1_n.jpg', 'image', true));
ck('vidéo (type media) coupée', B('https://scontent.cdninstagram.com/o1/v/t16/f1/m69/abc.mp4', 'media', true));
ck('vidéo .mp4 coupée même hors Instagram', B('https://cdn.exemple.com/clip.mp4', 'xhr', false, 'https://pr.social/tasks'));
ck('flux .m3u8 coupé', B('https://video.xx.fbcdn.net/live/x.m3u8', 'xhr', true));
ck('JS Instagram jamais coupé', !B('https://static.cdninstagram.com/rsrc.php/v3/yY/r/app.js', 'script', true));
ck('CSS Instagram jamais coupé', !B('https://static.cdninstagram.com/rsrc.php/v3/yY/r/style.css', 'stylesheet', true));
ck('icône d’interface (static.cdninstagram.com) jamais coupée', !B('https://static.cdninstagram.com/rsrc.php/v3/y4/r/icon.png', 'image', true));
ck('page HTML Instagram jamais coupée', !B('https://www.instagram.com/someone/', 'mainFrame', true));
ck('appel API Instagram jamais coupé', !B('https://www.instagram.com/graphql/query', 'xhr', true));
ck('images de PR.SOCIAL (pas Instagram) jamais coupées', !B('https://pr.social/img/avatar.png', 'image', false, 'https://pr.social/tasks'));
ck('page de connexion Instagram : images gardées', !B('https://scontent.cdninstagram.com/v/t51/logo.png', 'image', true, 'https://www.instagram.com/accounts/login/'));
ck('page de vérification Instagram : images gardées', !B('https://scontent.cdninstagram.com/v/t51/x.jpg', 'image', true, 'https://www.instagram.com/challenge/abc/'));
const TTP = 'https://www.tiktok.com/@someone', TTV = 'https://www.tiktok.com/@someone/video/7001';
ck('TikTok : photo / avatar coupés sur un profil', B('https://p16-sign-va.tiktokcdn.com/obj/tos-x/a~tplv-image.jpeg?x=1', 'image', true, TTP));
ck('TikTok : photo coupée aussi sur une page vidéo', B('https://p16-sign-va.tiktokcdn.com/obj/tos-x/b.webp', 'image', true, TTV));
ck('TikTok : vidéo coupée sur un profil (inutile pour « Suivre »)', B('https://v16-webapp.tiktok.com/video/tos/x', 'media', true, TTP));
ck('TikTok : vidéo GARDÉE sur la page vidéo (le lecteur ne plante pas)', !B('https://v16-webapp.tiktok.com/video/tos/x', 'media', true, TTV));
ck('TikTok : interface (lf16-…) jamais coupée', !B('https://lf16-tiktok-common.ibytedtos.com/obj/a.png', 'image', true, TTP) && !B('https://lf16-cdn.tiktokcdn.com/a.png', 'image', true, TTP));
ck('TikTok : scripts et pages jamais coupés', !B('https://sf16-website-login.neutral.ttwstatic.com/obj/app.js', 'script', true, TTP) && !B('https://www.tiktok.com/@someone', 'mainFrame', true, TTP));
ck('adresse invalide : jamais d’exception', B('pas une url', 'image', true) === false || B('pas une url', 'image', true) === true);
for (const ig of [true, false]) { const pat = DS.blockedPatterns(ig); ck('motifs CDP (' + (ig ? 'ig' : 'pr') + ') : liste non vide de chaînes', Array.isArray(pat) && pat.length > 0 && pat.every(x => typeof x === 'string' && x.length > 2)); }
ck('motifs Instagram : images + vidéos ; PR.SOCIAL : vidéos seulement', DS.blockedPatterns(true).length > DS.blockedPatterns(false).length);

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  // ---- navigateur intégré : le filtre webRequest suit setSaver
  {
    const { E, win, log } = makeElectron(browser);
    const mgr = new EmbeddedManager({ electron: E, getWindow: () => win, prUrl: 'about:blank', igUrl: 'about:blank', gate: () => '', version: '33.2.1' });
    await mgr.launch();
    const parts = Object.keys(log.ses);
    ck('un filtre de requêtes par partition (2)', parts.length === 2 && parts.every(p => typeof log.ses[p].wr === 'function'), parts.join(','));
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
    sent.length = 0; await cm.setSaver(false);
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
  console.log(`\nÉconomiseur de données : ${pass} vérifications, ${fail} échec(s)`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
