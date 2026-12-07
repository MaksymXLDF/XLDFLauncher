'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const modrinth = require('../src/modrinth.cjs');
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
    project, version: project, filename, dependencies, size: Buffer.byteLength(contents[filename]),
    sha1: createHash('sha1').update(contents[filename]).digest('hex'), url: 'https://cdn.modrinth.com/' + filename
  });
  const files = {
    'dep1': make('dep1', 'base.jar', []),
    'dep2': make('dep2', 'support.jar', [{ project: 'dep1' }]),
    'root': make('root', 'main.jar', [{ project: 'dep1' }, { project: 'dep2' }])
  };
  await fs.writeFile(path.join(folder, 'renamed.jar'), contents['base.jar']);
  const graph = await resolveMods({ closest: async ref => files[ref.project] },
    'root', config.version, 'fabric', AbortSignal.timeout(5000));
  assert.deepEqual(graph.map(file => file.project), ['dep1', 'dep2', 'root']);

  const fetch = t.mock.method(globalThis, 'fetch', async url => new Response(contents[new URL(url).pathname.slice(1)]));
  assert.deepEqual(await installMods(config, graph, 'fabric', AbortSignal.timeout(5000), () => {}),
    { installed: 2, dependencies: 2 });
  assert.deepEqual(await installMods(config, graph, 'fabric', AbortSignal.timeout(5000), () => {}),
    { installed: 0, dependencies: 2 });
  assert.equal(fetch.mock.callCount(), 2);
  assert.deepEqual((await fs.readdir(folder)).sort(), ['main.jar', 'renamed.jar', 'support.jar']);
});

test('Modrinth checks exact installed versions and resolves only required dependencies', async t => {
  const game = '1.21.4';
  const project = 'Example1';
  const version = {
    id: 'Release1', project_id: project, game_versions: [game], loaders: ['fabric'], version_type: 'release',
    files: [{ filename: 'mod.jar', size: 50, primary: true, url: 'https://cdn.modrinth.com/data/mod.jar',
      hashes: { sha512: 'a'.repeat(128) } }],
    dependencies: [{ project_id: 'Required1', dependency_type: 'required' }, { project_id: 'Optional1', dependency_type: 'optional' }]
  };
  t.mock.method(globalThis, 'fetch', async url => {
    const uri = new URL(url);
    assert.equal(uri.hostname, 'api.modrinth.com');
    if (uri.pathname === '/v2/search') {
      assert.equal(uri.searchParams.get('query'), 'Example');
      return Response.json({ hits: [{ project_id: project, title: 'Example', slug: 'example' }], total_hits: 1 });
    }
    assert.equal(uri.pathname, '/v2/project/' + project + '/version');
    assert.equal(uri.searchParams.get('loaders'), '["fabric"]');
    return Response.json([version]);
  });
  assert.equal((await modrinth.search('Example', 0)).results[0].id, project);
  assert.deepEqual(await modrinth.compatibility(project, ['1.21.4', '1.21.1'], 'fabric'),
    [{ game, available: true }, { game: '1.21.1', available: false }]);
  const match = await modrinth.closest({ project }, game, 'fabric');
  assert.deepEqual(match.dependencies.map(item => item.project), ['Required1']);
});

test('catalog downloads reject redirects to untrusted hosts', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'xldf-mod-cdn-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const config = { gameDir: directory, version: '1.21.1' };
  const file = { filename: 'fixture.jar', url: 'https://cdn.modrinth.com/data/fixture.jar',
    size: 100, sha1: 'c'.repeat(40) };
  t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(new URL(url).hostname, 'cdn.modrinth.com');
    return new Response(null, { status: 302, headers: { location: 'https://untrusted.example/files/blocked.jar' } });
  });
  await assert.rejects(installMods(config, [file], 'fabric', AbortSignal.timeout(5000), () => {}), /Untrusted download redirect/);
});
