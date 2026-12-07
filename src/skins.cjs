'use strict';

const path = require('node:path');
const fs = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const { readJson, writeAtomic } = require('./files.cjs');

const PNG_HEADER = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const PNG_LIMIT = 1024 * 1024;
const SKIN_LIMIT = 96;
const SKINS_URL = 'https://api.minecraftservices.com/minecraft/profile/skins';

function skinHeight(png) {
  if (png.length < 33 || !png.subarray(0, 8).equals(PNG_HEADER)
    || png.readUInt32BE(8) !== 13 || png.toString('ascii', 12, 16) !== 'IHDR'
    || png.readUInt32BE(16) !== 64) return 0;
  const height = png.readUInt32BE(20);
  return height === 64 || height === 32 ? height : 0;
}

async function readSkin(file, normalize) {
  const handle = await fs.open(file, 'r');
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > PNG_LIMIT) {
      throw new Error('Choose a skin PNG under 1 MB.');
    }
    const chunks = [];
    let length = 0;
    for await (const chunk of handle.createReadStream({ autoClose: false, end: PNG_LIMIT })) {
      length += chunk.length;
      chunks.push(chunk);
    }
    const png = Buffer.concat(chunks, length);
    if (length > PNG_LIMIT || !skinHeight(png)) {
      throw new Error('Choose a 64 × 64 or 64 × 32 Minecraft skin PNG under 1 MB.');
    }
    const normalized = normalize(png);
    if (!skinHeight(normalized)) throw new Error('This PNG could not be decoded.');
    return normalized;
  } finally {
    await handle.close();
  }
}

function createSkinLibrary(directory, normalize) {
  const file = path.join(directory, 'skins.json');

  async function list() {
    return readJson(file, []);
  }

  async function update(skins) {
    await writeAtomic(file, JSON.stringify(skins));
    return skins;
  }

  async function importSkin(pngPath) {
    const skins = await list();
    if (skins.length >= SKIN_LIMIT) throw new Error('Remove a skin before importing another one.');
    const png = await readSkin(pngPath, normalize);
    const name = path.parse(pngPath).name.slice(0, 80) || 'Minecraft Skin';
    return update([{ id: randomUUID(), name, png: png.toString('base64'), height: skinHeight(png), model: 'classic' }, ...skins]);
  }

  function find(skins, id) {
    const skin = skins.find(item => item.id === id);
    if (!skin) throw new Error('Choose a saved skin first.');
    return skin;
  }

  async function get(id) {
    return find(await list(), id);
  }

  async function setModel(id, model) {
    const skins = await list();
    const skin = find(skins, id);
    if (model !== 'classic' && !(model === 'slim' && skin.height === 64)) {
      throw new Error('Choose a model supported by this skin.');
    }
    skin.model = model;
    return update(skins);
  }

  async function remove(id) {
    const skins = await list();
    find(skins, id);
    return update(skins.filter(item => item.id !== id));
  }

  return { list, importSkin, get, setModel, remove };
}

async function uploadSkin(skin, accessToken) {
  const model = skin.model;
  const png = Buffer.from(skin.png, 'base64');
  const height = skinHeight(png);
  if (!height || (model !== 'classic' && !(model === 'slim' && height === 64))) {
    throw new Error('Choose a valid Minecraft skin and model.');
  }
  const boundary = 'XLDF-' + randomUUID();
  const header = Buffer.from([
    '--' + boundary,
    'Content-Disposition: form-data; name="variant"',
    '',
    model,
    '--' + boundary,
    'Content-Disposition: form-data; name="file"; filename="skin.png"',
    'Content-Type: image/png',
    '',
    ''
  ].join('\r\n'));
  const body = Buffer.concat([header, png, Buffer.from('\r\n--' + boundary + '--\r\n')]);
  const response = await fetch(SKINS_URL, {
    method: 'POST',
    redirect: 'error',
    headers: { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'multipart/form-data; boundary=' + boundary },
    body,
    signal: AbortSignal.timeout(25_000)
  }).catch(() => { throw new Error('Could not connect to Minecraft Services. Try again.'); });
  await response.body?.cancel().catch(() => {});
  if (response.status === 400) throw new Error('Minecraft rejected this skin. Check the PNG and model.');
  if (response.status === 401 || response.status === 403) throw new Error('Sign in with your Minecraft Java Edition account again.');
  if (response.status === 429) throw new Error('Minecraft is limiting skin changes. Try again in a moment.');
  if (!response.ok) throw new Error('Minecraft Services could not apply the skin. Try again.');
}

module.exports = { createSkinLibrary, uploadSkin };
