'use strict';

const { updateKey, verifyUpdate } = require('./update-trust.cjs');

function configureSignedUpdates(updater, repository, encodedKey) {
  const { GitHubProvider } = require('electron-updater/out/providers/GitHubProvider');
  const publicKey = updateKey(encodedKey);
  const [owner, repo] = repository.split('/');

  class SignedGitHubProvider extends GitHubProvider {
    async getLatestVersion() {
      const info = await super.getLatestVersion();
      const verified = verifyUpdate(repository, info, publicKey);
      return { ...verified, tag: 'v' + verified.version, xldfSignature: info.xldfSignature };
    }
  }

  updater.disableWebInstaller = true;
  updater.disableDifferentialDownload = true;
  updater.setFeedURL({ provider: 'custom', updateProvider: SignedGitHubProvider, owner, repo });
}

async function checkStartupRelease(repository, encodedKey, currentVersion, signal) {
  const { jsonRequest } = require('./files.cjs');
  const { isNewer } = require('./update-worker.cjs');
  const { load } = require('js-yaml');
  if (!/^[a-z\d][a-z\d-]{0,38}\/[a-z\d][a-z\d_.-]{0,100}$/i.test(repository)) throw new Error('Invalid update repository.');
  const release = await jsonRequest('https://api.github.com/repos/' + repository + '/releases/latest', {
    headers: { 'User-Agent': 'XLDF Launcher' }, redirect: 'error', signal
  });
  const tag = release.tag_name;
  if (!/^v\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(tag || '')) throw new Error('Invalid update version.');
  const version = tag.slice(1);
  if (!isNewer(version, currentVersion)) return { isUpdateAvailable: false };
  const response = await fetch('https://github.com/' + repository + '/releases/download/' + tag + '/latest.yml', { signal });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('Could not download the update manifest.');
  }
  const parsed = load(await response.text());
  const verified = verifyUpdate(repository, parsed, updateKey(encodedKey));
  if (verified.version !== version) throw new Error('The update manifest does not match its release.');
  return { isUpdateAvailable: true, updateInfo: { ...verified, tag, xldfSignature: parsed.xldfSignature } };
}

module.exports = { configureSignedUpdates, checkStartupRelease };
