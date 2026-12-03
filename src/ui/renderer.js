'use strict';

const api = window.xldf;
const el = id => document.getElementById(id);
const RAM_FORMAT = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 2 });
const ramDisplay = mb => RAM_FORMAT.format(mb / 1024) + ' ГБ';
const sectionNames = { home: 'Гра', settings: 'Налаштування', account: 'Обліковий запис', logs: 'Журнал' };
let data;
let noticeTimer;
let view = 'home';

function errorText(error) {
  return (error?.message || 'Сталася невідома помилка.').replace(/^Error invoking remote method '[^']+': Error: /, '');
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
  const isCustom = el('custom-resolution').checked && !el('fullscreen').checked;
  el('width').disabled = !isCustom;
  el('height').disabled = !isCustom;
}

function renderSettings() {
  const config = data.config;
  el('ram').max = data.maxRamMb;
  el('ram').value = config.ramMb;
  el('ram-value').textContent = ramDisplay(config.ramMb);
  el('ram-max').textContent = ramDisplay(data.maxRamMb);
  el('system-memory').textContent = 'У системі доступно ' + ramDisplay(data.totalRamMb);
  el('game-dir').value = config.gameDir;
  el('java-path').value = config.javaPath;
  el('custom-resolution').checked = config.customResolution;
  el('fullscreen').checked = config.fullscreen;
  el('hide-on-launch').checked = config.hideOnLaunch;
  el('width').value = config.width;
  el('height').value = config.height;
  renderResolution();
}

function renderHome() {
  const dir = data.config.gameDir;
  el('home-folder').textContent = dir.split(/[\\/]/).filter(Boolean).at(-1) || 'Вибрати папку';
  el('home-folder').title = dir;
  el('home-ram').textContent = ramDisplay(data.config.ramMb);
  el('identity-label').textContent = data.config.demo ? 'Демоверсія' : data.accountName;
  el('play-text').textContent = data.config.demo ? 'Грати демо' : 'Грати';
  el('build-number').textContent = data.launcherVersion;
}

function renderStatus(status) {
  if (!data) return;
  data.status = status;
  const preparing = status.kind === 'preparing';
  const active = preparing || status.kind === 'running';
  const percent = Math.round(status.percent);
  el('play-status').textContent = status.title;
  el('play-status').classList.toggle('error', status.kind === 'error');
  el('play-detail').textContent = status.detail || (status.kind === 'idle' ? 'Файли гри перевіряються перед запуском.' : '');
  el('progress-label').textContent = percent + '%';
  el('progress-label').hidden = !preparing;
  el('game-progress').hidden = !preparing;
  el('game-progress').value = percent;
  el('play').hidden = preparing;
  el('play').disabled = active;
  el('cancel').hidden = !preparing;
  el('cancel').disabled = false;
  el('save-settings').disabled = active;
  renderAuth(data.authStatus);
}

function renderAuth(auth) {
  if (!data) return;
  data.authStatus = auth;
  if (Object.hasOwn(auth, 'accountName')) data.accountName = auth.accountName;
  const signed = Boolean(data.accountName);
  const pending = auth.kind === 'pending' || auth.kind === 'code';
  const active = ['preparing', 'running'].includes(data.status.kind);

  el('account-description').textContent = signed
    ? 'Профіль Minecraft: ' + data.accountName
    : data.accountEnabled
      ? 'Увійдіть у профіль, який має Minecraft Java Edition.'
      : 'Для входу в цій збірці потрібен Client ID XLDF із доступом до Minecraft Services.';
  el('sign-in').hidden = signed || pending;
  el('sign-in').disabled = !data.accountEnabled;
  el('sign-out').hidden = !signed;
  el('sign-out').disabled = active || pending;
  el('use-account').hidden = !signed;
  el('use-account').disabled = active || !data.config.demo;
  el('use-demo').disabled = active || data.config.demo;
  el('cancel-auth').hidden = !pending;
  el('device-code').hidden = auth.kind !== 'code';
  el('code-value').textContent = auth.code || '';
  el('auth-actions').hidden = pending;
  if (auth.kind === 'error') formMessage('account-message', auth.text, true);
  if (auth.kind === 'pending') formMessage('account-message', 'Очікування коду Microsoft…');
  if (auth.kind === 'code' || auth.kind === 'idle') formMessage('account-message', '');
  if (auth.kind === 'success') formMessage('account-message', 'Увійшли. Виберіть «Грати з цим профілем».');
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

async function useProfile(demo) {
  data.config = await api.save({ ...data.config, demo });
  renderHome();
  renderAuth(data.authStatus);
  displayPage('home');
}

async function ready() {
  data = await api.state();
  renderHome();
  renderSettings();
  renderStatus(data.status);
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
  data.config = await api.save({
    ...data.config,
    ramMb: Number(el('ram').value),
    gameDir: el('game-dir').value,
    javaPath: el('java-path').value,
    customResolution: el('custom-resolution').checked,
    width: el('width').value,
    height: el('height').value,
    fullscreen: el('fullscreen').checked,
    hideOnLaunch: el('hide-on-launch').checked
  });
  renderSettings();
  renderHome();
  formMessage('settings-message', 'Налаштування збережено');
}, 'settings-message'));
el('play').addEventListener('click', act(() => api.play()));
el('cancel').addEventListener('click', act(async () => {
  el('cancel').disabled = true;
  await api.cancel();
}));
el('open-folder').addEventListener('click', act(() => api.showFolder('game')));
el('open-log').addEventListener('click', act(() => api.showFolder('log')));
el('sign-in').addEventListener('click', act(() => api.signIn(), 'account-message'));
el('cancel-auth').addEventListener('click', act(() => api.cancelSignIn(), 'account-message'));
el('open-login').addEventListener('click', act(() => api.openLogin(), 'account-message'));
el('copy-code').addEventListener('click', act(async () => {
  await api.copyCode();
  formMessage('account-message', 'Код скопійовано');
}, 'account-message'));
el('use-demo').addEventListener('click', act(() => useProfile(true), 'account-message'));
el('use-account').addEventListener('click', act(() => useProfile(false), 'account-message'));
el('sign-out').addEventListener('click', act(async () => {
  data = await api.signOut();
  renderAuth(data.authStatus);
  renderHome();
}, 'account-message'));

if (api) {
  api.onStatus(renderStatus);
  api.onAuth(renderAuth);
  api.onLog(renderLog);
  ready().catch(error => showNotice(errorText(error)));
} else {
  showNotice('Відкрийте цю сторінку через XLDF Launcher.');
}
