import { bands, minDb, maxDb } from '../core/equalizer';
import { sfx } from '../core/sfx';
import { h, t, language } from '../i18n';
import { sign } from './insignia';

// Swap only the console contents. Back restores the original settings and
// their handlers, both in the hangar and in a paused run.
export function openEqualizer(rack: HTMLElement, back: () => void) {
  const previous = Array.from(rack.children);
  const eq = sfx.eq;
  const panel = document.createElement('section');
  panel.className = 'equalizer';
  panel.innerHTML = `
    <header class="armoury">
      <button class="btn" id="eq-back" data-back>${sign('back')}${h('input.back')}</button>
      <h1>${h('settings.eq')}</h1>
      <button class="btn" id="eq-toggle" aria-label="${h('settings.eq')}"></button>
    </header>
    <svg class="eq-graph" viewBox="0 0 360 70" preserveAspectRatio="none" aria-hidden="true">
      <path class="eq-grid" d="M0 10H360M0 50H360M0 69H360M60 0V70M120 0V70M180 0V70M240 0V70M300 0V70"/>
      <path class="eq-zero" d="M0 30H360"/>
      <path class="eq-fill"/><path class="eq-line"/>
    </svg>
    ${bands.map((band) => {
      const label = h(band.name);
      const frequency = band.hz + ' ' + h('settings.hz');
      return `<div class="channel eq-band">
        <button class="btn" title="${h('settings.eqBandReset')}" aria-label="${label} · ${h('settings.eqBandReset')}">
          ${label}<small>${frequency}</small>
        </button>
        <input type="range" min="${minDb}" max="${maxDb}" step="0.5" id="eq-${band.hz}" aria-label="${label} · ${frequency}">
        <output for="eq-${band.hz}"></output>
      </div>`;
    }).join('')}
    <footer>
      <button class="btn" id="eq-test">${sign('sound')}${h('settings.eqTest')}</button>
      <button class="btn" id="eq-reset">${h('settings.eqReset')}</button>
    </footer>`;
  rack.classList.add('eq-open');
  rack.replaceChildren(panel);
  const toggle = panel.querySelector<HTMLButtonElement>('#eq-toggle')!;
  const sliders = Array.from(panel.querySelectorAll('input'));
  const format = new Intl.NumberFormat(language, { signDisplay: 'exceptZero', maximumFractionDigits: 1 });
  function sync() {
    toggle.setAttribute('aria-pressed', String(eq.enabled));
    toggle.textContent = t(eq.enabled ? 'settings.on' : 'settings.off');
    panel.classList.toggle('bypass', !eq.enabled);
    sliders.forEach((slider, i) => {
      const db = eq.gain(i);
      const value = format.format(db) + ' ' + t('settings.db');
      slider.valueAsNumber = db;
      slider.setAttribute('aria-valuetext', value);
      slider.style.setProperty('--level', ((db - minDb) / (maxDb - minDb)) * 100 + '%');
      slider.nextElementSibling!.textContent = value;
    });
    let line = '';
    for (let i = 0; i < eq.curve.length; i++) {
      const y = Math.max(1, Math.min(69, 30 - eq.curve[i] * 3.25));
      line += (i ? 'L' : 'M') + (360 * i) / (eq.curve.length - 1) + ' ' + y.toFixed(2);
    }
    panel.querySelector('.eq-line')!.setAttribute('d', line);
    panel.querySelector('.eq-fill')!.setAttribute('d', line + 'L360 70H0Z');
  }
  sliders.forEach((slider, i) => {
    slider.oninput = () => {
      eq.setGain(i, slider.valueAsNumber);
      sync();
    };
    slider.onchange = () => sfx.uiSelect();
    slider.previousElementSibling!.addEventListener('click', () => {
      eq.setGain(i, 0);
      sync();
      sfx.uiSelect();
    });
  });
  toggle.onclick = () => {
    eq.toggle();
    sync();
    sfx.uiSelect();
  };
  panel.querySelector<HTMLButtonElement>('#eq-reset')!.onclick = () => {
    eq.reset();
    sync();
    sfx.uiSelect();
  };
  const test = panel.querySelector<HTMLButtonElement>('#eq-test')!;
  test.disabled = !sfx.volume('effects');
  let preview = 0;
  test.onclick = () => {
    const id = ++preview;
    sfx.shot();
    setTimeout(() => { if (panel.isConnected && id === preview) sfx.hit(); }, 120);
    setTimeout(() => { if (panel.isConnected && id === preview) sfx.pickup(); }, 480);
  };
  panel.querySelector<HTMLButtonElement>('#eq-back')!.onclick = () => {
    rack.classList.remove('eq-open');
    rack.replaceChildren(...previous);
    back();
    sfx.uiSelect();
  };
  sync();
  toggle.focus({ preventScroll: true });
}
