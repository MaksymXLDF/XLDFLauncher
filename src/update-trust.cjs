'use strict';

const { createPublicKey, createPrivateKey, verify, sign } = require('node:crypto');
const MAX_INSTALLER_BYTES = 536_870_912;

function fromBase64(encoded, length) {
  if (typeof encoded !== 'string' || encoded.length > 512) return null;
  const bytes = Buffer.from(encoded, 'base64');
  return bytes.toString('base64') === encoded && (length === undefined || bytes.length === length)
    ? bytes : null;
}

function updateKey(encoded, privateKey = false) {
  const data = fromBase64(encoded);
  if (!data?.length) throw new Error('An Ed25519 update key is required.');
  const key = privateKey
    ? createPrivateKey({ key: data, format: 'der', type: 'pkcs8' })
    : createPublicKey({ key: data, format: 'der', type: 'spki' });
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('The update key must be Ed25519.');
  return key;
}

function checkedUpdate(repository, info) {
  const version = info?.version;
  const file = info?.files?.[0];
  if (!/^[a-z\d][a-z\d-]{0,38}\/[a-z\d_.-]{1,100}$/i.test(repository)
    || typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version) || version.length > 32
    || !Array.isArray(info.files) || info.files.length !== 1
    || file?.url !== `XLDF-Launcher-Setup-${version}-x64.exe`
    || !fromBase64(file.sha512, 64)
    || !Number.isSafeInteger(file.size) || file.size < 1_048_576 || file.size > MAX_INSTALLER_BYTES) {
    throw new Error('The launcher update manifest is invalid.');
  }
  return {
    version,
    file: { url: file.url, sha512: file.sha512, size: file.size },
    bytes: Buffer.from(JSON.stringify(['xldf-update-v1', repository.toLowerCase(), version, file.url, file.sha512, file.size]))
  };
}

function signUpdate(repository, info, privateKey) {
  const { bytes } = checkedUpdate(repository, info);
  return sign(null, bytes, privateKey).toString('base64');
}

function verifyUpdate(repository, info, publicKey) {
  const { bytes, version, file } = checkedUpdate(repository, info);
  const signature = fromBase64(info.xldfSignature, 64);
  if (!signature || !verify(null, bytes, publicKey, signature)) {
    throw new Error('The launcher update signature could not be verified.');
  }
  return { version, files: [file], path: file.url, sha512: file.sha512 };
}

module.exports = { MAX_INSTALLER_BYTES, updateKey, signUpdate, verifyUpdate };
