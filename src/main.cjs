'use strict';

const { app, BrowserWindow, dialog, ipcMain, shell, clipboard, safeStorage, net } = require('electron');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs/promises');
const { pathToFileURL } = require('node:url');
const { readJson, writeAtomic, fileExists } = require('./files.cjs');
const { ramLimit, settingValues, validNickname } = require('./settings.cjs');
const { prepareGame, runGame } = require('./minecraft.cjs');
const { versions, getVersion, gameFolder } = require('./versions.cjs');
const { validClientId, signIn, renew, localProfile, LOGIN_URL } = require('./account.cjs');

const INDEX = path.join(__dirname, 'ui', 'index.html');
const MAX_RAM = ramLimit(os.totalmem());
let mainWindow;
let config;
let account = null;
let clientId = '';
let configFile;
let accountFile;
let login;
let job;
let status = { kind: 'idle', title: 'Готово до запуску', detail: '', percent: 0 };
let authStatus = { kind: 'idle' };
let lastLog = '';
let lastGameFolder = '';
let errorAtStartup = '';

const message = error => error?.message || 'Сталася невідома помилка.';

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
    accountName: accountName(), accountEnabled: Boolean(clientId), status, authStatus, lastLog, errorAtStartup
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
  if (!clientId) throw new Error('Для входу потрібен налаштований Microsoft Client ID.');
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
  }
}

function folderInside(folder, parent) {
  const relative = path.relative(parent, folder);
  return !relative || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative));
}

async function saveSettings(update) {
  if (job) throw new Error('Дочекайтеся завершення гри або скасуйте підготовку.');
  if (!update || typeof update !== 'object') throw new Error('Налаштування мають неправильний формат.');
  const settings = settingValues(update, MAX_RAM);
  if (!settings.gameDir) throw new Error('Виберіть папку Minecraft.');
  if (app.isPackaged && folderInside(settings.gameDir, path.dirname(app.getPath('exe')))) {
    throw new Error('Виберіть папку Minecraft поза каталогом встановлення XLDF Launcher.');
  }
  if (settings.profileMode === 'microsoft' && !account) throw new Error('Спочатку увійдіть через Microsoft.');
  await createGameFolders(settings.gameDir);
  await persist(settings);
  return config;
}

async function launch() {
  if (job) return;
  if (!config.gameDir) throw new Error('Спочатку виберіть папку Minecraft.');
  const launchConfig = { ...config };
  const controller = new AbortController();
  const { signal } = controller;
  job = { controller, running: false };
  lastLog = '';
  send('log', { clear: true });
  let prepared;
  const label = launchConfig.version + ' Vanilla';
  try {
    showStatus('preparing', 'Підготовка Minecraft', label, 1);
    let profile = localProfile(launchConfig.nickname);
    if (launchConfig.profileMode === 'microsoft') {
      if (!clientId || !account) throw new Error('Увійдіть через Microsoft або виберіть локальний профіль.');
      showStatus('preparing', 'Перевірка облікового запису', accountName(), 2);
      profile = await renew(clientId, account, signal);
      signal.throwIfAborted();
      if (profile !== account) await storeAccount(profile);
      profile = { ...profile, clientId };
    }
    prepared = await prepareGame(launchConfig, profile, app.getVersion(), (...progress) => {
      const [title, percent, detail] = progress;
      showStatus('preparing', title, detail, percent);
    }, signal);
    signal.throwIfAborted();
    lastGameFolder = prepared.game;
    const result = await runGame(prepared, profile.accessToken, () => {
      job.running = true;
      showStatus('running', 'Minecraft запущено', label, 100);
      if (launchConfig.hideOnLaunch) mainWindow?.hide();
    }, text => {
      lastLog = (lastLog + text).slice(-100_000);
      send('log', { text });
    });
    if (result.code !== 0) {
      const code = result.code ?? result.signal ?? '?';
      throw new Error(`Minecraft завершився з кодом ${code}. Відкрийте «Журнал», щоб переглянути причину.`);
    }
    showStatus('idle', 'Minecraft закрито');
  } catch (error) {
    await prepared?.cleanup().catch(() => {});
    if (signal.aborted && !job.running) showStatus('idle', 'Запуск скасовано');
    else showStatus('error', 'Помилка запуску', message(error));
  } finally {
    job = undefined;
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) mainWindow.show();
  }
}

