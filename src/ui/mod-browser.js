'use strict';

function createModBrowser(api, blocked) {
  const el = id => document.getElementById(id);
  const browser = el('mod-results');
  const picker = el('mod-picker');
  const sourceNames = { modrinth: 'Modrinth', curseforge: 'CurseForge' };
  const unavailable = 'Мод недоступний для цієї версії';
  let loaderNames;
  let connected;
  let searched = false;
  let page = 0;
  let searchRequest = 0;
  let activeSearch;
  let pickerRequest = 0;
  let project;
  let groups = {};
  let loader;
  let selected;
  let installing = false;

  function button(label, callback) {
    const control = document.createElement('button');
    control.type = 'button';
    control.className = 'secondary';
    control.textContent = label;
    control.addEventListener('click', callback);
    return control;
  }

  function message(id, text, isError = false) {
    const element = el(id);
    element.textContent = text;
    element.classList.toggle('error', isError);
  }

  function readable(error) {
    return String(error?.message || error).replace(/^Error invoking remote method '[^']+': Error: /, '');
  }

  function modCard(item) {
    const card = document.createElement('article');
    card.className = 'mod-result';
    const row = document.createElement('div');
    row.className = 'mod-result-top';
    const icon = document.createElement('div');
    icon.className = 'mod-result-icon';
    icon.textContent = sourceNames[item.source]?.slice(0, 1) || '';
    if (item.icon) {
      const img = document.createElement('img');
      img.alt = '';
      img.loading = 'lazy';
      img.src = item.icon;
      img.addEventListener('error', () => img.remove());
      icon.replaceChildren(img);
    }
    const heading = document.createElement('div');
    heading.className = 'mod-result-heading';
    const title = document.createElement('h2');
    title.textContent = item.name;
    title.title = item.name;
    const author = document.createElement('p');
    author.textContent = [sourceNames[item.source], item.author].filter(Boolean).join(' · ');
    heading.append(title, author);
    row.append(icon, heading);
    const description = document.createElement('p');
    description.textContent = item.description;
    const actions = document.createElement('div');
    actions.className = 'catalog-actions';
    const download = button('Download', () => void openPicker(item));
    download.dataset.installMod = '';
    download.disabled = blocked();
    const details = button('Project', () => {
      void api.openModPage(item.source, item.id, item.slug).catch(error =>
        message('mod-search-status', readable(error), true));
    });
    actions.append(download, details);
    card.append(row, description, actions);
    return card;
  }

  async function search(append = false) {
    const request = ++searchRequest;
    if (!append) {
      page = 0;
      activeSearch = { source: el('mod-source').value, query: el('mod-query').value.trim() };
      browser.replaceChildren();
    }
    el('more-mods').hidden = true;
    message('mod-search-status', 'Searching mods…');
    searched = true;
    const { source, query } = activeSearch;
    if (source === 'curseforge' && !connected) {
      message('mod-search-status', 'Connect CurseForge to browse its mods.');
      return;
    }
    try {
      const data = await api.searchMods(source, query, page);
      if (request !== searchRequest) return;
      browser.append(...data.results.map(modCard));
      message('mod-search-status', data.errors.join(' · ') ||
        (browser.childElementCount ? '' : 'No mods match this search.'), Boolean(data.errors.length));
      el('more-mods').hidden = !data.more;
    } catch (error) {
      if (request === searchRequest) message('mod-search-status', readable(error), true);
    }
  }

  function controls() {
    el('confirm-mod-install').disabled = installing || blocked() || !selected;
    el('close-mod-picker').disabled = installing;
    for (const item of browser.querySelectorAll('[data-install-mod]')) item.disabled = blocked();
    if (picker.open) {
      for (const item of picker.querySelectorAll('#mod-loader-groups button, #mod-game-versions button')) {
        item.disabled = installing;
      }
    }
  }

  function drawGroups() {
    const groupButtons = Object.entries(loaderNames).map(([value, label]) => {
      const control = button(label, () => void chooseGroup(value));
      control.setAttribute('aria-pressed', String(value === loader));
      if (value === 'vanilla' || value === 'optifine' || !(groups[value]?.length)) control.setAttribute('aria-disabled', 'true');
      return control;
    });
    el('mod-loader-groups').replaceChildren(...groupButtons);
    controls();
  }

  async function chooseGroup(value) {
    if (installing) return;
    const request = ++pickerRequest;
    loader = value;
    selected = undefined;
    drawGroups();
    el('mod-game-versions').replaceChildren();
    const games = groups[value] || [];
    if (value === 'vanilla' || value === 'optifine') {
      for (const game of games) {
        const item = button(game, () => message('mod-install-status', unavailable, true));
        item.setAttribute('aria-disabled', 'true');
        el('mod-game-versions').append(item);
      }
      message('mod-install-status', unavailable, true);
      return;
    }
    if (!games.length) {
      message('mod-install-status', 'No installed versions for this loader.');
      return;
    }
    message('mod-install-status', 'Checking compatibility…');
    try {
      const compatible = await api.modCompatibility(project.source, project.id, value);
      if (!picker.open || request !== pickerRequest) return;
      const byVersion = new Map(compatible.map(item => [item.game, item]));
      for (const game of games) {
        const support = byVersion.get(game);
        const control = button(game, () => {
          if (!support?.available) {
            message('mod-install-status', unavailable + (support?.restricted ? ' · Downloads are restricted by the author.' : ''), true);
            return;
          }
          selected = { game, loader: value };
          for (const item of el('mod-game-versions').children) item.setAttribute('aria-pressed', String(item === control));
          message('mod-install-status', '');
          controls();
        });
        control.setAttribute('aria-pressed', 'false');
        if (!support?.available) control.setAttribute('aria-disabled', 'true');
        el('mod-game-versions').append(control);
      }
      message('mod-install-status', compatible.some(item => item.available) ? '' : unavailable, !compatible.some(item => item.available));
      controls();
    } catch (error) {
      if (request === pickerRequest) message('mod-install-status', readable(error), true);
    }
  }

  async function openPicker(item) {
    if (blocked() || picker.open) return;
    const request = ++pickerRequest;
    project = item;
    groups = {};
    loader = undefined;
    selected = undefined;
    el('mod-picker-name').textContent = item.name;
    el('mod-game-versions').replaceChildren();
    message('mod-install-status', 'Looking for installed Minecraft versions…');
    picker.showModal();
    drawGroups();
    try {
      const targets = await api.installedModTargets();
      if (!picker.open || request !== pickerRequest) return;
      groups = Object.groupBy(targets, entry => entry.loader);
      for (const key of Object.keys(groups)) groups[key] = groups[key].map(target => target.game);
      const first = Object.keys(loaderNames).find(key => key !== 'vanilla' && key !== 'optifine' && groups[key]?.length);
      if (first) await chooseGroup(first);
      else {
        drawGroups();
        message('mod-install-status', 'Launch an installed mod loader first. Its Minecraft version will appear here.');
      }
    } catch (error) {
      if (request === pickerRequest) message('mod-install-status', readable(error), true);
    }
  }

  function connection() {
    el('connect-curseforge').textContent = connected ? 'Manage CurseForge' : 'Connect CurseForge';
    el('curse-connection').textContent = connected ? 'CurseForge connected' : 'CurseForge requires an approved API key.';
    el('disconnect-curseforge').hidden = !connected;
  }

  async function changeKey(key) {
    const actions = ['save-curseforge-key', 'disconnect-curseforge', 'close-curseforge-dialog'];
    for (const id of actions) el(id).disabled = true;
    try {
      connected = await api.setCurseForgeKey(key);
      el('curseforge-key').value = '';
      connection();
      el('curseforge-dialog').close();
      await search();
    } catch (error) {
      message('curseforge-status', readable(error), true);
    } finally {
      for (const id of actions) el(id).disabled = false;
    }
  }

  el('mod-search-form').addEventListener('submit', event => { event.preventDefault(); void search(); });
  el('mod-source').addEventListener('change', () => void search());
  el('more-mods').addEventListener('click', () => { page++; void search(true); });
  el('close-mod-picker').addEventListener('click', () => picker.close());
  picker.addEventListener('cancel', event => { if (installing) event.preventDefault(); });
  picker.addEventListener('close', () => { pickerRequest++; });
  el('confirm-mod-install').addEventListener('click', async () => {
    if (blocked() || installing || !selected) return;
    installing = true;
    controls();
    message('mod-install-status', 'Resolving required dependencies…');
    try {
      const result = await api.installCatalogMod(project.source, project.id, selected.game, selected.loader);
      message('mod-install-status', result.installed
        ? (result.dependencies ? 'Завантажено мод і усі залежності' : 'Завантажено мод')
        : 'Мод уже встановлено');
      selected = undefined;
    } catch (error) {
      message('mod-install-status', readable(error), true);
    } finally {
      installing = false;
      controls();
    }
  });
  el('connect-curseforge').addEventListener('click', () => {
    el('curseforge-key').value = '';
    message('curseforge-status', '');
    el('curseforge-dialog').showModal();
  });
  el('close-curseforge-dialog').addEventListener('click', () => el('curseforge-dialog').close());
  el('request-curseforge-key').addEventListener('click', () => void api.openCurseForgeAccess().catch(error =>
    message('curseforge-status', readable(error), true)));
  el('disconnect-curseforge').addEventListener('click', () => void changeKey(''));
  el('curseforge-form').addEventListener('submit', event => {
    event.preventDefault();
    void changeKey(el('curseforge-key').value.trim());
  });

  return {
    init(labels, curseConnected) {
      loaderNames = labels;
      connected = curseConnected;
      connection();
    },
    open() { if (!searched) void search(); },
    controls,
    progress({ file, done, total }) {
      if (installing) message('mod-install-status', 'Downloading ' + (done + 1) + ' / ' + total + ' · ' + file);
    }
  };
}
