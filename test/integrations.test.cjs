'use strict';

const assert = require('node:assert/strict');
const { createServer } = require('node:net');
const { EventEmitter, once } = require('node:events');
const test = require('node:test');
const { DISCORD_APP_ID, createDiscordClient, createPresence } = require('../src/presence.cjs');
const { createUpdates } = require('../src/updates.cjs');

test('Discord receives menu, game, menu and clear activity frames over IPC', { timeout: 10000 }, async t => {
  const applicationId = DISCORD_APP_ID;
  const events = new EventEmitter();
  const sockets = new Set();
  let handshake;
  const server = createServer(socket => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    let buffer = Buffer.alloc(0);
    const send = value => {
      const payload = Buffer.from(JSON.stringify(value));
      const header = Buffer.alloc(8);
      header.writeUInt32LE(1, 0);
      header.writeUInt32LE(payload.length, 4);
      socket.write(Buffer.concat([header, payload]));
    };
    socket.on('data', data => {
      buffer = Buffer.concat([buffer, data]);
      while (buffer.length >= 8 && buffer.length >= 8 + buffer.readUInt32LE(4)) {
        const opcode = buffer.readUInt32LE(0);
        const end = 8 + buffer.readUInt32LE(4);
        const value = JSON.parse(buffer.subarray(8, end));
        buffer = buffer.subarray(end);
        if (opcode === 0) {
          handshake = value;
          send({ cmd: 'DISPATCH', evt: 'READY', data: { user: {
            id: '123456789012345679', username: 'test', discriminator: '0', avatar: null
          } } });
        } else if (value.cmd === 'SET_ACTIVITY') {
          send({ cmd: value.cmd, evt: null, nonce: value.nonce, data: value.args.activity || {} });
          events.emit('activity', value.args.activity || null);
        }
      }
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const pathList = [{ platform: [process.platform], format: () => [server.address().port, '127.0.0.1'] }];
  const presence = createPresence(id => createDiscordClient(id, pathList), 25);
  t.after(() => {
    presence.stop();
    for (const socket of sockets) socket.destroy();
    server.close();
  });

  const activity = async action => {
    const next = once(events, 'activity', { signal: AbortSignal.timeout(2000) });
    action();
    return (await next)[0];
  };

  const menu = await activity(() => presence.configure(applicationId));
  assert.equal(handshake.client_id, applicationId);
  assert.equal(menu.details, 'In the Main Menu');
  assert.equal(menu.status_display_type, 2);
  const playing = await activity(() => presence.update('26.3'));
  assert.equal(playing.details, 'In Game');
  assert.equal(playing.state, 'Minecraft 26.3 · Vanilla');
  assert.equal(playing.status_display_type, 2);
  const reconnected = await activity(() => {
    for (const socket of sockets) socket.destroy();
  });
  assert.equal(reconnected.details, 'In Game');
  assert.equal((await activity(() => presence.update())).details, 'In the Main Menu');
  assert.equal(await activity(() => presence.stop()), null);
});

test('launcher checks for updates automatically and waits until Minecraft has closed to install', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const updater = new EventEmitter();
  const states = [];
  const installs = [];
  let busy = true;
  updater.checkForUpdates = async () => {
    updater.emit('checking-for-update');
    updater.emit('update-available', { version: '1.3.1' });
    updater.emit('download-progress', { percent: 48.2 });
    updater.emit('update-downloaded', { version: '1.3.1' });
    return { downloadPromise: Promise.resolve() };
  };
  updater.quitAndInstall = (...args) => installs.push(args);
  const controller = createUpdates(updater, () => !busy, state => states.push(state));
  await controller.check();
  assert.equal(updater.autoDownload, true);
  assert.equal(updater.allowDowngrade, false);
  assert.deepEqual(states.map(state => state.kind), ['checking', 'downloading', 'downloading', 'waiting']);
  assert.equal(states[2].percent, 48);
  t.mock.timers.tick(5000);
  assert.deepEqual(installs, []);
  busy = false;
  controller.tryInstall();
  t.mock.timers.tick(1700);
  assert.deepEqual(installs, [[true, true]]);
  assert.equal(controller.installing, true);
});
