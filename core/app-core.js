/* PR Bot PC : le « contrôleur » de l'application (sans Electron : testable avec un vrai navigateur).
 * Réglages, licence (jeton), liens WhatsApp / Telegram, ouverture du navigateur, connexion CDP et cycle de vie du robot.
 * main.js ne fait que relier ceci aux fenêtres Electron (IPC). */
'use strict';
const fs = require('fs'), path = require('path');
const Settings = require('./settings.js');
const Lic = require('./license.js');

// Contact de l'administrateur (les mêmes que dans l'APK : MainActivity.CONTACT_NUMBER / TELEGRAM_USER)
const CONTACT = { whatsapp: '261322064574', telegram: 'afreebotelegram' };
const ALLOWED_HOSTS = ['wa.me', 't.me'];

function today() { const d = new Date(), p = n => (n < 10 ? '0' : '') + n; return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()); }
function readJson(f, def) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return def; } }
function writeJson(f, o) { try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o, null, 1), 'utf8'); } catch (e) { /* ignore */ } }

/**
 * deps : { dir, B (core/browser.js), CdpAdapter, Bot, clipboard: { read, write }, openExternal(url), emit(channel, data),
 *          port, prUrl, igUrl, prHost, igHost, pubKeyText, machineId, now, netTime, version, rnd, botExtra (options du robot pour les tests) }
 */
function AppCore(d) {
  this.d = Object.assign({ port: 9222, prUrl: 'https://pr.social/tasks', igUrl: 'https://www.instagram.com/', prHost: 'pr.social', igHost: 'instagram.com',
    emit: () => {}, now: Date.now, botExtra: {} }, d);
  this.dir = d.dir;
  this.settings = Settings.normalize(readJson(path.join(this.dir, 'settings.json'), {}));
  this.counters = readJson(path.join(this.dir, 'counters.json'), { day: today(), count: 0, total: 0 });
  this.rollDay();
  this.lic = new Lic.Manager({ dir: this.dir, machineId: d.machineId || Lic.machineId(this.dir), pubKeyText: d.pubKeyText || '', now: d.now, netTime: d.netTime });
  this.bot = null; this.link = null; this.adapter = null; this.lastDone = 0; this.licCheckAt = 0; this.starting = false;
}
const C = AppCore.prototype;

C.emit = function (ch, data) { try { this.d.emit(ch, data); } catch (e) { /* ignore */ } };
C.note = function (msg) { this.emit('note', msg); };
C.rollDay = function () { if (this.counters.day !== today()) { this.counters.day = today(); this.counters.count = 0; this.saveCounters(); } };
C.saveCounters = function () { writeJson(path.join(this.dir, 'counters.json'), this.counters); };
C.remainingToday = function () { this.rollDay(); return this.settings.maxPerDay > 0 ? Math.max(0, this.settings.maxPerDay - this.counters.count) : null; };

C.contactMessage = function () { return 'Bonjour, je souhaite obtenir un jeton TurboPR PC.\nCode appareil : ' + this.lic.deviceCode(); };

C.getAll = async function () {
  this.rollDay();
  return {
    version: this.d.version || '', settings: this.settings, defaults: Settings.DEFAULTS, speedNames: Settings.SPEED_NAMES, networks: Settings.NETWORKS,
    license: this.lic.info(), contact: { whatsapp: CONTACT.whatsapp, telegram: CONTACT.telegram },
    browser: await this.browserStatus(), bot: this.bot ? this.bot.state() : null, running: !!(this.bot && this.bot.running),
    today: this.counters.count, total: this.counters.total
  };
};

