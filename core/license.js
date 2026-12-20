/* PR Bot PC : licence par jeton, COMPATIBLE avec le systeme de jetons de l'APK TurboPR (meme codec, memes regles).
 * Le jeton est cree par l'application Admin (cle privee ECDSA P-256) ; ici il n'y a que la cle PUBLIQUE (la meme que l'APK : license_pubkey.txt) :
 * on peut verifier un jeton, jamais en fabriquer un.
 *   - jeton = 79 octets (version, identifiant, date limite [+ heure limite], code appareil, signature r||s), ecrit en Base32 ;
 *   - un jeton est TOUJOURS une date limite absolue ET lie a un appareil (code « TB-XXXX-XXXX » donne a l'administrateur) ;
 *   - la date limite est comparee a l'heure EN LIGNE (en-tete HTTP « Date »), pas a l'horloge du PC ; anti-recul d'horloge.
 * Port de LicenseCodec.java / LicenseLogic.java (APK) : voir tests/license-test.js (jetons generes par le VRAI code Java de l'APK). */
'use strict';
const crypto = require('crypto');

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const HEADER_LEN = 15, SIG_LEN = 64, TOKEN_LEN = 79;
const V_DURATION = 3, V_UNTIL = 4, V_UNTIL_AT = 5, V_LEG_DURATION = 1, V_LEG_UNTIL = 2;
const UNITS_PER_DAY = 144, UNIT_MS = 600000, DATE_BASE_EPOCH_DAY = 18262, MAX_DAYS = 3650;
const DAY_MS = 86400000;
const CLOCK_FLOOR_MS = 1796601600000;           // 7/12/2026 UTC : une horloge plus ancienne est forcement fausse
const CLOCK_TOLERANCE_MS = 5 * 60 * 1000;
const PUBLIC_MAX_MS = 31 * DAY_MS;

// resultats de verification
const OK = 0, BAD_FORMAT = 1, BAD_SIGNATURE = 2;
// resultats d'activation (memes valeurs que l'APK)
const A = { OK: 0, BAD_FORMAT: 1, BAD_SIGNATURE: 2, WRONG_DEVICE: 3, ALREADY_USED: 4, CLOCK: 5, NO_KEY: 6, DATE_PASSED: 7, OLD_TOKEN: 8, NOT_BOUND: 9, NO_NET: 10, PUBLIC_LONG: 11 };
// etat de la licence
const S = { NONE: 0, ACTIVE: 1, EXPIRED: 2, CLOCK: 3, NO_KEY: 4, TAMPERED: 5 };

function unbase32(text) {
  if (text == null) return null;
  let clean = '';
  for (const ch of String(text)) {
    if (ch === '-' || /\s/.test(ch) || ch === '\u00A0' || ch === '\u200B') continue;
    clean += ch.toUpperCase();
  }
  const n = clean.length;
  if (!n) return null;
  const out = Buffer.alloc(Math.floor(n * 5 / 8));
  let buffer = 0, bits = 0, idx = 0;
  for (let i = 0; i < n; i++) {
    const v = B32.indexOf(clean[i]);
    if (v < 0) return null;
    buffer = (buffer << 5) | v; bits += 5;
    if (bits >= 8) {
      if (idx < out.length) out[idx++] = (buffer >> (bits - 8)) & 0xFF;
      bits -= 8; buffer &= (1 << bits) - 1;
    }
  }
  return idx === out.length ? out : null;
}

function base32(buf) {
  let out = '', buffer = 0, bits = 0;
  for (const b of buf) {
    buffer = (buffer << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(buffer >> (bits - 5)) & 31]; bits -= 5; }
    buffer &= (1 << bits) - 1;
  }
  if (bits > 0) out += B32[(buffer << (5 - bits)) & 31];
  return out;
}

/** Cle publique : texte de license_pubkey.txt (Base64 d'une cle X.509 / SPKI), ou null. « NON_CONFIGUREE... » = pas de cle. */
function parsePublicKey(text) {
  try {
    const b64 = String(text || '').replace(/\s+/g, '');
    if (!b64 || b64.startsWith('NON_CONFIGUREE')) return null;
    const key = crypto.createPublicKey({ key: Buffer.from(b64, 'base64'), format: 'der', type: 'spki' });
    return key.asymmetricKeyType === 'ec' ? key : null;
  } catch (e) { return null; }
}

