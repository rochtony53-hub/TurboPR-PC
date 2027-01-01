/* PR Bot PC : pilotage du VRAI Chrome / Edge par le protocole DevTools (CDP), sans aucune dependance.
 *
 * Pourquoi : Cloudflare bloque la connexion a PR.SOCIAL dans un <webview> Electron. Ici le site s'ouvre dans le vrai
 * Chrome (ou Edge) de l'utilisateur, avec un profil dedie : la connexion et la verification Cloudflare se font a la main,
 * une seule fois, puis le bot « s'attache » a ces onglets.
 *
 * Discretion : Chrome est lance SANS --enable-automation (navigator.webdriver reste faux) ; le bot n'utilise ni
 * Runtime.enable ni Page.enable (seulement Runtime.evaluate, Input.*, Page.navigate), et il n'attache RIEN a une page
 * de verification Cloudflare. Le port de debogage n'ecoute que sur 127.0.0.1.
 *
 * Ce fichier s'execute dans le processus principal d'Electron (ou dans Node pour les tests). */
'use strict';
const http = require('http');
const net = require('net');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const cp = require('child_process');
const { EventEmitter } = require('events');
const NAMES = { pr: 'PR.SOCIAL', ig: 'Instagram', tt: 'TikTok' };
const DS = require('./datasaver.js');

// ------------------------------------------------------------------ WebSocket client minimal (RFC 6455)
class WS extends EventEmitter {
  constructor(socket) {
    super(); this.s = socket; this.buf = Buffer.alloc(0); this.frag = null; this.closed = false;
    socket.on('data', d => { this.buf = Buffer.concat([this.buf, d]); this._parse(); });
    socket.on('close', () => this._end());
    socket.on('error', e => { this.emit('error', e); this._end(); });
  }
  static connect(url, timeoutMs) {
    return new Promise((resolve, reject) => {
      const u = new URL(url); const key = crypto.randomBytes(16).toString('base64');
      const req = http.request({ host: u.hostname, port: u.port || 80, path: u.pathname + u.search, timeout: timeoutMs || 8000, headers: {
        Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Key': key, 'Sec-WebSocket-Version': '13', Host: u.host } });
      req.on('upgrade', (res, socket, head) => {
        const want = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
        if (res.headers['sec-websocket-accept'] !== want) { socket.destroy(); return reject(new Error('WebSocket : reponse invalide')); }
        const ws = new WS(socket); if (head && head.length) { ws.buf = Buffer.concat([ws.buf, head]); ws._parse(); } resolve(ws);
      });
      req.on('response', res => { res.resume(); reject(new Error('WebSocket refuse (HTTP ' + res.statusCode + ')')); });
      req.on('timeout', () => { req.destroy(new Error('delai depasse')); });
      req.on('error', reject); req.end();
    });
  }
  _parse() {
    for (;;) {
      const b = this.buf; if (b.length < 2) return;
      const fin = (b[0] & 0x80) !== 0, op = b[0] & 0x0f, masked = (b[1] & 0x80) !== 0; let len = b[1] & 0x7f, p = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); p = 4; }
      else if (len === 127) { if (b.length < 10) return; len = b.readUInt32BE(2) * 4294967296 + b.readUInt32BE(6); p = 10; }
      let mask = null; if (masked) { if (b.length < p + 4) return; mask = b.slice(p, p + 4); p += 4; }
      if (b.length < p + len) return;
      let data = b.slice(p, p + len); this.buf = b.slice(p + len);
      if (mask) { data = Buffer.from(data); for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3]; }
      if (op === 8) { try { this.s.end(); } catch (e) { /* ignore */ } this._end(); return; }
      if (op === 9) { this._frame(10, data); continue; }
      if (op === 10) continue;
      if (op === 0 || op === 1 || op === 2) {
        if (op !== 0) this.frag = { op, parts: [] };
        if (!this.frag) continue;
        this.frag.parts.push(data);
        if (fin) { const all = Buffer.concat(this.frag.parts); const o = this.frag.op; this.frag = null; if (o === 1) this.emit('message', all.toString('utf8')); }
      }
    }
  }
  _frame(op, data) {
    if (this.closed) return;
    const mask = crypto.randomBytes(4); const n = data.length; let head;
    if (n < 126) head = Buffer.from([0x80 | op, 0x80 | n]);
    else if (n < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | op; head[1] = 0x80 | 126; head.writeUInt16BE(n, 2); }
    else { head = Buffer.alloc(10); head[0] = 0x80 | op; head[1] = 0x80 | 127; head.writeUInt32BE(Math.floor(n / 4294967296), 2); head.writeUInt32BE(n >>> 0, 6); }
    const body = Buffer.from(data); for (let i = 0; i < body.length; i++) body[i] ^= mask[i & 3];
    this.s.write(Buffer.concat([head, mask, body]));
  }
  send(text) { this._frame(1, Buffer.from(text, 'utf8')); }
  close() { try { this._frame(8, Buffer.alloc(0)); } catch (e) { /* ignore */ } try { this.s.end(); } catch (e) { /* ignore */ } setTimeout(() => { try { this.s.destroy(); } catch (e) { /* ignore */ } }, 300); }
  _end() { if (this.closed) return; this.closed = true; this.emit('close'); }
}

