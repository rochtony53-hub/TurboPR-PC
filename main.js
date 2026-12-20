/* TurboPR PC : processus principal Electron (v0.2).
 * PR.SOCIAL et Instagram s'ouvrent dans VOTRE navigateur (Chrome / Edge / Brave, profil dédié) : vous vous y connectez vous-même (Cloudflare compris) ;
 * le robot s'y connecte seulement au moment de « Démarrer ». Toute la logique est dans core/app-core.js (testée avec un vrai navigateur). */
'use strict';
const { app, BrowserWindow, ipcMain, clipboard, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const B = require('./core/browser.js');
const { CdpAdapter } = require('./core/adapter-cdp.js');
const { Bot } = require('./core/bot.js');
const { AppCore } = require('./core/app-core.js');
const Settings = require('./core/settings.js');

app.setAppUserModelId('mg.prbot.pc');          // icône et regroupement corrects dans la barre des tâches Windows
let win = null, core = null;

function send(ch, data) {
  if (win && !win.isDestroyed()) win.webContents.send('ev', ch, data);
  if (ch === 'settings' && win && !win.isDestroyed()) { try { win.setAlwaysOnTop(!!data.onTop); } catch (e) { /* ignore */ } }
}
function bundledKey() { try { return fs.readFileSync(path.join(__dirname, 'license_pubkey.txt'), 'utf8'); } catch (e) { return ''; } }

function createWindow() {
  win = new BrowserWindow({
    width: 1120, height: 760, minWidth: 880, minHeight: 600, title: 'TurboPR PC · OneSpace', backgroundColor: '#06050a', autoHideMenuBar: true,
    icon: path.join(__dirname, 'renderer', 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.once('ready-to-show', () => { try { win.setAlwaysOnTop(!!core.settings.onTop); } catch (e) { /* ignore */ } });
  win.on('closed', () => { win = null; });
}

function handlers() {
  ipcMain.handle('getAll', () => core.getAll());
  ipcMain.handle('saveSettings', (_e, p) => core.saveSettings(p));
  ipcMain.handle('openBrowser', () => core.openBrowser());
  ipcMain.handle('browserStatus', () => core.browserStatus());
  ipcMain.handle('start', () => core.start());
  ipcMain.handle('pause', () => core.pause());
  ipcMain.handle('resume', () => core.resume());
  ipcMain.handle('stop', () => core.stop());
  ipcMain.handle('activateToken', (_e, t) => core.activateToken(String(t || '')));
  ipcMain.handle('setLicenseKey', (_e, t) => core.setLicenseKey(String(t || '')));
  ipcMain.handle('contact', (_e, k) => core.contact(String(k || '')));
  ipcMain.handle('copy', (_e, t) => core.copy(String(t || '')));
}

if (!app.requestSingleInstanceLock()) { app.quit(); }
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    core = new AppCore({
      dir: app.getPath('userData'), B, CdpAdapter, Bot, version: app.getVersion(), pubKeyText: bundledKey(), emit: send,
      clipboard: { read: () => clipboard.readText(), write: t => clipboard.writeText(t) },
      openExternal: url => shell.openExternal(url)       // seulement wa.me / t.me (liste blanche dans core/app-core.js)
    });
    handlers();
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  app.on('window-all-closed', async () => { try { if (core) await core.shutdown(); } catch (e) { /* ignore */ } app.quit(); });
}
