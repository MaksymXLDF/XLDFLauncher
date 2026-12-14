'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');
const os = require('node:os');
const yauzl = require('yauzl');
const { childPath, download, downloadGroup, unzipTo, writeAtomic, fileExists } = require('./files.cjs');
const { getVersion, createGameFolder, versionFolder, createModsFolder, createShaderpacksFolder, supportsMods, loaderNames, selectedLoader } = require('./versions.cjs');
const { installLoader } = require('./mod-loaders.cjs');
const { prepareJava } = require('./java.cjs');
const { versionProfile } = require('./release-catalog.cjs');
const { redactStream } = require('./safe-log.cjs');

const LOG4J = {
  api: 'f1810a4704ccce019d02bba029dc02a4f2ac0c997f647b465e7d409c1927f822',
  core: '2ec8c3bf5a6d7c89be8620116a2fc973f7dda1ad0261ad393c4d4726edfd3dcb',
  'slf4j18-impl': '1696ef4dd26a6c2b8a11646882e5210ccb9887600f317b153f9963b629f23c06'
};
const PLATFORM = { win32: 'windows', darwin: 'osx', linux: 'linux' }[process.platform];

function allowed(rules, features = {}, platform = PLATFORM) {
  if (!rules) return true;
  let result = false;
  for (const rule of rules) {
    if (rule.os?.name && rule.os.name !== platform) continue;
    if (rule.os?.arch && rule.os.arch !== (process.arch === 'ia32' ? 'x86' : process.arch)) continue;
    if (rule.os?.version && !new RegExp(rule.os.version).test(os.release())) continue;
    if (rule.features && !Object.entries(rule.features).every(([key, value]) => Boolean(features[key]) === value)) continue;
    result = rule.action === 'allow';
  }
  return result;
}

function planLibraries(metadata, libraryRoot, platform) {
  const artifacts = [];
  const natives = [];
  for (const library of metadata.libraries) {
    if (!allowed(library.rules, {}, platform)) continue;
    // The current Windows build runs a 64-bit Intel/AMD JVM. Avoid placing
    // alternate architecture native DLLs earlier in its classpath.
    if (alternateNative(library.name)) continue;
    let artifact = library.downloads.artifact;
    const part = /^org\.apache\.logging\.log4j:log4j-(api|core|slf4j18-impl):2\.(?:8\.1|14\.1|17\.0)$/.exec(library.name)?.[1];
    if (part) {
      const fixed = part === 'slf4j18-impl' ? '2.17.2' : '2.26.1';
      const relative = `org/apache/logging/log4j/log4j-${part}/${fixed}/log4j-${part}-${fixed}.jar`;
      artifact = {
        path: relative,
        url: 'https://repo.maven.apache.org/maven2/' + relative,
        sha256: LOG4J[part]
      };
    }
    if (artifact) artifacts.push({ ...artifact, file: childPath(libraryRoot, artifact.path) });
    const key = library.natives?.[platform];
    if (!key) continue;
    const item = library.downloads.classifiers[key];
    if (!item) throw new Error(`Missing native libraries for ${library.name}.`);
    natives.push({ ...item, file: childPath(libraryRoot, item.path), excludes: library.extract?.exclude || ['META-INF/'] });
  }
  return { artifacts, natives };
}

function alternateNative(name) {
  return /:natives-[^:]+-(?:x86|arm32|arm64|ppc64le|riscv64)$/.test(name);
}

function expandArguments(argumentsList, features, values, platform) {
  return argumentsList.flatMap(entry => {
    if (typeof entry === 'string') return [entry];
    if (!allowed(entry.rules, features, platform)) return [];
    return Array.isArray(entry.value) ? entry.value : [entry.value];
  }).map(argument => argument.replace(/\$\{([^}]+)\}/g, (_match, key) => {
    if (!Object.hasOwn(values, key)) throw new Error(`Unknown launch argument: ${key}.`);
    return values[key];
  }));
}

