import { play } from './harness.mjs';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// Real rAF intervals including first use, room loads, maximum overhead and
// forced bursts. Set STRESS_ROOM9=1 to isolate the moving crossfire test.
// Example: STRESS_ROOM9=1 BENCH_WIDTH=3840 BENCH_HEIGHT=2160 npm run test:performance
const stress = process.env.STRESS_ROOM9 === '1';
const width = Number(process.env.BENCH_WIDTH ?? 1600);
const height = Number(process.env.BENCH_HEIGHT ?? 900);
const mobile = process.env.BENCH_MOBILE === '1';
const deviceScaleFactor = Number(process.env.BENCH_DPR ?? 1);
const cpu = Number(process.env.BENCH_CPU ?? 1);
const preset = process.env.BENCH_MODE;
const output = process.env.BENCH_REPORT;
const root = resolve(process.env.BENCH_ROOT || '.');
if (preset && !['mobile', 'light', 'performance', 'balanced'].includes(preset))
  throw Error('Invalid BENCH_MODE');
if (!Number.isFinite(cpu) || cpu < 1) throw Error('BENCH_CPU must be at least 1');
const init = preset
  ? {
      content: `performance.setResourceTimingBufferSize(4096);
      localStorage.setItem('alterro-v3-graphics', ${JSON.stringify(preset)})`,
    }
  : undefined;
