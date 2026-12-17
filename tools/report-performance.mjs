// Run node tools/report-performance.mjs after compare-performance.mjs.
// The HTML is portable. Add --json to print the same machine-readable aggregates.
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const dir = process.env.BENCH_DIR || 'shots/performance-v35';
const read = async (file) => JSON.parse(await readFile(join(dir, file), 'utf8'));
const [files, source, labels, memory] = await Promise.all([
  readdir(dir),
  read('source.json'),
  read('v35/src/i18n/texts.json'),
  read('memory.json').catch((error) => {
    if (error.code !== 'ENOENT') throw error;
  }),
]);
const sessions = new Map();
for (const file of files) {
  const match =
    /^(portrait|landscape|desktop)-(mobile|light|performance|balanced)-(\d+)-(v3|v35)\.json$/.exec(file);
  if (!match) continue;
  const [, profile, preset, round, version] = match;
  const id = profile + '-' + preset;
  if (!sessions.has(id)) sessions.set(id, { id, profile, preset, pairs: {} });
  (sessions.get(id).pairs[round] ??= {})[version] = file;
}

const sum = (numbers) => numbers.reduce((a, b) => a + b, 0);
const sorted = (numbers) => numbers.sort((a, b) => a - b);
const pct = (values, p) => values[Math.floor((values.length - 1) * p)] ?? null;

// Pool frames before sorting so short or slow rooms don't get disproportionate
// weight. No extrapolation for frames without an asynchronous WebGL result.
function measure(runs, room) {
  const frames = runs.flatMap((r) => (room ? r.samples.filter((f) => f.room === room) : r.samples));
  const gaps = sorted(frames.map((f) => f.gap));
  const gpu = sorted(frames.map((f) => f.gpu).filter(Number.isFinite));
  const triangles = sorted(frames.map((f) => f.triangles));
  const elapsedMs = sum(gaps);
  const over33 = gaps.filter((ms) => ms > 33.4).length;
  const out = {
    frames: frames.length,
    elapsedMs,
    drawsPerSec: (frames.length * 1000) / elapsedMs,
    gapP50: pct(gaps, 0.5),
    gapP99: pct(gaps, 0.99),
    maxGap: gaps.at(-1),
    over33,
    over33Pct: (over33 * 100) / frames.length,
    gpuSamples: gpu.length,
    gpuP50: pct(gpu, 0.5),
    gpuP95: pct(gpu, 0.95),
    submitP50: pct(sorted(frames.map((f) => f.submit)), 0.5),
    callsP50: pct(sorted(frames.map((f) => f.draws)), 0.5),
    trianglesP50: pct(triangles, 0.5),
    peakTriangles: triangles.at(-1),
  };
  if (!room) {
    out.bootSec = sum(runs.map((r) => r.boot)) / 1000 / runs.length;
    out.bootCompiles = sum(runs.map((r) => r.compiled)) / runs.length;
    out.lateLoads = sum(runs.map((r) => r.lateLoads));
    out.lateCompiles = sum(runs.map((r) => r.extra));
  }
  return out;
}

const pending = [];
const names = Array.from({ length: 15 }, (_, i) => labels['zone.' + String(i + 1).padStart(2, '0')].en);
async function profileSummary({ id, profile, preset, pairs }) {
  const rounds = Object.keys(pairs).filter((n) => {
    const { v3, v35 } = pairs[n];
    if (v3 && v35) return true;
    pending.push(v3 || v35);
    return false;
  });
  if (!rounds.length) return;
  const versions = ['v3', 'v35'];
  const trials = await Promise.all(
    rounds.map((n) => Promise.all(versions.map((key) => read(pairs[n][key])))),
  );
  // Older captures omit the target duration. Never infer it from clock gaps.
  const durations = trials.map(([a, b]) => {
    if (a.msPerRoom !== b.msPerRoom) throw Error('Mismatched room durations in a trial pair for ' + id);
    return a.msPerRoom;
  });
  const uniformDuration = durations.every((d) => d === durations[0]);
  const setup = ({ width, height, deviceScaleFactor, mobile, cpu, chrome, renderer, canvas, graphics }) => ({
    width,
    height,
    deviceScaleFactor,
    mobile,
    cpu,
    chrome,
    renderer,
    canvas,
    graphics,
  });
  const settings = setup(trials[0][0]);
  for (const run of trials.flat()) {
    if (run.graphics.preset !== preset || JSON.stringify(setup(run)) !== JSON.stringify(settings))
      throw Error('Mismatched hardware or graphics settings for ' + id);
    if (
      !run.samples.length ||
      run.samples.length !== run.overall.frames ||
      run.samples.some(
        (f) => !names[f.room - 1] || ![f.gap, f.submit, f.draws, f.triangles].every(Number.isFinite),
      ) ||
      names.some((_, i) => !run.samples.some((f) => f.room === i + 1))
    )
      throw Error('Incomplete frame capture for ' + id);
  }
  const both = (group, room) => ({
    v3: measure(
      group.map((pair) => pair[0]),
      room,
    ),
    v35: measure(
      group.map((pair) => pair[1]),
      room,
    ),
  });
  const title = (s) => s[0].toUpperCase() + s.slice(1);
  return {
    id,
    profile,
    preset,
    label: title(profile) + ' · ' + labels['settings.' + preset].en,
    settings,
    msPerRoom: uniformDuration ? durations[0] : null,
    ...both(trials),
    rooms: names.map((name, i) => ({ name, room: i + 1, ...both(trials, i + 1) })),
    trials: trials.map((pair, i) => ({
      round: Number(rounds[i]),
      files: pairs[rounds[i]],
      msPerRoom: durations[i],
      ...both([pair]),
    })),
  };
}

