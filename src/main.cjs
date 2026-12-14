'use strict';

const { app, BrowserWindow, dialog, ipcMain, shell, clipboard, safeStorage, net, nativeImage, powerMonitor } = require('electron');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs/promises');
const { pathToFileURL } = require('node:url');
const { setTimeout: delay } = require('node:timers/promises');
const { readJson, writeAtomic, fileExists } = require('./files.cjs');
const { ramLimit, settingValues, validNickname, changeNickname, NICKNAME_LIMIT } = require('./settings.cjs');
const { language, translate } = require('./ui/locales.js');
const { readHistory, rememberDownload } = require('./mod-history.cjs');
const { openPlayStats } = require('./play-stats.cjs');
const { onlineOrigin, onlineIdentity, createOnline } = require('./online.cjs');
const { prepareGame, privateLogPath, runGame } = require('./minecraft.cjs');
const { beginOptionsSync } = require('./minecraft-options.cjs');
const { beginServerSync } = require('./minecraft-servers.cjs');
const { versions, getVersion, createVersionFolders, createModsFolder, createShaderpacksFolder, supportsMods, availableLoaders, loaderNames } = require('./versions.cjs');
const { loadCatalog, refreshCatalog } = require('./release-catalog.cjs');
const { validClientId, signIn, renew, localProfile, LOGIN_URL } = require('./account.cjs');
const { DISCORD_APP_ID, createPresence } = require('./presence.cjs');
const { createUpdates, updateDecision } = require('./updates.cjs');
const modrinth = require('./modrinth.cjs');
const { installedTargets, resolveMods, installMods, UNAVAILABLE } = require('./mod-downloads.cjs');
const { createSkinLibrary, uploadSkin } = require('./skins.cjs');
const { configureSignedUpdates, checkStartupRelease } = require('./signed-updater.cjs');
const { startUpdateSession, announceUpdatedLauncher, cleanUpdateSession, activeUpdate, updateArgument, sessionDirectory } = require('./update-session.cjs');

const { updateLogPath, beginUpdateLog, appendUpdateLog } = require('./update-log.cjs');
const { runUpdateWorker } = require('./update-worker.cjs');
const { createUpdateWindow } = require('./update-window.cjs');

const INDEX = path.join(__dirname, 'ui', 'index.html');
const MAX_RAM = ramLimit(os.totalmem());
const presence = createPresence();
let mainWindow;
let startupWindow;
let preparingUpdate;
let config;
let account = null;
let clientId = '';
let configFile;
let configWrites = Promise.resolve();
let accountFile;
let historyFile;
let playStats;
let online;
let playCheckpoint;
let modHistory = [];
const localize = (text, values) => translate(config?.language, text, values);
let login;
let signingOut = false;
let skinLibrary;
let skinOperation = false;
let modOperation = false;
let job;
let status = { kind: 'idle', title: 'Ready to Play', detail: '', percent: 0 };
let authStatus = { kind: 'idle' };
let lastLog = '';
let lastLogFile = '';
let runtimeRoot;
const selectedJava = new Set();
let errorAtStartup = '';
let updates;
let closingForUpdate = false;
let hasUpdateLog = false;
const updateReadyId = updateArgument('update-ready');
const updateRecoveryId = updateArgument('update-recovery');
let finishingPreviousUpdate = Boolean(updateReadyId || updateRecoveryId);
let updateStatus = { kind: 'disabled', text: 'Automatic updates are available in GitHub builds.' };

const message = error => error?.message || 'An unknown error occurred.';

function send(event, value) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('xldf:' + event, value);
}

function showStatus(kind, title, detail = '', percent = 0) {
  status = { kind, title, detail, percent };
  send('status', status);
}

function showAuth(value) {
  authStatus = value;
  send('auth', authStatus);
}

function showUpdate(value) {
  updateStatus = { ...value, hasLog: hasUpdateLog };
  send('update', updateStatus);
}

function destroyStartup() {
  const window = startupWindow?.window;
  startupWindow = undefined;
  if (window && !window.isDestroyed()) window.destroy();
}

function foregroundWindow() {
  return preparingUpdate?.window || startupWindow?.window || mainWindow;
}

function showLauncher() {
  startupWindow?.advance('Starting the launcher…', 86, config.language);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show();
    destroyStartup();
    return;
  }
  createWindow();
}

