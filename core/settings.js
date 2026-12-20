/* PR Bot PC : paramètres, mêmes réglages et mêmes valeurs par défaut que l'APK TurboPR (Prefs.java), pour ce que la version PC sait faire
 * (Instagram : abonnement et J'aime sur PR.SOCIAL). Les réseaux TikTok / X / Facebook restent propres à l'APK. */
'use strict';

const DEFAULTS = {
  netIg: true,            // Instagram (seul réseau géré par la version PC)
  kindFollow: true,       // Abonnement
  kindLike: true,         // J'aime
  speed: 2,               // 1 Prudent · 2 Normal · 3 Rapide · 4 Turbo · 5 Ultra Pro (identique à l'APK)
  maxPerDay: 0,           // 0 = illimité
  minGapS: 3, maxGapS: 6, // attente aléatoire entre deux tâches (secondes)
  pauseEvery: 40,         // pause de repos toutes les N tâches (0 = jamais)
  pauseMinS: 60, pauseMaxS: 120,
  cursor: true,           // curseur visible dans le navigateur
  browser: 'auto',        // auto | Chrome | Edge | Brave
  onTop: false,           // fenêtre du robot toujours au-dessus
  sound: true,            // petit bip à la fin / en cas d'arrêt
  theme: 'gamer'          // gamer | studio
};
const SPEED_NAMES = ['Prudent', 'Normal', 'Rapide', 'Turbo', 'Ultra Pro'];
const SPEED_FACTOR = [0.65, 1.0, 1.5, 2.2, 3.0];       // identique à Prefs.speedFactor (plus grand = plus rapide)
const NETWORKS = [
  { key: 'netIg', label: 'Instagram', ok: true },
  { key: 'netTt', label: 'TikTok', ok: false },
  { key: 'netX', label: 'X', ok: false },
  { key: 'netFb', label: 'Facebook', ok: false }
];

function clamp(v, lo, hi) { v = Math.round(Number(v)); if (!isFinite(v)) return lo; return Math.max(lo, Math.min(hi, v)); }

/** Valide / corrige un objet de paramètres (jamais d'exception) ; les clés inconnues sont ignorées. */
function normalize(o) {
  const s = Object.assign({}, DEFAULTS), x = o && typeof o === 'object' ? o : {};
  for (const k of ['netIg', 'kindFollow', 'kindLike', 'cursor', 'onTop', 'sound']) if (typeof x[k] === 'boolean') s[k] = x[k];
  if (x.speed != null) s.speed = clamp(x.speed, 1, 5);
  if (x.maxPerDay != null) s.maxPerDay = clamp(x.maxPerDay, 0, 100000);
  if (x.minGapS != null) s.minGapS = clamp(x.minGapS, 1, 3600);
  if (x.maxGapS != null) s.maxGapS = clamp(x.maxGapS, 1, 7200);
  if (s.maxGapS < s.minGapS) s.maxGapS = s.minGapS;
  if (x.pauseEvery != null) s.pauseEvery = clamp(x.pauseEvery, 0, 10000);
  if (x.pauseMinS != null) s.pauseMinS = clamp(x.pauseMinS, 1, 3600);
  if (x.pauseMaxS != null) s.pauseMaxS = clamp(x.pauseMaxS, 1, 7200);
  if (s.pauseMaxS < s.pauseMinS) s.pauseMaxS = s.pauseMinS;
  if (['auto', 'Chrome', 'Edge', 'Brave'].includes(x.browser)) s.browser = x.browser;
  if (['gamer', 'studio'].includes(x.theme)) s.theme = x.theme;
  return s;
}

/** Options du robot (core/bot.js) à partir des paramètres. remainingToday = tâches encore permises aujourd'hui (null = illimité). */
function botOptions(s, remainingToday) {
  const f = SPEED_FACTOR[clamp(s.speed, 1, 5) - 1];
  let max = 0;
  if (remainingToday != null) max = Math.max(1, remainingToday);
  return { follow: !!(s.netIg && s.kindFollow), like: !!(s.netIg && s.kindLike), speed: 1 / f, maxTasks: max,
    gapMin: s.minGapS, gapMax: s.maxGapS, pauseEvery: s.pauseEvery, pauseMin: s.pauseMinS, pauseMax: s.pauseMaxS };
}

module.exports = { DEFAULTS, SPEED_NAMES, SPEED_FACTOR, NETWORKS, normalize, botOptions, clamp };
