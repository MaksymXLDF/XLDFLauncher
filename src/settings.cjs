'use strict';

const path = require('node:path');
const { DEFAULT_VERSION, getVersion, availableLoaders } = require('./versions.cjs');
const { javaMajors } = require('./java.cjs');

const DEFAULT_NICKNAME = 'Player';

function validNickname(value) {
  return typeof value === 'string' && /^[a-z0-9_]{3,16}$/i.test(value);
}

function absolutePath(value) {
  return typeof value === 'string' && path.isAbsolute(value) ? value : '';
}

function ramLimit(totalBytes) {
  const maximum = Math.floor((totalBytes / 1048576 - 1536) / 256) * 256;
  return Math.max(1024, maximum);
}

function number(value, fallback, minimum, maximum) {
  if (value === '' || value === null || !Number.isFinite(Number(value))) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.round(Number(value))));
}

function settingValues(raw, maximumRam) {
  const stored = raw && typeof raw === 'object' ? raw : {};
  const javaPaths = {};
  for (const major of javaMajors) {
    const executable = absolutePath(stored.javaPaths?.[major] ?? (major === '8' ? stored.javaPath : ''));
    if (executable) javaPaths[major] = executable;
  }
  const useMicrosoft = stored.profileMode === 'microsoft'
    || (stored.profileMode === undefined && stored.demo === false);
  const loaders = Object.fromEntries(Object.entries(stored.loaders || {}).filter(([version, loader]) =>
    getVersion(version) && typeof loader === 'string'
    && Object.hasOwn(availableLoaders(version), loader)));
  return {
    gameDir: absolutePath(stored.gameDir),
    javaPaths,
    version: getVersion(stored.version)?.id || DEFAULT_VERSION,
    nickname: validNickname(stored.nickname) ? stored.nickname : DEFAULT_NICKNAME,
    ramMb: Math.round(number(stored.ramMb, Math.min(3072, maximumRam), 1024, maximumRam) / 256) * 256,
    customResolution: stored.customResolution === true,
    width: number(stored.width, 1280, 640, 7680),
    height: number(stored.height, 720, 480, 4320),
    fullscreen: stored.fullscreen === true,
    hideOnLaunch: stored.hideOnLaunch === true,
    loaders,
    profileMode: useMicrosoft ? 'microsoft' : 'local'
  };
}

module.exports = { ramLimit, settingValues, validNickname };
