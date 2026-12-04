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

module.exports = { configureSignedUpdates };
