/* PR Bot PC : le « cerveau ». Meme flux que l'APK TurboBot (PR.SOCIAL + Instagram) :
 *   TÂCHE (choisir une ligne) -> COMMENCÉ (bouton Commencer, badge « En cours ») -> LIEN (ouvrir Instagram : Suivre / J'aime)
 *   -> VÉRIFICATION (Vérifier mon… / Revérifier) -> SUIVANTE (Tâche suivante).
 * Il ne touche pas au DOM directement : il passe par un « adapter » (Electron webview en vrai, Playwright en test). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./rules.js'));
  else root.PRBot = factory(root.PRRules);
})(typeof self !== 'undefined' ? self : this, function (R) {
  'use strict';

  var PHASES = ['TÂCHE', 'COMMENCÉ', 'LIEN', 'VÉRIFICATION', 'SUIVANTE'];

  function prep(s) { for (var i = 0; i < s.items.length; i++) s.items[i].n = R.norm(s.items[i].t); return s; }
  function cx(i) { return i.x + i.w / 2; }
  function cy(i) { return i.y + i.h / 2; }
  function area(i) { return i.w * i.h; }

  /** Meilleur element correspondant : visible avant tout, cliquable ensuite, le plus grand enfin. Jamais un element recouvert. */
  function pick(list, pred) {
    var m = list.filter(function (i) { return !i.cov && pred(i.n); });
    if (!m.length) return null;
    m.sort(function (a, b) { return ((b.on ? 1 : 0) - (a.on ? 1 : 0)) || ((b.clk ? 1 : 0) - (a.clk ? 1 : 0)) || (area(b) - area(a)); });
    return m[0];
  }

  /** Lit la page PR.SOCIAL : phase, fenetre / panneau de la tache, lignes de la liste, pagination, zones de defilement. */
  function analyzePr(s, ownSet) {
    var items = s.items.filter(function (i) { return !i.cov; });
    var on = items.filter(function (i) { return i.on; });
    var A = { s: s, items: items, on: on };
    A.start = pick(items, R.isStart);
    A.verify = pick(items, R.isVerify) || pick(items.filter(function (i) { return i.dis; }), function (t) { return /^v[ée]rifi(er|ez)$/.test(t); });   // « Vérifier » seul, encore grisé (compte à rebours sur le bouton)
    A.recheck = pick(items, R.isRecheck);
    A.next = pick(items, R.isNext);
    A.cancel = pick(items, R.isCancelTask);
    A.confirmCancel = pick(on, R.isConfirmCancel);
    A.keep = pick(on, R.isKeep);
    A.cont = pick(on, R.isContinue);
    A.banner = pick(on, R.isPrRunningBanner);
    A.openOther = pick(on, R.isOpenOther);
    A.broken = pick(items, R.isBrokenLink);                  // JAMAIS touche : repere seulement
    A.tooFast = on.some(function (i) { return R.isTooFast(i.n); });
    A.busy = on.some(function (i) { return R.isVerifyBusy(i.n); });
    A.noTasks = on.some(function (i) { return R.isNoTasks(i.n); });
    A.endOfList = on.some(function (i) { return R.isEndOfList(i.n); });
    A.haveTaken = on.some(function (i) { return R.isHaveTaken(i.n); });
    A.otherRunning = on.some(function (i) { return R.isOtherRunning(i.n); });
    A.inVerification = on.some(function (i) { return (i.n !== 'en vérification' && i.n !== 'en verification' && (i.n.startsWith('en vérification') || i.n.startsWith('en verification'))) || i.n.startsWith('vérification en cours'); });   // « En vérification » seul = filtre de « Mes tâches », pas un etat
    A.login = /\/(login|signin|connexion)/.test(s.url) || on.filter(function (i) { return R.isLoginMarker(i.n); }).length >= 2;
    A.startWait = !!A.start && (A.start.n.indexOf(' dans ') >= 0);
    A.verifyWait = !!A.verify && (A.verify.dis || A.verify.n.indexOf(' dans ') >= 0);

    // ---- panneau / fenetre de la tache (ancre = bouton Commencer / Vérifier / Tâche suivante) ----
    A.showOther = pick(on, R.isShowOther);                  // fenetre « vos abonnements sont en cours de vérification » : bouton « Afficher d'autres tâches »
    var anchor = A.verify || A.recheck || A.next || A.start || A.showOther;
    A.anchor = anchor;
    A.panel = null;
    var inPanel = function () { return false; };
    if (anchor) {
      var ax = cx(anchor), half = Math.max(anchor.w / 2 + 30, 160);
      inPanel = function (i) {
        if (Math.abs(cx(i) - ax) > half) return false;
        if (anchor.sc !== 0 && i.sc === anchor.sc) return true;
        return i.on && i.y >= anchor.y - 1200 && i.y <= anchor.y + anchor.h + 420;
      };
      var pItems = items.filter(inPanel);
      var title = null;
      pItems.forEach(function (i) {
        if (!R.isTaskTitle(i.n)) return;
        if (!title) { title = i; return; }
        var ia = i.y <= anchor.y, ta = title.y <= anchor.y;
        if (ia && (!ta || i.y > title.y)) title = i;
      });
      var tkind = title ? R.titleKind(title.n) : 0, ckind = 0, handle = '', noCap = false, proofAdd = false;
      // « Compte @moi » / « Depuis le compte @moi » : c'est le compte de l'UTILISATEUR, pas la cible de la tache
      var ownLabels = pItems.filter(function (i) { return i.on && R.isOwnAccountLabel(i.n); });
      var isOwnHandle = function (i) {
        return ownLabels.some(function (l) {
          if (l === i) return false;
          var dy = cy(i) - cy(l);
          return (Math.abs(dy) <= 18 && i.x >= l.x - 4 && cx(i) - cx(l) <= 340) || (dy > 0 && dy <= 46 && (Math.abs(i.x - l.x) <= 44 || Math.abs(cx(i) - cx(l)) <= 56));
        });
      };
      A.own = [];
      pItems.forEach(function (i) {
        var k = R.kindOf(i.n);
        if (k && !ckind) ckind = k;
        if (k === 3) ckind = 3;
        if (i.on) {
          var h = R.prHandleOf(i.n);
          if (h && i.n.length <= 48) {
            if (isOwnHandle(i)) A.own.push(h);
            else if (!handle && !(ownSet && ownSet[h])) handle = h;
          }
        }
        if (R.isNoCaptureNeeded(i.n)) noCap = true;
        if (R.isProofAdd(i.n)) proofAdd = true;
      });
      if (!handle && title) { var mh = /@([a-z0-9_.]+)/.exec(title.n); if (mh && !(ownSet && ownSet[mh[1]]) && A.own.indexOf(mh[1]) < 0) handle = mh[1]; }
      if (handle && A.own.indexOf(handle) >= 0) handle = '';
      var kind = tkind || ckind;
      var conflict = !!(tkind && ckind && tkind !== ckind);
      var net = title ? R.titleNet(title.n) : '';
      if (!net) { var ln = pItems.filter(function (i) { return R.isLinkText(i.n); })[0]; if (ln && ln.n.indexOf('instagram.com') >= 0) net = 'instagram'; else if (ln && ln.n.indexOf('tiktok.com') >= 0) net = 'tiktok'; }
      var link = pick(pItems, R.isLinkText);
      A.panel = {
        title: title ? title.n : '', kind: kind, net: net, handle: handle, noCap: noCap,
        needsProof: proofAdd && !noCap, conflict: conflict, link: link, items: pItems,
        key: net + '|' + kind + '|' + handle
      };
      A.panel.started = pItems.some(function (i) { return i.on && R.isStartedBadge(i.n); });
      var copy = pItems.filter(function (i) { return i.on && (i.n === 'copier' || i.n === 'copy' || (i.al && (i.n.indexOf('copier') >= 0 || i.n.indexOf('copy') >= 0))); })[0];
      A.panel.copy = copy || null;
    }

    // ---- lignes de la liste (hors panneau) ----
    var colRight = anchor ? anchor.x - 8 : s.w;
    var titles = on.filter(function (i) { return R.isTaskTitle(i.n) && !inPanel(i) && cx(i) <= colRight; })
      .sort(function (a, b) { return a.y - b.y || a.x - b.x; });
    A.coveredTitles = s.items.filter(function (i) { return i.cov && R.isTaskTitle(i.n); }).length;
    A.rows = titles.map(function (t, idx) {
      var nextY = idx + 1 < titles.length ? titles[idx + 1].y : t.y + 170;
      var rowItems = on.filter(function (i) { return i !== t && i.y >= t.y - 6 && i.y < nextY - 2 && i.x >= t.x - 60 && cx(i) <= colRight; });
      var txt = [t.n].concat(rowItems.map(function (i) { return i.n; })).join(' | ');
      var mh = /@([a-z0-9_.]+)/.exec(txt), mp = /places\s*:\s*(\d+)/.exec(txt) || /(\d+)\s*restants?/.exec(txt);
      var reward = -1;
      rowItems.forEach(function (i) { var r = R.rewardOf(i.n); if (r >= 0 && reward < 0) reward = r; });
      if (reward < 0) { var mr = /(\d+(?:[.,]\d+)?)\s*[€$]/.exec(txt); if (mr) reward = parseFloat(mr[1].replace(',', '.')); }
      var net = R.titleNet(t.n), kind = R.titleKind(t.n), handle = mh ? mh[1] : '';
      // cle STABLE : sans @pseudo (lignes TurboAbonnés), on prend le texte de la ligne sans le nombre de places (qui baisse) ni la position (qui change au defilement)
      var sig = txt.replace(/\d+[\s\u00a0\u202f]*(restantes?|left|remaining)/g, '').replace(/places\s*:\s*\d+/g, '').replace(/\s+/g, ' ').slice(0, 90);
      return { item: t, net: net, kind: kind, handle: handle, places: mp ? parseInt(mp[1], 10) : -1, reward: reward, sig: sig, key: net + '|' + kind + '|' + handle + (handle ? '' : '|' + sig) };
    });
    (function () {                                                   // deux lignes identiques (meme texte) : on les distingue par leur rang
      var seen = {};
      A.rows.forEach(function (r) { if (r.handle) return; var c = seen[r.key] = (seen[r.key] || 0) + 1; if (c > 1) r.key += '#' + c; });
    })();

    // ---- pagination « 81–87 sur 87 » ----
    A.pager = null;
    var pi = pick(on, R.isPageInfo);
    if (pi) {
      var m = /(\d+)\s*[\u2013\u2014-]\s*(\d+)\s+sur\s+(\d+)/.exec(pi.n);
      var near = on.filter(function (i) { return i !== pi && Math.abs(cy(i) - cy(pi)) <= 52 && (i.clk || i.al || i.tag === 'button' || i.tag === 'svg'); });
      var nx = near.filter(function (i) { return cx(i) > cx(pi); }).sort(function (a, b) { return cx(b) - cx(a); })[0] || null;
      var pv = near.filter(function (i) { return cx(i) < cx(pi); }).sort(function (a, b) { return cx(a) - cx(b); })[0] || null;
      A.pager = { info: pi, next: nx, prev: pv, last: m ? (+m[2] >= +m[3]) : false, first: m ? (+m[1] <= 1) : false };
    }
    // ---- menu de PR.SOCIAL : « Tâches » sous le titre « Gagner » (liste des taches) et « Mes tâches » (historique) ; colonne de gauche ou barre du bas, JAMAIS « Travailler / TÂCHE » en haut ----
    var navPick = function (pred) {
      var m = on.filter(function (i) { return pred(i.n) && !R.isWorkTop(i.n) && (cx(i) < s.w * 0.3 || cy(i) > s.h * 0.78); });
      m.sort(function (a, b) { return ((b.clk ? 1 : 0) - (a.clk ? 1 : 0)) || (area(b) - area(a)); });
      return m[0] || null;
    };
    // « Gagner » n'est qu'un TITRE (texte, pas un bouton) : le bouton du menu est « Tâches », juste en dessous (orange quand on est sur la liste)
    var gHead = on.filter(function (i) { return R.isGagnerNav(i.n) && cx(i) < s.w * 0.3; })[0] || null;
    var side = on.filter(function (i) { return i.clk && !i.dis && R.isTasksTab(i.n) && !R.isWorkTop(i.n) && (cx(i) < s.w * 0.3 || cy(i) > s.h * 0.78); });
    if (gHead) { var below = side.filter(function (i) { return i.y >= gHead.y - 4; }); if (below.length) side = below; side.sort(function (a, b) { return Math.abs(a.y - gHead.y) - Math.abs(b.y - gHead.y); }); }
    else side.sort(function (a, b) { return area(b) - area(a); });
    A.gagner = side[0] || null;
    A.mine = navPick(R.isMesTachesNav);
    A.tasksTab = pick(on, R.isTasksTab);
    A.history = R.historyScore(on.map(function (i) { return i.n; })) >= 2 && !A.start && !A.verify && !A.next;
    A.modal = (s.dialogs && s.dialogs.length > 0) || A.coveredTitles > 0;
    // page « Tâches » de TurboAbonnés reconnue par son en-tete (au moins 2 reperes differents), meme si la liste est entierement sous le pli : on la FAIT DEFILER au lieu de tourner sur le menu
    var tm = {}; on.forEach(function (i) { var k = R.turboListMark(i.n); if (k) tm[k] = 1; });
    A.turboList = Object.keys(tm).length >= 2 && !A.history;
    A.known = !!(anchor || A.turboList || A.rows.length || A.banner || A.cont || A.noTasks || A.pager || A.endOfList || A.history);
    return A;
  }

  function Bot(adapter, opts) {
    this.a = adapter;
    this.o = Object.assign({
      follow: true, like: true, speed: 1, maxTasks: 0, prUrl: 'https://pr.social/tasks', prHost: 'pr.social', igHost: 'instagram.com', ttHost: 'tiktok.com', netIg: true, netTt: false,
      siteName: 'PR.SOCIAL', verifyRetries: 4, igTimeout: 30000, rnd: Math.random, onUpdate: null,
      // reglages « comme l'APK » (0 = desactive ; l'interface fournit les valeurs par defaut de l'APK : 3-6 s, pause 60-120 s toutes les 40 taches)
      minGap: 0, maxGap: 0, pauseEvery: 0, pauseMin: 60, pauseMax: 120, maxPerDay: 0, maxPerHour: 0, hourSeed: null, dayDone: 0, onTaskDone: null, cfStopMin: 20, testMode: false
    }, opts || {});
    this.running = false; this.paused = false;
    this.stats = { done: 0, cancelled: 0, skipped: 0, errors: 0, passes: 0 };
    this.stage = 'pr'; this.phase = 0; this.status = 'Prêt';
    this.task = null; this.ig = null; this.skip = new Set(); this.doneKeys = {}; this.contBlockUntil = 0; this.clicks = {};
    this.journal = []; this.errRun = 0; this.unknownTicks = 0; this.gotoAt = 0; this.blank = 0;
    this.pass = { scrolls: 0, pages: 0, netTried: false }; this.needTop = false; this.lastRow = null; this.modalCloses = 0;
    this.sigSame = 0; this.lastSig = ''; this.pagerAt = 0; this.adoptLogged = false; this.nav = null; this.needRefresh = false; this.gagnerTries = 0; this.gagnerAt = 0; this.wayIdx = 0; this.lit = null;
    this.ownHandles = {};
    this.hold = {}; this.vblk = null; this.so = { n: 0, at: 0 }; this.coolUntil = 0; this.coolN = 0; this.coolWhy = '';
    this.hourLog = (this.o.hourSeed || []).slice(); this.hourPaused = false; this.sessionDone = 0; this.dayDone = this.o.dayDone | 0; this.gapUntil = 0; this.gapLong = false; this.cfKind = ''; this.cfSince = 0; this.cfLog = 0;
  }
  var P = Bot.prototype;

  P.site = function () { return this.o.siteName || 'PR.SOCIAL'; };
  P.now = function () { return this.a.now ? this.a.now() : Date.now(); };
  P.log = function (m) {
    var d = new Date(this.now()), p = function (n) { return (n < 10 ? '0' : '') + n; };
    this.journal.push(p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()) + '  ' + m);
    if (this.journal.length > 400) this.journal.shift();
    this.emit();
  };
  P.setStatus = function (s) { if (s !== this.status) { this.status = s; this.emit(); } };
  P.setPhase = function (i) { if (i !== this.phase) { this.phase = i; this.emit(); } };
  P.emit = function () {
    if (this.o.onUpdate) {
      try { this.o.onUpdate(this.state()); } catch (e) { /* ignore */ }
    }
  };
  P.state = function () {
    return { running: this.running, paused: this.paused, cool: this.coolUntil || 0, coolWhy: this.coolUntil ? this.coolWhy : '', stage: this.stage, phase: this.phase, phases: PHASES, status: this.status, stats: this.stats,
      task: this.task ? { kind: this.task.kind, handle: this.task.handle, net: this.task.net } : null, journal: this.journal.slice(-200),
      cf: this.cfKind, sessionDone: this.sessionDone, dayDone: this.dayDone, gapLeft: Math.max(0, this.gapUntil - this.now()), gapLong: this.gapLong };
  };
  P.delay = function (ms) { var fast = this.o.speed <= 0.12; return Math.max(ms >= 500 ? (fast ? 150 : 220) : (fast ? 20 : 30), Math.round(ms * this.o.speed * (0.85 + this.o.rnd() * 0.3))); };
  /** Attente de « stabilisation » d'une page (profil / publication Instagram) : suit la vitesse choisie, jamais moins de 0,7 s. */
  P.settle = function (ms) { return Math.max(this.o.speed <= 0.12 ? 350 : 700, Math.round(ms * Math.min(1, this.o.speed))); };
  P.sleep = async function (ms) {
    var left = ms;
    while (left > 0 && this.running) { var d = Math.min(left, 250); await this.a.sleep(d); left -= d; }
  };
  P.stop = function (why) { this.running = false; if (why) { this.setStatus(why); this.log('Arrêt : ' + why); } this.emit(); };
  P.pause = function () { this.paused = true; this.setStatus('En pause'); };
  P.resume = function () { this.paused = false; this.setStatus('Reprise…'); };
  P.isPr = function (u) { return String(u).indexOf(this.o.prHost) >= 0; };
  P.isIg = function (u) { return String(u).indexOf(this.o.igHost) >= 0; };
  /** Onglet du navigateur utilise pour cette tache : « ig » (Instagram) ou « tt » (espace TikTok, connexion a part). */
  P.tabOf = function (ig) { return ig && ig.net === 'tiktok' ? 'tt' : 'ig'; };
  P.isTt = function (u) { return String(u).indexOf(this.o.ttHost) >= 0; };
  /** Reseau d'une adresse (« instagram », « tiktok » ou « »), les hotes pouvant etre remplaces (tests). */
  P.netOf = function (u) { return this.isIg(u) ? 'instagram' : this.isTt(u) ? 'tiktok' : R.netOfUrl(u); };
  /** Reseau accepte maintenant ? (TikTok est mis de cote quelques minutes quand le compte n'est pas connecte) */
  P.netOn = function (net) {
    if (net === 'instagram') return this.o.netIg !== false;
    if (net === 'tiktok') return !!this.o.netTt && (this.ttBlockUntil || 0) <= this.now();
    return false;
  };

  P.run = async function () {
    this.running = true; this.log('Démarrage du bot ' + this.site());
    try { if (this.a.begin) await this.a.begin(); await this.a.show('pr'); }
    catch (e) { this.log('Erreur : ' + (e && e.message ? e.message : e)); this.stop(e && e.message ? e.message : 'Navigateur inaccessible'); }
    while (this.running) {
      if (this.paused) { await this.a.sleep(300); continue; }
      if (this.a.setSpeed) this.a.setSpeed(this.o.speed);            // curseur et molette suivent la vitesse choisie
      var d = 600;
      try { d = await this.tick(); this.errRun = 0; }
      catch (e) {
        if (e && e.fatal) { this.log('Erreur : ' + e.message); this.stop(e.message); break; }
        this.stats.errors++; this.errRun++; this.log('Erreur : ' + (e && e.message ? e.message : e));
        d = 1500;
        if (this.errRun > 10) { this.stop('Trop d’erreurs consécutives'); break; }
      }
      if (!this.running) break;
      await this.sleep(this.delay(d || 500));
    }
    try { if (this.a.end) await this.a.end(); } catch (e) { /* ignore */ }
    this.emit();
  };

  // ------------------------------------------------------------ Cloudflare, pauses, limite du jour
  /** Page de verification / blocage Cloudflare : on ne touche a RIEN, l'utilisateur la valide a la main dans le navigateur. */
  P.cfWait = function (which, kind, now) {
    var name = which === 'ig' ? 'Instagram' : which === 'tt' ? 'TikTok' : this.site();
    if (!this.cfKind) { this.cfSince = now; this.cfLog = 0; this.log('Cloudflare (' + name + ') : ' + (kind === 'blocked' ? 'accès refusé' : 'vérification de sécurité') + ' : je ne touche à rien, le bot attend'); }
    this.cfKind = kind;
    if (kind === 'blocked') this.setStatus('Cloudflare refuse l’accès à ' + name + ' : changez de réseau / attendez, puis rechargez la page à la main');
    else this.setStatus('Cloudflare : validez la vérification de sécurité dans la page du navigateur (le bot attend)');
    var mins = (now - this.cfSince) / 60000;
    if (mins - this.cfLog >= 3) { this.cfLog = Math.floor(mins); this.log('Cloudflare : toujours en attente (' + Math.floor(mins) + ' min)'); }
    if (this.o.cfStopMin > 0 && mins >= this.o.cfStopMin) { this.cfKind = ''; this.stop('Cloudflare bloque toujours ' + name + ' après ' + this.o.cfStopMin + ' min : validez-le à la main puis relancez'); return 0; }
    return 3000;
  };
  P.cfClear = function () { if (this.cfKind) { this.cfKind = ''; this.log('Cloudflare : vérification passée, le bot reprend'); this.emit(); } };

  /** Ecart entre deux taches (reglages « écart min / max » et « pause toutes les N tâches »). */
  /** Tâche deja faite (memoire de 20 min) : le robot ne la refait JAMAIS (ligne, bandeau « Continuer » ou fenetre qui la montre encore). */
  P.isDone = function (key, now) {
    if (!key) return false;
    var parts = String(key).split('|'), dk = this.doneKeys;
    if (parts[2]) { var at = dk[key]; return !!at && now - at < 20 * 60000; }        // avec @pseudo : correspondance exacte (20 min)
    var pre = parts[0] + '|' + parts[1] + '|';                                       // fenetre sans @pseudo : meme reseau + meme type fait il y a moins de 10 min
    for (var k in dk) { if (k.indexOf(pre) === 0 && now - dk[k] < 10 * 60000) return true; }
    return false;
  };
  P.afterDone = function (t) {
    if (t && t.key) this.doneKeys[t.key] = this.now();
    this.hourLog.push(this.now()); if (this.hourLog.length > 5000) this.hourLog = this.hourLog.slice(-2000);
    this.sessionDone++; this.dayDone++; this.coolN = 0; this.vblk = null;
    var o = this.o, now = this.now(), ms = 0;
    if (o.pauseEvery > 0 && this.sessionDone % o.pauseEvery === 0) {
      var lo = Math.max(0, o.pauseMin), hi = Math.max(lo, o.pauseMax);
      ms = (lo + Math.floor(o.rnd() * (hi - lo + 1))) * 1000; this.gapLong = true;
      this.log('Pause de protection du compte : ' + Math.round(ms / 1000) + ' s (toutes les ' + o.pauseEvery + ' tâches)');
    } else if (o.maxGap > 0) {
      var a = Math.max(0, o.minGap), b = Math.max(a, o.maxGap);
      ms = (a + Math.floor(o.rnd() * (b - a + 1))) * 1000 + Math.floor(o.rnd() * 500); this.gapLong = false;
    }
    this.gapUntil = ms > 0 ? now + ms : 0;
    if (o.onTaskDone) { try { o.onTaskDone({ kind: t && t.kind, handle: t && t.handle, net: t && t.net, dayDone: this.dayDone, sessionDone: this.sessionDone }); } catch (e) { /* ignore */ } }
    this.emit();
  };
  P.gapWait = function (now) {
    if (this.task || now >= this.gapUntil) return 0;
    var left = this.gapUntil - now;
    this.setStatus((this.gapLong ? 'Pause de protection du compte : ' : 'En cours · prochaine tâche dans ') + Math.ceil(left / 1000) + ' s');
    return Math.min(left, 1000);
  };

  P.tick = async function () {
    var urls = this.a.takeNewWindows ? await this.a.takeNewWindows() : [];
    for (var i = 0; i < urls.length; i++) { (this.newUrls = this.newUrls || []).push(urls[i]); }
    if (this.o.maxTasks > 0 && this.stats.done >= this.o.maxTasks && !this.task) { this.stop('Objectif atteint : ' + this.stats.done + ' tâche(s)'); return 0; }
    if (this.o.maxPerDay > 0 && this.dayDone >= this.o.maxPerDay && !this.task) { this.stop('Limite quotidienne atteinte (' + this.o.maxPerDay + ')'); return 0; }
    if (this.o.maxPerHour > 0 && !this.task) {                    // limite « N tâches par heure » : pas de NOUVELLE tâche, reprise automatique quand une place se libère
      var nh = this.now(), wh = R.hourWaitMs(this.hourLog, this.o.maxPerHour, nh);
      if (wh > 0) {
        if (!this.hourPaused) { this.hourPaused = true; this.log('Limite par heure atteinte (' + R.hourCount(this.hourLog, nh) + '/' + this.o.maxPerHour + ') : pause, reprise dans ' + R.clockText(wh)); this.emit(); }
        this.setStatus('Limite ' + this.o.maxPerHour + ' tâches/heure atteinte : reprise dans ' + R.clockText(wh));
        return Math.min(wh, 1000);
      }
      if (this.hourPaused) { this.hourPaused = false; this.log('Limite par heure : une place s’est libérée, le bot reprend'); this.emit(); }
    }
    if (this.coolUntil) {                                         // pause automatique (Instagram a limite l'action) : on attend, puis le bot reprend tout seul
      var nc = this.now();
      if (nc < this.coolUntil) {
        var lc = this.coolUntil - nc, mm = Math.floor(lc / 60000), ss = Math.floor(lc / 1000) % 60;
        this.setStatus(this.coolWhy + ' : pause, reprise dans ' + (mm > 0 ? mm + ' min ' : '') + ss + ' s');
        return Math.min(lc, 1000);
      }
      this.coolUntil = 0; this.log('Fin de la pause : le bot reprend'); this.emit();
    }
    return this.stage === 'ig' ? this.tickIg() : this.tickPr();
  };

  // ------------------------------------------------------------ clics et defilement
  P.click = async function (tab, it, why) {
    if (it.n && (R.isBrokenLink(it.n) || R.isWorkTop(it.n))) { this.log('Bouton interdit ignoré : ' + it.t); return 0; }      // « Le lien ne fonctionne pas » et « Travailler / TÂCHE » : jamais
    var x = Math.round(it.x + it.w / 2), y = Math.round(it.y + it.h / 2), t = this.now();
    var key = tab + '|' + it.n + '|' + Math.round(x / 12) + '|' + Math.round(y / 12);
    var c = this.clicks[key];
    if (!c || t - c.at > 12000) c = { n: 0, at: t };
    c.n++; c.at = t; this.clicks[key] = c;
    if (why) this.log(why);
    if (c.n % 2 === 0 && this.a.clickSynth) await this.a.clickSynth(tab, x, y);   // 2e appui sur la meme cible : clic « synthetique »
    else await this.a.click(tab, x, y);
    return c.n;
  };
  /** Appuie sur l'element ; s'il est hors de la zone visible, fait defiler sa zone vers lui (retourne 'scrolled'). */
  P.press = async function (tab, it, s, why) {
    if (!it || it.cov) return 'none';
    if (it.on) { await this.click(tab, it, why); return 'clicked'; }
    var sc = s.scrollers.filter(function (z) { return z.id === it.sc; })[0] || s.scrollers[0];
    var dy = (it.y < sc.y ? -1 : 1) * Math.max(120, Math.round(sc.h * 0.7));
    var r = await this.a.scroll(tab, sc.id, dy);
    this.setStatus('Je fais défiler pour trouver « ' + it.t.slice(0, 28) + ' »');
    if (r && r.after !== r.before) return 'scrolled';
    // la zone qui contient le bouton ne bouge plus (panneau fixe, page qui defile a cote) : on essaie les AUTRES zones defilables, la page entiere d'abord
    var others = s.scrollers.filter(function (z) { return z.id !== sc.id && z.max > 2; }).sort(function (a, b) { return (a.id === 0 ? -1 : 0) - (b.id === 0 ? -1 : 0) || (b.w * b.h) - (a.w * a.h); }).slice(0, 3);
    for (var i = 0; i < others.length; i++) {
      var r2 = await this.a.scroll(tab, others[i].id, (it.y < others[i].y ? -1 : 1) * Math.max(120, Math.round(others[i].h * 0.7)));
      if (r2 && r2.after !== r2.before) return 'scrolled';
    }
    return 'stuck';
  };

  // ------------------------------------------------------------ PR.SOCIAL
  /** Ce reseau + ce type de tâche (1 = abonnement, 2 = J'aime) sont-ils coches ? 4 flux independants (igFollow, igLike, ttFollow, ttLike) ; sans eux : follow / like (anciennes options). */
  P.kindOn = function (net, kind) {
    var v = this.o[(net === 'tiktok' ? 'tt' : 'ig') + (kind === 1 ? 'Follow' : 'Like')];
    if (v === undefined) v = kind === 1 ? this.o.follow : this.o.like;
    return !!v;
  };
  P.judge = function (p) {
    var o = this.o;
    if (!p) return 'fenêtre illisible';
    if (p.haveTaken) return 'tâche déjà prise';
    if (p.conflict) return 'type ambigu';
    if (!this.netOn(p.net)) return (p.net === 'tiktok' && this.o.netTt ? 'TikTok non connecté (mis de côté)' : 'réseau non géré (' + (p.net || '?') + ')');
    if (p.kind === 3) return 'commentaire (non géré)';
    if (p.kind === 1 && !this.kindOn(p.net, 1)) return (p.net === 'tiktok' ? 'abonnement TikTok' : 'abonnement Instagram') + ' désactivé';
    if (p.kind === 2 && !this.kindOn(p.net, 2)) return (p.net === 'tiktok' ? "J'aime TikTok" : "J'aime Instagram") + ' désactivé';
    if (p.kind !== 1 && p.kind !== 2) return 'type inconnu';
    if (p.needsProof) return 'capture d’écran demandée (non géré)';
    return '';
  };
  P.rowOk = function (r) {
    if (!this.netOn(r.net) || this.skip.has(r.key) || r.places === 0) return false;
    if (this.isDone(r.key, this.now())) return false;                                     // tâche deja faite : jamais refaite
    if (this.hold[r.kind] && this.hold[r.kind] > this.now()) return false;                 // type refuse 3 fois (« en cours de vérification ») : de cote quelques minutes
    return (r.kind === 1 || r.kind === 2) && this.kindOn(r.net, r.kind);
  };
  P.newTask = function (p) {
    return { kind: p.kind, net: p.net, handle: p.handle, key: p.key, startedAt: this.now(), started: false, igDone: false, abort: '', cancelling: false,
      verifyClicks: 0, rechecks: 0, lastVerifyAt: 0, verifyClicked: false, counted: false, linkTries: 0 };
  };

  P.tickPr = async function () {
    var now = this.now();
    var s = prep(await this.a.snap('pr'));
    if (s.cf) return this.cfWait('pr', s.cf, now);
    this.cfClear();
    if (!this.isPr(s.url)) {                                   // la fenetre du site a navigue ailleurs
      if (now - this.gotoAt > 8000) { this.gotoAt = now; this.log('Retour sur ' + this.site()); await this.a.goto('pr', this.o.prUrl); }
      return 1500;
    }
    var A = analyzePr(s, this.ownHandles);
    this.A = A;
    (A.own || []).forEach(function (h) { this.ownHandles[h] = 1; }, this);
    this.adoptRow(A, now);
    if (A.login) { this.setStatus('Connectez-vous à ' + this.site() + ' (dans le navigateur), le bot attend…'); return 2500; }
    if (s.items.length < 3 && !A.known) {
      this.blank++;
      this.setStatus('Page vide, j’attends le chargement…');
      if (this.blank === 6 || this.blank === 12) { this.log('Page vide : rechargement'); await this.a.reload('pr'); }
      if (this.blank > 18) { this.blank = 0; await this.a.goto('pr', this.o.prUrl); }
      return 1200;
    }
    this.blank = 0;
    // surveillance : ecran identique trop longtemps (hors attentes voulues)
    var sig = s.items.filter(function (i) { return i.on; }).map(function (i) { return i.t; }).join('|').slice(0, 600);
    this.sigSame = sig === this.lastSig ? this.sigSame + 1 : 0; this.lastSig = sig;
    if (this.sigSame > 90) { this.sigSame = 0; this.frozenN = now - (this.frozenAt || 0) < 600000 ? (this.frozenN || 0) + 1 : 1; this.frozenAt = now;
      if (this.frozenN >= 2) { this.log('Écran figé (' + this.frozenN + ' fois) : ouverture directe de ' + this.site()); this.nav = null; await this.a.goto('pr', this.o.prUrl); this.task = this.task && this.task.started ? this.task : null; return 2500; }
      this.log('Écran figé : rechargement de ' + this.site()); await this.a.reload('pr'); this.task = this.task && this.task.started ? this.task : null; return 2000; }

    if (A.tooFast) { this.setStatus(this.site() + ' : « un peu trop vite », j’attends…'); return 7000; }

    // dialogue d'annulation
    if (A.confirmCancel) {
      if (this.task && this.task.cancelling) { await this.click('pr', A.confirmCancel, 'Annulation confirmée'); this.cancelDone(); return 1500; }
      if (A.keep) { await this.click('pr', A.keep, 'Annulation non voulue : « Garder la tâche »'); return 1000; }
    }

    // ---------------- fenetre de tache : « Vérifier » / « Revérifier »
    if (A.verify || A.recheck) return this.stepVerify(A, s, now);

    // ---------------- tache verifiee : « Tâche suivante »
    if (A.next) {
      this.setPhase(4);
      if (this.task && this.task.verifyClicked && !this.task.counted) {
        this.task.counted = true; this.stats.done++; this.afterDone(this.task);
        this.log('✔ Tâche envoyée en vérification (' + this.stats.done + ')' + (this.task.handle ? ' @' + this.task.handle : ''));
      }
      this.task = null; this.ig = null;
      var gw0 = this.gapWait(now); if (gw0) return gw0;
      this.setStatus('Tâche suivante…');
      var r = await this.press('pr', A.next, s, '« Tâche suivante »');
      return r === 'scrolled' ? 500 : 1500;
    }

    // ---------------- « Vos abonnements sont en cours de vérification » : bouton « Afficher d'autres tâches » (on la compte si c'est notre vérification, sinon on saute la ligne)
    if (A.showOther) {
      this.setPhase(4);
      if (this.task && this.task.verifyClicked && !this.task.counted) {
        this.task.counted = true; this.stats.done++; this.afterDone(this.task);
        this.log('✔ Tâche envoyée en vérification (' + this.stats.done + ')' + (this.task.handle ? ' @' + this.task.handle : ''));
      } else if (A.panel && this.bannerKey(A, now) && !this.skip.has(this.bannerKey(A, now))) {
        // la fenetre « en cours de vérification » ne montre pas toujours le @pseudo : on retombe sur la ligne qu'on vient d'ouvrir (sinon plusieurs lignes se partagent la meme cle)
        var bk = this.bannerKey(A, now);
        this.skip.add(bk); this.stats.skipped++;
        this.log('Déjà en cours de vérification : ligne ignorée' + (A.panel.handle ? ' (@' + A.panel.handle + ')' : bk.split('|')[2] ? ' (@' + bk.split('|')[2] + ')' : ''));
        // le site refuse de commencer ce type de tâche : 3 refus de suite = on le met de cote quelques minutes et on cherche AUTRE CHOSE (defilement, page suivante...)
        var pk = A.panel.kind;
        if (pk === 1 || pk === 2) {
          var b = this.vblk && this.vblk.kind === pk ? this.vblk : (this.vblk = { kind: pk, n: 0 });
          b.n++;
          if (b.n >= 3) {
            this.hold[pk] = now + 3 * 60000; this.vblk = null; this.needTop = true; this.pass = { scrolls: 0, pages: 0, netTried: false };
            this.log('« Vos abonnements sont en cours de vérification » refusé 3 fois : je laisse les ' + (pk === 1 ? 'abonnements' : 'J’aime') + ' de côté 3 min et je cherche d’autres tâches (défilement, flèche « page suivante »…)');
          }
        }
      }
      this.task = null; this.ig = null;
      // « Afficher d'autres tâches » : au plus 2 appuis de suite ; si la fenetre reste (mise en page large), on choisit une autre ligne / on explore la liste
      var so = this.so; if (now - so.at > 15000) so.n = 0; so.at = now;
      if (so.n >= 2) { this.setPhase(0); return this.stepList(A, s, now); }
      so.n++;
      var gw2 = this.gapWait(now); if (gw2) return gw2;
      this.setStatus('Afficher d’autres tâches…');
      var r2 = await this.press('pr', A.showOther, s, '« Afficher d’autres tâches »');
      return r2 === 'scrolled' ? 500 : 1500;
    }

    // verification en attente : le bouton a disparu mais la tache n'est pas encore comptee
    if (this.task && this.task.verifyClicked && !this.task.counted && !A.start) {
      if (A.history) {                                               // le site a ouvert « Mes tâches » apres « Vérifier » (tâche payée / en vérification) : c'est fait
        this.task.counted = true; this.stats.done++; this.afterDone(this.task);
        this.log('✔ Tâche vérifiée (le site affiche « Mes tâches », ' + this.stats.done + ')' + (this.task.handle ? ' @' + this.task.handle : '')); this.task = null; this.ig = null;
      } else {
        if ((A.inVerification && now - this.task.lastVerifyAt < 20000) || now - this.task.lastVerifyAt < 8000) { this.setStatus('Vérification en cours, j’attends…'); return 900; }
        this.task.counted = true; this.stats.done++; this.afterDone(this.task); this.log('✔ Tâche envoyée (sans bouton « suivante », ' + this.stats.done + ')'); this.task = null;
      }
    }
    if (!this.task && !A.openOther && !A.cont) { var gw1 = this.gapWait(now); if (gw1) return gw1; }

    // ---------------- tache VIENT d'etre commencee mais sa fenetre n'est plus la : on attend le bandeau « Continuer » / la fenetre (on n'ouvre JAMAIS une autre ligne entre-temps)
    var tkh = this.task;
    if (tkh && tkh.started && !tkh.igDone && !tkh.abort && !tkh.cancelling && !A.start && !A.cont && !A.openOther && now - tkh.startedAt < 45000) {
      this.setStatus('Tâche commencée : j’attends la fenêtre du lien…');
      return 250;
    }
    // ---------------- tache en cours (bandeau « Continuer »)
    if (this.contBlockUntil > now && !(this.task && this.task.started)) { /* bandeau d'une tâche deja faite : on l'ignore, on actualise la liste */ }
    else if (A.openOther) { await this.click('pr', A.openOther, 'Une autre tâche est en cours : je l’ouvre'); return 1500; }
    if (A.cont && !(this.contBlockUntil > now && !(this.task && this.task.started))) { this.setStatus('Tâche en cours : « Continuer »'); await this.click('pr', A.cont, 'Tâche en cours : « Continuer »'); return 1500; }

    // ---------------- fenetre de tache : « Commencer »
    if (A.start) {
      var why = this.judge(A.panel) || (A.panel && this.hold[A.panel.kind] > now ? 'type de tâche mis de côté (vérification en cours)' : '');
      if (!why) {
        // « Commencer » vient d'etre appuye : la fenetre met un instant a se fermer, on ne rappuie pas (sinon « autre tâche déjà en cours ») ; sans effet apres 3 s on retente
        var tk0 = this.task;
        if (tk0 && tk0.started && !tk0.igDone && !tk0.abort && !tk0.cancelling && now - tk0.startedAt < 3000) { this.setStatus('Tâche commencée, j’ouvre le lien…'); return 250; }
        if (A.startWait || A.start.dis) { this.setStatus('Bouton Commencer en attente…'); return 700; }
        this.setPhase(1);
        var p = A.panel;
        var res = await this.press('pr', A.start, s, '« Commencer » : ' + (p.kind === 1 ? 'abonnement' : "J'aime") + ' Instagram' + (p.handle ? ' @' + p.handle : ''));
        if (res === 'clicked') {
          this.task = this.newTask(p); this.task.started = true; this.newUrls = [];
          this.setStatus('Tâche commencée, j’ouvre le lien…');
          return 150;                                                  // lien ouvert tout de suite (aucune attente fixe apres « Commencer »)
        }
        return 1800;
      }
      // fenetre inutilisable : on la saute
      var key = A.panel ? A.panel.key : '';
      if (!key || !this.skip.has(key)) {                         // une seule fois par fenetre (sinon le compteur monte a chaque lecture)
        if (key) this.skip.add(key);
        this.stats.skipped++;
        this.log('Ignorée : ' + why + (A.panel && A.panel.handle ? ' (@' + A.panel.handle + ')' : ''));
      }
      if (A.modal) return this.closeSheet(A, s);
      // mise en page large : le panneau reste ouvert, on choisit une autre ligne
    }
    this.setPhase(0);
    return this.stepList(A, s, now);
  };

  /** La fenetre de detail (TurboAbonnés surtout) n'a pas toujours de titre lisible : on reprend alors le reseau / le type de la LIGNE qu'on vient de cliquer (moins de 40 s). */
  P.adoptRow = function (A, now) {
    var p = A.panel, lr = this.lastRow;
    if (!p || !lr || !lr.net || now - lr.at > 40000) return;
    if (p.net && p.kind) return;
    if (!p.net) p.net = lr.net;
    if (!p.kind && lr.kind) p.kind = lr.kind;
    if (!p.handle && lr.handle) p.handle = lr.handle;
    p.key = lr.key; p.adopted = true;
    if (!this.adoptLogged) { this.adoptLogged = true; this.log('La fenêtre n’a pas de titre lisible : je reprends la ligne cliquée (' + lr.net + ', ' + (lr.kind === 1 ? 'abonnement' : lr.kind === 2 ? 'J’aime' : 'type ' + lr.kind) + ')'); }
  };

  /** Cle de la ligne dont la fenetre « en cours de vérification » est ouverte : celle de la fenetre si elle montre le @pseudo, sinon celle de la ligne cliquee il y a moins de 30 s. */
  P.bannerKey = function (A, now) {
    var p = A.panel; if (!p) return '';
    if (p.key && p.handle) return p.key;
    var lr = this.lastRow;
    if (lr && lr.key && now - lr.at < 30000) return lr.key;
    return p.key || '';
  };

  P.closeSheet = async function (A, s) {
    this.modalCloses++;
    var k = this.modalCloses;
    if (k > 8) { this.modalCloses = 0; this.log('Fenêtre impossible à fermer : rechargement'); await this.a.reload('pr'); return 2000; }
    var d = s.dialogs && s.dialogs[0];
    // bouton « fermer » (×, X, Fermer) de la fenetre, s'il y en a un
    var closeBtn = s.items.filter(function (i) {
      return i.on && !i.cov && /^(×|✕|✖|x|fermer|close|fermer la fenêtre|fermer la fenetre)$/.test(i.n) && (!d || (cx(i) >= d.x - 30 && cx(i) <= d.x + d.w + 30 && cy(i) >= d.y - 30 && cy(i) <= d.y + 120));
    }).sort(function (a, b) { return (b.clk ? 1 : 0) - (a.clk ? 1 : 0); })[0];
    // points du FOND (hors fenetre) : a gauche, a droite, au-dessus, en dessous ; une fenetre pleine largeur (feuille du bas) n'a que le dessus
    var pts = [];
    if (d) {
      if (d.x > 24) pts.push([Math.round(d.x / 2), Math.round(Math.min(s.h - 8, Math.max(8, d.y + 14)))]);
      if (s.w - (d.x + d.w) > 24) pts.push([Math.round((s.w + d.x + d.w) / 2), Math.round(Math.min(s.h - 8, Math.max(8, d.y + 14)))]);
      if (d.y > 24) pts.push([Math.round(d.x + d.w / 2), Math.round(d.y / 2)]);
      if (s.h - (d.y + d.h) > 24) pts.push([Math.round(d.x + d.w / 2), Math.round((s.h + d.y + d.h) / 2)]);
    } else pts.push([8, Math.round(s.h / 2)]);
    var bd = pts.length ? pts[Math.floor(k / 2) % pts.length] : null;
    if (k === 1 || k === 4) { await this.a.key('pr', 'Escape'); this.setStatus('Je ferme la fenêtre (Échap)'); }
    else if (closeBtn && (k === 2 || k === 6)) { await this.click('pr', closeBtn, 'Fenêtre : bouton « fermer »'); }
    else if (bd && k !== 8) { await this.a.click('pr', bd[0], bd[1]); this.setStatus('Je ferme la fenêtre (clic sur le fond)'); }
    else if (k === 8) { await this.a.back('pr'); this.log('Fenêtre : retour arrière du navigateur'); }
    else { await this.a.key('pr', 'Escape'); }
    return 900;
  };

  P.stepVerify = async function (A, s, now) {
    var p = A.panel;
    this.vblk = null;                                              // le site a accepte la tache : plus de refus « en cours de vérification » de suite
    if (!this.task && p && this.isDone(p.key, now)) {                // tâche DEJA FAITE que le site montre encore : on ne rouvre pas Instagram, on la laisse et on actualise la liste
      var fresh = !this.doneSeen || now - this.doneSeen > 20000;
      if (fresh) this.log('Tâche déjà faite' + (p.handle ? ' (@' + p.handle + ')' : '') + ' : je ne la refais pas, j’actualise la liste');
      this.doneSeen = now; this.contBlockUntil = now + 120000;
      if (p.handle) this.doneKeys[p.key] = now; else { var pre2 = p.net + '|' + p.kind + '|'; for (var k2 in this.doneKeys) if (k2.indexOf(pre2) === 0) this.doneKeys[k2] = now; }
      if (fresh && A.modal) this.needRefresh = true;
      if (A.modal) return this.closeSheet(A, s);
      this.setPhase(0); return this.stepList(A, s, now);
    }
    if (!this.task) {                                           // tache deja commencee (reprise)
      this.task = this.newTask(p || { kind: 0, net: '', handle: '', key: '' }); this.task.started = true; this.task.adopted = true;
      this.log('Tâche en cours reprise' + (p && p.handle ? ' (@' + p.handle + ')' : ''));
    }
    var t = this.task;
    if (!t.handle && p && p.handle) t.handle = p.handle;           // la cible (@pseudo) n'apparait qu'une fois la tâche commencee (TurboAbonnés)
    if (t.adopted && !t.judged) {
      t.judged = true;
      var w = this.judge(p);
      if (w) { t.abort = w; this.log('Tâche en cours non gérée : ' + w + ' → annulation'); }
      else { t.kind = p.kind; t.net = p.net; t.handle = p.handle; }
    }
    if (t.cancelling || t.abort) return this.stepCancel(A, s, now);
    if (!t.igDone) { this.setPhase(2); return this.openLink(A, s, now); }
    this.setPhase(3);
    if (A.verifyWait) { this.setStatus('Bouton Vérifier en attente…'); return 800; }
    if (now - t.lastVerifyAt < 2600) return 700;
    var btn = A.recheck || A.verify;
    if (A.recheck || A.busy) {
      // « service de vérification occupé » : on revérifie, de plus en plus lentement
      if (t.rechecks >= this.o.verifyRetries) { t.abort = ''; this.stop('Vérification impossible après ' + t.rechecks + ' essais (service occupé). Réessayez plus tard.'); return 0; }
      var wait = 6000 + t.rechecks * 5000;
      if (now - t.lastVerifyAt < wait) { this.setStatus('Service occupé : « Revérifier » dans ' + Math.ceil((wait - (now - t.lastVerifyAt)) / 1000) + ' s'); return 1000; }
      t.rechecks++;
    }
    if (!btn) return 800;
    if (this.o.testMode) { this.stop('Mode test : tâche prête à vérifier, rien envoyé (bouton « Vérifier » non touché)'); return 0; }
    var r = await this.press('pr', btn, s, t.rechecks ? '« Revérifier » (essai ' + t.rechecks + ')' : '« Vérifier » ' + (t.kind === 1 ? 'mon abonnement' : "mon J'aime"));
    if (r === 'clicked') { t.verifyClicked = true; t.verifyClicks++; t.lastVerifyAt = now; this.setStatus('Vérification demandée…'); return 2500; }
    return 500;
  };

  /** Ouvre le lien de la tache : clic sur la carte du lien (nouvelle fenetre capturee), sinon href / texte / bouton « copier ». */
  P.openLink = async function (A, s, now) {
    var t = this.task, p = A.panel;
    t.linkTries++;
    if (t.linkTries > 8) { t.abort = 'lien introuvable'; this.log('Lien introuvable après 8 essais : tâche annulée (jamais « Le lien ne fonctionne pas »)'); return 500; }
    var link = p && p.link;
    if (!link) { this.setStatus('Je cherche le lien de la tâche…'); var rr = await this.a.scroll('pr', (A.anchor && A.anchor.sc) || 0, 220); return rr && rr.after !== rr.before ? 500 : 1000; }
    this.newUrls = [];
    var url = '';
    if (link.on) {
      await this.click('pr', link, 'Lien de la tâche : ouverture');
      for (var k = 0; k < 12 && !url; k++) {
        await this.a.sleep(250);
        var nw = this.a.takeNewWindows ? await this.a.takeNewWindows() : [];
        for (var j = 0; j < nw.length; j++) this.newUrls.push(nw[j]);
        if (this.newUrls.length) url = this.newUrls[this.newUrls.length - 1];
      }
      if (!url && !(link.href && this.netOf(link.href))) {                     // le texte ne s'ouvre pas : petite icone « ouvrir ↗ » a cote du lien
        var band = Math.max(26, link.h);
        var ico = A.on.filter(function (i) {
          return (i.ic || (i.al && /ouvrir|open|nouvel onglet|new tab/.test(i.n))) && !i.dis && Math.abs(cy(i) - cy(link)) <= band && i.x >= link.x - 4 && i !== link;
        }).sort(function (a, b) { return Math.abs(cx(a) - (link.x + link.w)) - Math.abs(cx(b) - (link.x + link.w)); })[0];
        if (ico) {
          await this.click('pr', ico, 'Icône « ouvrir » à côté du lien');
          for (var k2 = 0; k2 < 12 && !url; k2++) {
            await this.a.sleep(250);
            var nw2 = this.a.takeNewWindows ? await this.a.takeNewWindows() : [];
            for (var j2 = 0; j2 < nw2.length; j2++) this.newUrls.push(nw2[j2]);
            if (this.newUrls.length) url = this.newUrls[this.newUrls.length - 1];
          }
        }
      }
    } else { var rs = await this.press('pr', link, s); return rs === 'scrolled' ? 500 : 900; }
    if (!url && link.href && this.netOf(link.href)) url = link.href;
    if (!url && link.n.indexOf('…') < 0 && link.n.indexOf('...') < 0 && /(instagram|tiktok)\.com\//.test(link.n)) url = 'https://' + link.n.replace(/^https?:\/\//, '').split(' ')[0];
    if (!url && p.copy && this.a.readClipboard) {
      await this.click('pr', p.copy, 'Bouton « copier » du lien');
      await this.a.sleep(400);
      var cb = await this.a.readClipboard();
      if (cb && this.netOf(cb)) url = cb.trim();
    }
    if (!url && this.a.url) {                                    // la page PR a peut-etre navigue vers Instagram dans le meme onglet
      var cur = await this.a.url('pr');
      if (this.netOf(cur)) { url = cur; await this.a.back('pr'); }
    }
    if (!url) { this.log('Lien non récupéré (essai ' + t.linkTries + ')'); return 1200; }
    if (!/^https?:/i.test(url)) url = 'https://' + url.replace(/^\/+/, '');
    var lnet = this.netOf(url);
    if (!lnet || !this.netOn(lnet)) { this.log('Lien hors réseau accepté ignoré : ' + url.slice(0, 60)); t.abort = 'lien non géré'; return 600; }
    this.ig = { net: lnet, url: url, kind: t.kind, handle: t.handle, since: this.now(), clicked: false, clickAt: 0, retries: 0, lastPos: null, subTrap: false, subBacks: 0, subAt: 0, wasLogin: false, loads: 0 };
    this.log((lnet === 'tiktok' ? 'TikTok : ' : 'Instagram : ') + url.replace(/^https?:\/\//, '').slice(0, 60));
    this.stage = 'ig';
    await this.a.goto(this.tabOf(this.ig), url);
    await this.a.show(this.tabOf(this.ig));
    this.setStatus((lnet === 'tiktok' ? 'TikTok' : 'Instagram') + ' : ouverture…');
    return 1200;
  };

  P.stepCancel = async function (A, s, now) {
    var t = this.task;
    if (!t.cancelling) { t.cancelling = true; t.cancelAt = now; this.log('Annulation de la tâche : ' + (t.abort || 'demandée')); }
    if (A.confirmCancel) { await this.click('pr', A.confirmCancel, 'Annulation confirmée'); this.cancelDone(); return 1500; }
    if (!A.cancel) { this.setStatus('Je cherche « Annuler la tâche »…'); if (now - t.cancelAt > 20000) { this.log('« Annuler la tâche » introuvable : rechargement'); await this.a.reload('pr'); t.cancelAt = now; } return 900; }
    var r = await this.press('pr', A.cancel, s, '« Annuler la tâche »');
    return r === 'clicked' ? 1200 : 600;
  };
  P.cancelDone = function () {
    if (this.task) { this.skip.add(this.task.key); }
    this.stats.cancelled++; this.task = null; this.ig = null;
  };

  /** Actualiser la liste comme une personne : menu « Mes tâches » -> bouton « Tâches » -> la liste revient et on la fait défiler. Repli : rechargement. */
  P.refreshList = async function (A, s, now, why) {
    this.pass = { scrolls: 0, pages: 0, netTried: false }; this.needTop = false;
    if (A.mine && !A.history) {
      this.nav = { at: now, tries: 0, lastClickAt: 0 };
      await this.click('pr', A.mine, 'Actualisation (' + why + ') : menu « Mes tâches »');
      this.setStatus('Actualisation : « Mes tâches » puis « Tâches »…');
      return 1500;
    }
    this.nav = null;
    this.log('Actualisation (' + why + ') : menu « Mes tâches » introuvable, rechargement');
    await this.a.reload('pr'); return 2000;
  };
  /** On est sur « Mes tâches » (historique) : bouton « Tâches » (ou le menu « Tâches ») pour revenir a la liste. */
  P.leaveHistory = async function (A, s, now) {
    var n = this.nav || (this.nav = { at: now, tries: 0, lastClickAt: 0 });
    if (now - n.lastClickAt < 2200) { this.setStatus('Retour à la liste des tâches…'); return 700; }
    var btn = A.tasksTab || A.gagner;
    if (!btn || ++n.tries > 4) {
      this.nav = null; this.log('Retour à la liste par le menu impossible : ouverture directe de ' + this.site());
      await this.a.goto('pr', this.o.prUrl); return 2000;
    }
    n.lastClickAt = now;
    await this.click('pr', btn, 'Actualisation : bouton « Tâches »');
    return 1500;
  };

  P.stepList = async function (A, s, now) {
    this.setPhase(0);
    if (A.known) { this.unknownTicks = 0; this.wayIdx = 0; }
    if (A.history) return this.leaveHistory(A, s, now);                    // « Mes tâches » : aucune tâche a ouvrir ici
    if (this.nav) {                                                         // « Mes tâches » vient d'etre appuye : on attend l'historique
      if (this.nav.lastClickAt) this.nav = null;                            // bouton « Tâches » appuye : la liste est de retour
      else if (now - this.nav.at < 9000) { this.setStatus('Actualisation : j’attends « Mes tâches »…'); return 600; }
      else { this.nav = null; this.log('« Mes tâches » ne s’est pas ouvert : rechargement'); await this.a.reload('pr'); return 2000; }
    }
    // le robot ne travaille que lorsque « Tâches » est ORANGE dans le menu : sinon il l'appuie d'abord (3 essais ; si l'orange n'est jamais detecte il continue et recommence 2 min plus tard)
    if (A.gagner && A.gagner.on && !A.gagner.act && !A.modal) {
      var g = this.lit || (this.lit = { tries: 0, at: 0 });
      if (g.tries >= 3 && now - g.at > 120000) g.tries = 0;
      if (g.tries < 3) {
        g.tries++; g.at = now;
        this.setStatus('Le menu « Tâches » n’est pas orange : je l’appuie…');
        await this.click('pr', A.gagner, 'Menu « Tâches » pas orange : je l’appuie (' + g.tries + '/3)');
        return 2200;
      }
      if (g.tries === 3) { g.tries = 4; this.log('Menu « Tâches » : orange non détecté après 3 essais, je continue quand même'); }
    } else if (A.gagner && A.gagner.act) this.lit = null;
    if (this.needRefresh) { this.needRefresh = false; return this.refreshList(A, s, now, 'liste parcourue'); }
    if (this.needTop) { this.needTop = false; var sc0 = this.listScroller(A, s); await this.a.scroll('pr', sc0.id, -100000); return 500; }
    if (A.noTasks && !A.rows.length) {
      this.setStatus('Aucune tâche pour le moment : j’attends…');
      if (now - (this.lastIdleReload || 0) > (this.o.speed <= 0.12 ? 12000 : 30000)) { this.lastIdleReload = now; this.stats.passes++; return this.refreshList(A, s, now, 'aucune tâche'); }
      return 4000;
    }
    var cand = A.rows.filter(this.rowOk, this)[0];
    if (cand) {
      var lr = this.lastRow;
      if (lr && lr.key === cand.key && now - lr.at < 20000) {
        lr.n++;
        if (lr.n >= 3) { this.skip.add(cand.key); this.log('La ligne ne s’ouvre pas : ignorée (' + cand.key + ')'); this.lastRow = null; return 500; }
      } else this.lastRow = { key: cand.key, at: now, n: 1, net: cand.net, kind: cand.kind, handle: cand.handle };
      this.setStatus('Je choisis : ' + cand.item.t + (cand.handle ? ' @' + cand.handle : ''));
      await this.click('pr', cand.item, 'Ligne : ' + cand.item.t + (cand.handle ? ' @' + cand.handle : '') + (cand.reward >= 0 ? ' ($' + cand.reward + ')' : ''));
      return 1300;
    }
    if (!A.known) return this.findWay(A, s, now);                      // page non reconnue : on cherche un moyen, SANS JAMAIS s'arreter
    this.unknownTicks = 0; this.gagnerTries = 0;
    return this.explore(A, s, now);
  };

  /** Page PR.SOCIAL non reconnue (tableau de bord, portefeuille, fenetre inconnue...) : le robot ne s'arrete JAMAIS. Il cherche un moyen de revenir a la liste,
   *  dans cet ordre, en boucle : menu « Tâches » (sous le titre « Gagner »), bouton « Tâches », menu « Mes tâches » (puis « Tâches »), Échap, haut de page, rechargement, adresse directe. */
  var WAYS = ['gagner', 'gagner', 'tab', 'mine', 'esc', 'top', 'gagner', 'reload', 'tab', 'mine', 'goto'];
  P.findWay = async function (A, s, now) {
    this.unknownTicks++;
    var n = this.unknownTicks;
    // la page se (re)dessine : liste qui se recharge apres « page suivante », ou premiers instants d'un chargement. On ATTEND avant de repartir au menu (sinon on revient a la page 1 en boucle).
    var settling = this.pagerAt && now - this.pagerAt < 12000;
    if (n <= 3 || (settling && n <= 10)) { this.setStatus(settling ? 'La liste se recharge, j’attends…' : 'Page en chargement, j’attends…'); return 1300; }
    this.setStatus('Page ' + this.site() + ' non reconnue : j’appuie « Tâches » du menu…');
    if (n === 4 || (settling && n === 11)) this.log('Page ' + this.site() + ' non reconnue : je reviens à la liste par le menu « Tâches » (sous « Gagner »)');
    var start = this.wayIdx || 0;                                         // chaque tour essaie le moyen SUIVANT (applicable) de la liste, puis recommence
    for (var k = 0; k < WAYS.length; k++) {
      var wi = (start + k) % WAYS.length, w = WAYS[wi];
      if (w === 'gagner' && A.gagner) { this.wayIdx = wi + 1; this.gagnerAt = now; await this.click('pr', A.gagner, 'Menu « Tâches » : retour à la liste des tâches'); return 1800; }
      if (w === 'tab' && A.tasksTab) { this.wayIdx = wi + 1; await this.click('pr', A.tasksTab, 'Bouton « Tâches » : retour à la liste'); return 1800; }
      if (w === 'mine' && A.mine) { this.wayIdx = wi + 1; await this.click('pr', A.mine, 'Menu « Mes tâches » (puis « Tâches ») : actualisation'); this.nav = { at: now, tries: 0, lastClickAt: 0 }; return 1800; }
      if (w === 'esc') { this.wayIdx = wi + 1; await this.a.key('pr', 'Escape'); return 1200; }
      if (w === 'top') { this.wayIdx = wi + 1; await this.a.scroll('pr', 0, -100000); return 1200; }
      if ((w === 'reload' || w === 'goto') && now - this.gotoAt > 8000) {
        this.wayIdx = wi + 1; this.gotoAt = now;
        if (w === 'reload') { this.log('Page non reconnue : rechargement'); await this.a.reload('pr'); }
        else { this.log('Page non reconnue : retour direct à la liste des tâches'); await this.a.goto('pr', this.o.prUrl); }
        return 2500;
      }
    }
    return 1500;
  };

  P.listScroller = function (A, s) {
    var best = s.scrollers[0], score = -1;
    s.scrollers.forEach(function (z) {
      var n = A.rows.filter(function (r) { var c = cx(r.item), y = cy(r.item); return c >= z.x && c <= z.x + z.w && y >= z.y && y <= z.y + z.h; }).length;
      var sc = n * 100000 + (z.max > 0 ? z.w * z.h / 100 : 0) + (z.id === 0 ? 1 : 0);
      if (z.id !== 0 && z.max <= 0) return;
      if (sc > score) { score = sc; best = z; }
    });
    return best;
  };

  /** Rien d'acceptable a l'ecran : defiler, page suivante, filtre « Instagram », puis attendre et recharger. */
  P.explore = async function (A, s, now) {
    // des taches d'AUTRES reseaux (X, YouTube, TikTok...) se melangent a Instagram : on appuie d'abord le filtre « Instagram » (inutile de parcourir 10 pages de taches non gerees)
    var wantNet = this.o.netTt && this.o.netIg === false ? 'tiktok' : !this.o.netTt ? 'instagram' : '', chipRe = wantNet ? new RegExp('^' + wantNet + '(\\s+\\d+)?$') : null;
    var wantLbl = wantNet === 'tiktok' ? 'TikTok' : 'Instagram';
    if (wantNet && !this.pass.netTried && A.rows.some(function (r) { return r.net && r.net !== wantNet; })) {
      var igf = A.on.filter(function (i) { return chipRe.test(i.n) && i.clk && (cx(i) < s.w * 0.3 || cy(i) < s.h * 0.45); })[0];
      if (igf) { this.pass.netTried = true; await this.click('pr', igf, 'Des tâches d’autres réseaux sont mélangées : filtre « ' + wantLbl + ' »'); this.needTop = true; return 1500; }
    }
    var sc = this.listScroller(A, s);
    var r = await this.a.scroll('pr', sc.id, Math.max(160, Math.round(sc.h * 0.8)));
    if (r && r.after > r.before + 1) { this.pass.scrolls++; this.setStatus('Je fais défiler la liste (' + r.after + '/' + r.max + ')'); return 700; }
    var pg = A.pager;
    if (pg && !pg.last && pg.next) {
      this.pass.pages++; this.needTop = true;
      await this.click('pr', pg.next, 'Page suivante de la liste (' + pg.info.t + ')');
      this.pagerAt = now;                                                  // la liste se recharge : on la laisse se redessiner avant de dire « page non reconnue »
      return 1600;
    }
    if (!this.pass.netTried) {
      this.pass.netTried = true;
      if (wantNet) {
        var ig = A.on.filter(function (i) { return chipRe.test(i.n) && i.clk && (cx(i) < s.w * 0.3 || cy(i) < s.h * 0.45); })[0];
        if (ig) { await this.click('pr', ig, 'Filtre « ' + wantLbl + ' »'); this.needTop = true; return 1500; }
      }
    }
    this.stats.passes++;
    this.setStatus('Aucune tâche acceptable : nouvelle tentative dans quelques secondes…');
    this.log('Liste parcourue sans tâche acceptable (' + A.rows.length + ' ligne(s) vue(s)) : attente puis actualisation (« Mes tâches » › « Tâches »)');
    await this.sleep(this.delay(15000 + this.o.rnd() * 10000));
    this.skip = new Set(Array.from(this.skip).filter(function (k) { return k.indexOf('|3|') < 0; }));   // les commentaires restent ignores
    this.needRefresh = true;                                                                              // actualisation au prochain tour (page relue d'abord)
    return 300;
  };

  // ------------------------------------------------------------ Instagram
  P.finishIg = async function (ok, why) {
    var t = this.task;
    if (t) { t.igDone = ok; if (!ok) t.abort = why || 'échec Instagram'; }
    var nm = this.ig && this.ig.net === 'tiktok' ? 'TikTok' : 'Instagram';
    this.log(ok ? nm + ' : action faite, retour à ' + this.site() : nm + ' : échec (' + why + ')');
    this.stage = 'pr'; this.ig = null;
    await this.a.show('pr');
    this.setPhase(ok ? 3 : 2);
    return 1000;
  };

  P.tickIg = async function () {
    var ig = this.ig, now = this.now();
    if (!ig) { this.stage = 'pr'; await this.a.show('pr'); return 300; }
    var tab = this.tabOf(ig);
    await this.a.show(tab);
    var s = prep(await this.a.snap(tab));
    if (s.cf) { ig.since = now; return this.cfWait(tab, s.cf, now); }
    this.cfClear();
    var on = s.items.filter(function (i) { return i.on && !i.cov; });
    var age = now - ig.since;
    this.setPhase(2);
    if (ig.net === 'tiktok') return this.tickTt(s, on, ig, now, age);
    if (age > this.o.igTimeout) { this.setStatus('Instagram : trop long, tâche annulée'); return this.finishIg(false, 'Instagram illisible après ' + Math.round(this.o.igTimeout / 1000) + ' s'); }
    if (s.items.length < 2 || !this.isIg(s.url) && !/login|accounts/.test(s.url)) {
      if (s.url.indexOf('about:blank') === 0 || s.items.length < 2) { this.setStatus('Instagram : chargement…'); return 700; }
    }
    // connexion Instagram necessaire : on met le chrono en pause
    var logins = on.filter(function (i) { return R.isLoginMarker(i.n); }).length;
    if (/accounts\/login|\/login/.test(s.url) || logins >= 2) {
      ig.wasLogin = true; ig.since = now;
      this.setStatus('Connectez-vous à Instagram (dans le navigateur) : le bot attend…');
      return 2500;
    }
    if (ig.wasLogin) { ig.wasLogin = false; ig.loads++; this.log('Connexion Instagram faite : rechargement du lien'); await this.a.goto('ig', ig.url); return 1500; }
    if (on.some(function (i) { return R.isActionBlocked(i.n); })) {
      // Instagram limite l'action : on ne s'arrete PAS, on fait une PAUSE (de plus en plus longue), puis le bot reprend tout seul ; trop de refus de suite = arret de securite
      this.coolN++;
      if (this.coolN > 5) { this.stop('Instagram limite encore l’action après 5 pauses : arrêt de sécurité (réessayez plus tard, baissez la cadence)'); return 0; }
      var cm = [5, 10, 20, 30, 30][this.coolN - 1];
      this.coolUntil = now + cm * 60000; this.coolWhy = 'Instagram a limité l’action';
      this.log('Instagram a limité l’action (« réessayez plus tard ») : pause de ' + cm + ' min, puis le bot reprend tout seul (' + this.coolN + '/5)');
      this.stage = 'pr'; this.ig = null; await this.a.show('pr'); this.emit();
      return 1000;
    }
    if (on.some(function (i) { return R.isRestricted(i.n); })) { this.log('Profil restreint (âge minimum / accès limité) : tâche impossible, je la laisse (jamais « Le lien ne fonctionne pas »)'); return this.finishIg(false, 'profil restreint'); }
    if (on.some(function (i) { return R.isUnavailable(i.n); })) { this.log('Profil / publication indisponible : tâche annulée (jamais « Le lien ne fonctionne pas »)'); return this.finishIg(false, 'profil indisponible'); }
    // la page doit etre la CIBLE du lien : l'utilisateur a pu naviguer dans l'onglet, ou Instagram a redirige ailleurs
    if (this.isIg(s.url) && !/\/accounts\/|\/challenge|\/login/.test(s.url) && !R.igSameTarget(ig.url, s.url)) {
      ig.navFix = (ig.navFix || 0) + 1;
      if (ig.navFix > 3) return this.finishIg(false, 'la page Instagram ne correspond pas au lien');
      this.log('Instagram : mauvaise page (' + s.url.replace(/^https?:\/\/[^\/]+/, '').slice(0, 40) + ') : retour au lien de la tâche');
      ig.clicked = false; ig.lastPos = null; await this.a.goto('ig', ig.url); ig.since = now - 1000; return 1500;
    }
    var dm = await this.igDismiss(s, ig, now);
    if (dm) return dm;
    return ig.kind === 2 ? this.igLike(s, ig, now, age) : this.igFollow(s, ig, now, age);
  };

  // ------------------------------------------------------------ TikTok (Suivre / J'aime, lus comme sur Instagram)
  /** TikTok : connexion absente = la tâche est laissée, TikTok est mis de côté ~5 min (le robot continue avec Instagram) ; il reprend tout seul ensuite. */
  P.ttNeedLogin = async function (ig, now, why) {
    this.ttBlockUntil = now + 5 * 60000;
    this.log('TikTok : compte non connecté (' + why + ') — connectez-vous à TikTok dans l’onglet du navigateur ; je mets TikTok de côté 5 min et je continue avec Instagram');
    return this.finishIg(false, 'TikTok non connecté');
  };
  P.tickTt = async function (s, on, ig, now, age) {
    var self = this, items = s.items.filter(function (i) { return !i.cov; });
    var limit = Math.max(this.o.igTimeout * 1.5, 20000);
    if (age > limit) { this.setStatus('TikTok : trop long, tâche annulée'); return this.finishIg(false, 'TikTok illisible après ' + Math.round(limit / 1000) + ' s'); }
    if (s.items.length < 2 || s.url.indexOf('about:blank') === 0) { this.setStatus('TikTok : chargement…'); return 700; }
    // verification « puzzle » : a valider a la main, le chrono est en pause
    if (on.some(function (i) { return R.isTtCaptcha(i.n); })) { ig.since = now; this.setStatus('TikTok : validez la vérification (puzzle) dans le navigateur : le bot attend…'); return 2500; }
    // page / video introuvable
    if (on.some(function (i) { return R.isTtUnavailable(i.n); })) { this.log('TikTok : page / vidéo indisponible : tâche laissée (jamais « Le lien ne fonctionne pas »)'); return this.finishIg(false, 'TikTok indisponible'); }
    // la page doit etre la CIBLE du lien
    if (this.isTt(s.url) || R.netOfUrl(s.url) === 'tiktok') {
      if (!/\/login/.test(s.url) && !R.ttSameTarget(ig.url, s.url)) {
        ig.navFix = (ig.navFix || 0) + 1;
        if (ig.navFix > 3) return this.finishIg(false, 'la page TikTok ne correspond pas au lien');
        this.log('TikTok : mauvaise page (' + s.url.replace(/^https?:\/\/[^\/]+/, '').slice(0, 40) + ') : retour au lien de la tâche');
        ig.clicked = false; ig.lastPos = null; await this.a.goto('tt', ig.url); ig.since = now - 1000; return 1500;
      }
    }
    // cookies / fenetres gênantes (« Refuser tout », « Pas maintenant »)
    var cook = on.filter(function (i) { return i.clk && (R.isTtCookieDecline(i.n) || R.isTtDismiss(i.n)); })[0];
    if (cook && (ig.dismissN || 0) < 4 && now - (ig.dismissAt || 0) > 2500) {
      ig.dismissAt = now; ig.dismissN = (ig.dismissN || 0) + 1;
      await this.click('tt', cook, 'TikTok : fenêtre fermée (« ' + cook.t + ' »)'); return 800;
    }
    // connexion : fenetre « Connectez-vous a TikTok » ouverte, ou bouton « Se connecter » du menu (= pas connecte)
    var loginModal = on.filter(function (i) { return R.isTtLoginModal(i.n); }).length >= 1 || /\/login/.test(s.url);
    var loginBtn = on.some(function (i) { return i.clk && R.isTtLoginBtn(i.n); });
    if (loginModal || loginBtn) {
      return this.ttNeedLogin(ig, now, loginModal ? 'fenêtre de connexion' : 'bouton « Se connecter » visible');
    }
    return ig.kind === 2 ? this.ttLike(s, items, on, ig, now, age) : this.ttFollow(s, items, on, ig, now, age);
  };
  /** LE bouton Suivre / Suivis de l'EN-TÊTE du profil (ou de la vidéo) — et aucun autre : ni les comptes suggérés (carrousel qui apparaît sous l'en-tête
   *  après un abonnement), ni le menu de gauche, ni « Message ». Repères, dans l'ordre : 1) la ligne du bouton « Message » (le bouton est juste à sa gauche) ;
   *  2) data-e2e « follow-button » le plus haut ; 3) le plus haut de la colonne principale (l'en-tête est toujours au-dessus des suggestions). */
  P.ttMainFollow = function (items) {
    var c = items.filter(function (x) { return x.clk && !x.dis && x.x >= 200 && (R.isTtFollow(x.n) || R.isTtFollowed(x.n)); });
    if (!c.length) return null;
    var top = function (a, b) { return a.y - b.y; };
    var msg = items.filter(function (x) { return x.clk && x.x >= 200 && R.isTtMessageBtn(x.n); }).sort(top)[0];
    if (msg) {
      var near = c.filter(function (x) { return Math.abs(x.y - msg.y) < 28 && x.x < msg.x; }).sort(function (a, b) { return b.x - a.x; })[0];
      if (near) return near;
    }
    var e2e = c.filter(function (x) { return x.e === 'follow-button'; }).sort(top)[0];
    return e2e || c.sort(top)[0];
  };
  P.ttFollow = async function (s, items, on, ig, now, age) {
    var m = this.ttMainFollow(items);
    // déjà suivi (ou abonnement qui vient de s'afficher) : retour IMMÉDIAT à PR.SOCIAL, sans rien toucher d'autre sur la page
    if (m && R.isTtFollowed(m.n)) { this.setStatus(ig.clicked ? 'Abonnement TikTok effectué, retour à ' + this.site() + '…' : 'Déjà suivi sur TikTok, retour à ' + this.site() + '…'); return this.finishIg(true); }
    if (m && !ig.clicked) {
      if (age < this.settle(1500) || !stable(ig, m)) { this.setStatus('TikTok : j’attends que le profil arrête de bouger…'); return 250; }
      var res = await this.press('tt', m, s, 'TikTok : « ' + m.t + ' »' + (ig.handle ? ' @' + ig.handle : ''));
      if (res === 'clicked') { ig.clicked = true; ig.clickAt = now; this.setStatus('TikTok : Suivre' + (ig.handle ? ' @' + ig.handle : '')); }
      return 500;
    }
    if (ig.clicked) {
      if (now - ig.clickAt < 6000) { this.setStatus('TikTok : j’attends que le suivi s’affiche…'); return 300; }
      ig.retries++;
      if (ig.retries < 2) { ig.clicked = false; ig.lastPos = null; this.log('TikTok : Suivre sans effet après 6 s : nouvel appui'); return 500; }
      return this.finishIg(false, 'Suivre TikTok sans effet après 2 essais');
    }
    this.setStatus('TikTok : je cherche le bouton Suivre…');
    return 600;
  };
  /** Coeur de la VIDEO (colonne d'actions : J'aime / Commentaires / Enregistrer / Partager) : jamais le coeur d'un commentaire. */
  P.ttHeart = function (items) {
    var m = items.filter(function (x) {
      if (!x.clk) return false;
      if (x.e === 'like-icon' || x.e === 'browse-like-icon') return true;
      return R.isTtLike(x.n);
    });
    if (!m.length) return null;
    m.sort(function (a, b) {
      var ea = (a.e === 'like-icon' || a.e === 'browse-like-icon') ? 1 : 0, eb = (b.e === 'like-icon' || b.e === 'browse-like-icon') ? 1 : 0;
      return (eb - ea) || ((b.on ? 1 : 0) - (a.on ? 1 : 0)) || ((b.w >= 24 ? 1 : 0) - (a.w >= 24 ? 1 : 0)) || (a.y - b.y);
    });
    return m[0];
  };
  P.ttLike = async function (s, items, on, ig, now, age) {
    var h = this.ttHeart(items);
    var liked = !!h && (h.pr === 'true' || R.isTtLiked(h.n)) || items.some(function (i) { return i.on && i.clk && R.isTtLiked(i.n); });
    if (liked && (ig.clicked || !h || h.pr === 'true')) { this.setStatus('Like TikTok effectué, retour à ' + this.site() + '…'); return this.finishIg(true); }
    if (h && !ig.clicked) {
      if (!h.on) return this.ttFindHeart(s, ig, now, age);
      if (age < this.settle(1500) || !stable(ig, h)) { this.setStatus('TikTok : j’attends que la vidéo arrête de bouger…'); return 250; }
      var res = await this.press('tt', h, s, "TikTok : J'aime (cœur de la vidéo)");
      if (res === 'clicked') { ig.clicked = true; ig.clickAt = now; this.setStatus("TikTok : J'aime"); }
      return 800;
    }
    if (h && ig.clicked) {
      if (now - ig.clickAt < 3500) { this.setStatus('TikTok : j’attends que le J’aime s’affiche…'); return 400; }       // jamais 2 appuis rapproches : ils annuleraient le like
      if (!h.pr) {                                                                                                      // aucune information d'etat lisible (ni aria-pressed ni etiquette « annuler ») : on laisse 5 s au site, puis on considere le like fait
        if (now - ig.clickAt < 5000) return 400;
        this.setStatus('Like TikTok effectué (état non lisible), retour à ' + this.site() + '…'); return this.finishIg(true);
      }
      ig.retries++;
      if (ig.retries < 2) { ig.clicked = false; ig.lastPos = null; this.log("TikTok : J'aime sans effet après 3,5 s, nouvel appui"); return 700; }
      return this.finishIg(false, "J'aime TikTok sans effet après 2 essais");
    }
    return this.ttFindHeart(s, ig, now, age);
  };
  P.ttFindHeart = async function (s, ig, now, age) {
    this.setStatus('TikTok : je cherche le cœur de la vidéo…');
    if (age < this.settle(3000)) return 600;
    if (age >= 8000 && !ig.escaped) { ig.escaped = true; await this.a.key('tt', 'Escape'); return 600; }
    if (age >= 10000 && !ig.diag) {
      ig.diag = true;
      var cand = s.items.filter(function (i) { return /aim|like|c[œo]eur|heart/.test(i.n) && i.n.length <= 60; }).slice(0, 6)
        .map(function (i) { return '« ' + i.t + ' » ' + (i.on ? 'visible' : 'hors écran') + (i.e ? ' [' + i.e + ']' : '') + ' (' + i.x + ',' + i.y + ' ' + i.w + '×' + i.h + ')'; });
      this.log('TikTok : cœur introuvable — éléments « J’aime » vus : ' + (cand.length ? cand.join(' ; ') : 'aucun'));
    }
    if (now - (ig.scanAt || 0) > 1500) {
      ig.scanAt = now;
      var sc = s.scrollers.filter(function (z) { return z.max > 8; }).sort(function (a, b) { return b.w * b.h - a.w * a.h; })[0];
      if (sc) { var r = await this.a.scroll('tt', sc.id, 150 * (ig.scanDir || 1)); if (r && r.after === r.before) ig.scanDir = -(ig.scanDir || 1); return 500; }
    }
    return 600;
  };

  function stable(ig, it) {
    var pos = [it.x, it.y], ok = !!ig.lastPos && Math.abs(ig.lastPos[0] - pos[0]) <= 3 && Math.abs(ig.lastPos[1] - pos[1]) <= 3;
    ig.lastPos = pos; return ok;
  }
  P.igFollow = async function (s, ig, now, age) {
    var items = s.items.filter(function (i) { return !i.cov; }), on = items.filter(function (i) { return i.on; });
    // « S'abonner » a ouvert l'abonnement PAYANT : retour au profil, puis « Suivre »
    if (on.filter(function (i) { return R.isIgSubPage(i.n); }).length >= 2) {
      if (!ig.subTrap) { ig.subTrap = true; ig.clicked = false; ig.retries = 0; this.log('Abonnement payant ouvert par erreur : retour au profil puis « Suivre »'); }
      if (now - ig.subAt < 900) return 300;
      ig.subAt = now;
      if (++ig.subBacks > 6) return this.finishIg(false, 'abonnement payant : retour impossible');
      await this.a.back('ig'); return 1000;
    }
    var examine = on.some(function (i) { return i.n.startsWith('examinez ce compte'); });
    var f = null;
    items.forEach(function (x) {
      if (!R.isFollowBtn(x.n) || !x.on && !x.clk) return;
      if (R.isSubscribeWord(x.n) && !examine) {
        if (ig.subTrap) return;
        // un vrai « Suivre » existe sur la page (meme ligne ou non) : « S'abonner » est alors l'abonnement PAYANT du createur -> on ne le touche jamais
        var plain = items.some(function (y) { return y !== x && R.isFollowBtn(y.n) && !R.isSubscribeWord(y.n); });
        if (plain) return;
      }
      if (examine) { if (!f || x.y > f.y) f = x; } else if (!f || x.y < f.y) f = x;
    });
    var followed = !examine && on.some(function (i) { return R.isFollowedText(i.n); });
    if (followed) { this.setStatus(ig.clicked ? 'Abonnement effectué, retour à ' + this.site() + '…' : 'Déjà suivi, retour à ' + this.site() + '…'); return this.finishIg(true); }
    if (examine && f) {
      if (!stable(ig, f)) return 250;
      if (now - (ig.lastExamineAt || 0) > 1200) { ig.lastExamineAt = now; ig.clicked = true; ig.clickAt = now; await this.click('ig', f, '« Examinez ce compte » : Suivre'); return 600; }
      return 350;
    }
    if (f && !ig.clicked) {
      if (age < this.settle(1500) || !stable(ig, f)) { this.setStatus('Instagram : j’attends que le profil arrête de bouger…'); return 250; }
      var res = await this.press('ig', f, s, 'Instagram : « ' + f.t + ' »' + (ig.handle ? ' @' + ig.handle : ''));
      if (res === 'clicked') { ig.clicked = true; ig.clickAt = now; this.setStatus('Instagram : Suivre' + (ig.handle ? ' @' + ig.handle : '')); }
      return 800;
    }
    if (f && ig.clicked) {
      if (now - ig.clickAt < 6000) { this.setStatus('Instagram : j’attends que le suivi s’affiche…'); return 400; }
      ig.retries++;
      if (ig.retries < 2) { ig.clicked = false; ig.lastPos = null; this.log('Suivre : sans effet après 6 s : retour au profil puis nouvel appui'); await this.a.goto('ig', ig.url); ig.since = now - 1500; return 1500; }
      return this.finishIg(false, 'Suivre sans effet après 2 essais');
    }
    this.setStatus('Instagram : je cherche le bouton Suivre…');
    return 800;
  };

  /** Coeur du POST (dans la barre d'actions a cote de Commenter / Partager), jamais celui d'un commentaire. */
  P.postHeart = function (s, liked) {
    var items = s.items.filter(function (i) { return !i.cov; });
    var m = items.filter(function (x) { return liked ? R.isLikedIg(x.n) : R.isLikeBtn(x.n); });
    var bar = m.filter(function (x) {
      return items.some(function (y) {
        if (y === x || !y.n) return false;
        var t = y.n;
        if (!(t.startsWith('commenter') || t.startsWith('partager') || t.startsWith('envoyer') || t.startsWith('enregistrer') || t.startsWith('comment') || t.startsWith('share') || t.startsWith('save') || t.startsWith('repartager'))) return false;
        return Math.abs(cy(y) - cy(x)) <= 120 || (Math.abs(cx(y) - cx(x)) <= 90 && Math.abs(cy(y) - cy(x)) <= 420);
      });
    });
    var pool = bar.length ? bar : [];
    if (!pool.length && !liked) pool = m.filter(function (x) { return x.y > 40; });
    if (!pool.length) return null;
    pool.sort(function (a, b) { return ((b.w >= 16 ? 1 : 0) - (a.w >= 16 ? 1 : 0)) || (a.y - b.y); });   // grosse icone d'abord (les coeurs des commentaires sont petits)
    return pool[0];
  };
  P.igLike = async function (s, ig, now, age) {
    var h = this.postHeart(s, false), lk = this.postHeart(s, true);
    var liked = !!lk || (!h && s.items.some(function (i) { return i.on && R.isLikedIg(i.n); }));
    if (liked && (ig.clicked || !h)) { this.setStatus('Like effectué, retour à ' + this.site() + '…'); return this.finishIg(true); }
    if (h && !ig.clicked) {
      if (age < this.settle(1500) || !stable(ig, h)) { this.setStatus('Instagram : j’attends que la publication arrête de bouger…'); return 250; }
      var res = await this.press('ig', h, s, "Instagram : J'aime (cœur du post)");
      if (res === 'clicked') { ig.clicked = true; ig.clickAt = now; this.setStatus("Instagram : J'aime"); }
      return 800;
    }
    if (h && ig.clicked) {
      if (now - ig.clickAt < 4500) { this.setStatus('Instagram : j’attends que le J’aime s’affiche…'); return 400; }   // jamais 2 appuis rapproches : ils annuleraient le like
      ig.retries++;
      if (ig.retries < 2) { ig.clicked = false; ig.lastPos = null; this.log("J'aime : sans effet après 4,5 s, nouvel appui"); return 700; }
      return this.finishIg(false, "J'aime sans effet après 2 essais");
    }
    return this.igFindHeart(s, ig, now, age);
  };

  /** Aucun coeur visible : fenetre a fermer, puis defilement bas / haut (barre d'actions sous la photo, ou colonne de droite d'un reel), journal de diagnostic. */
  P.igFindHeart = async function (s, ig, now, age) {
    this.setStatus('Instagram : je cherche le cœur de la publication…');
    if (age < this.settle(3000)) return 600;
    var reel = /\/(reels?|tv)\//.test(s.url);
    if (age >= 6000 && !ig.escaped) { ig.escaped = true; await this.a.key('ig', 'Escape'); return 600; }          // un voile / une fenetre cache peut-etre le coeur
    if (age >= 9000 && !ig.diag) {
      ig.diag = true;
      var cand = s.items.filter(function (i) { return /aime|like|c[œo]eur|heart|gusta|curtir/.test(i.n) && i.n.length <= 40; }).slice(0, 6)
        .map(function (i) { return '« ' + i.t + ' » ' + (i.on ? 'visible' : i.cov ? 'couvert' : 'hors écran') + ' (' + i.x + ',' + i.y + ' ' + i.w + '×' + i.h + ')'; });
      this.log('Instagram : cœur introuvable' + (reel ? ' (reel)' : '') + ' — éléments « J’aime » vus : ' + (cand.length ? cand.join(' ; ') : 'aucun'));
    }
    if (!reel && now - (ig.scanAt || 0) > 1100) {
      ig.scanAt = now;
      var sc = s.scrollers.filter(function (z) { return z.max > 8; }).sort(function (a, b) { return b.w * b.h - a.w * a.h; })[0];
      if (sc) {
        if (ig.scanDir === undefined) { ig.scanDir = 1; this.log('Instagram : cœur pas visible, je fais défiler la page (bas puis haut)'); }
        if (sc.top >= sc.max - 4) ig.scanDir = -1; else if (sc.top <= 2) ig.scanDir = 1;
        var r = await this.a.scroll('ig', sc.id, ig.scanDir * Math.max(200, Math.round(sc.h * 0.6)));
        if (r && r.after === r.before) ig.scanDir = -ig.scanDir;
        return 500;
      }
    }
    return 600;
  };

  /** Fenetre Instagram qui gene (« Pas maintenant », « Plus tard ») : on la ferme (4 fois au plus par page). */
  P.igDismiss = async function (s, ig, now) {
    // feuille « Connaissez-vous X ? » : on CONFIRME avec « Suivre quand même » (jamais « Annuler », qui abandonne l'abonnement)
    var fa = s.items.filter(function (i) { return i.on && !i.cov && i.clk && R.isFollowAnyway(i.n); })[0];
    if (fa && (ig.anywayN || 0) < 4) {
      if (now - (ig.anywayAt || 0) < 1800) return 600;
      ig.anywayAt = now; ig.anywayN = (ig.anywayN || 0) + 1; ig.clicked = true;
      await this.click('ig', fa, 'Instagram : « ' + fa.t + ' » (confirmation de l’abonnement)');
      return 1200;
    }
    var d = s.items.filter(function (i) { return i.on && !i.cov && i.clk && R.isIgDismiss(i.n); })[0];
    if (!d || (ig.dismissN || 0) >= 4 || now - (ig.dismissAt || 0) < 2500) return 0;
    ig.dismissAt = now; ig.dismissN = (ig.dismissN || 0) + 1;
    await this.click('ig', d, 'Instagram : fenêtre fermée (« ' + d.t + ' »)');
    return 800;
  };

  return { Bot: Bot, analyzePr: analyzePr, prep: prep, PHASES: PHASES };
});
