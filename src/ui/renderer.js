'use strict';

const api = window.xldf;
const el = id => document.getElementById(id);
const RAM_FORMAT = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const ramDisplay = mb => RAM_FORMAT.format(mb / 1024) + ' GB';
const sectionNames = { home: 'Play', settings: 'Settings', account: 'Account', logs: 'Logs' };
let data;
let noticeTimer;
let view = 'home';
let optionWrites = Promise.resolve();
let launchRequested = false;

const currentVersion = () => data.versions.find(version => version.id === data.config.version);
const usesLocalProfile = () => data.config.profileMode === 'local';
const gameActive = () => launchRequested || ['preparing', 'running'].includes(data.status.kind);
const blocked = () => gameActive() || data.updateStatus.kind === 'installing';

function supportsLoader(version, loader) {
  return loader === 'vanilla' || version.loaders.includes(loader);
}

function renderVersionAvailability() {
  const loader = el('loader-select').value;
  for (const [index, option] of Array.from(el('version-select').options).entries()) {
    option.disabled = !supportsLoader(data.versions[index], loader);
  }
}

function renderLaunchOptions() {
  el('version-select').value = data.config.version;
  el('loader-select').value = data.config.loaders[data.config.version] || 'vanilla';
  renderVersionAvailability();
  el('nickname').value = usesLocalProfile() ? data.config.nickname : data.accountName;
  el('nickname').readOnly = !usesLocalProfile();
  el('nickname-hint').textContent = usesLocalProfile()
    ? 'Name used for local play.'
    : 'Name from your Minecraft profile.';
}

function saveLaunchOptions() {
  const update = {
    version: el('version-select').value,
    nickname: usesLocalProfile() ? el('nickname').value.trim() : data.config.nickname,
    loader: el('loader-select').value
  };
  const task = optionWrites.then(async () => {
    if (update.version === data.config.version && update.nickname === data.config.nickname
      && update.loader === (data.config.loaders[update.version] || 'vanilla')) return;
    data.config = await api.saveOptions(update);
    renderHome();
    renderSettings();
  });
  optionWrites = task.catch(() => {});
  return task;
}

function errorText(error) {
  return (error?.message || 'An unknown error occurred.').replace(/^Error invoking remote method '[^']+': Error: /, '');
}

function showNotice(text) {
  el('notice').textContent = text;
  el('notice').hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { el('notice').hidden = true; }, 6500);
}

function formMessage(id, text, error = false) {
  el(id).textContent = text;
  el(id).classList.toggle('error', error);
}

function act(callback, failure) {
  return async event => {
    event?.preventDefault();
    try {
      await callback();
    } catch (error) {
      const text = errorText(error);
      if (failure) formMessage(failure, text, true);
      else showNotice(text);
    }
  };
}

function displayPage(name) {
  if (view === name) return;
  view = name;
  for (const page of document.querySelectorAll('.page')) page.hidden = page.id !== name;
  for (const nav of document.querySelectorAll('nav [data-page]')) {
    const current = nav.dataset.page === name;
    nav.classList.toggle('current', current);
    if (current) nav.setAttribute('aria-current', 'page');
    else nav.removeAttribute('aria-current');
  }
  el('section-name').textContent = sectionNames[name];
  window.scrollTo(0, 0);
}

function renderResolution() {
  const isCustom = !blocked() && el('custom-resolution').checked && !el('fullscreen').checked;
  el('width').disabled = !isCustom;
  el('height').disabled = !isCustom;
}

function renderSettings() {
  const config = data.config;
  el('ram').max = data.maxRamMb;
  el('ram').value = config.ramMb;
  el('ram-value').textContent = ramDisplay(config.ramMb);
  el('ram-max').textContent = ramDisplay(data.maxRamMb);
  el('system-memory').textContent = 'Installed memory: ' + ramDisplay(data.totalRamMb);
  el('game-dir').value = config.gameDir;
  const { javaMajor } = currentVersion();
  el('java-label').textContent = 'Java ' + javaMajor;
  el('java-path').value = config.javaPaths[javaMajor] || '';
  el('custom-resolution').checked = config.customResolution;
  el('fullscreen').checked = config.fullscreen;
  el('hide-on-launch').checked = config.hideOnLaunch;
  el('width').value = config.width;
  el('height').value = config.height;
  renderResolution();
}

function renderUpdate(update) {
  if (!data) return;
  data.updateStatus = update;
  el('update-settings-text').textContent = update.text;
  renderUpdateScreen();
  renderControls();
}

function renderUpdateScreen() {
  const update = data.updateStatus;
  const inUpdate = !gameActive() && !el('setup').open
    && (['ready', 'installing'].includes(update.kind)
      || (update.kind === 'downloading' && !['pending', 'code'].includes(data.authStatus.kind)));
  el('update-screen').hidden = !inUpdate;
  el('app-shell').hidden = inUpdate;
  el('update-banner').hidden = inUpdate
    || !['checking', 'downloading', 'ready', 'waiting', 'installing', 'error'].includes(update.kind);
  el('update-text').textContent = update.text;
  el('update-stage').textContent = update.text;
  const percent = Number.isFinite(update.percent);
  el('update-progress').hidden = !percent;
  el('update-percentage').textContent = percent ? update.percent + '%' : '';
  if (percent) {
    el('update-progress').value = update.percent;
    el('update-screen-progress').value = update.percent;
  } else {
    el('update-screen-progress').removeAttribute('value');
  }
}

