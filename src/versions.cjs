'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const versions = require('../version/catalog.json');
const DEFAULT_VERSION = '1.16.5';
const versionById = new Map(versions.map(version => [version.id, version]));

function getVersion(id) {
  return versionById.get(id);
}

function gameFolder(config) {
  const mode = config.profileMode === 'microsoft' ? 'game' : 'local';
  // Preserve worlds and options from XLDF 1.0.0, which only ran 1.16.5.
  if (config.version === DEFAULT_VERSION) return path.join(config.gameDir, mode);
  const version = getVersion(config.version);
  if (!version) throw new Error('Choose an official Minecraft release from the list.');
  return path.join(config.gameDir, 'instances', version.id, mode);
}

async function directoryExists(directory) {
  try {
    return (await fs.lstat(directory)).isDirectory();
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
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

module.exports = { DEFAULT_VERSION, versions, getVersion, gameFolder, createGameFolder };
