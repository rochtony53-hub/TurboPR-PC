/* TurboPR PC : mise a jour en ligne (v0.6.0).
 * L'administrateur publie update.json (ou update-win7.json) SIGNE a la racine du depot GitHub (application Admin, bouton « Publier »).
 * Ici : telechargement du manifeste, verification de la signature (ECDSA P-256 / SHA-256, meme cle publique que les jetons : assets/license_pubkey.txt),
 * du produit, de la version et de l'adresse ; puis telechargement de l'installateur, verification de la taille et du SHA-256, et lancement.
 * Tout ce qui touche au reseau / au systeme est injectable (tests sans Windows). Aucune exception ne sort de ce module. */
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const https = require('https');
const cp = require('child_process');

const OWNER = 'rochtony53-hub', REPO = 'TurboPR-PC', CANON_TAG = 'afb-update-v1';
const MAX_JSON = 8000, MAX_NOTES = 1500, MAX_SIZE = 400 * 1024 * 1024;
const EVERY_MS = 6 * 3600 * 1000;

/** Windows 7/8/8.1 = Electron 22 (ia32) ; Windows 10/11 = Electron 33. */
const productOf = electronVersion => (parseInt(String(electronVersion || '').split('.')[0], 10) <= 22 ? 'turbopr-pc-win7' : 'turbopr-pc');
const manifestFile = product => (product === 'turbopr-pc-win7' ? 'update-win7.json' : 'update.json');
const manifestUrl = product => 'https://raw.githubusercontent.com/' + OWNER + '/' + REPO + '/main/' + manifestFile(product);
const urlPrefix = () => 'https://github.com/' + OWNER + '/' + REPO + '/releases/download/';
/** 0.5.3 -> 5003 (meme calcul dans le workflow et dans l'Admin). */
function versionCodeOf(v) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(v || ''));
  return m ? (+m[1]) * 1000000 + (+m[2]) * 1000 + (+m[3]) : 0;
}
const sha256Hex = buf => crypto.createHash('sha256').update(buf).digest('hex');
const isHex64 = s => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);

/** null si le texte n'est pas un manifeste valide (forme seulement, pas la signature). */
function parse(text) {
  try {
    if (typeof text !== 'string' || text.length > MAX_JSON) return null;
    const o = JSON.parse(text);
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    const S = k => (typeof o[k] === 'string' ? o[k] : '');
    const m = { product: S('product'), versionCode: o.versionCode, versionName: S('versionName'), url: S('url'), sha256: S('sha256').toLowerCase(), size: o.size, notes: S('notes'), published: S('published'), sig: S('sig') };
    if (!Number.isInteger(m.versionCode) || m.versionCode < 1 || m.versionCode > 2000000000) return null;
    if (!Number.isInteger(m.size) || m.size < 1 || m.size > MAX_SIZE) return null;
    if (!m.product || !m.versionName || !m.url || !m.sig || m.versionName.length > 30 || m.product.length > 30) return null;
    if (!isHex64(m.sha256)) return null;
    if (m.notes.length > MAX_NOTES) m.notes = m.notes.slice(0, MAX_NOTES);
    return m;
  } catch (e) { return null; }
}

