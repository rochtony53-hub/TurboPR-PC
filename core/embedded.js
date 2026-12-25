/* TurboPR PC : navigateur INTEGRE (le vrai moteur Chromium d'Electron, dans la fenetre de TurboPR).
 *
 * Meme contrat que ChromeManager (core/cdp.js) : le robot (core/bot.js + core/chrome-adapter.js) ne sait pas lequel des deux il pilote.
 * Ici, deux vraies vues Chromium (WebContentsView) sont posees DANS la fenetre, sous l'onglet PR.SOCIAL / Instagram, et pilotees par
 * webContents.debugger (protocole DevTools) : de vrais evenements souris / clavier / molette, comme pour Chrome.
 *
 * Honnetete : c'est un Chromium qui se presente tel qu'il est (agent utilisateur d'Electron, rien n'est masque, aucun module « furtif »).
 * Cloudflare peut l'accepter ou non : la verification (case a cocher) se fait A LA MAIN dans la vue, la session est gardee (partitions persistantes).
 * Si Cloudflare refuse, Reglages > Navigateur permet de choisir Chrome / Edge / Brave.
 *
 * Discretion cote robot (identique a Chrome) : seulement Runtime.evaluate, Input.*, Page.navigate ; rien n'est injecte dans une page de verification Cloudflare.
 * Ce fichier s'execute dans le processus principal d'Electron ; l'objet « electron » est injecte (faux en test). */
'use strict';
const { EventEmitter } = require('events');
const PROBE_JS = require('./pagescript.js').probe;

const OFF = 100000;                                   // une vue non affichee est posee tres loin a droite : elle reste « visible » pour Chromium (aucun gel des minuteurs)
const KEYS = { pr: 'PR.SOCIAL', ig: 'Instagram' };

/** « Fenetre virtuelle » : le site est toujours dessine comme sur un ecran d'au moins VIRT_W × VIRT_H pixels (mise en page LARGE : menu a gauche, liste, panneau de la tache,
 *  pagination visibles), puis REDUIT (zoom du navigateur) pour tenir dans la case, grande ou petite : on voit le site entier, avec un curseur proportionnellement petit.
 *  Les coordonnees des clics du robot sont des pixels CSS : elles restent justes quand le zoom change (verifie sur un vrai Chromium). */
const VIRT_W = 1100, VIRT_H = 560, ZMIN = 0.3;
function fitZoom(w, h) {
  if (!isFinite(w) || !isFinite(h) || w <= 0 || h <= 0) return 1;
  let z = Math.min(1, w / VIRT_W, h / VIRT_H);
  if (z > 0.97) return 1;
  z = Math.max(ZMIN, z);
  return Math.round(z * 1000) / 1000;
}

class EmbeddedManager extends EventEmitter {
  /** opt : { electron: { WebContentsView, session }, getWindow(), prUrl, igUrl, prMatch, igMatch, parts: { pr, ig }, log, gate, version } */
  constructor(opt) {
    super();
    this.o = Object.assign({ prUrl: 'https://pr.social/tasks', igUrl: 'https://www.instagram.com/', prMatch: 'pr.social', igMatch: 'instagram.com',
      parts: { pr: 'persist:prsocial', ig: 'persist:instagram' }, log: () => {}, gate: null, getWindow: () => null, version: '' }, opt || {});
    this.views = { pr: null, ig: null }; this.dbg = { pr: false, ig: false }; this.active = 'pr'; this.rect = null; this.shown = false;
    this.capture = false; this.newWins = []; this.lastError = ''; this.created = false; this.zoomNow = { pr: 0, ig: 0 };
  }
  log(m) { try { this.o.log(m); } catch (e) { /* ignore */ } }
  _win() { const w = this.o.getWindow(); return w && !(w.isDestroyed && w.isDestroyed()) ? w : null; }
  _wc(k) { const v = this.views[k]; return v && v.webContents && !(v.webContents.isDestroyed && v.webContents.isDestroyed()) ? v.webContents : null; }

  async alive() { return !!this._win(); }
  isConnected() { return this.created && !!this._wc('pr') && !!this._wc('ig'); }

  /** Cree les deux vues (PR.SOCIAL, Instagram) dans la fenetre ; sans effet si elles existent deja. */
  async launch() {
    if (this.isConnected()) return { reused: true };
    const E = this.o.electron || {}, win = this._win();
    if (!win) throw new Error('La fenêtre de TurboPR n’est pas disponible');
    if (typeof E.WebContentsView !== 'function') throw new Error('Navigateur intégré indisponible : cette version d’Electron est trop ancienne');
    for (const k of ['pr', 'ig']) {
      if (this._wc(k)) continue;
      const part = this.o.parts[k];
      try {
        const ses = E.session && E.session.fromPartition ? E.session.fromPartition(part) : null;
        if (ses) {
          if (ses.setPermissionRequestHandler) ses.setPermissionRequestHandler((_w, _p, cb) => cb(false));        // camera, micro, notifications, localisation : refuses
          if (ses.setPermissionCheckHandler) ses.setPermissionCheckHandler(() => false);
          if (ses.on) ses.on('will-download', (e, item) => { try { e.preventDefault(); if (item && item.cancel) item.cancel(); } catch (x) { /* ignore */ } });
        }
      } catch (e) { /* ignore */ }
      const view = new E.WebContentsView({ webPreferences: { partition: part, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false } });
      this.views[k] = view; this.dbg[k] = false;
      win.contentView.addChildView(view);
      this._hook(k, view.webContents);
    }
    this.created = true;
    this._apply();
    for (const k of ['pr', 'ig']) this._load(k, k === 'pr' ? this.o.prUrl : this.o.igUrl);
    this.log('Navigateur intégré ouvert (PR.SOCIAL + Instagram)');
    return { reused: false };
  }

