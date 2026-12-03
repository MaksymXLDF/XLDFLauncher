'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { childPath, download, downloadGroup, jsonRequest, fileExists, unzipTo, writeAtomic } = require('./files.cjs');

const VERSION = '1.16.5';
const META = {
  url: 'https://piston-meta.mojang.com/v1/packages/fba9f7833e858a1257d810d21a3a9e3c967f9077/1.16.5.json',
  sha1: 'fba9f7833e858a1257d810d21a3a9e3c967f9077'
};
const LOG4J = {
  api: 'f1810a4704ccce019d02bba029dc02a4f2ac0c997f647b465e7d409c1927f822',
  core: '2ec8c3bf5a6d7c89be8620116a2fc973f7dda1ad0261ad393c4d4726edfd3dcb'
};
const exec = promisify(execFile);
const PLATFORM = { win32: 'windows', darwin: 'osx', linux: 'linux' }[process.platform];

function allowed(rules, features = {}, platform = PLATFORM) {
  if (!rules) return true;
  let result = false;
  for (const rule of rules) {
    if (rule.os?.name && rule.os.name !== platform) continue;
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
    let artifact = library.downloads.artifact;
    const part = /^org\.apache\.logging\.log4j:log4j-(api|core):2\.8\.1$/.exec(library.name)?.[1];
    if (part) {
      const relative = `org/apache/logging/log4j/log4j-${part}/2.26.1/log4j-${part}-2.26.1.jar`;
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
    is_demo_user: profile.demo,
    has_custom_resolution: config.customResolution && !config.fullscreen
  };
  const values = {
    auth_player_name: profile.name,
    auth_uuid: profile.id,
    auth_access_token: profile.accessToken,
    user_type: 'msa',
    launcher_name: 'XLDF',
    launcher_version: locations.launcherVersion,
    version_name: VERSION,
    version_type: metadata.type,
    game_directory: locations.game,
    assets_root: locations.assets,
    assets_index_name: metadata.assetIndex.id,
    natives_directory: locations.natives,
    classpath: locations.classpath,
    resolution_width: String(config.width),
    resolution_height: String(config.height)
  };
  const jvm = expandArguments(metadata.arguments.jvm, features, values, platform);
  const game = expandArguments(metadata.arguments.game, features, values, platform);
  if (config.fullscreen) game.push('--fullscreen');
  return [
    '-Xms512M', `-Xmx${config.ramMb}M`,
    `-Dlog4j.configurationFile=${locations.logConfig}`,
    ...jvm, metadata.mainClass, ...game
  ];
}

async function prepareJava(config, cache, report, signal) {
  if (config.javaPath) {
    const result = await exec(config.javaPath, ['-version'], { timeout: 10000, signal, windowsHide: true })
      .catch(error => {
        signal.throwIfAborted();
        throw new Error(`Помилка запуску Java (${error.code || 'невідома причина'}). Вкажіть робочий java.exe або виберіть автоматичну Java.`);
      });
    const version = result.stderr + result.stdout;
    if (!/version "1\.8\./.test(version) || (process.platform === 'win32' && !/64-Bit/.test(version))) {
      throw new Error('Для Minecraft 1.16.5 виберіть 64-бітну Java 8 або скористайтеся автоматичним завантаженням.');
    }
    return config.javaPath;
  }

  if (process.platform !== 'win32') throw new Error('Для локальної розробки поза Windows вкажіть шлях до Java 8.');
  const runtime = path.join(cache, 'java8-windows-x64');
  const executable = path.join(runtime, 'bin', 'java.exe');
  if (await fileExists(executable)) return executable;
  const url = 'https://api.adoptium.net/v3/assets/feature_releases/8/ga?architecture=x64&heap_size=normal&image_type=jre&jvm_impl=hotspot&os=windows&project=jdk&vendor=eclipse&page_size=1';
  report('Завантаження Java 8', 7, 'Temurin · Windows x64');
  const releases = await jsonRequest(url, { signal });
  const archive = releases[0]?.binaries[0]?.package;
  if (!archive?.link?.startsWith('https://github.com/adoptium/temurin8-binaries/') || !/^[a-f0-9]{64}$/.test(archive.checksum)) {
    throw new Error('Temurin не повернув архів Java 8. Спробуйте ще раз або вкажіть Java 8 вручну.');
  }
  const zip = path.join(cache, 'java8-' + archive.checksum + '.zip');
  await download({ url: archive.link, sha256: archive.checksum, size: archive.size }, zip, signal);
  report('Встановлення Java 8', 15);
  const temporary = await fs.mkdtemp(path.join(cache, 'java8-tmp-'));
  try {
    await unzipTo(zip, temporary, signal);
    const folders = await fs.readdir(temporary, { withFileTypes: true });
    const jarHome = folders.find(item => item.isDirectory());
    if (!jarHome) throw new Error('Архів Java 8 має невідому структуру.');
    const extracted = path.join(temporary, jarHome.name);
    if (!await fileExists(path.join(extracted, 'bin', 'java.exe'))) throw new Error('В архіві Java 8 відсутній java.exe.');
    signal.throwIfAborted();
    await fs.rename(extracted, runtime);
  } finally {
    await fs.rm(temporary, { recursive: true, force: true });
  }
  await fs.rm(zip, { force: true });
  return executable;
}

async function prepareGame(config, profile, launcherVersion, report, signal) {
  const cache = path.join(config.gameDir, 'launcher-cache');
  const game = path.join(config.gameDir, profile.demo ? 'demo' : 'game');
  const assets = path.join(cache, 'assets');
  const metadataPath = path.join(cache, 'versions', VERSION + '.json');
  await fs.mkdir(game, { recursive: true });

  report('Перевірка версії Minecraft', 3, VERSION + ' Vanilla');
  await download(META, metadataPath, signal);
  const metadata = JSON.parse(await fs.readFile(metadataPath, 'utf8'));
  const java = await prepareJava(config, cache, report, signal);

  const { artifacts, natives } = planLibraries(metadata, path.join(cache, 'libraries'), PLATFORM);
  const client = { ...metadata.downloads.client, file: path.join(cache, 'versions', VERSION + '.jar') };
  await downloadGroup([client, ...artifacts, ...natives], (done, total) => {
    report('Перевірка гри та бібліотек', 20 + 33 * done / total, `${done} / ${total} файлів`);
  }, signal);

  const assetIndex = metadata.assetIndex;
  const indexPath = childPath(assets, 'indexes/' + assetIndex.id + '.json');
  await download(assetIndex, indexPath, signal);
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
  await downloadGroup(objects, (done, total) => {
    report('Перевірка текстур, мов і звуків', 54 + 41 * done / total, `${done} / ${total} файлів`);
  }, signal);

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

module.exports = { VERSION, allowed, planLibraries, launchArguments, prepareGame, runGame };
