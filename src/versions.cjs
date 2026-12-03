'use strict';

const path = require('node:path');
const versions = require('../version/catalog.json');
const DEFAULT_VERSION = '1.16.5';
const versionById = new Map(versions.map(version => [version.id, version]));

function getVersion(id) {
  return versionById.get(id);
}

function gameFolder(config) {
  const mode = config.demo ? 'demo' : 'game';
  // Preserve worlds and options from XLDF 1.0.0, which only ran 1.16.5.
  if (config.version === DEFAULT_VERSION) return path.join(config.gameDir, mode);
  const version = getVersion(config.version);
  if (!version) throw new Error('Виберіть офіційний реліз Minecraft зі списку.');
  return path.join(config.gameDir, 'instances', version.id, mode);
}

module.exports = { DEFAULT_VERSION, versions, getVersion, gameFolder };