function renderHome() {
  const dir = data.config.gameDir;
  el('home-folder').textContent = dir.split(/[\\/]/).filter(Boolean).at(-1) || 'Choose folder';
  el('home-folder').title = dir;
  el('home-ram').textContent = ramDisplay(data.config.ramMb);
  el('hero-version').textContent = data.config.version;
  el('hero-loader').textContent = data.loaderNames[data.config.loaders[data.config.version] || 'vanilla'];
  renderModsLabel();
  el('identity-label').textContent = usesLocalProfile() ? data.config.nickname : data.accountName;
  el('build-number').textContent = data.launcherVersion;
}

function renderModsLabel() {
  const loader = el('loader-select').value;
  const vanilla = loader === 'vanilla';
  el('open-mods').disabled = vanilla;
  el('mods-version').textContent = vanilla ? 'Choose a mod loader'
    : data.loaderNames[loader] + ' · ' + el('version-select').value;
}

function renderStatus(status) {
  if (!data) return;
  data.status = status;
  const preparing = status.kind === 'preparing';
  const percent = Math.round(status.percent);
  el('play-status').textContent = status.title;
  el('play-status').classList.toggle('error', status.kind === 'error');
  el('play-detail').textContent = status.detail || (status.kind === 'idle' ? 'Required files download automatically.' : '');
  el('progress-label').textContent = percent + '%';
  el('progress-label').hidden = !preparing;
  el('game-progress').hidden = !preparing;
  el('game-progress').value = percent;
  el('cancel').hidden = !preparing;
  if (!preparing) el('cancel').disabled = false;
  renderUpdateScreen();
  renderControls();
}

function renderControls() {
  const disabled = blocked();
  for (const id of ['version-select', 'nickname', 'loader-select', 'ram', 'browse-game', 'browse-java',
    'reset-java', 'custom-resolution', 'fullscreen', 'hide-on-launch', 'save-settings']) el(id).disabled = disabled;
  const authPending = ['pending', 'code'].includes(data.authStatus.kind);
  el('play').disabled = disabled || authPending;
  el('play').querySelector('span').textContent = data.status.kind === 'running' ? 'In Game'
    : gameActive() ? 'Launching…' : 'Play';
  el('sign-in').disabled = disabled || !data.accountEnabled;
  el('sign-out').disabled = disabled || authPending;
  el('use-account').disabled = disabled || authPending || !usesLocalProfile();
  el('use-local').disabled = disabled || authPending || usesLocalProfile();
  renderResolution();
}

function renderAuth(auth) {
  if (!data) return;
  data.authStatus = auth;
  if (Object.hasOwn(auth, 'accountName')) data.accountName = auth.accountName;
  const signed = Boolean(data.accountName);
  const pending = auth.kind === 'pending' || auth.kind === 'code';

  el('account-description').textContent = signed
    ? 'Minecraft profile: ' + data.accountName
    : data.accountEnabled
      ? 'Sign in with an account that owns Minecraft Java Edition.'
      : 'This build needs an XLDF client ID with access to Minecraft Services.';
  el('sign-in').hidden = signed || pending;
  el('sign-out').hidden = !signed;
  el('use-account').hidden = !signed;
  el('cancel-auth').hidden = !pending;
  el('device-code').hidden = auth.kind !== 'code';
  el('code-value').textContent = auth.code || '';
  el('auth-actions').hidden = pending;
  if (auth.kind === 'error') formMessage('account-message', auth.text, true);
  if (auth.kind === 'pending') formMessage('account-message', 'Waiting for a Microsoft code…');
  if (auth.kind === 'code' || auth.kind === 'idle') formMessage('account-message', '');
  if (auth.kind === 'success') formMessage('account-message', 'Signed in. Select Use this profile to play.');
  renderUpdateScreen();
  renderControls();
}

function renderLog(update) {
  const log = el('log-output');
  if (update.clear) {
    log.textContent = '';
    return;
  }
  const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  log.textContent = (log.textContent + update.text).slice(-100_000);
  if (atEnd) log.scrollTop = log.scrollHeight;
}

async function browseFolder(input) {
  const folder = await api.chooseGameDir();
  if (folder) el(input).value = folder;
}

async function useProfile(profileMode) {
  await optionWrites;
  data.config = await api.save({ ...data.config, profileMode });
  renderLaunchOptions();
  renderHome();
  renderAuth(data.authStatus);
  displayPage('home');
}

