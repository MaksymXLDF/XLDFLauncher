'use strict';

const assert = require('node:assert/strict');
const { generateKeyPairSync, createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { updateKey, signUpdate, verifyUpdate } = require('../src/update-trust.cjs');
const { configureSignedUpdates } = require('../src/signed-updater.cjs');
const { runtimeDigest, verifiedRuntime } = require('../src/runtime-integrity.cjs');
const { redactStream } = require('../src/safe-log.cjs');

test('update signatures bind the repository, version and precise installer digest', () => {
  const keys = generateKeyPairSync('ed25519');
  const encoded = keys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const publicKey = updateKey(encoded);
  const repository = 'Example/XLDFLauncher';
  const doc = {
    version: '1.3.1',
    files: [{
      url: 'XLDF-Launcher-Setup-1.3.1-x64.exe',
      sha512: createHash('sha512').update('fixture').digest('base64'),
      size: 1_200_000
    }]
  };
  assert.throws(() => verifyUpdate(repository, doc, publicKey), /signature/);
  doc.xldfSignature = signUpdate(repository, doc, keys.privateKey);
  assert.deepEqual(verifyUpdate(repository.toLowerCase(), doc, publicKey).files, doc.files);
  assert.throws(() => verifyUpdate('Other/XLDFLauncher', doc, publicKey), /signature/);
  const tampered = structuredClone(doc);
  tampered.files[0].size++;
  assert.throws(() => verifyUpdate(repository, tampered, publicKey), /signature/);
  tampered.files[0].url = 'https://example.com/setup.exe';
  assert.throws(() => verifyUpdate(repository, tampered, publicKey), /invalid/);
  doc.packages = { x64: { path: 'unused-package' } };
  doc.tag = 'unexpected';
  const accepted = verifyUpdate(repository, doc, publicKey);
  assert.equal(accepted.tag, undefined);
  assert.equal(accepted.packages, undefined);
});

test('the GitHub updater refuses unsigned metadata and uses the signed release path', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const encoded = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const repository = 'Example/XLDFLauncher';
  const releases = '/' + repository + '/releases';
  const version = '1.3.2';
  const tag = 'v' + version;
  const file = {
    url: 'XLDF-Launcher-Setup-1.3.2-x64.exe',
    sha512: createHash('sha512').update('installer fixture').digest('base64'),
    size: 1_200_000
  };
  const manifest = { version, files: [file], tag: 'ignored', packages: { x64: {} } };
  const updater = {
    currentVersion: '1.3.1',
    setFeedURL(options) { this.feed = options; }
  };
  configureSignedUpdates(updater, repository, encoded);
  const provider = new updater.feed.updateProvider(updater.feed, updater, {
    platform: 'win32',
    executor: {
      async request({ path: requestPath, hostname }) {
        assert.equal(hostname, 'github.com');
        if (requestPath === releases + '.atom') {
          return '<feed><entry><title>Test release</title><link href="' + releases + '/tag/' + tag + '" /></entry></feed>';
        }
        if (requestPath === releases + '/latest') return JSON.stringify({ tag_name: tag });
        assert.equal(requestPath, releases + '/download/' + tag + '/latest.yml');
        return JSON.stringify(manifest);
      }
    }
  });
  await assert.rejects(() => provider.getLatestVersion(), /signature/);
  manifest.xldfSignature = signUpdate(repository, manifest, privateKey);
  const accepted = await provider.getLatestVersion();
  assert.equal(accepted.packages, undefined);
  assert.equal(provider.resolveFiles(accepted)[0].url.href,
    'https://github.com' + releases + '/download/' + tag + '/' + file.url);
});

test('a cached runtime is rejected after a library is modified or an extra file appears', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'xldf-runtime-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const library = path.join(root, 'runtime.dll');
  await fs.writeFile(library, 'official test DLL');
  const signal = AbortSignal.timeout(5000);
  const record = { archiveSha256: 'fixture', treeSha256: await runtimeDigest(root, signal) };
  assert.equal(await verifiedRuntime(root, record, 'fixture', signal), true);
  await fs.writeFile(library, 'different content');
  assert.equal(await verifiedRuntime(root, record, 'fixture', signal), false);
  await fs.writeFile(library, 'official test DLL');
  await fs.writeFile(path.join(root, 'extra.dll'), 'unexpected DLL');
  assert.equal(await verifiedRuntime(root, record, 'fixture', signal), false);
});

test('Minecraft output redacts a token even when it spans logging chunks', () => {
  const token = 'test-token-not-a-real-credential';
  let result = '';
  const stream = redactStream(token, value => { result += value; });
  stream.push('prefix ' + token.slice(0, 11));
  stream.push(token.slice(11) + ' end ' + token + '!');
  stream.finish();
  assert.equal(result, 'prefix [redacted] end [redacted]!');
});
