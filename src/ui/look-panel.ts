import { onLanguage, t, type TextId } from '../i18n';
import { depthDefaults, depthLook, directionalLook, type DepthLook } from '../render/depth-look';
import type { Stage } from '../render/scene';
import { touchDevice } from '../core/touch';

const storage = 'alterro-v35-lighting';
const ao = { intensity: 0.9, radius: 0.25, thickness: 1, scale: 1 };
type Settings = DepthLook & typeof ao;
type Field = Exclude<keyof Settings, 'enabled'>;
type Control = [Field, TextId, number, number, number];
const pages: Control[][] = [
  [
    ['azimuth', 'look.azimuth', -180, 180, 1],
    ['elevation', 'look.elevation', -40, 40, 1],
    ['direct', 'look.direct', 0, 2.5, 0.05],
    ['shadow', 'look.shadow', 0, 2, 0.05],
    ['indirect', 'look.indirect', 0, 2, 0.05],
    ['ambient', 'look.ambient', 0, 2, 0.05],
    ['specular', 'look.specular', 0, 2, 0.05],
  ],
  [
    ['exposure', 'look.exposure', -2, 2, 0.05],
    ['contrast', 'look.contrast', 0.6, 1.5, 0.01],
    ['bloom', 'look.bloom', 0, 2, 0.05],
    ['saturation', 'look.saturation', 0, 1.6, 0.05],
    ['vignette', 'look.vignette', 0, 2, 0.05],
  ],
  [
    ['intensity', 'debug.intensity', 0, 2, 0.05],
    ['radius', 'debug.radius', 0.05, 1.2, 0.01],
    ['thickness', 'debug.thickness', 0.1, 4, 0.05],
    ['scale', 'debug.scale', 0.25, 3, 0.05],
  ],
];
const experiments: [TextId, Partial<Settings>][] = [
  ['look.side', { azimuth: 20, elevation: -9 }],
  ['look.unfilled', { ambient: 0, indirect: 0.3 }],
  ['look.matte', { specular: 0.45 }],
  ['look.contrast', { contrast: 1.23 }],
  ['look.depth', directionalLook],
];
const baseline: Settings = { ...depthDefaults, ...ao, enabled: false };

function load() {
  const result: Settings = { ...baseline, ...directionalLook, enabled: true };
  try {
    const saved = JSON.parse(localStorage.getItem(storage) ?? 'null');
    const old = JSON.parse(localStorage.getItem('alterro-gtao') ?? 'null');
    const source = saved ?? old;
    if (source) {
      result.enabled = saved ? saved.enabled === true : true;
      for (const [key, , min, max] of pages.flat()) {
        if (Number.isFinite(source[key])) result[key] = Math.max(min, Math.min(max, source[key]));
      }
    }
  } catch {
    /* Session settings work even without writable browser storage. */
  }
  return result;
}

