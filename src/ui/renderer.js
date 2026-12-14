'use strict';

const api = window.xldf;
const el = id => document.getElementById(id);
const skinPreview = createSkinPreview(el('skin-preview'));
const localizer = XLDFLocale.createLocalizer(document);
const t = localizer.text;
const ramDisplay = mb => new Intl.NumberFormat(document.documentElement.lang, {
  style: 'unit', unit: 'gigabyte', unitDisplay: 'short', maximumFractionDigits: 2
}).format(mb / 1024);
const sectionNames = { home: 'Play', mods: 'Mods', skins: 'Skins', settings: 'Settings', account: 'Account', logs: 'Logs', statistics: 'Statistics' };
let data;
let latestCatalog;
let noticeTimer;
let view = 'home';
let optionWrites = Promise.resolve();
let launchRequested = false;
let nicknameBusy = false;
let languageBusy = false;
let historyFlash;
let savedSkins = [];
let skinsLoaded = false;
let selectedSkinId = '';
let previewedSkinId = '';
let skinBusy = false;
const selectedSkin = () => savedSkins.find(skin => skin.id === selectedSkinId);

const currentVersion = () => data.versions.find(version => version.id === data.config.version);
const usesLocalProfile = () => data.config.profileMode === 'local';
const gameActive = () => launchRequested || ['preparing', 'running'].includes(data.status.kind);
const blocked = () => gameActive() || data.modOperation || data.updateStatus.kind === 'installing';
const modBrowser = createModBrowser(api, blocked, localizer);
const statistics = createStatistics(api, localizer);

function supportsLoader(version, loader) {
  return loader === 'vanilla' || version.loaders.includes(loader);
}

function renderVersionAvailability() {
  const loader = el('loader-select').value;
  for (const [index, option] of Array.from(el('version-select').options).entries()) {
    option.disabled = !supportsLoader(data.versions[index], loader);
  }
}

function renderReleaseCatalog(versions) {
  latestCatalog = versions;
  if (!data) return;
  data.versions = versions;
  const list = el('version-select');
  const selected = list.value || data.config.version;
  list.replaceChildren(...versions.map(version => new Option(version.id, version.id)));
  list.value = selected;
  for (const option of el('loader-select').options) {
    option.disabled = !versions.some(version => supportsLoader(version, option.value));
  }
  renderVersionAvailability();
}

function renderLaunchOptions() {
  el('version-select').value = data.config.version;
  el('loader-select').value = data.config.loaders[data.config.version] || 'vanilla';
  renderVersionAvailability();
  renderNicknames();
  el('nickname-hint').textContent = t(usesLocalProfile()
    ? 'Name used for local play.' : 'Name from your Minecraft profile.');
}

function saveLaunchOptions() {
  const update = {
    version: el('version-select').value,
    loader: el('loader-select').value
  };
  const task = optionWrites.then(async () => {
    if (update.version === data.config.version
      && update.loader === (data.config.loaders[update.version] || 'vanilla')) return;
    data.config = await api.saveOptions(update);
    renderHome();
    renderSettings();
    renderControls();
  });
  optionWrites = task.catch(() => {});
  return task;
}

function errorText(error) {
  return (error?.message || 'An unknown error occurred.').replace(/^Error invoking remote method '[^']+': Error: /, '');
}

function showNotice(text) {
  localizer.set(el('notice'), text);
  el('notice').hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { el('notice').hidden = true; }, 6500);
}

function formMessage(id, text, error = false) {
  localizer.set(el(id), text);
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
  statistics.setVisible(name === 'statistics');
  for (const page of document.querySelectorAll('.page')) page.hidden = page.id !== name;
  for (const nav of document.querySelectorAll('nav [data-page]')) {
    const current = nav.dataset.page === name;
    nav.classList.toggle('current', current);
    if (current) nav.setAttribute('aria-current', 'page');
    else nav.removeAttribute('aria-current');
  }
  el('section-name').textContent = t(sectionNames[name]);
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
  el('system-memory').textContent = t('Installed memory: {amount}', { amount: ramDisplay(data.totalRamMb) });
  el('launcher-language').value = config.language;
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
  el('update-settings-text').textContent = t(update.text);
  renderUpdateBanner();
  renderControls();
}

