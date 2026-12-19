/* PR Bot PC : interface (barre du haut, onglets PR.SOCIAL / Instagram, journal). */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var wv = { pr: $('wvPr'), ig: $('wvIg') };
  var bot = null, startedAt = 0, timer = null, cur = 'pr';

  function show(tab) {
    cur = tab;
    wv.pr.className = tab === 'pr' ? 'show' : 'hide';
    wv.ig.className = tab === 'ig' ? 'show' : 'hide';
    $('tPr').classList.toggle('on', tab === 'pr');
    $('tIg').classList.toggle('on', tab === 'ig');
  }
  show('pr');
  $('tPr').onclick = function () { show('pr'); };
  $('tIg').onclick = function () { show('ig'); };

  // ---- reglages memorises
  function load() { try { return JSON.parse(localStorage.getItem('prbot-opts') || '{}'); } catch (e) { return {}; } }
  function save() { try { localStorage.setItem('prbot-opts', JSON.stringify({ follow: $('oFollow').checked, like: $('oLike').checked, speed: $('oSpeed').value, max: $('oMax').value })); } catch (e) { /* ignore */ } }
  var s0 = load();
  if (s0.follow === false) $('oFollow').checked = false;
  if (s0.like === false) $('oLike').checked = false;
  if (s0.speed) $('oSpeed').value = s0.speed;
  if (s0.max) $('oMax').value = s0.max;
  ['oFollow', 'oLike', 'oSpeed', 'oMax'].forEach(function (id) { $(id).onchange = function () { save(); if (bot) applyOpts(); }; });

  // ---- phases
  var PH = window.PRBot.PHASES;
  $('phases').innerHTML = PH.map(function (p, i) { return '<span class="ph" id="ph' + i + '">' + p + '</span>'; }).join('');
  function paint(st) {
    for (var i = 0; i < PH.length; i++) {
      var e = $('ph' + i);
      e.className = 'ph' + (st.running && i === st.phase ? ' on' : (st.running && i < st.phase ? ' done' : ''));
    }
    $('status').textContent = st.status; $('status').title = st.status;
    $('cDone').textContent = st.stats.done; $('cCancel').textContent = st.stats.cancelled; $('cSkip').textContent = st.stats.skipped;
    $('bStart').disabled = st.running; $('bPause').disabled = !st.running; $('bStop').disabled = !st.running;
    $('bPause').textContent = st.paused ? '▶ Reprendre' : '⏸ Pause';
    var lb = $('logbox'), atEnd = lb.scrollTop + lb.clientHeight >= lb.scrollHeight - 30;
    lb.textContent = st.journal.join('\n');
    if (atEnd) lb.scrollTop = lb.scrollHeight;
    if (!st.running && timer) { clearInterval(timer); timer = null; }
  }
  function opts() {
    return { follow: $('oFollow').checked, like: $('oLike').checked, speed: parseFloat($('oSpeed').value) || 1, maxTasks: parseInt($('oMax').value, 10) || 0 };
  }
  function applyOpts() { var o = opts(); for (var k in o) bot.o[k] = o[k]; }

  $('bStart').onclick = function () {
    if (!$('oFollow').checked && !$('oLike').checked) { $('status').textContent = 'Cochez au moins « Abonnement » ou « J\'aime »'; return; }
    var adapter = new window.ElectronAdapter(wv, { show: show }, window.prbot);
    bot = new window.PRBot.Bot(adapter, Object.assign(opts(), { onUpdate: paint }));
    save(); startedAt = Date.now();
    bot.run().then(function () { paint(bot.state()); });
  };
  $('bPause').onclick = function () { if (!bot) return; if (bot.paused) bot.resume(); else bot.pause(); paint(bot.state()); };
  $('bStop').onclick = function () { if (bot) { bot.stop('Arrêté par l’utilisateur'); paint(bot.state()); } };

  // ---- journal
  $('bLog').onclick = function () { $('journal').hidden = !$('journal').hidden; };
  $('bCloseLog').onclick = function () { $('journal').hidden = true; };
  $('bClear').onclick = function () { if (bot) bot.journal = []; $('logbox').textContent = ''; };
  $('bCopy').onclick = function () { var t = $('logbox').textContent; if (window.prbot && window.prbot.writeClipboard) window.prbot.writeClipboard(t); else if (navigator.clipboard) navigator.clipboard.writeText(t); $('bCopy').textContent = 'Copié ✔'; setTimeout(function () { $('bCopy').textContent = 'Copier'; }, 1200); };
})();
