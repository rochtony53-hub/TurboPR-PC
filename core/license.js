/* TurboPR PC : licence par jeton, IDENTIQUE a celle de TurboBot (APK).
 * Port de LicenseCodec / LicenseLogic / LicenseManager / NetTime (Java) : meme format de jeton (Base32, ECDSA P-256),
 * meme code appareil « TB-XXXX-XXXX », memes regles (date limite absolue, jeton lie a l'appareil, anti-recul d'horloge,
 * heure EN LIGNE). Un jeton cree par l'application Admin pour le code appareil du PC fonctionne ici.
 *
 * La cle PUBLIQUE est lue dans assets/license_pubkey.txt (la meme que celle de l'APK). Sans cle : verrouille. */
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');
const cp = require('child_process');

// ------------------------------------------------------------------ format du jeton (LicenseCodec)
const VERSION = 3, VERSION_UNTIL = 4, VERSION_UNTIL_AT = 5, LEGACY_VERSION = 1, LEGACY_VERSION_UNTIL = 2;
const UNITS_PER_DAY = 144, UNIT_MS = 600000, DATE_BASE_EPOCH_DAY = 18262, HEADER_LEN = 15, SIG_LEN = 64, TOKEN_LEN = 79;
const BAD_FORMAT = 1, BAD_SIGNATURE = 2, OK = 0;
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function unbase32(text) {
  if (text == null) return null;
  let clean = '';
  for (const ch of String(text)) { if (ch === '-' || /\s/.test(ch) || ch === '\u00a0' || ch === '\u200b') continue; clean += ch.toUpperCase(); }
  const n = clean.length; if (!n) return null;
  const out = Buffer.alloc(Math.floor(n * 5 / 8)); let buffer = 0, bits = 0, idx = 0;
  for (let i = 0; i < n; i++) {
    const v = B32.indexOf(clean[i]); if (v < 0) return null;
    buffer = (buffer << 5) | v; bits += 5;
    if (bits >= 8) { if (idx < out.length) out[idx++] = (buffer >> (bits - 8)) & 0xff; bits -= 8; buffer &= (1 << bits) - 1; }
  }
  return idx === out.length ? out : null;
}
function base32(buf) {
  let sb = '', buffer = 0, bits = 0;
  for (const b of buf) { buffer = (buffer << 8) | b; bits += 8; while (bits >= 5) { sb += B32[(buffer >> (bits - 5)) & 31]; bits -= 5; } buffer &= (1 << bits) - 1; }
  if (bits > 0) sb += B32[(buffer << (5 - bits)) & 31];
  return sb;
}
const knownVersion = v => v === VERSION || v === VERSION_UNTIL || v === VERSION_UNTIL_AT || v === LEGACY_VERSION || v === LEGACY_VERSION_UNTIL;
const isBound = dev => dev.some(b => b !== 0);

/** Verifie la signature et lit le contenu. pub = KeyObject (cle publique). Retourne { code, token }. */
function verify(pub, text) {
  const all = unbase32(text);
  if (!all || all.length !== TOKEN_LEN || !knownVersion(all[0])) return { code: BAD_FORMAT, token: null };
  const head = all.subarray(0, HEADER_LEN), raw = all.subarray(HEADER_LEN, TOKEN_LEN);
  let ok = false;
  try { ok = crypto.verify('sha256', head, { key: pub, dsaEncoding: 'ieee-p1363' }, raw); } catch (e) { ok = false; }
  if (!ok) return { code: BAD_SIGNATURE, token: null };
  const field = (head[9] << 8) | head[10];
  const id = Buffer.from(head.subarray(1, 9)), dev = Buffer.from(head.subarray(11, 15));
  if (head[0] === VERSION_UNTIL_AT) {
    const units = head[8]; if (units < 1 || units > UNITS_PER_DAY) return { code: BAD_FORMAT, token: null };
    id[7] = 0;
    return { code: OK, token: { id, days: 0, device: dev, absolute: true, untilEpochDay: DATE_BASE_EPOCH_DAY + field, legacy: false, untilUnits: units } };
  }
  const legacy = head[0] !== VERSION_UNTIL;
  if (head[0] === VERSION_UNTIL || head[0] === LEGACY_VERSION_UNTIL) return { code: OK, token: { id, days: 0, device: dev, absolute: true, untilEpochDay: DATE_BASE_EPOCH_DAY + field, legacy, untilUnits: UNITS_PER_DAY } };
  if (field < 1 || field > 3650) return { code: BAD_FORMAT, token: null };
  return { code: OK, token: { id, days: field, device: dev, absolute: false, untilEpochDay: 0, legacy, untilUnits: UNITS_PER_DAY } };
}