async function askAboutUpdate(release, remaining) {
  const window = foregroundWindow();
  const options = {
    type: 'info',
    title: 'XLDF Launcher',
    message: localize('XLDF Launcher {version} is available.', { version: release.version }),
    detail: remaining
      ? localize('Times you can still postpone: {count}', { count: remaining })
      : localize('This launcher update is now required.'),
    buttons: remaining ? [localize('Update now'), localize('Update later')] : [localize('Update now')],
    defaultId: 0,
    cancelId: remaining ? 1 : 0,
    noLink: true
  };
  const result = await (window?.isVisible() ? dialog.showMessageBox(window, options) : dialog.showMessageBox(options));
  return result.response === 0;
}

async function openLauncherUpdate(release) {
  const data = app.getPath('userData');
  await beginUpdateLog(data, `XLDF Launcher ${app.getVersion()} → ${release.version}`);
  hasUpdateLog = await fileExists(updateLogPath(data)).catch(() => false);
  let screen;
  let shown = false;
  try {
    screen = createUpdateWindow(config.language);
    preparingUpdate = screen;
    screen.window.once('closed', () => {
      if (preparingUpdate === screen) preparingUpdate = undefined;
      if (!closingForUpdate && shown) showLauncher();
    });
    await screen.show();
    shown = true;
    screen.advance(`Preparing to update to XLDF Launcher ${release.version}…`);
    startupWindow?.window.hide();
    mainWindow?.hide();
    await startUpdateSession(app, release, config.language);
    await appendUpdateLog(data, 'The separate updater is ready.');
  } catch (error) {
    await appendUpdateLog(data, error.message);
    if (shown && !screen.window.isDestroyed()) {
      screen.canReturn = true;
      screen.window.setClosable(true);
      screen.advance(message(error), undefined, true);
    } else {
      if (screen && !screen.window.isDestroyed()) screen.window.destroy();
    }
    throw error;
  }
  closingForUpdate = true;
  destroyStartup();
  if (!screen.window.isDestroyed()) screen.window.destroy();
  app.quit();
}

function accountName() {
  return account?.name || '';
}

function defaultFolder() {
  const parent = app.isPackaged ? path.dirname(path.dirname(app.getPath('exe'))) : app.getAppPath();
  return path.join(parent, 'XLDF Minecraft');
}

async function createGameFolders(folder) {
  await fs.mkdir(folder, { recursive: true });
  await fs.access(folder, fs.constants.W_OK);
  await createVersionFolders(folder);
  await fs.mkdir(path.join(folder, 'java'), { recursive: true });
}

function releaseOptions() {
  return versions.map(({ id, releaseDate }) => ({ id, releaseDate, loaders: Object.keys(availableLoaders(id)) }));
}

function snapshot() {
  return {
    config, maxRamMb: MAX_RAM, totalRamMb: Math.floor(os.totalmem() / 1048576),
    suggestedFolder: defaultFolder(), version: config.version, launcherVersion: app.getVersion(),
    versions: releaseOptions(),
    accountName: accountName(), accountEnabled: Boolean(clientId), status, authStatus, lastLog, errorAtStartup,
    loaderNames, updateStatus, modOperation, modHistory, nicknameLimit: NICKNAME_LIMIT
  };
}

function persist(update) {
  const write = configWrites.then(async () => {
    const settings = typeof update === 'function' ? update(config) : { ...update, shareOnline: config.shareOnline };
    await writeAtomic(configFile, JSON.stringify(settings, null, 2) + '\n');
    config = settings;
  });
  configWrites = write.catch(() => {});
  return write;
}

async function storeAccount(profile) {
  if (safeStorage.isEncryptionAvailable()) {
    const session = { clientId, name: profile.name, id: profile.id, refreshToken: profile.refreshToken };
    await writeAtomic(accountFile, safeStorage.encryptString(JSON.stringify(session)));
  }
  account = profile;
}

async function beginLogin() {
  if (job || skinOperation || signingOut || updates?.installing) throw new Error('Finish the current operation first.');
  if (!clientId) throw new Error('Set a Microsoft client ID to enable sign-in.');
  if (login) return;
  const controller = new AbortController();
  login = controller;
  showAuth({ kind: 'pending' });
  try {
    const profile = await signIn(clientId, data => showAuth({ kind: 'code', ...data }), controller.signal);
    controller.signal.throwIfAborted();
    await storeAccount(profile);
    showAuth({ kind: 'success', accountName: accountName() });
  } catch (error) {
    showAuth(controller.signal.aborted
      ? { kind: 'idle' }
      : { kind: 'error', text: message(error) });
  } finally {
    login = undefined;
    updates?.tryInstall();
  }
}

