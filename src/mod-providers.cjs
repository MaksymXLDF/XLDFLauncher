'use strict';

const { jsonRequest } = require('./files.cjs');

const SOURCES = ['modrinth', 'curseforge'];
const REQUEST_HEADERS = { Accept: 'application/json', 'User-Agent': 'MaksymXLDF/XLDFLauncher (https://github.com/MaksymXLDF/XLDFLauncher)' };
const CF_LOADERS = { forge: 1, fabric: 4, quilt: 5, neoforge: 6 };
const HOSTS = {
  modrinth: new Set(['cdn.modrinth.com', 'cdn-raw.modrinth.com']),
  curseforge: new Set(['media.forgecdn.net', 'edge.forgecdn.net', 'mediafilez.forgecdn.net'])
};
const PAGE_SIZE = 20;

function trustedAsset(value, source) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.port && !url.username && !url.password && HOSTS[source]?.has(url.hostname)) {
      return url.href;
    }
  } catch {
    // An item without an image or a permitted download URL can still be shown.
  }
  return '';
}

function identifier(source, value) {
  const id = typeof value === 'number' || typeof value === 'string' ? String(value) : '';
  const pattern = source === 'modrinth' ? /^[a-zA-Z0-9]{4,32}$/ : /^[1-9]\d{0,11}$/;
  if (!pattern.test(id)) throw new Error('Invalid mod or file identifier.');
  return id;
}

function searchResult(source, item) {
  const isModrinth = source === 'modrinth';
  const id = identifier(source, isModrinth ? item.project_id : item.id);
  const slug = String(item.slug || '');
  return {
    source, id, name: String(isModrinth ? item.title : item.name).slice(0, 150),
    description: String((isModrinth ? item.description : item.summary) || '').slice(0, 250),
    author: String((isModrinth ? item.author : item.authors?.[0]?.name) || '').slice(0, 100),
    icon: trustedAsset(isModrinth ? item.icon_url : item.logo?.thumbnailUrl, source),
    slug: /^[a-zA-Z0-9_-]{1,150}$/.test(slug) ? slug : ''
  };
}

function modFile(source, file, project, version, dependencies, stable) {
  const modrinth = source === 'modrinth';
  const sha1 = modrinth ? file.hashes?.sha1 : file.hashes?.find(hash => hash.algo === 1)?.value;
  const sha512 = modrinth ? file.hashes?.sha512 : undefined;
  const filename = modrinth ? file.filename : file.fileName;
  const size = modrinth ? file.size : file.fileLength;
  const url = trustedAsset(modrinth ? file.url : file.downloadUrl, source);
  if (!/\.jar$/i.test(filename || '') || !Number.isSafeInteger(size) || size < 1 || size > 512 * 1024 * 1024) return null;
  if (!/^[a-f\d]{128}$/i.test(sha512 || '') && !/^[a-f\d]{40}$/i.test(sha1 || '')) return null;
  return {
    source, project: identifier(source, project), version: identifier(source, version),
    filename, size, url, stable, dependencies,
    sha1: /^[a-f\d]{40}$/i.test(sha1 || '') ? sha1.toLowerCase() : undefined,
    sha512: /^[a-f\d]{128}$/i.test(sha512 || '') ? Buffer.from(sha512, 'hex').toString('base64') : undefined
  };
}

function modrinthFile(version, game, loader) {
  if (!version.game_versions?.includes(game) || !version.loaders?.includes(loader)) return null;
  const jars = version.files?.filter(file => /\.jar$/i.test(file.filename)) || [];
  const file = jars.find(file => file.primary) || jars[0];
  if (!file) return null;
  const required = (version.dependencies || []).filter(item => item.dependency_type === 'required')
    .map(item => ({ project: item.project_id, version: item.version_id, filename: item.file_name }));
  return modFile('modrinth', file, version.project_id, version.id, required, version.version_type === 'release');
}