/** Etiquette de 4 octets derivee d'un identifiant d'appareil (jamais tout a zero) ; code « A1B2-C3D4 ». */
function deviceTag(seed) {
  const h = crypto.createHash('sha256').update('turbobot-device:' + seed, 'utf8').digest();
  const out = Buffer.from(h.subarray(0, 4)); if (!out[0] && !out[1] && !out[2] && !out[3]) out[3] = 1; return out;
}
function deviceCode(tag) { const h = tag.toString('hex').toUpperCase(); return h.slice(0, 4) + '-' + h.slice(4, 8); }

// ------------------------------------------------------------------ regles (LicenseLogic)
const NONE = 0, ACTIVE = 1, EXPIRED = 2, CLOCK = 3, NO_KEY = 4, TAMPERED = 5;
const A_OK = 0, A_BAD_FORMAT = 1, A_BAD_SIGNATURE = 2, A_WRONG_DEVICE = 3, A_ALREADY_USED = 4, A_CLOCK = 5, A_NO_KEY = 6, A_DATE_PASSED = 7, A_OLD_TOKEN = 8, A_NOT_BOUND = 9, A_NO_NET = 10, A_PUBLIC_LONG = 11;
const DAY_MS = 86400000, CLOCK_FLOOR_MS = 1796601600000, CLOCK_TOLERANCE_MS = 5 * 60 * 1000, PUBLIC_MAX_MS = 31 * DAY_MS;

const L = {
  status(s, now, floor) {
    if (!s.exp) return NONE;
    if (s.net >= s.exp) return EXPIRED;
    if (now < (floor || CLOCK_FLOOR_MS)) return CLOCK;
    if (now + CLOCK_TOLERANCE_MS < s.last) return CLOCK;
    if (now > s.last) s.last = now;
    return now < s.exp ? ACTIVE : EXPIRED;
  },
  endMs: (untilEpochDay, units, tz) => untilEpochDay * DAY_MS + units * UNIT_MS - tz,
  precheck(t, tag) {
    if (t.legacy || !t.absolute) return A_OLD_TOKEN;
    if (isBound(t.device) && !t.device.equals(tag)) return A_WRONG_DEVICE;
    return A_OK;
  },
  activate(s, t, tag, now, tz, floor) {
    if (t.legacy || !t.absolute) return A_OLD_TOKEN;
    const pub = !isBound(t.device);
    if (!pub && !t.device.equals(tag)) return A_WRONG_DEVICE;
    if (now < (floor || CLOCK_FLOOR_MS)) return A_CLOCK;
    if (s.exp && now + CLOCK_TOLERANCE_MS < s.last) return A_CLOCK;
    const end = L.endMs(t.untilEpochDay, t.untilUnits, tz);
    if (now >= end) return A_DATE_PASSED;
    if (pub && end - now > PUBLIC_MAX_MS) return A_PUBLIC_LONG;
    s.exp = Math.max(s.exp, end); s.act = now; s.last = Math.max(s.last, now); s.net = Math.max(s.net, now);
    return A_OK;
  },
  sync(s, netNow, floor) {
    if (netNow < (floor || CLOCK_FLOOR_MS)) return false;
    let changed = netNow > s.net; if (changed) s.net = netNow;
    if (netNow > s.last) { s.last = netNow; changed = true; }
    return changed;
  }
};

// ------------------------------------------------------------------ heure en ligne (NetTime)
const NET_HOSTS = ['https://www.google.com/', 'https://www.cloudflare.com/', 'https://github.com/'];
function fetchOne(url, timeoutMs) {
  return new Promise(resolve => {
    let done = false; const fin = v => { if (!done) { done = true; resolve(v); } };
    try {
      const u = new URL(url), mod = u.protocol === 'http:' ? http : https;
      const req = mod.request({ method: 'HEAD', host: u.hostname, port: u.port || (u.protocol === 'http:' ? 80 : 443), path: u.pathname || '/', timeout: timeoutMs || 5000, headers: { Connection: 'close' } }, res => {
        res.resume(); const t = Date.parse(res.headers['date'] || ''); fin(isNaN(t) ? -1 : t);
      });
      req.on('timeout', () => { req.destroy(); fin(-1); }); req.on('error', () => fin(-1)); req.end();
    } catch (e) { fin(-1); }
  });
}
/** Heure officielle (en-tete HTTP « Date » d'un serveur public), ms ; -1 si impossible. */
async function netTime(hosts, timeoutMs) { for (const h of (hosts || NET_HOSTS)) { const t = await fetchOne(h, timeoutMs); if (t > 0) return t; } return -1; }