function registerHandlers() {
  const actions = {
    state: snapshot,
    chooseGameDir: async () => {
      const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Виберіть папку Minecraft',
        defaultPath: config.gameDir || app.getPath('documents'),
        properties: ['openDirectory', 'createDirectory']
      });
      return result.filePaths[0] || '';
    },
    chooseJava: async () => {
      const required = getVersion(config.version).javaMajor;
      const result = await dialog.showOpenDialog(mainWindow, {
        title: `Виберіть Java ${required}`, defaultPath: config.javaPaths[required] || undefined,
        properties: ['openFile'], filters: process.platform === 'win32' ? [{ name: 'Java (java.exe)', extensions: ['exe'] }] : undefined
      });
      const executable = result.filePaths[0] || '';
      const expected = process.platform === 'win32' ? 'java.exe' : 'java';
      if (executable && path.basename(executable).toLowerCase() !== expected) {
        throw new Error(`Виберіть файл ${expected} у папці bin інсталяції Java ${required}.`);
      }
      return executable;
    },
    save: saveSettings,
    saveOptions: async update => {
      if (!getVersion(update?.version)) throw new Error('Виберіть офіційний реліз Minecraft зі списку.');
      if (!validNickname(update.nickname)) throw new Error('Нік має містити 3–16 латинських літер, цифр або «_».');
      return saveSettings({ ...config, version: update.version, nickname: update.nickname });
    },
    play: launch,
    cancel: () => {
      if (job && !job.running) job.controller.abort();
    },
    showFolder: async type => {
      if (!config.gameDir) throw new Error('Спочатку виберіть папку Minecraft.');
      if (type === 'log') {
        const root = lastGameFolder || gameFolder(config);
        const log = path.join(root, 'xldf-console.log');
        if (!await fileExists(log)) throw new Error('Журнал з’явиться після запуску Minecraft.');
        shell.showItemInFolder(log);
        return;
      }
      const error = await shell.openPath(config.gameDir);
      if (error) throw new Error('Windows не вдалося відкрити папку Minecraft.');
    },
    signIn: beginLogin,
    cancelSignIn: () => login?.abort(),
    signOut: async () => {
      if (job || login) throw new Error('Спочатку завершіть поточну операцію.');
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
      if (event.senderFrame?.url !== pathToFileURL(INDEX).href || event.sender !== mainWindow?.webContents) {
        throw new Error('Команда надійшла з невідомого джерела.');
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
  try {
    config = settingValues(await readJson(configFile, {}), MAX_RAM);
  } catch {
    config = settingValues({}, MAX_RAM);
    errorAtStartup = 'Не вдалося прочитати збережені налаштування. Виберіть папку Minecraft ще раз.';
  }
  const local = !app.isPackaged && await readJson(path.join(__dirname, 'build-config.local.json'), {});
  const build = await readJson(path.join(__dirname, 'build-config.json'), {});
  const candidate = [local?.clientId, process.env.XLDF_MSA_CLIENT_ID, build.clientId].find(validClientId);
  clientId = candidate || '';
  if (clientId && safeStorage.isEncryptionAvailable() && await fileExists(accountFile)) {
    try {
      const stored = JSON.parse(safeStorage.decryptString(await fs.readFile(accountFile)));
      if (stored.clientId === clientId && stored.refreshToken) account = stored;
    } catch {
      errorAtStartup = 'Сеанс Microsoft потрібно відновити. Увійдіть ще раз.';
    }
  }
  if (!account) config.profileMode = 'local';
  if (config.gameDir) {
    try {
      await createGameFolders(config.gameDir);
    } catch {
      errorAtStartup = 'Папка Minecraft недоступна. Виберіть іншу в налаштуваннях.';
    }
  } else {
    const adjacent = defaultFolder();
    try {
      await saveSettings({ ...config, gameDir: adjacent });
    } catch {
      try {
        await saveSettings({ ...config, gameDir: path.join(app.getPath('documents'), 'XLDF Minecraft') });
        errorAtStartup = 'Не вдалося записати файли поруч із лаунчером. Створено папку в «Документах».';
      } catch {
        errorAtStartup = 'Не вдалося створити папку Minecraft. Виберіть доступну папку.';
      }
    }
  }
  registerHandlers();
  createWindow();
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
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(initialize).catch(error => {
    dialog.showErrorBox('XLDF Launcher', message(error));
    app.quit();
  });
}
