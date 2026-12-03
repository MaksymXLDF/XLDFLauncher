'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { fileExists, readJson, writeAtomic, download, unzipTo } = require('./files.cjs');
const { runtimeDigest, verifiedRuntime } = require('./runtime-integrity.cjs');
const runtimes = require('../java/windows-x64.json');

const exec = promisify(execFile);
const javaMajors = Object.keys(runtimes);

function javaMajor(output) {
  const parts = /(?:openjdk|java) version "(?:1\.)?(\d+)/i.exec(output);
  return parts ? Number(parts[1]) : undefined;
}

async function checkCustomJava(executable, required, signal) {
  const expected = process.platform === 'win32' ? 'java.exe' : 'java';
  if (path.basename(executable).toLowerCase() !== expected) throw new Error(`Choose ${expected} from your Java installation.`);
  const result = await exec(executable, ['-version'], { timeout: 10000, signal, windowsHide: true })
    .catch(error => {
      signal.throwIfAborted();
      throw new Error(`Could not start Java (${error.code || 'unknown reason'}). Choose a working java.exe or use automatic Java.`);
    });
  const version = result.stderr + result.stdout;
  if (javaMajor(version) !== required || (process.platform === 'win32' && !/64-Bit/.test(version))) {
    throw new Error(`Choose 64-bit Java ${required} or use automatic Java.`);
  }
}

async function prepareJava(config, required, report, signal, root) {
  const custom = config.javaPaths?.[required];
  if (custom) {
    await checkCustomJava(custom, required, signal);
    return custom;
  }

  if (process.platform !== 'win32') {
    throw new Error(`For development outside Windows, set the path to Java ${required}.`);
  }
  const archive = runtimes[required];
  if (!archive) throw new Error(`Java ${required} is unavailable for automatic download on Windows x64.`);
  await fs.mkdir(root, { recursive: true });
  if (!(await fs.lstat(root)).isDirectory()) throw new Error('The managed Java folder is invalid.');
  const runtime = path.join(root, String(required));
  const executable = path.join(runtime, 'bin', 'java.exe');
  const recordPath = path.join(root, `${required}-integrity.json`);
  const record = await readJson(recordPath, null).catch(error => {
    if (error instanceof SyntaxError) return null;
    throw error;
  });
  if (await fileExists(executable)) {
    report(`Checking Java ${required}`, 7);
    if (await verifiedRuntime(runtime, record, archive.sha256, signal)) return executable;
  }

  const zip = path.join(root, `temurin-${required}-${archive.sha256.slice(0, 10)}.zip`);
  report(`Downloading Java ${required}`, 7, 'Eclipse Temurin · Windows x64');
  await download({ ...archive, timeoutMs: 900_000 }, zip, signal);
  report(`Installing Java ${required}`, 15);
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
    if (!extracted) throw new Error(`The Java ${required} archive is missing java.exe.`);
    const treeSha256 = await runtimeDigest(extracted, signal);
    signal.throwIfAborted();
    await fs.rm(runtime, { recursive: true, force: true });
    await fs.rename(extracted, runtime);
    await writeAtomic(recordPath, JSON.stringify({ archiveSha256: archive.sha256, treeSha256 }));
  } finally {
    await fs.rm(temporary, { recursive: true, force: true });
  }
  await fs.rm(zip, { force: true });
  return executable;
}

module.exports = { javaMajor, javaMajors, prepareJava };