// ------------------------------------------------------------------ client CDP
class CdpClient extends EventEmitter {
  constructor(ws) {
    super(); this.ws = ws; this.id = 0; this.pending = new Map(); this.closed = false;
    ws.on('message', t => this._onMsg(t));
    ws.on('close', () => this._onClose());
    ws.on('error', () => { /* ferme juste apres */ });
  }
  static async connect(wsUrl) { return new CdpClient(await WS.connect(wsUrl)); }
  _onMsg(t) {
    let m; try { m = JSON.parse(t); } catch (e) { return; }
    if (m.id) {
      const p = this.pending.get(m.id); if (!p) return; this.pending.delete(m.id); clearTimeout(p.timer);
      if (m.error) { const e = new Error('CDP ' + p.method + ' : ' + (m.error.message || 'erreur') + (m.error.data ? ' (' + m.error.data + ')' : '')); e.code = m.error.code; p.reject(e); }
      else p.resolve(m.result || {});
    } else if (m.method) this.emit('event', { method: m.method, params: m.params || {}, sessionId: m.sessionId || '' });
  }
  _onClose() {
    if (this.closed) return; this.closed = true;
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new Error('Chrome est ferme (connexion perdue)')); }
    this.pending.clear(); this.emit('close');
  }
  send(method, params, sessionId, timeoutMs) {
    return new Promise((resolve, reject) => {
      if (this.closed) return reject(new Error('Chrome est ferme (connexion perdue)'));
      const id = ++this.id; const msg = { id, method, params: params || {} }; if (sessionId) msg.sessionId = sessionId;
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('CDP ' + method + ' : delai depasse')); }, timeoutMs || 20000);
      this.pending.set(id, { resolve, reject, timer, method });
      try { this.ws.send(JSON.stringify(msg)); } catch (e) { clearTimeout(timer); this.pending.delete(id); reject(e); }
    });
  }
  close() { this.closed = true; try { this.ws.close(); } catch (e) { /* ignore */ } }
}

