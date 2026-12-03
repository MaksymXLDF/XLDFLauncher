'use strict';

const { generateKeyPairSync } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

async function generate() {
  const folder = path.join(os.homedir(), '.xldf-update-keys');
  await fs.mkdir(folder, { recursive: true, mode: 0o700 });
  const privateFile = path.join(folder, 'private.txt');
  const publicFile = path.join(folder, 'public.txt');
  const { privateKey, publicKey } = generateKeyPairSync('ed25519', {
    privateKeyEncoding: { type: 'pkcs8', format: 'der' },
    publicKeyEncoding: { type: 'spki', format: 'der' }
  });
  await fs.writeFile(privateFile, privateKey.toString('base64') + '\n', { flag: 'wx', mode: 0o600 });
  try {
    await fs.writeFile(publicFile, publicKey.toString('base64') + '\n', { flag: 'wx', mode: 0o600 });
  } catch (error) {
    await fs.rm(privateFile, { force: true });
    throw error;
  }
  console.log('GitHub Actions variable XLDF_UPDATE_PUBLIC_KEY:', publicFile);
  console.log('GitHub Actions secret XLDF_UPDATE_PRIVATE_KEY:', privateFile);
}

generate().catch(error => {
  if (error.code === 'EEXIST') console.error('Update key files already exist. Reuse the original keys.');
  else console.error(error.message);
  process.exitCode = 1;
});
