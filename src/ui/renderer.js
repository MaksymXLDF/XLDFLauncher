'use strict';

const api = window.xldf;
const el = id => document.getElementById(id);
const skinPreview = createSkinPreview(el('skin-preview'));
const RAM_FORMAT = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const ramDisplay = mb => RAM_FORMAT.format(mb / 1024) + ' GB';
const sectionNames = { home: 'Play', mods: 'Mods', skins: 'Skins', settings: 'Settings', account: 'Account', logs: 'Logs' };
let data;
let noticeTimer;
let view = 'home';
let optionWrites = Promise.resolve();
let launchRequested = false;
let savedSkins = [];
let skinsLoaded = false;
let selectedSkinId = '';
let previewedSkinId = '';
let skinBusy = false;
let activeOptifine;
let optifineRequest = 0;
const selectedSkin = () => savedSkins.find(skin => skin.id === selectedSkinId);

const currentVersion = () => data.versions.find(version => version.id === data.config.version);
const usesLocalProfile = () => data.config.profileMode === 'local';
const gameActive = () => launchRequested || ['preparing', 'running'].includes(data.status.kind);
const blocked = () => gameActive() || data.modOperation || data.updateStatus.kind === 'installing';
const modBrowser = createModBrowser(api, blocked);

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
  if (name === 'mods') modBrowser.open();
  if (name === 'skins' && !skinsLoaded && data && !skinBusy) {
    void act(() => withSkinControls(async () => {
      renderSkinLibrary(await api.listSkins());
      skinsLoaded = true;
    }), 'skin-message')();
  }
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
  renderUpdateBanner();
  renderControls();
}

function renderUpdateBanner() {
  const update = data.updateStatus;
  el('update-banner').hidden = !['checking', 'waiting', 'installing', 'error'].includes(update.kind);
  el('update-text').textContent = update.text;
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
  const optifine = loader === 'optifine';
  const game = el('version-select').value;
  el('open-mods').disabled = vanilla;
  el('mods-folder-title').textContent = optifine ? 'Open Shaders Folder' : 'Mods Folder';
  el('mods-version').textContent = vanilla ? 'Choose a mod loader'
    : (optifine ? 'shaderpacks' : data.loaderNames[loader]) + ' · ' + game;
  el('optifine-tools').hidden = !optifine;
  if (optifine && (activeOptifine?.game !== game || activeOptifine?.folder !== data.config.gameDir)) {
    refreshOptifine(game);
  }
}

function describeOptifine(info) {
  el('optifine-note').textContent = info.installed ? 'OptiFine is ready for Minecraft ' + info.game + '.'
    : 'Download and import ' + (info.file || 'the matching official installer JAR') + '.';
}

function refreshOptifine(game) {
  const request = ++optifineRequest;
  const folder = data.config.gameDir;
  activeOptifine = { game, folder, installed: false };
  el('optifine-note').textContent = 'Checking the OptiFine installer…';
  renderControls();
  void api.optifineDetails(game).then(info => {
    if (request !== optifineRequest) return;
    activeOptifine = { game, folder, ...info };
    describeOptifine(activeOptifine);
    renderControls();
  }).catch(error => {
    if (request !== optifineRequest) return;
    el('optifine-note').textContent = String(error.message || error);
  });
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
  renderUpdateBanner();
  renderControls();
}

function renderControls() {
  const disabled = blocked();
  for (const id of ['version-select', 'nickname', 'loader-select', 'ram', 'browse-game', 'browse-java',
    'reset-java', 'custom-resolution', 'fullscreen', 'hide-on-launch', 'save-settings']) el(id).disabled = disabled;
  const authPending = ['pending', 'code'].includes(data.authStatus.kind);
  const optifineMissing = el('loader-select').value === 'optifine' && !activeOptifine?.installed;
  el('play').disabled = disabled || authPending || skinBusy || optifineMissing;
  el('get-optifine').disabled = disabled;
  el('import-optifine').disabled = disabled;
  const checking = data.updateStatus.kind === 'checking';
  el('open-update-log').hidden = !data.updateStatus.hasLog;
  el('check-updates').disabled = ['disabled', 'checking', 'waiting', 'installing'].includes(data.updateStatus.kind);
  el('check-updates').querySelector('span').textContent = checking ? 'Checking…' : 'Check for Updates';
  el('play').querySelector('span').textContent = data.status.kind === 'running' ? 'In Game'
    : gameActive() ? 'Launching…' : 'Play';
  el('sign-in').disabled = disabled || skinBusy || !data.accountEnabled;
  el('sign-out').disabled = disabled || skinBusy || authPending;
  el('use-account').disabled = disabled || authPending || !usesLocalProfile();
  el('use-local').disabled = disabled || authPending || usesLocalProfile();
  renderResolution();
  renderSkinControls();
  modBrowser.controls();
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
  renderUpdateBanner();
  renderControls();
}

function renderSkinControls() {
  const skin = selectedSkin();
  const installing = data.updateStatus.kind === 'installing';
  const busy = skinBusy || installing;
  const signedIn = Boolean(data.accountName);
  const loginPending = ['pending', 'code'].includes(data.authStatus.kind);
  el('import-skin').disabled = busy || !skinsLoaded;
  el('remove-skin').disabled = busy || !skin;
  el('remove-skin').hidden = !skin;
  el('skin-model').disabled = busy || !skin || skin.height === 32;
  el('reset-skin-view').disabled = busy || !skin;
  el('skin-rotate-tip').hidden = !skin;
  el('apply-skin').disabled = busy || !skin || (signedIn && (gameActive() || loginPending));
  el('apply-skin').textContent = signedIn ? 'Apply to Minecraft Profile' : 'Save and Open Minecraft.net';
  el('skin-account-hint').textContent = signedIn
    ? 'Apply this skin to ' + data.accountName + ' for online play.'
    : 'Sign in on Minecraft.net with a Java Edition account to upload your skin.';
}

