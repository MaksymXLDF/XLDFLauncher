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

test('launcher waits for the game before handing a verified update to the separate updater', async () => {
  const updater = new EventEmitter();
  const states = [];
  const installs = [];
  let busy = true;
  updater.checkForUpdates = async () => {
    updater.emit('checking-for-update');
    return { isUpdateAvailable: true, updateInfo: { version: '1.3.8' } };
  };
  const controller = createUpdates(updater, () => !busy, state => states.push(state), release => installs.push(release));
  await controller.check();
  assert.equal(updater.autoDownload, false);
  assert.equal(updater.allowDowngrade, false);
  assert.deepEqual(states.map(state => state.kind), ['checking', 'waiting']);
  assert.deepEqual(installs, []);
  busy = false;
  await controller.tryInstall();
  assert.deepEqual(installs, [{ version: '1.3.8' }]);
  assert.equal(controller.installing, true);
});

test('manual update checks join an in-flight check and can retry after a connection failure', async () => {
  const updater = new EventEmitter();
  let checks = 0;
  let complete;
  updater.checkForUpdates = () => {
    checks++;
    return new Promise((resolve, reject) => { complete = { resolve, reject }; });
  };
  const states = [];
  const controller = createUpdates(updater, () => true, update => states.push(update.kind), () => {
    assert.fail('No update was found');
  });
  const automatic = controller.check();
  assert.equal(controller.check(), automatic);
  await Promise.resolve();
  complete.reject(new Error('Offline'));
  await automatic;
  const manual = controller.check();
  await Promise.resolve();
  complete.resolve({ isUpdateAvailable: false });
  await manual;
  assert.equal(checks, 2);
  assert.deepEqual(states, ['checking', 'error', 'checking', 'current']);
});
