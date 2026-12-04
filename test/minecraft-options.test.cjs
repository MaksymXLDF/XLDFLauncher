'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { beginOptionsSync } = require('../src/minecraft-options.cjs');
const { createGameFolder, createModsFolder } = require('../src/versions.cjs');
const dataVersions = require('../version/data-versions.json');

test('existing preferences follow the player in both directions without merging instance-specific data', async t => {
  const gameDir = await fs.mkdtemp(path.join(os.tmpdir(), 'xldf-options-'));
  t.after(() => fs.rm(gameDir, { recursive: true, force: true }));
  const oldConfig = { gameDir, version: '1.16.5' };
  const newConfig = { gameDir, version: '1.17' };
  const oldGame = await createGameFolder(oldConfig);
  const newGame = await createGameFolder(newConfig);
  const oldFile = path.join(oldGame, 'options.txt');
  const newFile = path.join(newGame, 'options.txt');
  const read = file => fs.readFile(file, 'utf8');
  await fs.writeFile(newFile, 'version:2724\nresourcePacks:["1.17 pack"]\nmodSetting:true\nkey_key.zoom:key.keyboard.c\nguiScale:2\n');
  await fs.writeFile(oldFile, 'version:2586\nresourcePacks:["1.16 pack"]\nguiScale:3\nsoundCategory_master:0.22\nmouseSensitivity:0.3\nkey_key.forward:key.keyboard.up\n');
  await fs.utimes(newFile, new Date(2021, 1), new Date(2021, 1));

  const finish = await beginOptionsSync(newConfig, newGame);
  const applied = await read(newFile);
  assert.match(applied, /^version:2724$/m);
  assert.match(applied, /^resourcePacks:\["1\.17 pack"\]$/m);
  assert.match(applied, /^modSetting:true$/m);
  assert.match(applied, /^key_key.zoom:key.keyboard.c$/m);
  assert.match(applied, /^guiScale:3$/m);
  assert.match(applied, /^soundCategory_master:0\.22$/m);
  assert.match(applied, /^key_key.forward:key.keyboard.up$/m);
  await fs.writeFile(newFile, applied.replace('mouseSensitivity:0.3', 'mouseSensitivity:0.67'));
  await finish();

  await beginOptionsSync(oldConfig, oldGame);
  const restored = await read(oldFile);
  assert.match(restored, /^mouseSensitivity:0\.67$/m);
  assert.match(restored, /^version:2586$/m);
  assert.match(restored, /^resourcePacks:\["1\.16 pack"\]$/m);
  assert.doesNotMatch(restored, /^modSetting:/m);
});

test('new options use their own DataVersion and translate legacy key and graphics formats', async t => {
  const gameDir = await fs.mkdtemp(path.join(os.tmpdir(), 'xldf-legacy-options-'));
  t.after(() => fs.rm(gameDir, { recursive: true, force: true }));
  const legacyConfig = { gameDir, version: '1.12.2' };
  const modernConfig = { gameDir, version: '1.16.5', loaders: { '1.16.5': 'fabric' } };
  const legacy = await createGameFolder(legacyConfig);
  const modern = path.dirname(await createModsFolder(modernConfig));
  const legacyFile = path.join(legacy, 'options.txt');
  const modernFile = path.join(modern, 'options.txt');
  await fs.writeFile(legacyFile, 'version:1343\nkey_key.forward:17\nkey_key.attack:-100\nfancyGraphics:false\ngamma:0.5\n');
  const finish = await beginOptionsSync(modernConfig, modern);
  const applied = await fs.readFile(modernFile, 'utf8');
  assert.match(applied, new RegExp('^version:' + dataVersions['1.16.5'] + '$', 'm'));
  assert.match(applied, /^key_key.forward:key.keyboard.w$/m);
  assert.match(applied, /^key_key.attack:key.mouse.left$/m);
  assert.match(applied, /^graphicsMode:0$/m);
  await fs.writeFile(modernFile, applied.replace('key.keyboard.w', 'key.keyboard.up'));
  await finish();
  await beginOptionsSync(legacyConfig, legacy);
  assert.match(await fs.readFile(legacyFile, 'utf8'), /^key_key.forward:200$/m);
});

test('welcome is shown the first time and a dismissal is carried into other supported profiles', async t => {
  const gameDir = await fs.mkdtemp(path.join(os.tmpdir(), 'xldf-welcome-'));
  t.after(() => fs.rm(gameDir, { recursive: true, force: true }));
  const old = { gameDir, version: '1.19.4' };
  const current = { gameDir, version: '26.3' };
  const oldGame = await createGameFolder(old);
  const currentGame = await createGameFolder(current);
  const oldOptions = path.join(oldGame, 'options.txt');
  await fs.writeFile(path.join(gameDir, '.xldf-minecraft-options.json'), JSON.stringify({ guiScale: '2' }));
  const finish = await beginOptionsSync(old, oldGame);
  assert.doesNotMatch(await fs.readFile(oldOptions, 'utf8'), /onboardAccessibility/);
  await fs.appendFile(oldOptions, 'onboardAccessibility:false\n');
  await finish();
  await beginOptionsSync(current, currentGame);
  assert.match(await fs.readFile(path.join(currentGame, 'options.txt'), 'utf8'), /^onboardAccessibility:false$/m);
  const legacy = { gameDir, version: '1.16.5' };
  const legacyGame = await createGameFolder(legacy);
  await beginOptionsSync(legacy, legacyGame);
  assert.doesNotMatch(await fs.readFile(path.join(legacyGame, 'options.txt'), 'utf8'), /onboardAccessibility/);
});

test('a prior dismissal is imported even when the old shared preferences did not track it', async t => {
  const gameDir = await fs.mkdtemp(path.join(os.tmpdir(), 'xldf-welcome-import-'));
  t.after(() => fs.rm(gameDir, { recursive: true, force: true }));
  const source = await createGameFolder({ gameDir, version: '1.19.4' });
  await fs.writeFile(path.join(source, 'options.txt'), 'version:3337\nonboardAccessibility:false\n');
  await fs.writeFile(path.join(gameDir, '.xldf-minecraft-options.json'), JSON.stringify({ guiScale: '3' }));
  const config = { gameDir, version: '26.3' };
  const game = await createGameFolder(config);
  const finish = await beginOptionsSync(config, game);
  const applied = await fs.readFile(path.join(game, 'options.txt'), 'utf8');
  assert.match(applied, /^onboardAccessibility:false$/m);
  assert.match(applied, /^guiScale:3$/m);
  await finish();
  assert.equal(JSON.parse(await fs.readFile(path.join(gameDir, '.xldf-minecraft-options.json'))).onboardAccessibility, 'false');
});
