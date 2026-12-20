/* PR Bot PC : lancer / retrouver le navigateur de l'utilisateur (Chrome, Edge, Brave) avec le port de debogage, puis s'y connecter.
 * Le navigateur utilise un PROFIL A PART (dossier dedie) : vous vous y connectez une fois a PR.SOCIAL et a Instagram, la session est gardee.
 * Important : Chrome (v136+) refuse le port de debogage sur le profil par defaut, d'ou ce profil dedie. */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

function candidates(pref) {
  const env = process.env, p = process.platform, list = [];
  const add = (name, file) => { if (file) list.push({ name, path: file }); };
  if (env.PRBOT_BROWSER) add('Navigateur (PRBOT_BROWSER)', env.PRBOT_BROWSER);
  if (p === 'win32') {
    const pf = [env['ProgramFiles'], env['ProgramFiles(x86)'], env['LOCALAPPDATA']].filter(Boolean);
    for (const b of pf) {
      add('Chrome', path.join(b, 'Google', 'Chrome', 'Application', 'chrome.exe'));
      add('Edge', path.join(b, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
      add('Brave', path.join(b, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'));
    }
  } else if (p === 'darwin') {
    add('Chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
    add('Edge', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
    add('Brave', '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser');
  } else {
    for (const d of ['/usr/bin', '/usr/local/bin', '/opt/google/chrome', '/snap/bin']) {
      add('Chrome', path.join(d, 'google-chrome')); add('Chrome', path.join(d, 'google-chrome-stable')); add('Chrome', path.join(d, 'chrome'));
      add('Edge', path.join(d, 'microsoft-edge')); add('Brave', path.join(d, 'brave-browser')); add('Chromium', path.join(d, 'chromium'));
    }
  }
  if (pref && pref !== 'auto') return list.filter(c => c.name.toLowerCase() === String(pref).toLowerCase());
  return list;
}

/** Premier navigateur installe (ordre : Chrome, Edge, Brave...). pref = 'auto' | 'Chrome' | 'Edge' | 'Brave'. */
function findBrowser(pref) {
  for (const c of candidates(pref)) { try { if (fs.existsSync(c.path)) return c; } catch (e) { /* ignore */ } }
  return null;
}

function isUp(port) {
  return new Promise(resolve => {
    const req = http.get({ host: '127.0.0.1', port, path: '/json/version', timeout: 1500 }, res => { res.resume(); resolve(res.statusCode === 200); });
    req.on('error', () => resolve(false)); req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

/** Ouvre le navigateur avec le port de debogage et le profil dedie ; rend { started, name, path } (started=false si deja ouvert). */
async function open(o) {
  const port = o.port || 9222;
  if (await isUp(port)) return { started: false, port };
  const b = o.exe ? { name: 'Navigateur', path: o.exe } : findBrowser(o.pref);
  if (!b) throw new Error('Aucun navigateur trouvé (Chrome, Edge ou Brave). Installez-en un, ou définissez PRBOT_BROWSER avec le chemin de son exécutable.');
  fs.mkdirSync(o.profileDir, { recursive: true });
  const args = ['--remote-debugging-port=' + port, '--remote-debugging-address=127.0.0.1', '--user-data-dir=' + o.profileDir, '--no-first-run', '--no-default-browser-check']
    .concat(o.args || [], o.urls && o.urls.length ? o.urls : ['about:blank']);
  const child = spawn(b.path, args, { detached: true, stdio: 'ignore' });
  child.on('error', () => {});
  child.unref();
  for (let i = 0; i < 60; i++) { if (await isUp(port)) return { started: true, port, name: b.name, path: b.path, pid: child.pid }; await new Promise(r => setTimeout(r, 250)); }
  throw new Error('Le navigateur ne répond pas sur le port ' + port + '. Fermez toutes ses fenêtres (profil PR Bot) puis réessayez.');
}

function hostOf(u) { try { return new URL(u).host; } catch (e) { return ''; } }

/** Se connecte au navigateur ouvert, retrouve (ou ouvre) l'onglet PR.SOCIAL et l'onglet Instagram. Rend { browser, context, pages }. */
async function attach(o) {
  const { chromium } = require('playwright-core');
  const port = o.port || 9222;
  const browser = await chromium.connectOverCDP('http://127.0.0.1:' + port);
  const context = browser.contexts()[0] || await browser.newContext();
  const prHost = o.prHost || 'pr.social', igHost = o.igHost || 'instagram.com';
  const find = host => context.pages().find(p => { const h = hostOf(p.url()); return h === host || h.endsWith('.' + host) || h.indexOf(host) >= 0; });
  let pr = find(prHost), ig = find(igHost);
  if (!pr) {
    pr = context.pages().find(p => p !== ig && (p.url() === 'about:blank' || p.url() === '' || p.url().startsWith('chrome://newtab') || p.url().startsWith('edge://newtab'))) || await context.newPage();
    try { await pr.goto(o.prUrl || 'https://pr.social/tasks', { waitUntil: 'domcontentloaded', timeout: 30000 }); } catch (e) { /* ignore */ }
  }
  if (!ig) {
    ig = await context.newPage();
    try { await ig.goto(o.igUrl || 'https://www.instagram.com/', { waitUntil: 'domcontentloaded', timeout: 30000 }); } catch (e) { /* ignore */ }
  }
  return { browser, context, pages: { pr, ig } };
}

module.exports = { findBrowser, candidates, isUp, open, attach };
