import texts from './texts.json';

export type TextId = keyof typeof texts;
export type Language = 'ru' | 'en';
type Args = Record<string, string | number>;
const preference = 'alterro-v3-language';
const listeners = new Set<() => void>();

function initial(): Language {
  const preview = new URLSearchParams(location.search).get('lang');
  if (preview === 'ru' || preview === 'en') return preview;
  try {
    const saved = localStorage.getItem(preference);
    if (saved === 'ru' || saved === 'en') return saved;
  } catch {
    /* Private browsing can disable storage. */
  }
  return navigator.language.toLowerCase().startsWith('ru') ? 'ru' : 'en';
}
export let language = initial();
export function t(id: TextId, args?: Args): string {
  const value = texts[id][language];
  return args ? value.replace(/\{(\w+)\}/g, (raw, key) => String(args[key] ?? raw)) : value;
}

// All translations are plain text. Escape them at HTML boundaries only.
export const escapeText = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
export const h = (id: TextId, args?: Args) => escapeText(t(id, args));

// Only used by lifetime owners such as the HUD, never by transient menus.
export function onLanguage(fn: () => void) {
  listeners.add(fn);
  fn();
}
export function changeLanguage() {
  language = language === 'ru' ? 'en' : 'ru';
  try {
    localStorage.setItem(preference, language);
  } catch {
    /* Session only. */
  }
  const url = new URL(location.href);
  if (url.searchParams.has('lang')) {
    url.searchParams.set('lang', language);
    history.replaceState(history.state, '', url);
  }
  for (const refresh of listeners) refresh();
}

onLanguage(() => {
  document.documentElement.lang = language;
  document.title = 'ALTERRO — ' + t('menu.game');
  for (const el of document.querySelectorAll<HTMLElement>('[data-text]')) {
    el.textContent = t(el.dataset.text as TextId);
  }
  document.getElementById('touch-pause')?.setAttribute('aria-label', t('pause.action'));
  document.getElementById('revives')?.setAttribute('title', t('hud.extra'));
  document.getElementById('studio-intro')?.setAttribute('aria-label', t('boot.skip'));
});
