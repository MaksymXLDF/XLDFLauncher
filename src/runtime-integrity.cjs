'use strict';

const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const { createHash } = require('node:crypto');
const path = require('node:path');

async function runtimeDigest(root, signal) {
  const info = await fs.lstat(root);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('The Java runtime folder is invalid.');
  const hash = createHash('sha256');

  async function walk(directory) {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    for (const entry of entries) {
      signal.throwIfAborted();
      const file = path.join(directory, entry.name);
      const relative = path.relative(root, file);
      if (entry.isDirectory()) {
        hash.update(JSON.stringify(['directory', relative]) + '\n');
        await walk(file);
      } else if (entry.isFile()) {
        const contents = createHash('sha256');
        for await (const chunk of createReadStream(file, { signal })) contents.update(chunk);
        hash.update(JSON.stringify(['file', relative, contents.digest('hex')]) + '\n');
      } else {
        throw new Error('The Java runtime contains unsupported files.');
      }
    }
  }

  await walk(root);
  return hash.digest('hex');
}

async function verifiedRuntime(root, record, checksum, signal) {
  if (record?.archiveSha256 !== checksum || !/^[a-f0-9]{64}$/.test(record.treeSha256)) return false;
  try {
    return await runtimeDigest(root, signal) === record.treeSha256;
  } catch (error) {
    signal.throwIfAborted();
    if (error.code === 'EACCES' || error.code === 'EPERM') throw error;
    return false;
  }
}

module.exports = { runtimeDigest, verifiedRuntime };
