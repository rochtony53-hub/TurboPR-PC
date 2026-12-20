/* TurboPR PC : interface (transport, séquence, canaux, réglages, licence, statistiques).
 * Le « cerveau » (core/bot.js) tourne ici ; en mode Chrome il pilote le vrai navigateur par IPC -> processus principal -> DevTools. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var api = window.prbot || null;
  var Pf = window.PRPrefs, R = window.PRRules, PH = window.PRBot.PHASES;

  function safeStorage() { try { var s = window.localStorage; s.setItem('__t', '1'); s.removeItem('__t'); return s; } catch (e) { return new Pf.MemStorage(); } }
  var storage = safeStorage(), store = new Pf.Store(storage), stats = new Pf.Stats(storage);

  var bot = null, adapter = null, wv = { pr: null, ig: null }, previewTab = 'pr', chromeSt = null, licInfo = null;
  var uiLog = [], lastCounts = { c: 0, s: 0 }, lastLogLen = 0, activity = 0, busyShot = false, starting = false, view = 'bot';
  var P = function () { return store.all(); };
  var HINT = 'Cliquez sur « Ouvrir Chrome », connectez-vous à PR.SOCIAL (et validez Cloudflare si demandé) puis à Instagram, ensuite « Démarrer ».';

  function ts() { var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; }; return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()); }
  function logLine(m) { if (bot && bot.running) bot.log(m); else { uiLog.push(ts() + '  ' + m); if (uiLog.length > 200) uiLog.shift(); renderLogs(bot ? bot.journal.slice(-200) : uiLog); } }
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
  }
  Array.prototype.forEach.call(document.querySelectorAll('#nav button'), function (b) { b.onclick = function () { showView(b.getAttribute('data-view')); }; });
  Array.prototype.forEach.call(document.querySelectorAll('[data-close]'), function (b) { b.onclick = function () { showView('bot'); }; });
  $('licChip').onclick = function () { showView('license'); };
  $('bLogMore').onclick = function () { showView('log'); };
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && view !== 'bot') showView('bot'); });

  // ================================================================ apparence
  function applySkin() {
    var s = P().skin;
    document.documentElement.setAttribute('data-skin', s);
    $('bSkinT').textContent = s === 'gamer' ? 'Mode pro' : 'Mode gamer';
    Array.prototype.forEach.call(document.querySelectorAll('#sSkin button'), function (b) { b.classList.toggle('on', b.getAttribute('data-skin') === s); });
  }
  $('bSkin').onclick = function () { store.set({ skin: P().skin === 'gamer' ? 'pro' : 'gamer' }); applySkin(); };
  Array.prototype.forEach.call(document.querySelectorAll('#sSkin button'), function (b) { b.onclick = function () { store.set({ skin: b.getAttribute('data-skin') }); applySkin(); }; });

  // ================================================================ réglages (mêmes que l'APK)
  var NUM = { sMinGap: 'minGap', sMaxGap: 'maxGap', sPauseEvery: 'pauseEvery', sPauseMin: 'pauseMin', sPauseMax: 'pauseMax', sMaxDay: 'maxPerDay', sPort: 'port' };
  var CHK = { sNetIg: 'netIg', sKindFollow: 'kindFollow', sKindLike: 'kindLike', sCursor: 'cursor', sPreview: 'preview', sNotif: 'notif', sTest: 'testMode', rkFollow: 'kindFollow', rkLike: 'kindLike' };

  function fillSettings() {
    var p = P(), id;
    for (id in NUM) $(id).value = p[NUM[id]];
    for (id in CHK) $(id).checked = !!p[CHK[id]];
    $('sBrowser').value = p.browserPath;
    renderKnob();
    Array.prototype.forEach.call(document.querySelectorAll('#sMode button'), function (b) { b.classList.toggle('on', b.getAttribute('data-mode') === p.mode); });
    applyMode();
  }
  function onSetting(patch) { store.set(patch); fillSettings(); applyLive(); paintPrep(); paintDay(); }
  Object.keys(NUM).forEach(function (id) { $(id).onchange = function () { var o = {}; o[NUM[id]] = $(id).value; onSetting(o); }; });
  Object.keys(CHK).forEach(function (id) { $(id).onchange = function () { var o = {}; o[CHK[id]] = $(id).checked; onSetting(o); }; });
  $('sBrowser').onchange = function () { onSetting({ browserPath: $('sBrowser').value }); };
  Array.prototype.forEach.call(document.querySelectorAll('#sMode button'), function (b) {
    b.onclick = function () {
      if (bot && bot.running) { logLine('Arrêtez le robot avant de changer de navigateur'); return; }
      onSetting({ mode: b.getAttribute('data-mode') });
    };
  });
  $('bReset').onclick = function () { var keep = { skin: P().skin }; store.reset(); store.set(keep); fillSettings(); applyLive(); };

  /** Réglages modifiés pendant que le robot tourne : appliqués tout de suite. */
  function applyLive() {
    if (!bot || !bot.running) return;
    var o = Pf.botOptions(P(), 0); delete o.dayDone;
    Object.keys(o).forEach(function (k) { bot.o[k] = o[k]; });
    bot.o.testMode = P().testMode;
    if (adapter) adapter.cursor = P().cursor;
  }

  // ---- bouton rotatif de vitesse
  function renderKnob() {
    var l = P().speed, k = $('kSpeed');
    k.firstElementChild.style.setProperty('--a', (-120 + (l - 1) * 60) + 'deg');
    k.setAttribute('aria-valuenow', l); k.setAttribute('aria-valuetext', Pf.speedName(l));
    $('kName').textContent = Pf.speedName(l); $('kFactor').textContent = '×' + String(Pf.speedFactor(l).toFixed(2)).replace(/0$/, '').replace('.', ',');
    Array.prototype.forEach.call($('lvls').children, function (b, i) { b.classList.toggle('on', i + 1 === l); });
  }
  function setSpeed(v) { v = Math.max(1, Math.min(5, v)); if (v !== P().speed) onSetting({ speed: v }); }
  (function knob() {
    var k = $('kSpeed'), lv = $('lvls'), drag = false, y0 = 0, l0 = 2;
    Pf.SPEED_NAMES.forEach(function (n, i) { var b = document.createElement('button'); b.textContent = n; b.onclick = function () { setSpeed(i + 1); }; lv.appendChild(b); });
    k.addEventListener('pointerdown', function (e) { drag = true; y0 = e.clientY; l0 = P().speed; try { k.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ } });
    k.addEventListener('pointermove', function (e) { if (drag) setSpeed(l0 + Math.round((y0 - e.clientY) / 22)); });
    ['pointerup', 'pointercancel'].forEach(function (n) { k.addEventListener(n, function () { drag = false; }); });
    k.addEventListener('wheel', function (e) { e.preventDefault(); setSpeed(P().speed + (e.deltaY < 0 ? 1 : -1)); }, { passive: false });
    k.addEventListener('keydown', function (e) {
      var m = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 };
      if (m[e.key]) { e.preventDefault(); setSpeed(P().speed + m[e.key]); } else if (e.key === 'Home') setSpeed(1); else if (e.key === 'End') setSpeed(5);
    });
  })();

  // ================================================================ séquence, compteurs, console
  var seq = $('seq');
  PH.forEach(function (p, i) { var d = document.createElement('div'); d.className = 'step'; d.setAttribute('data-n', i + 1); d.textContent = p === 'VÉRIFICATION' ? 'VÉRIF.' : p; d.title = p; d.id = 'st' + i; seq.appendChild(d); });
  var vuL = $('vuL'), vuR = $('vuR');
  for (var q = 0; q < 16; q++) { vuL.appendChild(document.createElement('i')); vuR.appendChild(document.createElement('i')); }

  function renderLogs(lines) {
    var txt = lines.join('\n');
    [['logBox', txt], ['conBox', lines.slice(-9).join('\n')]].forEach(function (a) {
      var b = $(a[0]), atEnd = b.scrollTop + b.clientHeight >= b.scrollHeight - 30;
      b.textContent = a[1]; if (atEnd) b.scrollTop = b.scrollHeight;
    });
  }
  function paintDay() {
    var p = P(), n = stats.doneToday();
    $('lcdDay').textContent = p.maxPerDay > 0 ? n + ' / ' + p.maxPerDay : String(n);
    var goal = p.maxPerDay > 0 ? p.maxPerDay : 50, t7 = stats.total7()[0];
    $('gGoal').textContent = 'objectif du jour : ' + n + ' / ' + goal;
    $('gLevel').textContent = 1 + Math.floor(t7 / 25); $('gXp').style.width = Math.round((t7 % 25) / 25 * 100) + '%';
  }
  function paint(st) {
    PH.forEach(function (_p, i) { $('st' + i).className = 'step' + (st.running && i === st.phase ? ' on' : (st.running && i < st.phase ? ' done' : '')); });
    $('ph').style.width = st.running ? Math.round((st.phase + 1) / PH.length * 100) + '%' : '0%';
    $('lcdStatus').textContent = st.status; $('lcdStatus').title = st.status;
    $('lcdSession').textContent = st.sessionDone; $('gCombo').textContent = st.sessionDone;
    $('lcdGap').textContent = st.gapLeft > 0 ? Math.ceil(st.gapLeft / 1000) + ' s' : '—';
    $('bStart').disabled = st.running || starting; $('bPause').disabled = !st.running; $('bStop').disabled = !st.running;
    $('bPauseT').textContent = st.paused ? 'Reprendre' : 'Pause';
    var t = st.task;
    $('tkKind').textContent = t ? (t.kind === 1 ? 'ABONNEMENT' : t.kind === 2 ? "J'AIME" : t.kind === 3 ? 'COMMENTAIRE' : 'TÂCHE') : '—'; $('tkKind').setAttribute('data-k', t ? t.kind : 0);
    $('tkText').textContent = t ? (t.handle ? '@' + String(t.handle).replace(/^@/, '') : 'en cours…') + (t.net ? ' · ' + t.net : '') : (st.running ? 'Recherche d’une tâche…' : 'Aucune tâche en cours');
    var cf = $('cfBanner'); cf.hidden = !st.cf;
    if (st.cf) $('cfText').textContent = st.cf === 'blocked' ? 'Accès refusé par Cloudflare : changez de réseau ou attendez, puis rechargez la page dans Chrome.' : 'Vérification de sécurité en cours : validez-la dans la fenêtre Chrome, le robot attend.';
    // statistiques par jour (annulées / ignorées : différence depuis la dernière mise à jour)
    if (st.stats.cancelled > lastCounts.c) stats.add(Pf.ST.CANCEL, st.stats.cancelled - lastCounts.c);
    if (st.stats.skipped > lastCounts.s) stats.add(Pf.ST.SKIP, st.stats.skipped - lastCounts.s);
    lastCounts = { c: st.stats.cancelled, s: st.stats.skipped };
    if (st.journal.length !== lastLogLen) { activity = Math.min(1, activity + 0.6); lastLogLen = st.journal.length; }
    renderLogs(st.journal); paintDay();
  }
  function onTaskDone(t) { stats.done(t && t.kind); paintDay(); }

  // ---- afficheur d'activité (décoratif : il monte à chaque ligne du journal)
  setInterval(function () {
    if (view !== 'bot') return;
    var run = !!(bot && bot.running);
    activity = Math.max(0, activity * 0.9 - 0.01);
    var base = run ? 0.12 : 0;
    [vuL, vuR].forEach(function (m) {
      var lv = Math.round(Math.min(1, base + activity * (0.75 + Math.random() * 0.5)) * 16);
      Array.prototype.forEach.call(m.children, function (c, i) { c.className = i < lv ? 'on' + (i > 12 ? ' h' : i > 8 ? ' m' : '') : ''; });
    });
  }, 110);

  // ================================================================ lancer / pause / arrêter
  async function start() {
    if (starting || (bot && bot.running)) return;
    var p = P();
    if (!p.netIg || (!p.kindFollow && !p.kindLike)) { $('lcdStatus').textContent = 'Cochez au moins « Abonnement » ou « J\'aime »'; return; }
    starting = true; $('bStart').disabled = true;
    try {
      var li = await refreshLicense();
      if (!li || !li.active) { showView('license'); say('tokenMsg', li ? li.text : 'Licence indisponible', 'bad'); return; }
      if (p.mode === 'integrated') {
        ensureWebviews();
        adapter = new window.ElectronAdapter(wv, { show: showStage }, api, { cursor: p.cursor });
      } else {
        if (!api) { $('lcdStatus').textContent = 'Fonction disponible seulement dans l’application'; return; }
        if (!chromeSt || !chromeSt.connected) { await openChrome(true); }
        adapter = new window.ChromeAdapter(api.chrome.io, { cursor: p.cursor, ui: { show: showStage } });
      }
      var o = Pf.botOptions(p, stats.doneToday());
      bot = new window.PRBot.Bot(adapter, Object.assign(o, { testMode: p.testMode, onUpdate: paint, onTaskDone: onTaskDone }, window.__prbotTestOpts || {}));   // __prbotTestOpts : reserve aux tests (faux sites)
      lastCounts = { c: 0, s: 0 }; lastLogLen = 0;
      showView('bot');
      var run = bot.run(); starting = false;
      await run; ended();
    } catch (e) {
      $('lcdStatus').textContent = e && e.message ? e.message : String(e);
      logLine('Erreur : ' + (e && e.message ? e.message : e));
    } finally { starting = false; if (bot) paint(bot.state()); else $('bStart').disabled = false; }
  }
  function ended() {
    if (!bot) return;
    paint(bot.state());
    if (P().notif && api && api.app) api.app.notify('TurboPR PC', bot.status).catch(function () { /* ignore */ });
  }
  $('bStart').onclick = start;
  $('bPause').onclick = function () { if (!bot) return; if (bot.paused) bot.resume(); else bot.pause(); paint(bot.state()); };
  $('bStop').onclick = function () { if (bot) { bot.stop('Arrêté par l’utilisateur'); paint(bot.state()); } };

  // ================================================================ navigateur : Chrome réel (par défaut) ou fenêtres intégrées
  function cfg() { var p = P(); return { port: p.port, browserPath: p.browserPath }; }
  function applyMode() {
    var integ = P().mode === 'integrated';
    $('chromeRow').hidden = integ;
    $('pvChrome').hidden = integ;
    $('pvNote').textContent = integ ? 'Fenêtres intégrées' : 'Aperçu en direct';
    if (integ) ensureWebviews();
    ['pr', 'ig'].forEach(function (k) { if (wv[k]) wv[k].style.display = integ ? '' : 'none'; });
    if (integ) { $('pvEmpty').hidden = true; $('pvImg').hidden = true; } else { updatePreviewBox(); }
    say('chromeMsg', integ ? 'Fenêtre intégrée : Cloudflare peut bloquer la connexion à PR.SOCIAL. Utilisez plutôt le mode Chrome.' : HINT);
  }
  function ensureWebviews() {
    if (wv.pr) return;
    var sb = $('stageBody');
    [['pr', 'https://pr.social/tasks', 'persist:prsocial'], ['ig', 'https://www.instagram.com/', 'persist:instagram']].forEach(function (a) {
      var e = document.createElement('webview');
      e.setAttribute('src', a[1]); e.setAttribute('partition', a[2]); e.setAttribute('allowpopups', '');
      e.className = a[0] === previewTab ? '' : 'hide'; sb.appendChild(e); wv[a[0]] = e;
    });
    $('pvEmpty').hidden = true; $('pvImg').hidden = true;
  }
  function showStage(tab) {
    previewTab = tab;
    $('tPr').classList.toggle('on', tab === 'pr'); $('tIg').classList.toggle('on', tab === 'ig');
    if (wv.pr) { wv.pr.className = tab === 'pr' ? '' : 'hide'; wv.ig.className = tab === 'ig' ? '' : 'hide'; }
    shot(true);
  }
  $('tPr').onclick = function () { showStage('pr'); if (P().mode === 'chrome' && chromeSt && chromeSt.connected) api.chrome.io.activate('pr').catch(function () { /* ignore */ }); };
  $('tIg').onclick = function () { showStage('ig'); if (P().mode === 'chrome' && chromeSt && chromeSt.connected) api.chrome.io.activate('ig').catch(function () { /* ignore */ }); };

  // ---- aperçu agrandi / plein écran (comme un panneau de station audio)
  var maxed = false, full = false;
  function setMaxed(on) {
    maxed = !!on; $('app').classList.toggle('maxed', maxed);
    $('bMaxT').textContent = maxed ? 'Réduire' : 'Agrandir';
    if (maxed && view !== 'bot') showView('bot');
    if (!maxed && full) setFull(false);
    shot(true);
  }
  function setFull(on) {
    full = !!on; $('bFullT').textContent = full ? 'Quitter' : 'Plein écran';
    if (api && api.app && api.app.fullscreen) api.app.fullscreen(full).catch(function () { /* ignore */ });
    else { try { if (full) document.documentElement.requestFullscreen(); else if (document.fullscreenElement) document.exitFullscreen(); } catch (e) { /* ignore */ } }
    if (full && !maxed) setMaxed(true);
  }
  $('bMax').onclick = function () { setMaxed(!maxed); };
  $('bFull').onclick = function () { setFull(!full); };
  document.querySelector('.stage .sh').addEventListener('dblclick', function (e) { if (e.target.closest('button')) return; setMaxed(!maxed); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'F11') { e.preventDefault(); setFull(!full); }
    else if (e.key === 'Escape' && maxed) { e.stopImmediatePropagation(); setMaxed(false); }
  }, true);

  function updatePreviewBox() {
    var ok = P().mode === 'chrome' && chromeSt && chromeSt.connected && P().preview;
    $('pvEmpty').hidden = !!ok && !$('pvImg').hidden; if (!ok) $('pvImg').hidden = true;
    $('pvNote').textContent = P().preview ? 'Aperçu en direct' : 'Aperçu désactivé (Réglages)';
  }
  var lastShot = 0, shotFails = 0;
  function shot(force) {
    if (!api || busyShot || P().mode !== 'chrome' || !P().preview || !chromeSt || !chromeSt.connected || view !== 'bot' || document.hidden) return;
    var nowMs = Date.now();
    if (!force && nowMs - lastShot < (maxed ? 900 : 1500) - 100) return;
    busyShot = true; lastShot = nowMs;
    api.chrome.screenshot(previewTab, maxed ? 75 : 40).then(function (d) {
      var im = $('pvImg'); im.src = d; im.hidden = false; $('pvEmpty').hidden = true;
      if (shotFails >= 3) $('pvNote').textContent = 'Aperçu en direct'; shotFails = 0;
    }).catch(function () {                                     // Chrome ne dessine pas un onglet caché ou une fenêtre réduite : on réessaie au prochain tour
      if (++shotFails === 3) $('pvNote').textContent = 'Aperçu en pause : Chrome est réduit ou cet onglet est caché';
    }).then(function () { busyShot = false; });
  }
  setInterval(shot, 500);

  function tabState(t, k) {
    if (!t) return ['bad', 'Onglet fermé'];
    var cf = R && R.cloudflareKind ? R.cloudflareKind(t.title || '', t.url || '', '') : '';
    if (cf) return ['warn', 'Vérification Cloudflare : validez-la dans Chrome'];
    if (/\/(login|signin|connexion|accounts\/login)/i.test(t.url || '')) return ['warn', 'Connexion à faire dans Chrome'];
    var T = window.__prbotTestOpts || {};
    if ((t.url || '').indexOf(k === 'pr' ? (T.prHost || 'pr.social') : (T.igHost || 'instagram.com')) < 0) return ['warn', 'Page : ' + (t.url || 'vide').slice(0, 40)];
    return ['ok', 'Page ouverte'];
  }
  function setPrep(id, s, text) { var li = $(id); li.firstElementChild.setAttribute('data-s', s); li.lastElementChild.textContent = text || ''; }
  function paintPrep() {
    var p = P(), integ = p.mode === 'integrated';
    setPrep('pvLic', licInfo ? (licInfo.active ? 'ok' : 'bad') : 'warn', licInfo ? (licInfo.active ? 'active' : 'requise') : '…');
    if (integ) { setPrep('pvPr', 'warn', 'fenêtre intégrée'); setPrep('pvIg', 'warn', 'fenêtre intégrée'); return; }
    if (chromeSt && chromeSt.connected) {
      setPrep('pvChrome', 'ok', 'connecté · port ' + chromeSt.port);
      var a = tabState(chromeSt.pr, 'pr'), b = tabState(chromeSt.ig, 'ig'); setPrep('pvPr', a[0], a[1]); setPrep('pvIg', b[0], b[1]);
    } else {
      setPrep('pvChrome', chromeSt && chromeSt.alive ? 'warn' : 'bad', chromeSt && chromeSt.alive ? 'ouvert, non connecté' : 'fermé');
      setPrep('pvPr', 'off', '—'); setPrep('pvIg', 'off', '—');
    }
    $('bAttach').disabled = !!(chromeSt && chromeSt.connected); $('bShowChrome').disabled = !(chromeSt && chromeSt.connected);
    $('bDisc').disabled = !(chromeSt && chromeSt.connected); $('bQuitChrome').disabled = !(chromeSt && (chromeSt.connected || chromeSt.alive));
    updatePreviewBox();
  }
  async function pollChrome() {
    if (!api || P().mode !== 'chrome') return;
    try { chromeSt = await api.chrome.status(cfg()); } catch (e) { chromeSt = null; }
    paintPrep();
  }
  setInterval(pollChrome, 3000);
  async function openChrome(quiet) {
    if (!api) { say('chromeMsg', 'Fonction disponible seulement dans l’application', 'bad'); return; }
    say('chromeMsg', 'Ouverture de Chrome…');
    try {
      chromeSt = await api.chrome.open(cfg()); paintPrep();
      try { await api.chrome.io.activate(previewTab); } catch (e) { /* ignore */ }      // Chrome ne dessine que l'onglet visible : l'aperçu suit l'onglet ramené devant
      say('chromeMsg', quiet ? '' : 'Chrome est ouvert. Connectez-vous à PR.SOCIAL (validez Cloudflare si demandé) puis à Instagram, ensuite « Démarrer ».', 'ok');
    } catch (e) { say('chromeMsg', e.message, 'bad'); throw e; }
  }
  $('bOpenChrome').onclick = function () { openChrome().catch(function () { /* message deja affiche */ }); };
  $('bAttach').onclick = async function () {
    try { chromeSt = await api.chrome.attach(cfg()); paintPrep(); say('chromeMsg', 'Connecté à Chrome', 'ok'); } catch (e) { say('chromeMsg', e.message, 'bad'); }
  };
  $('bShowChrome').onclick = function () { api.chrome.io.activate(previewTab).catch(function (e) { say('chromeMsg', e.message, 'bad'); }); };
  $('bDisc').onclick = async function () { try { await api.chrome.disconnect(); chromeSt = null; paintPrep(); say('chromeMsg', 'Déconnecté (Chrome reste ouvert)'); } catch (e) { say('chromeMsg', e.message, 'bad'); } };
  $('bQuitChrome').onclick = async function () {
    if (bot && bot.running) { say('chromeMsg', 'Arrêtez d’abord le robot', 'bad'); return; }
    try { await api.chrome.quit(); chromeSt = null; paintPrep(); say('chromeMsg', 'Chrome fermé'); } catch (e) { say('chromeMsg', e.message, 'bad'); }
  };
  if (api && api.chrome) {
    api.chrome.onLog(function (m) { logLine('Chrome : ' + m); });
    api.chrome.onDisconnected(function () { chromeSt = null; paintPrep(); say('chromeMsg', 'Chrome a été fermé ou la connexion est perdue', 'bad'); });
  }

  // ================================================================ licence
  var COLORS = { green: 'ok', amber: 'warn', red: 'bad' };
  function chipText(i) {
    if (!i) return 'Licence';
    if (!i.active) return 'Licence requise';
    var d = Math.floor(i.remainingMs / 86400000), h = Math.floor(i.remainingMs % 86400000 / 3600000);
    return 'Licence · ' + (d > 0 ? d + ' j' : h > 0 ? h + ' h' : '< 1 h');
  }
  function paintLicense(i) {
    licInfo = i;
    var s = i ? (COLORS[i.color] || 'warn') : 'bad';
    $('licLed').setAttribute('data-s', s); $('lsLed').setAttribute('data-s', s);
    $('licChipT').textContent = chipText(i);
    $('lsTitle').textContent = i ? i.title.replace(/^●\s*/, '') : 'Licence indisponible';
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
  // licence revérifiée toutes les 30 s : si elle expire pendant que le robot tourne, il s'arrête
  setInterval(async function () {
    var i = await refreshLicense();
    if (api && bot && bot.running && (!i || !i.active)) bot.stop('Licence expirée ou invalide : collez un nouveau jeton');
  }, 30000);
  setInterval(function () { if (api) api.license.sync().then(paintLicense).catch(function () { /* hors ligne */ }); }, 30 * 60000);

  // ================================================================ statistiques et journal
  function renderStats() {
    var w = stats.week().slice().reverse(), mx = Math.max.apply(null, w.map(function (d) { return d.v[0]; }).concat([1]));
    var box = $('bars'); box.innerHTML = '';
    w.forEach(function (d) {
      var c = document.createElement('div'); c.className = 'bar'; c.title = d.label + ' : ' + d.v[0] + ' validée(s)';
      var n = document.createElement('span'); n.textContent = d.v[0];
      var i = document.createElement('i'); i.style.height = Math.max(2, Math.round(d.v[0] / mx * 130)) + 'px';
      var l = document.createElement('span'); l.textContent = d.label === "Aujourd'hui" ? 'auj.' : d.label;
      c.appendChild(n); c.appendChild(i); c.appendChild(l); box.appendChild(c);
    });
    $('statsTxt').textContent = stats.text();
  }
  $('bClear').onclick = function () { if (bot) bot.journal = []; uiLog = []; renderLogs([]); };
  $('bCopy').onclick = function () {
    var t = $('logBox').textContent, w = api && api.writeClipboard ? api.writeClipboard(t) : (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.resolve());
    Promise.resolve(w).then(function () { $('bCopy').textContent = 'Copié ✔'; setTimeout(function () { $('bCopy').textContent = 'Copier'; }, 1200); }).catch(function () { /* ignore */ });
  };

  // ================================================================ démarrage de l'interface
  applySkin(); fillSettings(); paintDay(); paint(new window.PRBot.Bot({ now: Date.now, sleep: function () { return Promise.resolve(); } }, {}).state());
  refreshLicense().then(function () { if (api && licInfo && !licInfo.active) showView('license'); });
  if (api && P().autoConnect && P().mode === 'chrome') {
    api.chrome.status(cfg()).then(function (s) { if (s.alive && !s.connected) return api.chrome.attach(cfg()); return s; }).then(function (s) { chromeSt = s; paintPrep(); }).catch(function () { pollChrome(); });
  } else { paintPrep(); }
  window.__prbotUi = { start: start, showView: showView, state: function () { return { bot: bot, chrome: chromeSt, lic: licInfo, prefs: P() }; } };   // pour les tests
})();
