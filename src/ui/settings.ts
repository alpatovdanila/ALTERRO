import { t, h } from '../i18n';
import { sfx, type Channel } from '../core/sfx';
import type { diagnostics } from './diagnostics';
import { sign } from './insignia';
import { openEqualizer } from './equalizer';

export type Monitor = ReturnType<typeof diagnostics>;

// Both panels drive the same renderer and mixer; switching screens never
// resets the live settings or starts a second copy of the music.
export function mountSettings(panel: HTMLElement, monitor: Monitor) {
  const channels = {
    music: h('settings.music'),
    effects: h('settings.effects'),
    ambience: h('settings.ambience'),
  };
  const mixer = (Object.keys(channels) as Channel[])
    .map(
      (key) => `<div class="channel">
    <button class="btn" id="${key}-btn" title="${h('settings.mute')}">
      ${sign('sound')}${sign('mute')}${channels[key]}
    </button>
    <input type="range" min="0" max="100" step="1" id="${key}-level" aria-label="${h('settings.volume')} · ${channels[key]}">
    <output for="${key}-level"></output>
  </div>`,
    )
    .join('');
  panel.innerHTML = `
    <h2><b>01</b>${h('settings.graphics')}</h2>
    <button class="btn setting" id="graphics-btn">${h('settings.quality')} <b></b></button>
    <button class="btn setting" id="aa-btn">${h('settings.aa')} <b></b></button>
    <div class="visual-settings">
      <button class="btn setting" id="perf-btn" aria-pressed="${monitor.enabled}">${h('settings.perf')} <b></b></button>
      <button class="btn setting" id="lighting-btn">${h('look.open')} <b>›</b></button>
    </div>
    <h2><b>02</b>${h('settings.sound')}</h2>
    ${mixer}
    <button class="btn setting" id="eq-btn">${h('settings.eq')} <b></b></button>`;
  const button = (id: string) => panel.querySelector<HTMLButtonElement>('#' + id + '-btn')!;
  const eq = button('eq');
  button('lighting').onclick = () => monitor.toggle('F4');
  const eqStatus = () => {
    eq.querySelector('b')!.textContent = t(
      !sfx.eq.enabled ? 'settings.off' : sfx.eq.custom ? 'settings.eqCustom' : 'settings.eqSoft',
    ) + '  ›';
  };
  eqStatus();
  eq.onclick = () => {
    sfx.uiSelect();
    openEqualizer(panel.parentElement!, () => {
      eqStatus();
      eq.focus({ preventScroll: true });
    });
  };
  const graphics = button('graphics');
  const aa = button('aa');
  const refresh = () => {
    button('perf').querySelector('b')!.textContent = t(monitor.enabled ? 'settings.on' : 'settings.off');
    graphics.querySelector('b')!.textContent = monitor.graphics;
    aa.querySelector('b')!.textContent = monitor.antialias;
    aa.setAttribute('aria-pressed', String(monitor.hasAA));
  };
  refresh();
  for (const [control, cycle] of [
    [graphics, monitor.cycleGraphics],
    [aa, monitor.cycleAA],
  ] as const) {
    const change = (step: number) => {
      sfx.uiSelect();
      cycle(step);
      refresh();
    };
    control.onclick = () => change(1);
    control.addEventListener('adjust', (e) => change((e as CustomEvent<number>).detail));
  }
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
export function adjustSetting(direction: number) {
  const active = document.activeElement;
  if (active?.matches('#graphics-btn, #aa-btn')) {
    active.dispatchEvent(new CustomEvent('adjust', { detail: direction }));
    return true;
  }
  const row = document.activeElement?.closest('.channel');
  const slider = row?.querySelector('input');
  if (!slider) return false;
  // The range control enforces its own bounds and step.
  const steps = row?.classList.contains('eq-band') ? 1 : 5;
  if (direction > 0) slider.stepUp(steps);
  else slider.stepDown(steps);
  slider.dispatchEvent(new Event('input'));
  sfx.uiSelect();
  return true;
}
