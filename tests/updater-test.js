/* Teste core/updater.js : format, signature (croisee avec l'Admin Java), controles, flux complet avec reseau / installateur simules. */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const U = require('../core/updater.js');
let pass = 0, fail = 0;
function ck(name, cond, extra) { if (cond) pass++; else { fail++; console.log('  ✗ ECHEC : ' + name + (extra !== undefined ? '  → ' + extra : '')); } }

const kp = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const other = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const pubB64 = kp.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
const URL1 = U.urlPrefix() + 'v0.6.0/TurboPR-PC-Setup-0.6.0.exe';
const exe = Buffer.from('MZ-faux-installateur-' + 'x'.repeat(500));
const SHA = U.sha256Hex(exe);

function sign(priv, m) { return crypto.sign('sha256', Buffer.from(U.canonical(m), 'utf8'), { key: priv, dsaEncoding: 'ieee-p1363' }).toString('base64'); }
function make(o) {
  const m = Object.assign({ product: 'turbopr-pc', versionCode: 6000, versionName: '0.6.0', url: URL1, sha256: SHA, size: exe.length, notes: 'Nouveautés\nLigne 2 é ❤', published: '2027-01-02' }, o || {});
  m.sig = sign(kp.privateKey, m);
  return m;
}
const js = m => JSON.stringify(m);

