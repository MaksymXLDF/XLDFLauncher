'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { readJson, writeAtomic } = require('./files.cjs');

const SESSION_ID = /^[a-f0-9]{32}$/;
const VERSION = /^\d+\.\d+\.\d+$/;
const RUNTIME_FILE = /^(?:chrome_100_percent\.pak|chrome_200_percent\.pak|resources\.pak|icudtl\.dat|snapshot_blob\.bin|v8_context_snapshot\.bin|libEGL\.dll|libGLESv2\.dll|d3dcompiler_47\.dll|ffmpeg\.dll|vk_swiftshader\.dll|vk_swiftshader_icd\.json|vulkan-1\.dll|dxcompiler\.dll|dxil\.dll)$/i;

function updateArgument(name) {
  const prefix = '--xldf-' + name + '=';
  const value = process.argv.find(argument => argument.startsWith(prefix))?.slice(prefix.length);
  return SESSION_ID.test(value || '') ? value : undefined;
}

function sessionDirectory(app, id) {
  if (!SESSION_ID.test(id)) throw new Error('Invalid update session.');
  return path.join(app.getPath('temp'), 'XLDF-Update-' + id);
}

function activeFile(data) {
  return path.join(data, 'update-in-progress.json');
}

function processExists(pid) {
  if (!Number.isSafeInteger(pid) || pid < 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

async function activeUpdate(data) {
  const active = await readJson(activeFile(data), null).catch(() => null);
  return active && SESSION_ID.test(active.id) && VERSION.test(active.version) && processExists(active.pid) ? active : null;
}

async function clearActiveUpdate(data, id) {
  const file = activeFile(data);
  const marker = await readJson(file, null).catch(() => null);
  if (marker?.id === id) await fs.rm(file, { force: true });
}

async function waitUntil(predicate, timeout, message) {
  const dates = Date.now() + timeout;
  do {
    if (await predicate()) return;
    await delay(150);
  } while (Date.now() < dates);
  throw new Error(message);
}

function startedProcess(executable, args, options = {}) {
  const child = spawn(executable, args, { windowsHide: true, stdio: 'ignore', ...options });
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('spawn', () => resolve(child));
  });
}

function runtimeFilesystem() {
  // The packaged app.asar must stay a file when staging or removing the updater.
  return process.versions.electron ? require('original-fs').promises : fs;
}

async function copyUpdaterRuntime(original, resources, runtime) {
  const disk = runtimeFilesystem();
  const installed = path.dirname(original);
  const werName = path.parse(original).name + '_wer.dll';
  const files = await disk.readdir(installed);
  const wer = files.find(name => name.toLowerCase() === werName.toLowerCase());

  const workerExe = path.join(runtime, 'XLDF-Updater.exe');
  await disk.copyFile(original, workerExe);
  if (wer) await disk.copyFile(path.join(installed, wer), path.join(runtime, 'XLDF-Updater_wer.dll'));
  await disk.cp(path.join(installed, 'locales'), path.join(runtime, 'locales'), { recursive: true });
  await disk.cp(resources, path.join(runtime, 'resources'), { recursive: true });
  for (const name of files.filter(name => RUNTIME_FILE.test(name))) {
    await disk.copyFile(path.join(installed, name), path.join(runtime, name));
  }
  return workerExe;
}

async function startUpdateSession(app, release, locale) {
  const id = randomBytes(16).toString('hex');
  const directory = sessionDirectory(app, id);
  const runtime = path.join(directory, 'runtime');
  const original = app.getPath('exe');
  const data = app.getPath('userData');
  let child;
  let phase = 'Preparing the temporary updater folder';
  let failure;
  try {
    await fs.mkdir(directory, { mode: 0o700 });
    await fs.mkdir(runtime);
    await fs.mkdir(path.join(directory, 'profile'));
    phase = 'Copying the updater runtime';
    const workerExe = await copyUpdaterRuntime(original, process.resourcesPath, runtime);
    phase = 'Saving the update request';
    await writeAtomic(path.join(directory, 'job.json'), JSON.stringify({
      id, original, data, parent: process.pid, locale,
      release: { version: release.version, files: release.files, xldfSignature: release.xldfSignature }
    }));
    phase = 'Starting XLDF-Updater.exe';
    child = await startedProcess(workerExe, ['--xldf-update-worker=' + id], { detached: true, cwd: runtime, windowsHide: false });
    child.once('exit', (code, signal) => { failure = `Updater exited with code ${code ?? signal ?? 'unknown'}.`; });
    phase = 'Waiting for the updater window';
    await waitUntil(async () => {
      const startupError = await readJson(path.join(directory, 'worker-error.json'), null);
      if (startupError?.message) throw new Error(startupError.message);
      if (failure || !processExists(child.pid)) throw new Error(failure || 'The updater process stopped.');
      const ready = await readJson(path.join(directory, 'worker-ready.json'), null);
      return ready?.pid === child.pid;
    }, 60_000, 'The updater did not report its window ready within 60 seconds.');
    phase = 'Saving the active update state';
    await writeAtomic(activeFile(data), JSON.stringify({ id, pid: child.pid, version: release.version }));
    child.unref();
  } catch (error) {
    child?.kill();
    await runtimeFilesystem().rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
    throw new Error(`${phase}: ${error.message}`, { cause: error });
  }
}

async function announceUpdatedLauncher(app, id) {
  if (!id) return;
  const data = app.getPath('userData');
  const active = await activeUpdate(data);
  if (active?.id !== id || active.version !== app.getVersion()) return;
  const directory = sessionDirectory(app, id);
  await writeAtomic(path.join(directory, 'launcher-ready.json'), JSON.stringify({ version: app.getVersion() }));
  await cleanUpdateSession(app, id, active.pid);
}

async function cleanUpdateSession(app, id, pid) {
  const directory = sessionDirectory(app, id);
  const job = await readJson(path.join(directory, 'job.json'), null);
  if (job?.original !== app.getPath('exe')) return;
  const worker = pid || (await readJson(path.join(directory, 'worker-ready.json'), null))?.pid;
  await waitUntil(() => !processExists(worker), 25_000, 'The updater is still running.');
  await runtimeFilesystem().rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  await clearActiveUpdate(app.getPath('userData'), id);
}

module.exports = { copyUpdaterRuntime, startUpdateSession, announceUpdatedLauncher, cleanUpdateSession, activeUpdate, clearActiveUpdate, processExists,
  sessionDirectory, startedProcess, updateArgument, waitUntil };
