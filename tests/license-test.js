/* Tests de la licence PC : jetons crees par le VRAI LicenseCodec Java de TurboBot (cle de TEST, voir tests/java/LicenseGen.java),
 * verifies par core/license.js. Aucune vraie cle n'est utilisee ici. */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const Lic = require('../core/license.js');
const V = JSON.parse(fs.readFileSync(path.join(__dirname, 'vectors', 'license-vectors.json'), 'utf8'));
let pass = 0, fail = 0;
function ck(name, cond, extra) { if (cond) pass++; else { fail++; console.log('  ✗ ECHEC : ' + name + (extra !== undefined ? '  → ' + extra : '')); } }
const tok = n => V.tokens.find(t => t.name === n).token;
const DAY = 86400000;
const t0 = Date.UTC(2026, 11, 20, 10, 0, 0);           // 20/12/2026 10:00 UTC
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'lic-'));
function mk(o) {
  o = o || {}; const clock = { now: o.now || t0, net: o.net === undefined ? (o.now || t0) : o.net };
  const m = new Lic.LicenseManager({ dir: o.dir || tmp(), pubkeyB64: o.pubkeyB64 === undefined ? V.pubkey : o.pubkeyB64, seed: o.seed || V.seeds.dev1,
    now: () => clock.now, netTime: async () => clock.net, tzOffsetMs: () => 0 });
  return { m, clock };
}

