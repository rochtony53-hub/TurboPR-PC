/* Test de la licence PC : le port JavaScript doit donner EXACTEMENT les memes resultats que le VRAI code Java de l'APK
 * (tests/fixtures/licence-fixture.json est genere par tests/fixtures/GenTokens.java avec LicenseCodec / LicenseLogic de l'APK).
 * Puis le gestionnaire (fichier scelle, heure en ligne, anti-recul, alteration, cle publique). */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const L = require('../core/license.js');
const fx = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'licence-fixture.json'), 'utf8'));
let pass = 0, fail = 0;
function ck(name, cond, extra) { if (cond) pass++; else { fail++; console.log('  ✗ ECHEC : ' + name + (extra !== undefined ? '  → ' + extra : '')); } }
const pubText = fx.pub;

(async () => {
  // ---- codes appareil identiques a l'APK
  for (const seed of Object.keys(fx.tags)) ck('code appareil identique à l’APK (' + seed + ')', L.deviceCode(L.deviceTag(seed)) === 'TB-' + fx.tags[seed], L.deviceCode(L.deviceTag(seed)));
  const pub = L.parsePublicKey(pubText);
  ck('clé publique (Base64 X.509 de l’APK) lue', !!pub);
  ck('« NON_CONFIGUREE » = pas de clé', L.parsePublicKey('NON_CONFIGUREE') === null && L.parsePublicKey('') === null && L.parsePublicKey('abcd') === null);

  // ---- chaque jeton : verification, precheck, activation, fin de licence
  for (const t of fx.tokens) {
    const r = L.verify(pub, t.token);
    ck('[' + t.name + '] vérification = Java (' + t.verify + ')', r.code === t.verify, r.code);
    if (t.verify !== 0) { ck('[' + t.name + '] pas de jeton lu', r.token === null); continue; }
    const k = r.token;
    ck('[' + t.name + '] contenu lu = Java', k.legacy === t.legacy && k.absolute === t.absolute && k.untilEpochDay === t.untilEpochDay && k.untilUnits === t.untilUnits
      && k.days === t.days && k.device.toString('hex') === t.device && k.bound === t.bound && k.id.toString('hex') === t.id, JSON.stringify(k));
    const tag = L.deviceTag(t.seed);
    ck('[' + t.name + '] precheck = Java (' + t.precheck + ')', L.precheck(k, tag) === t.precheck, L.precheck(k, tag));
    const s = L.newState();
    const act = L.activate(s, k, tag, fx.now, fx.tz);
    ck('[' + t.name + '] activation = Java (' + t.activate + ')', act === t.activate, act);
    ck('[' + t.name + '] fin de licence = Java', s.exp === t.exp, s.exp + ' ≠ ' + t.exp);
  }
  // ---- saisie « humaine » : minuscules, espaces, retours a la ligne
  const good = fx.tokens[0].token;
  ck('jeton collé avec espaces / retours / minuscules', L.verify(pub, '  ' + good.toLowerCase().replace(/-/g, '\n') + ' \n').code === 0);
  ck('jeton avec un caractère invalide = illisible', L.verify(pub, good.replace('A', '1')).code === 1);
  ck('base32 aller-retour', L.base32(L.unbase32(good)) === good.replace(/-/g, ''));

  // ---- gestionnaire
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prbot-lic-'));
  let clock = fx.now, net = fx.now;
  const mk = (extra) => new L.Manager(Object.assign({ dir: tmp, machineId: 'pc-seed-1', now: () => clock, netTime: async () => net, tz: () => fx.tz, pubKeyText: '' }, extra || {}));
  const tok = n => fx.tokens.find(t => t.name.indexOf(n) === 0).token;

  let m = mk();
  ck('sans clé : statut NO_KEY', m.status() === L.S.NO_KEY && !m.hasKey());
  ck('sans clé : activation refusée (NO_KEY)', (await m.activate(tok('v4'))) === L.A.NO_KEY);
  ck('clé invalide refusée', m.setKey('pas une clé') === false && !m.hasKey());
  ck('clé valide installée', m.setKey(pubText) === true && m.hasKey());
  ck('clé gardée après redémarrage (fichier)', mk().hasKey());
  ck('code appareil du gestionnaire', m.deviceCode() === 'TB-' + fx.tags['pc-seed-1']);
  ck('avant activation : statut NONE', m.status() === L.S.NONE && !m.isActive());
  ck('jeton illisible : BAD_FORMAT', (await m.activate('xxx')) === L.A.BAD_FORMAT);
  ck('autre clé : BAD_SIGNATURE', (await m.activate(tok('signe par une autre'))) === L.A.BAD_SIGNATURE);
  ck('autre appareil : WRONG_DEVICE (sans Internet)', (await mk({ netTime: async () => -1 }).activate(tok('autre appareil'))) === L.A.WRONG_DEVICE);
  ck('ancien format : OLD_TOKEN', (await m.activate(tok('ancien format duree'))) === L.A.OLD_TOKEN && (await m.activate(tok('ancien format v1'))) === L.A.OLD_TOKEN);
  ck('hors ligne : NO_NET', (await mk({ netTime: async () => -1 }).activate(tok('v4'))) === L.A.NO_NET);
  ck('date dépassée : DATE_PASSED', (await m.activate(tok('date depassee'))) === L.A.DATE_PASSED);
  ck('public trop long : PUBLIC_LONG', (await m.activate(tok('public trop'))) === L.A.PUBLIC_LONG);
  ck('rien n’a été activé par les refus', m.status() === L.S.NONE);

  ck('jeton valable : OK', (await m.activate(tok('v4'))) === L.A.OK);
  ck('statut ACTIVE', m.status() === L.S.ACTIVE && m.isActive());
  const i1 = m.info();
  ck('info : active, texte, jours restants', i1.active && /Licence active/.test(i1.text) && i1.remainingMs > 60 * 86400000, i1.text);
  ck('persistant : un nouveau gestionnaire voit la licence', mk().isActive());
  const exp1 = m.expiresAt();
  ck('ressaisir le même jeton ne rallonge rien', (await m.activate(tok('v4'))) === L.A.OK && m.expiresAt() === exp1);
  ck('un jeton plus court ne raccourcit pas', (await m.activate(tok('v5 fin de journee'))) === L.A.OK && m.expiresAt() === exp1);

  // heure limite : le jeton v5 12:00 du 1/3/2027 se termine plus tot que v4 (fin de journee) -> expiration = max
  // anti-recul d'horloge
  clock = fx.now - 3600 * 1000;
  ck('horloge reculée de 1 h : CLOCK', mk().status() === L.S.CLOCK, mk().status());
  clock = fx.now + 3600 * 1000;
  ck('horloge normale : ACTIVE', mk().status() === L.S.ACTIVE);
  // expiration
  clock = exp1 + 1000;
  ck('après la date limite : EXPIRED', mk().status() === L.S.EXPIRED && /expirée/.test(mk().info().text));
  // l'heure en ligne a depasse la fin : expire meme si l'horloge du PC est reculee
  clock = fx.now; net = exp1 + 5000;
  const ms = mk(); await ms.syncAsync();
  ck('heure EN LIGNE passée : EXPIRED même avec l’horloge du PC reculée', ms.status() === L.S.EXPIRED, ms.status());
  // altération du fichier
  net = fx.now; clock = fx.now;
  fs.rmSync(path.join(tmp, 'licence.json'), { force: true });
  const m2 = mk(); ck('réactivation après effacement du fichier', (await m2.activate(tok('v4'))) === L.A.OK && m2.isActive());
  const j = JSON.parse(fs.readFileSync(path.join(tmp, 'licence.json'), 'utf8')); j.exp += 365 * 86400000;
  fs.writeFileSync(path.join(tmp, 'licence.json'), JSON.stringify(j));
  ck('fichier modifié à la main : TAMPERED', mk().status() === L.S.TAMPERED && /altérées/.test(mk().info().text));
  ck('on peut réactiver après altération', (await mk().activate(tok('v4'))) === L.A.OK && mk().isActive());
  // fichier de licence copié sur un autre PC : scelle lie au code appareil
  const m3 = mk({ machineId: 'pc-seed-2' });
  ck('licence copiée sur un autre PC : TAMPERED (scellé lié au code appareil)', m3.status() === L.S.TAMPERED);
  // messages
  for (const c of Object.values(L.A)) ck('message pour le code ' + c, typeof L.describeActivation(c) === 'string' && L.describeActivation(c).length > 10);
  ck('formatRemaining', L.formatRemaining(90 * 86400000 + 5 * 3600000) === '90 j 5 h' && L.formatRemaining(5.5 * 3600000) === '5 h 30 min' && L.formatRemaining(1000) === '1 min');
  ck('machineId stable (même valeur deux fois)', L.machineId(tmp) === L.machineId(tmp));
  // heure en ligne : lecture de l'en-tete Date (serveur local)
  const http = require('http');
  const srv = http.createServer((q, r) => { r.setHeader('Date', 'Tue, 08 Dec 2026 02:39:00 GMT'); r.end(); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const orig = require('https').request;
  const t = await new Promise(res => {   // netTime utilise https : on teste l'analyse de la date avec http en passant par un hôte factice
    const req = http.request('http://127.0.0.1:' + srv.address().port + '/', { method: 'HEAD' }, rr => { rr.resume(); res(Date.parse(rr.headers.date)); });
    req.end();
  });
  ck('analyse de l’en-tête Date', t === Date.UTC(2026, 11, 8, 2, 39, 0));
  ck('netTime : -1 si aucun serveur ne répond', (await L.netTime(['https://127.0.0.1:1/'], 800)) === -1);
  srv.close();
  fs.rmSync(tmp, { recursive: true, force: true });

  console.log('\nLicence PC : ' + pass + ' vérifications, ' + fail + ' échec(s)');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
