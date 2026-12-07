'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { childPath, download, fileExists, requestSignal } = require('./files.cjs');
const { availableLoaders, versionFolder } = require('./versions.cjs');

const INSTALLER_LIMIT = 64 * 1024 * 1024;
const OFFICIAL = 'https://optifine.net';

function optifineInstaller(config) {
  return path.join(versionFolder(config, 'optifine'), 'optifine-installer.jar');
}

async function optifinePlan(archive, version, cache, java, signal) {
  const { MinecraftFolder } = require('@xmcl/core');
  const { resolveOptifineInstallManifest } = require('@xmcl/installer');
  const { size } = await fs.stat(archive);
  if (size < 1 || size > INSTALLER_LIMIT) throw new Error('Invalid OptiFine installer size.');
  const result = await resolveOptifineInstallManifest(archive, new MinecraftFolder(cache), { java, signal });
  const [materialize, patch] = result.plan.tasks;
  const command = patch.strategies[0][0];
  if (!result.version.startsWith(version + '-Optifine_') || !/^[0-9A-Za-z._+-]{1,100}$/.test(result.version) ||
    command.args[3] !== path.join(cache, 'versions', version, version + '.jar')) {
    throw new Error('The OptiFine installer does not match Minecraft ' + version + '.');
  }
  for (const item of [...materialize.operations, ...materialize.outputs, ...patch.outputs]) {
    childPath(cache, path.relative(cache, item.path));
  }
  return result;
}

function mirrorDownload(html, filename) {
  for (const [, , href] of html.matchAll(/\bhref\s*=\s*(['"])([^'"]+)\1/gi)) {
    let url;
    try {
      url = new URL(href.replaceAll('&amp;', '&'), OFFICIAL);
    } catch {
      continue;
    }
    const token = url.searchParams.get('x');
    if (url.origin === OFFICIAL && !url.username && !url.password && url.pathname === '/downloadx' &&
      url.searchParams.get('f') === filename && /^[a-f0-9]{16,128}$/i.test(token || '')) {
      return OFFICIAL + '/downloadx?' + new URLSearchParams({ f: filename, x: token });
    }
  }
  throw new Error('The official OptiFine site did not provide this installer. Try again later.');
}

async function ensureOptifine(config, cache, java, report, signal) {
  const filename = availableLoaders(config.version).optifine;
  if (!filename) throw new Error('OptiFine is unavailable for this Minecraft version.');
  const installer = optifineInstaller(config);
  const check = file => optifinePlan(file, config.version, cache, java, signal);
  if (await fileExists(installer)) {
    try {
      return await check(installer);
    } catch {
      signal.throwIfAborted();
    }
  }
  report('Downloading OptiFine', 54, filename);
  const mirror = OFFICIAL + '/adloadx?' + new URLSearchParams({ f: filename });
  const response = await fetch(mirror, { redirect: 'error', signal: requestSignal(signal, 25_000) });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('The official OptiFine site returned HTTP ' + response.status + '. Try again later.');
  }
  const url = mirrorDownload(await response.text(), filename);
  await download({
    url,
    redirect: 'error',
    maximumSize: INSTALLER_LIMIT,
    validateFile: file => check(file).then(() => true, () => false)
  }, installer, signal);
  return check(installer);
}

module.exports = { ensureOptifine, mirrorDownload };
