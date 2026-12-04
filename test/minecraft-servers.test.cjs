'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const test = require('node:test');
const nbt = require('prismarine-nbt');
const { beginServerSync } = require('../src/minecraft-servers.cjs');
const { createGameFolder, createModsFolder } = require('../src/versions.cjs');

const record = (name, ip, hidden = 0) => ({
  name: { type: 'string', value: name }, ip: { type: 'string', value: ip },
  hidden: { type: 'byte', value: hidden }
});
const writeServers = (file, servers) => fs.writeFile(file, nbt.writeUncompressed({
  name: '', type: 'compound', value: { servers: { type: 'list', value: { type: 'compound', value: servers } } }
}));
const readServers = async file => nbt.parseUncompressed(await fs.readFile(file)).value.servers.value.value;

test('existing server lists merge, and additions and deletions persist across vanilla and modded installs', async t => {
  const gameDir = await fs.mkdtemp(path.join(os.tmpdir(), 'xldf-servers-'));
  t.after(() => fs.rm(gameDir, { recursive: true, force: true }));
  const vanillaConfig = { gameDir, version: '1.16.5' };
  const forgeConfig = { gameDir, version: '26.3', loaders: { '26.3': 'forge' } };
  const vanilla = await createGameFolder(vanillaConfig);
  const forge = path.dirname(await createModsFolder(forgeConfig));
  const vanillaFile = path.join(vanilla, 'servers.dat');
  const forgeFile = path.join(forge, 'servers.dat');
  const first = record('Перший', 'a.example');
  const second = record('Другий', 'b.example');
  await writeServers(vanillaFile, [first]);
  await writeServers(forgeFile, [second, record('hidden duplicate', 'A.example', 1)]);

  const saveForge = await beginServerSync(forgeConfig, forge);
  assert.deepEqual(await readServers(forgeFile), [second, first]);
  const added = record('Третій', 'c.example');
  await writeServers(forgeFile, [added, first]);
  await saveForge();

  const saveVanilla = await beginServerSync(vanillaConfig, vanilla);
  assert.deepEqual(await readServers(vanillaFile), [added, first]);
  await writeServers(vanillaFile, []);
  await saveVanilla();
  await beginServerSync(forgeConfig, forge);
  assert.deepEqual(await readServers(forgeFile), []);
});
