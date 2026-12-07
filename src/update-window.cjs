'use strict';

const path = require('node:path');
const { pathToFileURL } = require('node:url');

function createUpdateWindow() {
  const { BrowserWindow } = require('electron');
  const document = path.join(__dirname, 'ui', 'updater.html');
  const documentUrl = pathToFileURL(document).href;
  const window = new BrowserWindow({
    title: 'XLDF Launcher Update',
    icon: path.join(__dirname, 'ui', 'icon.png'),
    width: 740, height: 530, resizable: false, maximizable: false, closable: false,
    backgroundColor: '#10111b', autoHideMenuBar: true, show: false,
    webPreferences: {
      preload: path.join(__dirname, 'update-preload.cjs'),
      sandbox: true, contextIsolation: true, nodeIntegration: false
    }
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());

  async function show() {
    await window.loadFile(document);
    window.show();
  }

  function advance(text, percent, failed = false) {
    if (!window.isDestroyed()) window.webContents.send('xldf:update-worker-status', { text, percent, failed });
  }

  function accepts(event) {
    return !window.isDestroyed() && event.sender === window.webContents
      && event.senderFrame === event.sender.mainFrame && event.senderFrame?.url === documentUrl;
  }

  return { window, show, advance, accepts };
}

module.exports = { createUpdateWindow };