/** Texte exact signe (identique a UpdateLogic.canonical de l'Admin / des APK). */
function canonical(m) {
  return [CANON_TAG, m.product, String(m.versionCode), m.versionName, m.url, m.sha256, String(m.size), sha256Hex(Buffer.from(m.notes, 'utf8'))].join('\n');
}
function verifySig(pub, m) {
  try {
    if (!pub || !m) return false;
    const raw = Buffer.from(String(m.sig), 'base64');
    if (raw.length !== 64) return false;
    return crypto.verify('sha256', Buffer.from(canonical(m), 'utf8'), { key: pub, dsaEncoding: 'ieee-p1363' }, raw);
  } catch (e) { return false; }
}
function urlOk(url) {
  if (typeof url !== 'string' || url.length > 300 || !url.startsWith(urlPrefix()) || url.length <= urlPrefix().length) return false;
  if (/[\s\\"<>?#]/.test(url) || /[^\x21-\x7e]/.test(url) || url.indexOf('..') >= 0) return false;
  return /\.exe$/i.test(url);
}
const OK = 0, BAD = 1, WRONG_PRODUCT = 2, NOT_NEWER = 3, BAD_URL = 4;
function check(m, product, currentCode) {
  if (!m) return BAD;
  if (m.product !== product) return WRONG_PRODUCT;
  if (!urlOk(m.url)) return BAD_URL;
  if (m.versionCode <= currentCode) return NOT_NEWER;
  return OK;
}
const fileMatches = (m, length, hex) => !!m && length === m.size && typeof hex === 'string' && hex.toLowerCase() === m.sha256;
const dueForCheck = (last, now, every, force) => !!force || !(last > 0) || now < last || now - last >= every;

// ------------------------------------------------------------------ reseau (HTTPS seulement, hotes GitHub seulement)
const hostOk = h => h === 'github.com' || h === 'raw.githubusercontent.com' || /\.github\.com$/.test(h) || /\.githubusercontent\.com$/.test(h);
function httpsGet(url, opts) {
  opts = opts || {};
  return new Promise((resolve, reject) => {
    const go = (u, hops) => {
      let p; try { p = new URL(u); } catch (e) { return reject(new Error('adresse')); }
      if (p.protocol !== 'https:' || !hostOk(p.hostname) || hops > 5) return reject(new Error('adresse refusee'));
      const req = https.get(u, { headers: { 'User-Agent': 'TurboPR-PC', 'Cache-Control': 'no-cache' }, timeout: opts.timeout || 20000 }, res => {
        if ([301, 302, 303, 307, 308].indexOf(res.statusCode) >= 0 && res.headers.location) { res.resume(); return go(new URL(res.headers.location, u).toString(), hops + 1); }
        if (res.statusCode === 404) { res.resume(); return resolve({ status: 404 }); }
        if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
        resolve({ status: 200, res });
      });
      req.on('timeout', () => req.destroy(new Error('delai depasse')));
      req.on('error', reject);
    };
    go(url, 0);
  });
}
async function fetchText(url) {
  const r = await httpsGet(url);
  if (r.status === 404) return null;
  return new Promise((resolve, reject) => {
    const parts = []; let n = 0;
    r.res.on('data', d => { n += d.length; if (n > MAX_JSON) { r.res.destroy(); return reject(new Error('trop long')); } parts.push(d); });
    r.res.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
    r.res.on('error', reject);
  });
}
/** Telecharge dans un fichier ; retourne { length, sha }. onProgress(pct). Refuse plus que maxBytes. */
async function downloadTo(url, file, maxBytes, onProgress) {
  const r = await httpsGet(url, { timeout: 30000 });
  if (r.status !== 200) throw new Error('introuvable');
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256'), out = fs.createWriteStream(file);
    let n = 0, last = -1, failed = false;
    const fail = e => { if (failed) return; failed = true; try { r.res.destroy(); } catch (x) { /* ignore */ } out.destroy(); reject(e); };
    r.res.on('data', d => { n += d.length; if (n > maxBytes) return fail(new Error('plus gros que annonce')); h.update(d); if (!out.write(d)) { r.res.pause(); out.once('drain', () => r.res.resume()); } const pct = Math.floor(n * 100 / maxBytes); if (pct !== last && onProgress) { last = pct; onProgress(pct); } });
    r.res.on('error', fail); out.on('error', fail);
    r.res.on('end', () => out.end(() => { if (!failed) resolve({ length: n, sha: h.digest('hex') }); }));
  });
}

// ------------------------------------------------------------------ l'objet Updater
const PHASE = { IDLE: 'idle', CHECKING: 'checking', UPTODATE: 'uptodate', AVAILABLE: 'available', DOWNLOADING: 'downloading', INSTALLING: 'installing', ERROR: 'error' };

class Updater {
  /** o : { pubkeyFile|pubkeyB64, version, electronVersion, tempDir, portable, onState, onQuit, fetchText, downloadTo, spawn, now } */
  constructor(o) {
    this.o = o || {};
    this.product = productOf(this.o.electronVersion);
    this.code = versionCodeOf(this.o.version);
    this.s = { phase: PHASE.IDLE, error: '', detail: '', percent: 0, version: '', notes: '', product: this.product, current: String(this.o.version || ''), portable: !!this.o.portable };
    this.manifest = null; this.last = 0; this.busy = false; this.pub = undefined;
  }
  snapshot() { return Object.assign({}, this.s); }
  _set(phase, error, detail, pct) {
    this.s.phase = phase; this.s.error = error || ''; this.s.detail = detail || ''; this.s.percent = pct || 0;
    this.s.version = this.manifest ? this.manifest.versionName : ''; this.s.notes = this.manifest ? this.manifest.notes : '';
    try { if (this.o.onState) this.o.onState(this.snapshot()); } catch (e) { /* ignore */ }
  }
  _pub() {
    if (this.pub !== undefined) return this.pub;
    try {
      let b64 = this.o.pubkeyB64 != null ? this.o.pubkeyB64 : fs.readFileSync(this.o.pubkeyFile, 'utf8');
      b64 = String(b64 || '').replace(/\s+/g, '');
      this.pub = !b64 || b64.startsWith('NON_CONFIGUREE') ? null : crypto.createPublicKey({ key: Buffer.from(b64, 'base64'), format: 'der', type: 'spki' });
    } catch (e) { this.pub = null; }
    return this.pub;
  }

