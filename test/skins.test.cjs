'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createSkinLibrary, uploadSkin } = require('../src/skins.cjs');

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAAmUlEQVR4nO3QQRHAIADAMEAXMjCG4iEjjzUKep1n32/82NIBWgN0gNYAHaA1QAdoDdABWgN0gNYAHaA1QAdoDdABWgN0gNYAHaA1QAdoDdABWgN0gNYAHaA1QAdoDdABWgN0gNYAHaA1QAdoDdABWgN0gNYAHaA1QAdoDdABWgN0gNYAHaA1QAdoDdABWgN0gNYAHaA1QAdoD9qtAqC2x2vXAAAAAElFTkSuQmCC', 'base64');

test('imports a skin PNG, stores its model across launcher restarts and removes just the selected skin', async t => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'xldf-skins-'));
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  const file = path.join(folder, 'Purple.png');
  const openLibrary = () => createSkinLibrary(folder, data => data);
  const library = openLibrary();
  await fs.writeFile(file, 'not a PNG');
  await assert.rejects(library.importSkin(file), /Minecraft skin PNG/);
  await fs.writeFile(file, png);
  const [original] = await library.importSkin(file);
  const [second] = await library.importSkin(file);
  assert.equal(original.name, 'Purple');
  assert.notEqual(original.id, second.id);
  await library.setModel(original.id, 'slim');
  assert.equal((await openLibrary().get(original.id)).model, 'slim');
  await assert.rejects(library.setModel(original.id, 'invalid'), /supported by this skin/);
  assert.deepEqual(await library.remove(original.id), [second]);
  await assert.rejects(library.get(original.id), /Choose a saved skin first/);
});

test('applies a skin through the authenticated Minecraft Services multipart API', async t => {
  const request = t.mock.method(globalThis, 'fetch', async (url, options) => {
    const submitted = new Request(url, options);
    assert.equal(submitted.url, 'https://api.minecraftservices.com/minecraft/profile/skins');
    assert.equal(submitted.method, 'POST');
    assert.equal(submitted.redirect, 'error');
    assert.equal(submitted.headers.get('authorization'), 'Bearer test-game-token');
    const form = await submitted.formData();
    assert.equal(form.get('variant'), 'slim');
    assert.equal(form.get('file').type, 'image/png');
    assert.deepEqual(Buffer.from(await form.get('file').arrayBuffer()), png);
    return new Response(null, { status: 204 });
  });
  await uploadSkin({ model: 'slim', png: png.toString('base64') }, 'test-game-token');
  assert.equal(request.mock.callCount(), 1);
});
