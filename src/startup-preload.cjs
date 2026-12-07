'use strict';

const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('xldfStartup', {
  onProgress: listener => {
    ipcRenderer.on('xldf:startup-progress', (_event, progress) => listener(progress));
  }
});
