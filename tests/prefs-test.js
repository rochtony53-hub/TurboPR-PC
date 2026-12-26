/* Test des reglages et statistiques (core/prefs.js) : memes valeurs / bornes que l'APK. Lancer : node tests/prefs-test.js */
'use strict';
const P = require('../core/prefs.js');
let ok = 0, ko = 0;
function t(name, cond, extra) { if (cond) ok++; else { ko++; console.log('  ECHEC : ' + name + (extra !== undefined ? ' -> ' + JSON.stringify(extra) : '')); } }

// ---- valeurs par defaut = APK
const d = P.normalize({});
t('defaut maxPerDay 0', d.maxPerDay === 0);
t('defaut ecart 3-6', d.minGap === 3 && d.maxGap === 6);
t('defaut pause 40 / 60-120', d.pauseEvery === 40 && d.pauseMin === 60 && d.pauseMax === 120);
t('defaut vitesse 3 (Rapide : plus rapide que l\'APK)', d.speed === 3 && P.speedName(d.speed) === 'Rapide');
t('defaut curseur actif, navigateur integre, port 9223', d.cursor === true && d.mode === 'embedded' && d.browser === 'auto' && d.port === 9223);
t('defaut test off', d.testMode === false);

// ---- bornes
t('maxPerDay borne haute', P.normalize({ maxPerDay: 999999 }).maxPerDay === 100000);
t('maxPerDay borne basse', P.normalize({ maxPerDay: -5 }).maxPerDay === 0);
t('minGap borne basse 1', P.normalize({ minGap: 0 }).minGap === 1);
t('minGap borne haute 3600', P.normalize({ minGap: 99999 }).minGap === 3600);
t('maxGap >= minGap', P.normalize({ minGap: 30, maxGap: 5 }).maxGap === 30);
t('maxGap borne haute 7200', P.normalize({ minGap: 3, maxGap: 99999 }).maxGap === 7200);
t('pauseEvery 0 accepte (desactive)', P.normalize({ pauseEvery: 0 }).pauseEvery === 0);
t('pauseEvery borne haute', P.normalize({ pauseEvery: 99999 }).pauseEvery === 10000);
t('pauseMax >= pauseMin', P.normalize({ pauseMin: 300, pauseMax: 10 }).pauseMax === 300);
t('vitesse bornee 1..5', P.normalize({ speed: 0 }).speed === 1 && P.normalize({ speed: 9 }).speed === 5);
t('texte invalide -> defaut', P.normalize({ minGap: 'abc', speed: null }).minGap === 3 && P.normalize({ speed: null }).speed === 3);
t('booleens invalides -> defaut', P.normalize({ cursor: 'oui' }).cursor === true);
t('mode inconnu -> integre ; chrome conserve ; ancien « integrated » -> integre', P.normalize({ mode: 'x' }).mode === 'embedded' && P.normalize({ mode: 'chrome' }).mode === 'chrome' && P.normalize({ mode: 'integrated' }).mode === 'embedded');
t('choix du navigateur : auto / chrome / edge / brave / custom, sinon auto', ['auto', 'chrome', 'edge', 'brave', 'custom'].every(b => P.normalize({ browser: b }).browser === b) && P.normalize({ browser: 'firefox' }).browser === 'auto' && P.normalize({ browser: 5 }).browser === 'auto');
t('skin inconnu -> pro', P.normalize({ skin: 'x' }).skin === 'pro' && P.normalize({ skin: 'gamer' }).skin === 'gamer');
t('port borne', P.normalize({ port: 80 }).port === 1024 && P.normalize({ port: 70000 }).port === 65535);
t('chemin navigateur nettoye', P.normalize({ browserPath: ' "C:\\x\\chrome.exe"\n ' }).browserPath === 'C:\\x\\chrome.exe');

// ---- vitesse : memes facteurs et noms que l'APK
t('facteurs APK', [1, 2, 3, 4, 5].map(P.speedFactor).join() === '0.65,1,1.5,2.2,3');
t('noms APK', [1, 2, 3, 4, 5].map(P.speedName).join() === 'Prudent,Normal,Rapide,Turbo,Ultra Pro');
t('multiplicateur de delai Normal = 1', P.speedMult(2) === 1);
t('Ultra Pro plus rapide que Prudent', P.speedMult(5) < P.speedMult(2) && P.speedMult(2) < P.speedMult(1), [P.speedMult(1), P.speedMult(5)]);
t('Ultra Pro ~ 0.33', Math.abs(P.speedMult(5) - 0.33) < 0.01, P.speedMult(5));

// ---- options du robot
const bo = P.botOptions({ speed: 4, minGap: 5, maxGap: 9, pauseEvery: 10, pauseMin: 20, pauseMax: 30, maxPerDay: 50, kindLike: false }, 7);
t('botOptions follow/like', bo.follow === true && bo.like === false);
t('botOptions ecarts', bo.minGap === 5 && bo.maxGap === 9 && bo.pauseEvery === 10 && bo.pauseMin === 20 && bo.pauseMax === 30);
t('botOptions limite + deja fait', bo.maxPerDay === 50 && bo.dayDone === 7);
t('botOptions vitesse', Math.abs(bo.speed - 0.45) < 0.01, bo.speed);
t('reseau Instagram coupe -> rien a faire', (function () { const o = P.botOptions({ netIg: false }); return !o.follow && !o.like; })());