// ---- outils
ck('versionCode 0.5.3', U.versionCodeOf('0.5.3') === 5003);
ck('versionCode 0.6.0', U.versionCodeOf('0.6.0') === 6000);
ck('versionCode 1.2.10', U.versionCodeOf('1.2.10') === 1002010);
ck('versionCode invalide', U.versionCodeOf('abc') === 0 && U.versionCodeOf('1.2') === 0 && U.versionCodeOf('') === 0);
ck('produit Electron 33', U.productOf('33.2.1') === 'turbopr-pc');
ck('produit Electron 22 (Windows 7)', U.productOf('22.3.27') === 'turbopr-pc-win7');
ck('fichier manifeste', U.manifestFile('turbopr-pc') === 'update.json' && U.manifestFile('turbopr-pc-win7') === 'update-win7.json');
ck('sha256 abc', U.sha256Hex(Buffer.from('abc')) === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');

// ---- signature
const m = make();
const back = U.parse(js(m));
ck('parse', !!back && back.versionCode === 6000 && back.notes === m.notes);
ck('signature valide', U.verifySig(kp.publicKey, back));
ck('mauvaise cle', !U.verifySig(other.publicKey, back));
const alter = { product: 'turbopr-pc-win7', versionCode: 6001, versionName: '0.6.1', url: URL1 + 'x', sha256: SHA.replace(/a/g, 'b'), size: exe.length + 1, notes: 'autre' };
for (const k of Object.keys(alter)) { const t = Object.assign({}, back, { [k]: alter[k] }); ck('champ altere ' + k, !U.verifySig(kp.publicKey, t)); }
ck('sig 63 octets', !U.verifySig(kp.publicKey, Object.assign({}, back, { sig: Buffer.alloc(63).toString('base64') })));
ck('sig vide/null', !U.verifySig(kp.publicKey, Object.assign({}, back, { sig: '' })) && !U.verifySig(null, back) && !U.verifySig(kp.publicKey, null));

// ---- vecteur signe par le VRAI code Java de l'Admin (UpdatePublisher)
const V = JSON.parse(fs.readFileSync(path.join(__dirname, 'vectors', 'update-vector.json'), 'utf8'));
const jm = U.parse(V.json);
const jpub = crypto.createPublicKey({ key: Buffer.from(V.pub, 'base64'), format: 'der', type: 'spki' });
ck('vecteur Java : lu (produit Windows 7)', !!jm && jm.product === 'turbopr-pc-win7' && U.urlOk(jm.url));
ck('vecteur Java : signature valide (Admin Java -> Node)', !!jm && U.verifySig(jpub, jm));
ck('vecteur Java : altere refuse', !!jm && !U.verifySig(jpub, Object.assign({}, jm, { notes: jm.notes + 'x' })));

// ---- parse : refus
ck('parse null', U.parse(null) === null && U.parse('') === null && U.parse('[1]') === null && U.parse('{oops') === null);
ck('parse sha court', U.parse(js(Object.assign({}, m, { sha256: 'abcd' }))) === null);
ck('parse version 0', U.parse(js(Object.assign({}, m, { versionCode: 0 }))) === null);
ck('parse version texte', U.parse(js(Object.assign({}, m, { versionCode: '6000' }))) === null);
ck('parse taille 0', U.parse(js(Object.assign({}, m, { size: 0 }))) === null);
ck('parse taille enorme', U.parse(js(Object.assign({}, m, { size: 999999999 }))) === null);
ck('parse trop long', U.parse(js(Object.assign({}, m, { notes: 'n'.repeat(9000) }))) === null);
ck('parse sans sig', U.parse(js(Object.assign({}, m, { sig: '' }))) === null);
ck('parse notes tronquees a 1500', U.parse(js(Object.assign({}, m, { notes: 'y'.repeat(3000) }))).notes.length === 1500);
const longNotes = make({ notes: 'z'.repeat(1500) });
ck('notes 1500 signees ok', U.verifySig(kp.publicKey, U.parse(js(longNotes))));

// ---- adresse et controles
ck('url ok', U.urlOk(URL1));
ck('url autre depot', !U.urlOk('https://github.com/rochtony53-hub/Afree-bot/releases/download/v1/a.exe'));
ck('url autre proprietaire', !U.urlOk('https://github.com/evil/TurboPR-PC/releases/download/v1/a.exe'));
ck('url http', !U.urlOk(URL1.replace('https', 'http')));
ck('url ..', !U.urlOk(U.urlPrefix() + 'v1/../x.exe'));
ck('url requete', !U.urlOk(URL1 + '?x=1'));
ck('url espace', !U.urlOk(U.urlPrefix() + 'v1/a b.exe'));
ck('url pas .exe', !U.urlOk(U.urlPrefix() + 'v1/a.zip'));
ck('url prefixe pirate', !U.urlOk('https://github.com/rochtony53-hub/TurboPR-PC.evil/releases/download/v1/a.exe'));
ck('check OK', U.check(back, 'turbopr-pc', 5003) === U.OK);
ck('check meme version', U.check(back, 'turbopr-pc', 6000) === U.NOT_NEWER);
ck('check installee plus recente', U.check(back, 'turbopr-pc', 7000) === U.NOT_NEWER);
ck('check autre produit (win7)', U.check(back, 'turbopr-pc-win7', 1) === U.WRONG_PRODUCT);
ck('check mauvaise url', U.check(Object.assign({}, back, { url: 'https://evil.example/a.exe' }), 'turbopr-pc', 1) === U.BAD_URL);
ck('fichier ok / taille / hash', U.fileMatches(back, exe.length, SHA.toUpperCase()) && !U.fileMatches(back, exe.length + 1, SHA) && !U.fileMatches(back, exe.length, SHA.replace(/./, 'z')));
ck('frequence', U.dueForCheck(0, 1, 100, false) && !U.dueForCheck(10, 20, 100, false) && U.dueForCheck(10, 110, 100, false) && U.dueForCheck(10, 20, 100, true) && U.dueForCheck(50, 10, 100, false));

// ---- flux complet (reseau et installateur simules)
(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'upd-'));
  function mk(over) {
    const log = { states: [], spawned: [], quit: 0, fetched: [], dl: [] };
    const o = Object.assign({
      pubkeyB64: pubB64, version: '0.5.3', electronVersion: '33.2.1', tempDir: tmp, portable: false,
      onState: s => log.states.push(s.phase + (s.error ? ':' + s.error : '')),
      onQuit: () => { log.quit++; },
      fetchText: async u => { log.fetched.push(u); return js(make()); },
      downloadTo: async (u, file, max, prog) => { log.dl.push(u); fs.writeFileSync(file, exe); prog(50); prog(100); return { length: exe.length, sha: SHA }; },
      spawn: (f, a, opt) => { log.spawned.push({ f, a, opt }); return { on() {}, unref() {} }; }
    }, over || {});
    return { u: new U.Updater(o), log };
  }
  let t = mk(); let s = await t.u.check(true);
  ck('flux : nouvelle version', s.phase === 'available' && s.version === '0.6.0' && s.notes.startsWith('Nouveautés'), JSON.stringify(s));
  ck('flux : adresse du manifeste win10', /\/main\/update\.json\?t=\d+$/.test(t.log.fetched[0]), t.log.fetched[0]);
  s = await t.u.install();
  ck('flux : installation lancee', s.phase === 'installing' && t.log.spawned.length === 1, JSON.stringify(s));
  ck('flux : installation silencieuse', JSON.stringify(t.log.spawned[0].a) === JSON.stringify(['/S', '--updated', '--force-run']));
  ck('flux : processus detache', t.log.spawned[0].opt.detached === true && t.log.spawned[0].opt.stdio === 'ignore');
  ck('flux : fichier telecharge present', fs.existsSync(t.log.spawned[0].f) && fs.readFileSync(t.log.spawned[0].f).equals(exe));
  await new Promise(r => setTimeout(r, 1000));
  ck('flux : fermeture demandee', t.log.quit === 1);

  t = mk({ portable: true }); await t.u.check(true); await t.u.install();
  ck('portable : installateur ouvert normalement (sans /S)', t.log.spawned.length === 1 && t.log.spawned[0].a.length === 0);

  t = mk({ electronVersion: '22.3.27', fetchText: async u => { t.log.fetched.push(u); return js(make({ product: 'turbopr-pc-win7', url: U.urlPrefix() + 'v0.6.0/TurboPR-PC-Win7-Setup-0.6.0.exe' })); } });
  s = await t.u.check(true);
  ck('win7 : manifeste update-win7.json + produit win7', s.phase === 'available' && /update-win7\.json/.test(t.log.fetched[0]) && s.product === 'turbopr-pc-win7', JSON.stringify(s));
  t = mk({ electronVersion: '22.3.27' });                      // manifeste Windows 10 lu par erreur : refuse
  s = await t.u.check(true);
  ck('win7 : manifeste d\'un autre produit ignore', s.phase === 'uptodate', JSON.stringify(s));

  t = mk({ fetchText: async () => null }); s = await t.u.check(true);
  ck('404 : rien de publie = a jour', s.phase === 'uptodate');
  t = mk({ fetchText: async () => { throw new Error('reseau'); } }); s = await t.u.check(true);
  ck('reseau coupe', s.phase === 'error' && s.error === 'net');
  t = mk({ fetchText: async () => js(Object.assign(make(), { notes: 'modifie apres signature' })) }); s = await t.u.check(true);
  ck('manifeste modifie refuse', s.phase === 'error' && s.error === 'bad');
  t = mk({ fetchText: async () => { const x = make(); x.sig = sign(other.privateKey, x); return js(x); } }); s = await t.u.check(true);
  ck('signature d\'une autre cle refusee', s.phase === 'error' && s.error === 'bad');
  t = mk({ fetchText: async () => 'pas du json' }); s = await t.u.check(true);
  ck('manifeste illisible', s.phase === 'error' && s.error === 'bad');
  t = mk({ pubkeyB64: 'NON_CONFIGUREE' }); s = await t.u.check(true);
  ck('sans cle publique : verrouille', s.phase === 'error' && s.error === 'nokey');
  t = mk({ version: '0.6.0' }); s = await t.u.check(true);
  ck('deja a jour', s.phase === 'uptodate');
  t = mk({ version: '0.7.0' }); s = await t.u.check(true);
  ck('version installee plus recente', s.phase === 'uptodate');

  t = mk({ downloadTo: async (u, file) => { fs.writeFileSync(file, Buffer.from('autre contenu')); return { length: 13, sha: U.sha256Hex(Buffer.from('autre contenu')) }; } });
  await t.u.check(true); s = await t.u.install();
  ck('fichier different : refuse, rien de lance', s.phase === 'error' && s.error === 'hash' && t.log.spawned.length === 0 && t.log.quit === 0);
  t = mk({ downloadTo: async () => { throw new Error('coupure'); } });
  await t.u.check(true); s = await t.u.install();
  ck('telechargement coupe', s.phase === 'error' && s.error === 'dl' && t.log.spawned.length === 0);
  t = mk({ spawn: () => { const e = { on(ev, f) { if (ev === 'error') setTimeout(f, 10); }, unref() {} }; return e; } });
  await t.u.check(true); await t.u.install(); await new Promise(r => setTimeout(r, 1000));
  ck('lancement impossible : l\'appli ne se ferme pas', t.u.snapshot().error === 'install' && t.log.quit === 0);
  t = mk(); await t.u.install();
  ck('install sans mise a jour : rien', t.log.spawned.length === 0 && t.u.snapshot().phase === 'idle');
  // frequence : 2e verification < 6 h ignoree sauf force
  t = mk(); await t.u.check(false); const n1 = t.log.fetched.length; await t.u.check(false); const n2 = t.log.fetched.length; await t.u.check(true);
  ck('frequence 6 h', n1 === 1 && n2 === 1 && t.log.fetched.length === 2);

  t = mk({ electronVersion: '22.3.27', pubkeyB64: V.pub, fetchText: async () => V.json }); s = await t.u.check(true);
  ck('vecteur Java : Windows 7 (Electron 22) voit la mise à jour signée par l\'Admin', s.phase === 'available' && s.version === '0.6.0', JSON.stringify(s));
  t = mk({ electronVersion: '33.2.1', pubkeyB64: V.pub, fetchText: async () => V.json }); s = await t.u.check(true);
  ck('vecteur Java : Windows 10/11 ignore le manifeste Windows 7', s.phase === 'uptodate', JSON.stringify(s));

  console.log('updater-test : ' + pass + ' OK / ' + fail + ' echec(s)');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ERREUR', e); process.exit(1); });
