export type Entry = { ru: string; en: string };
export type Catalog = Record<string, Entry>;
export const tokens = (s: string) => s.match(/\{\w+\}/g)?.sort() ?? [];

export function validate(row: Entry, original: Entry) {
  if (!row || typeof row !== 'object' || Object.keys(row).length !== 2) return 'Нужны два перевода';
  for (const key of ['ru', 'en'] as const) {
    const value = row[key];
    if (typeof value !== 'string' || !value.trim()) return 'Заполните оба поля';
    if (value.length > 2048) return 'Текст длиннее 2048 символов';
    if (tokens(value).join() !== tokens(original[key]).join() || /[{}]/.test(value.replace(/\{\w+\}/g, ''))) {
      return 'Сохраните переменные ' + (tokens(original[key]).join(' ') || 'без изменений');
    }
  }
  return '';
}
