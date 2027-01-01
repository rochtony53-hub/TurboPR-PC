/* PR Bot PC : reglages et statistiques, memes valeurs par defaut et memes bornes que l'APK (Prefs.java).
 * Sans dependance : le stockage est injecte (localStorage dans la fenetre, un objet en test). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PRPrefs = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DEFAULTS = {
    maxPerHour: 0,           // 0 = illimite : pause puis reprise automatique (fenetre glissante de 60 min)
    maxPerDay: 0,            // 0 = illimite
    minGap: 3, maxGap: 6,    // ecart entre deux taches (s)
    pauseEvery: 40, pauseMin: 60, pauseMax: 120,   // pause de protection (toutes les N taches, en s)
    speed: 6,                // 1 Prudent .. 5 Ultra Pro, 6 = Éclair ×3 (3 fois Ultra Pro, defaut depuis 0.5.2)
    dataSaver: true,         // economiseur de donnees : pas d'images Instagram ni de videos pendant que le robot travaille (forfait / connexion lente)
    cursor: true,            // curseur visible
    preview: true,           // apercu en direct (captures de la page Chrome)
    notif: true,             // son / notification de fin
    testMode: false,         // mode test : verifie, n'envoie rien
    netIg: true,             // reseau Instagram
    netTt: true,             // reseau TikTok (Suivre / J'aime) : depuis 0.5.2
    kindFollow: true, kindLike: true,   // (anciens reglages, deduits des 4 cases ci-dessous)
    igFollow: true, igLike: true, ttFollow: true, ttLike: true,   // 4 flux INDEPENDANTS : Instagram (Suivre, J'aime) · TikTok (Suivre, J'aime) — depuis 0.6.2, comme le menu HUD de l'APK
    mode: 'embedded',        // 'embedded' (navigateur INTEGRE, defaut) | 'chrome' (Chrome / Edge / Brave reel, au choix)
    browser: 'auto',         // mode 'chrome' : 'auto' | 'chrome' | 'edge' | 'brave' | 'custom' (chemin dans browserPath)
    rev: 4,                  // version du format : 3 = navigateur integre par defaut ; 4 = vitesse Éclair ×3 par defaut (reglages d'avant : une fois)
    port: 9223,              // port de debogage local (127.0.0.1)
    browserPath: '',         // chemin d'un autre navigateur (vide = Chrome / Edge / Brave auto)
    skin: 'pro',             // 'pro' | 'gamer'
    autoConnect: true,       // reconnecter a Chrome au demarrage si deja ouvert
    priv: false,             // fenetre PRIVEE (navigateur integre : session en memoire ; Chrome : mode incognito) : rien n'est garde a la fermeture
    site: 'pr'               // site des taches de CE navigateur : 'pr' (PR.SOCIAL) | 'turbo' (TurboAbonnes)
  };

  /** Les deux sites de taches (meme robot, memes reglages ; chaque navigateur choisit le sien). */
  var SITES = {
    pr: { key: 'pr', name: 'PR.SOCIAL', short: 'PR', url: 'https://pr.social/tasks', host: 'pr.social' },
    turbo: { key: 'turbo', name: 'TurboAbonn\u00e9s', short: 'TA', url: 'https://app.turboabonnes.com/tasks', host: 'turboabonnes.com' }
  };
  function siteOf(p) { return SITES[p && p.site === 'turbo' ? 'turbo' : 'pr']; }

  var SPEED_NAMES = ['Prudent', 'Normal', 'Rapide', 'Turbo', 'Ultra Pro', '\u00c9clair \u00d73'];
  var SPEED_FACTORS = [0.65, 1.0, 1.5, 2.2, 3.0, 9.0];

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function int(v, d) { var n = parseInt(v, 10); return isFinite(n) ? n : d; }
  function bool(v, d) { return typeof v === 'boolean' ? v : d; }

  function speedFactor(level) { return SPEED_FACTORS[clamp(int(level, DEFAULTS.speed), 1, 6) - 1]; }
  function speedName(level) { return SPEED_NAMES[clamp(int(level, DEFAULTS.speed), 1, 6) - 1]; }
  /** Multiplicateur de delais du robot (plus rapide = delais plus courts). */
  function speedMult(level) { return Math.round(100 / speedFactor(level)) / 100; }

  /** Valide et borne un objet de reglages (memes bornes que Prefs.java). */
  function normalize(o) {
    o = o || {};
    var D = DEFAULTS, r = {};
    r.maxPerHour = clamp(int(o.maxPerHour, D.maxPerHour), 0, 10000);
    r.maxPerDay = clamp(int(o.maxPerDay, D.maxPerDay), 0, 100000);
    r.minGap = clamp(int(o.minGap, D.minGap), 1, 3600);
    r.maxGap = Math.max(r.minGap, clamp(int(o.maxGap, D.maxGap), 1, 7200));
    r.pauseEvery = clamp(int(o.pauseEvery, D.pauseEvery), 0, 10000);
    r.pauseMin = clamp(int(o.pauseMin, D.pauseMin), 1, 3600);
    r.pauseMax = Math.max(r.pauseMin, clamp(int(o.pauseMax, D.pauseMax), 1, 7200));
    r.speed = clamp(int(o.speed, D.speed), 1, 6);
    r.dataSaver = bool(o.dataSaver, D.dataSaver);
    r.cursor = bool(o.cursor, D.cursor); r.preview = bool(o.preview, D.preview); r.notif = bool(o.notif, D.notif);
    r.testMode = bool(o.testMode, D.testMode); r.netIg = bool(o.netIg, D.netIg); r.netTt = bool(o.netTt, D.netTt);
    // 4 flux independants ; reglages d'avant 0.6.2 (reseau + type) : convertis une fois (Instagram/TikTok actif ET type coche)
    var nI = bool(o.netIg, D.netIg), nT = bool(o.netTt, D.netTt), kF = bool(o.kindFollow, D.kindFollow), kL = bool(o.kindLike, D.kindLike);
    r.igFollow = bool(o.igFollow, nI && kF); r.igLike = bool(o.igLike, nI && kL); r.ttFollow = bool(o.ttFollow, nT && kF); r.ttLike = bool(o.ttLike, nT && kL);
    r.netIg = r.igFollow || r.igLike; r.netTt = r.ttFollow || r.ttLike; r.kindFollow = r.igFollow || r.ttFollow; r.kindLike = r.igLike || r.ttLike;
    r.mode = o.mode === 'chrome' ? 'chrome' : 'embedded';
    r.browser = ['auto', 'chrome', 'edge', 'brave', 'custom'].indexOf(o.browser) >= 0 ? o.browser : 'auto';
    r.rev = 4;
    r.port = clamp(int(o.port, D.port), 1024, 65535);
    r.browserPath = typeof o.browserPath === 'string' ? o.browserPath.replace(/[\r\n"]/g, '').trim().slice(0, 400) : '';
    r.skin = o.skin === 'gamer' ? 'gamer' : 'pro';
    r.autoConnect = bool(o.autoConnect, D.autoConnect);
    r.site = o.site === 'turbo' ? 'turbo' : 'pr';
    r.priv = o.priv === true;
    return r;
  }

  /** Options du robot a partir des reglages (follow / like = reseau Instagram actif ET type coche). */
  function botOptions(p, dayDone) {
    p = normalize(p);
    var site = siteOf(p);
    return {
      siteName: site.name, prUrl: site.url, prHost: site.host,
      netIg: p.netIg, netTt: p.netTt,
      igFollow: p.igFollow, igLike: p.igLike, ttFollow: p.ttFollow, ttLike: p.ttLike,
      follow: p.igFollow || p.ttFollow, like: p.igLike || p.ttLike,
      speed: speedMult(p.speed), minGap: p.minGap, maxGap: p.maxGap,
      pauseEvery: p.pauseEvery, pauseMin: p.pauseMin, pauseMax: p.pauseMax,
      maxPerDay: p.maxPerDay, maxPerHour: p.maxPerHour, dayDone: dayDone | 0
    };
  }

  // ---------------------------------------------------------------- stockage
  function Store(storage, key) {
    this.st = storage; this.key = key || 'prbot-prefs-v2'; this.v = null;
  }
  Store.prototype.all = function () {
    if (this.v) return this.v;
    var raw = {};
    try { raw = JSON.parse(this.st.getItem(this.key) || '{}') || {}; } catch (e) { raw = {}; }
    if ((parseInt(raw.rev, 10) || 0) < 4) raw.speed = 6;                      // 0.5.2 : « Éclair ×3 » devient la vitesse par defaut (une fois ; le choix suivant de l'utilisateur est respecte)
    if ((parseInt(raw.rev, 10) || 0) < 3) raw.mode = 'embedded';              // anciens reglages : le navigateur integre devient le choix par defaut (modifiable)
    this.v = normalize(raw);
    return this.v;
  };
  Store.prototype.set = function (patch) {
    this.v = normalize(Object.assign({}, this.all(), patch || {}));
    try { this.st.setItem(this.key, JSON.stringify(this.v)); } catch (e) { /* ignore */ }
    return this.v;
  };
  Store.prototype.reset = function () { this.v = null; try { this.st.removeItem(this.key); } catch (e) { /* ignore */ } return this.all(); };

  // ---------------------------------------------------------------- statistiques par jour (7 jours)
  var ST = { DONE: 0, FOLLOW: 1, LIKE: 2, COMMENT: 3, CANCEL: 4, SKIP: 5 };

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function dayKey(d) { return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()); }

  /** prefix : un prefixe par navigateur (le 1er garde « prbot-st-ig- » : les statistiques existantes sont conservees). */
  function Stats(storage, nowFn, prefix) {
    this.st = storage; this.now = nowFn || function () { return Date.now(); }; this.prefix = prefix || 'prbot-st-ig-';
  }
  Stats.prototype.k = function (key) { return this.prefix + key; };
  Stats.prototype.get = function (key) {
    var a = [0, 0, 0, 0, 0, 0], raw = '';
    try { raw = this.st.getItem(this.k(key)) || ''; } catch (e) { raw = ''; }
    var p = raw.split(',');
    for (var i = 0; i < 6 && i < p.length; i++) { var n = parseInt(p[i], 10); a[i] = isFinite(n) && n > 0 ? n : 0; }
    return a;
  };
  Stats.prototype.add = function (idx, n) {
    var key = dayKey(new Date(this.now())), a = this.get(key);
    a[idx] += n || 1;
    try { this.st.setItem(this.k(key), a.join(',')); } catch (e) { /* ignore */ }
    this.prune();
  };
  /** kind : 1 abonnement, 2 j'aime, 3 commentaire. */
  Stats.prototype.done = function (kind) {
    this.pushHour();
    this.add(ST.DONE, 1);
    if (kind === 1) this.add(ST.FOLLOW, 1); else if (kind === 2) this.add(ST.LIKE, 1); else if (kind === 3) this.add(ST.COMMENT, 1);
  };
  /** Dates (ms) des validations des 60 dernieres minutes : la limite « par heure » survit a un arret / redemarrage du robot. */
  Stats.prototype.hourStamps = function () {
    var raw = '', now = this.now(), r = [];
    try { raw = this.st.getItem(this.k('hour')) || ''; } catch (e) { raw = ''; }
    raw.split(',').forEach(function (x) { var t = parseInt(x, 10); if (isFinite(t) && t > now - 3600000 && t <= now + 60000) r.push(t); });
    return r;
  };
  Stats.prototype.pushHour = function () {
    var a = this.hourStamps(); a.push(this.now());
    try { this.st.setItem(this.k('hour'), a.join(',')); } catch (e) { /* ignore */ }
  };
  Stats.prototype.doneToday = function () { return this.get(dayKey(new Date(this.now())))[ST.DONE]; };
  /** On garde 60 jours au maximum. */
  Stats.prototype.prune = function () {
    var keys = [], i, k;
    try { for (i = 0; i < this.st.length; i++) { k = this.st.key(i); if (k && k.indexOf(this.prefix) === 0) keys.push(k); } } catch (e) { return; }
    if (keys.length <= 60) return;
    keys.sort();
    for (i = 0; i < keys.length - 60; i++) { try { this.st.removeItem(keys[i]); } catch (e) { /* ignore */ } }
  };
  /** 7 derniers jours : [{key, label, v:[...]}] du plus recent au plus ancien. */
  Stats.prototype.week = function () {
    var out = [], base = new Date(this.now());
    for (var i = 0; i < 7; i++) {
      var d = new Date(base.getFullYear(), base.getMonth(), base.getDate() - i, 12, 0, 0);
      out.push({ key: dayKey(d), label: i === 0 ? "Aujourd'hui" : pad(d.getDate()) + '/' + pad(d.getMonth() + 1), v: this.get(dayKey(d)) });
    }
    return out;
  };
  Stats.prototype.total7 = function () {
    var t = [0, 0, 0, 0, 0, 0];
    this.week().forEach(function (d) { for (var i = 0; i < 6; i++) t[i] += d.v[i]; });
    return t;
  };
  /** Meme texte que Prefs.statsText() de l'APK (sans les gains). */
  Stats.prototype.text = function () {
    var lines = this.week().map(function (d) {
      var a = d.v, s = d.label + ' : ' + a[0] + ' ✓';
      if (a[0] > 0) s += ' (' + a[1] + ' abonn., ' + a[2] + ' likes, ' + a[3] + ' comm.)';
      if (a[4] > 0) s += ' · ' + a[4] + ' annulée(s)';
      if (a[5] > 0) s += ' · ' + a[5] + ' ignorée(s)';
      return s;
    });
    var t = this.total7();
    lines.push('7 jours : ' + t[0] + ' validées, ' + t[4] + ' annulées, ' + t[5] + ' ignorées');
    return lines.join('\n');
  };

  /** Stockage en memoire (tests). */
  function MemStorage() { this.m = {}; }
  MemStorage.prototype = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(this.m, k) ? this.m[k] : null; },
    setItem: function (k, v) { this.m[k] = String(v); }, removeItem: function (k) { delete this.m[k]; },
    key: function (i) { return Object.keys(this.m)[i] || null; },
    get length() { return Object.keys(this.m).length; }
  };

  return { DEFAULTS: DEFAULTS, SPEED_NAMES: SPEED_NAMES, speedFactor: speedFactor, speedName: speedName, speedMult: speedMult,
    SITES: SITES, siteOf: siteOf, normalize: normalize, botOptions: botOptions, Store: Store, Stats: Stats, ST: ST, dayKey: dayKey, MemStorage: MemStorage };
});
