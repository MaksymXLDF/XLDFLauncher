'use strict';

const fs = require('node:fs/promises');
const { createReadStream, createWriteStream } = require('node:fs');
const { createHash, randomUUID } = require('node:crypto');
const path = require('node:path');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { setTimeout: delay } = require('node:timers/promises');
const yauzl = require('yauzl');

function childPath(root, relative) {
  const target = path.resolve(root, relative);
  const difference = path.relative(root, target);
  if (!difference || difference === '..' || difference.startsWith('..' + path.sep) || path.isAbsolute(difference)) {
    throw new Error('Received an invalid file path.');
  }
  return target;
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

async function writeAtomic(file, data) {
  const temporary = file + '.' + randomUUID() + '.tmp';
  await fs.mkdir(path.dirname(file), { recursive: true });
  try {
    await fs.writeFile(temporary, data, { mode: 0o600 });
    await fs.rename(temporary, file);
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

async function fileExists(file) {
  return fs.stat(file).then(stat => stat.isFile(), error => {
    if (error.code === 'ENOENT') return false;
    throw error;
  });
}

async function matches(file, item, signal) {
  try {
    const stat = await fs.stat(file);
    if (!stat.isFile() || (item.size !== undefined && stat.size !== item.size)) return false;
    if (!item.sha512 && !item.sha256 && !item.sha1 && item.validateFile) return item.validateFile(file);
    const algorithm = item.sha512 ? 'sha512' : item.sha256 ? 'sha256' : 'sha1';
    const hash = createHash(algorithm);
    for await (const chunk of createReadStream(file, { signal })) hash.update(chunk);
    return hash.digest(item.sha512 ? 'base64' : 'hex') === item[algorithm];
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

function requestSignal(signal, milliseconds) {
  const timeout = AbortSignal.timeout(milliseconds);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

async function jsonRequest(url, options = {}) {
  const response = await fetch(url, { ...options, signal: requestSignal(options.signal, 25_000) });
  if (!response.ok) {
    await response.body?.cancel();
    const error = new Error(`${new URL(url).hostname} returned HTTP ${response.status}.`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

async function download(item, file, signal, onDownload) {
  signal.throwIfAborted();
  if (await matches(file, item, signal)) return;
  await transfer(item, file, signal, onDownload);
}

async function fetchDownload(item, signal) {
  const options = { signal, redirect: item.redirect, headers: item.headers };
  if (!item.allowRedirect) return fetch(item.url, options);
  let url = item.url;
  for (let hop = 0; hop < 5; hop++) {
    const response = await fetch(url, { ...options, redirect: 'manual' });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    const location = response.headers.get('location');
    await response.body?.cancel();
    const next = location && new URL(location, url).href;
    if (!next || !item.allowRedirect(next)) throw new Error('Untrusted download redirect');
    url = next;
  }
  throw new Error('Too many download redirects');
}

async function transfer(item, file, signal, onDownload) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  signal.throwIfAborted();
  const temporary = file + '.' + randomUUID() + '.part';
  onDownload?.();
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const downloadSignal = requestSignal(signal, item.timeoutMs ?? 180_000);
      const response = await fetchDownload(item, downloadSignal);
      if (!response.ok || !response.body) {
        await response.body?.cancel();
        throw new Error(`HTTP ${response.status}`);
      }
      const expectedBytes = item.size ?? 512 * 1024 * 1024;
      let received = 0;
      let lastReport = 0;
      const limit = new Transform({
        transform(chunk, _encoding, callback) {
          received += chunk.length;
          if (received > expectedBytes) callback(new Error('download exceeds the expected size'));
          else {
            const now = Date.now();
            if (now - lastReport >= 100 || received === expectedBytes) {
              item.onBytes?.(received, expectedBytes);
              lastReport = now;
            }
            callback(null, chunk);
          }
        }
      });
      await pipeline(Readable.fromWeb(response.body), limit, createWriteStream(temporary, { flags: 'wx' }), { signal: downloadSignal });
      if (!await matches(temporary, item, signal)) throw new Error('checksum mismatch');
      await fs.rename(temporary, file);
      return;
    } catch (error) {
      signal.throwIfAborted();
      if (attempt === 3) throw new Error(`Could not download ${path.basename(file)} (${error.message}).`);
      await delay(attempt * 500, undefined, { signal });
    } finally {
      await fs.rm(temporary, { force: true });
    }
  }
}

async function downloadGroup(items, onProgress, signal) {
  const jobs = [...new Map(items.map(item => [item.file, item])).values()];
  const local = new AbortController();
  const groupSignal = AbortSignal.any([signal, local.signal]);
  const missing = [];
  async function runPhase(queue, phase, operation) {
    const reportEvery = Math.max(1, Math.floor(queue.length / 120));
    let index = 0;
    let finished = 0;
    const report = () => onProgress(finished, queue.length, phase, missing.length);
    report();
    async function worker() {
      try {
        while (index < queue.length) {
          groupSignal.throwIfAborted();
          await operation(queue[index++]);
          finished++;
          if (finished % reportEvery === 0 || finished === queue.length) report();
        }
      } catch (error) {
        local.abort(error);
        throw error;
      }
    }
    await Promise.allSettled(Array.from({ length: Math.min(queue.length, 10) }, worker));
    groupSignal.throwIfAborted();
  }

  await runPhase(jobs, 'checking', async item => {
    if (!await matches(item.file, item, groupSignal)) missing.push(item);
  });
  if (missing.length) await runPhase(missing, 'downloading', item => transfer(item, item.file, groupSignal));
}

async function unzipTo(file, destination, signal, excludes = []) {
  const archive = await yauzl.openPromise(file, { strictFileNames: true });
  let expanded = 0;
  try {
    for await (const entry of archive.eachEntry()) {
      signal.throwIfAborted();
      if (excludes.some(prefix => entry.fileName.startsWith(prefix))) continue;
      const mode = (entry.externalFileAttributes >>> 16) & 0o170000;
      expanded += entry.uncompressedSize;
      if (mode === 0o120000 || expanded > 1_000_000_000 || entry.fileName.includes(':')) {
        throw new Error('The archive contains unsupported files.');
      }
      const target = childPath(destination, entry.fileName);
      if (entry.fileName.endsWith('/')) {
        await fs.mkdir(target, { recursive: true });
        continue;
      }
      await fs.mkdir(path.dirname(target), { recursive: true });
      const stream = await archive.openReadStreamPromise(entry);
      await pipeline(stream, createWriteStream(target), { signal });
      if (mode === 0o100000 && process.platform !== 'win32') {
        const permissions = (entry.externalFileAttributes >>> 16) & 0o777;
        if (permissions) await fs.chmod(target, permissions);
      }
    }
  } finally {
    archive.close();
  }
}

module.exports = { childPath, readJson, writeAtomic, fileExists, download, downloadGroup, jsonRequest, requestSignal, unzipTo };
