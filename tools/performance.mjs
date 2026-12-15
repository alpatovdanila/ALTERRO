import { play } from './harness.mjs';

// Real rAF intervals including first use, room loads, maximum overhead and
// forced bursts. Dev server and headless Chrome, no audio or GPU timer stalls.
const width = Number(process.env.BENCH_WIDTH ?? 1600);
const height = Number(process.env.BENCH_HEIGHT ?? 900);
console.log('Viewport', width, height);
await play({ width, height }, false, async (p) => {
  const report = await p.evaluate(
    async ({ duration, relic }) => {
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
          .filter(({ name }) => /\.(glb|svg|png|jpe?g|webp|ktx2|woff2?)(?:\?|$)/i.test(name)).length;
      const loaded = resources();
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
      const all = [];
      const impacts = [];
      let hitCount = 0;
      const records = [];
      let before = await next();
      for (let n = 1; n <= 15; n++) {
        const count = window.compiles;
        const programs = new Set(r.info.programs.map((p) => p.id));
        const started = performance.now();
        if (n === 1) a.beginRun(relic, 'runandgun', 724, 'hard');
        const g = a.game;
        if (n !== 1) g.loadRoom(n);
        const load = performance.now() - started;
        // Track the impact frame plus two frames of presentation latency.
        if (n === 1) {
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
        const times = [];
        const entryTime = g.stats2.timeSec;
        const initialUses = g.stats2.ultUses;
        let upgradeAt = 0,
          cards = 0;
        let burst = false;
        while (performance.now() - started < duration || times.length < 15) {
          const t = await next();
          if (t - before > 20)
            slow.push({
              room: n,
              ms: Math.round(t - before),
              at: Math.round(performance.now() - started),
              frame: times.length,
            });
          if (hits !== hitCount) {
            hits = hitCount;
            watch = 3;
          }
          if (watch > 0) {
            impacts.push(t - before);
            watch--;
          }
          times.push(t - before);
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
            if (n === 15 || n === 4 || n === 11) {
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
        const pct = (q) => +ordered[Math.floor((ordered.length - 1) * q)].toFixed(2);
        records.push({
          room: n,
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
      duration: +(process.env.MS_PER_ROOM || 3400),
      relic: process.env.RELIC === 'deadhand' ? 'deadhand' : 'overload',
    },
  );
  console.log(
    report.renderer,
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
  if (!report.records.some((r) => r.ultimates > 0)) throw Error('Relic activation was not measured');
  if (report.lateLoads) throw Error('New visual asset requests during gameplay');
  if (report.extra) throw Error('Shader compilation after startup');
});
