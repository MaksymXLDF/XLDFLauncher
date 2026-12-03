'use strict';

const { app, BrowserWindow, dialog, ipcMain, shell, clipboard, safeStorage, net } = require('electron');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs/promises');
const { pathToFileURL } = require('node:url');
const { readJson, writeAtomic, fileExists } = require('./files.cjs');
const { ramLimit, settingValues, validNickname } = require('./settings.cjs');
const { prepareGame, privateLogPath, runGame } = require('./minecraft.cjs');
const { versions, getVersion } = require('./versions.cjs');
const { validClientId, signIn, renew, localProfile, LOGIN_URL } = require('./account.cjs');
const { DISCORD_APP_ID, createPresence, validDiscordAppId } = require('./presence.cjs');
const { createUpdates } = require('./updates.cjs');
const { configureSignedUpdates } = require('./signed-updater.cjs');

const INDEX = path.join(__dirname, 'ui', 'index.html');
const MAX_RAM = ramLimit(os.totalmem());
const presence = createPresence();
let mainWindow;
let config;
let account = null;
let clientId = '';
let configFile;
let accountFile;
let login;
let job;
let status = { kind: 'idle', title: 'Ready to Play', detail: '', percent: 0 };
let authStatus = { kind: 'idle' };
let lastLog = '';
let lastLogFile = '';
let runtimeRoot;
const selectedJava = new Set();
let errorAtStartup = '';
let defaultDiscordAppId = '';
let updates;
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
  updateStatus = value;
  send('update', updateStatus);
}

function refreshPresence() {
  presence.configure(config.discordEnabled ? config.discordAppId || defaultDiscordAppId : '');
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
  await fs.mkdir(path.join(folder, 'version'), { recursive: true });
  await fs.mkdir(path.join(folder, 'java'), { recursive: true });
}

function snapshot() {
  return {
    config, maxRamMb: MAX_RAM, totalRamMb: Math.floor(os.totalmem() / 1048576),
    suggestedFolder: defaultFolder(), version: config.version, versions, launcherVersion: app.getVersion(),
    accountName: accountName(), accountEnabled: Boolean(clientId), status, authStatus, lastLog, errorAtStartup,
    defaultDiscordAppId, updateStatus
  };
}

async function persist(settings) {
  await writeAtomic(configFile, JSON.stringify(settings, null, 2) + '\n');
  config = settings;
  refreshPresence();
}

async function storeAccount(profile) {
  if (safeStorage.isEncryptionAvailable()) {
    const session = { clientId, name: profile.name, id: profile.id, refreshToken: profile.refreshToken };
    await writeAtomic(accountFile, safeStorage.encryptString(JSON.stringify(session)));
  }
  account = profile;
}

async function beginLogin() {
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
  if (job) throw new Error('Close Minecraft or cancel the launch before changing settings.');
  if (!update || typeof update !== 'object') throw new Error('Invalid settings.');
  if (update.discordAppId && !validDiscordAppId(update.discordAppId)) {
    throw new Error('Enter a valid Discord Application ID.');
  }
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
  if (job || updates?.installing) return;
  if (!config.gameDir) throw new Error('Choose a Minecraft folder first.');
  const launchConfig = { ...config };
  const controller = new AbortController();
  const { signal } = controller;
  job = { controller, running: false };
  lastLog = '';
  send('log', { clear: true });
  let prepared;
  const label = launchConfig.version + ' Vanilla';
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
    lastLogFile = prepared.logFile;
    const result = await runGame(prepared, profile.accessToken, () => {
      job.running = true;
      presence.update(launchConfig.version);
      showStatus('running', 'Minecraft is running', label, 100);
      if (launchConfig.hideOnLaunch) mainWindow?.hide();
    }, text => {
      lastLog = (lastLog + text).slice(-100_000);
      send('log', { text });
    });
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

function registerHandlers() {
  const actions = {
    state: snapshot,
    chooseGameDir: async () => {
      const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Choose a Minecraft folder',
        defaultPath: config.gameDir || app.getPath('documents'),
        properties: ['openDirectory', 'createDirectory']
      });
      return result.filePaths[0] || '';
    },
    chooseJava: async () => {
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
      return saveSettings({ ...config, version: update.version, nickname: update.nickname });
    },
    play: launch,
    cancel: () => {
      if (job && !job.running) job.controller.abort();
    },
    showFolder: async type => {
      if (!config.gameDir) throw new Error('Choose a Minecraft folder first.');
      if (type === 'log') {
        const log = lastLogFile || privateLogPath(runtimeRoot, config);
        if (!await fileExists(log)) throw new Error('The log file appears after Minecraft starts.');
        shell.showItemInFolder(log);
        return;
      }
      const error = await shell.openPath(config.gameDir);
      if (error) throw new Error('Windows could not open the Minecraft folder.');
    },
    signIn: beginLogin,
    cancelSignIn: () => login?.abort(),
    signOut: async () => {
      if (job || login) throw new Error('Finish the current operation first.');
      await persist({ ...config, profileMode: 'local' });
      await fs.rm(accountFile, { force: true });
      account = null;
      showAuth({ kind: 'idle', accountName: '' });
      return snapshot();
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
  mainWindow = new BrowserWindow({
    title: 'XLDF Launcher',
    width: 1160, height: 790, minWidth: 790, minHeight: 640,
    backgroundColor: '#0e101a',
    icon: path.join(__dirname, 'ui', 'icon.png'),
    autoHideMenuBar: true, show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false
    }
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', event => event.preventDefault());
  mainWindow.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('close', event => {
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
  globalThis.fetch = net.fetch.bind(net);
  configFile = path.join(app.getPath('userData'), 'settings.json');
  accountFile = path.join(app.getPath('userData'), 'account.enc');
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
  defaultDiscordAppId = [local?.discordAppId, process.env.XLDF_DISCORD_APP_ID, build.discordAppId].find(validDiscordAppId) || DISCORD_APP_ID;
  refreshPresence();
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
      updates = createUpdates(autoUpdater, () => !job && !login && Boolean(config.gameDir), showUpdate);
      showUpdate({ kind: 'checking', text: 'Checking for launcher updates…' });
    } else {
      showUpdate({ kind: 'disabled', text: 'Automatic updates require a build with a trusted update key.' });
    }
  }
  registerHandlers();
  createWindow();
  void updates?.check();
}

app.setAppUserModelId('com.xldf.launcher');
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow?.isMinimized()) mainWindow.restore();
    mainWindow?.show();
    mainWindow?.focus();
  });
  app.on('before-quit', () => presence.stop());
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(initialize).catch(error => {
    dialog.showErrorBox('XLDF Launcher', message(error));
    app.quit();
  });
}
