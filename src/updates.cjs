'use strict';

function createUpdates(updater, canInstall, publish, openUpdater) {
  let pending;
  let installing = false;
  let task;
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  updater.allowPrerelease = false;
  updater.allowDowngrade = false;
  updater.logger = null;

  function tryInstall() {
    if (!pending || installing) return task;
    if (!canInstall()) {
      publish({ kind: 'waiting', text: `XLDF Launcher ${pending.version} will update after the current operation.` });
      return;
    }
    const release = pending;
    pending = undefined;
    installing = true;
    publish({ kind: 'installing', text: `Opening updater for XLDF Launcher ${release.version}…` });
    task = Promise.resolve().then(() => openUpdater(release)).catch(() => {
      installing = false;
      publish({ kind: 'error', text: 'Could not open the updater. The launcher is still available.' });
    });
    return task;
  }

  updater.on('checking-for-update', () => publish({ kind: 'checking', text: 'Checking for launcher updates…' }));
  updater.on('update-not-available', () => publish({ kind: 'current', text: 'XLDF Launcher is up to date.' }));
  updater.on('error', () => {}); // checkForUpdates also rejects on this event.

  async function check() {
    try {
      const result = await updater.checkForUpdates();
      if (!result?.isUpdateAvailable) return;
      pending = result.updateInfo;
      await tryInstall();
    } catch {
      publish({ kind: 'error', text: 'Could not check for launcher updates. Try again on the next launch.' });
    }
  }

  return { check, tryInstall, get installing() { return installing; } };
}

module.exports = { createUpdates };
