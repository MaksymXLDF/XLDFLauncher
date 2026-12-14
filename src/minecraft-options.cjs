'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { writeAtomic } = require('./files.cjs');
const { profileFiles } = require('./versions.cjs');
const dataVersions = require('../version/data-versions.json');

const MAX_FILE_SIZE = 512 * 1024;
// Options that use the same representation across vanilla releases.
const SCALARS = new Set((
  'mouseSensitivity invertYMouse rawMouseInput touchscreen autoJump toggleCrouch toggleSprint ' +
  'fov fovEffectScale bobView gamma renderDistance simulationDistance entityDistanceScaling ' +
  'guiScale maxFps enableVsync fullscreen mipmapLevels particles entityShadows biomeBlendRadius ' +
  'attackIndicator showSubtitles narrator chatVisibility chatColors chatLinks chatLinksPrompt ' +
  'chatOpacity chatLineSpacing chatDelay textBackgroundOpacity backgroundForChatOnly ' +
  'chatHeightFocused chatHeightUnfocused chatScale chatWidth forceUnicodeFont ' +
  'reducedDebugInfo advancedItemTooltips pauseOnLostFocus operatorItemsTab showAutosaveIndicator ' +
  'screenEffectScale screenDistortionScale darknessEffectScale damageTiltStrength glintSpeed glintStrength ' +
  'highContrast highContrastBlockOutline menuBackgroundBlurriness hideLightningFlashes '
).trim().split(/\s+/));
const BINDING = /^key_key\.(?:attack|use|forward|left|back|right|jump|sneak|sprint|drop|inventory|chat|playerlist|pickItem|command|screenshot|togglePerspective|smoothCamera|fullscreen|spectatorOutlines|swapOffhand|socialInteractions|advancements|saveToolbarActivator|loadToolbarActivator|spectatorHotbar|hotbar\.[1-9])$/;
const MODEL_OPTION = /^modelPart_(?:cape|jacket|left_sleeve|right_sleeve|left_pants_leg|right_pants_leg|hat)$/;
const SCALAR_VALUE = /^(?:true|false|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)$/;
const MAX_VALUE_LENGTH = 100;
const MODERN_INPUT = /^key\.(?:keyboard|mouse)\.[a-z0-9_.-]+$/;
const LEGACY_INPUTS = new Map(Object.entries({
  0: 'unknown', 1: 'escape', 12: 'minus', 13: 'equal', 14: 'backspace', 15: 'tab',
  26: 'left.bracket', 27: 'right.bracket', 28: 'enter', 29: 'left.control',
  39: 'semicolon', 40: 'apostrophe', 41: 'grave.accent', 42: 'left.shift', 43: 'backslash',
  51: 'comma', 52: 'period', 53: 'slash', 54: 'right.shift', 56: 'left.alt', 57: 'space',
  58: 'caps.lock', 69: 'num.lock', 70: 'scroll.lock', 87: 'f11', 88: 'f12',
  157: 'right.control', 184: 'right.alt', 197: 'pause', 199: 'home', 200: 'up',
  201: 'page.up', 203: 'left', 205: 'right', 207: 'end', 208: 'down', 209: 'page.down',
  210: 'insert', 211: 'delete', 219: 'left.win', 220: 'right.win'
}).map(([code, key]) => [Number(code), 'key.keyboard.' + key]));
for (const [first, keys] of [[2, '1234567890'], [16, 'qwertyuiop'], [30, 'asdfghjkl'], [44, 'zxcvbnm']]) {
  for (const [index, key] of [...keys].entries()) LEGACY_INPUTS.set(first + index, 'key.keyboard.' + key);
}
for (let i = 0; i < 10; i++) LEGACY_INPUTS.set(59 + i, 'key.keyboard.f' + (i + 1));
for (let i = 0; i < 8; i++) {
  const button = ['left', 'right', 'middle'][i] || String(i + 1);
  LEGACY_INPUTS.set(-100 + i, 'key.mouse.' + button);
}
const LEGACY_CODES = new Map([...LEGACY_INPUTS].map(([code, key]) => [key, code]));

function entries(text) {
  const output = new Map();
  for (const line of text.split(/\r?\n/)) {
    const separator = line.indexOf(':');
    if (separator > 0) output.set(line.slice(0, separator), line.slice(separator + 1));
  }
  return output;
}

function sharedPreferences(options) {
  const shared = new Map();
  for (const [rawKey, value] of options) {
    if (!value || value.length > MAX_VALUE_LENGTH) continue;
    const key = rawKey === 'key_key.swapHands' ? 'key_key.swapOffhand' : rawKey;
    if (BINDING.test(key)) {
      const input = MODERN_INPUT.test(value) ? value
        : /^-?\d+$/.test(value) ? LEGACY_INPUTS.get(Number(value)) : undefined;
      if (input) shared.set(key, input);
    } else if (key === 'onboardAccessibility' && value === 'false') {
      shared.set(key, value);
    } else if (key === 'fancyGraphics' && /^(true|false)$/.test(value)) {
      shared.set('graphicsMode', value === 'true' ? '1' : '0');
    } else if (key === 'graphicsMode' && /^[012]$/.test(value)) {
      shared.set(key, value);
    } else if (key === 'graphicsPreset' && /^"[a-z_]+"$/.test(value)) {
      shared.set(key, value);
    } else if (key === 'lang' && /^[a-z]{2,8}_[a-z0-9]{2,8}$/i.test(value)) {
      shared.set(key, value.toLowerCase());
    } else if ((SCALARS.has(key) || MODEL_OPTION.test(key) || /^soundCategory_[a-z]+$/.test(key)) && SCALAR_VALUE.test(value)) {
      shared.set(key, value);
    }
  }
  return shared;
}