function folderInside(folder, parent) {
  const relative = path.relative(parent, folder);
  return !relative || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative));
}

async function saveSettings(update) {
  if (job || modOperation || updates?.installing) throw new Error('Finish the current operation before changing settings.');
  if (!update || typeof update !== 'object') throw new Error('Invalid settings.');
  const settings = settingValues(update, MAX_RAM);
  for (const [major, binary] of Object.entries(settings.javaPaths)) {
    if (binary !== config.javaPaths[major] && !selectedJava.has(binary)) {
      throw new Error('Choose the Java executable using the file picker.');
    }
  }
  if (!settings.gameDir) throw new Error('Choose a Minecraft folder.');
  if (app.isPackaged && folderInside(settings.gameDir, path.dirname(app.getPath('exe')))) {
    throw new Error('Choose a Minecraft folder outside the XLDF Launcher installation.');
  }
  if (settings.profileMode === 'microsoft' && !account) throw new Error('Sign in with Microsoft first.');
  await createGameFolders(settings.gameDir);
  await persist(settings);
  updates?.tryInstall();
  return config;
}

function stopSession() {
  if (job) job.playing = false;
  clearInterval(playCheckpoint);
  void online.game(false);
  return playStats.stop();
}

async function launch() {
  if (job || updates?.installing || login || skinOperation || modOperation || signingOut) return;
  if (!config.gameDir) throw new Error('Choose a Minecraft folder first.');
  if (config.profileMode === 'local' && !validNickname(config.nickname)) throw new Error('Choose or add a nickname first.');
  const launchConfig = { ...config };
  const controller = new AbortController();
  const { signal } = controller;
  job = { controller, running: false };
  lastLog = '';
  send('log', { clear: true });
  const log = text => {
    lastLog = (lastLog + text).slice(-100_000);
    send('log', { text });
  };
  const syncError = (kind, error) => log(`[XLDF] Could not sync Minecraft ${kind}: ${message(error)}\n`);
  let prepared;
  let label = launchConfig.version;
  try {
    showStatus('preparing', 'Preparing Minecraft', label, 1);
    let profile = localProfile(launchConfig.nickname);
    if (launchConfig.profileMode === 'microsoft') {
      if (!clientId || !account) throw new Error('Sign in with Microsoft or choose the local profile.');
      showStatus('preparing', 'Checking your account', accountName(), 2);
      profile = await renew(clientId, account, signal);
      signal.throwIfAborted();
      if (profile !== account) await storeAccount(profile);
      profile = { ...profile, clientId };
    }
    prepared = await prepareGame(launchConfig, profile, app.getVersion(), (...progress) => {
      const [title, percent, detail] = progress;
      showStatus('preparing', title, detail, percent);
    }, signal, runtimeRoot);
    signal.throwIfAborted();
    label += ' ' + loaderNames[prepared.loader];
    lastLogFile = prepared.logFile;
    const [saveOptions, saveServers] = await Promise.all([
      beginOptionsSync(launchConfig, prepared.game, prepared.worldVersion).catch(error => syncError('settings', error)),
      beginServerSync(launchConfig, prepared.game).catch(error => syncError('servers', error))
    ]);
    signal.throwIfAborted();
    let savedSession;
    const result = await runGame(prepared, profile.accessToken, () => {
      job.running = true;
      job.playing = true;
      playStats.start();
      playCheckpoint = setInterval(() => playStats.checkpoint(), 30_000);
      playCheckpoint.unref();
      void online.game(true);
      presence.update(launchConfig.version, loaderNames[prepared.loader]);
      showStatus('running', 'Minecraft is running', label, 100);
      if (launchConfig.hideOnLaunch) mainWindow?.hide();
    }, log, () => { savedSession = stopSession(); });
    await (savedSession ?? stopSession());
    await Promise.all([
      saveOptions?.().catch(error => syncError('settings', error)),
      saveServers?.().catch(error => syncError('servers', error))
    ]);
    if (result.code !== 0) {
      const code = result.code ?? result.signal ?? '?';
      throw new Error(`Minecraft exited with code ${code}. Open Logs for details.`);
    }
    showStatus('idle', 'Minecraft closed');
  } catch (error) {
    await stopSession();
    await prepared?.cleanup().catch(() => {});
    if (signal.aborted && !job.running) showStatus('idle', 'Launch cancelled');
    else showStatus('error', 'Launch failed', message(error));
  } finally {
    job = undefined;
    presence.update();
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) mainWindow.show();
    updates?.tryInstall();
  }
}

