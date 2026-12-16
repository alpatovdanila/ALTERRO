import { sfx, type Channel } from '../core/sfx';
import type { diagnostics } from './diagnostics';
import { sign } from './insignia';

export type Monitor = ReturnType<typeof diagnostics>;

const channels = {
  music: 'Музыка',
  effects: 'Эффекты',
  ambience: 'Окружение',
};
const mixer = (Object.keys(channels) as Channel[])
  .map(
    (key) => `<div class="channel">
    <button class="btn" id="${key}-btn" title="Включить или выключить звук">
      ${sign('sound')}${sign('mute')}${channels[key]}
    </button>
    <input type="range" min="0" max="100" step="1" id="${key}-level" aria-label="Громкость · ${channels[key]}">
    <output for="${key}-level"></output>
  </div>`,
  )
  .join('');

// Both panels drive the same renderer and mixer; switching screens never
// resets the live settings or starts a second copy of the music.
export function mountSettings(panel: HTMLElement, monitor: Monitor) {
  panel.innerHTML = `
    <h2><b>01</b>Графика</h2>
    <button class="btn setting" id="graphics-btn">Качество <b></b></button>
    <button class="btn setting" id="aa-btn">Сглаживание <b></b></button>
    <button class="btn setting" id="perf-btn" aria-pressed="${monitor.enabled}">Монитор FPS <b></b></button>
    <h2><b>02</b>Звук</h2>
    ${mixer}`;
  const button = (id: string) => panel.querySelector<HTMLButtonElement>('#' + id + '-btn')!;
  const graphics = button('graphics');
  const aa = button('aa');
  const refresh = () => {
    graphics.querySelector('b')!.textContent = monitor.graphics;
    aa.querySelector('b')!.textContent = monitor.antialias ? 'MSAA 4×' : 'Выкл';
    aa.setAttribute('aria-pressed', String(monitor.antialias));
  };
  refresh();
  graphics.onclick = () => {
    sfx.uiSelect();
    monitor.cycleGraphics();
    refresh();
  };
  aa.onclick = () => {
    sfx.uiSelect();
    monitor.toggleAA();
    refresh();
  };
  button('perf').onclick = () => {
    sfx.uiSelect();
    monitor.toggle('F3');
  };
  for (const key of Object.keys(channels) as Channel[]) {
    const toggle = button(key);
    const slider = panel.querySelector<HTMLInputElement>('#' + key + '-level')!;
    const label = slider.nextElementSibling!;
    const sync = () => {
      const value = sfx.volume(key);
      slider.valueAsNumber = value;
      label.textContent = value + '%';
      slider.style.setProperty('--level', value + '%');
      toggle.setAttribute('aria-pressed', String(value > 0));
    };
    sync();
    toggle.onclick = () => {
      sfx.toggleChannel(key);
      sync();
      sfx.uiSelect();
    };
    slider.oninput = () => {
      sfx.setVolume(key, slider.valueAsNumber);
      sync();
    };
    slider.onchange = () => sfx.uiSelect();
  }
}

// A controller navigates rows vertically. Left/right also work when the
// speaker button has focus, so each channel needs only one navigation stop.
export function adjustVolume(direction: number) {
  const row = document.activeElement?.closest('.channel');
  const slider = row?.querySelector('input');
  if (!slider) return false;
  slider.valueAsNumber = Math.max(0, Math.min(100, slider.valueAsNumber + direction * 5));
  slider.dispatchEvent(new Event('input'));
  sfx.uiSelect();
  return true;
}
