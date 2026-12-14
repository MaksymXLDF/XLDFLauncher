'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const os = require('node:os');
const { openPlayStats, summarize } = require('../src/play-stats.cjs');
const { onlineOrigin, onlineIdentity, createOnline } = require('../src/online.cjs');
const { settingValues } = require('../src/settings.cjs');

const hour = 3_600_000;
const local = (day, hours = 0) => new Date(2026, 11, day, hours).getTime();
const sum = (buckets, key) => buckets.reduce((total, value) => total + value[key], 0);

test('daily totals split midnight, and highlight ranges are independent of chart periods', () => {
  const now = local(9, 18);
  const stats = summarize([
    { start: local(1, 12), end: local(1, 20) },
    { start: local(8, 23), end: local(9, 2) },
    { start: local(9, 9), end: local(9, 12) }
  ], [
    { at: local(2, 7), count: 3 },
    { at: local(9, 0), count: 2 },
    { at: now, count: 1 }
  ], now);
  assert.deepEqual([stats.charts.day.length, stats.charts.week.length, stats.charts.month.length], [24, 7, 30]);
  assert.equal(sum(stats.charts.day, 'milliseconds'), 6 * hour);
  assert.equal(stats.charts.week.at(-2).milliseconds, hour);
  assert.equal(stats.charts.week.at(-1).milliseconds, 5 * hour);
  assert.equal(stats.charts.day.at(-1).mods, 1);
  assert.equal(sum(stats.charts.day, 'mods'), 3);
  assert.equal(sum(stats.charts.week, 'mods'), 3);
  assert.equal(sum(stats.charts.month, 'mods'), 6);
  assert.deepEqual({ at: stats.highlights.week.bestDay.at, longest: stats.highlights.week.longest }, { at: local(9), longest: 3 * hour });
  assert.deepEqual({ at: stats.highlights.month.bestDay.at, longest: stats.highlights.month.longest }, { at: local(1), longest: 8 * hour });
});

test('stats count Minecraft runtime and new mod files, checkpoint safely, and reload from disk', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'xldf-statistics-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'stats.json');
  let clock = local(9, 12);
  const stats = await openPlayStats(file, () => clock);
  clock += hour;
  assert.equal(sum(stats.report().charts.day, 'milliseconds'), 0);
  stats.start();
  clock += hour;
  await stats.checkpoint();
  await stats.recordMods(2);
  await stats.recordMods(0);
  assert.equal(sum(stats.report().charts.day, 'milliseconds'), hour);
  clock += hour;
  await stats.stop();
  const reopened = await openPlayStats(file, () => clock);
  assert.equal(sum(reopened.report().charts.week, 'milliseconds'), 2 * hour);
  assert.equal(sum(reopened.report().charts.week, 'mods'), 2);
  assert.deepEqual((await fs.readdir(directory)), ['stats.json']);
});

test('restarting reuses the same online identity and a failed request keeps the last count', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'xldf-online-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'online-id.json');
  const identity = await onlineIdentity(file);
  const origin = 'https://xldf-launcher-online.example.workers.dev';
  assert.equal(settingValues({}, 8192).shareOnline, true);
  assert.equal(settingValues({ shareOnline: false }, 8192).shareOnline, false);
  assert.equal(settingValues({}, 8192).hideOnLaunch, true);
  assert.equal(settingValues({ hideOnLaunch: false }, 8192).hideOnLaunch, false);
  assert.equal(onlineOrigin(origin + '/'), origin);
  assert.equal(onlineOrigin(origin + '/v1/online'), '');
  assert.equal(onlineOrigin('http://test.workers.dev'), '');
  const updates = [];
  const traffic = [];
  let fail = false;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, origin + '/v1/online');
    traffic.push({ method: options.method, body: options.body && JSON.parse(options.body) });
    if (options.method === 'DELETE') return new Response(null, { status: 204 });
    return fail ? new Response(null, { status: 503 }) : Response.json({ launcher: 2, game: 3 });
  });
  const online = createOnline(origin, identity, counts => updates.push(counts));
  assert.deepEqual(await online.report(), { launcher: 2, game: 3 });
  await online.enable(true);
  fail = true;
  await online.game(true);
  assert.deepEqual(await online.report(), { launcher: 2, game: 3 });
  assert.equal(updates.length, 2);
  await online.enable(false);
  fail = false;
  const restarted = createOnline(origin, await onlineIdentity(file), () => {});
  await restarted.enable(true);
  await restarted.enable(false);
  assert.match(identity, /^[0-9a-f-]{36}$/);
  assert.deepEqual(traffic, [
    { method: 'GET', body: undefined },
    { method: 'POST', body: { id: identity, status: 'launcher' } },
    { method: 'POST', body: { id: identity, status: 'game' } },
    { method: 'DELETE', body: { id: identity } },
    { method: 'POST', body: { id: identity, status: 'launcher' } },
    { method: 'DELETE', body: { id: identity } }
  ]);
});
