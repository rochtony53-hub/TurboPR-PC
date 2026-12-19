/* Adapter Electron : pilote deux <webview> (PR.SOCIAL / Instagram). Meme interface que tests/adapter-pw.js.
 * Les clics sont de VRAIS evenements de souris (webview.sendInputEvent), pas de simples .click() JavaScript. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../core/pagescript.js'));
  else root.ElectronAdapter = factory(root.PRPageScript);
})(typeof self !== 'undefined' ? self : this, function (PS) {
  'use strict';
  /** views = { pr: <webview>, ig: <webview> } ; ui = { show(tab) } ; bridge = window.prbot */
  function ElectronAdapter(views, ui, bridge) {
    this.v = views; this.ui = ui; this.bridge = bridge; this.queue = [];
    var self = this;
    if (bridge && bridge.onOpenUrl) bridge.onOpenUrl(function (u) { self.queue.push(u); });
  }
  var P = ElectronAdapter.prototype;
  P.now = function () { return Date.now(); };
  P.sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  P.exec = function (tab, code) { return this.v[tab].executeJavaScript(code, false); };
  P.snap = async function (tab) {
    var wv = this.v[tab];
    try { await this.exec(tab, PS.source); return await this.exec(tab, PS.call('snap')); }
    catch (e) {
      var u = ''; try { u = wv.getURL(); } catch (x) { /* ignore */ }
      return { url: u, title: '', w: wv.clientWidth || 800, h: wv.clientHeight || 600, items: [], dialogs: [],
        scrollers: [{ id: 0, x: 0, y: 0, w: wv.clientWidth || 800, h: wv.clientHeight || 600, top: 0, max: 0, tag: 'document' }] };
    }
  };
  P.show = async function (tab) { if (this.ui && this.ui.show) this.ui.show(tab); await this.sleep(60); };
  P.click = async function (tab, x, y) {
    var wv = this.v[tab];
    try { wv.focus(); } catch (e) { /* ignore */ }
    wv.sendInputEvent({ type: 'mouseMove', x: x, y: y });
    await this.sleep(35 + Math.floor(Math.random() * 40));
    wv.sendInputEvent({ type: 'mouseDown', x: x, y: y, button: 'left', clickCount: 1 });
    await this.sleep(40 + Math.floor(Math.random() * 50));
    wv.sendInputEvent({ type: 'mouseUp', x: x, y: y, button: 'left', clickCount: 1 });
  };
  P.clickSynth = async function (tab, x, y) { try { await this.exec(tab, PS.source); await this.exec(tab, PS.call('clickSynth', [x, y])); } catch (e) { /* ignore */ } };
  P.scroll = async function (tab, id, dy) { try { await this.exec(tab, PS.source); return await this.exec(tab, PS.call('scrollBy', [id, dy])); } catch (e) { return null; } };
  P.key = async function (tab, k) {
    var wv = this.v[tab];
    try { wv.focus(); } catch (e) { /* ignore */ }
    wv.sendInputEvent({ type: 'keyDown', keyCode: k });
    wv.sendInputEvent({ type: 'keyUp', keyCode: k });
  };
  P.goto = async function (tab, url) { try { await this.v[tab].loadURL(url); } catch (e) { /* ERR_ABORTED : navigation remplacee, sans gravite */ } };
  P.reload = async function (tab) { try { this.v[tab].reload(); } catch (e) { /* ignore */ } };
  P.back = async function (tab) { try { if (this.v[tab].canGoBack()) this.v[tab].goBack(); } catch (e) { /* ignore */ } };
  P.url = async function (tab) { try { return this.v[tab].getURL(); } catch (e) { return ''; } };
  P.takeNewWindows = async function () { var q = this.queue; this.queue = []; return q; };
  P.readClipboard = async function () { return this.bridge && this.bridge.readClipboard ? this.bridge.readClipboard() : ''; };
  return ElectronAdapter;
});