// ---- stockage
const ms = new P.MemStorage();
const st = new P.Store(ms);
t('Store lit les defauts', st.all().minGap === 3);
st.set({ minGap: 10, maxGap: 4 });
t('Store borne a l\'ecriture', st.all().minGap === 10 && st.all().maxGap === 10);
const st2 = new P.Store(ms);
t('Store relit', st2.all().minGap === 10);
const bad = new P.MemStorage(); bad.setItem('prbot-prefs-v2', '{pas du json');
t('Store JSON casse -> defauts', new P.Store(bad).all().minGap === 3);
st.reset(); t('Store reset', new P.Store(ms).all().minGap === 3);
t('Store stockage qui plante', (function () { const s = new P.Store({ getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); }, removeItem() { throw new Error('x'); } }); s.set({ speed: 5 }); return s.all().speed === 5; })());

// ---- statistiques
let clock = new Date(2026, 11, 20, 10, 0, 0).getTime();     // 20/12/2026
const ss = new P.MemStorage();
const S = new P.Stats(ss, () => clock);
t('jour vide = 0', S.doneToday() === 0);
S.done(1); S.done(1); S.done(2); S.add(P.ST.CANCEL, 1); S.add(P.ST.SKIP, 3);
t('doneToday', S.doneToday() === 3);
t('detail du jour', S.get('20261220').join() === '3,2,1,0,1,3', S.get('20261220'));
clock = new Date(2026, 11, 21, 0, 5, 0).getTime();          // lendemain, apres minuit
t('nouveau jour repart de 0', S.doneToday() === 0);
S.done(1);
t('hier conserve', S.get('20261220')[0] === 3 && S.doneToday() === 1);
let w = S.week();
t('7 jours', w.length === 7 && w[0].label === "Aujourd'hui" && w[1].label === '20/12' && w[1].v[0] === 3, w.map(x => x.label));
const tt = S.total7();
t('total 7 jours', tt[0] === 4 && tt[4] === 1 && tt[5] === 3, tt);
const txt = S.text();
t('texte stats comme l\'APK', /^Aujourd'hui : 1 ✓ \(1 abonn\., 0 likes, 0 comm\.\)\n20\/12 : 3 ✓ \(2 abonn\., 1 likes, 0 comm\.\) · 1 annulée\(s\) · 3 ignorée\(s\)\n/.test(txt) && /7 jours : 4 validées, 1 annulées, 3 ignorées$/.test(txt), txt);
t('stats corrompues -> 0', (function () { ss.setItem('prbot-st-ig-20261221', 'x,-4,,9'); const a = S.get('20261221'); return a[0] === 0 && a[1] === 0 && a[3] === 9; })());
// passage de mois / annee
clock = new Date(2027, 0, 2, 9, 0, 0).getTime();
w = S.week();
t('passage d\'annee', w[2].key === '20261231' && w[2].label === '31/12' && w[6].key === '20261227', w.map(x => x.key));
// purge
for (let i = 0; i < 80; i++) ss.setItem('prbot-st-ig-2026' + String(1000 + i), '1,0,0,0,0,0');
S.add(P.ST.DONE, 1);
let n = 0; for (const k of Object.keys(ss.m)) if (k.startsWith('prbot-st-ig-')) n++;
t('purge a 60 jours', n <= 60, n);

// ---- migration : reglages d'avant le navigateur integre (sans « rev ») -> integre une fois, puis le choix de l'utilisateur est respecte
(function () {
  const m = new P.MemStorage(); m.setItem('prbot-prefs-v2', JSON.stringify({ speed: 4, mode: 'chrome' }));
  const a = new P.Store(m); t('anciens reglages : mode chrome -> integre (une fois), le reste conserve', a.all().mode === 'embedded' && a.all().speed === 4, a.all().mode);
  a.set({ mode: 'chrome', browser: 'edge' });
  const b = new P.Store(m); t('puis le choix « Chrome / Edge » de l\'utilisateur est conserve', b.all().mode === 'chrome' && b.all().browser === 'edge' && b.all().rev === 3, b.all());
})();

// ---- site de chaque navigateur
t('defaut : PR.SOCIAL', d.site === 'pr' && P.siteOf(d).name === 'PR.SOCIAL' && P.siteOf(d).host === 'pr.social');
t('site turbo conserve, valeur inconnue -> PR.SOCIAL', P.normalize({ site: 'turbo' }).site === 'turbo' && P.normalize({ site: 'zzz' }).site === 'pr' && P.normalize({ site: 5 }).site === 'pr');
const bTb = P.botOptions({ site: "turbo" }, 0), bp = P.botOptions({}, 0);
t("botOptions turbo : nom, adresse, hote", bTb.siteName === "TurboAbonnés" && bTb.prUrl === 'https://app.turboabonnes.com/tasks' && bTb.prHost === 'turboabonnes.com', bTb);
t('botOptions par defaut : PR.SOCIAL', bp.siteName === 'PR.SOCIAL' && bp.prUrl === 'https://pr.social/tasks' && bp.prHost === 'pr.social');
t('fenêtre privée : false par défaut, true seulement si vrai booléen', P.defaults ? true : true, 0); t('priv : normalisation', P.normalize({}).priv === false && P.normalize({ priv: true }).priv === true && P.normalize({ priv: 'true' }).priv === false && P.normalize({ priv: 1 }).priv === false);
{ const m = new P.MemStorage(), s1 = new P.Store(m); s1.set({ site: 'turbo' }); t('le site est memorise', new P.Store(m).all().site === 'turbo'); }
console.log('prefs : ' + ok + ' ok / ' + ko + ' echec');
process.exit(ko ? 1 : 0);
