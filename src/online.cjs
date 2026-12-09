'use strict';

const { randomUUID } = require('node:crypto');

const INTERVAL = 120_000;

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

function createOnline(origin, notify) {
  const url = origin + '/v1/online';
  let session;
  let timer;
  let playing = false;
  let state;
  let queued = Promise.resolve();

  async function request(method, body) {
    if (!origin) return null;
    try {
      const response = await fetch(url, {
        method, redirect: 'error', signal: AbortSignal.timeout(3000),
        ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})
      });
      if (!response.ok || method === 'DELETE') return null;
      const data = await response.json();
      const count = value => Number.isSafeInteger(value) && value >= 0;
      if (count(data.launcher) && count(data.game)) return { launcher: data.launcher, game: data.game };
    } catch {
      // A service outage must stay independent of launching the game.
    }
    return null;
  }

  function setState(value) {
    state = value;
    notify(value);
  }

  function heartbeat() {
    const id = session;
    if (!id) return;
    queued = queued.then(async () => {
      if (session !== id) return;
      const result = await request('POST', { id, status: playing ? 'game' : 'launcher' });
      if (session === id) setState(result);
    });
    return queued;
  }

  function enable(value) {
    if (!origin || value === Boolean(session)) return queued;
    state = undefined;
    if (value) {
      session = randomUUID();
      timer = setInterval(heartbeat, INTERVAL);
      timer.unref();
      return heartbeat();
    }
    const id = session;
    session = undefined;
    clearInterval(timer);
    queued = queued.then(async () => { await request('DELETE', { id }); });
    return queued;
  }

  return {
    available: Boolean(origin),
    enable,
    game(value) {
      if (playing === value) return;
      playing = value;
      return heartbeat();
    },
    async report() {
      if (session && state) return state;
      return request('GET');
    }
  };
}

module.exports = { onlineOrigin, createOnline };
