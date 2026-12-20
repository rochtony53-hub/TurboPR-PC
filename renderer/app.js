/* TurboPR PC : interface. Le robot tourne dans le processus principal (il pilote VOTRE navigateur) ; ici : commandes, réglages, licence, journal. */
(function () {
  'use strict';
  var api = window.prbot;
  var $ = function (id) { return document.getElementById(id); };
  var PH = ['TÂCHE', 'COMMENCÉ', 'LIEN', 'VÉRIFICATION', 'SUIVANTE'];
  var KIND = { 1: 'Abonnement', 2: 'J’aime', 3: 'Commentaire' };
  var SPEED = ['Prudent', 'Normal', 'Rapide', 'Turbo', 'Ultra Pro'];
  var S = {}, DEF = {}, last = null, lic = null, lines = [], seen = null, energy = 0, running = false, saveT = null, pending = {};

  // ------------------------------------------------------------ utilitaires
  function toast(t) { var e = $('toast'); e.textContent = t; e.className = 'on'; clearTimeout(toast.t); toast.t = setTimeout(function () { e.className = ''; }, 3600); }
  function hhmm() { var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; }; return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()); }
  function beep(freqs) {
    if (!S.sound) return;
    try {
      var A = window.AudioContext || window.webkitAudioContext, c = new A(), t = c.currentTime;
      freqs.forEach(function (f, i) {
        var o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t + i * 0.16);
        g.gain.exponentialRampToValueAtTime(0.18, t + i * 0.16 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.16 + 0.15);
        o.connect(g); g.connect(c.destination); o.start(t + i * 0.16); o.stop(t + i * 0.16 + 0.16);
      });
      setTimeout(function () { try { c.close(); } catch (e) { /* ignore */ } }, 900);
    } catch (e) { /* pas de son */ }
  }
  function save(patch) {                       // enregistre (regroupé) et laisse le processus principal corriger / répercuter
    Object.keys(patch).forEach(function (k) { S[k] = patch[k]; pending[k] = patch[k]; });
    clearTimeout(saveT);
    saveT = setTimeout(function () { var p = pending; pending = {}; api.saveSettings(p).then(function (s) { if (s) applySettings(s, true); }); }, 220);
  }

  // ------------------------------------------------------------ onglets
  function tab(name) {
    document.querySelectorAll('.tab').forEach(function (t) { t.classList.toggle('on', t.id === 'tab-' + name); });
    document.querySelectorAll('.nav').forEach(function (n) { n.classList.toggle('on', n.getAttribute('data-tab') === name); });
    if (name === 'journal') { var lb = $('logbox'); lb.scrollTop = lb.scrollHeight; }
  }
  document.querySelectorAll('.nav').forEach(function (n) { n.onclick = function () { tab(n.getAttribute('data-tab')); }; });
  document.querySelectorAll('[data-goto]').forEach(function (a) { a.onclick = function (e) { e.preventDefault(); tab(a.getAttribute('data-goto')); }; });
  document.querySelectorAll('[data-contact]').forEach(function (b) { b.onclick = function () { contact(b.getAttribute('data-contact')); }; });

  // ------------------------------------------------------------ potentiomètres
  var NS = 'http://www.w3.org/2000/svg';
  function arc(r, a0, a1) {
    var p = function (a) { var t = (a - 90) * Math.PI / 180; return (50 + r * Math.cos(t)).toFixed(2) + ' ' + (50 + r * Math.sin(t)).toFixed(2); };
    return 'M' + p(a0) + ' A' + r + ' ' + r + ' 0 ' + (a1 - a0 > 180 ? 1 : 0) + ' 1 ' + p(a1);
  }
  var knobs = {};
  function makeKnob(box) {
    var key = box.getAttribute('data-key'), min = +box.getAttribute('data-min'), max = +box.getAttribute('data-max'), fmt = box.getAttribute('data-fmt');
    var unit = box.getAttribute('data-unit') || '', zero = box.getAttribute('data-zero'), suffix = box.getAttribute('data-suffix') || '', label = box.getAttribute('data-label') || 'Vitesse';
    var discrete = max - min <= 10, logScale = max - min > 200;
    var k = { key: key, v: min };
    function toPos(v) { var x = (v - min) / (max - min); return logScale ? Math.log(1 + (v - min)) / Math.log(1 + (max - min)) : x; }
    function fromPos(p) { p = Math.max(0, Math.min(1, p)); return Math.round(min + (logScale ? Math.exp(p * Math.log(1 + (max - min))) - 1 : p * (max - min))); }
    function text(v) { if (fmt === 'speed') return SPEED[v - 1] || v; if (zero && v === 0) return zero; return v + (unit ? ' ' + unit : '') + suffix; }
    box.innerHTML = '<div class="knob" tabindex="0" role="slider"></div><div class="rd"></div><div class="nm"></div><input type="number" aria-label="">';
    var kn = box.firstChild, rd = box.querySelector('.rd'), nm = box.querySelector('.nm'), inp = box.querySelector('input');
    nm.textContent = label; inp.min = min; inp.max = max; inp.setAttribute('aria-label', label);
    if (fmt === 'speed') { inp.style.display = 'none'; }
    var svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 100 100');
    svg.innerHTML = '<path class="trk" fill="none" stroke-width="7" stroke-linecap="round" d="' + arc(40, -135, 135) + '"/><path class="val" fill="none" stroke-width="7" stroke-linecap="round"/>'
      + '<circle class="cap" cx="50" cy="50" r="29" stroke-width="2"/><line class="ptr" x1="50" y1="50" x2="50" y2="28" stroke-width="3.5" stroke-linecap="round"/>';
    kn.appendChild(svg);
    var val = svg.querySelector('.val'), ptr = svg.querySelector('.ptr');
    kn.setAttribute('aria-label', label); kn.setAttribute('aria-valuemin', min); kn.setAttribute('aria-valuemax', max);
    function paintK() {
      var a = -135 + 270 * toPos(k.v);
      val.setAttribute('d', a <= -134.5 ? '' : arc(40, -135, a)); ptr.setAttribute('transform', 'rotate(' + a + ' 50 50)');
      rd.textContent = text(k.v); inp.value = k.v; kn.setAttribute('aria-valuenow', k.v); kn.setAttribute('aria-valuetext', text(k.v));
    }
    k.set = function (v, user) {
      v = Math.max(min, Math.min(max, Math.round(+v)));
      if (!isFinite(v)) v = min;
      if (v === k.v && !user) return;
      var ch = v !== k.v; k.v = v; paintK(); if (user && ch) { var p = {}; p[key] = v; save(p); }
    };
    // glisser (vertical), molette, clavier, saisie
    var y0 = 0, p0 = 0, drag = false;
    kn.addEventListener('pointerdown', function (e) { drag = true; y0 = e.clientY; p0 = toPos(k.v); kn.setPointerCapture(e.pointerId); kn.focus(); e.preventDefault(); });
    kn.addEventListener('pointermove', function (e) { if (!drag) return; var d = (y0 - e.clientY) / (e.shiftKey ? 700 : 190); k.set(discrete ? Math.round(fromPos(p0 + d) * 1) : fromPos(p0 + d), true); });
    kn.addEventListener('pointerup', function () { drag = false; }); kn.addEventListener('pointercancel', function () { drag = false; });
    kn.addEventListener('wheel', function (e) { e.preventDefault(); var dir = e.deltaY < 0 ? 1 : -1, step = discrete ? 1 : Math.max(1, Math.round(Math.abs(k.v) * 0.05)); k.set(k.v + dir * step, true); }, { passive: false });
    kn.addEventListener('keydown', function (e) {
      var m = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[e.key];
      if (m) { e.preventDefault(); k.set(k.v + m, true); } else if (e.key === 'Home') { e.preventDefault(); k.set(min, true); } else if (e.key === 'End') { e.preventDefault(); k.set(max, true); }
    });
    kn.addEventListener('dblclick', function () { inp.focus(); inp.select(); });
    inp.addEventListener('change', function () { k.set(inp.value, true); });
    paintK();
    knobs[key] = k;
  }
  document.querySelectorAll('.knobbox').forEach(makeKnob);

  // ------------------------------------------------------------ réglages
  function applySettings(s, fromMain) {
    S = s || S;
    Object.keys(knobs).forEach(function (k) { if (S[k] != null && !(k in pending)) knobs[k].set(S[k], false); });
    var pf = $('oFollow'), pl = $('oLike');
    pf.setAttribute('aria-pressed', String(!!S.kindFollow)); pl.setAttribute('aria-pressed', String(!!S.kindLike));
    $('oCursor').checked = !!S.cursor; $('oOnTop').checked = !!S.onTop; $('oSound').checked = !!S.sound;
    $('oBrowser').value = S.browser || 'auto'; $('oTheme').value = S.theme || 'gamer';
    document.documentElement.setAttribute('data-theme', S.theme || 'gamer');
    $('lSpeed').textContent = SPEED[(S.speed || 2) - 1];
  }
  [['oFollow', 'kindFollow'], ['oLike', 'kindLike']].forEach(function (p) {
    $(p[0]).onclick = function () { var v = $(p[0]).getAttribute('aria-pressed') !== 'true'; $(p[0]).setAttribute('aria-pressed', String(v)); var o = {}; o[p[1]] = v; save(o); };
  });
  [['oCursor', 'cursor'], ['oOnTop', 'onTop'], ['oSound', 'sound']].forEach(function (p) { $(p[0]).onchange = function () { var o = {}; o[p[1]] = $(p[0]).checked; save(o); }; });
  $('oBrowser').onchange = function () { save({ browser: $('oBrowser').value }); };
  $('oTheme').onchange = function () { document.documentElement.setAttribute('data-theme', $('oTheme').value); save({ theme: $('oTheme').value }); };
  $('bReset').onclick = function () { api.saveSettings(DEF).then(function (s) { pending = {}; applySettings(s); toast('Valeurs par défaut rétablies'); }); };

  // ------------------------------------------------------------ séquenceur / compteurs
  $('phases').innerHTML = PH.map(function (p, i) { return '<div class="ph-pad" id="ph' + i + '">' + p + '</div>'; }).join('');
  function vu(id, v, tot) { $(id).style.width = Math.min(100, Math.round(v * 100 / Math.max(10, tot))) + '%'; }
  function paint(st) {
    var was = running, ph = last ? last.phase : -1;
    last = st; running = !!st.running;
    for (var i = 0; i < PH.length; i++) $('ph' + i).className = 'ph-pad' + (st.running && i === st.phase ? ' on' : (st.running && i < st.phase ? ' done' : ''));
    if (st.running && st.phase !== ph) energy = Math.min(3, energy + 1.2);
    $('lStatus').textContent = st.status; $('lStatus').title = st.status;
    var t = st.stats, tot = t.done + t.cancelled + t.skipped + t.errors;
    $('cDone').textContent = t.done; $('cCancel').textContent = t.cancelled; $('cSkip').textContent = t.skipped; $('cErr').textContent = t.errors;
    vu('vuDone', t.done, tot); vu('vuCancel', t.cancelled, tot); vu('vuSkip', t.skipped, tot); vu('vuErr', t.errors, tot);
    if (st.today != null) $('lToday').textContent = st.today;
    if (st.total != null) $('lTotal').textContent = st.total;
    $('bStart').disabled = st.running; $('bStart').classList.toggle('run', st.running);
    $('bPause').disabled = !st.running; $('bStop').disabled = !st.running;
    $('bPauseT').textContent = st.paused ? 'Reprendre' : 'Pause';
    $('ledRun').className = 'led' + (st.running ? (st.paused ? ' warn' : ' run') : '');
    $('seqTask').textContent = st.task ? (KIND[st.task.kind] || 'Tâche') + (st.task.handle ? ' · @' + st.task.handle : '') : (st.running ? 'en attente d’une tâche' : 'aucune tâche');
    $('fStat').textContent = st.running ? (st.paused ? 'Robot en pause' : 'Robot en marche') : 'Robot arrêté';
    $('ledFoot').className = 'led' + (st.running ? (st.paused ? ' warn' : ' run') : '');
    ingest(st.journal || []);
    steps();
    if (was && !st.running) beep([660, 440]);
  }
  function ingest(j) {
    if (!j.length) return;
    var i = seen ? j.lastIndexOf(seen) : -1, from = i + 1;
    if (seen && i < 0) from = Math.max(0, j.length - 30);
    for (var k = from; k < j.length; k++) { lines.push(j[k]); energy = Math.min(3, energy + 0.5); }
    seen = j[j.length - 1];
    flush();
  }
  function note(t) { lines.push(hhmm() + '  ' + t); energy = Math.min(3, energy + 0.5); flush(); }
  function flush() {
    if (lines.length > 1500) lines.splice(0, lines.length - 1500);
    var lb = $('logbox'), atEnd = lb.scrollTop + lb.clientHeight >= lb.scrollHeight - 30;
    lb.textContent = lines.join('\n'); if (atEnd) lb.scrollTop = lb.scrollHeight;
    var mn = $('miniLog'); mn.textContent = lines.slice(-7).join('\n'); mn.scrollTop = mn.scrollHeight;
  }
  $('bClear').onclick = function () { lines = []; flush(); };
  $('bCopy').onclick = function () { api.copy(lines.join('\n')); $('bCopy').textContent = 'Copié ✔'; setTimeout(function () { $('bCopy').textContent = 'Copier'; }, 1200); };

  // ------------------------------------------------------------ commandes
  $('bStart').onclick = function () {
    if (!S.kindFollow && !S.kindLike) { toast('Cochez « Abonnement » ou « J’aime » dans le rack.'); return; }
    $('lStatus').textContent = 'Connexion au navigateur…';
    api.start().then(function (r) {
      if (r && !r.ok) {
        $('lStatus').textContent = r.message; toast(r.message); note(r.message); beep([300, 300]);
        if (r.needLicense) tab('licence');
      }
    });
  };
  $('bPause').onclick = function () { if (last && last.paused) api.resume(); else api.pause(); };
  $('bStop').onclick = function () { api.stop(); };
  $('bOpen').onclick = function () {
    $('bOpen').disabled = true;
    api.openBrowser().then(function (r) { toast(r.message); note(r.message); $('bOpen').disabled = false; refreshBrowser(); });
  };

  // ------------------------------------------------------------ navigateur
  var brUp = false, brFound = '';
  function refreshBrowser() {
    return api.browserStatus().then(function (b) { brUp = !!b.up; brFound = b.found || ''; paintBrowser(); });
  }
  function paintBrowser() {
    $('ledBr').className = 'led' + (brUp ? ' ok' : (brFound ? ' warn' : ' bad')); $('ledBr2').className = $('ledBr').className;
    $('brTxt').textContent = brUp ? 'navigateur ouvert' : (brFound ? brFound + ' prêt' : 'aucun navigateur');
    $('chipBr').title = brUp ? 'Navigateur ouvert : le robot peut s’y connecter' : (brFound ? 'Navigateur trouvé : ' + brFound : 'Installez Chrome, Edge ou Brave');
    $('s1').className = 'stp' + (brUp ? ' done' : ' now'); $('s2').className = 'stp' + (brUp ? ' now' : ''); $('s3').className = 'stp' + (running ? ' done' : '');
  }
  function steps() { $('s3').className = 'stp' + (running ? ' done' : (brUp ? ' now' : '')); }

  // ------------------------------------------------------------ licence / contact
  function renderLicense(i) {
    lic = i;
    var cls = i.active ? 'ok' : (i.status === 2 || i.status === 3 || i.status === 5 ? 'bad' : 'warn');
    $('licStat').className = 'licstat ' + cls; $('licStat').textContent = i.text;
    $('devCode').textContent = i.deviceCode;
    $('ledLic').className = 'led' + (i.active ? ' ok' : ' bad'); $('ledLic2').className = $('ledLic').className;
    $('licTxt').textContent = i.active ? 'licence ' + remain(i.remainingMs) : 'licence requise';
    $('chipLic').title = i.text;
    $('ledKey').className = 'led' + (i.hasKey ? ' ok' : ' bad');
    $('keyState').textContent = i.hasKey ? 'Clé publique installée ✔' : 'Clé publique non installée : sans elle, aucun jeton ne peut être vérifié.';
  }
  function remain(ms) { var m = Math.floor(ms / 60000), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60); return d > 0 ? d + ' j ' + h + ' h' : (h > 0 ? h + ' h ' + (m % 60) + ' min' : Math.max(1, m) + ' min'); }
  function msg(id, ok, t) { var e = $(id); e.className = 'msg ' + (ok ? 'ok' : 'bad'); e.textContent = t; }
  $('bTok').onclick = function () {
    var t = $('tokIn').value.trim();
    if (!t) { msg('tokMsg', false, 'Collez d’abord un jeton.'); return; }
    $('bTok').disabled = true; msg('tokMsg', true, 'Vérification en ligne de la date…'); $('tokMsg').className = 'msg';
    api.activateToken(t).then(function (r) {
      $('bTok').disabled = false; msg('tokMsg', r.ok, r.message); renderLicense(r.info);
      if (r.ok) { $('tokIn').value = ''; toast('Licence activée'); beep([523, 784]); }
    });
  };
  $('bKey').onclick = function () {
    api.setLicenseKey($('keyIn').value).then(function (r) { msg('keyMsg', r.ok, r.message); renderLicense(r.info); if (r.ok) $('keyIn').value = ''; });
  };
  $('bCopyDev').onclick = function () { api.copy($('devCode').textContent); toast('Code appareil copié'); };
  function contact(kind) { api.contact(kind).then(function (r) { toast(r.message); note(r.message); }); }
  $('bWa').onclick = $('bWa2').onclick = function () { contact('whatsapp'); };
  $('bTg').onclick = $('bTg2').onclick = function () { contact('telegram'); };

  // ------------------------------------------------------------ clavier
  document.addEventListener('keydown', function (e) {
    var tg = e.target, typing = tg && /^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName);
    if (e.ctrlKey && e.key === 'Enter') { e.preventDefault(); if (!$('bStart').disabled) $('bStart').click(); return; }
    if (typing || e.ctrlKey || e.altKey || e.metaKey) return;
    if (/^[1-5]$/.test(e.key)) { tab(['robot', 'reglages', 'licence', 'journal', 'aide'][+e.key - 1]); return; }
    if (e.key === ' ' && running && !(tg && tg.tagName === 'BUTTON')) { e.preventDefault(); $('bPause').click(); }
  });

  // ------------------------------------------------------------ visualiseur (activité du robot)
  var cv = $('viz'), cx = cv.getContext('2d'), N = 56, hts = [], tt = 0;
  for (var q = 0; q < N; q++) hts.push(0);
  function frame() {
    if (document.visibilityState === 'visible' && $('tab-robot').classList.contains('on')) {
      tt += 0.07; energy *= 0.965;
      var W = cv.width, H = cv.height, bw = W / N;
      cx.clearRect(0, 0, W, H);
      var g = cx.createLinearGradient(0, H, 0, 0); g.addColorStop(0, '#ffb000'); g.addColorStop(.55, '#ff3d81'); g.addColorStop(1, '#c13bff');
      cx.fillStyle = g;
      for (var i = 0; i < N; i++) {
        var base = running ? 0.12 + 0.10 * Math.sin(tt + i * 0.45) : 0.04 + 0.025 * Math.sin(tt * 0.6 + i * 0.3);
        var tgt = Math.min(1, base + energy * 0.22 * (0.4 + 0.6 * Math.abs(Math.sin(tt * 1.7 + i * 0.9))));
        hts[i] += (tgt - hts[i]) * 0.25;
        var h = Math.max(2, hts[i] * H);
        cx.globalAlpha = running ? 1 : 0.45;
        cx.fillRect(i * bw + 2, H - h, bw - 4, h);
      }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // ------------------------------------------------------------ démarrage
  api.onEvent(function (ch, data) {
    if (ch === 'state') paint(data);
    else if (ch === 'settings') applySettings(data, true);
    else if (ch === 'license') renderLicense(data);
    else if (ch === 'note') note(data);
    else if (ch === 'ended') { if (data && data.stats) note('Robot arrêté : ' + data.stats.done + ' tâche(s) faite(s).'); }
  });
  api.getAll().then(function (a) {
    DEF = a.defaults || {}; $('ver').textContent = a.version || ''; $('fVer').textContent = a.version ? 'v' + a.version : '';
    applySettings(a.settings); renderLicense(a.license);
    $('lToday').textContent = a.today; $('lTotal').textContent = a.total;
    brUp = !!a.browser.up; brFound = a.browser.found || ''; paintBrowser();
    if (a.bot) paint(a.bot); else { $('bStart').disabled = false; }
    note('TurboPR PC prêt. Code appareil : ' + a.license.deviceCode);
  });
  setInterval(refreshBrowser, 4000);
  setInterval(function () { api.getAll().then(function (a) { renderLicense(a.license); }); }, 60000);
  window.__prbotUi = { tab: tab, knobs: knobs };
})();
