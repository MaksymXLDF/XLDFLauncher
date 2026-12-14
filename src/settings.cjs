'use strict';

const path = require('node:path');
const { DEFAULT_VERSION, getVersion, availableLoaders } = require('./versions.cjs');
const { javaMajors } = require('./java.cjs');

const { language } = require('./ui/locales.js');
const DEFAULT_NICKNAME = 'Player';
const NICKNAME_LIMIT = 5;

function validNickname(value) {
  return typeof value === 'string' && /^[a-z0-9_]{3,16}$/i.test(value);
}

function nicknameSettings(stored) {
  const legacy = validNickname(stored.nickname) ? stored.nickname : DEFAULT_NICKNAME;
  const nicknames = Array.isArray(stored.nicknames) ? [] : [legacy];
  for (const nickname of Array.isArray(stored.nicknames) ? stored.nicknames : []) {
    if (nicknames.length === NICKNAME_LIMIT) break;
    if (validNickname(nickname) && !nicknames.some(name => name.toLowerCase() === nickname.toLowerCase())) {
      nicknames.push(nickname);
    }
  }
  const selected = nicknames.find(name => name.toLowerCase() === legacy.toLowerCase());
  return { nicknames, nickname: selected || nicknames[0] || '' };
}

function changeNickname(settings, action, name) {
  const { nicknames, nickname } = settings;
  if (!validNickname(name)) throw new Error('Use 3–16 letters, numbers, or underscores in your player name.');
  const index = nicknames.findIndex(item => item.toLowerCase() === name.toLowerCase());
  if (action === 'add') {
    if (index !== -1) throw new Error('This nickname is already saved.');
    if (nicknames.length >= NICKNAME_LIMIT) throw new Error('You can save up to five nicknames.');
    return { nicknames: [...nicknames, name], nickname: name, profileMode: 'local' };
  }
  if (index === -1) throw new Error('This nickname is no longer saved.');
  if (action === 'select') return { nickname: nicknames[index], profileMode: 'local' };
  if (action !== 'remove') throw new Error('Invalid nickname action.');
  const next = nicknames.filter((_, position) => position !== index);
  return { nicknames: next, nickname: nickname === nicknames[index] ? (next[0] || '') : nickname };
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
    ...nicknameSettings(stored),
    language: language(stored.language),
    shareOnline: stored.shareOnline !== false,
    ramMb: Math.round(number(stored.ramMb, Math.min(3072, maximumRam), 1024, maximumRam) / 256) * 256,
    customResolution: stored.customResolution === true,
    width: number(stored.width, 1280, 640, 7680),
    height: number(stored.height, 720, 480, 4320),
    fullscreen: stored.fullscreen === true,
    hideOnLaunch: stored.hideOnLaunch !== false,
    loaders,
    profileMode: useMicrosoft ? 'microsoft' : 'local'
  };
}

module.exports = { ramLimit, settingValues, validNickname, changeNickname, NICKNAME_LIMIT };