function curseForgeFile(file, game, project) {
  if (!file.gameVersions?.includes(game) || String(file.modId) !== project || file.isAvailable === false) return null;
  const required = (file.dependencies || []).filter(item => item.relationType === 3).map(item => ({ project: item.modId }));
  return modFile('curseforge', file, file.modId, file.id, required, file.releaseType === 1);
}

function chooseFile(files) {
  const candidates = files.filter(Boolean);
  return candidates.find(file => file.url && file.stable) || candidates.find(file => file.url) || candidates[0] || null;
}

function createModProviders(curseKey) {
  function request(source, endpoint, query, signal) {
    const root = source === 'modrinth' ? 'https://api.modrinth.com/v2/' : 'https://api.curseforge.com/v1/';
    const url = new URL(endpoint, root);
    url.search = new URLSearchParams(query);
    return jsonRequest(url.href, {
      signal, redirect: 'error',
      headers: { ...REQUEST_HEADERS, ...(source === 'curseforge' ? { 'x-api-key': curseKey } : {}) }
    });
  }

  return {
    async search(source, query, page, signal) {
      const offset = page * PAGE_SIZE;
      if (source === 'modrinth') {
        const response = await request(source, 'search', { query, offset, limit: PAGE_SIZE,
          facets: JSON.stringify([['project_type:mod']]) }, signal);
        return { results: response.hits.map(item => searchResult(source, item)), more: offset + PAGE_SIZE < response.total_hits };
      }
      if (source !== 'curseforge' || !curseKey) throw new Error('Connect CurseForge with an approved API key.');
      const response = await request(source, 'mods/search', { gameId: 432, classId: 6, searchFilter: query,
        index: offset, pageSize: PAGE_SIZE }, signal);
      return { results: response.data.map(item => searchResult(source, item)), more: offset + PAGE_SIZE < response.pagination.totalCount };
    },

    async closest(source, reference, game, loader, signal) {
      const project = reference.project ? identifier(source, reference.project) : '';
      const pinned = reference.version ? identifier(source, reference.version) : '';
      if (source === 'modrinth') {
        if (pinned) {
          const version = await request(source, 'version/' + pinned, {}, signal);
          return String(version.id) === pinned && (!project || version.project_id === project) ? modrinthFile(version, game, loader) : null;
        }
        if (!project) return null;
        const versions = await request(source, 'project/' + project + '/version', {
          loaders: JSON.stringify([loader]), game_versions: JSON.stringify([game]), include_changelog: false
        }, signal);
        return chooseFile(versions.filter(version => version.project_id === project).map(version => modrinthFile(version, game, loader)));
      }
      if (source !== 'curseforge' || !curseKey || !project || !CF_LOADERS[loader]) return null;
      const query = { gameVersion: game, modLoaderType: CF_LOADERS[loader], pageSize: 50 };
      let fallback = null;
      for (let index = 0; index < 10000; index += 50) {
        const page = await request(source, 'mods/' + project + '/files', { ...query, index }, signal);
        const best = chooseFile(page.data.map(file => curseForgeFile(file, game, project)));
        if (best?.url) return best;
        fallback ||= best;
        if (index + 50 >= page.pagination.totalCount) return fallback;
      }
      return fallback;
    },

    async compatibility(source, id, games, loader, signal) {
      if (source === 'modrinth') {
        const versions = await request(source, 'project/' + identifier(source, id) + '/version', {
          loaders: JSON.stringify([loader]), game_versions: JSON.stringify(games), include_changelog: false
        }, signal);
        return games.map(game => {
          const item = chooseFile(versions.filter(version => version.project_id === id).map(version => modrinthFile(version, game, loader)));
          return { game, available: Boolean(item?.url), restricted: Boolean(item && !item.url) };
        });
      }
      const results = [];
      while (results.length < games.length) {
        const batch = games.slice(results.length, results.length + 5);
        results.push(...await Promise.all(batch.map(async game => {
          const item = await this.closest(source, { project: id }, game, loader, signal);
          return { game, available: Boolean(item?.url), restricted: Boolean(item && !item.url) };
        })));
      }
      return results;
    }
  };
}

module.exports = { SOURCES, createModProviders, identifier, trustedAsset };
