/* PR Bot PC : adapter « vrai navigateur » (Chrome / Edge / Brave) pilote par le protocole de debogage (CDP, via playwright-core).
 * Meme interface que les anciens adapters (snap, click, scroll, goto...). Les clics sont de VRAIS evenements de souris du navigateur,
 * precedes d'un deplacement progressif, et un curseur visible (core/cursor.js) glisse jusqu'au point touche, comme dans l'APK. */
'use strict';
const PS = require('./pagescript.js');
const CUR = require('./cursor.js');

const sleepReal = ms => new Promise(r => setTimeout(r, ms));

class CdpAdapter {
  /**
   * @param {object} context  contexte Playwright du navigateur
   * @param {{pr: object, ig: object}} pages  onglets PR.SOCIAL et Instagram
   * @param {object} opt  { prHost, rnd, cursor (defaut true), readClipboard: async () => string, log: fn }
   */
  constructor(context, pages, opt) {
    this.ctx = context; this.pages = pages; this.o = Object.assign({ prHost: 'pr.social', rnd: Math.random, cursor: true, log: () => {} }, opt || {});
    if (typeof this.o.rnd !== 'function') this.o.rnd = Math.random;      // « rnd: undefined » (appli reelle) ne doit pas masquer la valeur par defaut
    this.cur = 'pr'; this.queue = []; this.clicksLog = [];
    this._onPage = page => this._stray(page);
    context.on('page', this._onPage);
  }
  /** A appeler une fois apres la construction : window.open de PR.SOCIAL ne cree plus d'onglet (adresse notee). */
  async prepare() {
    const code = openCatcher(this.o.prHost);
    try { await this.ctx.addInitScript(code); } catch (e) { /* ignore */ }
    try { await this.pages.pr.evaluate(code); } catch (e) { /* ignore */ }
    return this;
  }
  dispose() { try { this.ctx.off('page', this._onPage); } catch (e) { /* ignore */ } }

  /** Nouvel onglet ouvert par PR.SOCIAL (lien target=_blank) : son adresse est notee pour le robot et l'onglet est referme. */
  async _stray(page) {
    if (page === this.pages.pr || page === this.pages.ig) return;
    try {
      let opener = null;
      try { opener = await page.opener(); } catch (e) { /* ignore */ }
      if (opener !== this.pages.pr) return;
      let u = page.url();
      for (let i = 0; i < 20 && (!u || u === 'about:blank'); i++) { await sleepReal(150); u = page.url(); }
      if (u && u !== 'about:blank') this.queue.push(u);
      await page.close({ runBeforeUnload: false });
      this.o.log('Nouvel onglet intercepté : ' + u);
    } catch (e) { /* ignore */ }
  }

  now() { return Date.now(); }
  sleep(ms) { return sleepReal(ms); }

  async snap(tab) {
    const p = this.pages[tab];
    for (let i = 0; i < 4; i++) {
      try { await p.evaluate(PS.source); return await p.evaluate(PS.call('snap')); }
      catch (e) { await sleepReal(150); }
    }
    let vp = null; try { vp = p.viewportSize(); } catch (e) { /* ignore */ }
    if (!vp) { try { vp = await p.evaluate(() => ({ width: innerWidth, height: innerHeight })); } catch (e) { vp = { width: 800, height: 600 }; } }
    return { url: p.url(), title: '', w: vp.width, h: vp.height, items: [], scrollers: [{ id: 0, x: 0, y: 0, w: vp.width, h: vp.height, top: 0, max: 0, tag: 'document' }], dialogs: [] };
  }
  async show(tab) { this.cur = tab; try { await this.pages[tab].bringToFront(); } catch (e) { /* ignore */ } await sleepReal(80); }

  async _cursor(p, fn, args) {
    if (!this.o.cursor) return;
    try { await p.evaluate(CUR.source); await p.evaluate(CUR.call(fn, args)); } catch (e) { /* page en navigation : sans gravite */ }
  }
  async click(tab, x, y) {
    const p = this.pages[tab], rnd = this.o.rnd;
    this.clicksLog.push([tab, x, y]);
    const t0 = Date.now(), glide = 230 + Math.floor(rnd() * 120);
    await this._cursor(p, 'move', [x, y, glide]);
    await p.mouse.move(x, y, { steps: 7 + Math.floor(rnd() * 8) });
    const left = glide + 40 - (Date.now() - t0);
    if (left > 0) await sleepReal(left);                 // le curseur visible est arrive avant l'appui
    await sleepReal(30 + Math.floor(rnd() * 40));
    await p.mouse.down({ button: 'left', clickCount: 1 });
    await this._cursor(p, 'pulse');
    await sleepReal(40 + Math.floor(rnd() * 50));
    await p.mouse.up({ button: 'left', clickCount: 1 });
  }
  async clickSynth(tab, x, y) {
    this.clicksLog.push([tab, x, y, 'synth']);
    const p = this.pages[tab];
    await this._cursor(p, 'move', [x, y, 200]);
    try { await p.evaluate(PS.source); await p.evaluate(PS.call('clickSynth', [x, y])); } catch (e) { /* ignore */ }
    await this._cursor(p, 'pulse');
  }
  async scroll(tab, id, dy) { try { await this.pages[tab].evaluate(PS.source); return await this.pages[tab].evaluate(PS.call('scrollBy', [id, dy])); } catch (e) { return null; } }
  async key(tab, k) { try { await this.pages[tab].keyboard.press(k); } catch (e) { /* ignore */ } }
  async goto(tab, url) { try { await this.pages[tab].goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }); } catch (e) { /* navigation remplacee / lente : le robot relit la page */ } }
  async reload(tab) { try { await this.pages[tab].reload({ waitUntil: 'domcontentloaded', timeout: 30000 }); } catch (e) { /* ignore */ } }
  async back(tab) { try { await this.pages[tab].goBack({ waitUntil: 'domcontentloaded', timeout: 30000 }); } catch (e) { /* ignore */ } }
  async url(tab) { try { return this.pages[tab].url(); } catch (e) { return ''; } }
  async takeNewWindows() {
    const out = this.queue.splice(0);
    try { const more = await this.pages.pr.evaluate(() => (window.__opened || []).splice(0)); for (const u of more) out.push(u); } catch (e) { /* ignore */ }
    return out;
  }
  async readClipboard() { try { return this.o.readClipboard ? await this.o.readClipboard() : ''; } catch (e) { return ''; } }
}

/** Script injecte dans PR.SOCIAL : window.open ne cree pas d'onglet, l'adresse est notee (le robot la lit puis la charge dans l'onglet Instagram). */
function openCatcher(prHost) {
  return '(function(){try{if(location.host.indexOf(' + JSON.stringify(prHost) + ')<0&&location.hostname.indexOf(' + JSON.stringify(String(prHost).split(':')[0]) + ')<0)return;' +
    'window.__opened=window.__opened||[];window.open=function(u){window.__opened.push(String(u));return null;};}catch(e){}})();';
}

module.exports = { CdpAdapter, openCatcher };