  /** Interroge GitHub (au plus toutes les 6 h sauf force). Ne lance jamais d'exception. */
  async check(force) {
    const now = (this.o.now || Date.now)();
    if (this.busy || this.s.phase === PHASE.DOWNLOADING || this.s.phase === PHASE.INSTALLING) return this.snapshot();
    if (!dueForCheck(this.last, now, EVERY_MS, force)) return this.snapshot();
    this.busy = true; this._set(PHASE.CHECKING);
    try {
      const body = await (this.o.fetchText || fetchText)(manifestUrl(this.product) + '?t=' + Math.floor(now / 60000));
      this.last = now;
      if (body == null) { this.manifest = null; this._set(PHASE.UPTODATE); return this.snapshot(); }
      const m = parse(body), pub = this._pub();
      if (!pub) { this.manifest = null; this._set(PHASE.ERROR, 'nokey'); return this.snapshot(); }
      if (!m || !verifySig(pub, m)) { this.manifest = null; this._set(PHASE.ERROR, 'bad'); return this.snapshot(); }
      const c = check(m, this.product, this.code);
      if (c === NOT_NEWER || c === WRONG_PRODUCT) { this.manifest = null; this._set(PHASE.UPTODATE); }
      else if (c !== OK) { this.manifest = null; this._set(PHASE.ERROR, 'bad'); }
      else { this.manifest = m; this._set(PHASE.AVAILABLE); }
    } catch (e) { this.manifest = null; this._set(PHASE.ERROR, 'net'); }
    finally { this.busy = false; }
    return this.snapshot();
  }

  /** Telecharge, verifie, lance l'installateur puis demande la fermeture de l'appli. */
  async install() {
    const m = this.manifest;
    if (!m || this.busy || this.s.phase === PHASE.DOWNLOADING) return this.snapshot();
    this.busy = true; this._set(PHASE.DOWNLOADING, '', '', 0);
    let file = '', launchFailed = false;
    try {
      const dir = path.join(this.o.tempDir, 'turbopr-update');
      fs.mkdirSync(dir, { recursive: true });
      for (const f of fs.readdirSync(dir)) { try { fs.unlinkSync(path.join(dir, f)); } catch (e) { /* ignore */ } }
      file = path.join(dir, path.basename(m.url).replace(/[^A-Za-z0-9._-]/g, '_'));
      const r = await (this.o.downloadTo || downloadTo)(m.url, file, m.size, pct => { this._set(PHASE.DOWNLOADING, '', '', pct); });
      if (!fileMatches(m, r.length, r.sha)) { try { fs.unlinkSync(file); } catch (e) { /* ignore */ } this._set(PHASE.ERROR, 'hash'); return this.snapshot(); }
      this._set(PHASE.INSTALLING, '', '', 100);
      // installee (NSIS) : installation silencieuse puis relance ; portable : l'exe ne peut pas se remplacer lui-meme, l'installateur s'ouvre normalement
      const args = this.o.portable ? [] : ['/S', '--updated', '--force-run'];
      const child = (this.o.spawn || cp.spawn)(file, args, { detached: true, stdio: 'ignore', windowsHide: false });
      if (child && child.on) child.on('error', () => { launchFailed = true; this._set(PHASE.ERROR, 'install', 'lancement impossible'); });
      if (child && child.unref) child.unref();
      setTimeout(() => { try { if (!launchFailed && this.o.onQuit) this.o.onQuit(); } catch (e) { /* ignore */ } }, 800);
    } catch (e) {
      try { if (file) fs.unlinkSync(file); } catch (x) { /* ignore */ }
      this._set(PHASE.ERROR, 'dl', String(e && e.message ? e.message : e).slice(0, 120));
    } finally { this.busy = false; }
    return this.snapshot();
  }
}

module.exports = { Updater, PHASE, productOf, manifestFile, manifestUrl, urlPrefix, versionCodeOf, parse, canonical, verifySig, urlOk, check, fileMatches, dueForCheck, sha256Hex, isHex64, EVERY_MS, OK, BAD, WRONG_PRODUCT, NOT_NEWER, BAD_URL };
