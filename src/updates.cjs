'use strict';

function createUpdates(updater, canInstall, publish, openUpdater) {
  let pending;
  let checking;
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
      publish({ kind: 'error', text: 'Could not start the update. See the update log in Settings.' });
    });
    return task;
  }

  updater.on('error', () => {}); // checkForUpdates also rejects on this event.

  function check(lookup = () => updater.checkForUpdates()) {
    if (checking) return checking;
    if (pending || installing) return tryInstall();
    checking = Promise.resolve().then(async () => {
      publish({ kind: 'checking', text: 'Checking for launcher updates…' });
      try {
        const result = await lookup();
        if (!result) throw new Error('Update check unavailable');
        if (!result.isUpdateAvailable) {
          publish({ kind: 'current', text: 'XLDF Launcher is up to date.' });
          return;
        }
        pending = result.updateInfo;
        await tryInstall();
      } catch {
        publish({ kind: 'error', text: 'Could not check for launcher updates. Try again.' });
      }
    }).finally(() => { checking = undefined; });
    return checking;
  }

  return { check, tryInstall, get installing() { return installing; } };
}

module.exports = { createUpdates };