function launchArguments(metadata, config, profile, locations, platform = PLATFORM) {
  const signedIn = profile.accessToken !== '0';
  if (signedIn && !locations.bootstrapPath) throw new Error('The Microsoft launch bootstrap is missing.');
  const features = {
    has_custom_resolution: config.customResolution && !config.fullscreen
  };
  const values = {
    clientid: profile.clientId || '',
    auth_xuid: profile.xuid || '',
    auth_player_name: profile.name,
    auth_uuid: profile.id,
    auth_access_token: signedIn ? 'XLDF_TOKEN_FROM_STDIN' : '0',
    auth_session: signedIn ? 'XLDF_TOKEN_FROM_STDIN' : '0',
    user_properties: '{}',
    library_directory: locations.libraryRoot,
    classpath_separator: path.delimiter,
    user_type: profile.userType || 'msa',
    launcher_name: 'XLDF',
    launcher_version: locations.launcherVersion,
    version_name: metadata.id,
    version_type: metadata.type,
    game_directory: locations.game,
    assets_root: locations.assets,
    assets_index_name: metadata.assetIndex.id,
    natives_directory: locations.natives,
    classpath: signedIn ? locations.bootstrapPath + path.delimiter + locations.classpath : locations.classpath,
    resolution_width: String(config.width),
    resolution_height: String(config.height)
  };
  const legacyJvm = ['-Djava.library.path=${natives_directory}', '-Dminecraft.launcher.brand=${launcher_name}',
    '-Dminecraft.launcher.version=${launcher_version}', '-cp', '${classpath}'];
  const jvm = expandArguments(metadata.arguments?.jvm || legacyJvm, features, values, platform);
  const game = expandArguments(metadata.arguments?.game || metadata.minecraftArguments.split(' '), features, values, platform);
  if (metadata.minecraftArguments) {
    if (features.has_custom_resolution) game.push('--width', values.resolution_width, '--height', values.resolution_height);
  }
  if (config.fullscreen) game.push('--fullscreen');
  const main = signedIn ? ['com.xldf.launcher.TokenBootstrap', metadata.mainClass] : [metadata.mainClass];
  return [
    '-Xms512M', `-Xmx${config.ramMb}M`,
    `-Dlog4j.configurationFile=${locations.logConfig}`,
    ...jvm, ...main, ...game
  ];
}

function privateLogPath(runtimeRoot, config) {
  return path.join(runtimeRoot, 'logs', config.version, config.profileMode === 'microsoft' ? 'microsoft' : 'local', 'xldf-console.log');
}

async function readWorldVersion(file, signal) {
  const archive = await yauzl.openPromise(file, { strictFileNames: true });
  try {
    for await (const entry of archive.eachEntry()) {
      signal.throwIfAborted();
      if (entry.fileName !== 'version.json' || entry.uncompressedSize > 16_384) continue;
      const stream = await archive.openReadStreamPromise(entry);
      let text = '';
      for await (const chunk of stream.setEncoding('utf8')) text += chunk;
      const value = JSON.parse(text).world_version;
      if (Number.isSafeInteger(value) && value > 0) return value;
    }
  } finally {
    archive.close();
  }
}

