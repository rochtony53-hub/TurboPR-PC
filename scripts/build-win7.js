/* Version « Windows 7 / 8 / 8.1 (32 bits)» : meme code, mais embarque Electron 22.3.27 (Chromium 108), le dernier qui fonctionne sous Windows 7.
 * Usage :  node scripts/build-win7.js        → dist-win7/TurboPR-PC-Win7-Setup-<version>.exe  et  TurboPR-PC-Win7-Portable-<version>.exe  (ia32 : tourne aussi sous Windows 64 bits) */
'use strict';
const path = require('path');
const { build, Platform, Arch } = require('electron-builder');
const pkg = require('../package.json');
const cfg = JSON.parse(JSON.stringify(pkg.build));
cfg.electronVersion = '22.3.27';
cfg.directories = Object.assign({}, cfg.directories, { output: 'dist-win7' });
cfg.nsis = Object.assign({}, cfg.nsis, { artifactName: 'TurboPR-PC-Win7-Setup-${version}.${ext}' });
cfg.portable = Object.assign({}, cfg.portable, { artifactName: 'TurboPR-PC-Win7-Portable-${version}.${ext}' });
build({ projectDir: path.join(__dirname, '..'), targets: Platform.WINDOWS.createTarget(['nsis', 'portable'], Arch.ia32), config: cfg, publish: 'never' })
  .then(files => { console.log('Construit :\n' + files.join('\n')); })
  .catch(e => { console.error(e); process.exit(1); });