// ------------------------------------------------------------------ paramètres
C.saveSettings = function (patch) {
  const prev = this.settings;
  this.settings = Settings.normalize(Object.assign({}, prev, patch || {}));
  writeJson(path.join(this.dir, 'settings.json'), this.settings);
  this.applyLive();
  this.emit('settings', this.settings);
  return this.settings;
};
C.applyLive = function () {
  if (this.adapter) this.adapter.o.cursor = !!this.settings.cursor;
  if (this.bot && this.bot.running) {
    const o = Settings.botOptions(this.settings, this.remainingToday());
    for (const k of ['follow', 'like', 'speed', 'gapMin', 'gapMax', 'pauseEvery', 'pauseMin', 'pauseMax']) this.bot.o[k] = o[k];
    const rem = this.remainingToday();
    this.bot.o.maxTasks = rem == null ? 0 : this.bot.stats.done + Math.max(0, rem);
    Object.assign(this.bot.o, this.d.botExtra);       // (tests) options imposées
  }
};

// ------------------------------------------------------------------ licence
C.licenseInfo = function () { return this.lic.info(); };
C.activateToken = async function (text) {
  const code = await this.lic.activate(text);
  const info = this.lic.info();
  this.emit('license', info);
  return { ok: code === Lic.A.OK, code, message: Lic.describeActivation(code), info };
};
C.setLicenseKey = function (text) {
  const ok = this.lic.setKey(text);
  const info = this.lic.info();
  this.emit('license', info);
  return { ok, message: ok ? 'Clé publique installée.' : 'Clé invalide : collez tout le contenu de license_pubkey.txt (une longue ligne en Base64).', info };
};
/** WhatsApp : message (avec le code appareil) déjà écrit dans la discussion. Telegram : un lien ne peut pas pré-écrire le message : il est copié (à coller). */
C.contact = async function (kind) {
  const msg = this.contactMessage();
  let url;
  if (kind === 'whatsapp') url = 'https://wa.me/' + CONTACT.whatsapp + '?text=' + encodeURIComponent(msg);
  else if (kind === 'telegram') { url = 'https://t.me/' + CONTACT.telegram; await this.copy(msg); }
  else return { ok: false, message: 'Contact inconnu.' };
  let host = ''; try { host = new URL(url).host; } catch (e) { /* ignore */ }
  if (!ALLOWED_HOSTS.includes(host)) return { ok: false, message: 'Lien refusé.' };
  try { await this.d.openExternal(url); } catch (e) { return { ok: false, message: 'Impossible d’ouvrir le lien.', url }; }
  return { ok: true, url, copied: kind === 'telegram', message: kind === 'telegram' ? 'Message copié : collez-le dans Telegram.' : 'WhatsApp ouvert avec votre code appareil.' };
};
C.copy = async function (t) { try { await this.d.clipboard.write(String(t || '')); return true; } catch (e) { return false; } };

// ------------------------------------------------------------------ navigateur
C.browserStatus = async function () {
  const B = this.d.B;
  let up = false; try { up = await B.isUp(this.d.port); } catch (e) { /* ignore */ }
  const f = B.findBrowser(this.settings.browser) || B.findBrowser('auto');
  return { up, found: f ? f.name : '' };
};
C.openBrowser = async function () {
  try {
    const r = await this.d.B.open({ port: this.d.port, profileDir: path.join(this.dir, 'navigateur-profil'), pref: this.settings.browser, urls: [this.d.prUrl, this.d.igUrl], exe: this.d.exe, args: this.d.browserArgs });
    const message = r.started ? 'Navigateur ouvert (' + r.name + ') : connectez-vous à PR.SOCIAL et à Instagram (Cloudflare : validez-le vous-même), puis cliquez sur ▶ Démarrer.' : 'Le navigateur est déjà ouvert.';
    this.note(message);
    return { ok: true, started: r.started, name: r.name || '', message };
  } catch (e) { this.note(e.message); return { ok: false, message: e.message }; }
};

