'use strict';

const assert = require('node:assert/strict');
const { generateKeyPairSync, createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const test = require('node:test');
const { applyUpdate } = require('../src/update-worker.cjs');
const { signUpdate } = require('../src/update-trust.cjs');
const { copyUpdaterRuntime, startUpdateSession } = require('../src/update-session.cjs');

test('separate updater verifies the release and reaches 100 only after the new launcher reports ready', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'xldf-updater-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const keys = generateKeyPairSync('ed25519');
  const config = {
    githubRepository: 'example/launcher',
    updatePublicKey: keys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
  };
  const file = { url: 'XLDF-Launcher-Setup-1.3.8-x64.exe', sha512: createHash('sha512').update('test').digest('base64'), size: 2_000_000 };
  const release = { version: '1.3.8', files: [file] };
  release.xldfSignature = signUpdate(config.githubRepository, release, keys.privateKey);
  const job = { id: 'fixture-update', original: path.join(directory, 'Original Install', 'XLDF Launcher.exe'), release };
  const stages = [];
  const readyMarker = path.join(directory, 'launcher-ready.json');
  const advance = (text, percent) => stages.push({ text, percent });
  await applyUpdate(job, config, '1.3.7', directory, advance, {
    async transfer(item, destination) {
      assert.equal(item.sha512, file.sha512);
      assert.equal(item.url, 'https://github.com/example/launcher/releases/download/v1.3.8/' + file.url);
      assert.equal(destination, path.join(directory, file.url));
      item.onBytes(1_000_000, 2_000_000);
    },
    async install(installer, destination) {
      assert.equal(stages.at(-1).percent, 90);
      assert.equal(installer, path.join(directory, file.url));
      assert.equal(destination, path.dirname(job.original));
    },
    async start(executable, args) {
      assert.equal(stages.at(-1).percent, 98);
      assert.equal(executable, job.original);
      assert.deepEqual(args, ['--xldf-update-ready=fixture-update']);
      return { unref() {} };
    },
    async wait(predicate) {
      assert.equal(await predicate(), false);
      await fs.writeFile(readyMarker, '{"version":"1.3.7"}');
      assert.equal(await predicate(), false);
      assert.ok(stages.every(stage => stage.percent < 100));
      await fs.writeFile(readyMarker, '{"version":"1.3.8"}');
      assert.equal(await predicate(), true);
    }
  });
  assert.deepEqual(stages.map(stage => stage.percent), [0, 45, 90, 98, 100]);
  await assert.rejects(applyUpdate(job, config, '1.3.8', directory, advance), /not newer/);
  await assert.rejects(applyUpdate({ ...job, release: { ...release, xldfSignature: 'invalid' } },
    config, '1.3.7', directory, advance), /signature/);
});

test('an updater startup failure keeps the failing stage and the original system error', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'xldf-update-stage-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const badTemp = path.join(directory, 'not-a-directory');
  await fs.writeFile(badTemp, '');
  const app = {
    getPath(name) {
      return name === 'temp' ? badTemp : directory;
    }
  };
  await assert.rejects(startUpdateSession(app, { version: '1.3.10' }), error => {
    assert.match(error.message, /Preparing the temporary updater folder/);
    assert.ok(['ENOENT', 'ENOTDIR'].includes(error.cause?.code));
    return true;
  });
});

test('the updater copies its application archive and unpacked resources intact', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'xldf-update-runtime-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const installed = path.join(directory, 'Installed');
  const runtime = path.join(directory, 'Updater');
  const resources = path.join(installed, 'resources');
  const unpacked = path.join(resources, 'app.asar.unpacked');
  const original = path.join(installed, 'XLDF Launcher.exe');
  const source = path.join(directory, 'Package');
  const archive = path.join(resources, 'app.asar');
  for (const folder of [unpacked, runtime, source, path.join(installed, 'locales')]) {
    await fs.mkdir(folder, { recursive: true });
  }
  await fs.writeFile(path.join(source, 'package.json'), '{"version":"1.4.1"}');
  const { createPackage, extractFile } = require('@electron/asar');
  await createPackage(source, archive);
  await fs.writeFile(path.join(unpacked, 'fixture.bin'), Buffer.from([1, 2, 3, 4]));
  await fs.writeFile(path.join(installed, 'locales', 'en-US.pak'), 'locale');
  await fs.writeFile(path.join(installed, 'XLDF Launcher_wer.dll'), 'reporter');
  await fs.writeFile(original, 'fixture executable');

  const updater = await copyUpdaterRuntime(original, resources, runtime);
  const copy = path.join(runtime, 'resources', 'app.asar');
  assert.equal(updater, path.join(runtime, 'XLDF-Updater.exe'));
  assert.ok((await fs.stat(copy)).isFile());
  assert.deepEqual(await fs.readFile(copy), await fs.readFile(archive));
  assert.equal(JSON.parse(extractFile(copy, 'package.json')).version, '1.4.1');
  assert.deepEqual(await fs.readFile(path.join(copy + '.unpacked', 'fixture.bin')), Buffer.from([1, 2, 3, 4]));
  assert.equal(await fs.readFile(path.join(runtime, 'locales', 'en-US.pak'), 'utf8'), 'locale');
  assert.equal(await fs.readFile(path.join(runtime, 'XLDF-Updater_wer.dll'), 'utf8'), 'reporter');
});
