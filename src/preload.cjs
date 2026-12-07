'use strict';

const { contextBridge, ipcRenderer } = require('electron');
const invoke = (name, ...args) => ipcRenderer.invoke('xldf:' + name, ...args);
const subscribe = (name, listener) => {
  const callback = (_event, value) => listener(value);
  ipcRenderer.on('xldf:' + name, callback);
  return () => ipcRenderer.removeListener('xldf:' + name, callback);
};

contextBridge.exposeInMainWorld('xldf', {
  state: () => invoke('state'),
  checkUpdates: () => invoke('checkUpdates'),
  showUpdateLog: () => invoke('showUpdateLog'),
  listSkins: () => invoke('listSkins'),
  importSkin: () => invoke('importSkin'),
  setSkinModel: (id, model) => invoke('setSkinModel', id, model),
  removeSkin: id => invoke('removeSkin', id),
  applySkin: id => invoke('applySkin', id),
  applySkinOnWebsite: id => invoke('applySkinOnWebsite', id),
  chooseGameDir: () => invoke('chooseGameDir'),
  chooseJava: () => invoke('chooseJava'),
  save: settings => invoke('save', settings),
  saveOptions: options => invoke('saveOptions', options),
  play: () => invoke('play'),
  cancel: () => invoke('cancel'),
  showFolder: (folder, version, loader) => invoke('showFolder', folder, version, loader),
  signIn: () => invoke('signIn'),
  cancelSignIn: () => invoke('cancelSignIn'),
  signOut: () => invoke('signOut'),
  openLogin: () => invoke('openLogin'),
  copyCode: () => invoke('copyCode'),
  onStatus: listener => subscribe('status', listener),
  onUpdate: listener => subscribe('update', listener),
  onLog: listener => subscribe('log', listener),
  onAuth: listener => subscribe('auth', listener)
});
