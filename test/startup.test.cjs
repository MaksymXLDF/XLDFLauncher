'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash, generateKeyPairSync } = require('node:crypto');
const { EventEmitter } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { checkStartupRelease } = require('../src/signed-updater.cjs');
const { createUpdates, updateDecision } = require('../src/updates.cjs');
const { signUpdate } = require('../src/update-trust.cjs');
const { mirrorDownload } = require('../src/optifine.cjs');

test('startup checks a signed release before handoff and manual checks use the in-app updater', async t => {
  const repository = 'example/launcher';
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const key = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const name = 'XLDF-Launcher-Setup-1.4.4-x64.exe';
  const files = [{ url: name, sha512: createHash('sha512').update('fixture').digest('base64'), size: 3_500_000 }];
  const manifest = { version: '1.4.4', files };
  manifest.xldfSignature = signUpdate(repository, manifest, privateKey);
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async url => {
    requests++;
    const urlString = String(url);
    if (urlString === 'https://api.github.com/repos/example/launcher/releases/latest') {
      return Response.json({ tag_name: 'v1.4.4' });
    }
    assert.equal(urlString, 'https://github.com/example/launcher/releases/download/v1.4.4/latest.yml');
    return Response.json(manifest);
  });
  const updater = new EventEmitter();
  let manualChecks = 0;
  updater.checkForUpdates = async () => {
    manualChecks++;
    return { isUpdateAvailable: false };
  };
  const opened = [];
  const controller = createUpdates(updater, () => true, () => {}, async release => {
    opened.push(release);
    throw new Error('test restores the main launcher');
  });
  await controller.check(() => checkStartupRelease(repository, key, '1.4.3', AbortSignal.timeout(200)));
  assert.equal(manualChecks, 0);
  assert.equal(requests, 2);
  assert.equal(opened[0].tag, 'v1.4.4');
  assert.equal(opened[0].xldfSignature, manifest.xldfSignature);
  await controller.check();
  assert.equal(manualChecks, 1);
  assert.equal(requests, 2);
});

test('the OptiFine download must target the matching official JAR', () => {
  const filename = 'OptiFine_1.16.5_HD_U_G8.jar';
  const token = 'c'.repeat(32);
  const link = '/downloadx?f=' + filename + '&amp;x=' + token;
  assert.equal(mirrorDownload('<a href="' + link + '">Download</a>', filename),
    'https://optifine.net/downloadx?f=' + filename + '&x=' + token);
  assert.throws(() => mirrorDownload('<a href="https://untrusted.example' + link + '">Download</a>', filename), /official OptiFine/);
  assert.throws(() => mirrorDownload('<a href="' + link + '">Download</a>', 'OptiFine_1.12.2_HD_U_G5.jar'), /official OptiFine/);
});

test('five update deferrals survive restarts and the next check starts the required update', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'xldf-deferrals-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'deferrals.json');
  const release = { version: '1.4.7' };
  const remaining = [];
  const status = [];
  const opened = [];
  const prompt = async (_release, count) => { remaining.push(count); return false; };
  for (let i = 0; i < 6; i++) {
    const updater = new EventEmitter();
    updater.checkForUpdates = async () => ({ isUpdateAvailable: true, updateInfo: release });
    const controller = createUpdates(updater, () => true, update => status.push(update.kind),
      async info => { opened.push(info); }, updateDecision(file, '1.4.6', prompt));
    await controller.check();
    await controller.tryInstall();
    assert.equal(opened.length, i < 5 ? 0 : 1);
  }
  assert.deepEqual(remaining, [5, 4, 3, 2, 1, 0]);
  assert.equal(status.filter(kind => kind === 'deferred').length, 5);
  assert.equal(await updateDecision(file, '1.4.7', prompt)({ version: '1.4.8' }), false);
  assert.equal(remaining.at(-1), 5);
});
