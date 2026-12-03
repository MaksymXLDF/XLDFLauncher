'use strict';

function createUpdates(updater, canInstall, publish) {
  let readyVersion;
  let installing = false;
  let timer;
  let downloading = false;
  let failed = false;

  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = false;
  updater.allowPrerelease = false;
  updater.allowDowngrade = false;
  updater.logger = null;

  function failure() {
    if (failed) return;
    failed = true;
    const stage = installing ? 'install' : downloading ? 'download' : 'check';
    clearTimeout(timer);
    timer = undefined;
    readyVersion = undefined;
    installing = false;
    publish({ kind: 'error', text: `Could not ${stage === 'check' ? 'check for' : stage} launcher updates. Try again on the next launch.` });
  }

  function tryInstall() {
    if (!readyVersion || installing || timer) return;
    if (!canInstall()) {
      publish({ kind: 'waiting', text: `XLDF Launcher ${readyVersion} will install when the current operation finishes.` });
      return;
    }
    publish({ kind: 'ready', text: `XLDF Launcher ${readyVersion} is ready. Restarting in a moment…` });
    timer = setTimeout(() => {
      timer = undefined;
      if (!canInstall()) {
        tryInstall();
        return;
      }
      installing = true;
      publish({ kind: 'installing', text: `Installing XLDF Launcher ${readyVersion}…` });
      try {
        updater.quitAndInstall(true, true);
      } catch {
        failure();
      }
    }, 1700);
  }

  updater.on('checking-for-update', () => publish({ kind: 'checking', text: 'Checking for launcher updates…' }));
  updater.on('update-not-available', () => publish({ kind: 'current', text: 'XLDF Launcher is up to date.' }));
  updater.on('update-available', info => {
    downloading = true;
    publish({ kind: 'downloading', text: `Downloading XLDF Launcher ${info.version}…`, percent: 0 });
  });
  updater.on('download-progress', progress => {
    const percent = Math.min(100, Math.max(0, Math.round(progress.percent)));
    publish({ kind: 'downloading', text: 'Downloading launcher update…', percent });
  });
  updater.on('update-downloaded', info => {
    downloading = false;
    readyVersion = info.version;
    tryInstall();
  });
  updater.on('error', failure);

  async function check() {
    failed = false;
    try {
      const result = await updater.checkForUpdates();
      await result?.downloadPromise;
    } catch {
      failure();
    }
  }

  return { check, tryInstall, get installing() { return installing; } };
}

module.exports = { createUpdates };
