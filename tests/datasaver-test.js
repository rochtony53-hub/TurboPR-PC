/* Économiseur de données : règles pures (core/datasaver.js). Sans Playwright : tourne dans « npm run test:unit » (CI Windows). La partie navigateur est dans datasaver-e2e-test.js. */
'use strict';
const DS = require('../core/datasaver.js');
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

console.log(`\nÉconomiseur de données (règles) : ${pass} vérifications, ${fail} échec(s)`);
process.exit(fail ? 1 : 0);
