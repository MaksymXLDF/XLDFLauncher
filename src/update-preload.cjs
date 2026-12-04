'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('launcherUpdate', {
  onStatus: listener => {
    ipcRenderer.on('xldf:update-worker-status', (_event, status) => listener(status));
  },
  openLauncher: () => ipcRenderer.invoke('xldf:open-previous-launcher')
});
