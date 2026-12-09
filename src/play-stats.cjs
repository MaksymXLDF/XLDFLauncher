'use strict';

const { readJson, writeAtomic } = require('./files.cjs');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const RETENTION = 35 * DAY;

function windowStarts(now, period) {
  const date = new Date(now);
  if (period === 'day') {
    const hour = date.setMinutes(0, 0, 0);
    return Array.from({ length: 24 }, (_, index) => hour - (23 - index) * HOUR);
  }
  const days = period === 'week' ? 7 : 30;
  return Array.from({ length: days }, (_, index) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate() - (days - 1 - index)).getTime());
}

function duration(session, start, end) {
  return Math.max(0, Math.min(session.end, end) - Math.max(session.start, start));
}

function ranges(starts, now, sessions, mods) {
  const result = starts.map((at, index) => {
    const until = starts[index + 1] ?? now;
    return { at, milliseconds: 0, mods: 0, until };
  });
  for (const session of sessions) {
    for (const bucket of result) bucket.milliseconds += duration(session, bucket.at, bucket.until);
  }
  for (const mod of mods) {
    const bucket = result.findLast(bucket => bucket.at <= mod.at);
    if (bucket) bucket.mods += mod.count;
  }
  return result.map(({ at, milliseconds, mods }) => ({ at, milliseconds, mods }));
}

function summarize(sessions, mods, now) {
  const latest = sessions.filter(session => session.end > now - RETENTION);
  const downloads = mods.filter(mod => mod.at >= now - RETENTION && mod.at <= now);
  const charts = Object.fromEntries(['day', 'week', 'month'].map(period =>
    [period, ranges(windowStarts(now, period), now, latest, downloads)]));
  const highlights = Object.fromEntries(['week', 'month'].map(period => {
    const start = charts[period][0].at;
    const longest = latest.reduce((max, session) => Math.max(max, duration(session, start, now)), 0);
    const bestDay = charts[period].reduce((best, day) =>
      day.milliseconds > 0 && (!best || day.milliseconds >= best.milliseconds) ? day : best, null);
    return [period, { longest, bestDay }];
  }));
  return { charts, highlights };
}

function timestamp(value) {
  return Number.isSafeInteger(value) && value > 0 && value < 8.64e15;
}

async function openPlayStats(file, now = Date.now) {
  const saved = await readJson(file, {}).catch(() => ({}));
  let sessions = Array.isArray(saved?.sessions) ? saved.sessions.filter(item =>
    item && timestamp(item.start) && timestamp(item.end) && item.end > item.start) : [];
  let mods = Array.isArray(saved?.mods) ? saved.mods.filter(item =>
    item && timestamp(item.at) && Number.isSafeInteger(item.count) && item.count > 0 && item.count <= 128) : [];
  let current;
  let writes = Promise.resolve();

  function save() {
    const cutoff = now() - RETENTION;
    sessions = sessions.filter(item => item.end > cutoff);
    mods = mods.filter(item => item.at >= cutoff);
    const active = current && current.end > current.start ? [current] : [];
    const data = JSON.stringify({ sessions: [...sessions, ...active], mods });
    writes = writes.then(() => writeAtomic(file, data)).catch(error => console.error('Could not save play statistics:', error.message));
    return writes;
  }

  return {
    start() {
      if (!current) {
        const at = now();
        current = { start: at, end: at };
      }
    },
    checkpoint() {
      if (!current) return;
      current.end = Math.max(current.end, now());
      return save();
    },
    stop() {
      if (!current) return;
      current.end = Math.max(current.end, now());
      if (current.end > current.start) sessions.push(current);
      current = undefined;
      return save();
    },
    recordMods(count) {
      if (!Number.isSafeInteger(count) || count < 1 || count > 128) return;
      mods.push({ at: now(), count });
      return save();
    },
    report() {
      const at = now();
      return summarize(current ? [...sessions, { start: current.start, end: Math.max(current.end, at) }] : sessions, mods, at);
    }
  };
}

module.exports = { openPlayStats, summarize };
