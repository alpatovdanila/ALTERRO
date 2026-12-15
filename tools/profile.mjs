import { play } from './harness.mjs';
import assert from 'node:assert/strict';

// Every invocation launches a fresh browser profile. Real Web Audio remains
// connected to the destination. Chrome mutes the test's final device output.
const duration = Number(process.env.BENCH_MS || 45000);
const room = Number(process.env.BENCH_ROOM || 10);
const preset = process.env.BENCH_MODE || 'balanced';
const natural = process.env.NATURAL === '1';
const panel = process.env.F3 !== '0';
const viewport = {
  width: Number(process.env.BENCH_WIDTH || 3840),
  height: Number(process.env.BENCH_HEIGHT || 2160),
};
const init = {
  content: `
  localStorage.setItem('alterro-v3-graphics',${JSON.stringify(preset)});
  const browserRandom = crypto.getRandomValues.bind(crypto);
  crypto.getRandomValues = (out) => out instanceof Uint32Array && out.length === 1 ? out.fill(724) : browserRandom(out);
  window.voices=0;
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function(...args) {
    window.voices++;
    return start.apply(this,args);
  };
`,
};

await play(
  viewport,
  false,
  async (p) => {
    const boot = await p.evaluate(async () => {
      await document.documentElement.requestFullscreen();
      return {
        ms: Math.round(performance.now()),
        compiles: window.compiles,
        clips: window.__alterro.sfx.buffers.size,
      };
    });
    for (const selector of ['[data-id="overload"]', '[data-id="runandgun"]', '[data-mode="hard"]'])
      await p.locator(selector).click();
    if (panel) await p.keyboard.press('F3');
    await p.evaluate(() => {
      const a = window.__alterro,
        stage = a.stage,
        render = stage.render.bind(stage);
      const start = performance.now(),
        rows = [];
      const resources = () =>
        performance
          .getEntriesByType('resource')
          .filter((e) => /\.(avif|glb|png|ogg|bin|woff2|wasm)\b/.test(e.name)).length;
      const loaded = resources();
      let before = 0,
        mode = '',
        lastDamage = 0,
        impact = 0;
      stage.render = (...args) => {
        const t = performance.now(),
          g = a.game;
        const active = a.mode === 'active' && !g.over;
        if (g && g.stats2.damageDealt > lastDamage) impact = 3;
        if (active && mode === 'active')
          rows.push({
            gap: t - before,
            hit: impact > 0,
            bolts: g.shots.projectiles.length,
            enemies: g.enemies.length,
            at: t - start,
            voices: window.voices,
          });
        if (active && impact > 0) impact--;
        mode = active ? 'active' : a.mode;
        before = t;
        lastDamage = g?.stats2.damageDealt ?? 0;
        render(...args);
      };
      window.bench = () => {
        const g = a.game;
        function stats(data) {
          const sorted = data.map((x) => x.gap).sort((a, b) => a - b);
          const pct = (q) => Number((sorted[Math.floor((sorted.length - 1) * q)] ?? 0).toFixed(2));
          return {
            count: sorted.length,
            p50: pct(0.5),
            p99: pct(0.99),
            max: pct(1),
            over33: sorted.filter((ms) => ms > 33).length,
          };
        }
        const spans = [];
        for (let t = 0; t < performance.now() - start; t += 5000)
          spans.push(stats(rows.filter((r) => r.at >= t && r.at < t + 5000)));
        const activeMs = rows.reduce((acc, r) => acc + r.gap, 0);
        return {
          display: [stage.renderer.domElement.width, stage.renderer.domElement.height],
          world: [stage.worldSize.width, stage.worldSize.height],
          fullscreen: !!document.fullscreenElement,
          audio: a.sfx.ctx.state,
          voices: window.voices,
          activeMs: Math.round(activeMs),
          sim: g.stats2.timeSec,
          fps: +((1000 * rows.length) / activeMs).toFixed(1),
          all: stats(rows),
          impact: stats(rows.filter((r) => r.hit)),
          combat: stats(rows.filter((r) => r.enemies > 0)),
          injuries: g.stats.maxHp - g.playerHp,
          peakBolts: Math.max(...rows.map((x) => x.bolts)),
          ...g.stats2,
          spans,
          hitches: rows.filter((r) => r.gap > 33).slice(0, 8),
          compiles: window.compiles,
          late: resources() - loaded,
        };
      };
    });
    await p.locator('#begin-btn').click();
    if (!natural)
      await p.evaluate(() => {
        // Match the upgraded room 10 build. Boost HP so the test can take hits,
        // fire, kill, loot, and level up without an early game-over.
        const g = window.__alterro.game;
        Object.assign(g.stats, {
          multishot: 2,
          fireRate: 3.86,
          pierce: 1,
          ricochet: 1,
          burnDps: 6,
          critChance: 0.3,
          maxHp: 2000,
        });
        g.level = 12;
        g.playerHp = g.stats.maxHp;
        g.ultCharge = g.ultChargeNeed;
        for (const e of g.enemies) e.hp = e.maxHp *= 8;
      });
    const held = new Set();
    async function move(keys) {
      for (const key of held)
        if (!keys.includes(key)) {
          await p.keyboard.up(key);
          held.delete(key);
        }
      for (const key of keys)
        if (!held.has(key)) {
          await p.keyboard.down(key);
          held.add(key);
        }
    }
    let paused = false,
      activations = 0;
    const began = performance.now();
    while (performance.now() - began < duration) {
      const t = (performance.now() - began) / 1000;
      const { x, z, ready, mode, clear } = await p.evaluate(() => {
        const a = window.__alterro,
          g = a.game;
        return { x: g.playerPos.x, z: g.playerPos.z, ready: g.ultReady, mode: a.mode, clear: g.roomCleared };
      });
      if (mode === 'results') break;
      if (mode === 'upgrade') {
        await p.keyboard.press('Digit1');
        await p.waitForTimeout(100);
        continue;
      }
      if (!paused && mode === 'active' && t > duration * 0.00035) {
        await move('');
        await p.keyboard.press('Escape');
        await p.waitForTimeout(1050);
        if (await p.locator('#resume-btn').isVisible()) await p.locator('#resume-btn').click();
        paused = true;
        continue;
      }
      if (ready && t > duration * 0.00052 + activations * 14) {
        await p.keyboard.press('Space');
        activations++;
      }
      const dx = (clear ? 0 : 6 * Math.sin(t * 1.25)) - x;
      const dz = (clear ? -15 : 6 * Math.cos(t)) - z;
      await move(
        (Math.abs(dx) < 0.38 ? '' : dx < 0 ? 'a' : 'd') + (Math.abs(dz) < 0.38 ? '' : dz < 0 ? 'w' : 's'),
      );
      await p.waitForTimeout(85);
    }
    await move('');
    const report = await p.evaluate(() => window.bench());
    console.log({ boot, startRoom: room, preset, panel, natural, ...report });
    assert.equal(report.audio, 'running');
    assert.equal(boot.clips, 80);
    assert(report.fullscreen && report.voices > 10 && report.impact.count > 0);
    assert.equal(report.late, 0);
    assert.equal(report.compiles, boot.compiles);
  },
  { audio: true, entry: '?room=' + room, init, deviceScaleFactor: Number(process.env.BENCH_DPR || 1) },
);
