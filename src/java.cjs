'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { fileExists, download, unzipTo } = require('./files.cjs');
const runtimes = require('../java/windows-x64.json');

const exec = promisify(execFile);
const javaMajors = Object.keys(runtimes);

function javaMajor(output) {
  const parts = /(?:openjdk|java) version "(?:1\.)?(\d+)/i.exec(output);
  return parts ? Number(parts[1]) : undefined;
}

async function checkCustomJava(executable, required, signal) {
  const result = await exec(executable, ['-version'], { timeout: 10000, signal, windowsHide: true })
    .catch(error => {
      signal.throwIfAborted();
      throw new Error(`Помилка запуску Java (${error.code || 'невідома причина'}). Виберіть робочий java.exe або автоматичну Java.`);
    });
  const version = result.stderr + result.stdout;
  if (javaMajor(version) !== required || (process.platform === 'win32' && !/64-Bit/.test(version))) {
    throw new Error(`Виберіть 64-бітну Java ${required} або ввімкніть автоматичне завантаження.`);
  }
}

async function prepareJava(config, required, report, signal) {
  const custom = config.javaPaths?.[required];
  if (custom) {
    await checkCustomJava(custom, required, signal);
    return custom;
  }

  if (process.platform !== 'win32') {
    throw new Error(`Для локальної розробки поза Windows вкажіть шлях до Java ${required}.`);
  }
  const archive = runtimes[required];
  if (!archive) throw new Error(`Немає автоматичної Java ${required} для Windows x64.`);
  const root = path.join(config.gameDir, 'java');
  const runtime = path.join(root, String(required));
  const executable = path.join(runtime, 'bin', 'java.exe');
  if (await fileExists(executable)) return executable;

  const zip = path.join(root, `temurin-${required}-${archive.sha256.slice(0, 10)}.zip`);
  report(`Завантаження Java ${required}`, 7, 'Eclipse Temurin · Windows x64');
  await download({ ...archive, timeoutMs: 900_000 }, zip, signal);
  report(`Встановлення Java ${required}`, 15);
  const temporary = await fs.mkdtemp(path.join(root, 'temurin-tmp-'));
  try {
    await unzipTo(zip, temporary, signal);
    const folders = await fs.readdir(temporary, { withFileTypes: true });
    let extracted;
    for (const folder of folders) {
      const home = path.join(temporary, folder.name);
      if (folder.isDirectory() && await fileExists(path.join(home, 'bin', 'java.exe'))) {
        extracted = home;
        break;
      }
    }
    if (!extracted) throw new Error(`В архіві Java ${required} відсутній java.exe.`);
    signal.throwIfAborted();
    try {
      await fs.rename(extracted, runtime);
    } catch (error) {
      if (!await fileExists(executable)) throw error;
    }
  } finally {
    await fs.rm(temporary, { recursive: true, force: true });
  }
  await fs.rm(zip, { force: true });
  return executable;
}

module.exports = { javaMajor, javaMajors, prepareJava };
