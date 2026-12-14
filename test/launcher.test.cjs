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
const { planLibraries, launchArguments } = require('../src/minecraft.cjs');
const { DEFAULT_VERSION, versions, getVersion, gameFolder, createGameFolder,
  createVersionFolders, createModsFolder, selectedLoader } = require('../src/versions.cjs');
const { javaMajor, javaMajors } = require('../src/java.cjs');
const { childPath, download, downloadGroup, writeAtomic } = require('../src/files.cjs');
const { localProfile } = require('../src/account.cjs');

test('RAM stays within the supported system range and maps to the actual JVM limit', () => {
  const limit = ramLimit(8 * 1024 ** 3);
  assert.equal(limit, 6656);
  assert.equal(settingValues({ ramMb: 9000 }, limit).ramMb, limit);
  assert.equal(settingValues({ ramMb: 500 }, limit).ramMb, 1024);
  assert.equal(settingValues({ ramMb: 3900 }, limit).ramMb, 3840);
  assert.equal(settingValues({}, limit).ramMb, 3072);
});

const metadata = {
  id: DEFAULT_VERSION,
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
  bootstrapPath: 'test-bootstrap',
  launcherVersion: '1.2.0'
};

test('1.16.5 launches with a full local profile, custom resolution and a spaced directory', () => {
  const settings = settingValues({ ramMb: 4096, customResolution: true }, 6656);
  const args = launchArguments(metadata, settings, localProfile('XLDF_Test'), locations, 'windows');
  assert.ok(args.includes('-Xmx4096M'));
  assert.ok(!args.includes('--demo'));
  assert.equal(args[args.indexOf('--version') + 1], '1.16.5');
  assert.equal(args[args.indexOf('--gameDir') + 1], locations.game);
  assert.equal(args[args.indexOf('--width') + 1], '1280');
  const full = launchArguments(metadata, { ...settings, fullscreen: true }, localProfile('XLDF_Test'), locations, 'windows');
  assert.ok(full.includes('--fullscreen'));
  assert.ok(!full.includes('--width'));
  assert.ok(!full.includes('--demo'));
});

test('all bundled official profiles have intact metadata and can build Windows launch arguments', async () => {
  assert.equal(versions.length, 55);
  assert.equal(versions[0].id, '26.4');
  assert.equal(versions.at(-1).id, '1.12');
  assert.equal(getVersion('26.4-pre-3'), undefined);
  for (const version of versions) {
    const contents = await fs.readFile(path.join(__dirname, '..', 'version', version.id + '.json'));
    const profile = JSON.parse(contents);
    assert.equal(profile.id, version.id);
    assert.equal(profile.type, 'release');
    assert.equal(createHash('sha1').update(contents).digest('hex'), version.sha1);
    assert.equal(profile.javaVersion.majorVersion, version.javaMajor);
    assert.ok(javaMajors.includes(String(version.javaMajor)));
    const localConfig = settingValues({ version: version.id, nickname: 'XLDF_Test', customResolution: true }, 6656);
    const localArgs = launchArguments(profile, localConfig, localProfile(localConfig.nickname), locations, 'windows');
    assert.equal(localArgs[localArgs.indexOf('--version') + 1], version.id);
    assert.equal(localArgs[localArgs.indexOf('--username') + 1], 'XLDF_Test');
    assert.ok(!localArgs.includes('--demo'));
    assert.ok(localArgs.includes('--width'));
    assert.ok(localArgs.includes('-cp'));
    const owned = launchArguments(profile, localConfig, { name: 'OfficialName', id: '0123456789abcdef0123456789abcdef', accessToken: 'test', xuid: '42' }, locations, 'windows');
    assert.equal(owned[owned.indexOf('--username') + 1], 'OfficialName');
    assert.equal(owned[owned.indexOf('--accessToken') + 1], 'XLDF_TOKEN_FROM_STDIN');
    assert.ok(!owned.includes('test'));
    assert.ok(owned.includes('com.xldf.launcher.TokenBootstrap'));
    assert.ok(!owned.includes('--demo'));
    if (owned.includes('--xuid')) assert.equal(owned[owned.indexOf('--xuid') + 1], '42');
    const plan = planLibraries(profile, path.join(os.tmpdir(), 'xldf-libraries'), 'windows');
    assert.ok(plan.artifacts.length > 20);
    assert.ok(!plan.artifacts.some(entry => /natives-windows-(x86|arm64)\.jar$/.test(entry.file)));
  }
});

test('existing settings retain Java 8 and the selected version and Microsoft profile', () => {
  const folder = path.join(os.tmpdir(), 'xldf-user');
  const oldJava = path.join(folder, 'jre', 'bin', 'java.exe');
  const old = settingValues({ gameDir: folder, javaPath: oldJava }, 8192);
  assert.equal(old.version, '1.16.5');
  assert.equal(old.javaPaths[8], oldJava);
  assert.equal(old.profileMode, 'local');
  assert.equal(gameFolder(old), path.join(folder, 'local'));
  const microsoft = settingValues({ gameDir: folder, demo: false }, 8192);
  assert.equal(microsoft.profileMode, 'microsoft');
  assert.equal(gameFolder(microsoft), path.join(folder, 'game'));
  const newest = settingValues({ gameDir: folder, javaPath: oldJava, version: '26.3', nickname: 'Max_123' }, 8192);
  assert.equal(newest.nickname, 'Max_123');
  assert.equal(newest.javaPaths[25], undefined);
  assert.equal(gameFolder(newest), path.join(folder, 'instances', '26.3', 'local'));
  assert.equal(javaMajor('openjdk version "1.8.0_514"'), 8);
  assert.equal(javaMajor('openjdk version "25.0.5"'), 25);
});

