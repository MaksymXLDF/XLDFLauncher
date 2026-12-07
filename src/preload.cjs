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
  searchMods: (source, query, page) => invoke('searchMods', source, query, page),
  installedModTargets: () => invoke('installedModTargets'),
  modCompatibility: (source, id, loader) => invoke('modCompatibility', source, id, loader),
  installCatalogMod: (source, id, game, loader) => invoke('installCatalogMod', source, id, game, loader),
  setCurseForgeKey: key => invoke('setCurseForgeKey', key),
  openCurseForgeAccess: () => invoke('openCurseForgeAccess'),
  openModPage: (source, id, slug) => invoke('openModPage', source, id, slug),
  optifineDetails: game => invoke('optifineDetails', game),
  openOptifineDownload: game => invoke('openOptifineDownload', game),
  importOptifine: game => invoke('importOptifine', game),
  onModOperation: listener => subscribe('modOperation', listener),
  onModProgress: listener => subscribe('modProgress', listener),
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
