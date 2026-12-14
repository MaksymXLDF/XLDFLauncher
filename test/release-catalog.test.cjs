'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { loadCatalog, refreshCatalog, versionProfile } = require('../src/release-catalog.cjs');
const { availableLoaders, getVersion, versions } = require('../src/versions.cjs');

test('the live catalog adds verified releases and their loader builds and keeps them offline', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'xldf-release-catalog-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const file = path.join(root, 'release-catalog.json');
  const id = '26.7.1';
  const profile = JSON.stringify({
    id, type: 'release', javaVersion: { majorVersion: 25 },
    downloads: { client: {} }, assetIndex: {}, libraries: []
  });
  const sha1 = createHash('sha1').update(profile).digest('hex');
  const url = `https://piston-meta.mojang.com/v1/packages/${sha1}/${id}.json`;
  const candidate = { id, type: 'release', url, sha1, releaseTime: '2027-01-01T00:00:00Z' };
  const entries = [candidate,
    { ...candidate, id: '26.8', type: 'snapshot' },
    { ...candidate, id: '26.9', url: 'https://example.invalid/profile.json' }];
  const sources = new Map([
    ['https://piston-meta.mojang.com/mc/game/version_manifest_v2.json', JSON.stringify({ versions: entries })],
    [url, profile],
    ['https://meta.fabricmc.net/v2/versions/game', JSON.stringify([{ version: id, stable: true }])],
    ['https://meta.quiltmc.org/v3/versions/game', JSON.stringify([{ version: id }])],
    ['https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json', JSON.stringify({ promos: { [id + '-latest']: '71.0.5' } })],
    ['https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml', '<version>26.7.1.5</version><version>26.7.1.6-beta</version>'],
    ['https://optifine.net/downloads', 'downloadx?f=OptiFine_26.7.1_HD_U_X1.jar']
  ]);
  let offline = false;
  const requests = [];
  t.mock.method(globalThis, 'fetch', async address => {
    requests.push(address);
    if (offline || !sources.has(address)) return new Response(null, { status: 503 });
    return new Response(sources.get(address));
  });
  const initial = await loadCatalog(file);
  assert.equal(await refreshCatalog(file, initial), true);
  assert.equal(versions[0].id, id);
  assert.equal(getVersion('26.8'), undefined);
  assert.equal(getVersion('26.9'), undefined);
  assert.equal(requests.includes('https://example.invalid/profile.json'), false);
  assert.deepEqual(availableLoaders(id), {
    fabric: true, quilt: true, forge: '71.0.5', neoforge: '26.7.1.5', optifine: 'OptiFine_26.7.1_HD_U_X1.jar'
  });
  assert.equal((await versionProfile(getVersion(id), root, AbortSignal.timeout(2000))).metadata.id, id);
  offline = true;
  const cached = await loadCatalog(file);
  assert.equal(cached.releases[0].id, id);
  assert.equal(await refreshCatalog(file, cached), false);
  assert.equal((await versionProfile(getVersion(id), root, AbortSignal.timeout(2000))).metadata.id, id);
});
