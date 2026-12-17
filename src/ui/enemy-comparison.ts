import { onLanguage, t } from '../i18n';
import {
  defaultOutlineColor,
  enemyLook,
  enemyOpacity,
  enemyTint,
  outlineColors,
} from '../render/enemy-visibility';

export function mountEnemyComparison(hud: HTMLElement) {
  const query = new URLSearchParams(location.search);
  const initial = query.get('enemies');
  if (initial === null) return;

  const bar = document.createElement('div');
  bar.id = 'enemy-looks';
  bar.innerHTML = `
    <button data-short="0"></button><button data-short="A"></button><button data-short="B"></button>
    <button data-color="green"></button><button data-color="red"></button>
    <label class="channel"><span></span>
      <input id="enemy-opacity" type="range" min="0" max="100" step="1">
      <output for="enemy-opacity"></output>
    </label>`;
  hud.append(bar);
  const modes = bar.querySelectorAll<HTMLButtonElement>('[data-short]');
  const colors = bar.querySelectorAll<HTMLButtonElement>('[data-color]');
  const slider = bar.querySelector('input')!;
  const output = bar.querySelector('output')!;
  const opacity = query.get('opacity');
  slider.valueAsNumber = opacity && Number.isInteger(+opacity) ? +opacity : enemyOpacity.value * 100;
  const tintName = query.get('color');
  let color: keyof typeof outlineColors =
    tintName === 'green' || tintName === 'red' ? tintName : defaultOutlineColor;
  let mode = initial === 'base' ? 0 : initial === 'a' ? 1 : enemyLook.value;
  let lastMode = mode || enemyLook.value;

  onLanguage(() => {
    const labels = ['debug.original', 'debug.fullOutline', 'debug.bottomOutline'] as const;
    modes.forEach((button, i) => {
      button.textContent = t(labels[i]);
      button.setAttribute('aria-label', button.textContent);
    });
    colors.forEach((button, i) => {
      button.title = t(i === 0 ? 'debug.outlineGreen' : 'debug.outlineRed');
      button.setAttribute('aria-label', button.title);
    });
    bar.querySelector('label span')!.textContent = t('debug.outlineOpacity');
  });

  function refresh() {
    if (mode) lastMode = mode;
    modes.forEach((button, i) => button.setAttribute('aria-pressed', String(mode === i)));
    colors.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.color === color)));
    enemyTint.value = outlineColors[color];
    enemyOpacity.value = slider.valueAsNumber / 100;
    // At zero, skip the mask entirely without losing the selected shape.
    enemyLook.value = enemyOpacity.value === 0 ? 0 : mode;
    output.value = slider.value + '%';
    slider.style.setProperty('--level', output.value);
  }

  // Keep the experiment reproducible without changing the regular game's settings.
  function save() {
    const url = new URL(location.href);
    url.searchParams.set('enemies', ['base', 'a', 'b'][mode]);
    url.searchParams.set('opacity', slider.value);
    url.searchParams.set('color', color);
    history.replaceState(history.state, '', url);
  }
  function select(index: number) {
    mode = index;
    refresh();
    save();
  }
  function tint(next: keyof typeof outlineColors) {
    color = next;
    select(lastMode);
  }
  modes.forEach((button, i) => (button.onclick = () => select(i)));
  colors.forEach((button) => (button.onclick = () => tint(button.dataset.color === 'red' ? 'red' : 'green')));
  slider.oninput = () => {
    mode = lastMode;
    refresh();
  };
  slider.onchange = save;
  // Tab and arrow keys allow one-percent adjustments. Release mouse focus
  // after dragging so the next arrow key moves the player.
  slider.onkeydown = (event) => {
    if (event.code.startsWith('Arrow')) event.stopPropagation();
  };
  slider.onpointerup = () => slider.blur();
  refresh();

  window.addEventListener('keydown', (event) => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (!hud.classList.contains('controllable')) return;
    if (event.code === 'KeyV') select(mode === 1 ? 2 : 1);
    else if (event.code === 'KeyC') tint(color === 'red' ? 'green' : 'red');
    else if (/^Digit[012]$/.test(event.code)) select(Number(event.code.at(-1)));
  });
}