const priority = ({ profile, preset }) =>
  ['portrait', 'landscape', 'desktop'].indexOf(profile) * 10 +
  ['mobile', 'light', 'performance', 'balanced'].indexOf(preset);
const profiles = (await Promise.all([...sessions.values()].map(profileSummary)))
  .filter(Boolean)
  .sort((a, b) => priority(a) - priority(b));
if (!profiles.length) throw Error('No complete v3 and v3.5 trial pairs found in ' + dir);
// The storage run instruments allocation calls. Keep its values separate
// from frame timings and keep byte counts intact until display.
function inventory(probe) {
  const { viewport, deviceScaleFactor, preset, measurement, v3, v35 } = probe;
  const rows = [];
  const add = (name, a, b) => {
    if (![a, b].every(Number.isFinite)) throw Error('Invalid memory.json values for ' + name);
    rows.push({ name, v3Bytes: a, v35Bytes: b, changeBytes: b - a });
  };
  const a = v3.rooms.at(-1),
    b = v35.rooms.at(-1);
  if (a.room !== 15 || b.room !== 15 || preset !== 'mobile')
    throw Error('Expected the Mobile storage probe through room 15');
  add('Total in room 15', a.bytes, b.bytes);
  add('Textures', a.textures.bytes, b.textures.bytes);
  add('Renderbuffers', a.renderbuffers.bytes, b.renderbuffers.bytes);
  add('Other buffers', a.buffers.bytes, b.buffers.bytes);
  add('Menu total', v3.menu.bytes, v35.menu.bytes);
  add('Peak including startup', a.peakBytes, b.peakBytes);
  return { viewport, deviceScaleFactor, preset, measurement, graphics: v3.graphics, rows };
}
const data = { source, profiles, pending: pending.sort(), storage: memory && inventory(memory) };