  _load(k, url) { const wc = this._wc(k); if (!wc) return; try { const p = wc.loadURL(url); if (p && p.catch) p.catch(() => { /* navigation annulee / hors ligne : la vue affiche l'erreur */ }); } catch (e) { /* ignore */ } }

  _hook(k, wc) {
    const st = () => this._state(k);
    ['did-start-loading', 'did-stop-loading', 'did-navigate', 'did-navigate-in-page', 'page-title-updated'].forEach(ev => { try { wc.on(ev, st); } catch (e) { /* ignore */ } });
    // le zoom peut etre remis a 100 % par une navigation (autre origine) : on le reapplique
    ['dom-ready', 'did-navigate', 'did-finish-load'].forEach(ev => { try { wc.on(ev, () => { this.zoomNow[k] = 0; this._zoom(k); }); } catch (e) { /* ignore */ } });
    // liens « nouvelle fenetre » (window.open / target=_blank) : refuses ; pendant une tache, l'adresse est donnee au robot, sinon elle s'ouvre dans la meme vue
    wc.setWindowOpenHandler(d => {
      const url = String((d && d.url) || '');
      if (this.capture) this.newWins.push(url);
      else if (/^https?:\/\//i.test(url)) setTimeout(() => this._load(k, url), 0);
      return { action: 'deny' };
    });
    wc.on('will-navigate', (e, url) => { if (!/^(https?:|about:blank)/i.test(String(url || ''))) { try { e.preventDefault(); } catch (x) { /* ignore */ } } });
    wc.on('render-process-gone', () => { this.dbg[k] = false; this.log(KEYS[k] + ' : la page a planté, rechargement'); setTimeout(() => { try { wc.reload(); } catch (e) { /* ignore */ } }, 500); });
    wc.on('destroyed', () => { this.dbg[k] = false; this.views[k] = null; this.created = false; this.emit('disconnected'); });
    if (wc.debugger && wc.debugger.on) wc.debugger.on('detach', () => { this.dbg[k] = false; });
  }

  _state(k) {
    const wc = this._wc(k); if (!wc) return;
    let back = false, fwd = false;
    try { const h = wc.navigationHistory; back = h ? !!h.canGoBack() : !!wc.canGoBack(); fwd = h ? !!h.canGoForward() : !!wc.canGoForward(); } catch (e) { /* ignore */ }
    let loading = false; try { loading = !!wc.isLoading(); } catch (e) { /* ignore */ }
    this.emit('state', { tab: k, url: wc.getURL(), title: wc.getTitle(), loading, canBack: back, canForward: fwd });
  }

  /** Branche le debogueur sur les deux vues (se refait tout seul si une vue le perd). */
  async attach() {
    if (!this.isConnected()) await this.launch();
    for (const k of ['pr', 'ig']) await this._dbgOn(k);
    return this.status();
  }
  async _dbgOn(k) {
    const wc = this._wc(k);
    if (!wc) throw new Error('Navigateur intégré fermé (connexion perdue)');
    if (this.dbg[k] && wc.debugger.isAttached()) return wc;
    try { wc.debugger.attach('1.3'); } catch (e) { if (!/already attached/i.test(e.message || '')) throw new Error('Impossible de piloter le navigateur intégré : ' + (e.message || e)); }
    this.dbg[k] = true;
    return wc;
  }

  // ------------------------------------------------------------ disposition (la fenetre dit ou est la scene)
  /** rect = { x, y, width, height } en pixels de la fenetre ; show = false : les vues sont posees hors de l'ecran (Reglages, Jeton, Journal... par-dessus). */
  layout(rect, show) {
    if (rect && isFinite(rect.width) && isFinite(rect.height)) this.rect = { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.max(40, Math.round(rect.width)), height: Math.max(40, Math.round(rect.height)) };
    this.shown = !!show;
    this._apply();
  }
  /** Zoom de la vue k pour que le site tienne en entier dans la case (voir fitZoom). */
  _zoom(k) {
    const wc = this._wc(k); if (!wc || !this.rect || typeof wc.setZoomFactor !== 'function') return;
    const z = fitZoom(this.rect.width, this.rect.height);
    if (this.zoomNow[k] === z) return;
    try { wc.setZoomFactor(z); this.zoomNow[k] = z; } catch (e) { /* ignore */ }
  }
  _apply() {
    const r = this.rect || { x: 0, y: 0, width: 800, height: 600 };
    for (const k of ['pr', 'ig']) {
      const v = this.views[k]; if (!v) continue;
      this._zoom(k);
      const on = this.shown && !!this.rect && k === this.active;
      try { v.setBounds(on ? r : { x: OFF, y: r.y, width: r.width, height: r.height }); } catch (e) { /* ignore */ }
    }
  }
  /** Affiche la vue demandee (l'autre reste vivante, hors ecran). Ne prend jamais le focus clavier a la fenetre. */
  async activate(k) { if (k !== 'pr' && k !== 'ig') return; this.active = k; this._apply(); this._state(k); }

  // ------------------------------------------------------------ contrat de ChromeManager
  setCapture(on) { this.capture = !!on; if (!on) this.newWins = []; }
  async takeNewWindows() { const out = this.newWins.filter(u => u && u !== 'about:blank'); this.newWins = []; return out; }

  /** Commande CDP sur la vue 'pr' ou 'ig'. Refusee (hors Target/Browser) si le jeton n'est pas actif. */
  async send(k, method, params, timeoutMs) {
    if (this.o.gate && !/^(Target\.|Browser\.)/.test(method)) { const g = this.o.gate(); if (g) throw new Error(g); }
    if (!this.isConnected()) throw new Error('Le navigateur n’est pas connecté');
    const wc = await this._dbgOn(k);
    let timer;
    const to = new Promise((_r, rej) => { timer = setTimeout(() => rej(new Error('CDP ' + method + ' : delai depasse')), timeoutMs || 20000); });
    try {
      return await Promise.race([wc.debugger.sendCommand(method, params || {}), to]);
    } catch (e) {
      if (/Debugger is not attached|not attached|Target closed|detached/i.test(e.message || '')) {
        this.dbg[k] = false;
        const w2 = await this._dbgOn(k);
        return await w2.debugger.sendCommand(method, params || {});
      }
      throw e;
    } finally { clearTimeout(timer); }
  }
  async probe(k) { const r = await this.send(k, 'Runtime.evaluate', { expression: PROBE_JS, returnByValue: true }); return r.result && r.result.value; }
  async tabUrl(k) { const wc = this._wc(k); return wc ? wc.getURL() : ''; }
  async screenshot(k) { throw new Error('Aperçu inutile : le navigateur est dans la fenêtre'); }

  /** Boutons du navigateur : precedent / suivant / recharger. */
  nav(k, action) {
    const wc = this._wc(k === 'ig' ? 'ig' : 'pr'); if (!wc) throw new Error('Le navigateur n’est pas ouvert');
    const h = wc.navigationHistory;
    if (action === 'back') { if (h ? h.canGoBack() : wc.canGoBack()) { if (h) h.goBack(); else wc.goBack(); } }
    else if (action === 'forward') { if (h ? h.canGoForward() : wc.canGoForward()) { if (h) h.goForward(); else wc.goForward(); } }
    else if (action === 'reload') wc.reload();
    else if (action === 'home') this._load(k === 'ig' ? 'ig' : 'pr', k === 'ig' ? this.o.igUrl : this.o.prUrl);
    else throw new Error('action inconnue');
    return true;
  }

  status() {
    const tab = k => { const wc = this._wc(k); return wc ? { url: wc.getURL(), title: wc.getTitle() } : null; };
    return { connected: this.isConnected(), browser: 'Chromium intégré' + (this.o.version ? ' ' + this.o.version : ''), port: 0, pr: tab('pr'), ig: tab('ig'), error: this.lastError, embedded: true, active: this.active, zoom: this.zoomNow.pr || 1 };
  }
  /** Le robot se detache (les vues restent ouvertes : c'est le navigateur de l'utilisateur). */
  disconnect() { for (const k of ['pr', 'ig']) { const wc = this._wc(k); this.dbg[k] = false; try { if (wc && wc.debugger.isAttached()) wc.debugger.detach(); } catch (e) { /* ignore */ } } this.newWins = []; }
  /** Ferme les vues (changement de navigateur, fermeture de l'appli). */
  async quitBrowser() { this.destroy(); }
  destroy() {
    const win = this._win();
    for (const k of ['pr', 'ig']) {
      const v = this.views[k]; this.views[k] = null; this.dbg[k] = false;
      if (!v) continue;
      try { if (win) win.contentView.removeChildView(v); } catch (e) { /* ignore */ }
      try { if (v.webContents && !v.webContents.isDestroyed()) { if (v.webContents.debugger.isAttached()) v.webContents.debugger.detach(); v.webContents.close(); } } catch (e) { /* ignore */ }
    }
    this.created = false; this.newWins = [];
  }
}

module.exports = { EmbeddedManager, OFF, fitZoom, VIRT_W, VIRT_H };