async function withSkinOperation(action) {
  if (skinOperation || updates?.installing) throw new Error('Finish the current operation first.');
  skinOperation = true;
  try {
    return await action();
  } finally {
    skinOperation = false;
    updates?.tryInstall();
  }
}

function importSkin() {
  return withSkinOperation(async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: localize('Import a Minecraft skin'), properties: ['openFile'],
      filters: [{ name: localize('PNG skin'), extensions: ['png'] }]
    });
    if (result.canceled) return null;
    return skinLibrary.importSkin(result.filePaths[0]);
  });
}

function applySkin(id) {
  if (job || login || signingOut) throw new Error('Finish the current operation first.');
  if (!clientId || !account) throw new Error('Sign in with your Minecraft Java Edition account first.');
  return withSkinOperation(async () => {
    const skin = await skinLibrary.get(id);
    const profile = await renew(clientId, account, AbortSignal.timeout(60_000));
    if (profile !== account) await storeAccount(profile);
    await uploadSkin(skin, profile.accessToken);
  });
}

function applySkinOnWebsite(id) {
  return withSkinOperation(async () => {
    const skin = await skinLibrary.get(id);
    const result = await dialog.showSaveDialog(mainWindow, {
      title: localize('Save the PNG for Minecraft.net'),
      defaultPath: skin.name.replace(/[<>:"/\\|?*]/g, '_') + '.png',
      filters: [{ name: localize('PNG skin'), extensions: ['png'] }]
    });
    if (result.canceled) return false;
    await writeAtomic(result.filePath, Buffer.from(skin.png, 'base64'));
    await shell.openExternal('https://www.minecraft.net/en-us/msaprofile/mygames/editskin');
    return true;
  });
}

async function withModOperation(action) {
  if (job || modOperation || updates?.installing) throw new Error('Finish the current operation first.');
  modOperation = true;
  send('modOperation', true);
  try {
    return await action();
  } finally {
    modOperation = false;
    send('modOperation', false);
    updates?.tryInstall();
  }
}

async function checkModTarget(loader, game) {
  if (!supportsMods(loader) || !getVersion(game) || !Object.hasOwn(availableLoaders(game), loader)) {
    throw new Error(UNAVAILABLE);
  }
  const targets = await installedTargets(config, runtimeRoot);
  if (!targets.some(target => target.loader === loader && target.game === game)) throw new Error(UNAVAILABLE);
}

function registerHandlers() {
  ipcMain.handle('xldf:open-previous-launcher', event => {
    if (preparingUpdate?.canReturn && preparingUpdate.accepts(event)) preparingUpdate.window.close();
  });
  const actions = {
    state: snapshot,
    stats: () => playStats.report(),
    openPrivacy: () => shell.openExternal('https://github.com/MaksymXLDF/XLDFLauncher/blob/main/PRIVACY.md'),
    online: async () => ({
      configured: online.available, enabled: config.shareOnline, counts: await online.report(), fresh: online.fresh
    }),
    setShareOnline: async enabled => {
      if (typeof enabled !== 'boolean' || !online.available) return false;
      await persist(current => ({ ...current, shareOnline: enabled }));
      void online.enable(enabled);
      return config.shareOnline;
    },
    searchMods: (query, page) => modrinth.search(query, page),
    installedModTargets: () => installedTargets(config, runtimeRoot),
    openModPage: (id, slug) => {
      const project = modrinth.identifier(id);
      if (slug && (typeof slug !== 'string' || !/^[a-zA-Z0-9_-]{1,150}$/.test(slug))) throw new Error('Invalid project link.');
      return shell.openExternal('https://modrinth.com/mod/' + (slug || project));
    },
    modCompatibility: async (id, loader) => {
      const project = modrinth.identifier(id);
      if (!supportsMods(loader)) return [];
      const games = (await installedTargets(config, runtimeRoot)).filter(target => target.loader === loader).map(target => target.game);
      return games.length ? modrinth.compatibility(project, games, loader) : [];
    },
    installCatalogMod: (id, game, loader, name) => withModOperation(async () => {
      const project = modrinth.identifier(id);
      await checkModTarget(loader, game);
      const signal = AbortSignal.timeout(10 * 60_000);
      const files = await resolveMods(modrinth, project, game, loader, signal);
      const installed = await installMods({ ...config, version: game }, files, loader, signal, (file, done, total) =>
        send('modProgress', { file, done, total }));
      if (installed.installed) {
        await playStats.recordMods(installed.installed);
        const title = typeof name === 'string' ? name.trim().slice(0, 150) : '';
        modHistory = await rememberDownload(historyFile, modHistory, {
          project, name: title || files.at(-1).filename, game, loader, timestamp: Date.now()
        });
        send('modDownloaded', modHistory);
      }
      return installed;
    }),
    checkUpdates: () => updates?.check(),
    showUpdateLog: async () => {
      const file = updateLogPath(app.getPath('userData'));
      if (!await fileExists(file)) throw new Error('The launcher update log is not available yet.');
      const error = await shell.openPath(file);
      if (error) throw new Error('Windows could not open the update log.');
    },
    listSkins: () => skinLibrary.list(),
    importSkin,
    setSkinModel: (id, model) => withSkinOperation(() => skinLibrary.setModel(id, model)),
    removeSkin: id => withSkinOperation(() => skinLibrary.remove(id)),
    applySkin,
    applySkinOnWebsite,
    chooseGameDir: async () => {
      if (job || updates?.installing) throw new Error('Finish the current operation first.');
      const result = await dialog.showOpenDialog(mainWindow, {
        title: localize('Choose a Minecraft folder'),
        defaultPath: config.gameDir || app.getPath('documents'),
        properties: ['openDirectory', 'createDirectory']
      });
      return result.filePaths[0] || '';
    },
    chooseJava: async () => {
      if (job || updates?.installing) throw new Error('Finish the current operation first.');
      const required = getVersion(config.version).javaMajor;
      const result = await dialog.showOpenDialog(mainWindow, {
        title: localize('Choose Java {number}', { number: required }), defaultPath: config.javaPaths[required] || undefined,
        properties: ['openFile'], filters: process.platform === 'win32' ? [{ name: 'Java (java.exe)', extensions: ['exe'] }] : undefined
      });
      const executable = result.filePaths[0] || '';
      const expected = process.platform === 'win32' ? 'java.exe' : 'java';
      if (executable && path.basename(executable).toLowerCase() !== expected) {
        throw new Error(`Choose ${expected} in the bin folder of your Java ${required} installation.`);
      }
      if (executable) selectedJava.add(executable);
      return executable;
    },
    save: update => saveSettings({ ...config, ...update, language: config.language,
      nickname: config.nickname, nicknames: config.nicknames }),
    setLanguage: async value => {
      if (job || modOperation || updates?.installing) throw new Error('Finish the current operation before changing settings.');
      await persist({ ...config, language: language(value) });
      return config;
    },
    changeNickname: (action, name) => saveSettings({ ...config, ...changeNickname(config, action, name) }),
    saveOptions: async update => {
      if (!getVersion(update?.version)) throw new Error('Choose an official Minecraft release from the list.');
      const loaders = { ...config.loaders };
      if (update.loader === 'vanilla') delete loaders[update.version];
      else if (typeof update.loader === 'string' && Object.hasOwn(availableLoaders(update.version), update.loader)) {
        loaders[update.version] = update.loader;
      } else if (update.loader !== undefined) {
        throw new Error('Choose a compatible mod loader for this version.');
      }
      return saveSettings({ ...config, loaders, version: update.version });
    },
    play: launch,
    cancel: () => {
      if (job && !job.running) job.controller.abort();
    },
    showFolder: async (type, version, loader) => {
      if (!config.gameDir) throw new Error('Choose a Minecraft folder first.');
      if (type === 'log') {
        const log = lastLogFile || privateLogPath(runtimeRoot, config);
        if (!await fileExists(log)) throw new Error('The log file appears after Minecraft starts.');
        shell.showItemInFolder(log);
        return;
      }
      if (type !== 'game' && type !== 'mods' && type !== 'shaderpacks') throw new Error('Unknown folder.');
      let folder = config.gameDir;
      if (type === 'mods') folder = await createModsFolder({ ...config, version }, loader);
      if (type === 'shaderpacks') folder = await createShaderpacksFolder({ ...config, version });
      const error = await shell.openPath(folder);
      if (error) throw new Error('Windows could not open the folder.');
    },
    signIn: beginLogin,
    cancelSignIn: () => login?.abort(),
    signOut: async () => {
      if (job || login || skinOperation || signingOut || updates?.installing) {
        throw new Error('Finish the current operation first.');
      }
      signingOut = true;
      try {
        await persist({ ...config, profileMode: 'local' });
        await fs.rm(accountFile, { force: true });
        account = null;
        showAuth({ kind: 'idle', accountName: '' });
        return snapshot();
      } finally {
        signingOut = false;
        updates?.tryInstall();
      }
    },
    openLogin: () => {
      if (authStatus.kind === 'code') return shell.openExternal(LOGIN_URL);
    },
    copyCode: () => {
      if (authStatus.kind === 'code') clipboard.writeText(authStatus.code);
    }
  };
  for (const [name, handler] of Object.entries(actions)) {
    ipcMain.handle('xldf:' + name, (event, ...args) => {
      if (event.sender !== mainWindow?.webContents
        || event.senderFrame !== event.sender.mainFrame
        || event.senderFrame?.url !== pathToFileURL(INDEX).href) {
        throw new Error('The command came from an unknown window.');
      }
      return handler(...args);
    });
  }
}

function createWindow() {
  const icon = nativeImage.createFromPath(path.join(__dirname, 'ui', 'icon.png'));
  mainWindow = new BrowserWindow({
    title: 'XLDF Launcher',
    width: 1160, height: 790, minWidth: 790, minHeight: 640,
    backgroundColor: '#0e101a',
    icon,
    autoHideMenuBar: true, show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false
    }
  });
  mainWindow.setIcon(icon);
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', event => event.preventDefault());
  mainWindow.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  mainWindow.once('ready-to-show', async () => {
    if (startupWindow && !preparingUpdate) {
      startupWindow.advance('Starting the launcher…', 100, config.language);
      await delay(180);
    }
    if (mainWindow.isDestroyed()) return;
    if (!preparingUpdate) {
      mainWindow.show();
      destroyStartup();
    }
    const previousUpdate = updateReadyId ? announceUpdatedLauncher(app, updateReadyId)
      : updateRecoveryId ? cleanUpdateSession(app, updateRecoveryId) : null;
    void previousUpdate?.catch(console.error).finally(() => {
      finishingPreviousUpdate = false;
      updates?.tryInstall();
    });
  });
  mainWindow.on('close', event => {
    if (skinOperation || modOperation || signingOut || (updates?.installing && !closingForUpdate)) event.preventDefault();
    if (job?.running) {
      event.preventDefault();
      mainWindow.hide();
    } else if (job || login) {
      event.preventDefault();
      job?.controller.abort();
      login?.abort();
    }
  });
  void mainWindow.loadFile(INDEX).catch(error => {
    dialog.showErrorBox('XLDF Launcher', message(error));
    app.quit();
  });
}

async function initialize(splash) {
  startupWindow = splash;
  const active = await activeUpdate(app.getPath('userData'));
  if (active && active.id !== updateReadyId && active.id !== updateRecoveryId) {
    destroyStartup();
    app.quit();
    return;
  }
  globalThis.fetch = net.fetch.bind(net);
  const catalogFile = path.join(app.getPath('userData'), 'release-catalog.json');
  const cachedCatalog = await loadCatalog(catalogFile);
  void refreshCatalog(catalogFile, cachedCatalog).then(changed => {
    if (changed) send('releaseCatalog', releaseOptions());
  }).catch(console.error);
  hasUpdateLog = await fileExists(updateLogPath(app.getPath('userData'))).catch(() => false);
  configFile = path.join(app.getPath('userData'), 'settings.json');
  accountFile = path.join(app.getPath('userData'), 'account.enc');
  historyFile = path.join(app.getPath('userData'), 'mod-history.json');
  playStats = await openPlayStats(path.join(app.getPath('userData'), 'play-stats.json'));
  modHistory = await readHistory(historyFile);
  skinLibrary = createSkinLibrary(app.getPath('userData'), png => nativeImage.createFromBuffer(png).toPNG());
  runtimeRoot = path.join(app.getPath('userData'), 'minecraft-runtime');
  await fs.mkdir(runtimeRoot, { recursive: true });
  if (!(await fs.lstat(runtimeRoot)).isDirectory()) throw new Error('The runtime cache folder is invalid.');
  try {
    config = settingValues(await readJson(configFile, {}), MAX_RAM);
  } catch {
    config = settingValues({}, MAX_RAM);
    errorAtStartup = 'Could not read your saved settings. Choose your Minecraft folder again.';
  }
  const local = !app.isPackaged && await readJson(path.join(__dirname, 'build-config.local.json'), {});
  const build = await readJson(path.join(__dirname, 'build-config.json'), {});
  const origin = onlineOrigin(build.onlineUrl || (!app.isPackaged && process.env.XLDF_ONLINE_URL));
  const onlineId = origin ? await onlineIdentity(path.join(app.getPath('userData'), 'online-id.json')).catch(() => null) : null;
  online = createOnline(origin, onlineId, counts => send('onlineCounts', counts));
  powerMonitor.on('suspend', () => { void playStats.stop(); });
  powerMonitor.on('resume', () => { if (job?.playing) playStats.start(); });
  if (onlineId) {
    let quitting = false;
    let quitReady = false;
    app.on('before-quit', event => {
      if (quitReady || !config.shareOnline) return;
      event.preventDefault();
      if (quitting) return;
      quitting = true;
      void Promise.race([online.enable(false), delay(3500, undefined, { ref: false })])
        .finally(() => { quitReady = true; app.quit(); });
    });
  }
  void online.enable(config.shareOnline);

  const candidate = [local?.clientId, process.env.XLDF_MSA_CLIENT_ID, build.clientId].find(validClientId);
  clientId = candidate || '';
  presence.configure(DISCORD_APP_ID);
  app.once('before-quit', () => presence.stop());
  if (clientId && safeStorage.isEncryptionAvailable() && await fileExists(accountFile)) {
    try {
      const stored = JSON.parse(safeStorage.decryptString(await fs.readFile(accountFile)));
      if (stored.clientId === clientId && stored.refreshToken) account = stored;
    } catch {
      errorAtStartup = 'Your Microsoft session needs attention. Sign in again.';
    }
  }
  if (!account) config.profileMode = 'local';
  if (config.gameDir) {
    try {
      await createGameFolders(config.gameDir);
    } catch {
      errorAtStartup = 'The Minecraft folder is unavailable. Choose another one in Settings.';
    }
  } else {
    const adjacent = defaultFolder();
    try {
      await saveSettings({ ...config, gameDir: adjacent });
    } catch {
      try {
        await saveSettings({ ...config, gameDir: path.join(app.getPath('documents'), 'XLDF Minecraft') });
        errorAtStartup = 'Could not write next to the launcher. A game folder was created in Documents.';
      } catch {
        errorAtStartup = 'Could not create the Minecraft folder. Choose a writable folder.';
      }
    }
  }
  if (app.isPackaged && process.platform === 'win32' && build.githubRepository) {
    if (build.updatePublicKey) {
      const { autoUpdater } = require('electron-updater');
      configureSignedUpdates(autoUpdater, build.githubRepository, build.updatePublicKey);
      const canUpdate = () => !job && !login && !skinOperation && !modOperation && !signingOut && !finishingPreviousUpdate;
      const decide = updateDecision(path.join(app.getPath('userData'), 'update-deferrals.json'), app.getVersion(), askAboutUpdate);
      updates = createUpdates(autoUpdater, canUpdate, showUpdate, openLauncherUpdate, decide);
      showUpdate({ kind: 'idle', text: 'Check for new versions of XLDF Launcher.' });
    } else {
      showUpdate({ kind: 'disabled', text: 'Automatic updates require a build with a trusted update key.' });
    }
  }
  registerHandlers();
  if (updates && !updateReadyId && !updateRecoveryId) {
    startupWindow?.advance('Checking for updates…', 36, config.language);
    await updates.check(() => checkStartupRelease(build.githubRepository, build.updatePublicKey,
      app.getVersion(), AbortSignal.timeout(5500)));
  }
  if (!closingForUpdate && !preparingUpdate) showLauncher();
}

function startWorker() {
  const id = updateArgument('update-worker');
  return runUpdateWorker(app, id).catch(async error => {
    const file = path.join(sessionDirectory(app, id), 'worker-error.json');
    await writeAtomic(file, JSON.stringify({ message: message(error) })).catch(() => {});
    app.exit(1);
  });
}

module.exports = { initialize, startWorker, foregroundWindow };