function escapeText(text) {
  return String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

// Label, decimal places, suffix. The CSV and JSON retain unrounded values.
const metrics = {
  drawsPerSec: ['Rendered draws / s', 1, ''],
  gapP99: ['Frame interval p99', 1, ' ms'],
  over33Pct: ['Intervals over 33.4 ms', 2, '%'],
  gpuP50: ['GPU elapsed p50', 2, ' ms'],
  gpuP95: ['GPU elapsed p95', 2, ' ms'],
  submitP50: ['Render submission p50', 2, ' ms'],
  callsP50: ['Draw calls p50', 0, ''],
  trianglesP50: ['Triangles p50', 0, ''],
  peakTriangles: ['Peak triangles', 0, ''],
  bootSec: ['Startup per run', 2, ' s'],
  bootCompiles: ['Shader compiles per boot', 0, ''],
  lateLoads: ['Late asset requests', 0, ''],
  lateCompiles: ['Late shader compiles', 0, ''],
  gapP50: ['Frame interval p50', 1, ' ms'],
  maxGap: ['Longest interval', 1, ' ms'],
  over33: ['Count over 33.4 ms', 0, ''],
  frames: ['Recorded intervals', 0, ''],
  elapsedMs: ['Recorded time', 0, ' ms'],
  gpuSamples: ['GPU timer samples', 0, ''],
};

// These pure renderers are shared by the initial HTML and the interactive
// view, so even a saved page with scripts disabled has real comparison tables.
function display(metrics) {
  const num = (v, places = 0) =>
    v.toLocaleString('en-US', { minimumFractionDigits: places, maximumFractionDigits: places });
  const value = (key, n) => (n == null ? '—' : num(n, metrics[key][1]) + metrics[key][2]);
  const duration = (ms) =>
    ms === null ? ' · targets vary by round' : ms ? ` · ${ms / 1000} s target per room` : '';
  const change = ({ v3, v35 }, key) => {
    const a = v3[key],
      b = v35[key];
    if (a == null || b == null) return null;
    return key === 'over33Pct' || !a ? b - a : (100 * (b - a)) / a;
  };
  const delta = (row, key) => {
    const raw = change(row, key);
    if (raw == null) return '—';
    const share = key === 'over33Pct';
    const absolute = !row.v3[key] && !share;
    const places = share ? 2 : absolute ? metrics[key][1] : 1;
    const d = Number(raw.toFixed(places));
    const neutral = ['frames', 'elapsedMs', 'gpuSamples'].includes(key);
    const tone = neutral || !d ? 'muted' : (key === 'drawsPerSec' ? d > 0 : d < 0) ? 'gain' : 'loss';
    const unit = share ? ' pp' : absolute ? metrics[key][2] : '%';
    return `<span class="${tone}">${d > 0 ? '+' : d < 0 ? '−' : ''}${num(Math.abs(d), places)}${unit}</span>`;
  };
  const columns = `<th class="baseline">v3</th><th class="new">v3.5</th><th>Change</th>`;
  const setupButton = (r, active) =>
    `<button type="button" data-setup="${r.id}" aria-pressed="${r.id === active}">${escapeText(r.label)}<small>${r.trials.length} pair${r.trials.length === 1 ? '' : 's'} · ${r.settings.graphics.world.join(' × ')}</small></button>`;

  function summary(items, active) {
    const fields = [
      ['drawsPerSec', 'Draws/s'],
      ['gapP99', 'P99 gap · ms'],
      ['over33Pct', 'Over 33.4 ms · %'],
      ['gpuP95', 'GPU p95 · ms'],
      ['submitP50', 'Submit p50 · ms'],
      ['bootSec', 'Startup · s'],
    ];
    const pair = (r, [key, title]) => {
      const read = (n) => (n == null ? '—' : num(n, metrics[key][1]));
      return `<td data-label="${title}">
        <div><span class="baseline">${read(r.v3[key])}</span> <span class="arrow">→</span> <strong>${read(r.v35[key])}</strong></div>
        ${delta(r, key)}
      </td>`;
    };
    return `<table class="chart summary">
      <thead><tr><th>Setup</th>${fields.map(([, label]) => `<th>${label}</th>`).join('')}</tr></thead>
      <tbody>${items
        .map(
          (r) => `<tr class="${r.id === active ? 'selected' : ''}">
        <th scope="row">${setupButton(r, active)}</th>${fields.map((field) => pair(r, field)).join('')}
      </tr>`,
        )
        .join('')}</tbody></table>`;
  }

  // Keep the room order fixed between columns. Signed numbers carry the
  // direction even without colour. Stronger changes get a deeper tint.
  function matrix(items, key) {
    const head = items.map((p) => `<th>${escapeText(p.label).replace(' · ', '<br>')}</th>`).join('');
    const cell = (profile, index) => {
      const row = profile.rooms[index],
        raw = change(row, key);
      const intensity = Math.min(1, Math.abs(raw ?? 0) / (key === 'over33Pct' ? 2 : 12));
      const caption = escapeText(
        profile.label + ' · ' + row.name + ' · ' + value(key, row.v3[key]) + ' → ' + value(key, row.v35[key]),
      );
      return `<td><button type="button" data-setup="${profile.id}" data-room="${row.room}"
        title="${caption}" aria-label="${caption}" style="--fade:${(intensity * 0.24).toFixed(3)}">${delta(row, key)}</button></td>`;
    };
    return `<table><thead><tr><th>Room</th>${head}</tr></thead><tbody>
      ${items[0].rooms.map((r, i) => `<tr><th scope="row">${String(r.room).padStart(2, '0')} · ${escapeText(r.name)}</th>${items.map((p) => cell(p, i)).join('')}</tr>`).join('')}
      </tbody></table>`;
  }
  const comparison = (row, keys = Object.keys(metrics)) => `
    <table class="numbers">
      <thead><tr><th>Measurement</th>${columns}</tr></thead>
      <tbody>${keys
        .filter((k) => k in row.v3)
        .map(
          (k) => `<tr>
        <th scope="row">${metrics[k][0]}</th>
        <td>${value(k, row.v3[k])}</td><td>${value(k, row.v35[k])}</td><td>${delta(row, k)}</td>
      </tr>`,
        )
        .join('')}</tbody>
    </table>`;
  function cards(row) {
    return ['drawsPerSec', 'gapP99', 'over33Pct', 'gpuP95']
      .map((key) => {
        const side = (ver) => (key === 'over33Pct' ? ' (' + num(row[ver].over33) + ')' : '');
        return `<article class="card">
        <h3>${metrics[key][0]}</h3>
        <strong>${value(key, row.v35[key])}<small>${side('v35')}</small></strong>
        <div><span>v3 &nbsp;${value(key, row.v3[key])}${side('v3')}</span> ${delta(row, key)}</div>
      </article>`;
      })
      .join('');
  }
  function chart(items, key, active, rooms = false) {
    if (key === 'summary') return summary(items, active);
    const available = items.flatMap((r) => [r.v3[key], r.v35[key]]).filter(Number.isFinite);
    const max = Math.max(...available, 1e-8);
    const bar = (v) => `<i style="width:${((100 * (v ?? 0)) / max).toFixed(3)}%"></i>`;
    const weight = (r) =>
      (key === 'drawsPerSec' ? change(r, key) : -(change(r, key) ?? -Infinity)) ?? Infinity;
    const rows = rooms ? [...items].sort((a, b) => weight(a) - weight(b) || a.room - b.room) : items;
    return `<table class="chart">
      <thead><tr><th>${rooms ? 'Room' : 'Setup'}</th><th class="bars">${metrics[key][0]}</th>${columns}</tr></thead>
      <tbody>${rows
        .map((r) => {
          const title = rooms
            ? `<button type="button" class="open" aria-expanded="false" aria-controls="room-${r.room}"><b>${String(r.room).padStart(2, '0')}</b>${escapeText(r.name)}</button>`
            : setupButton(r, active);
          return `<tr class="${r.id === active ? 'selected' : ''}">
          <th scope="row">${title}<span class="mini">${bar(r.v3[key])}${bar(r.v35[key])}</span></th>
          <td class="bars"><span>${bar(r.v3[key])}${bar(r.v35[key])}</span></td>
          <td>${value(key, r.v3[key])}</td><td>${value(key, r.v35[key])}</td><td>${delta(r, key)}</td>
        </tr>${rooms ? `<tr id="room-${r.room}" hidden><td colspan="5"><div class="expanded">${comparison(r)}</div></td></tr>` : ''}`;
        })
        .join('')}</tbody>
    </table>`;
  }
  const setup = (r) => {
    const s = r.settings;
    return `<strong>${num(s.width)} × ${num(s.height)}</strong> viewport · ${s.deviceScaleFactor}× DPR · ${s.graphics.world.join(' × ')} world · ${s.canvas.join(' × ')} canvas · ${s.cpu === 1 ? 'unthrottled' : s.cpu + '× CPU slowdown'} · AA ${escapeText(s.graphics.aa)}
      <br>${r.trials.length} matched pair${r.trials.length === 1 ? '' : 's'}${duration(r.msPerRoom)} · ${num(r.v3.frames)} frames in v3 · ${num(r.v35.frames)} frames in v3.5`;
  };
  const rounds = (row) =>
    row.trials
      .map(
        (t) => `<details><summary>Pair ${t.round}${duration(t.msPerRoom)}
      <small>${value('drawsPerSec', t.v3.drawsPerSec)} → ${value('drawsPerSec', t.v35.drawsPerSec)} draws/s</small>
    </summary>${comparison(t)}<p class="muted files">${t.files.v3} · ${t.files.v35}</p></details>`,
      )
      .join('');
  return { cards, chart, matrix, comparison, setup, rounds, duration };
}

function interact(data, metrics) {
  const view = display(metrics);
  const el = (id) => document.getElementById(id);
  const profile = el('profile');
  const current = () => data.profiles.find((r) => r.id === profile.value);
  const paintProfiles = () => {
    el('profiles').innerHTML = view.chart(data.profiles, el('profile-metric').value, profile.value);
  };
  const paintRooms = () => {
    el('rooms').innerHTML = view.chart(current().rooms, el('room-metric').value, profile.value, true);
  };
  const update = () => {
    const row = current();
    el('setup').innerHTML = view.setup(row);
    el('cards').innerHTML = view.cards(row);
    el('measures').innerHTML = view.comparison(row);
    el('room-profile').value = profile.value;
    el('trial-title').textContent = row.label;
    el('trials').innerHTML = view.rounds(row);
    paintProfiles();
    paintRooms();
  };
  profile.addEventListener('change', update);
  el('room-profile').addEventListener('change', (e) => {
    profile.value = e.target.value;
    update();
  });
  el('profile-metric').addEventListener('change', paintProfiles);
  el('room-metric').addEventListener('change', paintRooms);
  el('matrix-metric').addEventListener('change', (e) => {
    el('matrix').innerHTML = view.matrix(data.profiles, e.target.value);
  });
  el('matrix').addEventListener('click', (e) => {
    const cell = e.target.closest('button[data-room]');
    if (!cell) return;
    profile.value = cell.dataset.setup;
    el('room-metric').value = el('matrix-metric').value;
    update();
    const open = el('rooms').querySelector(`[aria-controls="room-${cell.dataset.room}"]`);
    open.click();
    open.focus({ preventScroll: true });
    open.scrollIntoView({ block: 'start' });
  });
  el('profiles').addEventListener('click', (e) => {
    const button = e.target.closest('button[data-setup]');
    if (!button) return;
    profile.value = button.dataset.setup;
    update();
    profile.focus({ preventScroll: true });
    el('overview').scrollIntoView();
  });
  el('rooms').addEventListener('click', (e) => {
    const button = e.target.closest('button[aria-controls]');
    if (!button) return;
    const details = el(button.getAttribute('aria-controls'));
    details.hidden = !details.hidden;
    button.setAttribute('aria-expanded', String(!details.hidden));
  });
  function download(name, contents, type) {
    const blob = new Blob([contents], { type });
    const link = document.createElement('a');
    link.download = name;
    link.href = URL.createObjectURL(blob);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  el('json').onclick = () =>
    download('alterro-performance.json', JSON.stringify(data, null, 2), 'application/json');
  if (data.storage)
    el('storage-csv').onclick = () => {
      const rows = data.storage.rows.map((r) => [r.name, r.v3Bytes, r.v35Bytes, r.changeBytes].join(','));
      download(
        'alterro-mobile-storage.csv',
        ['measurement,v3Bytes,v35Bytes,changeBytes', ...rows].join('\r\n'),
        'text/csv;charset=utf-8',
      );
    };
  el('csv').onclick = () => {
    const keys = Object.keys(metrics);
    const rows = [
      [
        'profile',
        'preset',
        'round',
        'room',
        'version',
        'msPerRoom',
        'cpuSlowdown',
        'worldWidth',
        'worldHeight',
        ...keys,
      ],
    ];
    for (const p of data.profiles)
      for (const item of [p, ...p.trials, ...p.rooms])
        for (const v of ['v3', 'v35'])
          rows.push([
            p.profile,
            p.preset,
            item.round ?? 'pooled',
            item.room ?? 'all',
            v === 'v3' ? 'v3' : 'v3.5',
            item.msPerRoom ?? p.msPerRoom,
            p.settings.cpu,
            ...p.settings.graphics.world,
            ...keys.map((k) => item[v][k]),
          ]);
    download('alterro-performance.csv', rows.map((r) => r.join(',')).join('\r\n'), 'text/csv;charset=utf-8');
  };
}

function storageSection(storage) {
  if (!storage) return '';
  const { viewport, deviceScaleFactor, graphics, rows } = storage;
  const mib = (bytes) => (bytes / 1048576).toFixed(2);
  const signed = (n) => (n > 0 ? '+' : n < 0 ? '−' : '');
  return `<section id="storage">
    <div class="heading"><h2>Requested WebGL storage <span>Mobile preset</span></h2>
      <button id="storage-csv" class="export">Download bytes as CSV</button></div>
    <p class="note">Separate allocation test · ${viewport.width} × ${viewport.height} viewport · ${deviceScaleFactor}× DPR · ${graphics.world.join(' × ')} world</p>
    <table class="inventory">
      <thead><tr><th>Storage in MiB</th><th>v3</th><th>v3.5</th><th>Δ MiB</th><th>Δ %</th></tr></thead>
      <tbody>${rows
        .map(({ name, v3Bytes, v35Bytes, changeBytes }) => {
          const diff = (changeBytes / v3Bytes) * 100;
          const tone = changeBytes === 0 ? 'muted' : changeBytes > 0 ? 'loss' : 'gain';
          return `<tr><th scope="row">${name}</th><td>${mib(v3Bytes)}</td><td>${mib(v35Bytes)}</td>
          <td class="${tone}">${signed(changeBytes)}${mib(Math.abs(changeBytes))}</td>
          <td class="${tone}">${v3Bytes ? signed(diff) + Math.abs(diff).toFixed(1) + '%' : '—'}</td></tr>`;
        })
        .join('')}</tbody>
    </table>
    <p class="note">The room 15 total includes cached resources from earlier rooms. The probe counts WebGL2 storage requests still outstanding after explicit deletions. The peak covers startup and all 15 rooms. Actual GPU residency may differ. The canvas, browser and driver overhead, CPU copies and shader programs are excluded. One MiB is 1,048,576 bytes.</p>
  </section>`;
}

const css = `
:root{color-scheme:dark;--bg:#10151c;--surface:#161e27;--line:#2c3948;--minor:#a6b6c8;--old:#a3b5d4;--new:#72e3c9;--bad:#ffaf8f}
*{box-sizing:border-box}
body{margin:0;color:#edf3fa;background:var(--bg);font:15px/1.5 system-ui,-apple-system,'Segoe UI',sans-serif;font-variant-numeric:tabular-nums}
main,header,footer{width:min(1100px,93%);margin:auto}
header,footer{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
header{padding:24px 0;border-bottom:1px solid var(--line)}
.brand,.eyebrow,thead{font:600 12px/1.4 ui-monospace,Consolas,monospace;text-transform:uppercase;letter-spacing:.08em}
.brand{font-size:15px;letter-spacing:.17em;display:inline-flex;align-items:center;gap:14px}
.brand:before{content:'';display:block;width:28px;height:20px;transform:skewX(-19deg);background:repeating-linear-gradient(90deg,var(--new) 0 7px,transparent 7px 10px)}
nav{display:flex;gap:20px;flex-wrap:wrap}
a{color:inherit;text-underline-offset:4px}nav a{text-decoration:none;color:var(--minor)}
nav a:hover,summary:hover,th button:hover{color:var(--new)}
h1,h2,h3,p{margin:0}
h1,h2{font-weight:620;letter-spacing:-.04em;line-height:1.15}
h1{font-size:clamp(33px,5.1vw,56px);margin:10px 0 16px}
h1 em{font-style:normal;color:var(--new)}
h2{font-size:clamp(22px,3vw,30px)}
h3,.muted,small,p,thead,label{color:var(--minor)}
p{max-width:84ch;line-height:1.6}
p strong{color:#e8eff7;font-weight:600}
section{margin:46px 0;scroll-margin-top:16px}
.eyebrow,.new,.gain,.card strong,.numbers tr td:nth-child(3){color:var(--new)}
.baseline{color:var(--old)}
.loss{color:var(--bad)}
.intro{margin:38px 0 28px}
.intro p{max-width:92ch}
.alert{padding:10px 16px;border-left:3px solid var(--bad);margin-top:16px;background:#282129;color:#ffcdb4;overflow-wrap:anywhere}
.heading{display:flex;align-items:baseline;justify-content:space-between;gap:12px 20px;flex-wrap:wrap;margin-bottom:12px}
h2 span{color:var(--minor);font-weight:400;font-size:.73em;padding-left:.5em;letter-spacing:0;display:inline-block}
button,select{font:inherit;color:inherit;cursor:pointer}
button{border:0;background:none;text-align:left;padding:0}
select,.export{border-radius:7px;border:1px solid #475765;padding:8px 13px;background:#192430;color:#eff4fa;font-size:14px;font-weight:560}
select:hover,.export:hover{border-color:var(--new)}
:focus-visible{outline:2px solid var(--new);outline-offset:3px}
label{font-size:13px;display:inline-flex;gap:9px;align-items:center;flex-wrap:wrap}
#overview{margin-top:34px}
#overview .heading{align-items:center}
#setup{max-width:none;font-size:14px}
#cards{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:20px 0 10px}
.card{background:linear-gradient(123deg,#1b2b35,var(--surface) 85%);border:1px solid var(--line);border-radius:12px;padding:18px}
.card strong{display:block;font-size:clamp(26px,3.3vw,36px);line-height:1.25;letter-spacing:-.04em;margin:8px 0 13px;font-weight:580}
.card strong small{font-size:16px;letter-spacing:0}
.card div{color:var(--old);display:flex;justify-content:space-between;align-items:baseline;gap:3px;flex-wrap:wrap;font-size:14px}
.card h3{font-size:14px;font-weight:500;line-height:1.3}
details{border-bottom:1px solid var(--line)}
summary{cursor:pointer;line-height:1.5;padding:13px 0;font-weight:550}
summary small{display:inline-block;float:right;font-weight:450;font-size:14px}
.note{font-size:14px;margin-bottom:15px}
table{width:100%;border-spacing:0;text-align:right;font-size:15px}
th,td{padding:10px 14px;vertical-align:middle;border-bottom:1px solid var(--line)}
thead th{background:#1b2531;padding-block:12px;font-weight:500}
thead th:first-child{border-top-left-radius:9px}
thead th:last-child{border-top-right-radius:9px}
th:first-child{text-align:left}
tbody th{font-weight:500}
td{white-space:nowrap}
.chart th:first-child{width:25%}
.chart th.bars{text-align:left}
.bars{width:35%;padding-inline:19px}
.mini{display:none}
.bars span{display:grid;gap:5px}
:is(.bars,.mini) i{display:block;border-radius:1px 3px 3px 1px;height:6px;max-width:100%}
:is(.bars,.mini) i:first-child{background:var(--old);opacity:.85}
:is(.bars,.mini) i:last-child{background:var(--new)}
.chart:not(.summary)>tbody>tr>td:nth-child(3){color:var(--old)}
.chart:not(.summary)>tbody>tr>td:nth-child(4){font-weight:600;color:var(--new)}
.chart>tbody>tr:hover{background:#19232f}
.chart>tbody>tr.selected{background:#16312f;box-shadow:inset 3px 0 var(--new)}
.chart button{font-weight:550;display:block;width:100%;padding:7px 1px}
.chart th:has(button){padding-block:3px}
.chart button b{font:400 13px ui-monospace,Consolas,monospace;color:var(--minor);margin-right:12px}
.chart button small{display:block;font-size:13px;font-weight:400;margin-top:3px}
.open::before{content:'+';display:inline-block;width:18px;color:var(--new)}
.open[aria-expanded=true]::before{content:'−'}
.open{scroll-margin-top:12px}
.summary th,.summary td{padding:9px 10px}
.summary thead{font-size:11px;letter-spacing:.03em}
.summary th:first-child{width:21%}
.summary td{font-size:14px}
.summary td>span{display:block;font-size:12px;font-weight:600;margin-top:3px}
.arrow{color:#8796aa}
#crossing{margin-top:12px}
#matrix{overflow:auto;padding-bottom:10px;scroll-padding-left:150px}
#matrix table{font-size:13px;border-spacing:3px}
#matrix th{font-size:12px;text-transform:none;letter-spacing:0;padding:5px 8px;white-space:nowrap;line-height:1.35}
#matrix th:first-child{position:sticky;left:0;background:#17202a;color:#c5d3e2}
#matrix td{border:0;padding:0}
#matrix button{display:block;width:100%;text-align:right}
#matrix button span{display:block;border-radius:4px;padding:8px;min-width:78px;background:var(--surface)}
#matrix button .gain{background:rgba(78,245,191,var(--fade))}
#matrix button .loss{background:rgba(255,131,70,var(--fade))}
#matrix button:hover{outline:1px solid currentColor}
.inventory tr:first-child{font-weight:650;background:#1a2934}
.inventory tr:first-child th{font-weight:650}
.inventory tr:nth-child(n+2):nth-child(-n+4) th{padding-left:2em;color:var(--minor)}
.inventory+.note{margin-top:14px}
.numbers{font-size:14px}
.numbers th:first-child{width:40%}
.numbers tbody th{color:#c6d3e2;font-weight:450}
.expanded{background:#151e29;padding:8px 20px 18px;white-space:normal}
.expanded td,.expanded th{padding-block:7px}
.files{font-size:13px;margin:10px 0;overflow-wrap:anywhere}
.method{border-top:1px solid var(--line);padding-top:32px}
.method p{margin:14px 0}
.method .specs{font-family:ui-monospace,Consolas,monospace;font-size:13px;overflow-wrap:anywhere;line-height:1.8}
footer{padding:20px 0 40px;border-top:1px solid var(--line)}
footer div{display:flex;gap:10px}
@media(max-width:1020px){
  .summary th,.summary td{padding-inline:6px}
  .summary td,.summary button{font-size:12px}
}
@media(max-width:850px){
  #cards{grid-template-columns:repeat(2,1fr)}
  .summary,.summary tbody{display:block}
  .summary thead{position:absolute;clip-path:inset(100%);height:1px;width:1px;overflow:hidden}
  .summary tbody tr{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));padding:6px 12px 12px;border-radius:10px;background:var(--surface);margin-bottom:10px;gap:4px 10px}
  .summary tbody th:first-child{width:100%;grid-column:1/-1}
  .summary tbody button,.summary tbody td{font-size:14px}
  .summary tbody button{display:flex;align-items:center;justify-content:space-between;gap:5px;flex-wrap:wrap}
  .summary tbody button small{margin-top:0}
  .summary tbody td{text-align:left;padding:4px;border:0}
  .summary tbody td:before{content:attr(data-label);font-size:12px;color:var(--minor)}
  .summary td>span{margin-top:0}
  .summary>tbody>tr:hover{background:#19232f}
  .bars{width:27%;padding-inline:10px}
  th,td{padding:9px}
  .chart th:first-child{width:31%}
}
@media(max-width:640px){
  body,table,.note{font-size:13px}
  section{margin:30px 0}
  header{padding:16px 0}
  .brand{font-size:13px}
  nav{gap:12px;font-size:12px}
  .intro{margin:25px 0}
  .heading{gap:10px}
  label{justify-content:space-between;width:100%}
  h2 span{font-size:15px}
  #cards{gap:8px}
  .card{padding:13px 11px}
  .card h3,.card div{font-size:12px}
  .card strong{font-size:24px;margin:7px 0 10px}
  .card strong small{font-size:12px}
  .bars{display:none}
  .mini{display:grid;gap:2px;margin:0 6px 6px}
  .mini i{height:3px}
  td,th{padding:9px 5px}
  .chart th:first-child,.numbers th:first-child{width:36%;white-space:normal}
  .chart button{line-height:1.35}
  .chart button small{font-size:11px}
  .chart button b{margin-right:5px;font-size:11px}
  .chart .open::before{width:13px}
  .chart button[data-setup]{padding-left:5px}
  .expanded{padding:0 0 10px}
  .numbers,summary small{font-size:12px}
  thead{font-size:10px;letter-spacing:.02em}
  .summary tbody tr{grid-template-columns:repeat(2,minmax(0,1fr))}
  .summary tbody th:first-child{width:100%}
  #matrix th:first-child{max-width:100px;white-space:normal}
  .inventory{font-size:12px}
  .inventory tr:nth-child(n+2):nth-child(-n+4) th{padding-left:.6em}
  .inventory th:first-child{overflow-wrap:anywhere}
}
@media(max-width:390px){
  td,th{padding-inline:3px}
  .inventory,.summary tbody td:before{font-size:11px}
  .summary tbody td{font-size:12px}
  .numbers,.chart{font-size:11px}
  .card strong{font-size:21px}
  .card h3,.card div{font-size:11px}
  .card{padding:11px 8px}
  .chart th:first-child,.numbers th:first-child{width:33%}
  select{max-width:76vw;font-size:13px}
}
`;

const view = display(metrics),
  first = profiles[0];
const setups = profiles.map((r) => `<option value="${r.id}">${escapeText(r.label)}</option>`).join('');
const choices = (room) =>
  Object.keys(metrics)
    .filter(
      (key) => !['frames', 'elapsedMs', 'gpuSamples'].includes(key) && (!room || key in first.rooms[0].v3),
    )
    .map((k) => `<option value="${k}">${metrics[k][0]}</option>`)
    .join('');
const pairs = sum(profiles.map((p) => p.trials.length));
const target = profiles.every((p) => p.msPerRoom === first.msPerRoom) ? first.msPerRoom : null;
const renderers = [...new Set(profiles.map((p) => p.settings.renderer))].join(' · ');
const versions = [...new Set(profiles.map((p) => p.settings.chrome))].join(' / ');
const snapshot = new Date(source.date).toLocaleDateString('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const inline = (object) => JSON.stringify(object).replaceAll('<', '\\u003c');

const label = process.env.BENCH_LABEL?.trim();
const html = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Alterro · v3 to v3.5 performance${label ? ' · ' + escapeText(label) : ''}</title><style>${css}</style></head>
<body>
<header><div class="brand">Alterro</div>
<nav aria-label="Report"><a href="#compare">Overview</a><a href="#overview">Setup</a><a href="#ranking">Rooms</a>${data.storage ? '<a href="#storage">Storage</a>' : ''}<a href="#method">Method</a><a href="#data">Data</a></nav></header>
<main>
<div class="intro">
  <div class="eyebrow">${snapshot} &nbsp; / &nbsp; ${pairs} paired trial${pairs === 1 ? '' : 's'} &nbsp; / &nbsp; 15 rooms${target ? view.duration(target) : ''}</div>
  <h1>Rendering performance <em>v3 → v3.5</em></h1>
  ${label ? '<p><strong>' + escapeText(label) + '</strong></p>' : ''}
  <p>Portrait and landscape tests use a mobile viewport and a throttled CPU on the same desktop GPU. They show how the builds compare under emulation. Performance on a phone will depend on its hardware.</p>
  ${pending.length ? `<p class="alert">Waiting for the matching run. Results exclude ${pending.join(', ')}.</p>` : ''}
</div>
<section id="compare">
  <div class="heading"><h2>All setups</h2><label>Compare <select id="profile-metric"><option value="summary">Key measurements</option>${choices(false)}</select></label></div>
  <p class="note"><strong>v3 → v3.5</strong> · <span class="gain">Teal means improvement</span> · <span class="loss">Orange means regression</span>. Higher draw rates and lower times are better. Changes in the share of slow intervals use percentage points (pp). Small differences can vary between runs.</p>
  <div id="profiles">${view.chart(profiles, 'summary', first.id)}</div>
  <details id="crossing">
    <summary>Compare all 15 rooms across setups</summary>
    <div class="heading"><p class="note">Select a change to see both measurements in that room.</p>
      <label>Change in <select id="matrix-metric">${choices(true)}</select></label></div>
    <div id="matrix" role="region" aria-label="Changes by room and setup" tabindex="0">${view.matrix(profiles, 'drawsPerSec')}</div>
  </details>
</section>
<section id="overview">
  <div class="heading"><h2>v3.5 results <span>compared with v3</span></h2><label>Viewport and preset <select id="profile">${setups}</select></label></div>
  <p id="setup">${view.setup(first)}</p>
  <div id="cards" aria-live="polite">${view.cards(first)}</div>
  <details><summary>All measurements, startup and late activity</summary><div id="measures">${view.comparison(first)}</div></details>
</section>
<section id="ranking">
  <div class="heading"><h2>Room comparison</h2><label>Setup <select id="room-profile">${setups}</select></label>
    <label>Rank by <select id="room-metric">${choices(true)}</select></label>
  </div>
  <p class="note">The largest slowdowns appear first. Expand a room for all measurements.</p>
  <div id="rooms">${view.chart(first.rooms, 'drawsPerSec', first.id, true)}</div>
</section>
<section>
  <div class="heading"><h2>Individual rounds <span id="trial-title">${escapeText(first.label)}</span></h2></div>
  <div id="trials">${view.rounds(first)}</div>
</section>
${storageSection(data.storage)}
<section class="method" id="method">
  <h2>How to read the results</h2>
  <p><strong>Builds.</strong> The v3 baseline is commit <code>${source.base.slice(0, 7)}</code>. The v3.5 working tree was frozen at the start of this suite. These measurements apply to the captured snapshots. Memory is measured separately.</p>
  <p><strong>Workload.</strong> Each pair covers the same viewport and preset in fresh headless Chrome sessions. The test visits all 15 rooms in order on Hard with seed 724, the “Run and gun” trait and “Weapon overcharge” ability. It includes room entry, combat, forced barrel explosions and selected ability triggers. Audio is disabled. Variations in combat timing can change the number of frames and effects.</p>
  <p><strong>Frame pacing.</strong> One draw here means one rendered frame. The rate equals 1,000 times the number of recorded intervals divided by their total duration in milliseconds. These are intervals between render starts, which can include browser scheduling. Draw calls count graphics commands issued per frame.</p>
  <p><strong>Aggregation.</strong> Only matched rounds contribute. All frame samples for a setup and version are pooled before calculating percentiles. For p99 the sorted sample index is floor(0.99 × (N − 1)), starting at zero. Slow intervals are strictly longer than 33.4 ms. Change is relative to v3, except percentage point differences and absolute changes from zero. Small differences may reflect run-to-run variation.</p>
  <p><strong>Timing.</strong> Render submission is elapsed time inside the renderer call, a subset of overall CPU work that can include waits. WebGL timer queries sample GPU elapsed time during play, including runs under CPU throttling. Command gaps can affect this measurement. A dash means no valid sample. The timers overlap and should not be added together.</p>
  <p><strong>Startup.</strong> Local Vite startup through menu readiness runs without CPU throttling. Gameplay throttling begins after the menu. Startup seconds and boot compiles are averages across runs. Late requests and shader compiles are totals after the initial warmup. Production builds, network conditions and real devices can differ.</p>
  <p class="specs">${escapeText(source.cpu.trim())} · Chrome ${escapeText(versions)}<br>${escapeText(renderers)}</p>
</section>
</main>
<footer id="data"><div><button class="export" id="csv">Timing CSV</button><button class="export" id="json">All results as JSON</button></div><a href="#compare">Back to overview ↑</a></footer>
<script id="results" type="application/json">${inline(data)}</script>
<script>
${escapeText.toString()}
${display.toString()}
(${interact.toString()})(JSON.parse(document.getElementById('results').textContent),${inline(metrics)});
</script>
</body></html>`;
await writeFile(join(dir, 'index.html'), html);
if (process.argv.includes('--json')) console.log(JSON.stringify(data));
else {
  console.table(
    profiles.flatMap((p) =>
      ['v3', 'v35'].map((key) => {
        const row = p[key];
        return {
          setup: p.label,
          pairs: p.trials.length,
          ...(p.msPerRoom === undefined ? {} : { msPerRoom: p.msPerRoom ?? 'varies' }),
          version: key === 'v3' ? 'v3' : 'v3.5',
          drawsPerSec: +row.drawsPerSec.toFixed(2),
          frames: row.frames,
          p99ms: +row.gapP99.toFixed(2),
          slow: row.over33,
          slowPct: +row.over33Pct.toFixed(2),
          gpu50: row.gpuP50?.toFixed(2),
          gpu95: row.gpuP95?.toFixed(2),
          submit50: row.submitP50.toFixed(2),
          calls: row.callsP50,
          triangles: row.trianglesP50,
          bootSec: row.bootSec.toFixed(2),
          lateLoads: row.lateLoads,
          lateCompiles: row.lateCompiles,
        };
      }),
    ),
  );
  if (data.storage) {
    console.log('Mobile preset · requested WebGL storage in MiB');
    console.table(
      data.storage.rows.map(({ name, v3Bytes, v35Bytes, changeBytes }) => ({
        measurement: name,
        v3: (v3Bytes / 1048576).toFixed(2),
        'v3.5': (v35Bytes / 1048576).toFixed(2),
        delta: (changeBytes / 1048576).toFixed(2),
      })),
    );
  }
  console.log(`${pairs} trial pair(s) in ${dir}/index.html`);
  if (pending.length) console.log('Unpaired captures excluded', pending);
}
