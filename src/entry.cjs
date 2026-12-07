'use strict';

const path = require('node:path');
const { app, BrowserWindow, dialog, screen } = require('electron');

const worker = process.argv.some(argument => /^--xldf-update-worker=[a-f0-9]{32}$/.test(argument));

function startupScreen() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  const scale = Math.min(1, (width - 40) / 900, (height - 40) / 506);
  const window = new BrowserWindow({
    title: 'XLDF Launcher', width: Math.round(900 * scale), height: Math.round(506 * scale),
    frame: false, resizable: false, center: true, show: false, backgroundColor: '#1c123c',
    icon: path.join(__dirname, 'ui', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'startup-preload.cjs'),
      sandbox: true, contextIsolation: true, nodeIntegration: false
    }
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  const painted = new Promise(resolve => window.once('ready-to-show', () => {
    window.show();
    resolve();
  }));
  const ready = Promise.all([painted, window.loadFile(path.join(__dirname, 'ui', 'startup.html'))]);
  return {
    window, ready,
    advance(label, percent) {
      if (!window.isDestroyed()) window.webContents.send('xldf:startup-progress', { label, percent });
    }
  };
}

if (worker && app.isPackaged && process.platform === 'win32') {
  require('./main.cjs').startWorker();
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let splash;
  let launcher;
  app.setAppUserModelId('com.xldf.launcher');
  app.on('second-instance', () => {
    const window = launcher?.foregroundWindow() || splash?.window;
    if (!window || window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(async () => {
    splash = startupScreen();
    await splash.ready;
    launcher = require('./main.cjs');
    await launcher.initialize(splash);
  }).catch(error => {
    dialog.showErrorBox('XLDF Launcher', error.message || 'Could not start the launcher.');
    app.quit();
  });
}