async function ready() {
  data = await api.state();
  for (const [id, label] of Object.entries(data.loaderNames)) {
    const option = new Option(label, id);
    option.disabled = !data.versions.some(version => supportsLoader(version, id));
    el('loader-select').add(option);
  }
  for (const version of data.versions) {
    el('version-select').add(new Option(version.id, version.id));
  }
  renderLaunchOptions();
  renderHome();
  renderSettings();
  renderStatus(data.status);
  renderAuth(data.authStatus);
  renderUpdate(data.updateStatus);
  if (data.lastLog) el('log-output').textContent = data.lastLog;
  if (data.errorAtStartup) showNotice(data.errorAtStartup);
  if (!data.config.gameDir) {
    el('setup-dir').value = data.suggestedFolder;
    el('setup').showModal();
  }
}

for (const button of document.querySelectorAll('[data-page]')) {
  button.addEventListener('click', () => displayPage(button.dataset.page));
}
el('setup').addEventListener('cancel', event => event.preventDefault());
el('browse-setup').addEventListener('click', act(() => browseFolder('setup-dir'), 'setup-message'));
el('finish-setup').addEventListener('click', act(async () => {
  el('finish-setup').disabled = true;
  try {
    data.config = await api.save({ ...data.config, gameDir: el('setup-dir').value });
    el('setup').close();
    renderSettings();
    renderHome();
    renderUpdateScreen();
  } finally {
    el('finish-setup').disabled = false;
  }
}, 'setup-message'));
el('ram').addEventListener('input', () => { el('ram-value').textContent = ramDisplay(Number(el('ram').value)); });
el('custom-resolution').addEventListener('change', renderResolution);
el('fullscreen').addEventListener('change', renderResolution);
el('browse-game').addEventListener('click', act(() => browseFolder('game-dir'), 'settings-message'));
el('browse-java').addEventListener('click', act(async () => {
  const java = await api.chooseJava();
  if (java) el('java-path').value = java;
}, 'settings-message'));
el('reset-java').addEventListener('click', () => { el('java-path').value = ''; });
el('settings-form').addEventListener('submit', act(async () => {
  await optionWrites;
  const { javaMajor } = currentVersion();
  data.config = await api.save({
    ...data.config,
    ramMb: Number(el('ram').value),
    gameDir: el('game-dir').value,
    javaPaths: { ...data.config.javaPaths, [javaMajor]: el('java-path').value },
    customResolution: el('custom-resolution').checked,
    width: el('width').value,
    height: el('height').value,
    fullscreen: el('fullscreen').checked,
    hideOnLaunch: el('hide-on-launch').checked
  });
  renderSettings();
  renderHome();
  formMessage('settings-message', 'Settings saved');
}, 'settings-message'));
el('launch-options').addEventListener('submit', act(saveLaunchOptions));
el('version-select').addEventListener('change', act(async () => {
  renderModsLabel();
  await saveLaunchOptions();
}));
el('loader-select').addEventListener('change', act(async () => {
  const loader = el('loader-select').value;
  const selected = el('version-select');
  renderVersionAvailability();
  if (!selected.selectedOptions.length || selected.selectedOptions[0].disabled) {
    selected.value = data.versions.find(version => supportsLoader(version, loader)).id;
  }
  renderModsLabel();
  await saveLaunchOptions();
}));
el('nickname').addEventListener('change', act(async () => {
  if (el('nickname').reportValidity()) await saveLaunchOptions();
}));
el('play').addEventListener('click', act(async () => {
  if (!el('launch-options').reportValidity()) return;
  launchRequested = true;
  renderControls();
  try {
    await saveLaunchOptions();
    await api.play();
  } finally {
    launchRequested = false;
    renderUpdateScreen();
    renderControls();
  }
}));
el('cancel').addEventListener('click', act(async () => {
  el('cancel').disabled = true;
  await api.cancel();
}));
el('open-folder').addEventListener('click', act(() => api.showFolder('game')));
el('open-mods').addEventListener('click', act(() =>
  api.showFolder('mods', el('version-select').value, el('loader-select').value)));
el('open-log').addEventListener('click', act(() => api.showFolder('log')));
el('sign-in').addEventListener('click', act(() => api.signIn(), 'account-message'));
el('cancel-auth').addEventListener('click', act(() => api.cancelSignIn(), 'account-message'));
el('open-login').addEventListener('click', act(() => api.openLogin(), 'account-message'));
el('copy-code').addEventListener('click', act(async () => {
  await api.copyCode();
  formMessage('account-message', 'Code copied');
}, 'account-message'));
el('use-local').addEventListener('click', act(() => useProfile('local'), 'account-message'));
el('use-account').addEventListener('click', act(() => useProfile('microsoft'), 'account-message'));
el('sign-out').addEventListener('click', act(async () => {
  await optionWrites;
  data = await api.signOut();
  renderLaunchOptions();
  renderAuth(data.authStatus);
  renderHome();
}, 'account-message'));

if (api) {
  api.onStatus(renderStatus);
  api.onUpdate(renderUpdate);
  api.onAuth(renderAuth);
  api.onLog(renderLog);
  ready().catch(error => showNotice(errorText(error)));
} else {
  showNotice('Open this page from XLDF Launcher.');
}
