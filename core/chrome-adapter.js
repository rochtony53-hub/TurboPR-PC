/* Adapter « Chrome reel » : meme interface que ElectronAdapter / PWAdapter, mais les actions partent vers le vrai Chrome / Edge
 * par le protocole DevTools. io = { send(tab, method, params), activate(tab), takeNewWindows(), setCapture(on), tabUrl(tab), readClipboard() } :
 * en vrai, io passe par l'IPC d'Electron vers core/cdp.js ; en test, io est directement un ChromeManager.
 * Les clics sont de VRAIS evenements souris (Input.dispatchMouseEvent), precedes d'un deplacement progressif du curseur. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./pagescript.js'), require('./rules.js'));
  else root.ChromeAdapter = factory(root.PRPageScript, root.PRRules);
})(typeof self !== 'undefined' ? self : this, function (PS, R) {
  'use strict';
  var KEYS = { Escape: { key: 'Escape', code: 'Escape', vk: 27 }, Enter: { key: 'Enter', code: 'Enter', vk: 13 }, Tab: { key: 'Tab', code: 'Tab', vk: 9 } };

  /** opt : { cursor: true, scale: 1 (tests : > 1 = horloge virtuelle acceleree), rnd, ui: { show(tab) } } */
  function ChromeAdapter(io, opt) {
    opt = opt || {};
    this.io = io; this.saver = opt.saver !== false; this.cursor = opt.cursor !== false; this.wheel = opt.wheel !== false; this.speed = opt.speed || 1; this.wheelLog = 0; this.wheelFallback = 0; this.scale = opt.scale || 1; this.rnd = opt.rnd || Math.random; this.ui = opt.ui || null;
    this.v = Date.now(); this.pos = { pr: null, ig: null, tt: null }; this.clicksLog = []; this.cfSeen = 0;
  }
  var P = ChromeAdapter.prototype;

  /** Multiplicateur de delais du robot (< 1 = plus rapide) : le curseur et la molette vont aussi plus vite. */
  P.setSpeed = function (m) { this.speed = Math.max(0.25, Math.min(2, +m || 1)); };
  P._k = function () { return Math.max(0.35, Math.min(1.2, this.speed)); };
  P.now = function () { return this.scale > 1 ? this.v : Date.now(); };
  P.sleep = function (ms) {
    var self = this;
    if (this.scale > 1) { this.v += ms; return new Promise(function (r) { setTimeout(r, Math.max(1, ms / self.scale)); }); }
    return new Promise(function (r) { setTimeout(r, ms); });
  };
  P.begin = async function () {
    await this.io.setCapture(true);
    if (this.saver && this.io.setSaver) { try { await this.io.setSaver(true); } catch (e) { /* l'economiseur est facultatif */ } }
  };
  P.end = async function () { try { await this.io.setCapture(false); } catch (e) { /* ignore */ } if (this.io.setSaver) { try { await this.io.setSaver(false); } catch (e) { /* ignore */ } } await this._hideCursors(); };
  P._hideCursors = async function () { for (var k in this.pos) { this.pos[k] = null; if (k === 'tt' && !this.usedTt) continue;      // l'onglet TikTok n'est jamais ouvert juste pour cacher un curseur
       try { await this._ev(k, PS.call('cursorHide')); } catch (e) { /* page fermee */ } } };

  /** Commande CDP ; les erreurs de connexion / de licence sont « fatales » (le bot s'arrete avec un message clair). */
  P._send = async function (tab, method, params, timeoutMs) {
    if (tab === 'tt') this.usedTt = true;
    try { return await this.io.send(tab, method, params, timeoutMs); }
    catch (e) {
      var m = e && e.message ? e.message : String(e);
      if (/connexion perdue|pas connect|Chrome est ferm|^(Licence|Jeton)/i.test(m)) { var f = new Error(m.replace(/^Error:\s*/, '')); f.fatal = true; throw f; }
      throw e;
    }
  };
  P._ev = async function (tab, expr) {
    var r = await this._send(tab, 'Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: false });
    if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text || 'erreur de script');
    return r.result ? r.result.value : undefined;
  };
  function blank(url, title, w, h, extra) {
    return Object.assign({ url: url || '', title: title || '', w: w || 800, h: h || 600, items: [], dialogs: [], scrollers: [{ id: 0, x: 0, y: 0, w: w || 800, h: h || 600, top: 0, max: 0, tag: 'document' }] }, extra || {});
  }
  P.snap = async function (tab) {
    var probe = null;
    for (var i = 0; i < 3; i++) {
      try {
        probe = await this._ev(tab, PS.probe);
        var cf = probe && R.cloudflareKind ? R.cloudflareKind(probe.t, probe.u, probe.h) : '';
        if (cf) { this.cfSeen++; return blank(probe.u, probe.t, probe.w, probe.hh, { cf: cf }); }      // on ne touche a rien : aucun script injecte
        // page encore en chargement (ou vide) : impossible de savoir si c'est une verification Cloudflare qui s'affiche -> on n'injecte rien, on relira
        if (probe && (probe.r === 'loading' || (!String(probe.t || '').trim() && !String(probe.h || '').trim() && /^https?:/i.test(probe.u || '')))) { this.loadingSeen = (this.loadingSeen || 0) + 1; return blank(probe.u, probe.t, probe.w, probe.hh); }
        await this._ev(tab, PS.source);
        var s = await this._ev(tab, PS.call('snap'));
        if (s && s.items) return s;
      } catch (e) { if (e && e.fatal) throw e; this.lastErr = e && e.message ? e.message : String(e); await new Promise(function (r) { setTimeout(r, 120); }); }
    }
    return blank(probe && probe.u, probe && probe.t, probe && probe.w, probe && probe.hh);
  };
  P.show = async function (tab) { if (this.ui && this.ui.show) this.ui.show(tab); try { await this.io.activate(tab); } catch (e) { if (e && /connexion perdue|pas connect/i.test(e.message)) { e.fatal = true; throw e; } } await this.sleep(60); };

  function bez(a, c, b, t) { var u = 1 - t; return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y }; }
  /** Deplacement progressif du curseur (courbe legere) : le curseur visible dans la page et de vrais mouseMoved. */
  P._glide = async function (tab, x, y) {
    var a = this.pos[tab];
    if (!a) a = { x: Math.max(6, x - 140 - this.rnd() * 90), y: Math.max(6, y + 50 + this.rnd() * 70) };
    var dx = x - a.x, dy = y - a.y, d = Math.sqrt(dx * dx + dy * dy);
    var steps = Math.max(5, Math.min(14, Math.round(d / 45))), ms = Math.max(110, Math.round(Math.max(200, Math.min(620, Math.round(170 + d * 0.35))) * this._k()));
    var off = (this.rnd() - 0.5) * d * 0.28, c = { x: (a.x + x) / 2 - dy / (d || 1) * off, y: (a.y + y) / 2 + dx / (d || 1) * off };
    try { await this._ev(tab, PS.source); await this._ev(tab, PS.call('cursorMove', [Math.round(x), Math.round(y), ms])); } catch (e) { if (e && e.fatal) throw e; }
    for (var i = 1; i <= steps; i++) {
      var t = i / steps, e2 = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2, p = bez(a, c, { x: x, y: y }, e2);
      await this._send(tab, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(p.x), y: Math.round(p.y), button: 'none', buttons: 0 });
      await this.sleep(ms / steps);
    }
    this.pos[tab] = { x: x, y: y };
  };
  P.click = async function (tab, x, y) {
    this.clicksLog.push([tab, x, y]);
    if (this.cursor) await this._glide(tab, x, y);
    else await this._send(tab, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: x, y: y, button: 'none', buttons: 0 });
    await this.sleep(Math.round((35 + Math.floor(this.rnd() * 40)) * this._k()));
    await this._send(tab, 'Input.dispatchMouseEvent', { type: 'mousePressed', x: x, y: y, button: 'left', buttons: 1, clickCount: 1 });
    if (this.cursor) { try { await this._ev(tab, PS.call('cursorClick')); } catch (e) { if (e && e.fatal) throw e; } }
    await this.sleep(Math.round((40 + Math.floor(this.rnd() * 50)) * this._k()));
    await this._send(tab, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x: x, y: y, button: 'left', buttons: 0, clickCount: 1 });
    this.pos[tab] = { x: x, y: y };
  };
  P.clickSynth = async function (tab, x, y) { this.clicksLog.push([tab, x, y, 'synth']); try { await this._ev(tab, PS.source); await this._ev(tab, PS.call('clickSynth', [x, y])); } catch (e) { if (e && e.fatal) throw e; } };
  /** Defilement comme une vraie personne : le curseur va sur la zone, puis quelques crans de MOLETTE (evenements souris reels).
   *  Si la molette n'a rien fait bouger (autre element sous le curseur), repli : defilement programme de la meme zone. Retourne { before, after, max }. */
  P.scroll = async function (tab, id, dy) {
    try {
      await this._ev(tab, PS.source);
      var inf = await this._ev(tab, PS.call('scrollInfo', [id]));
      if (!inf) return null;
      if (!this.wheel) return await this._ev(tab, PS.call('scrollBy', [id, dy]));
      var x = Math.max(2, inf.x), y = Math.max(2, inf.y), k = this._k();
      if (this.cursor) await this._glide(tab, x, y);
      else await this._send(tab, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: x, y: y, button: 'none', buttons: 0 });
      var n = Math.max(1, Math.min(10, Math.ceil(Math.abs(dy) / 110))), per = dy / n;
      for (var i = 0; i < n; i++) {
        await this._send(tab, 'Input.dispatchMouseEvent', { type: 'mouseWheel', x: x, y: y, deltaX: 0, deltaY: Math.round(per), button: 'none', buttons: 0 });
        this.wheelLog++;
        await this.sleep(Math.round((26 + Math.floor(this.rnd() * 30)) * k));
      }
      await this.sleep(Math.round(190 * k));                       // fin de l'animation de defilement de Chrome
      var af = await this._ev(tab, PS.call('scrollInfo', [id]));
      var could = dy > 0 ? inf.top < inf.max - 1 : inf.top > 1;
      if (could && (!af || af.top === inf.top)) { this.wheelFallback++; return await this._ev(tab, PS.call('scrollBy', [id, dy])); }
      return { before: inf.top, after: af ? af.top : inf.top, max: af ? af.max : inf.max };
    } catch (e) { if (e && e.fatal) throw e; return null; }
  };
  P.key = async function (tab, k) {
    var d = KEYS[k] || { key: k, code: k, vk: 0 };
    await this._send(tab, 'Input.dispatchKeyEvent', { type: 'keyDown', key: d.key, code: d.code, windowsVirtualKeyCode: d.vk, nativeVirtualKeyCode: d.vk });
    await this._send(tab, 'Input.dispatchKeyEvent', { type: 'keyUp', key: d.key, code: d.code, windowsVirtualKeyCode: d.vk, nativeVirtualKeyCode: d.vk });
  };
  P.goto = async function (tab, url) { this.pos[tab] = null; try { await this._send(tab, 'Page.navigate', { url: url }); } catch (e) { if (e && e.fatal) throw e; } };
  P.reload = async function (tab) { this.pos[tab] = null; try { await this._send(tab, 'Page.reload', {}); } catch (e) { if (e && e.fatal) throw e; } };
  P.back = async function (tab) {
    this.pos[tab] = null;
    try {
      var h = await this._send(tab, 'Page.getNavigationHistory', {});
      if (h.currentIndex > 0) await this._send(tab, 'Page.navigateToHistoryEntry', { entryId: h.entries[h.currentIndex - 1].id });
    } catch (e) { if (e && e.fatal) throw e; }
  };
  P.url = async function (tab) { try { return await this.io.tabUrl(tab); } catch (e) { return ''; } };
  P.takeNewWindows = async function () { try { return await this.io.takeNewWindows(); } catch (e) { return []; } };
  P.readClipboard = async function () { try { return await this.io.readClipboard(); } catch (e) { return ''; } };
  return ChromeAdapter;
});