// ------------------------------------------------------------------ robot
C.detach = async function () {
  try { if (this.adapter) this.adapter.dispose(); } catch (e) { /* ignore */ }
  try { if (this.link && this.link.browser) await this.link.browser.close(); } catch (e) { /* ignore */ }   // déconnexion seulement : le navigateur reste ouvert
  this.adapter = null; this.link = null;
};
C.onBotUpdate = function (st) {
  const done = st.stats.done;
  if (done > this.lastDone) {
    this.rollDay(); this.counters.count += done - this.lastDone; this.counters.total += done - this.lastDone; this.saveCounters();
    this.lastDone = done;
    this.applyLive();
  }
  this.checkLicense(false);
  this.emit('state', Object.assign({}, st, { today: this.counters.count, total: this.counters.total }));
};
/** La licence est revérifiée pendant que le robot tourne (expiration, horloge reculée) : à chaque mise à jour et toutes les 10 s même si le robot attend. */
C.checkLicense = function (force) {
  const t = this.d.now();
  if (!(this.bot && this.bot.running)) return;
  if (!force && t - this.licCheckAt < (this.d.licenseCheckMs || 10000)) return;
  this.licCheckAt = t;
  if (!this.lic.isActive()) { this.bot.stop('Licence expirée ou invalide'); this.emit('license', this.lic.info()); this.emit('state', this.bot.state()); }
  else this.lic.syncAsync();
};
C.start = async function () {
  if (this.bot && this.bot.running) return { ok: false, message: 'Le robot tourne déjà.' };
  if (this.starting) return { ok: false, message: 'Démarrage en cours…' };
  const s = this.settings;
  if (!this.lic.isActive()) {
    const info = this.lic.info();
    return { ok: false, needLicense: true, message: 'Licence requise : ' + info.text };
  }
  if (!(s.netIg && (s.kindFollow || s.kindLike))) return { ok: false, message: 'Cochez Instagram et au moins « Abonnement » ou « J’aime ».' };
  const rem = this.remainingToday();
  if (rem === 0) return { ok: false, message: 'Limite du jour atteinte (' + s.maxPerDay + ' tâches). Changez-la dans Réglages.' };
  if (!(await this.d.B.isUp(this.d.port))) return { ok: false, message: 'Ouvrez d’abord le navigateur (bouton « 1 · Ouvrir le navigateur »).' };
  this.starting = true;
  try {
    await this.detach();
    this.link = await this.d.B.attach({ port: this.d.port, prUrl: this.d.prUrl, igUrl: this.d.igUrl, prHost: this.d.prHost, igHost: this.d.igHost });
    this.adapter = await new this.d.CdpAdapter(this.link.context, this.link.pages, { prHost: this.d.prHost, cursor: !!s.cursor, rnd: this.d.rnd || Math.random,
      readClipboard: async () => this.d.clipboard.read(), log: () => {} }).prepare();
    const o = Object.assign({ prUrl: this.d.prUrl, prHost: this.d.prHost, igHost: this.d.igHost }, Settings.botOptions(s, rem), this.d.botExtra, { onUpdate: st => this.onBotUpdate(st) });
    if (this.d.rnd) o.rnd = this.d.rnd;
    this.lastDone = 0; this.licCheckAt = this.d.now();
    clearInterval(this.licTimer); this.licTimer = setInterval(() => this.checkLicense(true), this.d.licenseCheckMs || 10000); if (this.licTimer.unref) this.licTimer.unref();
    const bot = this.bot = new this.d.Bot(this.adapter, o);
    bot.run().then(async () => { clearInterval(this.licTimer); this.emit('state', Object.assign({}, bot.state(), { today: this.counters.count, total: this.counters.total })); await this.detach(); this.emit('ended', { stats: bot.stats, status: bot.status }); });
    return { ok: true };
  } catch (e) {
    await this.detach();
    return { ok: false, message: 'Connexion au navigateur impossible : ' + e.message };
  } finally { this.starting = false; }
};
C.pause = function () { if (this.bot && this.bot.running) { this.bot.pause(); this.emit('state', this.bot.state()); } return true; };
C.resume = function () { if (this.bot && this.bot.running) { this.bot.resume(); this.emit('state', this.bot.state()); } return true; };
C.stop = function () { if (this.bot && this.bot.running) { this.bot.stop('Arrêté par l’utilisateur'); this.emit('state', this.bot.state()); } return true; };
C.shutdown = async function () { clearInterval(this.licTimer); if (this.bot && this.bot.running) this.bot.stop('fenêtre fermée'); await this.detach(); };

module.exports = { AppCore, CONTACT };
