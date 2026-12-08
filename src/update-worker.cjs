'use strict';

const path = require('node:path');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { readJson, writeAtomic, download } = require('./files.cjs');
const { updateKey, verifyUpdate } = require('./update-trust.cjs');
const { appendUpdateLog } = require('./update-log.cjs');
const { createUpdateWindow } = require('./update-window.cjs');
const { clearActiveUpdate, processExists, sessionDirectory, startedProcess, waitUntil } = require('./update-session.cjs');

function isNewer(version, current) {
  const base = current.split('.').map(Number);
  const other = version.split('.').map(Number);
  const index = other.findIndex((part, i) => part !== base[i]);
  return index >= 0 && other[index] > base[index];
}

function runInstaller(file, destination) {
  return new Promise((resolve, reject) => {
    // NSIS requires the final /D argument to be unquoted, even with spaces in the path.
    const installer = spawn(file, ['--updated', '/S', '/D=' + destination], {
      argv0: '"' + file + '"', windowsVerbatimArguments: true, windowsHide: true, stdio: 'ignore'
    });
    installer.once('error', reject);
    installer.once('close', code => {
      if (code !== 0) reject(new Error(`The update installer exited with code ${code ?? 'unknown'}.`));
      else resolve();
    });
  });
}

async function applyUpdate(job, config, current, directory, advance, operations = {}) {
  const { transfer = download, install = runInstaller, start = startedProcess, wait = waitUntil } = operations;
  const release = verifyUpdate(config.githubRepository, job.release, updateKey(config.updatePublicKey));
  if (!isNewer(release.version, current)) throw new Error('The update is not newer than the installed launcher.');
  const installer = release.files[0];
  const file = path.join(directory, installer.url);
  const url = `https://github.com/${config.githubRepository}/releases/download/v${release.version}/${installer.url}`;

  advance(`Downloading XLDF Launcher ${release.version}…`, 0);
  await transfer({
    url, size: installer.size, sha512: installer.sha512, timeoutMs: 600_000,
    onBytes(received, total) {
      advance(`Downloading XLDF Launcher ${release.version}…`, Math.round(90 * received / total));
    }
  }, file, AbortSignal.timeout(1_850_000));

  advance(`Installing XLDF Launcher ${release.version}…`, 90);
  await install(file, path.dirname(job.original));
  advance('Starting the updated launcher…', 98);
  const launched = await start(job.original, ['--xldf-update-ready=' + job.id], {
    cwd: path.dirname(job.original), detached: true, windowsHide: false
  });
  launched.unref();
  const readyMarker = path.join(directory, 'launcher-ready.json');
  await wait(async () => (await readJson(readyMarker, null))?.version === release.version, 40_000,
    'The new launcher did not report that it started.');
  advance(`XLDF Launcher ${release.version} is ready.`, 100);
}

async function runUpdateWorker(app, id) {
  const { ipcMain, net } = require('electron');
  const directory = sessionDirectory(app, id);
  const profile = path.join(directory, 'profile');
  app.setPath('userData', profile);
  app.setPath('sessionData', profile);
  app.disableHardwareAcceleration();
  app.setAppUserModelId('com.xldf.launcher.updater');
  await app.whenReady();
  globalThis.fetch = net.fetch.bind(net);
  const job = await readJson(path.join(directory, 'job.json'), null);
  if (!job || job.id !== id || typeof job.original !== 'string' || !path.isAbsolute(job.original)
    || path.basename(job.original).toLowerCase() !== 'xldf launcher.exe'
    || typeof job.data !== 'string' || !path.isAbsolute(job.data) || !Number.isSafeInteger(job.parent)) {
    throw new Error('The update request could not be verified.');
  }

  const { window, show, advance, accepts } = createUpdateWindow(job.locale);
  let recovery = false;
  ipcMain.handle('xldf:open-previous-launcher', async event => {
    if (!recovery || !accepts(event)) return;
    const child = await startedProcess(job.original, ['--xldf-update-recovery=' + id], {
      cwd: path.dirname(job.original), detached: true, windowsHide: false
    });
    child.unref();
    app.exit(0);
  });
  window.once('closed', () => {
    void clearActiveUpdate(job.data, id).finally(() => app.exit(0));
  });

  await show();
  advance('Waiting for the launcher to close…');
  await writeAtomic(path.join(directory, 'worker-ready.json'), JSON.stringify({ pid: process.pid }));
  try {
    await waitUntil(() => !processExists(job.parent), 35_000, 'Close the main launcher before updating.');
    const build = await readJson(path.join(__dirname, 'build-config.json'), {});
    await applyUpdate(job, build, app.getVersion(), directory, advance);
    await delay(450);
    await clearActiveUpdate(job.data, id);
    app.exit(0);
  } catch (error) {
    await appendUpdateLog(job.data, `Separate updater: ${error.message}`);
    recovery = true;
    window.setClosable(true);
    advance(error.message || 'The launcher update could not finish.', undefined, true);
  }
}

module.exports = { runUpdateWorker, applyUpdate, isNewer };