// ------------------------------------------------------------------ outils HTTP
function getJson(port, p, timeoutMs) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: p, timeout: timeoutMs || 2500, headers: { Host: '127.0.0.1:' + port } }, res => {
      let b = ''; res.on('data', c => b += c); res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(new Error('reponse illisible')); } });
    });
    req.on('timeout', () => req.destroy(new Error('delai depasse'))); req.on('error', reject);
  });
}
function portFree(port) {
  return new Promise(resolve => { const s = net.createServer(); s.once('error', () => resolve(false)); s.once('listening', () => s.close(() => resolve(true))); s.listen(port, '127.0.0.1'); });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ------------------------------------------------------------------ recherche du navigateur
/** Chrome d'abord, puis Edge, Brave, Chromium. env/platform/exists sont injectables pour les tests. */
function findBrowser(opt) {
  opt = opt || {}; const env = opt.env || process.env, platform = opt.platform || process.platform, exists = opt.exists || (p => { try { return fs.statSync(p).isFile(); } catch (e) { return false; } });
  if (opt.custom && exists(opt.custom)) return { path: opt.custom, name: 'Navigateur choisi' };
  if (env.PRBOT_BROWSER && exists(env.PRBOT_BROWSER)) return { path: env.PRBOT_BROWSER, name: 'Navigateur (PRBOT_BROWSER)' };
  const c = [];
  if (platform === 'win32') {
    const pf = env['ProgramFiles'] || 'C:\\Program Files', pf86 = env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', la = env['LocalAppData'] || '';
    c.push(['Google Chrome', pf + '\\Google\\Chrome\\Application\\chrome.exe'], ['Google Chrome', pf86 + '\\Google\\Chrome\\Application\\chrome.exe'],
      ['Google Chrome', la + '\\Google\\Chrome\\Application\\chrome.exe'], ['Microsoft Edge', pf86 + '\\Microsoft\\Edge\\Application\\msedge.exe'],
      ['Microsoft Edge', pf + '\\Microsoft\\Edge\\Application\\msedge.exe'], ['Brave', pf + '\\BraveSoftware\\Brave-Browser\\Application\\brave.exe'],
      ['Brave', la + '\\BraveSoftware\\Brave-Browser\\Application\\brave.exe']);
  } else if (platform === 'darwin') {
    c.push(['Google Chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'], ['Microsoft Edge', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'],
      ['Brave', '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser']);
  } else {
    ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/microsoft-edge', '/usr/bin/brave-browser', '/usr/bin/chromium', '/usr/bin/chromium-browser'].forEach(p => c.push([path.basename(p), p]));
  }
  if (opt.prefer) {                                   // choix explicite : « chrome », « edge » ou « brave » (jamais un autre en repli)
    const want = { chrome: /chrome/i, edge: /edge/i, brave: /brave/i }[opt.prefer];
    for (const [name, p] of c) if (want && want.test(name) && p && exists(p)) return { path: p, name };
    return null;
  }
  for (const [name, p] of c) if (p && exists(p)) return { path: p, name };
  return null;
}

/** Textes de la page lus SANS rien injecter : sert a reconnaitre une verification Cloudflare avant de toucher a la page. */
const PROBE_JS = require('./pagescript.js').probe;

// ------------------------------------------------------------------ gestionnaire du navigateur
class ChromeManager extends EventEmitter {
  /** opt : { port, profileDir, exe, prUrl, igUrl, prMatch, igMatch, log, extraArgs, spawn, gate, singleUrl } ; gate() renvoie un message d'erreur si la licence n'est pas active */
  constructor(opt) {
    super();
    this.o = Object.assign({ port: 9223, prUrl: 'https://pr.social/tasks', igUrl: 'https://www.instagram.com/', ttUrl: 'https://www.tiktok.com/', prMatch: 'pr.social', igMatch: 'instagram.com', ttMatch: 'tiktok.com', extraArgs: [], log: () => {}, spawn: cp.spawn, gate: null, singleUrl: false }, opt || {});
    this.client = null; this.tabs = { pr: null, ig: null, tt: null }; this.capture = false; this.newWins = []; this.known = new Map(); this.gone = new Set(); this.proc = null; this.lastError = '';
  }
  log(m) { try { this.o.log(m); } catch (e) { /* ignore */ } }

  /** Un Chrome ecoute-t-il deja sur notre port ? */
  async alive() { try { const v = await getJson(this.o.port, '/json/version', 1500); return !!v.webSocketDebuggerUrl; } catch (e) { return false; } }

  /** Lance Chrome (profil dedie) avec PR.SOCIAL et Instagram ; sans effet si deja lance. */
  async launch() {
    if (await this.alive()) { this.log('Chrome deja ouvert sur le port ' + this.o.port); return { reused: true }; }
    if (!(await portFree(this.o.port))) throw new Error('Le port ' + this.o.port + ' est occupe par un autre programme (changez-le dans Réglages › Navigateur)');
    const exe = this.o.exe || (findBrowser({ custom: this.o.custom, prefer: this.o.prefer }) || {}).path;
    if (!exe) throw new Error(this.o.prefer ? 'Ce navigateur est introuvable sur cet ordinateur : choisissez-en un autre dans Réglages › Navigateur' : 'Chrome / Edge introuvable : installez Google Chrome ou indiquez son chemin dans Réglages › Navigateur');
    fs.mkdirSync(this.o.profileDir, { recursive: true });
    const args = ['--remote-debugging-port=' + this.o.port, '--remote-debugging-address=127.0.0.1', '--user-data-dir=' + this.o.profileDir,
      '--no-first-run', '--no-default-browser-check', '--disable-features=CalculateNativeWinOcclusion,Translate',
      '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling']
      .concat(this.o.extraArgs || []).concat(this.o.singleUrl ? [this.o.prUrl] : [this.o.prUrl, this.o.igUrl]);   // singleUrl : mode « headless » (un seul onglet au lancement)
    this.log('Lancement : ' + path.basename(exe) + ' (profil ' + this.o.profileDir + ')');
    this.proc = this.o.spawn(exe, args, { detached: true, stdio: 'ignore' });
    if (this.proc.unref) this.proc.unref();
    let early = ''; if (this.proc.on) this.proc.on('error', e => { early = e.message; });
    for (let i = 0; i < 60; i++) { await sleep(250); if (early) throw new Error('Impossible de lancer le navigateur : ' + early); if (await this.alive()) return { reused: false, exe }; }
    throw new Error('Le navigateur ne répond pas sur le port ' + this.o.port + ' (fermez toutes ses fenêtres puis réessayez)');
  }

  isConnected() { return !!this.client && !this.client.closed; }

  /** Se connecte au navigateur et retrouve les onglets PR.SOCIAL et Instagram (les cree s'ils manquent). */
  async attach() {
    if (this.isConnected()) return this.status();
    const v = await getJson(this.o.port, '/json/version', 3000).catch(() => null);
    if (!v || !v.webSocketDebuggerUrl) throw new Error('Chrome n’est pas ouvert avec le mode bot : cliquez d’abord sur « Ouvrir Chrome »');
    this.client = await CdpClient.connect(v.webSocketDebuggerUrl);
    this.browserName = v.Browser || '';
    this.client.on('event', e => this._onEvent(e));
    this.client.on('close', () => { this.tabs = { pr: null, ig: null, tt: null }; this.log('Connexion à Chrome perdue'); this.emit('disconnected'); });
    await this.client.send('Target.setDiscoverTargets', { discover: true });
    const { targetInfos } = await this.client.send('Target.getTargets');
    targetInfos.filter(t => t.type === 'page').forEach(t => this.known.set(t.targetId, t));
    for (const k of ['pr', 'ig']) await this._ensureTab(k, k === 'pr' ? this.o.prUrl : this.o.igUrl);
    return this.status();
  }

  _match(k, url) { return [].concat(k === 'pr' ? this.o.prMatch : k === 'tt' ? this.o.ttMatch : this.o.igMatch).some(m => String(url || '').indexOf(m) >= 0); }      // prMatch : un texte ou une liste (PR.SOCIAL / TurboAbonnes)
  /** Un onglet manquant est cree DIRECTEMENT sur l'adresse voulue (url) : creer une page vide puis la naviguer provoque une course (la page reste blanche). */
  async _ensureTab(k, url) {
    const cur = this.tabs[k];
    if (cur && this.known.has(cur.targetId)) return cur;
    for (let attempt = 0; attempt < 3; attempt++) {
      let info = null, created = false;
      for (const t of this.known.values()) { if (t.type === 'page' && !this.gone.has(t.targetId) && !this.newWins.some(w => w.id === t.targetId) && this._match(k, t.url) && !Object.values(this.tabs).some(x => x && x.targetId === t.targetId)) { info = t; break; } }
      if (!info) {
        const r = await this.client.send('Target.createTarget', { url: url || 'about:blank' });
        info = { targetId: r.targetId, type: 'page', url: url || 'about:blank' }; this.known.set(r.targetId, info); created = true;
      }
      let a;
      try { a = await this.client.send('Target.attachToTarget', { targetId: info.targetId, flatten: true }); }
      catch (e) { if (/No target with given id/i.test(e.message)) { this.known.delete(info.targetId); this.gone.add(info.targetId); continue; } throw e; }   // entree perimee (onglet deja ferme)
      this.tabs[k] = { targetId: info.targetId, sessionId: a.sessionId };
      this.log('Onglet ' + NAMES[k] + (created ? ' ouvert' : ' attaché'));
      return this.tabs[k];
    }
    throw new Error('Impossible d’ouvrir l’onglet ' + NAMES[k] + ' dans Chrome');
  }

  _onEvent(e) {
    const p = e.params;
    if (e.method === 'Target.targetCreated') {
      const ti = p.targetInfo; if (ti.type !== 'page' || this.gone.has(ti.targetId)) return;
      this.known.set(ti.targetId, ti);
      const mine = (this.tabs.pr && this.tabs.pr.targetId) || '', mineIg = (this.tabs.ig && this.tabs.ig.targetId) || '';
      if (this.capture && ti.openerId && (ti.openerId === mine || ti.openerId === mineIg)) this.newWins.push({ id: ti.targetId, url: ti.url || '', at: Date.now() });
    } else if (e.method === 'Target.targetInfoChanged') {
      const ti = p.targetInfo; if (ti.type !== 'page' || this.gone.has(ti.targetId)) return;
      this.known.set(ti.targetId, ti);
      const w = this.newWins.find(x => x.id === ti.targetId); if (w) w.url = ti.url || w.url;
    } else if (e.method === 'Target.targetDestroyed') {
      this.known.delete(p.targetId); this.gone.add(p.targetId);
      for (const k of ['pr', 'ig', 'tt']) if (this.tabs[k] && this.tabs[k].targetId === p.targetId) { this.tabs[k] = null; this.log('Onglet ' + NAMES[k] + ' fermé'); }
      this.newWins = this.newWins.filter(x => x.id !== p.targetId);
    } else if (e.method === 'Target.detachedFromTarget') {
      for (const k of ['pr', 'ig', 'tt']) if (this.tabs[k] && this.tabs[k].sessionId === p.sessionId) this.tabs[k] = { targetId: this.tabs[k].targetId, sessionId: '' };
    }
  }

  setCapture(on) { this.capture = !!on; if (!on) this.newWins = []; }
  /** Economiseur de donnees : motifs d'adresses coupes (Network.setBlockedURLs) sur l'onglet Instagram (images + videos) et celui du site de taches (videos). Jamais bloquant pour le robot. */
  async setSaver(on) {
    this.saver = !!on;
    if (!this.isConnected()) return;
    for (const k of this.tabs && this.tabs.tt ? ['ig', 'pr', 'tt'] : ['ig', 'pr']) {
      try {
        const t = await this._tab(k);
        await this.client.send('Network.enable', {}, t.sessionId, 4000);
        await this.client.send('Network.setBlockedURLs', { urls: on ? DS.blockedPatterns(k !== 'pr') : [] }, t.sessionId, 4000);
      } catch (e) { this.log('Économiseur de données : ' + k + ' non appliqué (' + e.message + ')'); }
    }
    if (on) this.log('Économiseur de données : images Instagram et vidéos coupées');
  }

  /** Adresses des nouveaux onglets ouverts par PR.SOCIAL (window.open / lien target=_blank) ; ces onglets sont refermes. */
  async takeNewWindows() {
    const out = [], keep = [];
    for (const w of this.newWins) {
      if (!w.url || w.url === 'about:blank') { if (Date.now() - w.at < 4000) { keep.push(w); continue; } }
      else out.push(w.url);
      if (Object.values(this.tabs).some(x => x && x.targetId === w.id)) continue;      // jamais fermer un de NOS onglets
      this.gone.add(w.id); this.known.delete(w.id);                   // onglet en cours de fermeture : ne jamais l'adopter comme onglet du bot
      try { await this.client.send('Target.closeTarget', { targetId: w.id }); } catch (e) { /* deja ferme */ }
    }
    this.newWins = keep; return out;
  }

  async _tab(k, url) {
    if (!this.isConnected()) throw new Error('Chrome n’est pas connecté');
    let t = this.tabs[k];
    if (!t) t = await this._ensureTab(k, url || (k === 'tt' ? this.o.ttUrl : ''));
    if (!t.sessionId) { const a = await this.client.send('Target.attachToTarget', { targetId: t.targetId, flatten: true }); t.sessionId = a.sessionId; }
    return t;
  }

  /** Commande CDP sur l'onglet 'pr' ou 'ig'. Refusee (hors lecture d'adresse) si la licence n'est pas active. */
  async send(k, method, params, timeoutMs) {
    if (this.o.gate && !/^(Target\.|Browser\.)/.test(method)) { const g = this.o.gate(); if (g) throw new Error(g); }
    const missing = !this.tabs[k], t = await this._tab(k, method === 'Page.navigate' && params ? params.url : '');
    if (missing && method === 'Page.navigate') return { frameId: '', loaderId: '' };        // l'onglet vient d'etre cree directement sur cette adresse
    try { return await this.client.send(method, params, t.sessionId, timeoutMs); }
    catch (e) {
      if (/No session|Session with given id not found|Target closed|detached/i.test(e.message)) {       // onglet re-attache une fois
        const a = await this.client.send('Target.attachToTarget', { targetId: t.targetId, flatten: true }); t.sessionId = a.sessionId;
        return this.client.send(method, params, t.sessionId, timeoutMs);
      }
      throw e;
    }
  }
  async probe(k) { const r = await this.send(k, 'Runtime.evaluate', { expression: PROBE_JS, returnByValue: true }); return r.result && r.result.value; }
  async activate(k) { const t = await this._tab(k); await this.client.send('Target.activateTarget', { targetId: t.targetId }); }
  async tabUrl(k) { const t = this.tabs[k]; if (!t) return ''; const i = this.known.get(t.targetId); if (i && i.url) return i.url; try { return (await this.client.send('Target.getTargetInfo', { targetId: t.targetId })).targetInfo.url; } catch (e) { return ''; } }
  async screenshot(k, quality) {
    const r = await this.send(k, 'Page.captureScreenshot', { format: 'jpeg', quality: quality || 40, optimizeForSpeed: true }, 4000);
    return 'data:image/jpeg;base64,' + r.data;
  }

  status() {
    const tab = k => { const t = this.tabs[k]; if (!t) return null; const i = this.known.get(t.targetId) || {}; return { url: i.url || '', title: i.title || '' }; };
    return { connected: this.isConnected(), browser: this.browserName || '', port: this.o.port, pr: tab('pr'), ig: tab('ig'), tt: tab('tt'), error: this.lastError };
  }
  /** Se deconnecte (Chrome reste ouvert). */
  disconnect() { if (this.client) { try { this.client.close(); } catch (e) { /* ignore */ } } this.client = null; this.tabs = { pr: null, ig: null, tt: null }; this.newWins = []; }
  /** Ferme aussi le navigateur. */
  async quitBrowser() { try { if (this.client) await this.client.send('Browser.close', {}, '', 3000); } catch (e) { /* ferme */ } this.disconnect(); }
}

module.exports = { WS, CdpClient, ChromeManager, findBrowser, getJson, portFree, PROBE_JS };
