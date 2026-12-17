import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

// No WebGL or hardware audio device needed. Load modules from the checkout
// in an isolated browser context with no prior player settings.
const server = await createServer({
  configFile: false, logLevel: 'error', cacheDir: 'node_modules/.vite-mix',
  server: { host: '127.0.0.1', port: 0, hmr: false },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.text().startsWith('Audio:')) errors.push(m.text());
  });
  await page.goto(server.resolvedUrls.local[0] + 'tools/audio-review.html');
  const report = await page.evaluate(async () => {
    const { loadBank, render, sampleRate, scenes, seed, warningMargin } = await import('/tools/audio-scenes.mjs');
    const { buffers, clips, families, suggested } = await loadBank();
    const results = {};
    const warning = {};
    for (const [name, events] of Object.entries(scenes)) {
      const first = await render(buffers, events);
      const { metrics, voices } = first;
      if (name === 'crossfire') warning[seed] = await warningMargin(buffers, first, seed);
      const flat = await render(buffers, events, { flat: true });
      const variants = {};
      for (const audioSeed of [1, 5, 2026]) {
        const normal = await render(buffers, events, { audioSeed });
        if (name === 'crossfire') warning[audioSeed] = await warningMargin(buffers, normal, audioSeed);
        const bypass = await render(buffers, events, { audioSeed, flat: true });
        variants[audioSeed] = { metrics: normal.metrics, flat: bypass.metrics };
      }
      results[name] = { metrics, flat: flat.metrics, variants, voices };
    }
    const origin = { x: 0, z: 0 }, left = { x: -8, z: 0 }, right = { x: 8, z: 0 };
    const single = async (cue, at, listener = origin) =>
      (await render(buffers, [[0, cue, at]], { listener, seconds: 2 })).metrics;
    const probes = {
      left: await single('mortarShot', left),
      right: await single('mortarShot', right),
      translated: await single('mortarShot', origin, left),
      near: await single('mortarShot', { x: 0, z: -2 }),
      far: await single('mortarShot', { x: 0, z: -20 }),
      nearHit: await single('hit', { x: 0, z: -2 }),
      farHit: await single('hit', { x: 0, z: -20 }),
    };
    const collision = await render(buffers, [
      [0, 'explosion', left], [0, 'slamWarn', right], [0, 'slamWarn', left],
      [0.02, 'slamWarn', left], [0.02, 'hurt'], [0.03, 'uiSelect'], [0.04, 'shot'],
    ]);
    const repeat = await render(buffers, scenes.crossfire);
    if (JSON.stringify([repeat.metrics, repeat.voices]) !==
        JSON.stringify([results.crossfire.metrics, results.crossfire.voices]))
      throw Error('Crossfire replay changed');
    const rawHit = await render(buffers, [[0, 'hit', { x: 0, z: -2 }]], { rawHits: true, seconds: 2 });
    const { default: trims } = await import('/src/core/impact-trims.json');
    return {
      sampleRate, seed, probes, warning, collision: collision.voices, scenes: results, families, clips,
      trims, suggested, rawHit: rawHit.metrics,
    };
  });
  assert.deepEqual(errors, []);
  await mkdir('shots/audio', { recursive: true });
  await writeFile('shots/audio/mix.json', JSON.stringify(report, null, 2) + '\n');
  const rows = Object.entries(report.suggested).map(([file, info]) =>
    `  "${file}": { "skipMs": ${info.skipMs}, "trimDb": ${info.trimDb} }`);
  await writeFile('shots/audio/impact-trims.json', '{\n' + rows.join(',\n') + '\n}\n');
  console.log(Object.keys(report.clips).length, 'effects · seed', report.seed, '· shots/audio/mix.json');
  console.table(Object.fromEntries(Object.entries(report.scenes).map(([name, { metrics, flat }]) =>
    [name, { ...metrics, flatPeakDbfs: flat.peakDbfs }])));
  console.log('Crossfire · right warning relative to competing effects, first 200 ms');
  console.table(report.warning);
  console.log('Families with >6 dB raw spread in loudest 50 ms RMS');
  console.table(Object.fromEntries(Object.entries(report.families).filter(([, f]) => f.spreadDb > 6)));

  const { left, right, translated, near, far, nearHit, farHit } = report.probes;
  assert(left.rightMinusLeftDb < -6 && right.rightMinusLeftDb > 6, 'Left/right localization');
  assert(Math.abs(left.rightMinusLeftDb + right.rightMinusLeftDb) < 0.1, 'Mirrored balance');
  assert(Math.abs(left.rmsDbfs - right.rmsDbfs) < 0.1, 'Mirrored power');
  assert.deepEqual(translated, right, 'Listener-relative origin');
  assert(Math.abs(near.rightMinusLeftDb) < 0.1 && Math.abs(far.rightMinusLeftDb) < 0.1, 'Centered X');
  assert(Math.abs(near.rmsDbfs - far.rmsDbfs - 6) < 0.1, 'Warning attenuation');
  assert(Math.abs(nearHit.rmsDbfs - farHit.rmsDbfs - 16) < 0.1, 'Detail attenuation');
  assert(nearHit.peakMs < report.rawHit.peakMs && nearHit.peakDbfs < report.rawHit.peakDbfs,
    'Seeded hot impact should start earlier at a lower peak');
  for (const [file, { skipMs, trimDb }] of Object.entries(report.trims)) {
    const clip = report.clips[file];
    assert(clip && skipMs >= 0 && skipMs <= clip.belowMinus40Ms && skipMs < clip.onsetMs,
      file + ' trim would cut the attack');
    assert(Number.isFinite(trimDb) && trimDb <= 0, file + ' invalid trim');
  }
  assert(report.families.hitLight.trimmedSpreadDb <= 6, 'Light-hit variant spread');
  assert(report.families.hitLight.trimmedMaxOnsetMs <= 100, 'Late light-hit onset');
  const { collision } = report;
  assert.deepEqual(collision.map((v) => v.name),
    ['hitHeavy', 'clank', 'roar', 'clank', 'clank', 'hitHeavy', 'grunt', 'select', 'shot']);
  assert(collision[3].pan > 0 && collision[4].pan < 0, 'Opposing warnings must survive debris');
  assert(collision.slice(5).every((v) => v.pan === null), 'Player and UI bypass spatialization');
  // Technical reference for seed 724. Revisit after listening when changing
  // a scene intentionally. Use headroom and voice budgets across all seeds.
  const reference = {
    bearings: { starts: 5, rms: -33.5, maxVoices: 2 },
    crossfire: { starts: 20, rms: -26.7, maxVoices: 12 },
    overcharge: { starts: 66, rms: -22.6, maxVoices: 15 },
    salvo: { starts: 40, rms: -24.7, maxVoices: 20 },
  };
  for (const [name, scene] of Object.entries(report.scenes)) {
    const ref = reference[name];
    assert.equal(scene.metrics.starts, ref.starts, name + ' attack count changed');
    assert(Math.abs(scene.metrics.rmsDbfs - ref.rms) < 1.5, name + ' level moved by 1.5 dB or more');
    assert(scene.voices.every((v) => v.end <= 12), name + ' tail was truncated');
    for (const [seed, take] of Object.entries({ [report.seed]: scene, ...scene.variants })) {
      for (const mode of ['metrics', 'flat']) {
        const label = `${name} (seed ${seed}, ${mode})`;
        const m = take[mode];
        assert(m.peakDbfs < 0, label + ' sample overload');
        assert(m.maxVoices <= ref.maxVoices, label + ' voice budget exceeded');
        assert(m.monoLossDb < 3, label + ' lost 3 dB or more in mono');
      }
    }
  }
  console.log('Stereo, distance, protected cues, seeded replay and sample peaks passed');
} finally {
  await browser?.close();
  await server.close();
}