function renderUpdateBanner() {
  const update = data.updateStatus;
  el('update-banner').hidden = !['checking', 'waiting', 'installing', 'error'].includes(update.kind);
  el('update-text').textContent = t(update.text);
}

function renderHome() {
  const dir = data.config.gameDir;
  el('home-folder').textContent = dir.split(/[\\/]/).filter(Boolean).at(-1) || t('Choose folder');
  el('home-folder').title = dir;
  el('home-ram').textContent = ramDisplay(data.config.ramMb);
  el('hero-version').textContent = data.config.version;
  el('hero-loader').textContent = t(data.loaderNames[data.config.loaders[data.config.version] || 'vanilla']);
  renderModsLabel();
  el('identity-label').textContent = (usesLocalProfile() ? data.config.nickname : data.accountName) || t('Local Profile');
  el('build-number').textContent = data.launcherVersion;
}

function renderModsLabel() {
  const loader = el('loader-select').value;
  const vanilla = loader === 'vanilla';
  const optifine = loader === 'optifine';
  const game = el('version-select').value;
  el('open-mods').disabled = vanilla;
  el('mods-folder-title').textContent = t(optifine ? 'Open Shaders Folder' : 'Mods Folder');
  el('mods-version').textContent = vanilla ? t('Choose a mod loader')
    : (optifine ? 'shaderpacks' : data.loaderNames[loader]) + ' · ' + game;
}

function renderStatus(status) {
  if (!data) return;
  data.status = status;
  const preparing = status.kind === 'preparing';
  const percent = Math.round(status.percent);
  el('play-status').textContent = t(status.title);
  el('play-status').classList.toggle('error', status.kind === 'error');
  el('play-detail').textContent = t(status.detail || (status.kind === 'idle' ? 'Required files download automatically.' : ''));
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
  for (const id of ['version-select', 'loader-select', 'ram', 'browse-game', 'browse-java',
    'reset-java', 'custom-resolution', 'fullscreen', 'hide-on-launch', 'save-settings']) el(id).disabled = disabled;
  const authPending = ['pending', 'code'].includes(data.authStatus.kind);
  const selected = data.versions.find(version => version.id === el('version-select').value);
  const validProfile = selected && supportsLoader(selected, el('loader-select').value);
  const noNickname = usesLocalProfile() && !data.config.nickname;
  el('play').disabled = disabled || authPending || skinBusy || nicknameBusy || !data.config.gameDir || !validProfile || noNickname;
  el('launcher-language').disabled = disabled || languageBusy;
  el('nickname').disabled = disabled;
  for (const button of el('nickname-list').querySelectorAll('button')) button.disabled = disabled || nicknameBusy;
  const full = data.config.nicknames.length >= data.nicknameLimit;
  el('new-nickname').disabled = disabled || nicknameBusy || full;
  el('add-nickname').disabled = disabled || nicknameBusy || full;
  if (disabled && !el('nickname-panel').hidden) togglePanel('nickname', 'nickname-panel', false);
  const checking = data.updateStatus.kind === 'checking';
  el('open-update-log').hidden = !data.updateStatus.hasLog;
  el('check-updates').disabled = ['disabled', 'checking', 'waiting', 'installing'].includes(data.updateStatus.kind);
  el('check-updates').querySelector('span').textContent = t(checking ? 'Checking…' : 'Check for Updates');
  el('play').querySelector('span').textContent = t(data.status.kind === 'running' ? 'In Game'
    : gameActive() ? 'Launching…' : 'Play');
  el('download-active').hidden = !data.modOperation;
  el('downloads-toggle').classList.toggle('is-active', Boolean(data.modOperation));
  renderResolution();
  renderSkinControls();
  modBrowser.controls();
}

