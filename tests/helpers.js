/* Outils communs aux tests : lancer un VRAI Chromium (sans fenêtre) avec un port de débogage et un profil temporaire. */
'use strict';
const { spawn } = require('child_process');
const B = require('../core/browser.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));

function chromePath() {
  if (process.env.PRBOT_TEST_CHROME) return process.env.PRBOT_TEST_CHROME;
  try { return require('playwright').chromium.executablePath(); } catch (e) { /* ignore */ }
  return require('playwright-core').chromium.executablePath();
}
async function launchChrome(port, profile, extra) {
  const args = ['--remote-debugging-port=' + port, '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check', '--headless=new', '--no-sandbox',
    '--window-size=1100,720', '--disable-gpu'].concat(extra || [], ['about:blank']);
  const child = spawn(chromePath(), args, { stdio: 'ignore' });
  for (let i = 0; i < 80; i++) { if (await B.isUp(port)) return child; await sleep(250); }
  throw new Error('Chromium ne repond pas');
}
module.exports = { chromePath, launchChrome, sleep };
