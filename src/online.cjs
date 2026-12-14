'use strict';

const { randomUUID } = require('node:crypto');
const { readJson, writeAtomic } = require('./files.cjs');

const INTERVAL = 120_000;
const FRESH = 45_000;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const PROJECT_ORIGIN = 'https://xldf-launcher-online.gamexldf.workers.dev';

function onlineOrigin(value) {
  if (typeof value !== 'string') return '';
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' && url.hostname.endsWith('.workers.dev') &&
      !url.username && !url.password && !url.port && url.pathname === '/' && !url.search && !url.hash ? url.origin : '';
  } catch {
    return '';
  }
}

async function onlineIdentity(file) {
  const existing = await readJson(file, null).catch(error => {
    if (!(error instanceof SyntaxError)) throw error;
    return null;
  });
  if (typeof existing === 'string' && ID.test(existing)) return existing;
  const id = randomUUID();
  await writeAtomic(file, JSON.stringify(id) + '\n');
  return id;
}

function createOnline(origin, id, notify) {
  const url = origin + '/v1/online';
  let session;
  let timer;
  let playing = false;
  let state;
  let lastSuccess = 0;
  let nextRead = 0;
  let reading;
  let queued = Promise.resolve();

  async function request(method, body) {
    if (!origin) return null;
    try {
      const response = await fetch(url, {
        method, redirect: 'error', signal: AbortSignal.timeout(3000),
        ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})
      });
      if (!response.ok || method === 'DELETE') {
        await response.body?.cancel();
        return null;
      }
      const data = await response.json();
      const count = value => Number.isSafeInteger(value) && value >= 0;
      if (count(data.launcher) && count(data.game)) return { launcher: data.launcher, game: data.game };
    } catch {
      // A service outage must stay independent of launching the game.
    }
    return null;
  }

  function setState(value) {
    if (value) {
      lastSuccess = Date.now();
      state = value;
      notify(value);
    }
  }

  function heartbeat() {
    const active = session;
    if (!active) return;
    queued = queued.then(async () => {
      if (session !== active) return;
      const result = await request('POST', { id, status: playing ? 'game' : 'launcher' });
      if (session === active) setState(result);
    });
    return queued;
  }

  function enable(value) {
    if (!origin || !id || value === Boolean(session)) return queued;
    if (value) {
      session = {};
      timer = setInterval(heartbeat, INTERVAL);
      timer.unref();
      return heartbeat();
    }
    session = undefined;
    clearInterval(timer);
    queued = queued.then(async () => {
      await request('DELETE', { id });
      lastSuccess = 0;
      nextRead = 0;
    });
    return queued;
  }

  return {
    available: Boolean(origin),
    get fresh() { return Date.now() - lastSuccess <= 180_000; },
    enable,
    game(value) {
      if (playing === value) return;
      playing = value;
      return heartbeat();
    },
    async report() {
      await queued;
      const now = Date.now();
      if (now - lastSuccess < FRESH || now < nextRead) return state;
      if (!reading) {
        nextRead = now + 15_000;
        const started = now;
        reading = request('GET').then(value => {
          if (lastSuccess <= started) setState(value);
        }).finally(() => { reading = undefined; });
      }
      await reading;
      return state;
    }
  };
}

module.exports = { PROJECT_ORIGIN, onlineOrigin, onlineIdentity, createOnline };
