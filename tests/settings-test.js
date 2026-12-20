/* Réglages (mêmes valeurs par défaut et mêmes limites que l'APK) + rythme du robot (attente entre tâches, pause de repos). */
'use strict';
const Settings = require('../core/settings.js');
const { Bot } = require('../core/bot.js');
let pass = 0, fail = 0;
function ck(name, cond, extra) { if (cond) pass++; else { fail++; console.log('  ✗ ECHEC : ' + name + (extra !== undefined ? '  → ' + extra : '')); } }

(async () => {
  const D = Settings.DEFAULTS;
  ck('valeurs par défaut = APK (illimité, 3–6 s, pause /40 tâches de 60–120 s, vitesse Normal, curseur)', D.maxPerDay === 0 && D.minGapS === 3 && D.maxGapS === 6 && D.pauseEvery === 40 && D.pauseMinS === 60 && D.pauseMaxS === 120 && D.speed === 2 && D.cursor === true);
  ck('5 niveaux de vitesse comme l’APK', Settings.SPEED_NAMES.join() === 'Prudent,Normal,Rapide,Turbo,Ultra Pro' && Settings.SPEED_FACTOR.join() === '0.65,1,1.5,2.2,3');
  ck('normalize(null / absurde) → défauts', JSON.stringify(Settings.normalize(null)) === JSON.stringify(D) && JSON.stringify(Settings.normalize('x')) === JSON.stringify(D));
  const n = Settings.normalize({ speed: 99, maxPerDay: -5, minGapS: 0, maxGapS: 0, pauseEvery: 'abc', pauseMinS: 500, pauseMaxS: 10, browser: 'Netscape', theme: 'rose', cursor: 'oui', inconnu: 1 });
  ck('vitesse bornée 1..5', n.speed === 5 && Settings.normalize({ speed: 0 }).speed === 1);
  ck('limite/jour négative → 0 (illimité) ; attente min ≥ 1', n.maxPerDay === 0 && n.minGapS === 1);
  ck('attente max jamais sous le min ; pause max jamais sous le min', n.maxGapS >= n.minGapS && n.pauseMaxS >= n.pauseMinS && n.pauseMinS === 500);
  ck('valeur non numérique → plancher', n.pauseEvery === 0);
  ck('navigateur / thème inconnus ignorés ; booléen invalide ignoré ; clé inconnue absente', n.browser === 'auto' && n.theme === 'gamer' && n.cursor === true && !('inconnu' in n));
  ck('navigateur Edge accepté', Settings.normalize({ browser: 'Edge' }).browser === 'Edge');

  const o = Settings.botOptions(D, null);
  ck('options du robot : abonnement + J’aime, vitesse Normal = x1, illimité', o.follow && o.like && o.speed === 1 && o.maxTasks === 0 && o.gapMin === 3 && o.gapMax === 6 && o.pauseEvery === 40);
  ck('Prudent = plus lent (x1.54), Ultra Pro = plus rapide (x0.33)', Math.abs(Settings.botOptions({ speed: 1 }, null).speed - 1 / 0.65) < 1e-9 && Math.abs(Settings.botOptions({ speed: 5 }, null).speed - 1 / 3) < 1e-9);
  ck('abonnement seul / J’aime seul', Settings.botOptions({ netIg: true, kindFollow: true, kindLike: false, speed: 2 }, null).like === false && Settings.botOptions({ netIg: true, kindFollow: false, kindLike: true, speed: 2 }, null).follow === false);
  ck('Instagram décoché = rien à faire', !Settings.botOptions({ netIg: false, kindFollow: true, kindLike: true, speed: 2 }, null).follow);
  ck('reste du jour → maxTasks (au moins 1)', Settings.botOptions(D, 7).maxTasks === 7 && Settings.botOptions(D, 0).maxTasks === 1);

  // ---- rythme : attente entre tâches et pause de repos (horloge factice)
  function mk(o) {
    const rec = []; const a = { sleep: async ms => { rec.push(ms); }, now: () => 0 };
    const b = new Bot(a, Object.assign({ rnd: () => 0.5 }, o)); b.running = true; b.rec = rec; return b;
  }
  const sum = b => b.rec.reduce((x, y) => x + y, 0);
  let b = mk({ gapMin: 3, gapMax: 6, pauseEvery: 3, pauseMin: 60, pauseMax: 120 });
  b.stats.done = 1; await b.pace();
  ck('attente entre tâches : 3–6 s (milieu = 5 s, arrondi)', Math.abs(sum(b) - 5000) <= 1000 && sum(b) >= 3000 && sum(b) <= 6000, sum(b));
  b = mk({ gapMin: 3, gapMax: 6, pauseEvery: 3, pauseMin: 60, pauseMax: 120 }); b.stats.done = 3; await b.pace();
  ck('3e tâche : pause de repos 60–120 s (au lieu de l’attente courte)', sum(b) >= 60000 && sum(b) <= 120000 && /Pause de repos/.test(b.journal.join('\n')), sum(b));
  b = mk({ gapMin: 0, gapMax: 0, pauseEvery: 0 }); b.stats.done = 5; await b.pace();
  ck('par défaut du robot (réglages à 0) : aucune attente ajoutée', sum(b) === 0);
  b = mk({ gapMin: 2, gapMax: 2, pauseEvery: 0 }); b.stats.done = 1; await b.pace();
  ck('min = max : attente exacte', sum(b) === 2000);
  b = mk({ gapMin: 5, gapMax: 5, pauseEvery: 0 }); b.stats.done = 1; b.running = true;
  const p = b.pace(); b.running = false; await p;
  ck('arrêt pendant l’attente : elle s’interrompt tout de suite', sum(b) <= 250, sum(b));

  console.log('\nRéglages et rythme : ' + pass + ' vérifications, ' + fail + ' échec(s)');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