export function lookPanel(stage: Stage, invalidate: () => void, release: () => void) {
  const panel = document.getElementById('gtao-panel')!;
  let saved = load(),
    draft = { ...saved },
    open = false,
    tab = 0;
  let previous: HTMLElement | null = null;
  const labels = new Map<HTMLElement, TextId>();
  const element = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    parent: HTMLElement,
    id?: string,
    label?: TextId,
  ) => {
    const node = document.createElement(tag);
    parent.append(node);
    if (id) node.id = 'look-' + id;
    if (label) labels.set(node, label);
    return node;
  };
  function button(parent: HTMLElement, id: string, label: TextId | undefined, action: () => void) {
    const b = element('button', parent, id, label);
    b.type = 'button';
    b.onclick = action;
    return b;
  }
  function apply(value: Settings) {
    for (const key of Object.keys(depthDefaults) as (keyof DepthLook)[]) {
      Object.assign(depthLook, { [key]: value[key] });
    }
    const { intensity, radius, thickness, scale } = value.enabled ? value : ao;
    stage.setGtao({ intensity, radius, thickness, scale });
  }
  apply(saved);
  const header = element('header', panel);
  element('strong', header, 'title', 'debug.title');
  const fold = button(header, 'fold', undefined, () => {
    const folded = panel.classList.toggle('folded');
    fold.setAttribute('aria-expanded', String(!folded));
    fold.textContent = folded ? '+' : '−';
  });
  const close = button(header, 'close', undefined, () => finish(false));
  close.textContent = '×';
  const switches = element('div', panel, 'switch');
  const a = button(switches, 'a', undefined, () => select(false));
  const b = button(switches, 'b', undefined, () => select(true));
  const body = element('div', panel, 'body');
  const hint = element('div', body, 'hint');
  const tabs = element('div', body, 'tabs');
  const areas = pages.map((_, i) => element('div', body, 'page-' + i));
  const note = element('p', areas[2], 'note', 'look.ao');
  const selector = areas.map((_, i) =>
    button(tabs, 'tab-' + i, i === 0 ? 'look.light' : i === 1 ? 'look.film' : undefined, () => showTab(i)),
  );
  selector[2].textContent = 'GTAO';
  const sliders = pages.flatMap((rows, i) =>
    rows.map(([key, text, min, max, step]) => {
      const row = element('label', areas[i]);
      element('span', row, undefined, text);
      const value = element('output', row);
      const input = element('input', row, key);
      input.type = 'range';
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      value.htmlFor.add(input.id);
      row.htmlFor = input.id;
      input.oninput = () => {
        draft[key] = input.valueAsNumber;
        select(true);
      };
      return { i, key, value, input };
    }),
  );
  element('h3', body, undefined, 'look.try');
  const variants = element('div', body, 'variants');
  for (const [id, delta] of experiments)
    button(variants, 'try-' + id.slice(5), id, () => {
      draft = { ...baseline, ...delta };
      select(true);
    });
  const footer = element('footer', panel);
  button(footer, 'reset', 'look.reset', () => {
    draft = { ...baseline, ...directionalLook };
    select(true);
  });
  button(footer, 'cancel', 'look.cancel', () => finish(false));
  const save = button(footer, 'apply', undefined, () => finish(true));
  onLanguage(() => {
    labels.forEach((key, node) => (node.textContent = t(key)));
    if (touchDevice) hint.textContent = t('look.touch');
    else {
      const key = document.createElement('kbd');
      key.textContent = '\\';
      const [before, after] = t('look.hint').split(key.textContent);
      hint.replaceChildren(before, key, after ?? '');
    }
    a.textContent = 'A  ·  ' + t('look.original');
    b.textContent = 'B  ·  ' + t('look.edit');
    close.setAttribute('aria-label', t('look.cancel'));
    fold.setAttribute('aria-label', t('look.fold'));
    save.textContent = t('look.apply') + (draft.enabled ? ' B' : ' A');
  });
  function showTab(i: number) {
    tab = i;
    selector.forEach((btn, j) => btn.setAttribute('aria-pressed', String(i === j)));
    areas.forEach((area, j) => (area.hidden = i !== j));
    body.scrollTop = 0;
  }
  function select(edit: boolean) {
    draft.enabled = edit;
    apply(draft);
    const value = edit ? draft : baseline;
    a.setAttribute('aria-pressed', String(!edit));
    b.setAttribute('aria-pressed', String(edit));
    save.textContent = t('look.apply') + (edit ? ' B' : ' A');
    note.hidden = stage.gtao.enabled;
    for (const { i, key, input, value: out } of sliders) {
      input.disabled = i === 2 && !stage.gtao.enabled;
      input.value = String(value[key]);
      const angle = key === 'azimuth' || key === 'elevation';
      out.value = angle
        ? value[key] + '°'
        : key === 'exposure'
          ? value[key].toFixed(2) + ' EV'
          : value[key].toFixed(2);
    }
    invalidate();
  }
  function finish(keep: boolean) {
    if (!open) return;
    if (keep) {
      saved = { ...draft };
      try {
        localStorage.setItem(storage, JSON.stringify(saved));
      } catch {
        /* session only */
      }
    }
    open = false;
    apply(saved);
    panel.classList.add('hidden');
    document.body.classList.remove('tuning-look');
    release();
    previous?.focus({ preventScroll: true });
    invalidate();
  }
  function toggle() {
    if (open) return finish(false);
    open = true;
    release();
    previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.classList.add('tuning-look');
    panel.classList.remove('hidden', 'folded');
    fold.textContent = '−';
    fold.setAttribute('aria-expanded', 'true');
    draft = { ...saved };
    showTab(tab);
    select(saved.enabled);
    (saved.enabled ? b : a).focus({ preventScroll: true });
  }
  // Keep the focus inside the inspector. Use document order so that
  // sliders in the scrolling body remain reachable past the fixed footer.
  function moveFocus(step: number) {
    const items = Array.from(panel.querySelectorAll<HTMLElement>('button, input:enabled')).filter(
      (item) => item.offsetHeight,
    );
    const index = items.findIndex((item) => item === document.activeElement);
    const next = items[(index + Math.sign(step) + items.length) % items.length];
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: 'nearest' });
  }
  function navigate(x: number, z: number, confirm: boolean) {
    const focus = document.activeElement;
    if (!(focus instanceof HTMLElement) || !panel.contains(focus)) return b.focus();
    if (x && focus instanceof HTMLInputElement) {
      focus.stepUp(Math.sign(x));
      focus.dispatchEvent(new Event('input'));
    } else if (x || z) moveFocus(x || z);
    else if (confirm) focus.click();
  }
  // Range controls keep native arrows, Space and Home/End. No key used for
  // a comparison may also fire the ultimate or change the paused menu.
  window.addEventListener(
    'keydown',
    (e) => {
      if (!open) return;
      e.stopImmediatePropagation();
      if (e.code === 'Tab') {
        e.preventDefault();
        return moveFocus(e.shiftKey ? -1 : 1);
      }
      if (e.code === 'Escape' || e.code === 'F4' || e.code === 'Backslash') {
        e.preventDefault();
        if (!e.repeat) {
          if (e.code === 'Backslash') select(!draft.enabled);
          else finish(false);
        }
      }
    },
    true,
  );
  return {
    toggle,
    navigate,
    get open() {
      return open;
    },
  };
}
