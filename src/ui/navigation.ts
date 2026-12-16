import { sfx } from '../core/sfx';
import { adjustSetting } from './settings';

const screen = document.getElementById('screen')!;
const controls = 'button:enabled, input[type=checkbox], a[href]';

function current() {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !screen.contains(active)) return null;
  return active.closest('.channel')?.querySelector('button') ?? (active.matches(controls) ? active : null);
}

function first() {
  // The language switch is first in DOM order, but the useful defaults are
  // the ability card, video preset and resume button on their respective pages.
  return (
    screen.querySelector<HTMLElement>('#resume-btn, #graphics-btn, .ult-card') ??
    screen.querySelector<HTMLElement>(controls)
  );
}

function focus(item: HTMLElement) {
  item.focus({ preventScroll: true });
  item.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

export function preparePadFocus() {
  if (screen.contains(document.activeElement)) return;
  const item = first();
  if (item) focus(item);
}

// Build the visual rows on a direction press only. Phone orientation changes
// can turn the same three cards into a column, or split pause into two columns.
function neighbor(from: HTMLElement, step: number, horizontal: boolean) {
  const items = Array.from(screen.querySelectorAll<HTMLElement>(controls), (el) => {
    const rect = el.getBoundingClientRect();
    return { el, x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, h: rect.height, w: rect.width };
  })
    .filter((item) => item.h && item.w)
    .sort((a, b) => a.y - b.y);
  const here = items.find((item) => item.el === from);
  if (!here) return first();
  const rows: (typeof items)[] = [];
  for (const item of items) {
    const last = rows.at(-1);
    if (last && item.y - last[0].y < Math.min(item.h, last[0].h) / 2) last.push(item);
    else rows.push([item]);
  }
  const i = rows.findIndex((row) => row.includes(here));
  const row = rows[i];
  if (rows.length === 1 || (horizontal && row.length > 1)) {
    row.sort((a, b) => a.x - b.x);
    return row[(row.indexOf(here) + step + row.length) % row.length].el;
  }
  const target = rows[(i + step + rows.length) % rows.length];
  const selected = target.find((item) => item.el.matches('[data-mode][aria-pressed=true]'));
  return (selected ?? target.reduce((a, b) => (Math.abs(a.x - here.x) < Math.abs(b.x - here.x) ? a : b))).el;
}

export function navigate(step: number, confirm: boolean, horizontal = false) {
  if (screen.inert || !screen.childElementCount) return;
  let item = current() ?? first();
  if (!item) return;
  if (step) {
    if (horizontal && adjustSetting(step)) return;
    item = neighbor(item, step, horizontal);
    if (!item) return;
    sfx.uiSelect();
  }
  focus(item);
  if (confirm) item.click();
}
