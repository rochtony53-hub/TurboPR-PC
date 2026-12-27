/* VRAI Electron : lance main.js (l'appli complete), parcourt les 5 onglets, capture l'ecran, signale toute erreur JS du rendu / du processus.
 * Usage : xvfb-run -a <electron> --no-sandbox tests/real-electron/smoke.js    (SHOTS=<dossier-captures>) */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow } = require('electron');
const out = process.env.SHOTS || path.join(os.tmpdir(), 'smoke-shots');
fs.mkdirSync(out, { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'prbot-ud-')));
app.disableHardwareAcceleration();
const errors = []; let pass = 0, fail = 0;
const ck = (n, c, x) => { if (c) pass++; else { fail++; console.log('  ✗ ECHEC : ' + n + (x !== undefined ? '  → ' + x : '')); } };
const wait = ms => new Promise(r => setTimeout(r, ms));
app.on('web-contents-created', (_e, wc) => {
  wc.on('console-message', (_ev, level, msg, line, src) => { if (level >= 3) errors.push('console: ' + msg + ' (' + String(src).split('/').pop() + ':' + line + ')'); });
  wc.on('render-process-gone', (_ev, d) => errors.push('render-process-gone: ' + d.reason));
  wc.on('preload-error', (_ev, p, e) => errors.push('preload-error: ' + (e && e.message)));
});
process.on('uncaughtException', e => errors.push('main uncaught: ' + (e && e.stack || e)));
require('../../main.js');
app.whenReady().then(async () => {
  await wait(5000);
  const win = BrowserWindow.getAllWindows()[0];
  ck('fenêtre principale créée', !!win);
  if (!win) return app.exit(1);
  const wc = win.webContents;
  console.log('Electron ' + process.versions.electron + ' · Chromium ' + process.versions.chrome + ' · Node ' + process.versions.node + ' · ' + process.platform + '/' + process.arch);
  const info = await wc.executeJavaScript('window.prbot && window.prbot.app ? window.prbot.app.info().then(i => JSON.stringify(i)).catch(e => "ERR " + e.message) : "no api"').catch(e => 'ERR ' + e.message);
  console.log('app:info → ' + String(info).slice(0, 200));
  ck('pont preload (window.prbot) disponible', info !== 'no api' && !/^ERR/.test(info), info);
  for (const v of ['bot', 'settings', 'license', 'stats', 'log']) {
    const ok = await wc.executeJavaScript('(()=>{const b=document.querySelector(\'#nav [data-view="' + v + '"]\'); if(!b) return false; b.click(); return true;})()');
    await wait(900);
    const vis = await wc.executeJavaScript('(()=>{const s=document.querySelector("#view-' + v + ', [data-pane=\\"' + v + '\\"], section#' + v + '"); return s? !s.hidden && getComputedStyle(s).display!=="none" : null;})()').catch(() => null);
    ck('onglet « ' + v + ' » cliquable', ok === true);
    const img = await wc.capturePage(); fs.writeFileSync(path.join(out, v + '.png'), img.toPNG());
    ck('capture « ' + v + ' » non vide', img.getSize().width > 200 && img.toPNG().length > 3000, JSON.stringify(img.getSize()));
  }
  ck('aucune erreur JS (rendu / préchargement / processus)', errors.length === 0, errors.slice(0, 5).join(' | '));
  console.log('\nSmoke Electron ' + process.versions.electron + ' : ' + (pass + fail) + ' vérifications, ' + fail + ' échec(s)');
  app.exit(fail ? 1 : 0);
});