function preferencesForVersion(shared, version, existing, existingPreferences) {
  const legacyKeys = version < dataVersions['1.13'];
  const legacyGraphics = version < dataVersions['1.16'];
  const renamedGraphics = version >= dataVersions['1.21.11'];
  const projected = new Map();
  for (const [key, value] of shared) {
    if (BINDING.test(key)) {
      const targetKey = key === 'key_key.swapOffhand' && (legacyKeys || existing.has('key_key.swapHands'))
        ? 'key_key.swapHands' : key;
      if (existing.has(targetKey) && !existingPreferences.has(key)) continue;
      const input = legacyKeys ? LEGACY_CODES.get(value) : value;
      if (input !== undefined) projected.set(targetKey, String(input));
    } else if (key === 'graphicsMode' && legacyGraphics) {
      projected.set('fancyGraphics', value === '0' ? 'false' : 'true');
    } else if ((key === 'graphicsMode' && renamedGraphics) || (key === 'graphicsPreset' && !renamedGraphics)
      || (key === 'onboardAccessibility' && version < dataVersions['1.19.4'])) {
      continue;
    } else {
      projected.set(key, value);
    }
  }
  return projected;
}

function mergeOptions(text, projected) {
  const remaining = new Map(projected);
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text ? text.replace(/\r?\n$/, '').split(/\r?\n/) : [];
  const updated = lines.map(line => {
    const separator = line.indexOf(':');
    const key = separator > 0 ? line.slice(0, separator) : '';
    if (!projected.has(key)) return line;
    remaining.delete(key);
    return key + ':' + projected.get(key);
  });
  for (const [key, value] of remaining) updated.push(key + ':' + value);
  return updated.join(newline) + newline;
}

async function regularFile(file) {
  return fs.lstat(file).then(stat => stat.isFile() && stat.size <= MAX_FILE_SIZE ? stat : null, error => {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  });
}

async function readFile(file) {
  return await regularFile(file) ? fs.readFile(file, 'utf8') : null;
}

async function previousPreferences(gameDir, readOptions, checkWelcome) {
  const files = await Promise.all(profileFiles(gameDir, 'options.txt').map(async file => ({
    file, time: (await regularFile(file))?.mtimeMs
  })));
  let result = new Map();
  for (const record of files.filter(file => file.time !== undefined).sort((a, b) => b.time - a.time)) {
    const text = await readFile(record.file);
    const options = entries(text || '');
    if (checkWelcome && options.get('onboardAccessibility') === 'false') {
      result.set('onboardAccessibility', 'false');
      checkWelcome = false;
    }
    if (readOptions) {
      const shared = sharedPreferences(options);
      if (shared.size) {
        result = new Map([...shared, ...result]);
        readOptions = false;
      }
    }
    if (!readOptions && !checkWelcome) break;
  }
  return result;
}

async function beginOptionsSync(config, game, version = dataVersions[config.version]) {
  if (!Number.isSafeInteger(version)) return async () => {};
  const optionFile = path.join(game, 'options.txt');
  const sharedFile = path.join(config.gameDir, '.xldf-minecraft-options.json');
  const stored = await readFile(sharedFile);
  let state = null;
  if (stored !== null) {
    try {
      const candidate = JSON.parse(stored);
      if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) state = candidate;
    } catch {
      // Rebuild a corrupt snapshot from the latest game options.
    }
  }
  const original = await readFile(optionFile);
  // Leave unusual files intact (for example, a user's own symbolic link).
  if (original === null && await fs.lstat(optionFile).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  })) return async () => {};

  const existing = entries(original || '');
  const shared = sharedPreferences(new Map(Object.entries(state || {})));
  const checkWelcome = !shared.has('onboardAccessibility') && version >= dataVersions['1.19.4'];
  if (state === null || checkWelcome) {
    for (const [key, value] of await previousPreferences(config.gameDir, state === null, checkWelcome)) {
      shared.set(key, value);
    }
  }
  let baseline = sharedPreferences(existing);
  const projected = preferencesForVersion(shared, version, existing, baseline);
  if (projected.size) {
    if (!existing.has('version')) projected.set('version', String(version));
    const changed = [...projected].some(([key, value]) => existing.get(key) !== value);
    if (changed) await writeAtomic(optionFile, mergeOptions(original || '', projected));
    baseline = sharedPreferences(new Map([...existing, ...projected]));
  }

  return async () => {
    const text = await readFile(optionFile);
    if (text === null) return;
    let changed = state === null || (checkWelcome && shared.has('onboardAccessibility'));
    for (const [key, value] of sharedPreferences(entries(text))) {
      if (baseline.get(key) !== value || !shared.has(key)) {
        changed ||= shared.get(key) !== value;
        shared.set(key, value);
      }
    }
    if (changed && shared.size) await writeAtomic(sharedFile, JSON.stringify(Object.fromEntries(shared), null, 2) + '\n');
  };
}

module.exports = { beginOptionsSync };
