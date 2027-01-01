/* TurboPR PC : interface (transport, séquence, canaux, réglages, jeton, statistiques).
 * Le « cerveau » (core/bot.js) tourne ici et pilote le navigateur par IPC -> processus principal -> DevTools :
 *   - navigateur INTÉGRÉ (par défaut) : deux vues Chromium posées par le processus principal à la place de la scène (#stageBody) ;
 *   - ou Chrome / Edge / Brave réel (au choix, dans Réglages › Navigateur : connexion Google, extensions...).
 * PLUSIEURS NAVIGATEURS (1 par défaut, 4 au maximum) : chacun a son site de tâches (PR.SOCIAL ou TurboAbonnés, au choix), son Instagram, son profil / ses connexions, son robot (Bot),
 * ses réglages et ses statistiques. Un seul jeton pour tout le logiciel. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var api = window.prbot || null;
  var Pf = window.PRPrefs, R = window.PRRules, PH = window.PRBot.PHASES;
  var IDS = ['1', '2', '3', '4'], MAX = 4;

  function safeStorage() { try { var s = window.localStorage; s.setItem('__t', '1'); s.removeItem('__t'); return s; } catch (e) { return new Pf.MemStorage(); } }
  var storage = safeStorage();
  var noop = function () { /* ignore */ };

  // ================================================================ les navigateurs (instances)
  var menuOpen = false, insts = {}, G = { count: 1, sel: '1', grid: false, nopan: false };
  try { var gj = JSON.parse(storage.getItem('prbot-global') || '{}'); if (gj.nopan === true) G.nopan = true; if (gj.count >= 1 && gj.count <= MAX) G.count = gj.count | 0; if (IDS.indexOf(gj.sel) >= 0 && gj.sel <= String(G.count)) G.sel = gj.sel; G.grid = !!gj.grid && G.count > 1; } catch (e) { /* neuf */ }
  function saveG() { try { storage.setItem('prbot-global', JSON.stringify(G)); } catch (e) { /* ignore */ } }

  function Inst(id) {
    this.id = id;
    var first = id === '1';
    var key = first ? undefined : 'prbot-prefs-v2-' + id, fresh = !first && storage.getItem(key) === null;
    this.store = new Pf.Store(storage, key);
    this.stats = new Pf.Stats(storage, null, first ? undefined : 'prbot-st-ig' + id + '-');
    if (fresh && insts['1']) {                                              // un nouveau navigateur démarre avec les réglages du 1er (puis chacun est indépendant)
      var base = Object.assign({}, insts['1'].store.all()); base.port = Math.min(65530, (parseInt(base.port, 10) || 9223) + (parseInt(id, 10) - 1));
      this.store.set(base);
    }
    this.bot = null; this.adapter = null; this.previewTab = 'pr'; this.chromeSt = null; this.emb = { pr: null, ig: null, tt: null }; this.opening = false;
    this.uiLog = []; this.lastCounts = { c: 0, s: 0 }; this.lastLogLen = 0; this.activity = 0; this.busyShot = false; this.starting = false;
    this.lastShot = 0; this.shotFails = 0; this.last = null;
  }
  Inst.prototype.P = function () { return this.store.all(); };
  Inst.prototype.isEmb = function () { return this.P().mode === 'embedded'; };
  function ensureInsts() { for (var i = 0; i < G.count; i++) if (!insts[IDS[i]]) insts[IDS[i]] = new Inst(IDS[i]); }
  ensureInsts();
  var view = 'bot';
  function I() { return insts[G.sel]; }
  function P() { return I().P(); }
  function list() { return IDS.slice(0, G.count).map(function (id) { return insts[id]; }); }
  function isSel(inst) { return inst.id === G.sel; }
  function runningOf(inst) { return !!(inst.bot && inst.bot.running); }

  var KIND = { auto: 'le navigateur', chrome: 'Chrome', edge: 'Edge', brave: 'Brave', custom: 'le navigateur' };
  function isEmb() { return I().isEmb(); }
  function bName(inst) { inst = inst || I(); return inst.isEmb() ? 'le navigateur' : (KIND[inst.P().browser] || 'le navigateur'); }
  function siteOf(inst) { return Pf.siteOf((inst || I()).P()); }
  function hint(inst) {
    inst = inst || I();
    var sn = siteOf(inst).name;
    return inst.isEmb()
      ? 'Connectez-vous à ' + sn + ' puis à Instagram dans la fenêtre ci-dessous (si Cloudflare demande une vérification, validez-la vous-même), ensuite « Démarrer ».'
      : 'Cliquez sur « Ouvrir ' + bName(inst) + ' », connectez-vous à ' + sn + ' (et validez Cloudflare si demandé) puis à Instagram, ensuite « Démarrer ».';
  }
  var licInfo = null, view0 = 'bot';

  function ts() { var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; }; return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()); }
  function logLine(m, inst) {
    inst = inst || I();
    if (runningOf(inst)) inst.bot.log(m);
    else { inst.uiLog.push(ts() + '  ' + m); if (inst.uiLog.length > 200) inst.uiLog.shift(); if (isSel(inst)) renderLogs(inst.bot ? inst.bot.journal.slice(-200) : inst.uiLog); }
  }
  function say(id, text, cls) { var e = $(id); e.textContent = text || ''; e.className = (e.className.replace(/\b(ok|bad)\b/g, '').trim() + (cls ? ' ' + cls : '')).trim(); }

  // ================================================================ navigation
  var VIEWS = { bot: null, settings: 'vSettings', license: 'vLicense', stats: 'vStats', log: 'vLog' };
  function showView(name) {
    view = name;
    Object.keys(VIEWS).forEach(function (k) { if (VIEWS[k]) $(VIEWS[k]).hidden = (k !== name); });
    Array.prototype.forEach.call(document.querySelectorAll('#nav button'), function (b) { b.classList.toggle('on', b.getAttribute('data-view') === name); });
    if (name === 'stats') renderStats();
    if (name === 'license') refreshLicense();
    if (name === 'log') { var lb = $('logBox'); lb.scrollTop = lb.scrollHeight; }
    syncLayout();                                                // les vues natives du navigateur intégré se cachent sous les panneaux
  }
  Array.prototype.forEach.call(document.querySelectorAll('#nav button'), function (b) { b.onclick = function () { showView(b.getAttribute('data-view')); }; });
  Array.prototype.forEach.call(document.querySelectorAll('[data-close]'), function (b) { b.onclick = function () { showView('bot'); }; });
  $('licChip').onclick = function () { showView('license'); };
  $('bLogMore').onclick = function () { showView('log'); };
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && view !== 'bot') showView('bot'); });

  // ================================================================ apparence (commune à tous les navigateurs : mémorisée avec le 1er)
  function skinStore() { return insts['1'].store; }
  function applySkin() {
    var s = skinStore().all().skin;
    document.documentElement.setAttribute('data-skin', s);
    $('bSkinT').textContent = s === 'gamer' ? 'Mode pro' : 'Mode gamer';
    Array.prototype.forEach.call(document.querySelectorAll('#sSkin button'), function (b) { b.classList.toggle('on', b.getAttribute('data-skin') === s); });
  }
  $('bSkin').onclick = function () { skinStore().set({ skin: skinStore().all().skin === 'gamer' ? 'pro' : 'gamer' }); applySkin(); };
  Array.prototype.forEach.call(document.querySelectorAll('#sSkin button'), function (b) { b.onclick = function () { skinStore().set({ skin: b.getAttribute('data-skin') }); applySkin(); }; });

  // ================================================================ réglages (mêmes que l'APK ; propres à chaque navigateur)
  var NUM = { sMinGap: 'minGap', sMaxGap: 'maxGap', sPauseEvery: 'pauseEvery', sPauseMin: 'pauseMin', sPauseMax: 'pauseMax', sMaxDay: 'maxPerDay', sMaxHour: 'maxPerHour', sPort: 'port' };
  var CHK = { sNetIg: 'netIg', sNetTt: 'netTt', rkTt: 'netTt', sKindFollow: 'kindFollow', sKindLike: 'kindLike', sCursor: 'cursor', sPreview: 'preview', sNotif: 'notif', sSaver: 'dataSaver', sTest: 'testMode', rkFollow: 'kindFollow', rkLike: 'kindLike' };

  function fillSettings() {
    var p = P(), id;
    for (id in NUM) $(id).value = p[NUM[id]];
    for (id in CHK) $(id).checked = !!p[CHK[id]];
    $('sBrowser').value = p.browserPath; $('sBrowserKind').value = p.browser;
    $('setInst').textContent = G.count > 1 ? '· Navigateur ' + G.sel : '';
    $('rmRow').hidden = !(G.count > 1 && G.sel === String(G.count));
    renderKnob(); paintSite();
    Array.prototype.forEach.call(document.querySelectorAll('#sMode button'), function (b) { b.classList.toggle('on', b.getAttribute('data-mode') === p.mode); });
    Array.prototype.forEach.call($('sPriv').children, function (b) { b.classList.toggle('on', (b.getAttribute('data-priv') === '1') === !!p.priv); });
    $('sPrivHint').textContent = p.priv
      ? (p.mode === 'chrome' ? 'Fenêtre privée (incognito) : Chrome / Edge / Brave s’ouvre en navigation privée avec un profil à part ; rien n’est gardé à la fermeture, il faut se reconnecter à la main à chaque ouverture.' : 'Fenêtre privée : la session reste en mémoire et est effacée quand on ferme le navigateur ; il faut se reconnecter à la main à chaque ouverture. (Cela ne change ni votre adresse IP ni votre ordinateur.)')
      : 'Fenêtre normale : vos connexions sont gardées d’une fois à l’autre.';
    applyMode();
  }
  function onSetting(patch) { I().store.set(patch); fillSettings(); applyLive(I()); paintPrep(); paintDay(); }
  Object.keys(NUM).forEach(function (id) { $(id).onchange = function () { var o = {}; o[NUM[id]] = $(id).value; onSetting(o); }; });
  Object.keys(CHK).forEach(function (id) { $(id).onchange = function () { var o = {}; o[CHK[id]] = $(id).checked; onSetting(o); }; });
  $('sBrowser').onchange = function () { onSetting({ browserPath: $('sBrowser').value }); };
  $('sBrowserKind').onchange = function () { onSetting({ browser: $('sBrowserKind').value }); };
  Array.prototype.forEach.call(document.querySelectorAll('#sMode button'), function (b) {
    b.onclick = function () {
      var m = b.getAttribute('data-mode'), inst = I();
      if (m === inst.P().mode) return;
      if (runningOf(inst)) { logLine('Arrêtez le robot avant de changer de navigateur'); return; }
      inst.chromeSt = null; inst.emb = { pr: null, ig: null };
      onSetting({ mode: m }); buildGrid();
      if (api) { if (m === 'embedded') openBrowser(inst, true).catch(noop); else pollChrome(); }
    };
  });
  Array.prototype.forEach.call($('sPriv').children, function (b) {
    b.onclick = async function () {
      var inst = I(), want = b.getAttribute('data-priv') === '1';
      if (want === !!inst.P().priv) return;
      if (runningOf(inst)) { logLine('Arrêtez le robot avant de changer de fenêtre (normale / privée)'); say('chromeMsg', 'Arrêtez d’abord le robot', 'bad'); return; }
      var wasOpen = !!(inst.chromeSt && (inst.chromeSt.connected || inst.chromeSt.alive));
      if (api && wasOpen) { try { await api.chrome.quit(inst.id); } catch (e) { say('chromeMsg', e.message, 'bad'); return; } }
      inst.chromeSt = null; inst.emb = { pr: null, ig: null };
      onSetting({ priv: want }); buildGrid(); renderInst();
      if (api && wasOpen) { if (inst.isEmb()) openBrowser(inst, true).catch(noop); else say('chromeMsg', 'Navigateur fermé : cliquez « Ouvrir » pour le rouvrir en fenêtre ' + (want ? 'privée' : 'normale'), 'ok'); }
    };
  });
  $('bReset').onclick = function () { var keep = { skin: P().skin }; I().store.reset(); I().store.set(keep); fillSettings(); applyLive(I()); };

  /** Réglages modifiés pendant que le robot tourne : appliqués tout de suite. */
  function applyLive(inst) {
    if (!runningOf(inst)) return;
    var p = inst.P(), o = Pf.botOptions(p, 0); delete o.dayDone; delete o.siteName; delete o.prUrl; delete o.prHost;      // le site ne change pas pendant la marche
    Object.keys(o).forEach(function (k) { inst.bot.o[k] = o[k]; });
    inst.bot.o.testMode = p.testMode;
    if (inst.adapter) inst.adapter.cursor = p.cursor;
  }

  // ---- bouton rotatif de vitesse
  function renderKnob() {
    var l = P().speed, k = $('kSpeed');
    k.firstElementChild.style.setProperty('--a', (-120 + (l - 1) * 48) + 'deg');
    k.setAttribute('aria-valuenow', l); k.setAttribute('aria-valuetext', Pf.speedName(l));
    $('kName').textContent = Pf.speedName(l); $('kFactor').textContent = '×' + String(Pf.speedFactor(l).toFixed(2)).replace(/0$/, '').replace('.', ',');
    Array.prototype.forEach.call($('lvls').children, function (b, i) { b.classList.toggle('on', i + 1 === l); });
  }
  function setSpeed(v) { v = Math.max(1, Math.min(6, v)); if (v !== P().speed) onSetting({ speed: v }); }
  (function knob() {
    var k = $('kSpeed'), lv = $('lvls'), drag = false, y0 = 0, l0 = 2;
    Pf.SPEED_NAMES.forEach(function (n, i) { var b = document.createElement('button'); b.textContent = n; b.onclick = function () { setSpeed(i + 1); }; lv.appendChild(b); });
    k.addEventListener('pointerdown', function (e) { drag = true; y0 = e.clientY; l0 = P().speed; try { k.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ } });
    k.addEventListener('pointermove', function (e) { if (drag) setSpeed(l0 + Math.round((y0 - e.clientY) / 22)); });
    ['pointerup', 'pointercancel'].forEach(function (n) { k.addEventListener(n, function () { drag = false; }); });
    k.addEventListener('wheel', function (e) { e.preventDefault(); setSpeed(P().speed + (e.deltaY < 0 ? 1 : -1)); }, { passive: false });
    k.addEventListener('keydown', function (e) {
      var m = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 };
      if (m[e.key]) { e.preventDefault(); setSpeed(P().speed + m[e.key]); } else if (e.key === 'Home') setSpeed(1); else if (e.key === 'End') setSpeed(6);
    });
  })();

  // ================================================================ séquence, compteurs, console
  var seq = $('seq');
  PH.forEach(function (p, i) {
    var d = document.createElement('div'), n = document.createElement('i'), t = document.createElement('span');
    d.className = 'step'; d.setAttribute('data-n', i + 1); n.textContent = i + 1; t.textContent = p === 'VÉRIFICATION' ? 'VÉRIF.' : p;
    d.appendChild(n); d.appendChild(t); d.title = p; d.id = 'st' + i; seq.appendChild(d);
  });
  var vuL = $('vuL'), vuR = $('vuR');
  for (var q = 0; q < 16; q++) { vuL.appendChild(document.createElement('i')); vuR.appendChild(document.createElement('i')); }

  function renderLogs(lines) {
    var txt = lines.join('\n');
    [['logBox', txt], ['conBox', lines.slice(-9).join('\n')]].forEach(function (a) {
      var b = $(a[0]), atEnd = b.scrollTop + b.clientHeight >= b.scrollHeight - 30;
      b.textContent = a[1]; if (atEnd) b.scrollTop = b.scrollHeight;
    });
  }
  var IDLE = new window.PRBot.Bot({ now: Date.now, sleep: function () { return Promise.resolve(); } }, {}).state();
  function paintDay() {
    paintMulti();
    var inst = I(), p = inst.P(), n = inst.stats.doneToday();
    $('lcdDay').textContent = p.maxPerDay > 0 ? n + ' / ' + p.maxPerDay : String(n);
    var goal = p.maxPerDay > 0 ? p.maxPerDay : 50, t7 = inst.stats.total7()[0];
    $('gGoal').textContent = 'objectif du jour : ' + n + ' / ' + goal + (p.maxPerHour > 0 ? ' · dernière heure : ' + window.PRRules.hourCount(inst.stats.hourStamps(), Date.now()) + ' / ' + p.maxPerHour : '');
    $('gLevel').textContent = 1 + Math.floor(t7 / 25); $('gXp').style.width = Math.round((t7 % 25) / 25 * 100) + '%';
  }
  /** Mise à jour d'un robot (n'importe quel navigateur) : statistiques de CE navigateur ; l'écran seulement si c'est le navigateur affiché. */
  function onBotUpdate(inst, st) {
    inst.last = st;
    if (st.stats.cancelled > inst.lastCounts.c) inst.stats.add(Pf.ST.CANCEL, st.stats.cancelled - inst.lastCounts.c);
    if (st.stats.skipped > inst.lastCounts.s) inst.stats.add(Pf.ST.SKIP, st.stats.skipped - inst.lastCounts.s);
    inst.lastCounts = { c: st.stats.cancelled, s: st.stats.skipped };
    if (st.journal.length !== inst.lastLogLen) { inst.activity = Math.min(1, inst.activity + 0.6); inst.lastLogLen = st.journal.length; }
    if (isSel(inst)) { paintDom(st); paintSite(); }
    paintChips(); paintCells();
  }
  function paintDom(st) {
    var inst = I();
    PH.forEach(function (_p, i) { $('st' + i).className = 'step' + (st.running && i === st.phase ? ' on' : (st.running && i < st.phase ? ' done' : '')); });
    $('ph').style.width = st.running ? Math.round((st.phase + 1) / PH.length * 100) + '%' : '0%';
    $('lcdStatus').textContent = st.status; $('lcdStatus').title = st.status;
    $('lcdSession').textContent = st.sessionDone; $('gCombo').textContent = st.sessionDone;
    $('lcdGap').textContent = st.gapLeft > 0 ? Math.ceil(st.gapLeft / 1000) + ' s' : '—';
    $('bStart').disabled = st.running || inst.starting; $('bPause').disabled = !st.running; $('bStop').disabled = !st.running;
    $('bPauseT').textContent = st.paused ? 'Reprendre' : 'Pause';
    var t = st.task;
    $('tkKind').textContent = t ? (t.kind === 1 ? 'ABONNEMENT' : t.kind === 2 ? "J'AIME" : t.kind === 3 ? 'COMMENTAIRE' : 'TÂCHE') : '—'; $('tkKind').setAttribute('data-k', t ? t.kind : 0);
    $('tkText').textContent = t ? (t.handle ? '@' + String(t.handle).replace(/^@/, '') : 'en cours…') + (t.net ? ' · ' + t.net : '') : (st.running ? 'Recherche d’une tâche…' : 'Aucune tâche en cours');
    var cf = $('cfBanner'); cf.hidden = !st.cf;
    if (st.cf) $('cfText').textContent = st.cf === 'blocked'
      ? (inst.isEmb() ? 'Accès refusé par Cloudflare : changez de réseau ou attendez, puis rechargez la page. Si cela persiste, choisissez Chrome, Edge ou Brave dans Réglages › Navigateur.' : 'Accès refusé par Cloudflare : changez de réseau ou attendez, puis rechargez la page dans le navigateur.')
      : 'Vérification de sécurité en cours : validez-la vous-même dans la page du navigateur, le robot attend.';
    renderLogs(st.journal); paintDay();
  }
  function onTaskDone(inst, t) { inst.stats.done(t && t.kind); if (isSel(inst)) paintDay(); paintMulti(); }

  // ---- afficheur d'activité (décoratif : il monte à chaque ligne du journal)
  setInterval(function () {
    if (view !== 'bot') return;
    var inst = I(), run = runningOf(inst);
    inst.activity = Math.max(0, inst.activity * 0.9 - 0.01);
    var base = run ? 0.12 : 0;
    [vuL, vuR].forEach(function (m) {
      var lv = Math.round(Math.min(1, base + inst.activity * (0.75 + Math.random() * 0.5)) * 16);
      Array.prototype.forEach.call(m.children, function (c, i) { c.className = i < lv ? 'on' + (i > 12 ? ' h' : i > 8 ? ' m' : '') : ''; });
    });
  }, 110);

  // ================================================================ lancer / pause / arrêter (un robot par navigateur)
  function ioFor(id) {            // contrat « io » de core/chrome-adapter.js, lié à CE navigateur
    var c = api.chrome.io;
    return { send: function (t, m, p, x) { return c.send(id, t, m, p, x); }, probe: function (t) { return c.probe(id, t); }, activate: function (t) { return c.activate(id, t); },
      takeNewWindows: function () { return c.takeNewWindows(id); }, setCapture: function (o) { return c.setCapture(id, o); }, setSaver: function (o) { return c.setSaver ? c.setSaver(id, o) : Promise.resolve(true); }, tabUrl: function (t) { return c.tabUrl(id, t); }, readClipboard: function () { return c.readClipboard(); } };
  }
  async function start(inst) {
    inst = inst || I();
    if (inst.starting || runningOf(inst)) return;
    var p = inst.P();
    if ((!p.netIg && !p.netTt) || (!p.kindFollow && !p.kindLike)) { if (isSel(inst)) $('lcdStatus').textContent = 'Cochez au moins « Abonnement » ou « J\'aime »'; return; }
    inst.starting = true; if (isSel(inst)) $('bStart').disabled = true;
    try {
      var li = await refreshLicense();
      if (!li || !li.active) { showView('license'); say('tokenMsg', li ? li.text : 'Jeton indisponible', 'bad'); return; }
      if (!api) { if (isSel(inst)) $('lcdStatus').textContent = 'Fonction disponible seulement dans l’application'; return; }
      if (!inst.chromeSt || !inst.chromeSt.connected) { await openBrowser(inst, true); }
      inst.adapter = new window.ChromeAdapter(ioFor(inst.id), { cursor: p.cursor, saver: p.dataSaver, ui: { show: function (tab) { showStage(inst, tab); } } });
      var o = Pf.botOptions(p, inst.stats.doneToday()); o.hourSeed = inst.stats.hourStamps();
      inst.bot = new window.PRBot.Bot(inst.adapter, Object.assign(o, { testMode: p.testMode, onUpdate: function (st) { onBotUpdate(inst, st); }, onTaskDone: function (t) { onTaskDone(inst, t); } }, testOpts(inst)));   // testOpts : reserve aux tests (faux sites)
      inst.lastCounts = { c: 0, s: 0 }; inst.lastLogLen = 0;
      if (isSel(inst)) showView('bot');
      var run = inst.bot.run(); inst.starting = false;
      await run; ended(inst);
    } catch (e) {
      var msg = e && e.message ? e.message : String(e);
      if (isSel(inst)) $('lcdStatus').textContent = msg;
      logLine('Erreur : ' + msg, inst);
    } finally { inst.starting = false; if (inst.bot) onBotUpdate(inst, inst.bot.state()); else if (isSel(inst)) $('bStart').disabled = false; }
  }
  function ended(inst) {
    if (!inst.bot) return;
    onBotUpdate(inst, inst.bot.state());
    if (inst.P().notif && api && api.app) api.app.notify('TurboPR PC' + (G.count > 1 ? ' · Navigateur ' + inst.id : ''), inst.bot.status).catch(noop);
  }
  function pauseToggle(inst) { if (!inst.bot) return; if (inst.bot.paused) inst.bot.resume(); else inst.bot.pause(); onBotUpdate(inst, inst.bot.state()); }
  function stopInst(inst, why) { if (inst.bot && inst.bot.running) { inst.bot.stop(why || 'Arrêté par l’utilisateur'); onBotUpdate(inst, inst.bot.state()); } }
  $('bStart').onclick = function () { start(I()); };
  $('bPause').onclick = function () { pauseToggle(I()); };
  $('bStop').onclick = function () { stopInst(I()); };
  $('bAllStart').onclick = function () { list().forEach(function (i) { start(i); }); };
  $('bAllStop').onclick = function () { list().forEach(function (i) { stopInst(i); }); };

  // ================================================================ site de chaque navigateur : PR.SOCIAL ou TurboAbonnés (même robot, mêmes réglages)
  function paintSite() {
    var inst = I(), st = siteOf(inst), run = runningOf(inst);
    Array.prototype.forEach.call($('siteSeg').children, function (b) { b.classList.toggle('on', b.getAttribute('data-site') === inst.P().site); b.disabled = run; });
    $('tPr').textContent = 'Tâches'; $('tPr').title = 'Page des tâches de ' + st.name; $('rkSiteT').textContent = 'Site : ' + st.name; $('pvPrT').textContent = st.name;
  }
  function setSite(inst, site) {
    if (site !== 'pr' && site !== 'turbo') return;
    if (inst.P().site === site) return;
    if (runningOf(inst)) { logLine('Arrêtez le robot avant de changer de site', inst); return; }
    inst.store.set({ site: site });
    inst.emb = { pr: null, ig: inst.emb.ig };
    logLine('Site de ce navigateur : ' + siteOf(inst).name, inst);
    if (api && api.chrome && api.chrome.site) api.chrome.site(inst.id, site).catch(function (e) { logLine('Changement de site : ' + e.message, inst); });
    if (isSel(inst)) { paintSite(); say('chromeMsg', hint(inst)); paintPrep(); }
    paintCells();
  }
  Array.prototype.forEach.call($('siteSeg').children, function (b) { b.onclick = function () { setSite(I(), b.getAttribute('data-site')); }; });

  // ================================================================ barre des navigateurs, vue « Tous »
  function chipLabel(inst) { return 'Navigateur ' + inst.id + (inst.P().priv ? ' · privé' : ''); }
  /** Plusieurs comptes : un petit afficheur par navigateur (aujourd'hui · session · écart). */
  function buildMulti() {
    var box = $('lcdMulti'), multi = G.count >= 2;
    box.innerHTML = ''; box.hidden = !multi; document.querySelector('.lcds').classList.toggle('multi', multi); document.querySelector('.lcds').classList.toggle('many', G.count >= 3);
    if (!multi) return;
    list().forEach(function (inst) {
      var d = document.createElement('div'); d.className = 'lcd lm'; d.setAttribute('data-id', inst.id);
      d.innerHTML = '<div class="lmh"></div><div class="lmv"><div><u>auj.</u><i class="d">0</i></div><div><u>ses.</u><i class="s">0</i></div><div><u class="lf">écart</u><u class="ls">éc.</u><i class="g">—</i></div></div>';
      d.onclick = function () { select(inst.id); };
      box.appendChild(d);
    });
    paintMulti();
  }
  function paintMulti() {
    if (G.count < 2) return;
    list().forEach(function (inst) {
      var d = $('lcdMulti').querySelector('.lm[data-id="' + inst.id + '"]'); if (!d) return;
      var st = inst.last, p = inst.P(), n = inst.stats.doneToday();
      d.classList.toggle('sel', isSel(inst));
      var h = d.querySelector('.lmh'); h.textContent = 'N' + inst.id; if (p.priv) { var sm = document.createElement('small'); sm.textContent = 'PRIVÉ'; h.appendChild(sm); }
      d.querySelector('.d').textContent = p.maxPerDay > 0 ? n + '/' + p.maxPerDay : String(n);
      d.querySelector('.s').textContent = st ? String(st.sessionDone) : '0';
      d.querySelector('.g').textContent = st && st.gapLeft > 0 ? Math.ceil(st.gapLeft / 1000) + 's' : '—';
      d.title = 'Navigateur ' + inst.id + ' : aujourd’hui ' + n + (p.maxPerDay > 0 ? ' sur ' + p.maxPerDay : '') + ' · session ' + (st ? st.sessionDone : 0) + ' · écart ' + (st && st.gapLeft > 0 ? Math.ceil(st.gapLeft / 1000) + ' s' : '—');
    });
  }
  function paintChips() {
    paintMulti();
    var box = $('instChips');
    list().forEach(function (inst) {
      var b = box.querySelector('[data-id="' + inst.id + '"]'); if (!b) return;
      var run = runningOf(inst), st = inst.last;
      b.classList.toggle('on', isSel(inst)); b.setAttribute('aria-selected', isSel(inst) ? 'true' : 'false');
      b.querySelector('.led').setAttribute('data-s', run ? (st && (st.paused || st.cool) ? 'warn' : 'ok') : (inst.chromeSt && inst.chromeSt.connected ? 'off' : 'off'));
      b.querySelector('em').textContent = run ? String(st ? st.sessionDone : 0) : '';
      b.title = chipLabel(inst) + (run ? ' : robot en marche' : '');
    });
  }
  function renderInst() {
    var box = $('instChips'); box.innerHTML = '';
    list().forEach(function (inst) {
      var b = document.createElement('button'); b.className = 'chip ichip'; b.setAttribute('role', 'tab'); b.setAttribute('data-id', inst.id);
      var led = document.createElement('i'); led.className = 'led'; var t = document.createElement('span'); t.textContent = chipLabel(inst); var n = document.createElement('em');
      b.appendChild(led); b.appendChild(t); b.appendChild(n);
      b.onclick = function () { select(inst.id); };
      box.appendChild(b);
    });
    $('bAddInst').hidden = G.count >= MAX;
    Array.prototype.forEach.call($('cntSeg').children, function (b) { var on = String(b.getAttribute('data-n')) === String(G.count); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    buildMulti();
    $('viewSeg').hidden = G.count < 2; $('bAllStart').hidden = G.count < 2; $('bAllStop').hidden = G.count < 2;
    Array.prototype.forEach.call($('viewSeg').children, function (b) { b.classList.toggle('on', (b.getAttribute('data-v') === 'grid') === !!G.grid); });
    document.querySelector('.stage').classList.toggle('multi', !!G.grid);
    $('gridBox').hidden = !G.grid; $('pvImg').hidden = true;
    buildGrid(); paintChips(); paintCells();
  }
  function buildGrid() {
    var box = $('gridBox'); box.innerHTML = '';
    box.setAttribute('data-n', G.count);
    if (!G.grid) { updatePreviewBox(); return; }
    $('pvEmpty').hidden = true;
    list().forEach(function (inst) {
      var c = document.createElement('div'); c.className = 'gcell'; c.setAttribute('data-id', inst.id);
      c.innerHTML = '<div class="gh"><i class="led"></i><b></b><span class="gs"></span><span class="sp"></span>' +
        '<select class="gsite" aria-label="Site de ce navigateur" title="Site de ce navigateur"><option value="pr">PR.SOCIAL</option><option value="turbo">TurboAbonnés</option></select><button class="tab gt" data-t="pr">PR</button><button class="tab gt" data-t="ig">IG</button><button class="tab gt" data-t="tt">TT</button><button class="tab ic gplay" title="Démarrer ce robot" aria-label="Démarrer ce robot"><svg viewBox="0 0 24 24"><path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none"/></svg></button><button class="tab ic gstop" title="Arrêter ce robot" aria-label="Arrêter ce robot"><svg viewBox="0 0 24 24"><path d="M6 6h12v12H6z" fill="currentColor" stroke="none"/></svg></button></div><div class="gv"></div><div class="gf"><span class="gl"></span><span class="gc"></span></div>';
      c.querySelector('b').textContent = chipLabel(inst);
      c.querySelector('b').onclick = function () { select(inst.id); };
      Array.prototype.forEach.call(c.querySelectorAll('.gt'), function (b) { b.onclick = function () { select(inst.id); pick(inst, b.getAttribute('data-t')); }; });
      c.querySelector('.gsite').onchange = function () { setSite(inst, this.value); };
      c.querySelector('.gplay').onclick = function () { start(inst); };
      c.querySelector('.gstop').onclick = function () { stopInst(inst); };
      box.appendChild(c);
    });
    paintCells(); syncLayout();
  }
  function paintCells() {
    if (!G.grid) return;
    list().forEach(function (inst) {
      var c = $('gridBox').querySelector('.gcell[data-id="' + inst.id + '"]'); if (!c) return;
      var st = inst.last, run = runningOf(inst);
      c.classList.toggle('sel', isSel(inst));
      c.querySelector('.led').setAttribute('data-s', run ? (st && (st.paused || st.cool) ? 'warn' : 'ok') : 'off');
      c.querySelector('.gs').textContent = st ? String(st.status || '').slice(0, 46) : '';
      var gsel = c.querySelector('.gsite'); gsel.value = inst.P().site; gsel.disabled = run;
      Array.prototype.forEach.call(c.querySelectorAll('.gt[data-t="pr"]'), function (b) { b.textContent = siteOf(inst).short; b.title = siteOf(inst).name; });
      var jl = (inst.bot ? inst.bot.journal : inst.uiLog), cnt = st ? st.stats : null;
      c.querySelector('.gl').textContent = jl.length ? jl.slice(-2).join('\n') : 'Prêt';
      c.querySelector('.gc').textContent = (st ? '✔ ' + st.sessionDone : '✔ 0') + (cnt ? ' · ⤫ ' + (cnt.cancelled + cnt.skipped) : '') + ' · auj. ' + inst.stats.doneToday() + (st && st.gapLeft > 0 ? ' · écart ' + Math.ceil(st.gapLeft / 1000) + ' s' : '');
      c.querySelector('.gplay').disabled = run || inst.starting; c.querySelector('.gstop').disabled = !run;
      Array.prototype.forEach.call(c.querySelectorAll('.gt'), function (b) { b.classList.toggle('on', b.getAttribute('data-t') === inst.previewTab); });
      var gv = c.querySelector('.gv');
      gv.setAttribute('data-emb', inst.isEmb() ? '1' : '0');
      gv.textContent = inst.isEmb() ? (inst.chromeSt && inst.chromeSt.connected ? '' : 'Ouverture du navigateur…') : (bName(inst) === 'le navigateur' ? 'Navigateur réel' : bName(inst) + ' réel') + ' : fenêtre séparée (ce robot travaille dedans)';
    });
  }
  /** Affiche un autre navigateur : tout l'écran (réglages, préparation, séquence, console, scène) suit. */
  function select(id) {
    if (IDS.indexOf(id) < 0 || id > String(G.count)) return;
    G.sel = id; saveG();
    var inst = I();
    fillSettings(); paintSite(); paintPrep(); paintDay(); showStageTabs(inst);
    paintDom(inst.last || IDLE);
    renderLogs(inst.bot ? inst.bot.journal.slice(-200) : inst.uiLog);
    paintChips(); paintCells(); paintNav(); updatePreviewBox(); syncLayout();
    if (api && inst.chromeSt && inst.chromeSt.connected) api.chrome.io.activate(inst.id, inst.previewTab).catch(noop);
    if (!inst.last) $('lcdSession').textContent = '0';
    $('lcdSession').textContent = inst.last ? inst.last.sessionDone : 0;
  }
  async function addInst() {
    if (G.count >= MAX) return;
    G.count++; ensureInsts(); G.sel = String(G.count); saveG();
    renderInst(); select(G.sel);
    if (api && I().isEmb()) openBrowser(I(), true).catch(noop);
  }
  async function removeInst() {
    var id = String(G.count), inst = insts[id];
    if (G.count < 2 || G.sel !== id || !inst) return;
    if (runningOf(inst)) { say('chromeMsg', 'Arrêtez d’abord le robot de ce navigateur', 'bad'); return; }
    if (api) { try { await api.chrome.remove(id); } catch (e) { /* ignore */ } if (api.embed) api.embed.layout(id, null, false).catch(noop); }
    delete insts[id]; delete lastLay[id];
    G.count--; G.sel = String(G.count); if (G.count < 2) G.grid = false; saveG();
    renderInst(); select(G.sel);
  }
  /** Choisit d'un coup le nombre de comptes (navigateurs) qui travaillent en même temps : 1, 2 (double), 3 (triple) ou 4. */
  async function setCount(n) {
    n = n | 0; if (n < 1 || n > MAX || n === G.count) return;
    if (n < G.count) {
      var busy = list().filter(function (i) { return Number(i.id) > n && (runningOf(i) || i.starting); });
      if (busy.length) { say('chromeMsg', 'Arrêtez d’abord le robot du navigateur ' + busy.map(function (i) { return i.id; }).join(', ') + ' avant de passer à ' + n, 'bad'); return; }
      while (G.count > n) {
        var id = String(G.count);
        if (api) { try { await api.chrome.remove(id); } catch (e) { /* ignore */ } if (api.embed) api.embed.layout(id, null, false).catch(noop); }
        delete insts[id]; delete lastLay[id]; G.count--;
      }
      if (Number(G.sel) > G.count) G.sel = String(G.count);
      if (G.count < 2) G.grid = false;
      saveG(); renderInst(); select(G.sel);
      return;
    }
    var fresh = [];
    while (G.count < n) { G.count++; ensureInsts(); fresh.push(insts[String(G.count)]); }
    G.grid = true; saveG();                                         // 2, 3 ou 4 : on les voit tous ; « Tout démarrer » les lance ensemble
    renderInst(); select(G.sel);
    if (api) fresh.forEach(function (inst) { if (inst.isEmb()) openBrowser(inst, true).catch(noop); });
  }
  Array.prototype.forEach.call($('cntSeg').children, function (b) { b.onclick = function () { setCount(b.getAttribute('data-n')).catch(noop); }; });
  $('bAddInst').onclick = function () { addInst(); };
  $('bRemoveInst').onclick = function () { removeInst(); };
  Array.prototype.forEach.call($('viewSeg').children, function (b) { b.onclick = function () { G.grid = b.getAttribute('data-v') === 'grid' && G.count > 1; saveG(); renderInst(); syncLayout(); }; });

  // ================================================================ navigateur : intégré (par défaut) ou Chrome / Edge / Brave réel
  function cfg(inst) { inst = inst || I(); var p = inst.P(); return { id: inst.id, port: p.port, browserPath: p.browserPath, mode: p.mode, browser: p.browser, site: p.site, priv: !!p.priv }; }

  function applyMode() {
    var e = isEmb(), p = P();
    $('sChromeOpts').hidden = e;
    $('sBrowserRow').hidden = p.browser !== 'custom';
    $('swPreview').hidden = e;
    $('bQuitChrome').textContent = 'Fermer ' + bName();
    $('sModeHint').textContent = e
      ? 'Le robot travaille dans une fenêtre intégrée à TurboPR (aucun autre navigateur à ouvrir). Connectez-vous vous-même à votre site de tâches (PR.SOCIAL ou TurboAbonnés) et à Instagram : si Cloudflare affiche une vérification, validez-la à la main. Si le site la refuse, ou pour vous connecter avec Google / utiliser des extensions, passez sur Chrome, Edge ou Brave.'
      : 'Le robot pilote le vrai navigateur que vous choisissez ci-dessous, dans un profil à part pour ce navigateur de TurboPR (vos connexions, vos comptes Google et vos extensions y sont conservés).';
    $('embedBar').hidden = !e || G.grid;
    $('pvEmptyT').textContent = e ? 'Le navigateur intégré s’ouvre ici…' : 'L’aperçu du navigateur apparaît ici dès que le robot est connecté.';
    $('pvNote').textContent = G.grid ? 'Tous les navigateurs' : (e ? 'Navigateur intégré' : (p.preview ? 'Aperçu en direct' : 'Aperçu désactivé (Réglages)'));
    say('chromeMsg', hint());
    if (G.grid) { $('pvImg').hidden = true; $('pvEmpty').hidden = true; }
    else if (e) { $('pvImg').hidden = true; $('pvEmpty').hidden = !!(I().chromeSt && I().chromeSt.connected); } else { updatePreviewBox(); }
    paintNav(); syncLayout();
  }

  // ---- navigateur intégré : la scène est un emplacement ; le processus principal y pose la vraie vue (Chromium) aux mêmes pixels
  var lastLay = {}, layQueued = false;
  function rectOf(el) { var r = el.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) }; }
  /** Partie VISIBLE d'un élément : coupée par la fenêtre et par chaque zone qui défile au-dessus de lui (la vue native ne doit jamais déborder sur la console / le journal). */
  function visRect(el) {
    var r = el.getBoundingClientRect(), l = r.left, t = r.top, rt = r.right, b = r.bottom;
    for (var p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      var cs = window.getComputedStyle(p);
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') { var q = p.getBoundingClientRect(); l = Math.max(l, q.left); t = Math.max(t, q.top); rt = Math.min(rt, q.right); b = Math.min(b, q.bottom); }
    }
    l = Math.max(l, 0); t = Math.max(t, 0); rt = Math.min(rt, window.innerWidth); b = Math.min(b, window.innerHeight);
    return { x: Math.round(l), y: Math.round(t), width: Math.max(0, Math.round(rt - l)), height: Math.max(0, Math.round(b - t)) };
  }
  function syncLayout() {
    if (!api || !api.embed || layQueued) return;
    layQueued = true;
    var run = function () {
      layQueued = false;
      var grid = !!G.grid && G.count > 1, sbr = visRect($('stageBody'));
      list().forEach(function (inst) {
        var integ = inst.isEmb(), rect = sbr, show;
        if (grid) { var gv = document.querySelector('.gcell[data-id="' + inst.id + '"] .gv'); if (gv) rect = visRect(gv); show = integ && view === 'bot'; }
        else show = integ && view === 'bot' && isSel(inst);
        if (menuOpen) show = false;                                          // menu « données » ouvert : il doit passer AU-DESSUS de la vue native
        if (rect.width < 60 || rect.height < 40) show = false;                 // presque plus rien de visible (zone défilée hors écran) : la vue native se range hors de l'écran, le robot continue
        var key = integ + '|' + show + '|' + rect.x + '|' + rect.y + '|' + rect.width + '|' + rect.height;
        if (key === lastLay[inst.id]) return;
        lastLay[inst.id] = key;
        api.embed.layout(inst.id, rect, show).catch(noop);
      });
    };
    if (window.requestAnimationFrame) window.requestAnimationFrame(run); else setTimeout(run, 16);
  }
  document.addEventListener('scroll', syncLayout, true);                       // une zone défile : la vue native suit (et se coupe) au pixel près
  window.addEventListener('resize', syncLayout);
  if (window.ResizeObserver) new window.ResizeObserver(syncLayout).observe($('stageBody'));
  function shortUrl(u) { return String(u || '').replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '').slice(0, 70); }
  function paintNav() {
    var inst = I();
    if (!inst.isEmb()) return;
    var e = inst.emb[inst.previewTab];
    if (document.activeElement !== $('nvUrl')) { $('nvUrl').value = e && e.url ? e.url : ''; $('nvUrl').title = e && e.url ? e.url : 'Adresse de la page : tapez un lien puis Entrée'; }
    var conn = !!(inst.chromeSt && inst.chromeSt.connected); $('nvGo').disabled = !conn; $('nvData').disabled = !conn;
    $('nvBack').disabled = !(e && e.canBack); $('nvFwd').disabled = !(e && e.canForward);
    $('nvReload').disabled = !(inst.chromeSt && inst.chromeSt.connected);
  }
  function nav(action) { var inst = I(); if (api && api.embed) api.embed.nav(inst.id, inst.previewTab, action).catch(function (e) { say('chromeMsg', e.message, 'bad'); }); }
  $('nvBack').onclick = function () { nav('back'); };
  $('nvFwd').onclick = function () { nav('forward'); };
  $('nvReload').onclick = function () { nav('reload'); };
  // adresse modifiable : on tape un lien (http / https), Entrée pour y aller ; Échap annule
  function goUrl() {
    var inst = I(), v = $('nvUrl').value.trim();
    if (!v || !api || !api.embed) return;
    api.embed.goto(inst.id, inst.previewTab, v).then(function (u) { $('nvUrl').value = u; $('nvUrl').blur(); say('chromeMsg', 'Ouverture : ' + shortUrl(u), 'ok'); })
      .catch(function (e) { say('chromeMsg', String(e && e.message || e).replace(/^Error invoking remote method '[^']*': (Error: )?/, ''), 'bad'); });
  }
  $('nvUrl').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); goUrl(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); $('nvUrl').blur(); paintNav(); }
  });
  $('nvUrl').addEventListener('focus', function () { var el = $('nvUrl'); setTimeout(function () { try { el.select(); } catch (x) { /* ignore */ } }, 0); });
  $('nvUrl').addEventListener('blur', function () { paintNav(); });
  $('nvGo').addEventListener('mousedown', function (e) { e.preventDefault(); });          // garde le texte tape : sinon le champ perd le focus et se remet a l'adresse reelle AVANT le clic
  $('nvGo').onclick = goUrl;
  // menu « données » : cache / cookies d'une page / tout. La vue native passe AU-DESSUS de la page : elle se range pendant que le menu est ouvert.
  function setMenu(open) {
    var mn = $('nvMenu'); menuOpen = !!open; mn.hidden = !open;
    if (open) {
      var r = $('nvData').getBoundingClientRect(), inst = I(), e = inst.emb[inst.previewTab], host = '';
      try { host = e && e.url ? new URL(e.url).hostname : ''; } catch (x) { host = ''; }
      $('nvSiteT').textContent = host ? 'Cookies et stockage de « ' + host + ' » : vous serez déconnecté(e) de ce site.' : 'Aucune page ouverte.';
      $('nvMsg').textContent = ''; $('nvMsg').className = 'nvm-msg';
      mn.style.top = Math.round(r.bottom + 6) + 'px'; mn.style.left = Math.max(8, Math.round(Math.min(r.right - 300, window.innerWidth - 308))) + 'px';
    }
    syncLayout();
  }
  $('nvData').onclick = function (e) { e.stopPropagation(); setMenu($('nvMenu').hidden); };
  document.addEventListener('mousedown', function (e) { if (!$('nvMenu').hidden && !e.target.closest('#nvMenu') && !e.target.closest('#nvData')) setMenu(false); }, true);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('nvMenu').hidden) { e.stopImmediatePropagation(); setMenu(false); } }, true);
  $('nvMenu').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-scope]'); if (!b || !api || !api.embed) return;
    var scope = b.getAttribute('data-scope'), inst = I();
    if (scope === 'site' && !/« /.test($('nvSiteT').textContent)) { $('nvMsg').textContent = 'Aucune page ouverte à effacer.'; $('nvMsg').className = 'nvm-msg bad'; return; }
    if (scope !== 'cache' && !window.confirm(scope === 'all' ? 'Tout effacer (cache, cookies, stockage) dans ce navigateur ?\n\nVous serez déconnecté(e) de PR.SOCIAL / TurboAbonnés et d’Instagram : il faudra vous reconnecter à la main.' : 'Effacer les cookies et le stockage de cette page ?\n\nVous serez déconnecté(e) de ce site : il faudra vous reconnecter à la main.')) return;
    api.embed.clear(inst.id, scope, inst.previewTab).then(function () {
      var t = scope === 'cache' ? 'Cache vidé (connexions conservées).' : scope === 'site' ? 'Données de la page effacées.' : 'Tout est effacé : reconnectez-vous.';
      say('chromeMsg', t, 'ok'); setMenu(false);
    }).catch(function (x) { $('nvMsg').textContent = String(x && x.message || x).replace(/^Error invoking remote method '[^']*': (Error: )?/, ''); $('nvMsg').className = 'nvm-msg bad'; });
  });
  if (api && api.embed) api.embed.onState(function (id, s) { var inst = insts[id]; if (!inst || !s || (s.tab !== 'pr' && s.tab !== 'ig' && s.tab !== 'tt')) return; var wasG = isGoogleSignIn(inst.emb[s.tab] && inst.emb[s.tab].url); inst.emb[s.tab] = s;
    if (!wasG && isGoogleSignIn(s.url)) logLine('Google : la connexion Google est refusée par Google dans un navigateur intégré (« Impossible de vous connecter »). Connectez-vous avec l’e-mail + mot de passe PR.SOCIAL (« Mot de passe oublié » pour en créer un), ou choisissez « Chrome / Edge / Brave (réel) » dans Réglages → Navigateur (vrai navigateur, Google l’accepte).', inst);
    if (isSel(inst) && s.tab === inst.previewTab) paintNav(); });
  function isGoogleSignIn(u) { try { return /(^|\.)accounts\.google\./i.test(new URL(String(u || '')).hostname); } catch (e) { return false; } }

  function showStageTabs(inst) { $('tPr').classList.toggle('on', inst.previewTab === 'pr'); $('tIg').classList.toggle('on', inst.previewTab === 'ig'); $('tTt').classList.toggle('on', inst.previewTab === 'tt'); }
  function showStage(inst, tab) {                       // appelé par le robot (ui.show) quand il change d'onglet
    inst.previewTab = tab;
    if (isSel(inst)) { showStageTabs(inst); paintNav(); shot(true); }
    paintCells();
  }
  function pick(inst, tab) {
    showStage(inst, tab);
    if (api && inst.chromeSt && inst.chromeSt.connected) api.chrome.io.activate(inst.id, tab).catch(noop);
  }
  $('tPr').onclick = function () { pick(I(), 'pr'); };
  $('tIg').onclick = function () { pick(I(), 'ig'); };
  $('tTt').onclick = function () { pick(I(), 'tt'); };

  // ---- scène agrandie / plein écran (comme un panneau de station audio)
  var maxed = false, full = false;
  function setMaxed(on) {
    maxed = !!on; $('app').classList.toggle('maxed', maxed);
    $('bMaxT').textContent = maxed ? 'Réduire' : 'Agrandir';
    if (maxed && view !== 'bot') showView('bot');
    if (!maxed && full) setFull(false);
    shot(true); syncLayout();
  }
  function setFull(on) {
    full = !!on; $('bFullT').textContent = full ? 'Quitter' : 'Plein écran';
    if (api && api.app && api.app.fullscreen) api.app.fullscreen(full).catch(noop);
    else { try { if (full) document.documentElement.requestFullscreen(); else if (document.fullscreenElement) document.exitFullscreen(); } catch (e) { /* ignore */ } }
    if (full && !maxed) setMaxed(true);
    syncLayout();
  }
  /** Masque / affiche les panneaux de gauche (Préparation, Séquence, Canaux) : le navigateur prend alors toute la largeur. */
  function applyPan() { $('vBot').classList.toggle('nopan', !!G.nopan); $('bPanels').classList.toggle('on', !G.nopan); $('bPanels').setAttribute('aria-pressed', G.nopan ? 'false' : 'true'); }
  $('bPanels').onclick = function () { G.nopan = !G.nopan; saveG(); applyPan(); syncLayout(); };
  applyPan();
  $('bMax').onclick = function () { setMaxed(!maxed); };
  $('bFull').onclick = function () { setFull(!full); };
  document.querySelector('.stage .sh').addEventListener('dblclick', function (e) { if (e.target.closest('button')) return; setMaxed(!maxed); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'F11') { e.preventDefault(); setFull(!full); }
    else if (e.key === 'Escape' && maxed) { e.stopImmediatePropagation(); setMaxed(false); }
  }, true);

  // ---- aperçu par captures : seulement avec Chrome / Edge / Brave (le navigateur intégré est affiché directement)
  function updatePreviewBox() {
    var inst = I();
    if (G.grid) { $('pvImg').hidden = true; $('pvEmpty').hidden = true; $('pvNote').textContent = 'Tous les navigateurs'; return; }
    if (inst.isEmb()) { $('pvNote').textContent = 'Navigateur intégré'; return; }
    var ok = inst.chromeSt && inst.chromeSt.connected && inst.P().preview;
    $('pvEmpty').hidden = !!ok && !$('pvImg').hidden; if (!ok) $('pvImg').hidden = true;
    $('pvNote').textContent = inst.P().preview ? 'Aperçu en direct' : 'Aperçu désactivé (Réglages)';
  }
  function shot(force) {
    var inst = I();
    if (!api || inst.busyShot || G.grid || inst.isEmb() || !inst.P().preview || !inst.chromeSt || !inst.chromeSt.connected || view !== 'bot' || document.hidden) return;
    var nowMs = Date.now();
    if (!force && nowMs - inst.lastShot < (maxed ? 900 : 1500) - 100) return;
    inst.busyShot = true; inst.lastShot = nowMs;
    api.chrome.screenshot(inst.id, inst.previewTab, maxed ? 75 : 40).then(function (d) {
      if (!isSel(inst)) return;
      var im = $('pvImg'); im.src = d; im.hidden = false; $('pvEmpty').hidden = true;
      if (inst.shotFails >= 3) $('pvNote').textContent = 'Aperçu en direct'; inst.shotFails = 0;
    }).catch(function () {                                     // le navigateur ne dessine pas un onglet caché ou une fenêtre réduite : on réessaie au prochain tour
      if (++inst.shotFails === 3 && isSel(inst)) $('pvNote').textContent = 'Aperçu en pause : le navigateur est réduit ou cet onglet est caché';
    }).then(function () { inst.busyShot = false; });
  }
  setInterval(shot, 500);

  function testOpts(inst) { var T = window.__prbotTestOpts || {}; return Object.assign({}, T, T.byId && T.byId[inst.id] ? T.byId[inst.id] : {}, { byId: undefined }); }
  function tabState(t, k, inst) {
    if (!t) return ['bad', 'Onglet fermé'];
    var cf = R && R.cloudflareKind ? R.cloudflareKind(t.title || '', t.url || '', '') : '';
    if (cf) return ['warn', 'Vérification Cloudflare : validez-la dans la page'];
    if (/\/(login|signin|connexion|accounts\/login)/i.test(t.url || '')) return ['warn', 'Connexion à faire dans la page'];
    var T = testOpts(inst);
    var hosts = k === 'pr' ? [T.prHost || siteOf(inst).host] : T.igHost ? [T.igHost, T.ttHost].filter(Boolean) : ['instagram.com', 'tiktok.com'];
    if (!hosts.some(function (h) { return (t.url || '').indexOf(h) >= 0; })) return ['warn', 'Page : ' + (t.url || 'vide').slice(0, 40)];
    return ['ok', 'Page ouverte'];
  }
  function setPrep(id, s, text) { var li = $(id); li.firstElementChild.setAttribute('data-s', s); li.lastElementChild.textContent = text || ''; }
  function paintPrep() {
    var inst = I(), p = inst.P(), e = inst.isEmb(), cs = inst.chromeSt, ok = !!(cs && cs.connected);
    setPrep('pvLic', licInfo ? (licInfo.active ? 'ok' : 'bad') : 'warn', licInfo ? (licInfo.active ? 'actif' : 'requis') : '…');
    $('pvPrT').textContent = siteOf(inst).name;
    $('pvChromeT').textContent = e ? 'Navigateur intégré' : (p.browser === 'chrome' ? 'Chrome' : p.browser === 'edge' ? 'Edge' : p.browser === 'brave' ? 'Brave' : 'Navigateur');
    if (ok) {
      setPrep('pvChrome', 'ok', e ? 'prêt' : 'connecté · port ' + cs.port);
      var a = tabState(cs.pr, 'pr', inst), b = tabState(cs.ig, 'ig', inst); setPrep('pvPr', a[0], a[1]); setPrep('pvIg', b[0], b[1]);
    } else {
      if (e) setPrep('pvChrome', inst.opening ? 'warn' : 'bad', inst.opening ? 'ouverture…' : 'fermé');
      else setPrep('pvChrome', cs && cs.alive ? 'warn' : 'bad', cs && cs.alive ? 'ouvert, non connecté' : 'fermé');
      setPrep('pvPr', 'off', '—'); setPrep('pvIg', 'off', '—');
    }
    $('chromeRow').hidden = e && ok;
    $('bOpenChrome').textContent = e ? 'Ouvrir le navigateur' : 'Ouvrir ' + bName(); $('bOpenChrome').hidden = e && ok;
    $('bAttach').hidden = e; $('bShowChrome').hidden = e; $('bShowChrome').textContent = 'Afficher ' + bName();
    $('bAttach').disabled = ok; $('bShowChrome').disabled = !ok;
    $('bDisc').disabled = !ok; $('bQuitChrome').disabled = !(cs && (cs.connected || cs.alive));
    $('pvEmpty').hidden = G.grid ? true : (e ? ok : $('pvEmpty').hidden);
    paintNav(); updatePreviewBox(); paintCells();
  }
  async function pollChrome() {
    if (!api) return;
    await Promise.all(list().map(async function (inst) {
      try { inst.chromeSt = await api.chrome.status(cfg(inst)); } catch (e) { inst.chromeSt = null; }
    }));
    paintPrep();
  }
  setInterval(pollChrome, 3000);
  async function openBrowser(inst, quiet) {
    inst = inst || I();
    var sayMsg = function (t, c) { if (isSel(inst)) say('chromeMsg', t, c); };
    if (!api) { sayMsg('Fonction disponible seulement dans l’application', 'bad'); return; }
    if (inst.opening) return;
    inst.opening = true; sayMsg(inst.isEmb() ? 'Ouverture du navigateur intégré…' : 'Ouverture de ' + bName(inst) + '…'); if (isSel(inst)) paintPrep();
    try {
      syncLayout();
      inst.chromeSt = await api.chrome.open(cfg(inst)); inst.opening = false; if (isSel(inst)) paintPrep(); else paintCells();
      try { await api.chrome.io.activate(inst.id, inst.previewTab); } catch (e) { /* ignore */ }      // le navigateur ne dessine que l'onglet visible : la scène suit l'onglet ramené devant
      sayMsg(quiet ? (inst.isEmb() ? hint(inst) : '') : hint(inst), quiet ? '' : 'ok');
      syncLayout();
    } catch (e) { inst.opening = false; if (isSel(inst)) paintPrep(); sayMsg(e.message, 'bad'); throw e; }
  }
  $('bOpenChrome').onclick = function () { openBrowser(I()).catch(noop); };         // le message d'erreur est deja affiche
  $('bAttach').onclick = async function () {
    var inst = I();
    try { inst.chromeSt = await api.chrome.attach(cfg(inst)); paintPrep(); say('chromeMsg', 'Connecté au navigateur', 'ok'); } catch (e) { say('chromeMsg', e.message, 'bad'); }
  };
  $('bShowChrome').onclick = function () { var inst = I(); api.chrome.io.activate(inst.id, inst.previewTab).catch(function (e) { say('chromeMsg', e.message, 'bad'); }); };
  $('bDisc').onclick = async function () { var inst = I(); try { await api.chrome.disconnect(inst.id); inst.chromeSt = null; paintPrep(); say('chromeMsg', 'Déconnecté (le navigateur reste ouvert)'); } catch (e) { say('chromeMsg', e.message, 'bad'); } };
  $('bQuitChrome').onclick = async function () {
    var inst = I();
    if (runningOf(inst)) { say('chromeMsg', 'Arrêtez d’abord le robot', 'bad'); return; }
    try { await api.chrome.quit(inst.id); inst.chromeSt = null; paintPrep(); say('chromeMsg', 'Navigateur fermé'); } catch (e) { say('chromeMsg', e.message, 'bad'); }
  };
  if (api && api.chrome) {
    api.chrome.onLog(function (id, m) { if (insts[id]) logLine('Navigateur : ' + m, insts[id]); });
    api.chrome.onDisconnected(function (id) {
      var inst = insts[id]; if (!inst) return;
      inst.chromeSt = null; if (isSel(inst)) { paintPrep(); say('chromeMsg', 'Le navigateur a été fermé ou la connexion est perdue', 'bad'); } else paintCells();
    });
  }

  // ================================================================ jeton (aucune licence : seulement des jetons créés dans l'application Admin de l'APK ; un seul pour tous les navigateurs)
  var COLORS = { green: 'ok', amber: 'warn', red: 'bad' };
  function chipText(i) {
    if (!i) return 'Jeton';
    if (!i.active) return 'Jeton requis';
    var d = Math.floor(i.remainingMs / 86400000), h = Math.floor(i.remainingMs % 86400000 / 3600000);
    return 'Jeton · ' + (d > 0 ? d + ' j' : h > 0 ? h + ' h' : '< 1 h');
  }
  function paintLicense(i) {
    licInfo = i;
    var s = i ? (COLORS[i.color] || 'warn') : 'bad';
    $('licLed').setAttribute('data-s', s); $('lsLed').setAttribute('data-s', s);
    $('licChipT').textContent = chipText(i);
    $('lsTitle').textContent = i ? i.title.replace(/^●\s*/, '') : 'Jeton indisponible';
    $('lsText').textContent = i ? i.text : 'Cette fonction est disponible seulement dans l’application installée.';
    $('devCode').textContent = i ? i.device : 'TB-····-····';
    paintPrep();
  }
  async function refreshLicense() {
    if (!api) { paintLicense(null); return null; }
    try { paintLicense(await api.license.info()); } catch (e) { paintLicense(null); }
    return licInfo;
  }
  $('bActivate').onclick = async function () {
    var t = $('tokenBox').value.trim();
    if (!t) { say('tokenMsg', 'Collez d’abord le jeton', 'bad'); return; }
    if (!api) { say('tokenMsg', 'Fonction disponible seulement dans l’application', 'bad'); return; }
    $('bActivate').disabled = true; say('tokenMsg', 'Vérification en ligne…');
    try {
      var r = await api.license.activate(t);
      say('tokenMsg', r.message, r.ok ? 'ok' : 'bad'); paintLicense(r.info);
      if (r.ok) $('tokenBox').value = '';
    } catch (e) { say('tokenMsg', e.message, 'bad'); }
    $('bActivate').disabled = false;
  };
  $('bPaste').onclick = async function () { try { $('tokenBox').value = (await api.readClipboard()).trim(); } catch (e) { say('tokenMsg', 'Impossible de lire le presse-papiers : collez avec Ctrl+V', 'bad'); } };
  $('bCopyDev').onclick = async function () { try { await api.contact.copyDevice(); say('tokenMsg', 'Code appareil copié', 'ok'); } catch (e) { say('tokenMsg', e.message, 'bad'); } };
  $('bWa').onclick = async function () { try { await api.contact.whatsapp(); say('contactMsg', 'WhatsApp ouvert avec le message prêt (code appareil inclus).', 'ok'); } catch (e) { say('contactMsg', e.message, 'bad'); } };
  $('bTg').onclick = async function () { try { await api.contact.telegram(); say('contactMsg', 'Telegram ouvert. Le message est copié : collez-le dans la discussion (Ctrl+V).', 'ok'); } catch (e) { say('contactMsg', e.message, 'bad'); } };
  // jeton revérifié toutes les 30 s : s'il expire pendant que les robots tournent, ils s'arrêtent tous
  setInterval(async function () {
    var i = await refreshLicense();
    if (api && (!i || !i.active)) list().forEach(function (inst) { stopInst(inst, 'Jeton expiré ou invalide : collez un nouveau jeton'); });
  }, 30000);
  setInterval(function () { if (api) api.license.sync().then(paintLicense).catch(function () { /* hors ligne */ }); }, 30 * 60000);

  // ================================================================ statistiques et journal
  function renderStats() {
    var inst = I(), w = inst.stats.week().slice().reverse(), mx = Math.max.apply(null, w.map(function (d) { return d.v[0]; }).concat([1]));
    var box = $('bars'); box.innerHTML = '';
    w.forEach(function (d) {
      var c = document.createElement('div'); c.className = 'bar'; c.title = d.label + ' : ' + d.v[0] + ' validée(s)';
      var n = document.createElement('span'); n.textContent = d.v[0];
      var i = document.createElement('i'); i.style.height = Math.max(2, Math.round(d.v[0] / mx * 130)) + 'px';
      var l = document.createElement('span'); l.textContent = d.label === "Aujourd'hui" ? 'auj.' : d.label;
      c.appendChild(n); c.appendChild(i); c.appendChild(l); box.appendChild(c);
    });
    var all = list().map(function (x) { return x.stats.doneToday(); });
    $('statsTxt').textContent = (G.count > 1 ? 'Navigateur ' + inst.id + ' (aujourd’hui, tous les navigateurs : ' + all.reduce(function (a, b) { return a + b; }, 0) + ')\n' : '') + inst.stats.text();
  }
  $('bClear').onclick = function () { var inst = I(); if (inst.bot) inst.bot.journal = []; inst.uiLog = []; renderLogs([]); };
  $('bCopy').onclick = function () {
    var t = $('logBox').textContent, w = api && api.writeClipboard ? api.writeClipboard(t) : (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.resolve());
    Promise.resolve(w).then(function () { $('bCopy').textContent = 'Copié ✔'; setTimeout(function () { $('bCopy').textContent = 'Copier'; }, 1200); }).catch(noop);
  };

  // ================================================================ mise à jour en ligne (v0.6.0)
  var updNotified = '';
  function updMsg(s) {
    if (!s) return '';
    var cur = 'Version installée : ' + (s.current || '?');
    switch (s.phase) {
      case 'checking': return 'Vérification en cours…';
      case 'uptodate': return 'Vous avez la dernière version (' + (s.current || '?') + ').';
      case 'available': return 'Nouvelle version disponible : ' + s.version + (s.notes ? '\n' + s.notes : '');
      case 'downloading': return 'Téléchargement… ' + (s.percent | 0) + ' %';
      case 'installing': return s.portable ? 'L\'installateur s\'ouvre : suivez-le, TurboPR PC se ferme.' : 'Installation en cours : TurboPR PC va se fermer puis se relancer tout seul.';
      case 'error':
        if (s.error === 'net') return 'Pas de connexion ou serveur injoignable. Réessayez plus tard.';
        if (s.error === 'bad') return 'Mise à jour refusée : fichier non signé ou invalide.';
        if (s.error === 'nokey') return 'Clé de vérification absente dans ce logiciel (assets/license_pubkey.txt).';
        if (s.error === 'hash') return 'Fichier téléchargé incorrect : installation annulée.';
        if (s.error === 'install') return 'Lancement de l\'installateur impossible.';
        return 'Téléchargement impossible. Réessayez.' + (s.detail ? ' (' + s.detail + ')' : '');
      default: return cur;
    }
  }
  function paintUpd(s) {
    if (!s || !$('updText')) return;
    $('updText').textContent = updMsg(s); $('updText').style.whiteSpace = 'pre-line';
    $('updVer').textContent = s.current ? '· ' + s.current : '';
    var can = s.phase === 'available' || (s.phase === 'error' && (s.error === 'dl' || s.error === 'hash' || s.error === 'install'));
    $('bUpdInstall').hidden = !can;
    $('bUpdInstall').disabled = s.phase === 'downloading' || s.phase === 'installing';
    $('bUpdCheck').disabled = s.phase === 'checking' || s.phase === 'downloading' || s.phase === 'installing';
    var nb = document.querySelector('#nav button[data-view="settings"] span');
    if (nb) nb.textContent = (nb.textContent || '').replace(/ ●$/, '') + (s.phase === 'available' ? ' ●' : '');
    if (s.phase === 'available' && updNotified !== s.version) {
      updNotified = s.version;
      if (api && api.app) api.app.notify('TurboPR PC : mise à jour', 'Version ' + s.version + ' disponible : Réglages › Mise à jour').catch(noop);
    }
  }
  if (api && api.update) {
    api.update.onState(paintUpd);
    api.update.state().then(paintUpd).catch(noop);
    $('bUpdCheck').onclick = function () { api.update.check().then(paintUpd).catch(function (e) { $('updText').textContent = e.message; }); };
    $('bUpdInstall').onclick = function () {
      var running = list().some(runningOf);
      if (!window.confirm('Installer la mise à jour maintenant ?' + (running ? '\nLes robots en marche seront arrêtés.' : '') + '\nTurboPR PC va se fermer puis se relancer.')) return;
      api.update.install().then(paintUpd).catch(function (e) { $('updText').textContent = e.message; });
    };
  }

  // ================================================================ démarrage de l'interface
  applySkin(); renderInst(); fillSettings(); paintDay(); paintDom(IDLE); showStageTabs(I());
  refreshLicense().then(function () { if (api && licInfo && !licInfo.active) showView('license'); });
  if (api) {
    syncLayout();
    list().forEach(function (inst) {
      if (inst.isEmb()) openBrowser(inst, true).catch(noop);                            // navigateur intégré : s'ouvre tout seul, prêt pour la connexion
      else if (inst.P().autoConnect) api.chrome.status(cfg(inst)).then(function (s) { if (s.alive && !s.connected) return api.chrome.attach(cfg(inst)); return s; }).then(function (s) { inst.chromeSt = s; paintPrep(); }).catch(function () { pollChrome(); });
    });
  }
  paintPrep();
  window.__prbotUi = { start: function () { return start(I()); }, showView: showView, syncLayout: syncLayout, select: select, addInst: addInst,
    state: function () { var i = I(); return { bot: i.bot, chrome: i.chromeSt, lic: licInfo, prefs: P(), sel: G.sel, count: G.count, bots: list().map(function (x) { return x.bot; }) }; } };   // pour les tests
})();