function renderSkinPreview() {
  const skin = selectedSkin();
  const id = skin?.id || '';
  el('skin-name').textContent = skin?.name || 'Select a skin';
  el('skin-model').value = skin?.model || 'classic';
  if (previewedSkinId !== id) {
    previewedSkinId = id;
    skinPreview.setSkin();
    skinPreview.reset();
  }
  if (skin) {
    loadSkinImage(skin).then(image => {
      if (selectedSkin() === skin) skinPreview.setSkin(skin, image);
    }).catch(() => { if (selectedSkin() === skin) skinPreview.setSkin(); });
  }
  for (const card of el('skin-gallery').children) {
    card.setAttribute('aria-pressed', String(card.dataset.skinId === selectedSkinId));
  }
  renderSkinControls();
}

function selectSkin(id) {
  if (skinBusy || data.updateStatus.kind === 'installing') return;
  selectedSkinId = id;
  formMessage('skin-message', '');
  renderSkinPreview();
}

function renderSkinLibrary(skins, selection = selectedSkinId) {
  savedSkins = skins;
  selectedSkinId = skins.some(skin => skin.id === selection) ? selection : (skins[0]?.id || '');
  const cards = skins.map(skin => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'skin-card';
    card.dataset.skinId = skin.id;
    card.title = skin.name;
    const canvas = document.createElement('canvas');
    canvas.width = 20;
    canvas.height = 32;
    canvas.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.textContent = skin.name;
    card.append(canvas, label);
    card.addEventListener('click', () => selectSkin(skin.id));
    loadSkinImage(skin).then(image => drawSkin(canvas, skin, image)).catch(() => drawSkin(canvas));
    return card;
  });
  el('skin-gallery').replaceChildren(...cards);
  el('skin-gallery').hidden = !skins.length;
  el('skin-empty').hidden = Boolean(skins.length);
  renderSkinPreview();
}

async function withSkinControls(action) {
  if (skinBusy) return;
  skinBusy = true;
  formMessage('skin-message', '');
  renderControls();
  try {
    await action();
  } finally {
    skinBusy = false;
    renderControls();
  }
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
  modBrowser.init(data.loaderNames, data.curseForgeConnected);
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
  renderSkinPreview();
  if (data.lastLog) el('log-output').textContent = data.lastLog;
  if (data.errorAtStartup) showNotice(data.errorAtStartup);
  if (!data.config.gameDir) {
    el('setup-dir').value = data.suggestedFolder;
    el('setup').showModal();
  }
}

for (const button of document.querySelectorAll('[data-page]')) {
  button.addEventListener('click', () => { if (data) displayPage(button.dataset.page); });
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
    renderUpdateBanner();
  } finally {
    el('finish-setup').disabled = false;
  }
}, 'setup-message'));
el('open-update-log').addEventListener('click', act(() => api.showUpdateLog()));
el('check-updates').addEventListener('click', act(() => api.checkUpdates()));
const skinAction = action => act(() => withSkinControls(action), 'skin-message');
el('import-skin').addEventListener('click', skinAction(async () => {
  const skins = await api.importSkin();
  if (skins) {
    renderSkinLibrary(skins, skins[0].id);
    el('skin-gallery').scrollTop = 0;
  }
}));
el('skin-model').addEventListener('change', skinAction(async () => {
  try {
    renderSkinLibrary(await api.setSkinModel(selectedSkinId, el('skin-model').value));
  } catch (error) {
    renderSkinPreview();
    throw error;
  }
}));
el('reset-skin-view').addEventListener('click', skinPreview.reset);
el('remove-skin').addEventListener('click', skinAction(async () => {
  const skins = await api.removeSkin(selectedSkinId);
  renderSkinLibrary(skins);
  el('import-skin').focus();
}));
el('apply-skin').addEventListener('click', skinAction(async () => {
  if (data.accountName) {
    formMessage('skin-message', 'Applying your skin…');
    await api.applySkin(selectedSkinId);
    formMessage('skin-message', 'Skin applied. Use your Microsoft profile when you next launch Minecraft.');
  } else if (await api.applySkinOnWebsite(selectedSkinId)) {
    const model = selectedSkin().model === 'slim' ? 'Slim' : 'Classic';
    formMessage('skin-message', 'Upload the saved PNG on Minecraft.net and choose the ' + model + ' model.');
  }
}));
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
    renderUpdateBanner();
    renderControls();
  }
}));
el('cancel').addEventListener('click', act(async () => {
  el('cancel').disabled = true;
  await api.cancel();
}));
el('open-folder').addEventListener('click', act(() => api.showFolder('game')));
el('open-mods').addEventListener('click', act(() => {
  const loader = el('loader-select').value;
  return api.showFolder(loader === 'optifine' ? 'shaderpacks' : 'mods', el('version-select').value, loader);
}));
el('get-optifine').addEventListener('click', act(() => api.openOptifineDownload(el('version-select').value)));
el('import-optifine').addEventListener('click', act(async () => {
  const game = el('version-select').value;
  const result = await api.importOptifine(game);
  if (result) refreshOptifine(game);
}));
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
  api.onModProgress(modBrowser.progress);
  api.onModOperation(active => {
    if (!data) return;
    data.modOperation = active;
    renderControls();
  });
  api.onStatus(renderStatus);
  api.onUpdate(renderUpdate);
  api.onAuth(renderAuth);
  api.onLog(renderLog);
  ready().catch(error => showNotice(errorText(error)));
} else {
  showNotice('Open this page from XLDF Launcher.');
}
