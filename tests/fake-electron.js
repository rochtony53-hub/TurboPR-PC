/* Faux module « electron » pour tester le navigateur INTEGRE sans Electron : chaque WebContentsView est portee par une page d'un VRAI Chromium (Playwright).
 * Utilise par tests/embedded-test.js et tests/main-ipc-test.js. Seuls les appels documentes d'Electron sont imites (WebContentsView, contentView.addChildView, setBounds,
 * webContents.debugger.attach / sendCommand, setWindowOpenHandler, session.fromPartition). */
'use strict';
const { OFF } = require('../core/embedded.js');

function makeElectron(browser) {
  const log = { views: [], perms: 0, parts: [], attached: 0 };
  class FakeWC {
    constructor(pageP) {
      this.pageP = pageP; this.page = null; this.ctx = null; this.h = {}; this.destroyed = false; this.att = false; this.sess = null; this.title = ''; this.hist = 0; this.loading = false; this.openHandler = null;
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
      this.webContents = new FakeWC(this.ready);
    }
    setBounds(b) { this.bounds = b; if (b.x < OFF / 2 && this.page) this.page.setViewportSize({ width: b.width, height: b.height }).catch(() => {}); }
  }
  const win = { children: [], isDestroyed: () => false, contentView: { addChildView(v) { win.children.push(v); }, removeChildView(v) { win.children = win.children.filter(x => x !== v); } } };
  const session = { fromPartition: p => ({ setPermissionRequestHandler(f) { log.perms++; this.perm = f; }, setPermissionCheckHandler() {}, on() {}, p }) };
  return { E: { WebContentsView, session }, win, log };
}

module.exports = { makeElectron };
