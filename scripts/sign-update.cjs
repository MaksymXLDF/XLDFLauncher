'use strict';

const { createHash, createPublicKey } = require('node:crypto');
const { createReadStream } = require('node:fs');
const fs = require('node:fs/promises');
const path = require('node:path');
const { updateKey, signUpdate, MAX_INSTALLER_BYTES } = require('../src/update-trust.cjs');

async function signRelease() {
  const folder = process.argv[2];
  const tag = process.argv[3];
  const version = require('../package.json').version;
  const repository = process.env.XLDF_GITHUB_REPOSITORY || process.env.GITHUB_REPOSITORY;
  const publicValue = (process.env.XLDF_UPDATE_PUBLIC_KEY || '').trim();
  const privateValue = (process.env.XLDF_UPDATE_PRIVATE_KEY || '').trim();

  if (!folder || tag !== `v${version}`) throw new Error('The release tag must match package.json.');
  if (!publicValue || !privateValue) {
    throw new Error('Set XLDF_UPDATE_PUBLIC_KEY as a GitHub Actions variable and XLDF_UPDATE_PRIVATE_KEY as a secret. Run npm run update:keys to generate them.');
  }
  const privateKey = updateKey(privateValue, true);
  const publicKey = updateKey(publicValue);
  if (!createPublicKey(privateKey).equals(publicKey)) throw new Error('The release signing keys do not match.');

  const url = `XLDF-Launcher-Setup-${version}-x64.exe`;
  const installer = path.join(folder, url);
  const stat = await fs.stat(installer);
  if (!stat.isFile() || stat.size < 1_048_576 || stat.size > MAX_INSTALLER_BYTES) {
    throw new Error('The release installer has an invalid size.');
  }
  const sha512 = createHash('sha512');
  const sha256 = createHash('sha256');
  for await (const chunk of createReadStream(installer)) {
    sha512.update(chunk);
    sha256.update(chunk);
  }
  const digest = sha512.digest('base64');
  const info = { version, files: [{ url, sha512: digest, size: stat.size }] };
  const xldfSignature = signUpdate(repository, info, privateKey);
  const manifest = { ...info, path: url, sha512: digest, releaseDate: new Date().toISOString(), xldfSignature };
  await fs.writeFile(path.join(folder, 'latest.yml'), JSON.stringify(manifest, null, 2) + '\n');
  await fs.writeFile(path.join(folder, 'SHA256.txt'), `${sha256.digest('hex')}  ${url}\n`);
  console.log('Signed update manifest for', tag);
}

signRelease().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
