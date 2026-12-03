'use strict';

const path = require('node:path');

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
  const gameDir = typeof stored.gameDir === 'string' && path.isAbsolute(stored.gameDir) ? stored.gameDir : '';
  const javaPath = typeof stored.javaPath === 'string' && path.isAbsolute(stored.javaPath) ? stored.javaPath : '';
  return {
    gameDir,
    javaPath,
    ramMb: Math.round(number(stored.ramMb, Math.min(3072, maximumRam), 1024, maximumRam) / 256) * 256,
    customResolution: stored.customResolution === true,
    width: number(stored.width, 1280, 640, 7680),
    height: number(stored.height, 720, 480, 4320),
    fullscreen: stored.fullscreen === true,
    hideOnLaunch: stored.hideOnLaunch === true,
    demo: stored.demo !== false
  };
}

module.exports = { ramLimit, settingValues };
