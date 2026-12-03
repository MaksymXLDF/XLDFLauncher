'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('node:http');
const { once } = require('node:events');
const test = require('node:test');
const { ramLimit, settingValues } = require('../src/settings.cjs');
const { VERSION, planLibraries, launchArguments } = require('../src/minecraft.cjs');
const { childPath, download, writeAtomic } = require('../src/files.cjs');
const { DEMO } = require('../src/account.cjs');

test('RAM stays within the supported system range and maps to the actual JVM limit', () => {
  const limit = ramLimit(8 * 1024 ** 3);
  assert.equal(limit, 6656);
  assert.equal(settingValues({ ramMb: 9000 }, limit).ramMb, limit);
  assert.equal(settingValues({ ramMb: 500 }, limit).ramMb, 1024);
  assert.equal(settingValues({ ramMb: 3900 }, limit).ramMb, 3840);
  assert.equal(settingValues({}, limit).ramMb, 3072);
});

const metadata = {
  type: 'release',
  mainClass: 'net.minecraft.client.main.Main',
  assetIndex: { id: '1.16' },
  arguments: {
    jvm: [
      '-Djava.library.path=${natives_directory}', '-cp', '${classpath}'
    ],
    game: [
      '--version', '${version_name}', '--gameDir', '${game_directory}',
      '--username', '${auth_player_name}', '--accessToken', '${auth_access_token}',
      { rules: [{ action: 'allow', features: { is_demo_user: true } }], value: '--demo' },
      { rules: [{ action: 'allow', features: { has_custom_resolution: true } }], value: ['--width', '${resolution_width}', '--height', '${resolution_height}'] }
    ]
  }
};
const locations = {
  game: 'D:\\Мої ігри\\XLDF',
  assets: 'test-assets',
  natives: 'test-natives',
  logConfig: 'test-log-config',
  classpath: 'library.jar;client.jar',
  launcherVersion: '1.0.0'
};

test('only 1.16.5 launches, with demo, resolution and spaced directory arguments intact', () => {
  const settings = settingValues({ ramMb: 4096, customResolution: true }, 6656);
  const args = launchArguments(metadata, settings, DEMO, locations, 'windows');
  assert.equal(VERSION, '1.16.5');
  assert.ok(args.includes('-Xmx4096M'));
  assert.ok(args.includes('--demo'));
  assert.equal(args[args.indexOf('--version') + 1], '1.16.5');
  assert.equal(args[args.indexOf('--gameDir') + 1], locations.game);
  assert.equal(args[args.indexOf('--width') + 1], '1280');
  const full = launchArguments(metadata, { ...settings, fullscreen: true }, { ...DEMO, demo: false }, locations, 'windows');
  assert.ok(full.includes('--fullscreen'));
  assert.ok(!full.includes('--width'));
  assert.ok(!full.includes('--demo'));
});

test('Windows natives are selected and the old Log4j jars are replaced', () => {
  const root = path.join(os.tmpdir(), 'xldf-libraries');
  const artifact = { path: 'sample.jar' };
  const natives = { path: 'sample-natives-windows.jar' };
  const libraries = [
    { name: 'a:b:c', rules: [{ action: 'allow', os: { name: 'osx' } }], downloads: { artifact } },
    { name: 'org.apache.logging.log4j:log4j-core:2.8.1', downloads: { artifact } },
    { name: 'a:b:1', downloads: { artifact, classifiers: { 'natives-windows': natives } }, natives: { windows: 'natives-windows' } }
  ];
  const plan = planLibraries({ libraries }, root, 'windows');
  assert.equal(plan.artifacts.length, 2);
  assert.match(plan.artifacts[0].path, /log4j-core-2\.26\.1\.jar$/);
  assert.match(plan.artifacts[0].sha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(plan.natives.map(item => item.file), [path.join(root, natives.path)]);
  assert.throws(() => childPath(root, '../outside.jar'));
});

test('a failed download preserves an existing cache entry and the next attempt repairs it', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'xldf-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const payload = Buffer.from('valid asset');
  let serveValid = false;
  let requestCount = 0;
  const server = createServer((_request, response) => {
    requestCount++;
    response.end(serveValid ? payload : 'bad data');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const signal = AbortSignal.timeout(10000);
  const item = {
    url: 'http://127.0.0.1:' + server.address().port,
    size: payload.length,
    sha1: createHash('sha1').update(payload).digest('hex')
  };
  const file = path.join(dir, 'asset');
  await writeAtomic(file, 'old data');
  await assert.rejects(download(item, file, signal), /контрольна сума/);
  assert.equal(await fs.readFile(file, 'utf8'), 'old data');
  assert.deepEqual(await fs.readdir(dir), ['asset']);
  serveValid = true;
  await download(item, file, signal);
  await download(item, file, signal);
  assert.deepEqual(await fs.readFile(file), payload);
  assert.equal(requestCount, 4);
});