/** Verifie la signature et lit le jeton. Rend { code, token } (token = null si code != OK). */
function verify(pub, text) {
  const all = unbase32(text);
  if (!all || all.length !== TOKEN_LEN) return { code: BAD_FORMAT, token: null };
  const ver = all[0];
  if (![V_DURATION, V_UNTIL, V_UNTIL_AT, V_LEG_DURATION, V_LEG_UNTIL].includes(ver)) return { code: BAD_FORMAT, token: null };
  const head = all.subarray(0, HEADER_LEN), raw = all.subarray(HEADER_LEN, TOKEN_LEN);
  let ok = false;
  try { ok = crypto.verify('sha256', head, { key: pub, dsaEncoding: 'ieee-p1363' }, raw); } catch (e) { ok = false; }
  if (!ok) return { code: BAD_SIGNATURE, token: null };
  const field = (head[9] << 8) | head[10];
  const id = Buffer.from(head.subarray(1, 9)), dev = Buffer.from(head.subarray(11, 15));
  const bound = dev.some(b => b !== 0);
  if (ver === V_UNTIL_AT) {
    const units = head[8];
    if (units < 1 || units > UNITS_PER_DAY) return { code: BAD_FORMAT, token: null };
    id[7] = 0;
    return { code: OK, token: { id, absolute: true, untilEpochDay: DATE_BASE_EPOCH_DAY + field, untilUnits: units, device: dev, bound, legacy: false, days: 0 } };
  }
  if (ver === V_UNTIL || ver === V_LEG_UNTIL) {
    return { code: OK, token: { id, absolute: true, untilEpochDay: DATE_BASE_EPOCH_DAY + field, untilUnits: UNITS_PER_DAY, device: dev, bound, legacy: ver !== V_UNTIL, days: 0 } };
  }
  if (field < 1 || field > MAX_DAYS) return { code: BAD_FORMAT, token: null };
  return { code: OK, token: { id, absolute: false, untilEpochDay: 0, untilUnits: UNITS_PER_DAY, device: dev, bound, legacy: true, days: field } };      // comme l'APK : tout ce qui n'est pas v4 / v5 est « ancien »
}

// ---------------------------------------------------------------- code appareil
/** Etiquette de 4 octets derivee de l'identifiant du PC (meme algorithme que l'APK : SHA-256 de « turbobot-device:<id> »). */
function deviceTag(seed) {
  const h = crypto.createHash('sha256').update('turbobot-device:' + seed, 'utf8').digest();
  const out = Buffer.from(h.subarray(0, 4));
  if (!out[0] && !out[1] && !out[2] && !out[3]) out[3] = 1;
  return out;
}
function deviceCode(tag) {
  const h = Buffer.from(tag).toString('hex').toUpperCase();
  return 'TB-' + h.slice(0, 4) + '-' + h.slice(4, 8);
}

// ---------------------------------------------------------------- regles (LicenseLogic)
function newState() { return { exp: 0, act: 0, last: 0, net: 0, used: '' }; }

function status(s, now, floor) {
  if (!s.exp) return S.NONE;
  if (s.net >= s.exp) return S.EXPIRED;
  if (now < (floor == null ? CLOCK_FLOOR_MS : floor)) return S.CLOCK;
  if (now + CLOCK_TOLERANCE_MS < s.last) return S.CLOCK;
  if (now > s.last) s.last = now;
  return now < s.exp ? S.ACTIVE : S.EXPIRED;
}
function endMs(untilEpochDay, units, tzOffsetMs) { return untilEpochDay * DAY_MS + units * UNIT_MS - tzOffsetMs; }