test('each loader and Minecraft version keeps its own mods, and legacy files are migrated safely', async t => {
  const gameDir = await fs.mkdtemp(path.join(os.tmpdir(), 'xldf-mods-'));
  t.after(() => fs.rm(gameDir, { recursive: true, force: true }));
  const legacy = path.join(gameDir, 'version', '1.16.5');
  await fs.mkdir(path.join(legacy, 'mods'), { recursive: true });
  await fs.writeFile(path.join(legacy, 'mods', 'legacy.jar'), 'keep it');
  await createVersionFolders(gameDir);
  assert.equal(await fs.readFile(path.join(gameDir, 'versions', 'vanilla', '1.16.5', 'mods', 'legacy.jar'), 'utf8'), 'keep it');

  const loader = settingValues({ gameDir, version: '26.3', loaders: { '26.3': 'fabric', '1.16.5': 'forge' } }, 8192);
  assert.equal(selectedLoader(loader), 'fabric');
  const fabric26 = await createModsFolder(loader);
  const forge16 = await createModsFolder({ ...loader, version: '1.16.5' });
  const forge26 = await createModsFolder(loader, 'forge');
  assert.equal(fabric26, path.join(gameDir, 'versions', 'fabric', '26.3', 'mods'));
  assert.equal(forge16, path.join(gameDir, 'versions', 'forge', '1.16.5', 'mods'));
  assert.equal(forge26, path.join(gameDir, 'versions', 'forge', '26.3', 'mods'));
  await fs.writeFile(path.join(fabric26, 'fabric.jar'), 'only Fabric 26.3');
  await fs.writeFile(path.join(forge16, 'forge.jar'), 'only Forge 1.16.5');
  assert.deepEqual(await fs.readdir(fabric26), ['fabric.jar']);
  assert.deepEqual(await fs.readdir(forge16), ['forge.jar']);
  assert.deepEqual(await fs.readdir(forge26), []);
  await assert.rejects(createModsFolder({ ...loader, version: '1.12.2' }, 'fabric'), /compatible mod loader/);
  await assert.rejects(createModsFolder({ gameDir, version: '26.3' }), /Vanilla Minecraft does not use mods/);
  await assert.rejects(createModsFolder(loader, 'vanilla'), /Vanilla Minecraft does not use mods/);
  await assert.rejects(fs.access(path.join(gameDir, 'versions', 'vanilla', '26.3', 'mods')), { code: 'ENOENT' });
});

test('local UUIDs are stable and specific to the saved nickname', () => {
  assert.equal(localProfile('Notch').id, 'b50ad385829d3141a2167e7d7539ba7f');
  assert.equal(localProfile('Player').id, localProfile('Player').id);
  assert.notEqual(localProfile('Max_123').id, localProfile('Player').id);
});

test('upgrading keeps an existing local world accessible under the same version', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'xldf-upgrade-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const config = settingValues({ gameDir: directory, version: '26.3' }, 8192);
  const previous = path.join(directory, 'instances', '26.3', 'demo');
  await fs.mkdir(path.join(previous, 'saves', 'World'), { recursive: true });
  await fs.writeFile(path.join(previous, 'saves', 'World', 'level.dat'), 'test world');
  const next = await createGameFolder(config);
  assert.equal(next, path.join(directory, 'instances', '26.3', 'local'));
  assert.equal(await fs.readFile(path.join(next, 'saves', 'World', 'level.dat'), 'utf8'), 'test world');
  assert.equal(await createGameFolder(config), next);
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
  await assert.rejects(download(item, file, signal), /checksum mismatch/);
  assert.equal(await fs.readFile(file, 'utf8'), 'old data');
  assert.deepEqual(await fs.readdir(dir), ['asset']);
  serveValid = true;
  const stages = [];
  const cachedFile = path.join(dir, 'cached');
  await writeAtomic(cachedFile, payload);
  await downloadGroup([{ ...item, file }, { ...item, file: cachedFile }], (...stage) => stages.push(stage), signal);
  const network = stages.filter(stage => stage[2] === 'downloading');
  assert.deepEqual(network, [[0, 1, 'downloading', 1], [1, 1, 'downloading', 1]]);
  assert.deepEqual(stages.at(-3), [2, 2, 'checking', 1]);
  const cached = [];
  await downloadGroup([{ ...item, file }, { ...item, file: cachedFile }], (...stage) => cached.push(stage), signal);
  assert.deepEqual(cached, [[0, 2, 'checking', 0], [1, 2, 'checking', 0], [2, 2, 'checking', 0]]);
  assert.deepEqual(await fs.readFile(file), payload);
  assert.equal(requestCount, 4);
});
