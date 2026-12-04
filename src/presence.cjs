'use strict';

const DISCORD_APP_ID = '1578148855315169380';
const STATUS_SHOW_DETAILS = 2;

function validDiscordAppId(id) {
  return typeof id === 'string' && /^[1-9][0-9]{16,19}$/.test(id);
}

function createDiscordClient(clientId, pathList) {
  const { Client } = require('@xhayper/discord-rpc');
  const client = new Client({ clientId, transport: { type: 'ipc', pathList } });
  const transport = client.transport;
  transport.on('open', () => {
    const socket = transport.socket;
    socket.on('error', () => socket.destroy());
    socket.once('close', () => {
      // The IPC transport skips cleanup once the peer has already closed the socket.
      if (transport.socket !== socket || !transport.isConnected) return;
      transport.isConnected = false;
      transport.socket = undefined;
      clearInterval(transport.heartbeatTimer);
      clearTimeout(transport.timeoutTimer);
      transport.emit('close', 'Closed by Discord');
    });
  });
  return client;
}

function createPresence(createClient = createDiscordClient, retryMs = 2_000) {
  let applicationId = '';
  let session;
  let timer;
  let activity = { details: 'In the Main Menu', startTimestamp: Date.now() };

  function retry() {
    if (!applicationId || timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      void connect();
    }, retryMs);
    timer.unref();
  }

  function disconnect(current, clear = false) {
    if (session !== current) return;
    session = undefined;
    if (clear && current.ready) {
      const cleared = current.client.user?.clearActivity();
      Promise.race([cleared, new Promise(resolve => setTimeout(resolve, 1000).unref())])
        .catch(() => {}).finally(() => current.client.destroy().catch(() => {}));
    } else {
      void current.client.destroy().catch(() => {});
    }
  }

  async function flush(current) {
    if (current !== session || !current.ready || current.pending || current.sent === activity) return;
    const next = activity;
    current.pending = true;
    try {
      await current.client.user.setActivity({ ...next, statusDisplayType: STATUS_SHOW_DETAILS });
      current.sent = next;
    } catch {
      disconnect(current);
      retry();
    } finally {
      current.pending = false;
      if (session === current && next !== activity) void flush(current);
    }
  }

  async function connect() {
    if (!applicationId || session) return;
    let current;
    try {
      current = { client: createClient(applicationId), ready: false, pending: false };
      session = current;
      current.client.on('disconnected', () => {
        if (session !== current) return;
        session = undefined;
        retry();
      });
      await current.client.login();
      if (session !== current) return;
      if (!current.client.user) throw new Error('Discord did not return a user.');
      current.ready = true;
      await flush(current);
    } catch {
      if (current) disconnect(current);
      retry();
    }
  }

  function configure(id) {
    const selected = validDiscordAppId(id) ? id : '';
    if (selected === applicationId) return;
    applicationId = selected;
    clearTimeout(timer);
    timer = undefined;
    if (session) disconnect(session, true);
    if (applicationId) void connect();
  }

  function update(version = '', loader = 'Vanilla') {
    const details = version ? 'In Game' : 'In the Main Menu';
    const state = version ? `Minecraft ${version} · ${loader}` : undefined;
    if (activity.details === details && activity.state === state) return;
    activity = { details, state, startTimestamp: Date.now() };
    if (session) void flush(session);
  }

  return { configure, update, stop: () => configure('') };
}

module.exports = { DISCORD_APP_ID, createDiscordClient, createPresence, validDiscordAppId };