function precheck(t, myTag) {
  if (t.legacy || !t.absolute) return A.OLD_TOKEN;
  if (t.bound && !Buffer.from(t.device).equals(Buffer.from(myTag))) return A.WRONG_DEVICE;
  return A.OK;
}
function activate(s, t, myTag, now, tzOffsetMs, floor) {
  if (t.legacy || !t.absolute) return A.OLD_TOKEN;
  const pub = !t.bound;
  if (!pub && !Buffer.from(t.device).equals(Buffer.from(myTag))) return A.WRONG_DEVICE;
  if (now < (floor == null ? CLOCK_FLOOR_MS : floor)) return A.CLOCK;
  if (s.exp && now + CLOCK_TOLERANCE_MS < s.last) return A.CLOCK;
  const end = endMs(t.untilEpochDay, t.untilUnits, tzOffsetMs || 0);
  if (now >= end) return A.DATE_PASSED;
  if (pub && end - now > PUBLIC_MAX_MS) return A.PUBLIC_LONG;
  s.exp = Math.max(s.exp, end); s.act = now; s.last = Math.max(s.last, now); s.net = Math.max(s.net, now);
  return A.OK;
}
function sync(s, netNow, floor) {
  if (netNow < (floor == null ? CLOCK_FLOOR_MS : floor)) return false;
  let changed = netNow > s.net;
  if (changed) s.net = netNow;
  if (netNow > s.last) { s.last = netNow; changed = true; }
  return changed;
}