async function prepareGame(config, profile, launcherVersion, report, signal, runtimeRoot) {
  const version = getVersion(config.version);
  if (!version) throw new Error('Choose an official Minecraft release from the list.');
  const cache = path.join(runtimeRoot, 'cache');
  const folder = versionFolder(config);
  const loader = selectedLoader(config);
  if (supportsMods(loader)) await createModsFolder(config, loader);
  if (loader === 'optifine') await createShaderpacksFolder(config);
  const game = loader === 'vanilla' ? await createGameFolder(config) : folder;
  const assets = path.join(cache, 'assets');
  const libraryRoot = path.join(cache, 'libraries');
  const versionDir = path.join(cache, 'versions', version.id);
  const groupProgress = (label, start, end) => (done, total, phase, missing) => {
    const checking = phase === 'checking';
    const title = checking ? 'Checking Minecraft Files' : 'Downloading Minecraft Files';
    const boundary = start + (end - start) * 0.35;
    let percent = checking ? start : boundary;
    if (total) percent += (checking ? boundary - start : end - boundary) * done / total;
    if (checking && done === total && !missing) percent = end;
    report(title, percent, `${label} · ${done} / ${total} files`);
  };

  report('Checking Minecraft Version', 3, version.id + ' · ' + loaderNames[loader]);
  const { bytes, metadata } = await versionProfile(version, cache, signal);
  await writeAtomic(path.join(folder, version.id + '.json'), bytes);
  if (loader !== 'vanilla') await writeAtomic(path.join(versionDir, version.id + '.json'), bytes);
  const java = await prepareJava(config, version.javaMajor, report, signal, path.join(runtimeRoot, 'java'));

  const { artifacts, natives } = planLibraries(metadata, libraryRoot, PLATFORM);
  const client = { ...metadata.downloads.client, file: path.join(versionDir, version.id + '.jar') };
  await downloadGroup([client, ...artifacts, ...natives], groupProgress('Game and libraries', 20, 53), signal);
  const worldVersion = version.url ? await readWorldVersion(client.file, signal).catch(() => undefined) : undefined;
  signal.throwIfAborted();
  let launchMetadata = metadata;
  let classFiles = artifacts.map(item => item.file);
  if (loader !== 'vanilla') {
    const installed = await installLoader(loader, version.id, cache, java, report, signal, config);
    const patchedLogging = new Map(artifacts.filter(item => item.sha256).map(item => [path.basename(path.dirname(path.dirname(item.file))), item.file]));
    classFiles = installed.libraries.filter(lib => !lib.isNative && !alternateNative(lib.name)).map(lib => {
      if (/^org\.apache\.logging\.log4j:log4j-(?:api|core|slf4j18-impl):2\.(?:8\.1|14\.1|17\.0)$/.test(lib.name)) {
        const patched = patchedLogging.get(lib.artifactId);
        if (patched) return patched;
      }
      return childPath(libraryRoot, lib.download.path);
    });
    for (const file of classFiles) {
      if (!await fileExists(file)) throw new Error(`The mod loader library ${path.basename(file)} is missing.`);
    }
    launchMetadata = { ...metadata, id: installed.id, mainClass: installed.mainClass, arguments: installed.arguments };
  }

  const assetIndex = metadata.assetIndex;
  const indexPath = childPath(assets, 'indexes/' + assetIndex.id + '.json');
  await download(assetIndex, indexPath, signal, () => report('Downloading Minecraft Files', 61, 'Asset index'));
  const index = JSON.parse(await fs.readFile(indexPath, 'utf8'));
  const objects = Object.values(index.objects).map(item => {
    if (!/^[a-f0-9]{40}$/.test(item.hash)) throw new Error('The Minecraft asset index is corrupt.');
    const address = item.hash.slice(0, 2) + '/' + item.hash;
    return {
      sha1: item.hash,
      size: item.size,
      url: 'https://resources.download.minecraft.net/' + address,
      file: path.join(assets, 'objects', address)
    };
  });
  await downloadGroup(objects, groupProgress('Textures, languages and sounds', 62, 95), signal);

  report('Preparing to Launch', 97);
  const nativeFolder = await fs.mkdtemp(path.join(cache, 'natives-'));
  const cleanup = () => fs.rm(nativeFolder, { recursive: true, force: true });
  try {
    for (const archive of natives) await unzipTo(archive.file, nativeFolder, signal, archive.excludes);
    const logConfig = path.join(cache, 'xldf-log4j2.xml');
    await writeAtomic(logConfig, await fs.readFile(path.join(__dirname, 'log4j2.xml')));
    const bootstrapPath = path.join(nativeFolder, 'bootstrap');
    if (profile.accessToken !== '0') {
      const file = path.join('com', 'xldf', 'launcher', 'TokenBootstrap.class');
      const bootstrap = await fs.readFile(path.join(__dirname, 'game-bootstrap', file));
      await writeAtomic(path.join(bootstrapPath, file), bootstrap);
    }
    const args = launchArguments(launchMetadata, config, profile, {
      game, assets, logConfig, launcherVersion, bootstrapPath, libraryRoot,
      natives: nativeFolder,
      classpath: [...new Set(classFiles), client.file].join(path.delimiter)
    });
    signal.throwIfAborted();
    if (process.platform === 'win32' && args.join(' ').length + java.length > 30000) {
      throw new Error('The Minecraft folder path is too long. Choose a shorter path in Settings.');
    }
    return { java, args, game, loader, cleanup, worldVersion, logFile: privateLogPath(runtimeRoot, config) };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

async function runGame(prepared, accessToken, onStarted, onLog, onStopped) {
  const token = accessToken === '0' ? '' : accessToken;
  if (token && !/^[!-~]{1,32768}$/.test(token)) throw new Error('The Minecraft login token is invalid.');
  await fs.mkdir(path.dirname(prepared.logFile), { recursive: true });
  const log = await fs.open(prepared.logFile, 'w', 0o600);
  const stream = log.createWriteStream();
  stream.on('error', error => onLog(`[XLDF] Could not write the log: ${error.message}\n`));
  try {
    const child = spawn(prepared.java, prepared.args, { cwd: prepared.game, windowsHide: true, stdio: [token ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
    const write = text => {
      if (!stream.destroyed) stream.write(text);
      onLog(text);
    };
    for (const pipe of [child.stdout, child.stderr]) {
      const redactor = redactStream(token, write);
      pipe.setEncoding('utf8');
      pipe.on('data', redactor.push);
      pipe.on('end', redactor.finish);
    }
    if (token) {
      child.stdin.on('error', () => {});
      child.stdin.end(token + '\n');
    }
    return await new Promise((resolve, reject) => {
      child.once('spawn', onStarted);
      child.once('error', reject);
      child.once('exit', () => { void onStopped?.(); });
      child.once('close', (code, signal) => resolve({ code, signal }));
    });
  } finally {
    if (!stream.destroyed) await new Promise(resolve => stream.end(resolve));
    await prepared.cleanup();
  }
}

module.exports = { allowed, planLibraries, launchArguments, privateLogPath, prepareGame, runGame };
