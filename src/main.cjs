'use strict';

const { app, BrowserWindow, dialog, ipcMain, shell, clipboard, safeStorage, net, nativeImage } = require('electron');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs/promises');
const { pathToFileURL } = require('node:url');
const { readJson, writeAtomic, fileExists } = require('./files.cjs');
const { ramLimit, settingValues, validNickname } = require('./settings.cjs');
const { prepareGame, privateLogPath, runGame } = require('./minecraft.cjs');
const { beginOptionsSync } = require('./minecraft-options.cjs');
const { beginServerSync } = require('./minecraft-servers.cjs');
const { versions, getVersion, createVersionFolders, createModsFolder, createShaderpacksFolder, supportsMods, availableLoaders, loaderNames } = require('./versions.cjs');
const { validClientId, signIn, renew, localProfile, LOGIN_URL } = require('./account.cjs');
const { DISCORD_APP_ID, createPresence } = require('./presence.cjs');
const { createUpdates } = require('./updates.cjs');
const { optifineDetails, importOptifine } = require('./optifine.cjs');
const { SOURCES, createModProviders, identifier } = require('./mod-providers.cjs');
const { installedTargets, resolveMods, installMods, UNAVAILABLE } = require('./mod-downloads.cjs');
const { createSkinLibrary, uploadSkin } = require('./skins.cjs');
const { configureSignedUpdates } = require('./signed-updater.cjs');
const { startUpdateSession, announceUpdatedLauncher, cleanUpdateSession, activeUpdate, updateArgument, sessionDirectory } = require('./update-session.cjs');

const { updateLogPath, beginUpdateLog, appendUpdateLog } = require('./update-log.cjs');
const { runUpdateWorker } = require('./update-worker.cjs');
const { createUpdateWindow } = require('./update-window.cjs');

const INDEX = path.join(__dirname, 'ui', 'index.html');
const MAX_RAM = ramLimit(os.totalmem());
const presence = createPresence();
let mainWindow;
let preparingUpdate;
let config;
let account = null;
let clientId = '';
let configFile;
let accountFile;
let login;
let signingOut = false;
let skinLibrary;
let skinOperation = false;
let modOperation = false;
let curseForgeKey = '';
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

async function openLauncherUpdate(release) {
  const data = app.getPath('userData');
  await beginUpdateLog(data, `XLDF Launcher ${app.getVersion()} → ${release.version}`);
  hasUpdateLog = await fileExists(updateLogPath(data)).catch(() => false);
  let screen;
  let shown = false;
  try {
    screen = createUpdateWindow();
    preparingUpdate = screen;
    screen.window.once('closed', () => {
      if (preparingUpdate === screen) preparingUpdate = undefined;
      if (!closingForUpdate && !mainWindow.isDestroyed()) mainWindow.show();
    });
    await screen.show();
    shown = true;
    screen.advance(`Preparing to update to XLDF Launcher ${release.version}…`);
    mainWindow.hide();
    await startUpdateSession(app, release);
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

function snapshot() {
  return {
    config, maxRamMb: MAX_RAM, totalRamMb: Math.floor(os.totalmem() / 1048576),
    suggestedFolder: defaultFolder(), version: config.version, launcherVersion: app.getVersion(),
    versions: versions.map(version => ({ ...version, loaders: Object.keys(availableLoaders(version.id)) })),
    accountName: accountName(), accountEnabled: Boolean(clientId), status, authStatus, lastLog, errorAtStartup,
    loaderNames, updateStatus, modOperation, curseForgeConnected: Boolean(curseForgeKey)
  };
}

async function persist(settings) {
  await writeAtomic(configFile, JSON.stringify(settings, null, 2) + '\n');
  config = settings;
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

async function launch() {
  if (job || updates?.installing || login || skinOperation || modOperation || signingOut) return;
  if (!config.gameDir) throw new Error('Choose a Minecraft folder first.');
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
      beginOptionsSync(launchConfig, prepared.game).catch(error => syncError('settings', error)),
      beginServerSync(launchConfig, prepared.game).catch(error => syncError('servers', error))
    ]);
    signal.throwIfAborted();
    const result = await runGame(prepared, profile.accessToken, () => {
      job.running = true;
      presence.update(launchConfig.version, loaderNames[prepared.loader]);
      showStatus('running', 'Minecraft is running', label, 100);
      if (launchConfig.hideOnLaunch) mainWindow?.hide();
    }, log);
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
      title: 'Import a Minecraft skin', properties: ['openFile'],
      filters: [{ name: 'PNG skin', extensions: ['png'] }]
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
      title: 'Save the PNG for Minecraft.net',
      defaultPath: skin.name.replace(/[<>:"/\\|?*]/g, '_') + '.png',
      filters: [{ name: 'PNG skin', extensions: ['png'] }]
    });
    if (result.canceled) return false;
    await writeAtomic(result.filePath, Buffer.from(skin.png, 'base64'));
    await shell.openExternal('https://www.minecraft.net/en-us/msaprofile/mygames/editskin');
    return true;
  });
}