function renderAuth(auth) {
  if (!data) return;
  data.authStatus = auth;
  if (Object.hasOwn(auth, 'accountName')) data.accountName = auth.accountName;
  renderLaunchOptions();
  renderHome();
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
  el('apply-skin').textContent = t(signedIn ? 'Apply to Minecraft Profile' : 'Save and Open Minecraft.net');
  el('skin-account-hint').textContent = signedIn
    ? t('Apply this skin to {name} for online play.', { name: data.accountName })
    : t('Sign in on Minecraft.net with a Java Edition account to upload your skin.');
}

function renderSkinPreview() {
  const skin = selectedSkin();
  const id = skin?.id || '';
  el('skin-name').textContent = skin?.name || t('Select a skin');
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
    log.dataset.received = 'true';
    return;
  }
  log.dataset.received = 'true';
  const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  log.textContent = (log.textContent + update.text).slice(-100_000);
  if (atEnd) log.scrollTop = log.scrollHeight;
}

async function browseFolder(input) {
  const folder = await api.chooseGameDir();
  if (folder) el(input).value = folder;
}

function renderNicknames() {
  const { nickname, nicknames } = data.config;
  el('nickname-label').textContent = (usesLocalProfile() ? nickname : data.accountName) || t('Choose a nickname');
  el('nickname-count').textContent = nicknames.length + ' / ' + data.nicknameLimit;

  const rows = nicknames.map(name => {
    const row = document.createElement('li');
    const select = document.createElement('button');
    select.type = 'button';
    select.className = 'nickname-choice';
    select.textContent = name;
    select.setAttribute('aria-pressed', String(usesLocalProfile() && name === nickname));
    select.addEventListener('click', act(() => editNickname('select', name), 'nickname-message'));

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'nickname-remove';
    remove.setAttribute('aria-label', t('Remove {name}', { name }));
    remove.title = t('Remove {name}', { name });
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const use = document.createElementNS(icon.namespaceURI, 'use');
    use.setAttribute('href', '#remove-icon');
    icon.setAttribute('aria-hidden', 'true');
    icon.append(use);
    remove.append(icon);
    remove.addEventListener('click', act(() => editNickname('remove', name), 'nickname-message'));
    row.append(select, remove);
    return row;
  });
  el('nickname-list').replaceChildren(...rows);
}

async function editNickname(action, name) {
  if (nicknameBusy || blocked()) return;
  if (action === 'add' && !/^[a-z0-9_]{3,16}$/i.test(name)) {
    throw new Error('Use 3–16 letters, numbers, or underscores in your player name.');
  }

  nicknameBusy = true;
  formMessage('nickname-message', '');
  renderControls();
  const task = optionWrites.then(() => api.changeNickname(action, name));
  optionWrites = task.catch(() => {});
  try {
    data.config = await task;
    renderLaunchOptions();
    renderHome();
    if (action !== 'remove') {
      el('new-nickname').value = '';
      togglePanel('nickname', 'nickname-panel', false);
      el('nickname').focus();
    } else {
      el('nickname').focus();
    }
  } finally {
    nicknameBusy = false;
    renderControls();
  }
}

function renderDownloads(history) {
  const format = new Intl.DateTimeFormat(document.documentElement.lang, { dateStyle: 'short', timeStyle: 'short' });
  el('download-empty').hidden = history.length !== 0;
  const entries = history.map(({ name, loader, game, timestamp }) => {
    const row = document.createElement('li');
    const title = document.createElement('strong');
    title.textContent = name;
    title.title = name;
    const detail = document.createElement('small');
    detail.textContent = data.loaderNames[loader] + ' ' + game + ' · ' + format.format(timestamp);
    row.append(title, detail);
    return row;
  });
  el('download-list').replaceChildren(...entries);
}

