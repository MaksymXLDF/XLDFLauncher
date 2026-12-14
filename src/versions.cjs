'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const versions = require('../version/catalog.json');
const loaderCatalog = require('../version/loaders.json');
const optifineCatalog = require('../version/optifine.json');
const loaderNames = { vanilla: 'Vanilla', fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge', optifine: 'OptiFine' };
const DEFAULT_VERSION = '1.16.5';
const versionById = new Map(versions.map(version => [version.id, version]));
const extraLoaders = new Map();

function addCatalog(releases, loaders) {
  for (const release of releases) {
    if (versionById.has(release.id)) continue;
    versionById.set(release.id, release);
    versions.push(release);
  }
  versions.sort((left, right) => right.id.localeCompare(left.id, 'en', { numeric: true }));
  for (const [id, supported] of Object.entries(loaders)) {
    if (versionById.has(id)) extraLoaders.set(id, { ...extraLoaders.get(id), ...supported });
  }
}

function getVersion(id) {
  return versionById.get(id);
}

function versionFolder(config, loader = selectedLoader(config)) {
  const version = getVersion(config.version);
  if (!version) throw new Error('Choose an official Minecraft release from the list.');
  if (loader !== 'vanilla' && !Object.hasOwn(availableLoaders(version.id), loader)) {
    throw new Error('Choose a compatible mod loader for this Minecraft version.');
  }
  return path.join(config.gameDir, 'versions', loader, version.id);
}

function selectedLoader(config) {
  return config.loaders?.[config.version] || 'vanilla';
}

function supportsMods(loader) {
  return ['fabric', 'quilt', 'forge', 'neoforge'].includes(loader);
}

async function createModsFolder(config, loader = selectedLoader(config)) {
  if (loader === 'vanilla') throw new Error('Vanilla Minecraft does not use mods. Choose a mod loader first.');
  if (!supportsMods(loader)) throw new Error('Choose a mod loader that supports mods.');
  const folder = path.join(versionFolder(config, loader), 'mods');
  await fs.mkdir(folder, { recursive: true });
  return folder;
}

async function createShaderpacksFolder(config) {
  const folder = path.join(versionFolder(config, 'optifine'), 'shaderpacks');
  await fs.mkdir(folder, { recursive: true });
  return folder;
}

function availableLoaders(version) {
  return {
    ...loaderCatalog[version],
    ...(Object.hasOwn(optifineCatalog, version) && { optifine: optifineCatalog[version] }),
    ...extraLoaders.get(version)
  };
}

function gameFolder(config) {
  const mode = config.profileMode === 'microsoft' ? 'game' : 'local';
  // Preserve worlds and options from XLDF 1.0.0, which only ran 1.16.5.
  if (config.version === DEFAULT_VERSION) return path.join(config.gameDir, mode);
  const version = getVersion(config.version);
  if (!version) throw new Error('Choose an official Minecraft release from the list.');
  return path.join(config.gameDir, 'instances', version.id, mode);
}

function profileFiles(gameDir, filename) {
  const files = new Set();
  for (const { id: version } of versions) {
    const config = { gameDir, version };
    const local = gameFolder(config);
    files.add(path.join(local, filename));
    files.add(path.join(path.dirname(local), 'demo', filename));
    files.add(path.join(gameFolder({ ...config, profileMode: 'microsoft' }), filename));
    for (const loader of Object.keys(availableLoaders(version))) {
      files.add(path.join(versionFolder(config, loader), filename));
    }
  }
  return [...files];
}

async function directoryExists(directory) {
  try {
    return (await fs.lstat(directory)).isDirectory();
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

async function createVersionFolders(root) {
  await Promise.all(Object.keys(loaderNames).map(loader =>
    fs.mkdir(path.join(root, 'versions', loader), { recursive: true })));
  const legacy = path.join(root, 'version');
  if (!await directoryExists(legacy)) return;
  const entries = await fs.readdir(legacy, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory() || !getVersion(entry.name)) continue;
    const target = versionFolder({ gameDir: root, version: entry.name }, 'vanilla');
    if (await directoryExists(target)) continue;
    await fs.rename(path.join(legacy, entry.name), target).catch(error => {
      if (!['ENOENT', 'EEXIST', 'ENOTEMPTY', 'EISDIR'].includes(error.code)) throw error;
    });
  }
  await fs.rmdir(legacy).catch(error => {
    if (error.code !== 'ENOTEMPTY' && error.code !== 'ENOENT') throw error;
  });
}

async function createGameFolder(config) {
  const folder = gameFolder(config);
  if (config.profileMode !== 'microsoft' && !await directoryExists(folder)) {
    const previous = path.join(path.dirname(folder), 'demo');
    if (await directoryExists(previous)) await fs.rename(previous, folder);
  }
  await fs.mkdir(folder, { recursive: true });
  return folder;
}

module.exports = { DEFAULT_VERSION, versions, getVersion, addCatalog, gameFolder, createGameFolder, profileFiles,
  versionFolder, createVersionFolders, createModsFolder, createShaderpacksFolder, supportsMods, availableLoaders, loaderNames, selectedLoader };