function curseKeyPath() {
  return path.join(app.getPath('userData'), 'curseforge.enc');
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

async function searchMods(source, query, page) {
  if (![...SOURCES, 'all'].includes(source) || typeof query !== 'string' || query.length > 100 ||
    !Number.isInteger(page) || page < 0 || page > 199) throw new Error('Invalid mod search.');
  const active = source === 'all' ? SOURCES.filter(name => name !== 'curseforge' || curseForgeKey) : [source];
  const providers = createModProviders(curseForgeKey);
  const replies = await Promise.allSettled(active.map(name => providers.search(name, query.trim(), page)));
  const results = [];
  const errors = [];
  let more = false;
  for (const [index, reply] of replies.entries()) {
    if (reply.status === 'fulfilled') {
      results.push(...reply.value.results);
      more ||= reply.value.more;
    } else {
      errors.push((active[index] === 'curseforge' ? 'CurseForge' : 'Modrinth') + ' — ' + message(reply.reason));
    }
  }
  return { results, errors, more };
}

function modSource(source, id) {
  if (!SOURCES.includes(source)) throw new Error('Unknown mod catalog.');
  return identifier(source, id);
}

async function setCurseForgeKey(value) {
  if (typeof value !== 'string' || (value !== '' && !/^[!-~]{8,512}$/.test(value))) {
    throw new Error('Enter a valid CurseForge API key.');
  }
  if (modOperation) throw new Error('Wait for the mod installation to finish.');
  if (!value) {
    await fs.rm(curseKeyPath(), { force: true });
    curseForgeKey = '';
    return false;
  }
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows could not securely save the API key.');
  await createModProviders(value).search('curseforge', '', 0);
  await writeAtomic(curseKeyPath(), safeStorage.encryptString(value));
  curseForgeKey = value;
  return true;
}

function registerHandlers() {
  ipcMain.handle('xldf:open-previous-launcher', event => {
    if (preparingUpdate?.canReturn && preparingUpdate.accepts(event)) preparingUpdate.window.close();
  });
  const actions = {
    state: snapshot,
    searchMods,
    installedModTargets: () => installedTargets(config, runtimeRoot),
    setCurseForgeKey,
    openCurseForgeAccess: () => shell.openExternal('https://support.curseforge.com/support/solutions/articles/9000208346'),
    openModPage: (source, id, slug) => {
      const project = modSource(source, id);
      if (slug && (typeof slug !== 'string' || !/^[a-zA-Z0-9_-]{1,150}$/.test(slug))) throw new Error('Invalid project link.');
      if (source === 'modrinth') return shell.openExternal('https://modrinth.com/mod/' + (slug || project));
      return shell.openExternal(slug ? 'https://www.curseforge.com/minecraft/mc-mods/' + slug : 'https://www.curseforge.com/minecraft/search');
    },
    modCompatibility: async (source, id, loader) => {
      const project = modSource(source, id);
      if (!supportsMods(loader)) return [];
      const games = (await installedTargets(config, runtimeRoot)).filter(target => target.loader === loader).map(target => target.game);
      return games.length ? createModProviders(curseForgeKey).compatibility(source, project, games, loader) : [];
    },
    installCatalogMod: (source, id, game, loader) => withModOperation(async () => {
      const project = modSource(source, id);
      await checkModTarget(loader, game);
      const signal = AbortSignal.timeout(10 * 60_000);
      const files = await resolveMods(createModProviders(curseForgeKey), source, project, game, loader, signal);
      return installMods({ ...config, version: game }, files, loader, signal, (file, done, total) =>
        send('modProgress', { file, done, total }), curseForgeKey);
    }),
    optifineDetails: version => optifineDetails({ ...config, version }),
    openOptifineDownload: version => {
      const file = availableLoaders(version).optifine;
      if (!file) throw new Error('OptiFine is unavailable for this version.');
      return shell.openExternal('https://optifine.net/adloadx?f=' + encodeURIComponent(file));
    },
    importOptifine: version => withModOperation(async () => {
      if (!config.gameDir || !availableLoaders(version).optifine) throw new Error('Choose a supported OptiFine version first.');
      const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Import the official OptiFine installer', properties: ['openFile'],
        filters: [{ name: 'OptiFine installer', extensions: ['jar'] }]
      });
      return result.canceled ? null : importOptifine({ ...config, version }, path.join(runtimeRoot, 'cache'), result.filePaths[0]);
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
        title: 'Choose a Minecraft folder',
        defaultPath: config.gameDir || app.getPath('documents'),
        properties: ['openDirectory', 'createDirectory']
      });
      return result.filePaths[0] || '';
    },
    chooseJava: async () => {
      if (job || updates?.installing) throw new Error('Finish the current operation first.');
      const required = getVersion(config.version).javaMajor;
      const result = await dialog.showOpenDialog(mainWindow, {
        title: `Choose Java ${required}`, defaultPath: config.javaPaths[required] || undefined,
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
    save: saveSettings,
    saveOptions: async update => {
      if (!getVersion(update?.version)) throw new Error('Choose an official Minecraft release from the list.');
      if (!validNickname(update.nickname)) throw new Error('Use 3–16 letters, numbers, or underscores in your player name.');
      const loaders = { ...config.loaders };
      if (update.loader === 'vanilla') delete loaders[update.version];
      else if (typeof update.loader === 'string' && Object.hasOwn(availableLoaders(update.version), update.loader)) {
        loaders[update.version] = update.loader;
      } else if (update.loader !== undefined) {
        throw new Error('Choose a compatible mod loader for this version.');
      }
      return saveSettings({ ...config, loaders, version: update.version, nickname: update.nickname });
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
  mainWindow.once('ready-to-show', () => {
    if (!preparingUpdate) mainWindow.show();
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
  mainWindow.loadFile(INDEX);
}

async function initialize() {
  const active = await activeUpdate(app.getPath('userData'));
  if (active && active.id !== updateReadyId && active.id !== updateRecoveryId) {
    app.quit();
    return;
  }
  globalThis.fetch = net.fetch.bind(net);
  hasUpdateLog = await fileExists(updateLogPath(app.getPath('userData'))).catch(() => false);
  configFile = path.join(app.getPath('userData'), 'settings.json');
  accountFile = path.join(app.getPath('userData'), 'account.enc');
  if (safeStorage.isEncryptionAvailable()) {
    try {
      curseForgeKey = safeStorage.decryptString(await fs.readFile(curseKeyPath()));
    } catch {
      curseForgeKey = '';
    }
  }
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
  const candidate = [local?.clientId, process.env.XLDF_MSA_CLIENT_ID, build.clientId].find(validClientId);
  clientId = candidate || '';
  presence.configure(DISCORD_APP_ID);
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
      updates = createUpdates(autoUpdater, canUpdate, showUpdate, openLauncherUpdate);
      showUpdate({ kind: 'idle', text: 'Check for new versions of XLDF Launcher.' });
    } else {
      showUpdate({ kind: 'disabled', text: 'Automatic updates require a build with a trusted update key.' });
    }
  }
  registerHandlers();
  createWindow();
  if (!updateReadyId && !updateRecoveryId) void updates?.check();
}

const updateWorkerId = updateArgument('update-worker');
if (updateWorkerId && app.isPackaged && process.platform === 'win32') {
  void runUpdateWorker(app, updateWorkerId).catch(async error => {
    const file = path.join(sessionDirectory(app, updateWorkerId), 'worker-error.json');
    await writeAtomic(file, JSON.stringify({ message: message(error) })).catch(() => {});
    app.exit(1);
  });
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppUserModelId('com.xldf.launcher');
  app.on('second-instance', () => {
    const window = preparingUpdate?.window || mainWindow;
    if (window?.isMinimized()) window.restore();
    window?.show();
    window?.focus();
  });
  app.on('before-quit', () => presence.stop());
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(initialize).catch(error => {
    dialog.showErrorBox('XLDF Launcher', message(error));
    app.quit();
  });
}
