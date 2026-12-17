import { t, onLanguage, type TextId } from '../i18n';
import { FrameLog } from './frame-log';
import type { Game } from '../game/game';
import { availableAA } from '../render/pipeline';
import type { Stage } from '../render/scene';
import type { Input } from '../core/input';
import { touchDevice } from '../core/touch';

// Frame and GPU timing are dormant unless F3 is visible.
export function diagnostics(stage: Stage, input: Input, invalidate: () => void) {
  const presets = [
    {
      id: 'balanced',
      get label() {
        return t('settings.balanced');
      },
    },
    {
      id: 'performance',
      get label() {
        return t('settings.performance');
      },
    },
    {
      id: 'light',
      get label() {
        return t('settings.light');
      },
    },
    {
      id: 'mobile',
      get label() {
        return t('settings.mobile');
      },
    },
  ];
  // Pick a conservative first launch on touch devices before allocating
  // the floor cache. An explicit choice always wins, including after reload.
  let preset = presets.findIndex((entry) => entry.id === (touchDevice ? 'mobile' : 'performance'));
  const glCtx = stage.renderer.getContext() as WebGL2RenderingContext;
  const aa = availableAA(glCtx);
  let edge = 0;
  try {
    const graphics = localStorage.getItem('alterro-v3-graphics');
    const id = graphics === 'native' ? 'balanced' : graphics;
    const index = presets.findIndex((entry) => entry.id === id);
    if (index >= 0) preset = index;
    // Import only an explicit preference from the last active legacy profile.
    // From now on there is a single AA option, including after a quality change.
    const saved = localStorage.getItem('alterro-v3-aa');
    const legacy = graphics === 'native' ? graphics : presets[preset].id;
    const choice = saved ?? (localStorage.getItem('alterro-v3-aa-' + legacy) === 'on' ? 'msaa4' : 'off');
    edge = Math.max(
      0,
      aa.findIndex((mode) => mode === choice),
    );
    if (saved === null) localStorage.setItem('alterro-v3-aa', aa[edge]);
    if (graphics === 'native') localStorage.setItem('alterro-v3-graphics', 'balanced');
  } catch {
    /* Session only. */
  }
  const aaLabel = () => {
    switch (aa[edge]) {
      case 'fxaa':
        return 'FXAA';
      case 'msaa2':
        return 'MSAA 2×';
      case 'msaa4':
        return 'MSAA 4×';
      default:
        return t('settings.off');
    }
  };
  const apply = () => stage.setPreset(presets[preset].id, aa[edge]);
  apply();
  const perfEl = document.getElementById('perf')!;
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

  function drawStats() {
    const { triangles, calls } = stage.renderer.info.render;
    const { width, height } = stage.worldSize;
    const canvas = stage.renderer.domElement;
    const size =
      width === canvas.width && height === canvas.height ? '' : ' → ' + canvas.width + ' × ' + canvas.height;
    return (
      `TRIS ${triangles.toLocaleString('en-US')}    DRAWS ${calls}\n` +
      `${width} × ${height}${size}   ${edge ? aaLabel() : t('debug.aaOff')}\n`
    );
  }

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
    if (first) {
      // Static menus may not draw again. Show the new scene's counter
      // immediately, before there are enough frames for timing statistics.
      perfEl.textContent = 'FPS  —    F3\n' + drawStats().trimEnd();
      return;
    }
    if (dt <= 0) return;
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
    const avgCpu = cpu / frames;
    perfEl.textContent =
      `FPS  ${Math.round((frames * 1000) / elapsed)}    SIM  ${Math.round((simTicks * 1000) / elapsed)} Hz\n` +
      `CPU  ${avgCpu.toFixed(1)} ms    GPU  ${gpuMs == null ? '—' : gpuMs.toFixed(1) + ' ms'}\n` +
      `P99  ${p99.toFixed(1)} ms    MAX  ${sorted[count - 1].toFixed(1)} ms\n` +
      `>33 ms  ${stalls} / 2 s    CPU MAX  ${peakCpu.toFixed(1)} ms\n` +
      drawStats() +
      `⇧ F3 · ${t('debug.log')}  ${log.lastStall}` +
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
    onLanguage(() => (title.textContent = t('debug.title')));
    gtaoPanel.appendChild(title);
    const addSlider = (key: keyof GtaoParams, label: TextId, min: number, max: number, step: number) => {
      const lab = document.createElement('label');
      const caption = document.createTextNode('');
      lab.append(caption);
      onLanguage(() => (caption.textContent = t(label)));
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
    addSlider('intensity', 'debug.intensity', 0, 2, 0.05);
    addSlider('radius', 'debug.radius', 0.05, 1.2, 0.01);
    addSlider('thickness', 'debug.thickness', 0.1, 4, 0.05);
    addSlider('scale', 'debug.scale', 0.25, 3, 0.05);
  }
  return {
    get graphics() {
      return presets[preset].label;
    },
    cycleGraphics(step = 1) {
      preset = (preset + step + presets.length) % presets.length;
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
      return aaLabel();
    },
    get hasAA() {
      return edge !== 0;
    },
    cycleAA(step = 1) {
      edge = (edge + step + aa.length) % aa.length;
      try {
        localStorage.setItem('alterro-v3-aa', aa[edge]);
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
      const button = document.getElementById('perf-btn');
      if (button) {
        button.setAttribute('aria-pressed', String(enabled));
        button.querySelector('b')!.textContent = t(enabled ? 'settings.on' : 'settings.off');
      }
      perfEl.textContent = 'FPS  —    F3';
      perfEl.classList.toggle('hidden', !enabled);
      invalidate();
    },
    reset,
    render: measure,
  };
}