console.log({ width, height, mobile, deviceScaleFactor, gameplayCpuSlowdown: cpu });
await play(
  { width, height },
  false,
  async (p) => {
    // Throttle only after the menu is ready. This models main-thread pressure
    // during play. The GPU and browser are still those of the host computer.
    if (cpu > 1) {
      const cdp = await p.context().newCDPSession(p);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
    }
    if (stress) await p.mouse.click(10, 10);
    const report = await p.evaluate(
      async ({ duration, relic, stress, detailed }) => {
        const { ENEMIES } = await import('/src/data/enemies.ts');
        if (stress) await document.documentElement.requestFullscreen().catch(() => {});
        const a = window.__alterro,
          s = a.stage,
          r = s.renderer,
          gl = r.getContext();
        const gpu = gl.getExtension('WEBGL_debug_renderer_info');
        const renderer = gpu ? gl.getParameter(gpu.UNMASKED_RENDERER_WEBGL) : 'Unknown GPU';
        const next = () => new Promise((resolve) => requestAnimationFrame(resolve));
        const boot = Math.round(performance.now());
        for (let i = 0; i < 20; i++) await next();
        const compiled = window.compiles;
        const resources = () =>
          performance
            .getEntriesByType('resource')
            .filter(({ name }) =>
              /\.(glb|svg|png|jpe?g|webp|ktx2|avif|ogg|bin|wasm|woff2?)(?:\?|$)/i.test(name),
            ).length;
        const loaded = resources();
        const downloads = performance
          .getEntriesByType('resource')
          .filter((e) => /\.(avif|glb|webp|png|jpe?g|wasm)\b/i.test(e.name))
          .map((e) => [new URL(e.name).pathname, e.encodedBodySize]);
        const slow = [];
        const hitches = [];
        const observer = new PerformanceObserver((entries) => {
          for (const e of entries.getEntries()) {
            if (e.startTime < boot) continue;
            hitches.push({
              start: Math.round(e.startTime - boot),
              ms: Math.round(e.duration),
              block: Math.round(e.blockingDuration),
              scripts: e.scripts
                .map((s) => s.sourceFunctionName + ' ' + Math.round(s.duration) + 'ms')
                .join(', '),
            });
          }
        });
        if (PerformanceObserver.supportedEntryTypes.includes('long-animation-frame'))
          observer.observe({ type: 'long-animation-frame' });
        // Measure actual render starts, including frames between simulation ticks.
        let drawAt = 0;
        const timer = detailed && gl.getExtension('EXT_disjoint_timer_query_webgl2');
        const query = timer ? gl.createQuery() : null;
        let pending,
          frame,
          queryAt = 0;
        const samples = [];
        const render = s.render.bind(s);
        s.render = (...args) => {
          drawAt = performance.now();
          if (query && pending && gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
            if (!gl.getParameter(timer.GPU_DISJOINT_EXT))
              pending.gpu = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
            pending = null;
          }
          const measure = query && !pending && drawAt >= queryAt;
          if (measure) gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
          render(...args);
          if (detailed) {
            frame = {
              submit: performance.now() - drawAt,
              draws: r.info.render.calls,
              triangles: r.info.render.triangles,
            };
            if (measure) {
              gl.endQuery(timer.TIME_ELAPSED_EXT);
              pending = frame;
              queryAt = drawAt + 62;
            }
          }
        };
        const all = [];
        const impacts = [];
        let hitCount = 0;
        const records = [];
        await next();
        let before = drawAt || performance.now(),
          observed = drawAt;
        const first = stress ? 9 : 1;
        for (let n = first; n <= (stress ? 9 : 15); n++) {
          const count = window.compiles;
          const programs = new Set(r.info.programs.map((p) => p.id));
          const started = performance.now();
          if (n === first) a.beginRun(relic, 'runandgun', 724, 'hard');
          const g = a.game;
          if (n !== 1) g.loadRoom(n);
          const load = performance.now() - started;
          // Track the impact frame plus two frames of presentation latency.
          if (n === first) {
            const impact = g.shots.impact.bind(g.shots);
            g.shots.impact = (...args) => {
              hitCount++;
              return impact(...args);
            };
          }
          let hits = hitCount;
          let watch = 0;
          g.invulnT = 90;
          g.playerPos.set(0, 0, 4);
          s.snapCamera(4);
          if (n === 1) g.encounter.entrance = 0.1;
          const times = [],
            draws = [];
          let peakShots = 0,
            peakTriangles = 0;
          if (stress) {
            Object.assign(g.stats, {
              multishot: 3,
              fireRate: 3.36,
              pierce: 1,
              ricochet: 1,
              burnDps: 6,
              critChance: 0.3,
            });
            const ids = [
              'spitter',
              'polyp',
              'ram',
              'spitter',
              'wretch',
              'spitter',
              'polyp',
              'fireRam',
              'wretch',
              'ram',
              'wretch',
              'spitter',
            ];
            for (const [i, id] of ids.entries()) {
              const angle = (2 * Math.PI * i) / ids.length;
              const e = g.spawnEnemy(ENEMIES[id], 8 * Math.cos(angle), 7 * Math.sin(angle));
              e.hp = e.maxHp = 2500;
            }
            // The comparison remains reproducible with no keyboard focus.
            g.input.move = () => {
              const elapsed = g.stats2.timeSec - entryTime;
              const x = 6 * Math.sin(elapsed * 1.25) - g.playerPos.x;
              const z = 6 * Math.cos(elapsed) - g.playerPos.z;
              const dx = Math.abs(x) > 0.32 ? Math.sign(x) : 0;
              const dz = Math.abs(z) > 0.32 ? Math.sign(z) : 0;
              const k = dx && dz ? Math.SQRT1_2 : 1;
              return { x: k * dx, z: k * dz };
            };
          }
          const entryTime = g.stats2.timeSec;
          const initialUses = g.stats2.ultUses;
          let upgradeAt = 0,
            cards = 0;
          let burst = false;
          while (performance.now() - started < duration || times.length < 15) {
            await next();
            const t = drawAt;
            if (t === observed) {
              if (a.mode === 'upgrade' && performance.now() - upgradeAt >= 260) {
                document.querySelector('.wheel-card').click();
                upgradeAt = 0;
                cards++;
                before = performance.now();
              }
              continue;
            }
            observed = t;
            if (t - before > 20)
              slow.push({
                room: n,
                ms: Math.round(t - before),
                at: Math.round(performance.now() - started),
                frame: times.length,
              });
            peakShots = Math.max(peakShots, g.shots.projectiles.length);
            peakTriangles = Math.max(peakTriangles, r.info.render.triangles);
            draws.push(r.info.render.calls);
            if (hits !== hitCount) {
              hits = hitCount;
              watch = 3;
            }
            if (watch > 0) {
              impacts.push(t - before);
              watch--;
            }
            times.push(t - before);
            if (detailed)
              samples.push(Object.assign(frame, { room: n, gap: t - before, burst, at: t - started }));
            before = t;
            if (a.mode === 'upgrade') {
              if (!upgradeAt) upgradeAt = t;
              if (t - upgradeAt > 260 || performance.now() - started >= duration) {
                document.querySelector('.wheel-card').click();
                upgradeAt = 0;
                cards++;
              }
            }
            if (a.mode !== 'active' && a.mode !== 'upgrade') throw Error('Unexpected game mode ' + a.mode);

            if (a.mode === 'active' && !burst && performance.now() - started > duration * 0.58) {
              burst = true;
              for (const d of [...g.destructibles]) if (d.kind === 'barrel') g.damageDestructible(d, 100);
              if (stress || n === 15 || n === 4 || n === 11) {
                g.ultCharge = g.ultChargeNeed;
                a.input.ultimatePressed = true;
              }
              if (n === 13) g.stage.zap(g.playerPos, g.playerPos.clone().setX(7), 0xffd118);
            }
          }
          const active = g.stats2.timeSec - entryTime;
          if (g.paused || active < duration / 2000) throw Error('Simulation stopped during room ' + n);
          all.push(...times);
          const ordered = [...times].sort((a, b) => a - b);
          draws.sort((a, b) => a - b);
          const pct = (q) => +ordered[Math.floor((ordered.length - 1) * q)].toFixed(2);
          records.push({
            room: n,
            medianDraws: draws[Math.floor(draws.length / 2)],
            peakShots,
            peakTriangles,
            loadMs: +load.toFixed(2),
            frames: times.length,
            active: +active.toFixed(2),
            ultimates: g.stats2.ultUses - initialUses,
            cards,
            p50: pct(0.5),
            p99: pct(0.99),
            max: pct(1),
            over33: times.filter((t) => t > 33.4).length,
            shaders: window.compiles - count,
            programs: r.info.programs.length,
            newPrograms: r.info.programs.filter((p) => !programs.has(p.id)).map((p) => p.name),
            geo: r.info.memory.geometries,
            tex: r.info.memory.textures,
          });
        }
        all.sort((a, b) => a - b);
        impacts.sort((a, b) => a - b);
        observer.disconnect();
        if (query) gl.deleteQuery(query);
        const frames = all.length;
        const overall = {
          frames,
          hits: hitCount,
          impactP99: impacts[Math.floor(impacts.length * 0.99)]?.toFixed(2),
          impactMax: impacts.at(-1)?.toFixed(2),
          p50: all[Math.floor(frames * 0.5)].toFixed(2),
          p99: all[Math.floor(frames * 0.99)].toFixed(2),
          max: all.at(-1).toFixed(2),
          over33: all.filter((d) => d > 33.4).length,
        };
        return {
          renderer,
          msPerRoom: duration,
          samples,
          downloads,
          gpuTimer: !!timer,
          canvas: [gl.drawingBufferWidth, gl.drawingBufferHeight],
          graphics: { preset: s.preset, world: [s.worldSize.width, s.worldSize.height], aa: s.aaMode },
          boot,
          compiled,
          lateLoads: resources() - loaded,
          overall,
          hitches,
          slow,
          extra: window.compiles - compiled,
          records,
        };
      },
      {
        stress,
        detailed: !!output,
        duration: +(process.env.MS_PER_ROOM || (stress ? 24000 : 3400)),
        relic: process.env.RELIC === 'deadhand' ? 'deadhand' : 'overload',
      },
    );
    console.log(
      report.renderer,
      report.graphics,
      'boot',
      report.boot,
      'ms, shaders at boot',
      report.compiled,
      'late asset requests',
      report.lateLoads,
      'extra shaders',
      report.extra,
    );
    console.table(report.records);
    console.log('Frame intervals in ms', report.overall, 'Slow frames', report.slow.slice(0, 20));
    if (report.hitches.length) console.table(report.hitches.slice(0, 20));
    // Do not leave a failed capture that the paired runner can mistake for
    // a completed round on resume.
    if (!report.records.some((r) => r.ultimates > 0)) throw Error('Relic activation was not measured');
    if (report.lateLoads) throw Error('New visual asset requests during gameplay');
    if (report.extra) throw Error('Shader compilation after startup');
    if (output) {
      if (preset && (report.graphics.preset !== preset || report.graphics.aa !== 'off'))
        throw Error('Unexpected graphics settings');
      await writeFile(
        output,
        JSON.stringify({
          width,
          height,
          mobile,
          deviceScaleFactor,
          cpu,
          chrome: p.context().browser().version(),
          ...report,
        }),
      );
    }
  },
  { root, audio: stress, mobile, deviceScaleFactor, init },
);