// ---------------------------------------------------------------- textes
function describeActivation(code) {
  switch (code) {
    case A.OK: return 'Jeton accepté : licence activée.';
    case A.BAD_FORMAT: return 'Jeton illisible. Copiez-le en entier, sans rien ajouter.';
    case A.BAD_SIGNATURE: return 'Jeton invalide (il n’a pas été créé par l’administrateur, ou la clé publique n’est pas la bonne).';
    case A.WRONG_DEVICE: return 'Ce jeton est réservé à un autre appareil. Envoyez votre code appareil à l’administrateur.';
    case A.ALREADY_USED: return 'Ce jeton a déjà été utilisé. Demandez-en un nouveau.';
    case A.OLD_TOKEN: return 'Ce jeton est d’un ancien format : il n’est plus accepté. Demandez un nouveau jeton à l’administrateur (avec votre code appareil).';
    case A.NOT_BOUND: return 'Ce jeton n’est lié à aucun appareil : il n’est plus accepté. Envoyez votre code appareil à l’administrateur pour recevoir un jeton personnel.';
    case A.PUBLIC_LONG: return 'Ce jeton public est valable trop longtemps : il n’est pas accepté. Demandez un jeton personnel à l’administrateur.';
    case A.NO_NET: return 'Connexion Internet nécessaire pour activer le jeton (vérification de la date). Connectez-vous puis réessayez.';
    case A.DATE_PASSED: return 'Ce jeton n’est plus valable : sa date limite est dépassée. Demandez-en un nouveau.';
    case A.CLOCK: return 'L’heure du PC a été reculée. Remettez l’heure exacte puis réessayez.';
    default: return 'Clé publique de licence non installée : collez le contenu de license_pubkey.txt (même clé que l’APK) dans l’onglet Licence.';
  }
}
function formatRemaining(ms) {
  const min = Math.floor(ms / 60000), d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60;
  if (d > 0) return d + ' j ' + h + ' h';
  if (h > 0) return h + ' h ' + m + ' min';
  return Math.max(1, m) + ' min';
}
function formatDate(ms) {
  const d = new Date(ms), p = n => (n < 10 ? '0' : '') + n;
  return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

// ---------------------------------------------------------------- heure en ligne
const NET_HOSTS = ['https://www.google.com/', 'https://www.cloudflare.com/', 'https://github.com/'];
function fetchOne(url, timeout) {
  return new Promise(resolve => {
    try {
      const https = require('https');
      const req = https.request(url, { method: 'HEAD', timeout, headers: { Connection: 'close' } }, res => {
        res.resume();
        const t = Date.parse(res.headers.date || '');
        resolve(Number.isFinite(t) ? t : -1);
      });
      req.on('error', () => resolve(-1)); req.on('timeout', () => { req.destroy(); resolve(-1); });
      req.end();
    } catch (e) { resolve(-1); }
  });
}
/** Heure du serveur (ms epoch) lue dans l'en-tete « Date » d'un serveur HTTPS public ; -1 si aucun ne repond. Aucune donnee personnelle envoyee (HEAD). */
async function netTime(hosts, timeout) {
  for (const h of (hosts || NET_HOSTS)) { const t = await fetchOne(h, timeout || 5000); if (t > 0) return t; }
  return -1;
}

// ---------------------------------------------------------------- gestionnaire (fichier JSON scelle)
/** dir = dossier de donnees ; opts : { pubKeyText, machineId, now(), netTime(), tz() , floor } (tout est injectable pour les tests). */
function Manager(o) {
  this.fs = require('fs'); this.path = require('path');
  this.file = this.path.join(o.dir, 'licence.json');
  this.keyFile = this.path.join(o.dir, 'license_pubkey.txt');
  this.bundledKeyText = o.pubKeyText || '';
  this.machineId = o.machineId;
  this.nowFn = o.now || Date.now;
  this.netFn = o.netTime || netTime;
  this.tzFn = o.tz || (t => -new Date(t).getTimezoneOffset() * 60000);
  this.floor = o.floor;
  this.salt = o.salt || 'prbot-pc-licence-v1';
  this.syncing = false; this.nextSyncAt = 0;
}
const M = Manager.prototype;
M.tag = function () { return deviceTag(this.machineId); };
M.deviceCode = function () { return deviceCode(this.tag()); };
M.keyText = function () {
  try { const t = this.fs.readFileSync(this.keyFile, 'utf8'); if (parsePublicKey(t)) return t; } catch (e) { /* ignore */ }
  return this.bundledKeyText;
};
M.publicKey = function () { return parsePublicKey(this.keyText()); };
M.hasKey = function () { return !!this.publicKey(); };
/** Installe la cle publique collee par l'utilisateur (contenu de license_pubkey.txt). Rend true si elle est valide. */
M.setKey = function (text) {
  if (!parsePublicKey(text)) return false;
  this.fs.mkdirSync(this.path.dirname(this.keyFile), { recursive: true });
  this.fs.writeFileSync(this.keyFile, String(text).trim() + '\n', 'utf8');
  return true;
};
M.seal = function (s) {
  const data = s.exp + '|' + s.act + '|' + s.last + '|' + s.used + '|' + this.deviceCode() + (s.net ? '|net' + s.net : '') + '|' + this.salt;
  return crypto.createHash('sha256').update(data, 'utf8').digest('hex').slice(0, 32);
};
M.load = function () {
  let j;
  try { j = JSON.parse(this.fs.readFileSync(this.file, 'utf8')); } catch (e) { return null; }
  if (!j || typeof j !== 'object') return null;
  const s = { exp: +j.exp || 0, act: +j.act || 0, last: +j.last || 0, net: +j.net || 0, used: String(j.used || '') };
  return { v: s, tampered: j.mac !== this.seal(s) };
};
M.save = function (s) {
  this.fs.mkdirSync(this.path.dirname(this.file), { recursive: true });
  this.fs.writeFileSync(this.file, JSON.stringify({ exp: s.exp, act: s.act, last: s.last, net: s.net, used: s.used, mac: this.seal(s) }), 'utf8');
};
M.status = function () {
  if (!this.hasKey()) return S.NO_KEY;
  const st = this.load();
  if (!st) return S.NONE;
  if (st.tampered) return S.TAMPERED;
  const before = st.v.last;
  const r = status(st.v, this.nowFn(), this.floor);
  if (st.v.last > before + 60000) this.save(st.v);
  return r;
};
M.isActive = function () { return this.status() === S.ACTIVE; };
M.expiresAt = function () { const st = this.load(); return st ? st.v.exp : 0; };
M.remainingMs = function () { return Math.max(0, this.expiresAt() - this.nowFn()); };
/** Active un jeton (lit l'heure en ligne). Rend un code A.*. */
M.activate = async function (text) {
  const pk = this.publicKey();
  if (!pk) return A.NO_KEY;
  const r = verify(pk, text);
  if (r.code === BAD_FORMAT) return A.BAD_FORMAT;
  if (r.code !== OK) return A.BAD_SIGNATURE;
  const pre = precheck(r.token, this.tag());
  if (pre !== A.OK) return pre;
  const netNow = await this.netFn();
  if (!(netNow > 0)) return A.NO_NET;
  let st = this.load();
  if (!st || st.tampered) st = { v: newState(), tampered: false };
  const res = activate(st.v, r.token, this.tag(), netNow, this.tzFn(netNow), this.floor);
  if (res === A.OK) this.save(st.v);
  return res;
};
/** Releve l'heure en ligne (au plus toutes les 30 min, 10 min apres un echec) et la memorise : une horloge reculee ne redonne pas de jours. */
M.syncAsync = function () {
  const t = Date.now();
  if (this.syncing || t < this.nextSyncAt) return Promise.resolve(false);
  const st = this.load();
  if (!st || st.tampered || !st.v.exp) return Promise.resolve(false);
  this.syncing = true; this.nextSyncAt = t + 10 * 60000;
  return Promise.resolve(this.netFn()).then(net => {
    this.syncing = false;
    if (net > 0) {
      this.nextSyncAt = Date.now() + 30 * 60000;
      const s2 = this.load();
      if (s2 && !s2.tampered && sync(s2.v, net, this.floor)) this.save(s2.v);
      return true;
    }
    return false;
  }, () => { this.syncing = false; return false; });
};
/** Resume pour l'interface. */
M.info = function () {
  const st = this.status(), exp = this.expiresAt();
  const names = ['NONE', 'ACTIVE', 'EXPIRED', 'CLOCK', 'NO_KEY', 'TAMPERED'];
  let text;
  switch (st) {
    case S.ACTIVE: text = 'Licence active · il reste ' + formatRemaining(this.remainingMs()) + ' (jusqu’au ' + formatDate(exp) + ')'; break;
    case S.EXPIRED: text = 'Licence expirée le ' + formatDate(exp) + ' : entrez un nouveau jeton.'; break;
    case S.CLOCK: text = 'L’heure du PC semble reculée : remettez l’heure exacte.'; break;
    case S.TAMPERED: text = 'Données de licence altérées : entrez de nouveau votre jeton.'; break;
    case S.NO_KEY: text = 'Clé publique non installée (voir plus bas).'; break;
    default: text = 'Aucune licence : entrez un jeton (ou demandez-en un sur WhatsApp / Telegram).';
  }
  return { status: st, name: names[st], active: st === S.ACTIVE, text, expiresAt: exp, remainingMs: this.remainingMs(), deviceCode: this.deviceCode(), hasKey: this.hasKey() };
};

/** Identifiant stable de ce PC (Windows : MachineGuid ; Linux/Mac : machine-id) ; sinon un identifiant aleatoire memorise. */
function machineId(dir) {
  const fs = require('fs'), path = require('path');
  try {
    if (process.platform === 'win32') {
      const out = require('child_process').execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'], { encoding: 'utf8', windowsHide: true, timeout: 4000 });
      const m = /MachineGuid\s+REG_SZ\s+([0-9a-fA-F-]{8,})/.exec(out);
      if (m) return 'win:' + m[1].toLowerCase();
    } else if (process.platform === 'darwin') {
      const out = require('child_process').execFileSync('ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice'], { encoding: 'utf8', timeout: 4000 });
      const m = /"IOPlatformUUID"\s*=\s*"([0-9A-Fa-f-]+)"/.exec(out);
      if (m) return 'mac:' + m[1].toLowerCase();
    } else {
      for (const f of ['/etc/machine-id', '/var/lib/dbus/machine-id']) { try { const t = fs.readFileSync(f, 'utf8').trim(); if (t) return 'lin:' + t; } catch (e) { /* ignore */ } }
    }
  } catch (e) { /* ignore */ }
  const f = path.join(dir, 'device-id.txt');
  try { const t = fs.readFileSync(f, 'utf8').trim(); if (t) return 'rnd:' + t; } catch (e) { /* ignore */ }
  const id = crypto.randomUUID();
  try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f, id + '\n'); } catch (e) { /* ignore */ }
  return 'rnd:' + id;
}

module.exports = { A, S, OK, BAD_FORMAT, BAD_SIGNATURE, TOKEN_LEN, unbase32, base32, parsePublicKey, verify, deviceTag, deviceCode, newState, status, precheck, activate, sync,
  endMs, describeActivation, formatRemaining, formatDate, netTime, Manager, machineId, CLOCK_FLOOR_MS, CLOCK_TOLERANCE_MS, PUBLIC_MAX_MS, DAY_MS };