function togglePanel(button, panel, visible) {
  el(panel).hidden = !visible;
  el(button).setAttribute('aria-expanded', String(visible));
}

function configurePanel(button, panel, widget) {
  el(button).addEventListener('click', () => {
    if (!data) return;
    const open = el(panel).hidden;
    togglePanel(button, panel, open);
    if (open && button === 'nickname') formMessage('nickname-message', '');
  });
  document.addEventListener('click', event => {
    if (!event.composedPath().includes(el(widget))) togglePanel(button, panel, false);
  }, true);
  el(widget).addEventListener('keydown', event => {
    if (event.key !== 'Escape' || el(panel).hidden) return;
    event.preventDefault();
    togglePanel(button, panel, false);
    el(button).focus();
  });
}

function applyLanguage() {
  localizer.use(data.config.language);
  el('section-name').textContent = t(sectionNames[view]);
  el('ram-value').textContent = ramDisplay(Number(el('ram').value));
  el('ram-max').textContent = ramDisplay(data.maxRamMb);
  el('system-memory').textContent = t('Installed memory: {amount}', { amount: ramDisplay(data.totalRamMb) });
  if (!el('log-output').dataset.received) el('log-output').textContent = t('Game output will appear here after launch.');
  renderLaunchOptions();
  for (const option of el('loader-select').options) option.textContent = t(data.loaderNames[option.value]);
  renderHome();
  renderStatus(data.status);
  renderUpdate(data.updateStatus);
  renderSkinPreview();
  renderDownloads(data.modHistory);
  statistics.render();
}

async function ready() {
  data = await api.state();
  for (const [code, name] of Object.entries(XLDFLocale.languages)) {
    const option = new Option(name, code);
    option.lang = code;
    el('launcher-language').add(option);
  }
  modBrowser.init(data.loaderNames);
  for (const [id, label] of Object.entries(data.loaderNames)) {
    const option = new Option(label, id);
    el('loader-select').add(option);
  }
  renderReleaseCatalog(latestCatalog || data.versions);
  renderSettings();
  if (data.lastLog) {
    el('log-output').textContent = data.lastLog;
    el('log-output').dataset.received = 'true';
  }
  applyLanguage();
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
    renderControls();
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
  renderControls();
  formMessage('settings-message', 'Settings saved');
}, 'settings-message'));
el('launch-options').addEventListener('submit', act(saveLaunchOptions));
el('version-select').addEventListener('change', act(async () => {
  renderModsLabel();
  renderControls();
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
  renderControls();
  await saveLaunchOptions();
}));
configurePanel('nickname', 'nickname-panel', 'nickname-widget');
configurePanel('downloads-toggle', 'downloads-panel', 'download-widget');
const addNickname = act(() => editNickname('add', el('new-nickname').value.trim()), 'nickname-message');
el('add-nickname').addEventListener('click', addNickname);
el('new-nickname').addEventListener('keydown', event => {
  if (event.key === 'Enter') void addNickname(event);
});
el('launcher-language').addEventListener('change', act(async () => {
  const choice = el('launcher-language').value;
  languageBusy = true;
  renderControls();
  try {
    const task = optionWrites.then(() => api.setLanguage(choice));
    optionWrites = task.catch(() => {});
    data.config = await task;
    applyLanguage();
  } finally {
    languageBusy = false;
    el('launcher-language').value = data.config.language;
    renderControls();
  }
}, 'settings-message'));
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
el('open-log').addEventListener('click', act(() => api.showFolder('log')));
if (api) {
  api.onReleaseCatalog(renderReleaseCatalog);
  api.onModProgress(modBrowser.progress);
  api.onModDownloaded(history => {
    if (!data) return;
    data.modHistory = history;
    renderDownloads(history);
    const button = el('downloads-toggle');
    button.classList.add('is-complete');
    clearTimeout(historyFlash);
    historyFlash = setTimeout(() => button.classList.remove('is-complete'), 2400);
  });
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
