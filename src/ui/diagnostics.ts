import type { Stage } from '../render/scene';
import type { Input } from '../core/input';

// Frame and GPU timing are dormant unless F3 is visible.
export function diagnostics(stage: Stage, input: Input) {
  const perfEl = document.getElementById('perf')!;
  const glCtx = stage.renderer.getContext() as WebGL2RenderingContext;
  const timerExt = glCtx.getExtension('EXT_disjoint_timer_query_webgl2') as {
    TIME_ELAPSED_EXT: number;
    GPU_DISJOINT_EXT: number;
  } | null;
  const gpuQueries: WebGLQuery[] = [];
  let cpuMs = 0;
  let gpuMs = 0;
  let fpsFrames = 0;
  let simTicks = 0;
  let perfWindowT = performance.now();

  function pollGpuQueries() {
    if (!timerExt) return;
    if (glCtx.getParameter(timerExt.GPU_DISJOINT_EXT)) {
      // timer state is garbage after a disjoint event — throw the batch away
      for (const q of gpuQueries.splice(0)) glCtx.deleteQuery(q);
      return;
    }
    while (gpuQueries.length > 0) {
      const q = gpuQueries[0];
      if (!glCtx.getQueryParameter(q, glCtx.QUERY_RESULT_AVAILABLE)) break;
      const ns = glCtx.getQueryParameter(q, glCtx.QUERY_RESULT) as number;
      gpuMs = gpuMs * 0.85 + (ns / 1e6) * 0.15;
      glCtx.deleteQuery(q);
      gpuQueries.shift();
    }
  }

  function updatePerfText() {
    const now = performance.now();
    const winMs = now - perfWindowT;
    if (winMs < 500) return;
    const fps = (fpsFrames / winMs) * 1000;
    const tps = (simTicks / winMs) * 1000;
    fpsFrames = 0;
    simTicks = 0;
    perfWindowT = now;
    const budget = 1000 / 60;
    const worst = Math.max(cpuMs, timerExt ? gpuMs : 0);
    const headroom = Math.max(0, (1 - worst / budget) * 100);
    perfEl.textContent =
      `FPS  ${fps.toFixed(0)}\n` +
      `SIM  ${tps.toFixed(0)} tps\n` +
      `CPU  ${cpuMs.toFixed(2)} ms\n` +
      `GPU  ${timerExt ? gpuMs.toFixed(2) + ' ms' : 'n/a'}\n` +
      `FREE ${headroom.toFixed(0)}% of ${budget.toFixed(1)} ms\n` +
      `PAD  ${input.padId ? input.padId.slice(0, 24) : '—'}`;
  }

  // -------------------------------------------------- GTAO tuning panel (F4)
  interface GtaoParams {
    intensity: number;
    radius: number;
    thickness: number;
    scale: number;
  }
  const GTAO_DEFAULT: GtaoParams = { intensity: 0.9, radius: 0.25, thickness: 1, scale: 1 };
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
    get enabled() {
      return !perfEl.classList.contains('hidden');
    },
    toggle(code: string) {
      (code === 'F3' ? perfEl : gtaoPanel).classList.toggle('hidden');
      perfWindowT = performance.now();
      simTicks = fpsFrames = 0;
    },
    render(frameStart: number, ticks: number, draw: () => void) {
      if (perfEl.classList.contains('hidden')) {
        if (gpuQueries.length) pollGpuQueries();
        draw();
        return;
      }
      simTicks += ticks;
      let gpuQ: WebGLQuery | null = null;
      if (timerExt) {
        gpuQ = glCtx.createQuery();
        if (gpuQ) glCtx.beginQuery(timerExt.TIME_ELAPSED_EXT, gpuQ);
      }
      draw();
      if (timerExt && gpuQ) {
        glCtx.endQuery(timerExt.TIME_ELAPSED_EXT);
        gpuQueries.push(gpuQ);
      }

      cpuMs = cpuMs * 0.85 + (performance.now() - frameStart) * 0.15;
      fpsFrames++;
      pollGpuQueries();
      updatePerfText();
    },
  };
}
