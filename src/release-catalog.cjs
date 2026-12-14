'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { addCatalog, availableLoaders, getVersion, versions } = require('./versions.cjs');
const { download, jsonRequest, readJson, writeAtomic } = require('./files.cjs');
const { javaMajors } = require('./java.cjs');

const MOJANG = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const RELEASE = /^(?:1\.(?:1[2-9]|[2-9]\d|\d{3})|(?:2[6-9]|[3-9]\d|\d{3})\.\d{1,3})(?:\.\d{1,3})?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SHA1 = /^[a-f0-9]{40}$/;
const FORGE = /^\d{1,5}(?:\.\d{1,6}){1,4}$/;
const NEO = /^\d{1,3}(?:\.\d{1,6}){2,3}(?:-beta)?$/;
const OPTIFINE = /(?:preview_)?OptiFine_(\d{1,3}\.\d{1,3}(?:\.\d{1,3})?)_HD_U_([A-Z]\d{1,3})(?:_pre\d{1,3})?\.jar/g;

function officialProfile(id, hash, url) {
  return typeof hash === 'string' && SHA1.test(hash) &&
    url === `https://piston-meta.mojang.com/v1/packages/${hash}/${id}.json`;
}

function readProfile(bytes, version) {
  if (createHash('sha1').update(bytes).digest('hex') !== version.sha1) throw new Error('Minecraft profile checksum mismatch.');
  const profile = JSON.parse(bytes);
  if (profile.id !== version.id || profile.type !== 'release' || !profile.downloads?.client ||
      !profile.assetIndex || !Array.isArray(profile.libraries)) throw new Error('Invalid Minecraft release profile.');
  return profile;
}

function neoPrefix(id) {
  const [major, minor, patch] = id.split('.');
  if (major !== '1') return `${major}.${minor}.${patch || 0}.`;
  if (Number(minor) > 20 || (minor === '20' && Number(patch) >= 2)) return `${minor}.${patch || 0}.`;
  return '';
}

function supportsNeo(id, version) {
  const prefix = neoPrefix(id);
  return NEO.test(version) && Boolean(prefix) && version.startsWith(prefix) && !version.slice(prefix.length).includes('.');
}

function validatedCatalog(raw) {
  const releases = Array.isArray(raw?.releases) ? raw.releases.filter(item =>
    typeof item?.id === 'string' && RELEASE.test(item.id) && DATE.test(item.releaseDate) &&
    Number.isInteger(item.javaMajor) && javaMajors.includes(String(item.javaMajor)) &&
    officialProfile(item.id, item.sha1, item.url)
  ).slice(0, 512).map(({ id, javaMajor, sha1, releaseDate, url }) => ({ id, javaMajor, sha1, releaseDate, url })) : [];
  const loaders = {};
  for (const [id, supported] of Object.entries(raw?.loaders || {})) {
    if (!RELEASE.test(id) || !supported || typeof supported !== 'object') continue;
    const { fabric, quilt, forge, neoforge, optifine } = supported;
    const match = typeof optifine === 'string' && optifine.matchAll(OPTIFINE).next().value;
    loaders[id] = {
      ...(fabric === true && { fabric }),
      ...(quilt === true && { quilt }),
      ...(typeof forge === 'string' && FORGE.test(forge) && { forge }),
      ...(typeof neoforge === 'string' && supportsNeo(id, neoforge) && { neoforge }),
      ...(match?.[0] === optifine && match?.[1] === id && { optifine })
    };
  }
  return { releases, loaders };
}

async function loadCatalog(file) {
  const catalog = validatedCatalog(await readJson(file, null).catch(() => null));
  addCatalog(catalog.releases, catalog.loaders);
  return catalog;
}

