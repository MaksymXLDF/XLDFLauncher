'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { MinecraftFolder } = require('@xmcl/core');
const { resolveOptifineInstallManifest } = require('@xmcl/installer');
const { childPath, fileExists, writeAtomic } = require('./files.cjs');
const { availableLoaders, versionFolder } = require('./versions.cjs');

function optifineInstaller(config) {
  return path.join(versionFolder(config, 'optifine'), 'optifine-installer.jar');
}

async function optifineDetails(config) {
  const file = availableLoaders(config.version).optifine;
  if (!file || !config.gameDir) return { file: '', installed: false };
  return { file, installed: await fileExists(optifineInstaller(config)) };
}

async function optifinePlan(archive, version, cache, java, signal) {
  const { size } = await fs.stat(archive);
  if (size < 1 || size > 64 * 1024 * 1024) throw new Error('Invalid OptiFine installer size.');
  const result = await resolveOptifineInstallManifest(archive, new MinecraftFolder(cache), { java, signal });
  const [materialize, patch] = result.plan.tasks;
  const command = patch.strategies[0][0];
  if (!result.version.startsWith(version + '-Optifine_') || !/^[0-9A-Za-z._+-]{1,100}$/.test(result.version) ||
    command.args[3] !== path.join(cache, 'versions', version, version + '.jar')) {
    throw new Error('Choose an official OptiFine installer matching Minecraft ' + version + '.');
  }
  for (const item of [...materialize.operations, ...materialize.outputs, ...patch.outputs]) {
    childPath(cache, path.relative(cache, item.path));
  }
  return result;
}

async function importOptifine(config, cache, file) {
  if (!/\.jar$/i.test(file)) throw new Error('Choose the official OptiFine installer JAR.');
  await optifinePlan(file, config.version, cache, 'java');
  await writeAtomic(optifineInstaller(config), await fs.readFile(file));
  return optifineDetails(config);
}

module.exports = { optifineInstaller, optifineDetails, optifinePlan, importOptifine };
