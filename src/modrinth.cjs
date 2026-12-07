'use strict';

const { jsonRequest } = require('./files.cjs');

const HOSTS = new Set(['cdn.modrinth.com', 'cdn-raw.modrinth.com']);
const HEADERS = { Accept: 'application/json', 'User-Agent': 'MaksymXLDF/XLDFLauncher (https://github.com/MaksymXLDF/XLDFLauncher)' };
const PAGE_SIZE = 20;

function trustedAsset(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.port && !url.username && !url.password && HOSTS.has(url.hostname)) return url.href;
  } catch {
    // A project can be listed without an image or a permitted download link.
  }
  return '';
}

function identifier(value) {
  const id = typeof value === 'string' ? value : '';
  if (!/^[a-zA-Z0-9]{4,32}$/.test(id)) throw new Error('Invalid mod or file identifier.');
  return id;
}

function request(endpoint, query, signal) {
  const url = new URL(endpoint, 'https://api.modrinth.com/v2/');
  url.search = new URLSearchParams(query);
  return jsonRequest(url.href, { signal, redirect: 'error', headers: HEADERS });
}

async function search(query, page, signal) {
  const offset = page * PAGE_SIZE;
  if (typeof query !== 'string' || query.length > 100 || !Number.isSafeInteger(offset) ||
      !Number.isInteger(page) || page < 0) throw new Error('Invalid mod search.');
  const response = await request('search', { query: query.trim(), offset, limit: PAGE_SIZE,
    facets: JSON.stringify([['project_type:mod']]) }, signal);
  return {
    results: response.hits.map(item => ({
      id: identifier(item.project_id), name: String(item.title).slice(0, 150),
      description: String(item.description || '').slice(0, 250), author: String(item.author || '').slice(0, 100),
      icon: trustedAsset(item.icon_url), slug: /^[a-zA-Z0-9_-]{1,150}$/.test(item.slug) ? item.slug : ''
    })),
    more: offset + PAGE_SIZE < response.total_hits
  };
}

function versionFile(version, game, loader) {
  if (!version.game_versions?.includes(game) || !version.loaders?.includes(loader)) return null;
  const jars = version.files?.filter(file => /\.jar$/i.test(file.filename)) || [];
  const file = jars.find(file => file.primary) || jars[0];
  if (!file || !Number.isSafeInteger(file.size) || file.size < 1 || file.size > 512 * 1024 * 1024) return null;
  const { sha1, sha512 } = file.hashes || {};
  const digest = /^[a-f\d]{128}$/i.test(sha512 || '') ? Buffer.from(sha512, 'hex').toString('base64') : undefined;
  if (!digest && !/^[a-f\d]{40}$/i.test(sha1 || '')) return null;
  const dependencies = (version.dependencies || []).filter(item => item.dependency_type === 'required')
    .map(item => ({ project: item.project_id, version: item.version_id, filename: item.file_name }));
  return {
    project: identifier(version.project_id), version: identifier(version.id),
    filename: file.filename, size: file.size, url: trustedAsset(file.url), stable: version.version_type === 'release',
    dependencies, sha512: digest,
    sha1: /^[a-f\d]{40}$/i.test(sha1 || '') ? sha1.toLowerCase() : undefined
  };
}

function chooseFile(versions, game, loader) {
  const candidates = versions.map(version => versionFile(version, game, loader)).filter(Boolean);
  return candidates.find(file => file.url && file.stable) || candidates.find(file => file.url) || candidates[0] || null;
}

async function projectVersions(project, games, loader, signal) {
  const versions = await request('project/' + identifier(project) + '/version', {
    loaders: JSON.stringify([loader]), game_versions: JSON.stringify(games), include_changelog: false
  }, signal);
  return versions.filter(version => version.project_id === project);
}

async function closest(reference, game, loader, signal) {
  const project = reference.project ? identifier(reference.project) : '';
  if (reference.version) {
    const pinned = identifier(reference.version);
    const version = await request('version/' + pinned, {}, signal);
    return version.id === pinned && (!project || version.project_id === project) ? versionFile(version, game, loader) : null;
  }
  return project ? chooseFile(await projectVersions(project, [game], loader, signal), game, loader) : null;
}

async function compatibility(project, games, loader, signal) {
  const versions = await projectVersions(project, games, loader, signal);
  return games.map(game => ({ game, available: Boolean(chooseFile(versions, game, loader)?.url) }));
}

module.exports = { search, closest, compatibility, identifier, trustedAsset };
