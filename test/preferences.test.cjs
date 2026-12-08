'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { settingValues, changeNickname } = require('../src/settings.cjs');
const { translate, languages } = require('../src/ui/locales.js');
const { rememberDownload, readHistory } = require('../src/mod-history.cjs');

test('legacy nicknames migrate and five saved nicknames persist with selection', () => {
  let settings = settingValues({ nickname: 'MaksymXLDF' }, 8192);
  assert.deepEqual(settings.nicknames, ['MaksymXLDF']);
  assert.equal(settings.language, 'en');
  for (const name of ['CraftOne', 'CraftTwo', 'CraftThree', 'CraftFour']) {
    settings = { ...settings, ...changeNickname(settings, 'add', name) };
  }
  assert.equal(settings.nickname, 'CraftFour');
  assert.throws(() => changeNickname(settings, 'add', 'CraftFive'), /up to five/);
  assert.throws(() => changeNickname(settings, 'add', 'CRAFTFOUR'), /already saved/);
  settings = { ...settings, ...changeNickname(settings, 'select', 'crafttwo') };
  assert.equal(settingValues(JSON.parse(JSON.stringify(settings)), 8192).nickname, 'CraftTwo');
  settings = { ...settings, ...changeNickname(settings, 'remove', 'CraftTwo') };
  assert.equal(settings.nickname, 'MaksymXLDF');
  for (const name of settings.nicknames) settings = { ...settings, ...changeNickname(settings, 'remove', name) };
  assert.deepEqual(settingValues(settings, 8192).nicknames, []);
  assert.equal(settingValues(settings, 8192).nickname, '');
});

test('all six languages have startup and update stages and preserve version placeholders', () => {
  for (const locale of Object.keys(languages)) {
    assert.equal(settingValues({ language: locale }, 8192).language, locale);
    const stage = 'Downloading XLDF Launcher 1.4.4…';
    assert.match(translate(locale, stage), /1\.4\.4/);
    if (locale === 'en') continue;
    assert.notEqual(translate(locale, stage), stage);
    assert.notEqual(translate(locale, 'Checking for updates…'), 'Checking for updates…');
    assert.notEqual(translate(locale, 'Starting the launcher…'), 'Starting the launcher…');
  }
  assert.equal(settingValues({ language: 'toString' }, 8192).language, 'en');
});

test('history retains the five newest successful Modrinth projects and survives restart', async t => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'xldf-mod-history-'));
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  const file = path.join(folder, 'mod-history.json');
  let entries = await readHistory(file);
  assert.deepEqual(entries, []);
  for (let n = 1; n <= 6; n++) {
    entries = await rememberDownload(file, entries, { project: 'proj' + n, loader: 'fabric', game: '1.21.4',
      name: 'Mod ' + n, timestamp: n });
  }
  assert.deepEqual((await readHistory(file)).map(item => item.name), ['Mod 6', 'Mod 5', 'Mod 4', 'Mod 3', 'Mod 2']);
  const recent = { ...entries[3], timestamp: 7 };
  await rememberDownload(file, entries, recent);
  assert.deepEqual((await readHistory(file)).map(item => item.name), ['Mod 3', 'Mod 6', 'Mod 5', 'Mod 4', 'Mod 2']);
});
