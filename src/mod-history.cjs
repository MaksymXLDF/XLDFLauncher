'use strict';

const { readJson, writeAtomic } = require('./files.cjs');
const { getVersion, availableLoaders, supportsMods } = require('./versions.cjs');

const LIMIT = 5;

function entries(value) {
  if (!Array.isArray(value)) return [];
  return value.filter(item => item && typeof item.project === 'string' && /^[a-z0-9]{4,32}$/i.test(item.project)
    && typeof item.name === 'string' && item.name.trim() && item.name.length <= 180
    && getVersion(item.game) && supportsMods(item.loader) && Object.hasOwn(availableLoaders(item.game), item.loader)
    && Number.isSafeInteger(item.timestamp) && item.timestamp > 0 && item.timestamp <= 8.64e15).slice(0, LIMIT);
}

async function readHistory(file) {
  return entries(await readJson(file, []).catch(() => []));
}

async function rememberDownload(file, previous, item) {
  const history = entries([item, ...previous.filter(entry =>
    entry.project !== item.project || entry.game !== item.game || entry.loader !== item.loader)]);
  await writeAtomic(file, JSON.stringify(history)).catch(error => {
    console.error('Could not save mod download history:', error.message);
  });
  return history;
}

module.exports = { readHistory, rememberDownload };
