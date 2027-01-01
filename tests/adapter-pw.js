/* Adapter Playwright : meme interface que l'adapter Electron (renderer/adapter-electron.js). Horloge virtuelle : les attentes du bot sont raccourcies (x CLOCK). */
'use strict';
const PS = require('../core/pagescript.js');

class PWAdapter {
  constructor(prPage, igPage, clock, ttPage) {
    this.pages = { pr: prPage, ig: igPage, tt: ttPage || igPage }; this.cur = 'pr'; this.scale = clock || 10; this.v = Date.now(); this.clicksLog = [];
  }
  now() { return this.v; }
  async sleep(ms) { this.v += ms; await new Promise(r => setTimeout(r, Math.max(1, ms / this.scale))); }
  async snap(tab) {
    const p = this.pages[tab];
    for (let i = 0; i < 4; i++) {
      try { await p.evaluate(PS.source); return await p.evaluate(PS.call('snap')); }
      catch (e) { await new Promise(r => setTimeout(r, 120)); }
    }
    const vp = p.viewportSize() || { width: 800, height: 600 };
    return { url: p.url(), title: '', w: vp.width, h: vp.height, items: [], scrollers: [{ id: 0, x: 0, y: 0, w: vp.width, h: vp.height, top: 0, max: 0, tag: 'document' }], dialogs: [] };
  }
  async show(tab) { this.cur = tab; await this.pages[tab].bringToFront(); }
  async click(tab, x, y) { const p = this.pages[tab]; this.clicksLog.push([tab, x, y]); await p.mouse.move(x, y); await p.mouse.click(x, y); }
  async clickSynth(tab, x, y) { this.clicksLog.push([tab, x, y, 'synth']); await this.pages[tab].evaluate(PS.call('clickSynth', [x, y])); }
  async scroll(tab, id, dy) { try { await this.pages[tab].evaluate(PS.source); return await this.pages[tab].evaluate(PS.call('scrollBy', [id, dy])); } catch (e) { return null; } }
  async key(tab, k) { await this.pages[tab].keyboard.press(k); }
  async goto(tab, url) { try { await this.pages[tab].goto(url, { waitUntil: 'domcontentloaded' }); } catch (e) { /* ignore */ } }
  async reload(tab) { try { await this.pages[tab].reload({ waitUntil: 'domcontentloaded' }); } catch (e) { /* ignore */ } }
  async back(tab) { try { await this.pages[tab].goBack({ waitUntil: 'domcontentloaded' }); } catch (e) { /* ignore */ } }
  async url(tab) { return this.pages[tab].url(); }
  async takeNewWindows() { try { return await this.pages.pr.evaluate(() => (window.__opened || []).splice(0)); } catch (e) { return []; } }
  async readClipboard() { return ''; }
}
module.exports = { PWAdapter };
