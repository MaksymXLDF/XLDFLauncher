'use strict';

function createStatistics(api, localizer) {
  const el = id => document.getElementById(id);
  const t = localizer.text;
  const locale = () => document.documentElement.lang;
  const count = value => new Intl.NumberFormat(locale()).format(value);
  const hours = value => new Intl.NumberFormat(locale(), {
    style: 'unit', unit: 'hour', unitDisplay: 'short', maximumFractionDigits: 2
  }).format(value / 3_600_000);
  const bucketDate = (at, period) => new Intl.DateTimeFormat(locale(), period === 'day'
    ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric' }).format(at);
  const pad = value => String(value).padStart(2, '0');
  const date = at => {
    const d = new Date(at);
    return [pad(d.getDate()), pad(d.getMonth() + 1), d.getFullYear()].join('.');
  };

  let visible = false;
  let chartPeriod = 'week';
  let highlightPeriod = 'month';
  let readings;
  let connection;
  let statisticsTimer;
  let onlineTimer;
  let loadingOnline = false;
  let sharing = false;
  let onlineRevision = 0;

  function chart(id, key, format, floor) {
    const node = el(id);
    const axis = node.querySelector('.chart-axis');
    const ticks = node.querySelector('.chart-dates');
    const selection = node.querySelector('.chart-selection');
    const readout = node.querySelector('.chart-readout');
    const cursor = node.querySelector('.chart-cursor');
    const plot = node.querySelector('.chart-plot');
    const width = 300;
    const height = 95;
    let samples = [];
    let period;
    let chosen = -1;
    const x = index => index * width / Math.max(1, samples.length - 1);

    function choose(index) {
      const point = samples[index];
      chosen = point ? index : -1;
      cursor.toggleAttribute('hidden', !point);
      if (point) {
        selection.value = index;
        cursor.setAttribute('x1', x(index));
        cursor.setAttribute('x2', x(index));
      }
      const info = point ? bucketDate(point.at, period) + ' · ' + format(point[key]) : '';
      readout.value = info;
      selection.setAttribute('aria-valuetext', info || t('Select a point on the chart'));
    }

    function labels(parent, values) {
      const nodes = values.map(value => {
        const span = document.createElement('span');
        span.textContent = value;
        return span;
      });
      parent.replaceChildren(...nodes);
    }

    selection.addEventListener('input', () => choose(Number(selection.value)));
    selection.addEventListener('focus', () => choose(Number(selection.value)));
    plot.addEventListener('pointermove', event => {
      if (event.pointerType !== 'mouse' || !samples.length) return;
      const bounds = plot.getBoundingClientRect();
      const fraction = (event.clientX - bounds.left) / bounds.width;
      const index = Math.max(0, Math.min(samples.length - 1, Math.round(fraction * (samples.length - 1))));
      choose(index);
    });
    plot.addEventListener('pointerleave', () => { if (document.activeElement !== selection) choose(-1); });

    return (buckets, nextPeriod) => {
      const samePeriod = period === nextPeriod;
      period = nextPeriod;
      samples = buckets;
      const values = samples.map(sample => sample[key]);
      const peak = Math.max(floor, ...values);
      const points = values.map((value, index) => x(index) + ' ' + (height - value / peak * height)).join(' L');
      node.querySelector('.chart-series').setAttribute('d', 'M' + points);
      node.querySelector('.chart-area').setAttribute('d', 'M' + points + ' L' + width + ' ' + height + ' L0 ' + height + 'Z');
      node.querySelector('.chart-total').textContent = format(values.reduce((sum, value) => sum + value, 0));
      labels(axis, [format(peak), format(Math.round(peak / 2)), format(0)]);
      const indexes = [0, Math.floor((samples.length - 1) / 2), samples.length - 1];
      labels(ticks, indexes.map(index => bucketDate(samples[index].at, period)));
      selection.max = samples.length - 1;
      if (!samePeriod) selection.value = selection.max;
      choose(samePeriod ? chosen : -1);
    };
  }

  const drawPlay = chart('play-chart', 'milliseconds', hours, 3_600_000);
  const drawMods = chart('mods-chart', 'mods', count, 2);

  function render() {
    if (!visible) return;
    renderOnline();
    if (!readings) return;
    const buckets = readings.charts[chartPeriod];
    drawPlay(buckets, chartPeriod);
    drawMods(buckets, chartPeriod);
    const { longest, bestDay } = readings.highlights[highlightPeriod];
    el('stats-longest').textContent = longest ? hours(longest) : t('No playtime yet');
    el('stats-best-day').textContent = bestDay ? date(bestDay.at) + ' (' + hours(bestDay.milliseconds) + ')' : t('No playtime yet');
  }

  function renderOnline() {
    if (!visible) return;
    const counts = connection?.counts;
    el('online-total').textContent = counts ? count(counts.launcher + counts.game) : '—';
    el('online-dot').classList.toggle('live', Boolean(counts));
    el('online-breakdown').hidden = !counts;
    if (counts) {
      el('online-launcher').textContent = count(counts.launcher);
      el('online-game').textContent = count(counts.game);
    }
    let text = 'Checking online count…';
    if (connection) {
      if (!connection.configured) text = 'Online counter is not configured.';
      else if (!counts) text = 'Online count is temporarily unavailable.';
      else text = 'Counts active sessions from players who opted in.';
    }
    el('online-status').textContent = t(text);
    el('share-online').checked = Boolean(connection?.enabled);
    controls();
  }

  function controls() {
    el('share-online').disabled = !connection?.configured || sharing;
  }

  async function refreshStats() {
    try {
      readings = await api.stats();
      el('statistics-error').textContent = '';
      render();
    } catch {
      localizer.set(el('statistics-error'), 'Could not load local statistics.');
    }
  }

  async function refreshOnline() {
    if (loadingOnline || sharing) return;
    const revision = onlineRevision;
    loadingOnline = true;
    let updated;
    try {
      updated = await api.online();
    } catch {
      updated = { configured: connection?.configured, enabled: connection?.enabled, counts: null };
    } finally {
      loadingOnline = false;
    }
    if (onlineRevision === revision) {
      connection = updated;
      renderOnline();
    } else {
      void refreshOnline();
    }
  }

  function bindPeriods(id, select) {
    const group = el(id);
    group.addEventListener('click', event => {
      const button = event.target.closest('button[data-period]');
      if (!button) return;
      select(button.dataset.period);
      for (const item of group.querySelectorAll('button')) item.setAttribute('aria-pressed', String(item === button));
      render();
    });
  }

  bindPeriods('chart-range', period => { chartPeriod = period; });
  bindPeriods('highlights-range', period => { highlightPeriod = period; });
  el('share-online').addEventListener('change', async event => {
    if (!connection || sharing) return;
    onlineRevision++;
    sharing = true;
    controls();
    el('share-online-error').textContent = '';
    try {
      connection.enabled = await api.setShareOnline(event.target.checked);
    } catch {
      localizer.set(el('share-online-error'), 'Could not change online sharing.');
    } finally {
      sharing = false;
      renderOnline();
      void refreshOnline();
    }
  });
  el('statistics-privacy').addEventListener('click', () => {
    void api.openPrivacy().catch(() => localizer.set(el('share-online-error'), 'Could not open the privacy policy.'));
  });
  api?.onOnlineCounts(counts => {
    if (!connection?.enabled) return;
    connection.counts = counts;
    renderOnline();
  });

  return {
    setVisible(value) {
      visible = value;
      clearInterval(statisticsTimer);
      clearInterval(onlineTimer);
      if (!visible) return;
      render();
      void refreshStats();
      void refreshOnline();
      statisticsTimer = setInterval(refreshStats, 15_000);
      onlineTimer = setInterval(refreshOnline, 60_000);
    },
    render
  };
}
