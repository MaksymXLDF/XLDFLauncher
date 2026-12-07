'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { writeAtomic } = require('./files.cjs');

const updateLogPath = data => path.join(data, 'launcher-update.log');

function entry(message) {
  return new Date().toISOString() + ' ' + String(message).replace(/[\r\n]+/g, ' ').slice(0, 1500) + '\n';
}

async function beginUpdateLog(data, message) {
  await writeAtomic(updateLogPath(data), entry(message)).catch(() => {});
}

async function appendUpdateLog(data, message) {
  await fs.appendFile(updateLogPath(data), entry(message), { mode: 0o600 }).catch(() => {});
}

module.exports = { updateLogPath, beginUpdateLog, appendUpdateLog };