(async () => {
  // ---- code appareil identique a Java
  ck('étiquette appareil dev1 = Java', Lic.deviceTag(V.seeds.dev1).toString('hex') === V.tags.dev1, Lic.deviceTag(V.seeds.dev1).toString('hex') + ' vs ' + V.tags.dev1);
  ck('étiquette appareil dev2 = Java', Lic.deviceTag(V.seeds.dev2).toString('hex') === V.tags.dev2);
  ck('code appareil « A1B2-C3D4 » = Java', Lic.deviceCode(Lic.deviceTag(V.seeds.dev1)) === V.codes.dev1);
  ck('code affiché au client : TB- + code', mk().m.deviceCode() === 'TB-' + V.codes.dev1, mk().m.deviceCode());
  ck('étiquette jamais tout à zéro', Lic.deviceTag('x').some(b => b !== 0));

  // ---- lecture / signature (Java → JS)
  const crypto = require('crypto');
  const pub = crypto.createPublicKey({ key: Buffer.from(V.pubkey, 'base64'), format: 'der', type: 'spki' });
  let r = Lic.verify(pub, tok('until_2030_dev1'));
  ck('jeton « date limite » : signature Java acceptée', r.code === 0 && r.token.absolute && !r.token.legacy);
  ck('date limite lue = 01/01/2030', r.token && r.token.untilEpochDay === Date.UTC(2030, 0, 1) / DAY, r.token && r.token.untilEpochDay);
  ck('appareil lu = dev1', r.token && r.token.device.toString('hex') === V.tags.dev1);
  r = Lic.verify(pub, tok('untilAt_2027-03-10_12h_dev1'));
  ck('jeton « date + heure » : 72 tranches = 12 h', r.code === 0 && r.token.untilUnits === 72 && r.token.untilEpochDay === Date.UTC(2027, 2, 10) / DAY);
  r = Lic.verify(pub, tok('signed_by_other_key')); ck('signé par une autre clé : refusé', r.code === Lic.A_BAD_SIGNATURE && !r.token, r.code);
  const good = tok('until_2030_dev1');
  const flipped = good.slice(0, 20) + (good[20] === 'A' ? 'B' : 'A') + good.slice(21);
  r = Lic.verify(pub, flipped); ck('un caractère modifié : refusé', r.code !== 0, r.code);
  r = Lic.verify(pub, good.toLowerCase().replace(/-/g, ' ')); ck('minuscules / espaces au lieu de tirets : accepté', r.code === 0);
  r = Lic.verify(pub, 'n’importe quoi'); ck('texte quelconque : format illisible', r.code === Lic.A_BAD_FORMAT || r.code === 1);
  r = Lic.verify(pub, ''); ck('texte vide : format illisible', r.code === 1);
  r = Lic.verify(pub, good + 'AAAA'); ck('jeton trop long : format illisible', r.code === 1);
  ck('base32 aller-retour', Lic.base32(Lic.unbase32(good)) === good.replace(/-/g, ''));

  // ---- activation
  let a = mk(); ck('sans activation : « licence requise »', a.m.status() === Lic.NONE && !a.m.isActive());
  let res = await a.m.activate(tok('until_2030_dev1'));
  ck('jeton valide : accepté', res.ok && res.code === Lic.A_OK, res.message);
  ck('licence ACTIVE', a.m.status() === Lic.ACTIVE && a.m.isActive());
  ck('fin = 2030-01-01 fin de journée (UTC)', a.m.expiresAt() === Date.UTC(2030, 0, 2), a.m.expiresAt());
  ck('info : titre et texte comme l’APK', /Jeton actif/.test(a.m.info().title) && /Expire le 02\/01\/2030|Expire le 01\/01\/2030/.test(a.m.info().text) && a.m.info().color === 'green', a.m.info().text);
  ck('info : code appareil fourni', a.m.info().device === 'TB-' + V.codes.dev1);
  ck('gateMessage vide quand active', a.m.gateMessage() === '');
  // ressaisie du meme jeton : ne rallonge rien
  const e1 = a.m.expiresAt(); await a.m.activate(tok('until_2030_dev1')); ck('même jeton : ne rallonge rien', a.m.expiresAt() === e1);

  a = mk(); res = await a.m.activate(tok('until_2030_dev2')); ck('jeton d’un autre appareil : refusé', res.code === Lic.A_WRONG_DEVICE && /autre appareil/.test(res.message), res.code);
  a = mk({ net: -1 }); res = await a.m.activate(tok('until_2030_dev2')); ck('autre appareil : message exact même sans Internet', res.code === Lic.A_WRONG_DEVICE);
  a = mk({ net: -1 }); res = await a.m.activate(tok('until_2030_dev1')); ck('sans Internet : activation impossible', res.code === Lic.A_NO_NET && a.m.status() === Lic.NONE, res.code);
  a = mk(); res = await a.m.activate(tok('public_2027-01-10')); ck('jeton public (21 jours) : accepté', res.ok, res.message);
  a = mk(); res = await a.m.activate(tok('public_2027-06-01_too_long')); ck('jeton public trop long : refusé', res.code === Lic.A_PUBLIC_LONG, res.code);
  a = mk(); res = await a.m.activate(tok('duration_v3_dev1')); ck('ancien format « durée » : refusé', res.code === Lic.A_OLD_TOKEN, res.code);
  a = mk(); res = await a.m.activate(tok('legacy_until_v2_dev1')); ck('ancien format génération 1 : refusé', res.code === Lic.A_OLD_TOKEN, res.code);
  a = mk(); res = await a.m.activate(tok('until_2026-12-10_dev1_passed')); ck('date dépassée : refusé', res.code === Lic.A_DATE_PASSED, res.code);
  a = mk(); res = await a.m.activate(tok('signed_by_other_key')); ck('autre clé : « invalide »', res.code === Lic.A_BAD_SIGNATURE && /invalide/.test(res.message));
  a = mk(); res = await a.m.activate('abc'); ck('texte illisible : message', res.code === Lic.A_BAD_FORMAT && /illisible/.test(res.message));
  a = mk({ pubkeyB64: 'NON_CONFIGUREE' }); res = await a.m.activate(good); ck('clé non configurée : verrouillé', res.code === Lic.A_NO_KEY && a.m.status() === Lic.NO_KEY && !a.m.isActive() && /assets/.test(a.m.info().text), res.code);
  a = mk({ pubkeyB64: '' }); ck('clé absente : verrouillé', a.m.status() === Lic.NO_KEY);
  a = mk({ pubkeyB64: 'pas-une-cle' }); ck('clé illisible : verrouillé (pas d’exception)', a.m.status() === Lic.NO_KEY);
  a = mk({ now: Date.UTC(2026, 5, 1), net: Date.UTC(2026, 5, 1) }); res = await a.m.activate(good); ck('horloge avant la date plancher : refusé', res.code === Lic.A_CLOCK, res.code);

  // ---- date + heure
  a = mk({ now: Date.UTC(2027, 2, 10, 11, 0), net: Date.UTC(2027, 2, 10, 11, 0) });
  res = await a.m.activate(tok('untilAt_2027-03-10_12h_dev1'));
  ck('jeton « date + heure » : accepté à 11 h', res.ok && a.m.expiresAt() === Date.UTC(2027, 2, 10, 12, 0), res.code + ' ' + a.m.expiresAt());
  ck('… reste 1 h', Lic.formatRemaining(a.m.remainingMs()) === '1 h 0 min', Lic.formatRemaining(a.m.remainingMs()));
  a.clock.now = Date.UTC(2027, 2, 10, 12, 1); a.clock.net = a.clock.now; a.m.cache = null;
  ck('… expiré à 12 h 01', a.m.status() === Lic.EXPIRED && !a.m.isActive() && /expiré/.test(a.m.info().title));
  res = await a.m.activate(tok('untilAt_2027-03-10_12h_dev1')); ck('… ressaisir un jeton expiré : refusé', res.code === Lic.A_DATE_PASSED);

  // ---- horloge reculée / heure en ligne / alteration
  a = mk(); await a.m.activate(good);
  a.clock.now = t0 - 2 * DAY; a.m.cache = null; ck('horloge reculée de 2 jours : bloquée', a.m.status() === Lic.CLOCK && !a.m.isActive() && /Heure du PC/.test(a.m.info().title));
  a.clock.now = t0 - 60 * 1000; ck('recul de 1 minute (< 5 min) toléré', a.m.status() === Lic.ACTIVE);
  a.clock.now = t0 + 400 * DAY; a.m.cache = null; ck('horloge avancée sans dépasser la fin : active', a.m.status() === Lic.ACTIVE);
  a.clock.now = Date.UTC(2030, 0, 3); a.m.cache = null; ck('après la date limite : expirée', a.m.status() === Lic.EXPIRED);
  // heure en ligne : meme horloge locale reculee, l'heure du serveur a depasse la fin → expire
  a = mk(); await a.m.activate(good);
  a.clock.net = Date.UTC(2030, 0, 3); ck('heure en ligne relevée', (await a.m.sync()) === true);
  a.clock.now = t0; a.m.cache = null; ck('horloge locale remise en arrière mais l’heure en ligne a dépassé la fin : expirée', a.m.status() === Lic.EXPIRED);
  a.clock.net = 5; ck('heure en ligne absurde (très ancienne) : ignorée', (await a.m.sync()) === false);
  a = mk(); ck('sans licence, la synchro ne fait rien', (await a.m.sync()) === false);

  const dir = tmp(); a = mk({ dir }); await a.m.activate(good);
  const f = path.join(dir, 'license.json'); const j = JSON.parse(fs.readFileSync(f, 'utf8')); j.exp += 365 * DAY; fs.writeFileSync(f, JSON.stringify(j));
  a.m.cache = null; ck('fichier de licence modifié à la main : détecté', a.m.status() === Lic.TAMPERED && !a.m.isActive() && /altérées/.test(a.m.info().title));
  res = await a.m.activate(good); ck('un jeton valide répare l’état altéré', res.ok && a.m.status() === Lic.ACTIVE);
  // copie du fichier sur un autre PC (autre identifiant) : refusée
  const dirB = tmp(); fs.copyFileSync(path.join(dir, 'license.json'), path.join(dirB, 'license.json'));
  const b = mk({ dir: dirB, seed: V.seeds.dev2 }); ck('licence copiée sur un autre PC : refusée (scellé)', b.m.status() === Lic.TAMPERED);
  fs.writeFileSync(path.join(dirB, 'license.json'), '{pas du json'); ck('fichier illisible : comme « aucune licence »', b.m.status() === Lic.NONE);

  // ---- cache isActive
  a = mk(); await a.m.activate(good); ck('isActive en cache pendant 5 s', a.m.isActive() === true);
  fs.unlinkSync(path.join(a.m.o.dir, 'license.json')); ck('… toujours vrai dans les 5 s (cache)', a.m.isActive() === true);
  a.clock.now += 6000; ck('… recalculé ensuite', a.m.isActive() === false);

  // ---- identifiant machine
  const reg = '\nHKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Cryptography\n    MachineGuid    REG_SZ    4C4C4544-0042-3010-8051-B8C04F4C4E32\n';
  ck('MachineGuid Windows lu', Lic.machineSeed({ platform: 'win32', exec: () => reg }) === 'pc:4c4c4544-0042-3010-8051-b8c04f4c4e32');
  ck('Windows : commande en échec → vide (repli aléatoire)', Lic.machineSeed({ platform: 'win32', exec: () => { throw new Error('x'); } }) === '');
  ck('Linux : /etc/machine-id', Lic.machineSeed({ platform: 'linux', fs: { readFileSync: p => { if (p === '/etc/machine-id') return 'abc123\n'; throw new Error('no'); } } }) === 'pc:abc123');
  const dirR = tmp(); const noSeed = new Lic.LicenseManager({ dir: dirR, pubkeyB64: V.pubkey, now: () => t0, netTime: async () => t0 });
  const c1 = noSeed.deviceCode(); const noSeed2 = new Lic.LicenseManager({ dir: dirR, pubkeyB64: V.pubkey });
  ck('code appareil stable (même identifiant au redémarrage)', /^TB-[0-9A-F]{4}-[0-9A-F]{4}$/.test(c1) && c1 === noSeed2.deviceCode(), c1);

  // ---- heure en ligne : en-tete HTTP Date
  const srv = http.createServer((q, s) => { s.setHeader('Date', 'Sun, 20 Dec 2026 10:00:00 GMT'); s.end(); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const url = 'http://127.0.0.1:' + srv.address().port + '/';
  ck('heure en ligne lue dans l’en-tête Date', (await Lic.netTime([url])) === Date.UTC(2026, 11, 20, 10, 0, 0));
  ck('premier serveur HS : on passe au suivant', (await Lic.netTime(['http://127.0.0.1:1/', url], 1500)) === Date.UTC(2026, 11, 20, 10, 0, 0));
  ck('aucun serveur : -1', (await Lic.netTime(['http://127.0.0.1:1/'], 1000)) === -1);
  srv.close();

  // ---- v0.5.2 : le jeton survit aux redemarrages (arret brutal en pleine ecriture, lecture du registre qui echoue)
  {
    const dir = tmp(), clock = { now: t0 };
    const mkm = (ms, extra) => new Lic.LicenseManager(Object.assign({ dir, pubkeyB64: V.pubkey, now: () => clock.now, netTime: async () => clock.now, tzOffsetMs: () => 0, machineSeed: ms }, extra || {}));
    const a = mkm(() => V.seeds.dev1);
    const act = await a.activate(tok('until_2030_dev1'));
    ck('persistance : jeton active (identifiant machine lu)', act.ok && a.status() === Lic.ACTIVE, act.message);
    const code1 = a.deviceCode();
    // redemarrage : la lecture du registre ECHOUE (renvoie '') -> meme code appareil, jeton toujours actif
    const b = mkm(() => '');
    ck('persistance : meme code appareil si la lecture du registre echoue', b.deviceCode() === code1, b.deviceCode() + ' vs ' + code1);
    ck('persistance : jeton toujours actif apres redemarrage', b.status() === Lic.ACTIVE);
    // redemarrage : la lecture renvoie une AUTRE valeur -> l'identifiant memorise gagne
    const c = mkm(() => 'pc:autre-valeur');
    ck('persistance : l\u2019identifiant memorise gagne sur une lecture differente', c.deviceCode() === code1 && c.status() === Lic.ACTIVE);
    // arret brutal : fichier principal tronque / vide -> la copie de secours reprend
    const f = path.join(dir, 'license.json');
    fs.writeFileSync(f, '{"exp":1789');
    ck('arret brutal : fichier tronque -> copie de secours, jeton actif', mkm(() => V.seeds.dev1).status() === Lic.ACTIVE);
    fs.writeFileSync(f, '');
    ck('arret brutal : fichier vide -> copie de secours, jeton actif', mkm(() => V.seeds.dev1).status() === Lic.ACTIVE);
    // pas de fichier temporaire oublie, ecriture atomique
    ck('ecriture atomique : pas de .tmp restant', !fs.existsSync(f + '.tmp'));
    // falsification : fichier principal modifie ET copie de secours modifiee -> refus
    const raw = JSON.parse(fs.readFileSync(f + '.bak', 'utf8')); raw.exp += 99 * DAY;
    fs.writeFileSync(f, JSON.stringify(raw)); fs.writeFileSync(f + '.bak', JSON.stringify(raw));
    ck('falsification du fichier principal : refuse', mkm(() => V.seeds.dev1).status() === Lic.TAMPERED);
  }
  {
    // « last » n'est pas reecrit a chaque appel (moins de risque d'arret pendant une ecriture)
    const dir = tmp(), clock = { now: t0 };
    const m = new Lic.LicenseManager({ dir, pubkeyB64: V.pubkey, seed: V.seeds.dev1, now: () => clock.now, netTime: async () => clock.now, tzOffsetMs: () => 0 });
    await m.activate(tok('until_2030_dev1'));
    const f = path.join(dir, 'license.json'), before = fs.readFileSync(f, 'utf8');
    for (let i = 1; i <= 20; i++) { clock.now = t0 + i * 1000; m.cache = null; m.status(); }
    ck('pas de reecriture a chaque appel (20 appels en 20 s)', fs.readFileSync(f, 'utf8') === before);
    clock.now = t0 + 90000; m.cache = null; m.status();
    ck('« last » enregistre apres 60 s', fs.readFileSync(f, 'utf8') !== before);
    const m2 = new Lic.LicenseManager({ dir, pubkeyB64: V.pubkey, seed: V.seeds.dev1, now: () => t0 + 91000, netTime: async () => t0, tzOffsetMs: () => 0 });
    clock.now = t0 + 30 * 60000; m.cache = null; m.status();
    ck('anti-recul toujours actif (heure reculee de 25 min : refuse)', (() => { const m3 = new Lic.LicenseManager({ dir, pubkeyB64: V.pubkey, seed: V.seeds.dev1, now: () => t0 + 5 * 60000, netTime: async () => t0, tzOffsetMs: () => 0 }); return m3.status() === Lic.CLOCK; })());
  }

  ck('formatRemaining : jours', Lic.formatRemaining(12 * DAY + 5 * 3600000) === '12 j 5 h');
  ck('formatRemaining : minutes', Lic.formatRemaining(12 * 60000) === '12 min');
  console.log(`\nLicence PC : ${pass} vérifications, ${fail} échec(s)`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
