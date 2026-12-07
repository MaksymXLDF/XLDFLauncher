'use strict';

const fs = require('node:fs/promises');
const { COPYFILE_EXCL, createReadStream } = require('node:fs');
const { createHash } = require('node:crypto');
const path = require('node:path');
const { trustedAsset } = require('./mod-providers.cjs');
const { childPath, download, fileExists } = require('./files.cjs');
const { versions, availableLoaders, loaderNames, supportsMods, versionFolder, createModsFolder } = require('./versions.cjs');

const UNAVAILABLE = 'Мод недоступний для цієї версії';

async function installedTargets(config, runtimeRoot) {
  if (!config.gameDir) return [];
  const byLoader = await Promise.all(Object.keys(loaderNames).map(async loader => {
    const folder = path.join(config.gameDir, 'versions', loader);
    let entries;
    try {
      entries = await fs.readdir(folder, { withFileTypes: true });
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return [];
    }
    const present = new Set(entries.filter(entry => entry.isDirectory()).map(entry => entry.name));
    const targets = await Promise.all(versions.filter(({ id }) =>
      present.has(id) && (loader === 'vanilla' || Object.hasOwn(availableLoaders(id), loader))
    ).map(async ({ id }) => {
      const instance = versionFolder({ ...config, version: id }, loader);
      const client = path.join(runtimeRoot, 'cache', 'versions', id, id + '.jar');
      const installed = await fileExists(client) && await fileExists(path.join(instance, id + '.json'));
      return installed ? { game: id, loader } : null;
    }));
    return targets.filter(Boolean);
  }));
  return byLoader.flat();
}

async function resolveMods(providers, source, project, game, loader, signal) {
  const resolved = new Map();
  const ordered = [];

  async function visit(ref, depth) {
    signal.throwIfAborted();
    if (depth > 32 || resolved.size >= 128) throw new Error('This mod requires too many dependencies.');
    const previous = ref.project && resolved.get(String(ref.project));
    if (previous) {
      if (ref.version && String(ref.version) !== previous.version) throw new Error('Required mods request conflicting versions of a dependency.');
      return;
    }
    if (!ref.project && !ref.version) throw new Error('A required dependency has no installable project: ' + (ref.filename || 'unknown'));
    const file = await providers.closest(source, ref, game, loader, signal);
    if (!file) throw new Error(depth ? 'A required dependency is unavailable for this Minecraft version and loader.' : UNAVAILABLE);
    const duplicate = resolved.get(file.project);
    if (duplicate) {
      if (duplicate.version !== file.version) throw new Error('Required mods request conflicting versions of a dependency.');
      return;
    }
    resolved.set(file.project, file);
    for (const dependency of file.dependencies) await visit(dependency, depth + 1);
    ordered.push(file);
  }

  await visit({ project }, 0);
  return ordered;
}

function jarName(value) {
  if (typeof value !== 'string' || value.length > 180 || value.trim() !== value ||
    /[<>:"/\\|?*\x00-\x1f]/.test(value) || !/\.jar$/i.test(value) ||
    /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(value)) {
    throw new Error('The catalog returned an invalid mod filename.');
  }
  return value;
}

async function savedMods(folder) {
  const candidates = await fs.readdir(folder, { withFileTypes: true });
  const bySize = new Map();
  const byName = new Map();
  for (const entry of candidates) {
    byName.set(entry.name.toLowerCase(), entry.name);
    if (!entry.isFile() || !/\.jar$/i.test(entry.name)) continue;
    const file = childPath(folder, entry.name);
    const { size } = await fs.stat(file);
    const entries = bySize.get(size) || [];
    entries.push(file);
    bySize.set(size, entries);
  }
  return { byName, bySize };
}

async function installMods(config, files, loader, signal, report, curseKey) {
  if (!supportsMods(loader)) throw new Error(UNAVAILABLE);
  const folder = await createModsFolder(config, loader);
  if (!(await fs.lstat(folder)).isDirectory()) throw new Error('The mods folder must be a real folder.');
  const { byName, bySize } = await savedMods(folder);
  const digests = new Map();
  const planned = new Map();

  async function matchesSaved(file) {
    const algorithm = file.sha512 ? 'sha512' : 'sha1';
    const hashes = digests.get(algorithm) || new Map();
    digests.set(algorithm, hashes);
    for (const candidate of bySize.get(file.size) || []) {
      if (!hashes.has(candidate)) {
        const hash = createHash(algorithm);
        for await (const chunk of createReadStream(candidate, { signal })) hash.update(chunk);
        hashes.set(candidate, hash.digest(file.sha512 ? 'base64' : 'hex'));
      }
      if (hashes.get(candidate) === file[algorithm]) return true;
    }
    return false;
  }

  for (const file of files) {
    signal.throwIfAborted();
    const name = jarName(file.filename);
    if (await matchesSaved(file)) continue;
    if (!file.url) throw new Error('The project author does not allow this file to be downloaded through third-party launchers.');
    const key = name.toLowerCase();
    if (byName.has(key)) throw new Error(name + ' already exists with different contents. Move it out of Mods before installing this release.');
    const previous = planned.get(key);
    if (previous && (previous.sha512 || previous.sha1) !== (file.sha512 || file.sha1)) {
      throw new Error('Two of the required files use the same name: ' + name);
    }
    planned.set(key, file);
  }

  if (!planned.size) return { installed: 0, dependencies: files.length - 1 };
  const stage = await fs.mkdtemp(path.join(path.dirname(folder), '.xldf-mods-'));
  const added = [];
  try {
    for (const [index, file] of [...planned.values()].entries()) {
      report(file.filename, index, planned.size);
      if (!trustedAsset(file.url, file.source)) throw new Error('The catalog returned an untrusted mod download link.');
      const headers = file.source === 'curseforge' ? { 'x-api-key': curseKey } : undefined;
      await download({ ...file, headers, allowRedirect: url => Boolean(trustedAsset(url, file.source)) },
        childPath(stage, file.filename), signal);
    }
    for (const file of planned.values()) {
      signal.throwIfAborted();
      const output = childPath(folder, file.filename);
      await fs.copyFile(childPath(stage, file.filename), output, COPYFILE_EXCL);
      added.push(output);
    }
    return { installed: added.length, dependencies: files.length - 1 };
  } catch (error) {
    await Promise.allSettled(added.map(file => fs.rm(file, { force: true })));
    throw error;
  } finally {
    await fs.rm(stage, { recursive: true, force: true }).catch(() => {});
  }
}

module.exports = { UNAVAILABLE, installedTargets, resolveMods, installMods };
