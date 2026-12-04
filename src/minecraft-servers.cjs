'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const nbt = require('prismarine-nbt');
const { writeAtomic } = require('./files.cjs');
const { profileFiles } = require('./versions.cjs');

const MAX_SERVER_FILE = 16 * 1024 * 1024;

async function serverFileStat(file) {
  try {
    const stat = await fs.lstat(file);
    if (stat.isFile() && stat.size <= MAX_SERVER_FILE) return stat;
    throw new Error('The Minecraft server list is not a supported file.');
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  }
}

async function readServers(file) {
  if (!await serverFileStat(file)) return null;
  const bytes = await fs.readFile(file);
  const root = nbt.parseUncompressed(bytes, 'big');
  const list = root.value?.servers;
  if (root.type !== 'compound' || list?.type !== 'list' || !Array.isArray(list.value?.value)
    || (list.value.type !== 'compound' && list.value.value.length)) {
    throw new Error('Invalid Minecraft server list.');
  }
  return { bytes, servers: list.value.value };
}

function encodeServers(servers) {
  return nbt.writeUncompressed({
    name: '', type: 'compound',
    value: { servers: { type: 'list', value: { type: 'compound', value: servers } } }
  }, 'big');
}

async function importServers(gameDir, currentFile, current) {
  const files = await Promise.all(profileFiles(gameDir, 'servers.dat').map(async file => ({
    file, stat: await serverFileStat(file).catch(() => null)
  })));
  const byAddress = new Map();
  let found = false;
  for (const { file } of files.filter(entry => entry.stat).sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs)) {
    const data = file === currentFile ? current : await readServers(file).catch(() => null);
    if (!data) continue;
    found = true;
    for (const server of data.servers) {
      const address = server.ip?.type === 'string' ? server.ip.value.trim().toLowerCase() : '';
      if (!address) continue;
      const previous = byAddress.get(address);
      if (!previous || (previous.hidden?.value === 1 && server.hidden?.value !== 1)) {
        byAddress.set(address, server);
      }
    }
  }
  return found ? encodeServers([...byAddress.values()]) : null;
}

async function beginServerSync(config, game) {
  const filename = path.join(game, 'servers.dat');
  const sharedFile = path.join(config.gameDir, '.xldf-servers.dat');
  const [local, shared] = await Promise.all([readServers(filename), readServers(sharedFile)]);
  const baseline = shared?.bytes ?? await importServers(config.gameDir, filename, local);
  if (baseline && !local?.bytes.equals(baseline)) await writeAtomic(filename, baseline);
  if (baseline && !shared) await writeAtomic(sharedFile, baseline);

  return async () => {
    const saved = await readServers(filename);
    if (saved && !baseline?.equals(saved.bytes)) await writeAtomic(sharedFile, saved.bytes);
  };
}

module.exports = { beginServerSync };
