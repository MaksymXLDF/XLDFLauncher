'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { validClientId } = require('../src/account.cjs');
const { updateKey } = require('../src/update-trust.cjs');
const { PROJECT_ORIGIN, onlineOrigin } = require('../src/online.cjs');

function configureBuild(env = process.env) {
  const clientId = (env.XLDF_MSA_CLIENT_ID || '').trim();
  const updatePublicKey = (env.XLDF_UPDATE_PUBLIC_KEY || '').trim();
  if (updatePublicKey) updateKey(updatePublicKey);
  const githubRepository = (env.XLDF_GITHUB_REPOSITORY || env.GITHUB_REPOSITORY || '').trim();

  if (clientId && !validClientId(clientId)) throw new Error('XLDF_MSA_CLIENT_ID must be a Microsoft application ID.');
  if (githubRepository && !/^[a-z\d][a-z\d-]{0,38}\/[a-z\d_.-]{1,100}$/i.test(githubRepository)) {
    throw new Error('The GitHub repository must use owner/repository format.');
  }
  if (env.GITHUB_REF_TYPE === 'tag') {
    const expected = 'v' + require('../package.json').version;
    if (env.GITHUB_REF_NAME !== expected) throw new Error(`The release tag must match the package version: ${expected}.`);
  }

  const onlineUrl = onlineOrigin(env.XLDF_ONLINE_URL);
  if (env.XLDF_ONLINE_URL?.trim() && !onlineUrl) throw new Error('XLDF_ONLINE_URL must be an HTTPS workers.dev origin.');

  const defaultOnline = githubRepository.toLowerCase() === 'maksymxldf/xldflauncher' ? PROJECT_ORIGIN : '';
  const config = { clientId, githubRepository, updatePublicKey, onlineUrl: onlineUrl || defaultOnline };
  fs.writeFileSync(path.join(__dirname, '..', 'src', 'build-config.json'), JSON.stringify(config));
  return config;
}

if (require.main === module) configureBuild();
module.exports = { configureBuild };