async function fetchReleases() {
  const options = { redirect: 'error', signal: AbortSignal.timeout(6500) };
  const manifest = await jsonRequest(MOJANG, options);
  const found = (manifest.versions || []).filter(item => item.type === 'release' && typeof item.id === 'string' &&
    RELEASE.test(item.id) && !getVersion(item.id) && officialProfile(item.id, item.sha1, item.url)).slice(0, 16);
  const results = await Promise.allSettled(found.map(async ({ id, sha1, url, releaseTime }) => {
    const response = await fetch(url, options);
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error('Could not read the Minecraft release profile.');
    }
    const profile = readProfile(Buffer.from(await response.arrayBuffer()), { id, sha1 });
    return { id, sha1, url, javaMajor: profile.javaVersion?.majorVersion, releaseDate: releaseTime?.slice(0, 10) };
  }));
  return results.filter(result => result.status === 'fulfilled').map(result => result.value);
}

async function fetchText(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('Could not read the mod loader catalog.');
  }
  return response.text();
}

async function refreshCatalog(file, cached) {
  const options = { redirect: 'error', signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'XLDF Launcher' } };
  const [releases, fabric, quilt, forge, neo, optifine] = await Promise.all([
    fetchReleases().catch(() => []),
    jsonRequest('https://meta.fabricmc.net/v2/versions/game', options).catch(() => []),
    jsonRequest('https://meta.quiltmc.org/v3/versions/game', options).catch(() => []),
    jsonRequest('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json', options).catch(() => null),
    fetchText('https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml', options).catch(() => ''),
    fetchText('https://optifine.net/downloads', options).catch(() => '')
  ]);
  const additions = validatedCatalog({ releases }).releases;
  const allVersions = [...versions, ...additions];
  const loaders = { ...cached.loaders };
  const fabrics = new Set((Array.isArray(fabric) ? fabric : []).filter(entry => entry.stable).map(entry => entry.version));
  const quilts = new Set((Array.isArray(quilt) ? quilt : []).map(entry => entry.version));
  const neoBuilds = Array.from(neo.matchAll(/<version>([\d.-]+(?:beta)?)<\/version>/g), match => match[1]).reverse();
  const optifineBuilds = Array.from(new Set(Array.from(optifine.matchAll(OPTIFINE), match => match[0])));
  for (const { id } of allVersions) {
    const mods = { ...loaders[id] };
    const supported = availableLoaders(id);
    if (!supported.fabric && fabrics.has(id)) mods.fabric = true;
    if (!supported.quilt && quilts.has(id)) mods.quilt = true;
    const forgeBuild = forge?.promos?.[id + '-recommended'] || forge?.promos?.[id + '-latest'];
    if (!supported.forge && FORGE.test(forgeBuild)) mods.forge = forgeBuild;
    const builds = neoBuilds.filter(version => supportsNeo(id, version));
    const neoBuild = builds.find(version => !version.endsWith('-beta')) || builds[0];
    if (neoBuild && (!supported.neoforge || (supported.neoforge.endsWith('-beta') && !neoBuild.endsWith('-beta')))) {
      mods.neoforge = neoBuild;
    }
    const optifineBuild = optifineBuilds.find(name => name.startsWith(`OptiFine_${id}_`))
      || optifineBuilds.find(name => name.startsWith(`preview_OptiFine_${id}_`));
    if (optifineBuild && (!supported.optifine || (supported.optifine.startsWith('preview_') && !optifineBuild.startsWith('preview_')))) {
      mods.optifine = optifineBuild;
    }
    if (Object.keys(mods).length) loaders[id] = mods;
  }
  const result = validatedCatalog({ releases: [...cached.releases, ...additions], loaders });
  addCatalog(result.releases, result.loaders);
  if (JSON.stringify(cached) !== JSON.stringify(result)) {
    await writeAtomic(file, JSON.stringify(result) + '\n').catch(() => {});
    return true;
  }
  return false;
}

async function versionProfile(version, cache, signal) {
  const filename = version.id + '.json';
  let file = path.join(__dirname, '..', 'version', filename);
  if (version.url) {
    file = path.join(cache, 'release-profiles', filename);
    await download({
      url: version.url, sha1: version.sha1, maximumSize: 1024 * 1024,
      redirect: 'error', timeoutMs: 12_000
    }, file, signal);
  }
  const bytes = await fs.readFile(file);
  return { bytes, metadata: readProfile(bytes, version) };
}

module.exports = { loadCatalog, refreshCatalog, versionProfile };
