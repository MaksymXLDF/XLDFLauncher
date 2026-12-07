'use strict';

const path = require('node:path');
const fs = require('node:fs/promises');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { childPath, jsonRequest, requestSignal, fileExists, download } = require('./files.cjs');
const { optifineInstaller, optifinePlan } = require('./optifine.cjs');
const { availableLoaders, loaderNames } = require('./versions.cjs');

const executables = promisify(execFile);
const repositories = new Set([
  'meta.fabricmc.net', 'meta.quiltmc.org',
  'maven.fabricmc.net', 'maven.quiltmc.org', 'maven.minecraftforge.net', 'maven.neoforged.net',
  'repo.maven.apache.org', 'repo1.maven.org', 'libraries.minecraft.net',
  'launcher.mojang.com', 'piston-data.mojang.com'
]);

function trustedUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && repositories.has(url.hostname);
  } catch {
    return false;
  }
}

function runtimeDownloader(runtime, cache, signal) {
  async function downloadFile(item) {
    childPath(cache, path.relative(cache, item.path));
    const urls = item.urls.map(url => typeof url === 'string'
      ? url.replace(/^http:\/\/(files|maven)\.minecraftforge\.net\/(?:maven\/)?/, 'https://maven.minecraftforge.net/')
        .replace(/^https:\/\/repo1\.maven\.org\//, 'https://repo.maven.apache.org/')
      : '').filter(trustedUrl);
    if (!urls.length) {
      if (await fileExists(item.path)) return;
      throw new Error(`No trusted download location for ${path.basename(item.path)}.`);
    }
    const checksum = item.checksum || {};
    let cause;
    for (const url of new Set(urls)) {
      try {
        await download({
          url,
          size: item.size > 0 ? item.size : undefined,
          sha1: checksum.algorithm === 'sha1' ? checksum.value : undefined,
          sha256: checksum.algorithm === 'sha256' ? checksum.value : undefined,
          validateFile: file => runtime.validate(file, item.validator || 'zip'),
          redirect: 'error'
        }, item.path, signal);
        return;
      } catch (error) {
        signal.throwIfAborted();
        cause = error;
      }
    }
    throw cause;
  }
  return async files => {
    for (let offset = 0; offset < files.length; offset += 8) {
      const results = await Promise.allSettled(files.slice(offset, offset + 8).map(downloadFile));
      const failed = results.find(result => result.status === 'rejected');
      if (failed) throw failed.reason;
    }
  };
}

async function installerFile(cache, loader, artifactVersion, signal) {
  const neo = loader === 'neoforge';
  const name = neo ? 'neoforge' : 'forge';
  const root = neo ? 'https://maven.neoforged.net/releases/' : 'https://maven.minecraftforge.net/';
  const relative = `${neo ? 'net/neoforged' : 'net/minecraftforge'}/${name}/${artifactVersion}/${name}-${artifactVersion}-installer.jar`;
  const url = new URL(relative, root).href;
  const response = await fetch(url + '.sha1', { redirect: 'error', signal: requestSignal(signal, 25_000) });
  const digest = response.ok && /^([\da-f]{40})\b/i.exec((await response.text()).trim())?.[1];
  if (!digest) throw new Error(`Could not verify the official ${loaderNames[loader]} installer.`);
  return {
    path: childPath(cache, 'libraries/' + relative), urls: [url],
    checksum: { algorithm: 'sha1', value: digest.toLowerCase() }, validator: 'zip'
  };
}

async function installLoader(loader, version, cache, java, report, signal, config) {
  const xmcl = require('@xmcl/installer');
  const { MinecraftFolder, Version } = require('@xmcl/core');
  const minecraft = new MinecraftFolder(cache);
  const loaderVersion = availableLoaders(version)[loader];
  const name = loaderNames[loader];
  const runtime = xmcl.createNodeInstallRuntime({
    signal,
    runJava: async command => {
      if (command.executable !== java) throw new Error('The installer requested an unexpected Java runtime.');
      const cwd = command.cwd || cache;
      if (cwd !== cache) childPath(cache, path.relative(cache, cwd));
      await executables(java, command.args, {
        cwd, env: { ...process.env, ...command.env }, windowsHide: true, maxBuffer: 16 * 1024 ** 2,
        signal: requestSignal(signal, 240_000)
      });
    }
  });
  runtime.download = runtimeDownloader(runtime, cache, signal);
  const install = workflow => xmcl.executeInstallWorkflow(workflow, runtime, {
    signal, attempts: 2,
    onEvent(event) {
      if (event.type !== 'task-start') return;
      if (event.task.type === 'files') report('Downloading Mod Loader Files', 55, name);
      else report('Installing Mod Loader', 57, name);
    }
  });

  let id;
  try {
    if (loader === 'fabric' || loader === 'quilt') {
      const fabric = loader === 'fabric';
      const api = fabric ? 'https://meta.fabricmc.net/v2/' : 'https://meta.quiltmc.org/v3/';
      const endpoint = api + 'versions/loader/' + encodeURIComponent(version);
      const fetchMetadata = (url, options = {}) => fetch(url, {
        ...options, headers: { ...options.headers, 'User-Agent': 'XLDF Launcher' },
        signal: requestSignal(signal, 25_000)
      });
      const list = await jsonRequest(endpoint, { signal, headers: { 'User-Agent': 'XLDF Launcher' } });
      const latest = list.find(entry => entry.loader?.stable === true)
        || list.find(entry => /^\d+(?:\.\d+)+$/.test(entry.loader?.version)) || list[0];
      const selected = latest?.loader?.version;
      if (typeof selected !== 'string' || !/^[\w.+-]{1,80}$/.test(selected)) throw new Error('No compatible loader release was found.');
      const workflow = fabric ? xmcl.createFabricInstallWorkflow : xmcl.createQuiltInstallWorkflow;
      id = await install(workflow({
        minecraft, minecraftVersion: version, version: selected, side: 'client', fetch: fetchMetadata, signal,
        profileUrls: [endpoint + '/' + encodeURIComponent(selected) + '/profile/json']
      }));
    } else if (loader === 'optifine') {
      const installer = optifineInstaller(config);
      if (!await fileExists(installer)) throw new Error('Import the matching OptiFine installer from the Play page first.');
      const result = await optifinePlan(installer, version, cache, java, signal);
      for (const task of result.plan.tasks) {
        for (const output of task.outputs) await fs.mkdir(path.dirname(output.path), { recursive: true });
        report('Installing OptiFine', 57, version);
        await xmcl.executeInstallManifest({ schemaVersion: 1, tasks: [task] }, runtime, { signal, attempts: 1 });
      }
      id = result.version;
    } else {
      const artifactVersion = loader === 'forge' ? xmcl.resolveForgeArtifactVersion(version, loaderVersion) : loaderVersion;
      const installer = await installerFile(cache, loader, artifactVersion, signal);
      const result = await install(xmcl.createModernForgeInstallWorkflow({
        id: `xldf-${loader}-${version}`, minecraft, minecraftVersion: version, installer, artifactVersion,
        java, side: 'client', installOptions: { signal }
      }));
      id = result.version;
    }
    const profile = await Version.parse(minecraft, id);
    if (loader === 'fabric' || loader === 'quilt' || loader === 'optifine') {
      report('Downloading Mod Loader Files', 58, name);
      const files = xmcl.resolveLibraryInstallFiles(profile.libraries, minecraft);
      await xmcl.executeInstallManifest({
        schemaVersion: 1, tasks: [{ id: 'loader-libraries', type: 'files', files }]
      }, runtime, { signal, attempts: 2 });
    }
    return profile;
  } catch (error) {
    signal.throwIfAborted();
    const causes = error.errors?.map(item => item.message).filter(Boolean);
    const detail = causes?.length ? causes.slice(0, 2).join(' ') : error.message;
    throw new Error(`Could not prepare ${name} for Minecraft ${version}. ${detail || 'Try again.'}`, { cause: error });
  }
}

module.exports = { installLoader };
