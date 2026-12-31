/* Faux module « electron » pour tester le navigateur INTEGRE sans Electron : chaque WebContentsView est portee par une page d'un VRAI Chromium (Playwright).
 * Utilise par tests/embedded-test.js et tests/main-ipc-test.js. Seuls les appels documentes d'Electron sont imites (WebContentsView, contentView.addChildView, setBounds,
 * webContents.debugger.attach / sendCommand, setWindowOpenHandler, session.fromPartition). */
'use strict';
const { OFF } = require('../core/embedded.js');

/** legacy = true : imite Electron 22 (Windows 7/8) : WebContentsView est une coquille vide, pas de win.contentView ; on utilise BrowserView + win.addBrowserView. */
function makeElectron(browser, legacy) {
  const log = { views: [], perms: 0, parts: [], attached: 0, ses: {} };
  class FakeWC {
    constructor(pageP) {
      this.zoom = 1; this.zooms = []; this.view = null; this.pageP = pageP; this.page = null; this.ctx = null; this.h = {}; this.destroyed = false; this.att = false; this.sess = null; this.title = ''; this.hist = 0; this.loading = false; this.openHandler = null;
      this.debugger = {
        attach: v => { if (this.att) throw new Error('Another debugger is already attached to this WebContents'); if (v !== '1.3') throw new Error('bad version'); this.att = true; log.attached++; },
        detach: () => { this.att = false; this.sess = null; },
        isAttached: () => this.att, on: () => {},
        sendCommand: async (m, p) => { if (!this.att) throw new Error('Debugger is not attached to the target'); const pg = await this.pageP; if (!this.sess) this.sess = await this.ctx.newCDPSession(pg); return this.sess.send(m, p || {}); }
      };
      this.navigationHistory = { canGoBack: () => this.hist > 1, canGoForward: () => false, goBack: () => { this.pageP.then(p => p.goBack()).catch(() => {}); }, goForward: () => {} };
      pageP.then(page => {
        this.page = page;
        page.on('framenavigated', f => { if (f === page.mainFrame()) { this.hist++; page.title().then(t => { this.title = t; this.emit('page-title-updated'); }).catch(() => {}); this.emit('did-navigate'); } });
        page.on('popup', async p => {
          if (!this.openHandler) return;
          let url = 'about:blank'; try { await p.waitForURL(u => u.toString() !== 'about:blank', { timeout: 3000 }); url = p.url(); } catch (e) { /* reste about:blank */ }
          this.openHandler({ url }); try { await p.close(); } catch (e) { /* ignore */ }
        });
      });
    }
    setZoomFactor(z) { this.zoom = z; this.zooms.push(z); if (this.view) this.view._viewport(); }      // comme Electron : le viewport CSS = taille de la vue / zoom
    on(e, f) { (this.h[e] = this.h[e] || []).push(f); }
    emit(e, ...a) { (this.h[e] || []).forEach(f => f({ preventDefault() {} }, ...a)); }
    setWindowOpenHandler(f) { this.openHandler = f; }
    loadURL(u) { this.loading = true; return this.pageP.then(p => p.goto(u)).finally(() => { this.loading = false; }); }
    getURL() { return this.page ? this.page.url() : 'about:blank'; } getTitle() { return this.title; } isLoading() { return this.loading; }
    isDestroyed() { return this.destroyed; } reload() { this.pageP.then(p => p.reload()).catch(() => {}); }
    close() { this.destroyed = true; this.emit('destroyed'); this.pageP.then(p => p.close()).catch(() => {}); }
  }
  class WebContentsView {
    constructor(o) {
      this.opts = o; log.views.push(this); log.parts.push(o.webPreferences.partition); this.bounds = null;
      this.ready = browser.newContext({ viewport: { width: 800, height: 600 } }).then(async ctx => { this.ctx = ctx; this.webContents.ctx = ctx; this.page = await ctx.newPage(); return this.page; });
      this.webContents = new FakeWC(this.ready); this.webContents.view = this;
    }
    _viewport() { const b = this.bounds, z = this.webContents.zoom || 1; if (b && b.x < OFF / 2 && this.page) this.page.setViewportSize({ width: Math.max(50, Math.round(b.width / z)), height: Math.max(50, Math.round(b.height / z)) }).catch(() => {}); }
    setBounds(b) { this.bounds = b; this._viewport(); }
  }
  const win = { children: [], isDestroyed: () => false, contentView: { addChildView(v) { win.children.push(v); }, removeChildView(v) { win.children = win.children.filter(x => x !== v); } } };
  const makeSession = () => ({ fromPartition: p => log.ses[p] || (log.ses[p] = { calls: [], cookieList: [], webRequest: { onBeforeRequest(_f, cb) { log.ses[p].wr = cb; } }, setPermissionRequestHandler(f) { log.perms++; this.perm = f; }, setPermissionCheckHandler() {}, on() {}, p,
    async clearCache() { this.calls.push(['cache']); }, async clearStorageData(o) { this.calls.push(['storage', o ? o.origin || '?' : 'all']); },
    cookies: { get: async () => log.ses[p].cookieList, remove: async (u, n) => { log.ses[p].calls.push(['cookie', u, n]); } } }) });
  const session = makeSession();
  if (legacy) {
    class BrowserView extends WebContentsView {}
    class WebContentsViewStub {}                      // Electron 22 : la classe existe mais ne fonctionne pas
    const lwin = { children: [], isDestroyed: () => false, addBrowserView(v) { lwin.children.push(v); }, removeBrowserView(v) { lwin.children = lwin.children.filter(x => x !== v); } };
    return { E: { WebContentsView: WebContentsViewStub, BrowserView, session }, win: lwin, log };
  }
  return { E: { WebContentsView, session }, win, log };
}

module.exports = { makeElectron };
