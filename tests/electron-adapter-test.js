/* Verifie renderer/adapter-electron.js (le code qui pilotera les <webview>) en le branchant sur de FAUX <webview> construits sur Playwright.
 * Ne teste pas Electron lui-meme (non installable ici), seulement la logique de l'adapter : appels JS, evenements souris, fenetres capturees, navigation. */
'use strict';
const { chromium } = require('playwright');
const { startMocks } = require('./mock/servers.js');
const ElectronAdapter = require('../renderer/adapter-electron.js');
const { Bot } = require('../core/bot.js');

class FakeWebview {
  constructor(page) { this.page = page; this.q = Promise.resolve(); this.events = []; }
  executeJavaScript(code) { return this.page.evaluate(code); }
  sendInputEvent(e) {
    this.events.push(e.type);
    const p = this.page;
    this.q = this.q.then(async () => {
      if (e.type === 'mouseMove') await p.mouse.move(e.x, e.y);
      else if (e.type === 'mouseDown') await p.mouse.down({ button: e.button || 'left', clickCount: e.clickCount || 1 });
      else if (e.type === 'mouseUp') await p.mouse.up({ button: e.button || 'left', clickCount: e.clickCount || 1 });
      else if (e.type === 'keyDown') await p.keyboard.down(e.keyCode);
      else if (e.type === 'keyUp') await p.keyboard.up(e.keyCode);
    }).catch(() => {});
  }
  async loadURL(u) { await this.page.goto(u, { waitUntil: 'domcontentloaded' }); }
  reload() { this.page.reload().catch(() => {}); }
  canGoBack() { return true; }
  goBack() { this.page.goBack().catch(() => {}); }
  getURL() { return this.page.url(); }
  focus() {}
  get clientWidth() { return this.page.viewportSize().width; }
  get clientHeight() { return this.page.viewportSize().height; }
}

(async () => {
  let ok = 0, ko = 0; const ck = (n, c) => { if (c) ok++; else { ko++; console.log('  ✗ ECHEC : ' + n); } };
  const browser = await chromium.launch();
  for (const view of [{ width: 900, height: 600 }, { width: 1366, height: 768 }]) {
    const m = await startMocks({});
    const ctx = await browser.newContext({ viewport: view });
    await ctx.addInitScript(() => { window.__opened = []; window.open = function (u) { window.__opened.push(String(u)); return null; }; });
    const pr = await ctx.newPage(), ig = await ctx.newPage(); await ig.setViewportSize({ width: 1000, height: 700 });
    await pr.goto(m.prUrl, { waitUntil: 'domcontentloaded' });
    const views = { pr: new FakeWebview(pr), ig: new FakeWebview(ig) };
    let cb = null;   // faux pont « open-url » : alimente par les window.open interceptes
    const bridge = { onOpenUrl: f => { cb = f; }, readClipboard: async () => '' };
    const poll = setInterval(async () => { try { (await pr.evaluate(() => window.__opened.splice(0))).forEach(u => cb && cb(u)); } catch (e) { /* page en navigation */ } }, 60);
    const shown = [];
    const adapter = new ElectronAdapter(views, { show: t => shown.push(t) }, bridge);
    const bot = new Bot(adapter, { prUrl: m.prUrl, prHost: m.prHost, igHost: m.igHost, speed: 0.25, rnd: () => 0.5, maxTasks: 2, like: true });
    const guard = setTimeout(() => bot.stop('délai dépassé'), 150000);
    await bot.run(); clearTimeout(guard); clearInterval(poll);
    const tag = view.width + '×' + view.height;
    console.log(`■ Adapter Electron (faux webview) ${tag} → faites=${bot.stats.done} erreurs=${bot.stats.errors}`);
    ck(tag + ' : 2 tâches faites', bot.stats.done === 2);
    ck(tag + ' : vrais évènements souris (mouseDown/mouseUp) envoyés', views.pr.events.includes('mouseDown') && views.pr.events.includes('mouseUp') && views.ig.events.includes('mouseDown'));
    ck(tag + ' : bascule PR ⇄ Instagram demandée à l’interface', shown.includes('ig') && shown.includes('pr'));
    ck(tag + ' : aucun interdit', m.count('BROKEN-LINK-CLICKED') === 0 && m.count('HEADER-SUIVRE-CLICKED') === 0 && m.count('SUGGESTION-SUIVRE-CLICKED') === 0 && m.count('VERIFY-WITHOUT-ACTION') === 0);
    await ctx.close(); m.close();
  }
  await browser.close();
  console.log(`Adapter Electron : ${ok} vérifications, ${ko} échec(s)`);
  process.exit(ko ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
