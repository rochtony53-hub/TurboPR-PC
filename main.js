/* PR Bot PC : processus principal Electron. Fenetre unique + deux <webview> (PR.SOCIAL et Instagram) dans le renderer. */
'use strict';
const { app, BrowserWindow, ipcMain, clipboard, session } = require('electron');
const path = require('path');

const PARTS = ['persist:prsocial', 'persist:instagram'];
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/' + process.versions.chrome + ' Safari/537.36';
const ALLOWED = /^(https:\/\/([a-z0-9-]+\.)*(pr\.social|instagram\.com)(\/|$)|https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)|about:blank)/i;
let win = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 840, minWidth: 380, minHeight: 480, title: 'PR Bot PC', backgroundColor: '#0f1115', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), webviewTag: true, contextIsolation: true, nodeIntegration: false }
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // les <webview> : pas de preload / node, uniquement PR.SOCIAL et Instagram (ou un faux site local pour les essais)
  win.webContents.on('will-attach-webview', (event, webPreferences, params) => {
    delete webPreferences.preload; delete webPreferences.preloadURL;
    webPreferences.nodeIntegration = false; webPreferences.contextIsolation = true; webPreferences.sandbox = true;
    if (!ALLOWED.test(params.src || 'about:blank')) event.preventDefault();
  });
  win.on('closed', () => { win = null; });
}

// toute ouverture de nouvelle fenetre (window.open / target=_blank) dans un webview : REFUSEE, l'adresse est envoyee au bot
app.on('web-contents-created', (_e, contents) => {
  if (contents.getType() === 'webview') {
    contents.setWindowOpenHandler(({ url }) => {
      if (win && !win.isDestroyed()) win.webContents.send('open-url', url);
      return { action: 'deny' };
    });
  }
});

ipcMain.handle('clipboard:read', () => clipboard.readText());
ipcMain.handle('clipboard:write', (_e, t) => { clipboard.writeText(String(t || '')); return true; });

app.whenReady().then(() => {
  for (const p of PARTS) {
    const ses = session.fromPartition(p);
    ses.setUserAgent(UA);
    ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));      // camera, micro, notifications, localisation : refuses
  }
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