// ------------------------------------------------------------------ identifiant de la machine
/** Identifiant stable du PC (MachineGuid sous Windows). Injectable pour les tests. */
function machineSeed(opt) {
  opt = opt || {}; const platform = opt.platform || process.platform, exec = opt.exec || ((c, a) => cp.execFileSync(c, a, { encoding: 'utf8', timeout: 4000, windowsHide: true }));
  try {
    if (platform === 'win32') {
      const out = exec('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid']);
      const m = /MachineGuid\s+REG_SZ\s+([0-9a-fA-F-]{16,})/.exec(out); if (m) return 'pc:' + m[1].toLowerCase();
    } else if (platform === 'darwin') {
      const out = exec('ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice']); const m = /"IOPlatformUUID"\s*=\s*"([^"]+)"/.exec(out); if (m) return 'pc:' + m[1].toLowerCase();
    } else {
      const f = (opt.fs || fs); for (const p of ['/etc/machine-id', '/var/lib/dbus/machine-id']) { try { const v = String(f.readFileSync(p, 'utf8')).trim(); if (v) return 'pc:' + v; } catch (e) { /* suivant */ } }
    }
  } catch (e) { /* repli ci-dessous */ }
  return '';
}

// ------------------------------------------------------------------ gestionnaire (LicenseManager)
const SALT = 'turbobot-license-seal-v1';
function describeActivation(code) {
  switch (code) {
    case A_OK: return 'Jeton accepté et activé.';
    case A_BAD_FORMAT: return 'Jeton illisible. Copiez-le en entier, sans rien ajouter.';
    case A_BAD_SIGNATURE: return 'Jeton invalide (il n’a pas été créé par l’administrateur).';
    case A_WRONG_DEVICE: return 'Ce jeton est réservé à un autre appareil. Envoyez le code appareil de CE PC (affiché dans l’onglet « Jeton ») à l’administrateur.';
    case A_ALREADY_USED: return 'Ce jeton a déjà été utilisé. Demandez-en un nouveau.';
    case A_OLD_TOKEN: return 'Ce jeton est d’un ancien format : il n’est plus accepté. Demandez un nouveau jeton à l’administrateur (avec le code appareil de ce PC).';
    case A_NOT_BOUND: return 'Ce jeton n’est lié à aucun appareil : il n’est plus accepté.';
    case A_PUBLIC_LONG: return 'Ce jeton public est valable trop longtemps : il n’est pas accepté. Demandez un jeton personnel à l’administrateur.';
    case A_NO_NET: return 'Connexion Internet nécessaire pour activer le jeton (vérification de la date). Connectez-vous puis réessayez.';
    case A_DATE_PASSED: return 'Ce jeton n’est plus valable : sa date limite est dépassée. Demandez-en un nouveau.';
    case A_CLOCK: return 'L’heure du PC a été reculée. Remettez l’heure exacte (réglage automatique) puis réessayez.';
    default: return 'La clé de l’administrateur n’est pas intégrée à cette version : copiez assets/license_pubkey.txt (la clé publique de l’APK) puis reconstruisez l’application.';
  }
}
function formatRemaining(ms) {
  const min = Math.floor(ms / 60000), d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60;
  if (d > 0) return d + ' j ' + h + ' h'; if (h > 0) return h + ' h ' + m + ' min'; return Math.max(1, m) + ' min';
}
function formatDate(ms) {
  const d = new Date(ms), p = n => String(n).padStart(2, '0');
  return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

class LicenseManager {
  /** opt : { dir, pubkeyB64 | pubkeyFile, seed, now(), netTime(), tzOffsetMs(), clockFloor, file } */
  constructor(opt) {
    this.o = Object.assign({ file: 'license.json', now: () => Date.now(), netTime: () => netTime(), tzOffsetMs: now => -new Date(now).getTimezoneOffset() * 60000 }, opt || {});
    this.cache = null; this.cacheAt = 0; this.pub = undefined;
  }
  publicKey() {
    if (this.pub !== undefined) return this.pub;
    this.pub = null;
    try {
      let b64 = this.o.pubkeyB64;
      if (b64 == null && this.o.pubkeyFile) b64 = fs.readFileSync(this.o.pubkeyFile, 'utf8');
      b64 = String(b64 || '').replace(/\s+/g, '');
      if (!b64 || b64.startsWith('NON_CONFIGUREE')) return null;
      this.pub = crypto.createPublicKey({ key: Buffer.from(b64, 'base64'), format: 'der', type: 'spki' });
    } catch (e) { this.pub = null; }
    return this.pub;
  }
  _seed() {
    if (this.o.seed) return this.o.seed;
    if (this._seedCache) return this._seedCache;
    // v0.5.2 : l'identifiant de la machine est MEMORISE des qu'il a ete lu une fois. Avant, si la lecture du registre Windows (« reg query ») echouait ou depassait 4 s a un demarrage,
    // le code appareil changeait, le sceau du fichier ne correspondait plus et le jeton « disparaissait » (jeton requis a chaque redemarrage).
    const f = path.join(this.o.dir, 'device.json');
    let saved = null; try { saved = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { /* nouveau */ }
    const save = (id, kind) => { try { fs.mkdirSync(this.o.dir, { recursive: true }); this._writeAtomic(f, JSON.stringify({ id, kind })); } catch (e) { /* ignore */ } };
    let s = (this.o.machineSeed || machineSeed)();
    if (s) { if (!saved || saved.id !== s || saved.kind !== 'machine') { if (!saved || saved.kind !== 'machine') save(s, 'machine'); } }       // 1re lecture reussie : memorisee (une lecture differente plus tard ne change rien : la memorisee gagne)
    if (saved && saved.kind === 'machine' && saved.id) s = saved.id;           // l'identifiant machine memorise a la priorite : il ne change plus jamais
    if (!s) {                                                                  // pas d'identifiant machine : identifiant aleatoire memorise
      s = saved && saved.id ? saved.id : '';
      if (!s) { s = 'pc-rand:' + crypto.randomUUID(); save(s, 'rand'); }
    }
    this._seedCache = s; return s;
  }
  deviceTag() { return deviceTag(this._seed()); }
  /** Code a communiquer a l'administrateur : « TB-A1B2-C3D4 » (comme l'APK TurboBot). */
  deviceCode() { return 'TB-' + deviceCode(this.deviceTag()); }

  _seal(v) { return crypto.createHmac('sha256', SALT + '|' + this.deviceCode()).update(v.exp + '|' + v.act + '|' + v.last + '|' + v.used + (v.net ? '|net' + v.net : '')).digest('hex'); }
  _file() { return path.join(this.o.dir, this.o.file); }
  /** Ecriture ATOMIQUE (fichier temporaire puis renommage) : un arret brutal (Gestionnaire des taches, coupure, redemarrage de Windows) ne laisse jamais un fichier a moitie ecrit. */
  _writeAtomic(file, text) {
    const tmp = file + '.tmp';
    try { fs.writeFileSync(tmp, text); fs.renameSync(tmp, file); }
    catch (e) { try { fs.writeFileSync(file, text); } catch (e2) { throw e2; } try { fs.unlinkSync(tmp); } catch (e3) { /* ignore */ } }
  }
  _read(file) {
    let raw; try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return null; }
    if (!raw || typeof raw !== 'object') return null;
    const v = { exp: +raw.exp || 0, act: +raw.act || 0, last: +raw.last || 0, net: +raw.net || 0, used: String(raw.used || '') };
    return { v, tampered: raw.mac !== this._seal(v) };
  }
  /** Fichier principal, puis copie de secours (« .bak ») s'il est illisible ou ne correspond plus. */
  _load() {
    const a = this._read(this._file());
    if (!a && !fs.existsSync(this._file())) return null;     // pas de fichier = pas de licence (la copie de secours ne sert qu'apres un fichier ABIME)
    if (a) return a;                                      // lisible : valide, ou modifie a la main (alors « altere » : pas de retour a la copie de secours)
    const b = this._read(this._file() + '.bak');          // illisible (tronque / vide apres un arret brutal) : copie de secours
    return b && !b.tampered ? b : null;
  }
  _save(v) {
    fs.mkdirSync(this.o.dir, { recursive: true });
    const text = JSON.stringify({ exp: v.exp, act: v.act, last: v.last, net: v.net, used: v.used, mac: this._seal(v) });
    this._writeAtomic(this._file(), text);
    try { this._writeAtomic(this._file() + '.bak', text); } catch (e) { /* la copie de secours est facultative */ }
    this.cache = null; this.savedLast = v.last;
  }

  /** NONE / ACTIVE / EXPIRED / CLOCK / NO_KEY / TAMPERED. Fait avancer « last » (anti-recul d'horloge). */
  status() {
    if (!this.publicKey()) return NO_KEY;
    const s = this._load(); if (!s) return NONE; if (s.tampered) return TAMPERED;
    const before = s.v.last, st = L.status(s.v, this.o.now(), this.o.clockFloor);
    // « last » (anti-recul d'horloge) n'est ecrit que s'il a avance d'au moins 60 s (avant : une ecriture a CHAQUE appel = fichier souvent en cours d'ecriture au moment d'un arret brutal)
    if (s.v.last !== before && (!(this.savedLast >= 0) || s.v.last - this.savedLast >= 60000 || st !== ACTIVE)) { try { this._save(s.v); } catch (e) { /* ignore */ } }
    return st;
  }
  expiresAt() { const s = this._load(); return s && !s.tampered ? s.v.exp : 0; }
  remainingMs() { return Math.max(0, this.expiresAt() - this.o.now()); }
  /** Rapide (5 s de cache) : sert a verrouiller les commandes du navigateur. */
  isActive() { const n = this.o.now(); if (this.cache !== null && n - this.cacheAt < 5000 && n >= this.cacheAt) return this.cache; this.cache = this.status() === ACTIVE; this.cacheAt = n; return this.cache; }
  gateMessage() { return this.isActive() ? '' : 'Jeton requis : collez votre jeton dans l’onglet « Jeton » (ou renouvelez-le)'; }

  /** Etat lisible pour l'interface (memes textes que l'APK). */
  info() {
    const st = this.status(); let color = 'amber', title, text;
    switch (st) {
      case ACTIVE: color = 'green'; title = '● Jeton actif'; text = 'Expire le ' + formatDate(this.expiresAt()) + ' · reste ' + formatRemaining(this.remainingMs()); break;
      case EXPIRED: color = 'red'; title = '● Jeton expiré'; text = 'Demandez un nouveau jeton sur WhatsApp ou Telegram, puis collez-le ci-dessous.'; break;
      case CLOCK: color = 'red'; title = '● Heure du PC incorrecte'; text = 'Remettez l’heure exacte (réglage automatique) pour continuer.'; break;
      case TAMPERED: color = 'red'; title = '● Données du jeton altérées'; text = 'Collez un nouveau jeton pour réactiver le robot.'; break;
      case NO_KEY: color = 'red'; title = '● Clé de l’administrateur absente'; text = 'Cette version ne contient pas la clé de l’administrateur : copiez « license_pubkey.txt » de l’APK dans le dossier assets du projet.'; break;
      default: title = '● Jeton requis'; text = 'Collez le jeton reçu de l’administrateur pour utiliser TurboPR PC.';
    }
    return { status: st, active: st === ACTIVE, color, title, text, device: this.deviceCode(), expiresAt: st === ACTIVE ? this.expiresAt() : 0, remainingMs: st === ACTIVE ? this.remainingMs() : 0 };
  }

  /** Active un jeton (lit l'heure EN LIGNE). Retourne { code, message, info }. */
  async activate(text) {
    const done = code => ({ code, ok: code === A_OK, message: describeActivation(code), info: this.info() });
    const pk = this.publicKey(); if (!pk) return done(A_NO_KEY);
    const r = verify(pk, text);
    if (r.code === BAD_FORMAT) return done(A_BAD_FORMAT);
    if (r.code !== OK) return done(A_BAD_SIGNATURE);
    const pre = L.precheck(r.token, this.deviceTag()); if (pre !== A_OK) return done(pre);
    const netNow = await this.o.netTime();
    if (!(netNow > 0)) return done(A_NO_NET);
    let s = this._load(); if (!s || s.tampered) s = { v: { exp: 0, act: 0, last: 0, net: 0, used: '' }, tampered: false };
    const res = L.activate(s.v, r.token, this.deviceTag(), netNow, this.o.tzOffsetMs(netNow), this.o.clockFloor);
    if (res === A_OK) this._save(s.v);
    return done(res);
  }
  /** Releve d'heure en ligne (jamais de recul) : a appeler de temps en temps. */
  async sync() {
    const n = await this.o.netTime(); if (!(n > 0)) return false;
    const s = this._load(); if (!s || s.tampered || !s.v.exp) return false;
    if (L.sync(s.v, n, this.o.clockFloor)) { try { this._save(s.v); } catch (e) { /* ignore */ } return true; }
    return false;
  }
}

module.exports = { LicenseManager, verify, unbase32, base32, deviceTag, deviceCode, machineSeed, netTime, describeActivation, formatRemaining, formatDate, L,
  NONE, ACTIVE, EXPIRED, CLOCK, NO_KEY, TAMPERED, A_OK, A_BAD_FORMAT, A_BAD_SIGNATURE, A_WRONG_DEVICE, A_ALREADY_USED, A_CLOCK, A_NO_KEY, A_DATE_PASSED, A_OLD_TOKEN, A_NOT_BOUND, A_NO_NET, A_PUBLIC_LONG,
  CLOCK_FLOOR_MS, DAY_MS };
