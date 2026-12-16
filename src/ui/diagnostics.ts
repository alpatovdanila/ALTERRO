import { FrameLog } from './frame-log';
import type { Game } from '../game/game';
import type { Stage } from '../render/scene';
import type { Input } from '../core/input';

// Frame and GPU timing are dormant unless F3 is visible.
export function diagnostics(stage: Stage, input: Input, invalidate: () => void) {
  const presets = [
    { id: 'balanced', label: 'Баланс' },
    { id: 'performance', label: 'Скорость' },
    { id: 'light', label: 'Лёгкий' },
  ];
  let preset = 1; // Start in «Скорость» unless the player picked a profile.
  try {
    const saved = localStorage.getItem('alterro-v3-graphics');
    // "Без лимита" used exactly the same renderer as Balanced. Carry its
    // per-preset AA preference over once when upgrading an existing browser.
    if (saved === 'native') {
      const previous = localStorage.getItem('alterro-v3-aa-native');
      localStorage.setItem('alterro-v3-aa-balanced', previous === 'off' ? 'off' : 'on');
      localStorage.setItem('alterro-v3-graphics', 'balanced');
    }
    const index = presets.findIndex((entry) => entry.id === (saved === 'native' ? 'balanced' : saved));
    if (index >= 0) preset = index;
  } catch {
    /* session only */
  }
  const aa = presets.map(({ id }) => {
    try {
      const value = localStorage.getItem('alterro-v3-aa-' + id);
      if (value === 'on' || value === 'off') return value === 'on';
    } catch {
      /* session only */
    }
    return id === 'balanced';
  });
  const apply = () => stage.setPreset(presets[preset].id, aa[preset]);
  apply();
  const perfEl = document.getElementById('perf')!;
  const glCtx = stage.renderer.getContext() as WebGL2RenderingContext;
  const timerExt = glCtx.getExtension('EXT_disjoint_timer_query_webgl2') as {
    TIME_ELAPSED_EXT: number;
    GPU_DISJOINT_EXT: number;
  } | null;
  // Keep the most recent two seconds of frame intervals, including frames
  // with no simulation tick. CPU and GPU durations alone miss pacing stalls.
  const intervals = new Float32Array(1024);
  const recent = new Float32Array(intervals.length);
  let cursor = 0;
  let previous = 0;
  let elapsed = 0;
  let frames = 0;
  let simTicks = 0;
  let cpu = 0;
  let peakCpu = 0;
  let enabled = false;
  const log = new FrameLog();

  // One reusable, asynchronous query. Never wait for the GPU or accumulate
  // pending timers if the driver is behind.
  let query: WebGLQuery | null = null;
  let pending = false;
  let gpuMs: number | null = null;
  let nextQuery = 0;

  function reset() {
    previous = elapsed = frames = simTicks = cpu = peakCpu = cursor = nextQuery = 0;
    intervals.fill(0);
    if (query) glCtx.deleteQuery(query);
    query = null;
    pending = false;
    gpuMs = null;
  }
  document.addEventListener('visibilitychange', reset);

  function measure(start: number, ticks: number, draw: () => void, game: Game | null) {
    if (!enabled) return draw();
    if (timerExt && start >= nextQuery) {
      query ??= glCtx.createQuery();
      if (query && pending && glCtx.getQueryParameter(query, glCtx.QUERY_RESULT_AVAILABLE)) {
        const disjoint = glCtx.getParameter(timerExt.GPU_DISJOINT_EXT);
        gpuMs = disjoint ? null : glCtx.getQueryParameter(query, glCtx.QUERY_RESULT) / 1e6;
        pending = false;
      }
      if (query && !pending) {
        glCtx.beginQuery(timerExt.TIME_ELAPSED_EXT, query);
        draw();
        glCtx.endQuery(timerExt.TIME_ELAPSED_EXT);
        pending = true;
        nextQuery = start + 100;
      } else draw();
    } else draw();

    const dt = start - previous;
    const first = !previous;
    previous = start;
    const cpuMs = performance.now() - start;
    if (game) log.record(game, start, first ? 0 : dt, cpuMs, gpuMs, ticks);
    if (first || dt <= 0) return;
    intervals[cursor++ % intervals.length] = dt;
    elapsed += dt;
    frames++;
    simTicks += ticks;
    cpu += cpuMs;
    peakCpu = Math.max(cpuMs, peakCpu);
    if (elapsed < 500) return;

    let span = 0;
    let count = 0;
    let stalls = 0;
    while (count < Math.min(cursor, intervals.length) && span < 2000) {
      const ms = intervals[(cursor - count - 1) % intervals.length];
      recent[count++] = ms;
      span += ms;
      if (ms > 33) stalls++;
    }
    const sorted = recent.subarray(0, count).sort();
    const p99 = sorted[Math.ceil(count * 0.99) - 1];
    const canvas = stage.renderer.domElement;
    const avgCpu = cpu / frames;
    const { width, height, samples } = stage.worldSize;
    const size =
      width === canvas.width && height === canvas.height ? '' : ' → ' + canvas.width + ' × ' + canvas.height;
    perfEl.textContent =
      `FPS  ${Math.round((frames * 1000) / elapsed)}    SIM  ${Math.round((simTicks * 1000) / elapsed)} Hz\n` +
      `CPU  ${avgCpu.toFixed(1)} ms    GPU  ${gpuMs == null ? '—' : gpuMs.toFixed(1) + ' ms'}\n` +
      `P99  ${p99.toFixed(1)} ms    MAX  ${sorted[count - 1].toFixed(1)} ms\n` +
      `>33 ms  ${stalls} / 2 s    CPU MAX  ${peakCpu.toFixed(1)} ms\n` +
      `${width} × ${height}${size}   ${samples ? samples + '× AA' : 'AA выкл'}\n` +
      `⇧ F3 · Лог  ${log.lastStall}` +
      (input.padId ? '\nPAD  ' + input.padId.slice(0, 24) : '');
    elapsed = frames = simTicks = peakCpu = cpu = 0;
  }

  // -------------------------------------------------- GTAO tuning panel (F4)
  interface GtaoParams {
    intensity: number;
    radius: number;
    thickness: number;
    scale: number;
  }
  const GTAO_DEFAULT: GtaoParams = {
    intensity: 0.9,
    radius: 0.25,
    thickness: 1,
    scale: 1,
  };
  const gtaoPanel = document.getElementById('gtao-panel')!;
  const gtaoParams: GtaoParams = (() => {
    try {
      const params = { ...GTAO_DEFAULT };
      const saved = JSON.parse(localStorage.getItem('alterro-gtao') ?? '{}');
      for (const k of Object.keys(params) as (keyof GtaoParams)[]) {
        if (Number.isFinite(saved[k])) params[k] = saved[k];
      }
      return params;
    } catch {
      return { ...GTAO_DEFAULT };
    }
  })();
  stage.setGtao(gtaoParams);
  {
    const title = document.createElement('div');
    title.id = 'gtao-title';
    title.textContent = 'GTAO — НАСТРОЙКА (F4)';
    gtaoPanel.appendChild(title);
    const addSlider = (key: keyof GtaoParams, label: string, min: number, max: number, step: number) => {
      const lab = document.createElement('label');
      lab.textContent = label;
      const val = document.createElement('span');
      val.textContent = gtaoParams[key].toFixed(2);
      lab.appendChild(val);
      const range = document.createElement('input');
      range.type = 'range';
      range.min = String(min);
      range.max = String(max);
      range.step = String(step);
      range.value = String(gtaoParams[key]);
      range.addEventListener('input', () => {
        gtaoParams[key] = parseFloat(range.value);
        val.textContent = gtaoParams[key].toFixed(2);
        stage.setGtao(gtaoParams);
        try {
          localStorage.setItem('alterro-gtao', JSON.stringify(gtaoParams));
        } catch {
          /* session only */
        }
      });
      gtaoPanel.appendChild(lab);
      gtaoPanel.appendChild(range);
    };
    addSlider('intensity', 'ИНТЕНСИВНОСТЬ', 0, 2, 0.05);
    addSlider('radius', 'РАДИУС', 0.05, 1.2, 0.01);
    addSlider('thickness', 'ТОЛЩИНА', 0.1, 4, 0.05);
    addSlider('scale', 'МАСШТАБ', 0.25, 3, 0.05);
  }
  return {
    get graphics() {
      return presets[preset].label;
    },
    cycleGraphics() {
      preset = (preset + 1) % presets.length;
      const name = presets[preset].id;
      apply();
      log.clear();
      try {
        localStorage.setItem('alterro-v3-graphics', name);
      } catch {
        /* session only */
      }
      reset();
      invalidate();
    },
    get antialias() {
      return aa[preset];
    },
    toggleAA() {
      aa[preset] = !aa[preset];
      try {
        localStorage.setItem('alterro-v3-aa-' + presets[preset].id, aa[preset] ? 'on' : 'off');
      } catch {
        /* session only */
      }
      apply();
      log.clear();
      reset();
      invalidate();
    },
    get enabled() {
      return enabled;
    },
    saveLog() {
      log.save(stage, presets[preset].id);
    },
    toggle(code: string) {
      if (code === 'F4') {
        gtaoPanel.classList.toggle('hidden');
        return;
      }
      enabled = !enabled;
      if (enabled) log.clear();
      reset();
      document.getElementById('perf-btn')?.setAttribute('aria-pressed', String(enabled));
      perfEl.textContent = 'FPS  —    F3';
      perfEl.classList.toggle('hidden', !enabled);
    },
    reset,
    render: measure,
  };
}
