'use strict';

const { Arch, Platform, build } = require('electron-builder');
const { configureBuild } = require('./configure-build.cjs');

async function buildWindows() {
  const { githubRepository } = configureBuild();
  const publish = githubRepository ? [{
    provider: 'github',
    owner: githubRepository.split('/')[0],
    repo: githubRepository.split('/')[1],
    releaseType: 'release'
  }] : null;
  await build({
    targets: Platform.WINDOWS.createTarget(['nsis'], Arch.x64),
    publish: 'never',
    config: {
      publish,
      win: { signExecutable: false }
    }
  });
}

buildWindows().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
