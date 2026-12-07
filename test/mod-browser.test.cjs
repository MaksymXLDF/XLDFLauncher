'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { createModProviders } = require('../src/mod-providers.cjs');
const { installedTargets, installMods, resolveMods } = require('../src/mod-downloads.cjs');
const { availableLoaders, createModsFolder, createShaderpacksFolder, versionFolder } = require('../src/versions.cjs');

test('the selector only lists installed profiles and OptiFine uses shaderpacks', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'xldf-mod-targets-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const config = { gameDir: root, version: '1.21.1' };
  const cached = path.join(root, 'cache', 'versions', config.version);
  const mods = await createModsFolder(config, 'fabric');
  await createModsFolder({ ...config, version: '1.21.4' }, 'fabric');
  const shaders = await createShaderpacksFolder(config);
  assert.equal(shaders, path.join(versionFolder(config, 'optifine'), 'shaderpacks'));
  await assert.rejects(createModsFolder(config, 'optifine'), /supports mods/);
  assert.ok(availableLoaders('26.3').optifine);
  await fs.mkdir(cached, { recursive: true });
  await fs.writeFile(path.join(cached, config.version + '.jar'), 'installed client');
  await fs.writeFile(path.join(path.dirname(mods), config.version + '.json'), '{}');
  await fs.writeFile(path.join(path.dirname(shaders), config.version + '.json'), '{}');
  assert.deepEqual(await installedTargets(config, root), [
    { game: '1.21.1', loader: 'fabric' }, { game: '1.21.1', loader: 'optifine' }
  ]);
});

test('required dependencies are installed once, including an existing renamed JAR', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'xldf-mod-download-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const config = { gameDir: root, version: '1.21.1' };
  const folder = await createModsFolder(config, 'fabric');
  const contents = { 'base.jar': 'already saved', 'support.jar': 'another mod', 'main.jar': 'selected mod' };
  const make = (project, filename, dependencies) => ({
    project, version: project, source: 'modrinth', filename, dependencies, size: Buffer.byteLength(contents[filename]),
    sha1: createHash('sha1').update(contents[filename]).digest('hex'), url: 'https://cdn.modrinth.com/' + filename
  });
  const files = {
    'dep1': make('dep1', 'base.jar', []),
    'dep2': make('dep2', 'support.jar', [{ project: 'dep1' }]),
    'root': make('root', 'main.jar', [{ project: 'dep1' }, { project: 'dep2' }])
  };
  await fs.writeFile(path.join(folder, 'renamed.jar'), contents['base.jar']);
  const graph = await resolveMods({ closest: async (_source, ref) => files[ref.project] },
    'modrinth', 'root', config.version, 'fabric', AbortSignal.timeout(5000));
  assert.deepEqual(graph.map(file => file.project), ['dep1', 'dep2', 'root']);

  const fetch = t.mock.method(globalThis, 'fetch', async url => new Response(contents[new URL(url).pathname.slice(1)]));
  assert.deepEqual(await installMods(config, graph, 'fabric', AbortSignal.timeout(5000), () => {}),
    { installed: 2, dependencies: 2 });
  assert.deepEqual(await installMods(config, graph, 'fabric', AbortSignal.timeout(5000), () => {}),
    { installed: 0, dependencies: 2 });
  assert.equal(fetch.mock.callCount(), 2);
  assert.deepEqual((await fs.readdir(folder)).sort(), ['main.jar', 'renamed.jar', 'support.jar']);
});

test('CurseForge uses the selected loader and skips unauthorized CDN URLs', async t => {
  const responses = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const uri = new URL(url);
    responses.push(uri);
    assert.equal(options.headers['x-api-key'], 'approved-fixture-key');
    assert.equal(options.redirect, 'error');
    assert.equal(uri.hostname, 'api.curseforge.com');
    if (uri.pathname === '/v1/mods/search') {
      assert.equal(uri.searchParams.get('classId'), '6');
      return Response.json({ data: [{ id: 301, name: 'Fixture', slug: 'fixture' }], pagination: { totalCount: 1 } });
    }
    assert.equal(uri.pathname, '/v1/mods/301/files');
    assert.equal(uri.searchParams.get('gameVersion'), '1.21.1');
    assert.equal(uri.searchParams.get('modLoaderType'), '4');
    return Response.json({ data: [
      { id: 101, modId: 301, fileName: 'fixture.jar', fileLength: 16, releaseType: 1,
        gameVersions: ['1.21.1'], hashes: [{ algo: 1, value: 'a'.repeat(40) }],
        downloadUrl: 'https://untrusted.example/fixture.jar', dependencies: [{ relationType: 2, modId: 600 }] }
    ], pagination: { totalCount: 1 } });
  });
  const providers = createModProviders('approved-fixture-key');
  assert.equal((await providers.search('curseforge', 'fixture', 0)).results[0].id, '301');
  assert.deepEqual(await providers.compatibility('curseforge', '301', ['1.21.1'], 'fabric'),
    [{ game: '1.21.1', available: false, restricted: true }]);
  assert.equal(responses.length, 2);
});

test('CurseForge authenticates official CDN requests and validates redirects before sending its key', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'xldf-curse-cdn-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const config = { gameDir: directory, version: '1.21.1' };
  const data = 'download contents';
  const file = {
    source: 'curseforge', filename: 'fixture.jar', project: '100', version: '200',
    url: 'https://edge.forgecdn.net/files/fixture.jar', size: Buffer.byteLength(data),
    sha1: createHash('sha1').update(data).digest('hex')
  };
  const destinations = [];
  const mock = t.mock.method(globalThis, 'fetch', async (url, options) => {
    const host = new URL(url).hostname;
    destinations.push(host);
    assert.equal(options.headers['x-api-key'], 'fixture-key');
    assert.equal(options.redirect, 'manual');
    if (host === 'edge.forgecdn.net') {
      return new Response(null, { status: 302, headers: { location: 'https://mediafilez.forgecdn.net/files/fixture.jar' } });
    }
    assert.equal(host, 'mediafilez.forgecdn.net');
    return new Response(data);
  });
  const result = await installMods(config, [file], 'fabric', AbortSignal.timeout(5000), () => {}, 'fixture-key');
  assert.equal(result.installed, 1);
  assert.deepEqual(destinations, ['edge.forgecdn.net', 'mediafilez.forgecdn.net']);

  mock.mock.mockImplementation(async url => {
    assert.equal(new URL(url).hostname, 'edge.forgecdn.net');
    return new Response(null, { status: 302, headers: { location: 'https://untrusted.example/files/blocked.jar' } });
  });
  const other = { ...file, filename: 'blocked.jar', sha1: 'c'.repeat(40) };
  await assert.rejects(installMods(config, [other], 'fabric', AbortSignal.timeout(5000), () => {}, 'fixture-key'), /Untrusted download redirect/);
});
