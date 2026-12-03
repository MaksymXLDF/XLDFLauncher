'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const os = require('node:os');
const { childPath, download, downloadGroup, unzipTo, writeAtomic } = require('./files.cjs');
const { getVersion, createGameFolder } = require('./versions.cjs');
const { prepareJava } = require('./java.cjs');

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
    if (/:natives-[^:]+-(?:x86|arm32|arm64|ppc64le|riscv64)$/.test(library.name)) continue;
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
    if (!item) throw new Error(`Відсутні системні бібліотеки для ${library.name}.`);
    natives.push({ ...item, file: childPath(libraryRoot, item.path), excludes: library.extract?.exclude || ['META-INF/'] });
  }
  return { artifacts, natives };
}

function expandArguments(argumentsList, features, values, platform) {
  return argumentsList.flatMap(entry => {
    if (typeof entry === 'string') return [entry];
    if (!allowed(entry.rules, features, platform)) return [];
    return Array.isArray(entry.value) ? entry.value : [entry.value];
  }).map(argument => argument.replace(/\$\{([^}]+)\}/g, (_match, key) => {
    if (!Object.hasOwn(values, key)) throw new Error(`Невідомий параметр запуску: ${key}.`);
    return values[key];
  }));
}

function launchArguments(metadata, config, profile, locations, platform = PLATFORM) {
  const features = {
    has_custom_resolution: config.customResolution && !config.fullscreen
  };
  const values = {
    clientid: profile.clientId || '',
    auth_xuid: profile.xuid || '',
    auth_player_name: profile.name,
    auth_uuid: profile.id,
    auth_access_token: profile.accessToken,
    user_type: profile.userType || 'msa',
    launcher_name: 'XLDF',
    launcher_version: locations.launcherVersion,
    version_name: metadata.id,
    version_type: metadata.type,
    game_directory: locations.game,
    assets_root: locations.assets,
    assets_index_name: metadata.assetIndex.id,
    natives_directory: locations.natives,
    classpath: locations.classpath,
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
  return [
    '-Xms512M', `-Xmx${config.ramMb}M`,
    `-Dlog4j.configurationFile=${locations.logConfig}`,
    ...jvm, metadata.mainClass, ...game
  ];
}

async function prepareGame(config, profile, launcherVersion, report, signal) {
  const version = getVersion(config.version);
  if (!version) throw new Error('Виберіть офіційний реліз Minecraft зі списку.');
  const cache = path.join(config.gameDir, 'launcher-cache');
  const game = await createGameFolder(config);
  const assets = path.join(cache, 'assets');
  const versionDir = path.join(config.gameDir, 'version', version.id);
  const groupProgress = (label, start, end) => (done, total, downloading) => {
    const title = downloading ? 'Завантаження файлів Minecraft' : 'Перевірка збережених файлів Minecraft';
    const percent = total ? start + (end - start) * done / total : end;
    report(title, percent, `${label} · ${done} / ${total} файлів`);
  };

  report('Перевірка версії Minecraft', 3, version.id + ' Vanilla');
  const bytes = await fs.readFile(path.join(__dirname, '..', 'version', version.id + '.json'));
  if (createHash('sha1').update(bytes).digest('hex') !== version.sha1) {
    throw new Error(`Профіль Minecraft ${version.id} пошкоджено. Перевстановіть XLDF Launcher.`);
  }
  const metadata = JSON.parse(bytes);
  await writeAtomic(path.join(versionDir, version.id + '.json'), bytes);
  const java = await prepareJava(config, version.javaMajor, report, signal);

  const { artifacts, natives } = planLibraries(metadata, path.join(cache, 'libraries'), PLATFORM);
  const client = { ...metadata.downloads.client, file: path.join(versionDir, version.id + '.jar') };
  await downloadGroup([client, ...artifacts, ...natives], groupProgress('Гра та бібліотеки', 20, 53), signal);

  const assetIndex = metadata.assetIndex;
  const indexPath = childPath(assets, 'indexes/' + assetIndex.id + '.json');
  await download(assetIndex, indexPath, signal, () => report('Завантаження файлів Minecraft', 53, 'Індекс ресурсів'));
  const index = JSON.parse(await fs.readFile(indexPath, 'utf8'));
  const objects = Object.values(index.objects).map(item => {
    if (!/^[a-f0-9]{40}$/.test(item.hash)) throw new Error('Індекс ресурсів Minecraft пошкоджено.');
    const address = item.hash.slice(0, 2) + '/' + item.hash;
    return {
      sha1: item.hash,
      size: item.size,
      url: 'https://resources.download.minecraft.net/' + address,
      file: path.join(assets, 'objects', address)
    };
  });
  await downloadGroup(objects, groupProgress('Текстури, мови й звуки', 54, 95), signal);

  report('Підготовка до запуску', 97);
  const nativeFolder = await fs.mkdtemp(path.join(cache, 'natives-'));
  const cleanup = () => fs.rm(nativeFolder, { recursive: true, force: true });
  try {
    for (const archive of natives) await unzipTo(archive.file, nativeFolder, signal, archive.excludes);
    const logConfig = path.join(cache, 'xldf-log4j2.xml');
    await writeAtomic(logConfig, await fs.readFile(path.join(__dirname, 'log4j2.xml')));
    const args = launchArguments(metadata, config, profile, {
      game, assets, logConfig, launcherVersion,
      natives: nativeFolder,
      classpath: [...artifacts.map(artifact => artifact.file), client.file].join(path.delimiter)
    });
    signal.throwIfAborted();
    if (process.platform === 'win32' && args.join(' ').length + java.length > 30000) {
      throw new Error('Шлях до папки Minecraft надто довгий. Виберіть коротшу папку в налаштуваннях.');
    }
    return { java, args, game, cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

async function runGame(prepared, accessToken, onStarted, onLog) {
  const logFile = path.join(prepared.game, 'xldf-console.log');
  const log = await fs.open(logFile, 'w', 0o600);
  const stream = log.createWriteStream();
  stream.on('error', error => onLog(`[XLDF] Помилка запису журналу: ${error.message}\n`));
  try {
    const child = spawn(prepared.java, prepared.args, { cwd: prepared.game, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    for (const pipe of [child.stdout, child.stderr]) {
      pipe.setEncoding('utf8');
      pipe.on('data', chunk => {
        const safe = accessToken.length > 8 ? chunk.replaceAll(accessToken, '[приховано]') : chunk;
        if (!stream.destroyed) stream.write(safe);
        onLog(safe);
      });
    }
    return await new Promise((resolve, reject) => {
      child.once('spawn', onStarted);
      child.once('error', reject);
      child.once('close', (code, signal) => resolve({ code, signal }));
    });
  } finally {
    if (!stream.destroyed) await new Promise(resolve => stream.end(resolve));
    await prepared.cleanup();
  }
}

module.exports = { allowed, planLibraries, launchArguments, prepareGame, runGame };
