import { crest, logo } from '../src/ui/insignia';
import { validate, tokens, type Catalog } from './text-catalog';

const groups: Record<string, string> = {
  '': 'Все тексты',
  boot: 'Заставка и загрузка',
  menu: 'Главное меню',
  difficulty: 'Сложность',
  trait: 'Режимы стрельбы',
  ability: 'Суперспособности',
  details: 'Описание способностей',
  settings: 'Настройки',
  input: 'Управление',
  pause: 'Пауза',
  hud: 'Боевой интерфейс',
  upgrade: 'Повышение уровня',
  card: 'Карты улучшений',
  results: 'Итоги операции',
  zone: 'Названия секторов',
  enemy: 'Противники',
  debug: 'Диагностика',
};
const $ = <T extends HTMLElement = HTMLElement>(query: string) => document.querySelector<T>(query)!;
$('.brand').innerHTML = crest + logo;
const save = $<HTMLButtonElement>('#save'),
  search = $<HTMLInputElement>('#search');
const dirty = $<HTMLInputElement>('#dirty'),
  invalid = $<HTMLInputElement>('#invalid');
const status = (text: string, error = false) => {
  $('#status').textContent = text;
  $('#status').classList.toggle('error', error);
};
const storage = 'alterro.editor.draft';
let base: Catalog, current: Catalog, revision: string;
let selected = '',
  busy = false;
const edits = new Set<string>(),
  errors = new Set<string>();
const rows = new Map<string, HTMLElement>();
const locales = ['ru', 'en'] as const;
function refresh(id: string) {
  const row = rows.get(id)!;
  const changed = locales.some((k) => base[id][k] !== current[id][k]);
  const error = validate(current[id], base[id]);
  if (changed) edits.add(id);
  else edits.delete(id);
  if (error) errors.add(id);
  else errors.delete(id);
  row.classList.toggle('invalid', !!error);
  row.classList.toggle('edited', changed);
  row.querySelector('small')!.textContent = error || tokens(base[id].ru).join(' ');
}
function update() {
  $('#count').textContent = String(edits.size);
  $('#errors').textContent = String(errors.size);
  save.disabled = busy || !edits.size || !!errors.size;
}
function filter() {
  const q = search.value.toLowerCase().trim();
  let n = 0;
  for (const [id, row] of rows) {
    const show =
      (!selected || id.startsWith(selected + '.')) &&
      (!dirty.checked || edits.has(id)) &&
      (!invalid.checked || errors.has(id)) &&
      (!q || [id, current[id].ru, current[id].en].some((s) => s.toLowerCase().includes(q)));
    row.hidden = !show;
    if (show) n++;
  }
  for (const link of document.querySelectorAll('nav button')) {
    link.setAttribute('aria-pressed', String((link as HTMLElement).dataset.group === selected));
  }
  $('#title').textContent = groups[selected];
  $('#visible').textContent = n + ' / ' + rows.size;
  $('#empty').hidden = !!n;
}
function draft() {
  update();
  try {
    if (edits.size)
      localStorage.setItem(
        storage,
        JSON.stringify({ revision, entries: Object.fromEntries([...edits].map((id) => [id, current[id]])) }),
      );
    else localStorage.removeItem(storage);
    if (errors.size) status('Исправьте отмеченные строки перед сохранением.', true);
    else status(edits.size ? 'Черновик сохранён в этом браузере.' : 'Нет несохранённых изменений.');
  } catch {
    status('Локальное хранилище недоступно. Сохраните изменения перед выходом.', true);
  }
}
function draw() {
  const keys = Object.keys(base);
  for (const [key, name] of Object.entries(groups)) {
    const b = document.createElement('button');
    b.dataset.group = key;
    b.append(name);
    const count = document.createElement('b');
    count.textContent = String(keys.filter((id) => !key || id.startsWith(key + '.')).length);
    b.append(count);
    b.onclick = () => {
      selected = key;
      filter();
      window.scrollTo(0, 0);
    };
    $('nav').append(b);
  }
  const template = $<HTMLTemplateElement>('#row');
  const list = document.createDocumentFragment();
  for (const id of keys) {
    const row = template.content.firstElementChild!.cloneNode(true) as HTMLElement;
    rows.set(id, row);
    const [group, key] = id.split('.');
    const related = key.endsWith('Hint') ? base[group + '.' + key.slice(0, -4)] : null;
    row.querySelector('strong')!.textContent = related?.ru || groups[group];
    row.querySelector('code')!.textContent = id;
    for (const k of locales) {
      const field = row.querySelector<HTMLTextAreaElement>('textarea[lang=' + k + ']')!;
      field.value = current[id][k];
      field.setAttribute('aria-label', id + ' ' + k);
      field.oninput = () => {
        current[id][k] = field.value;
        refresh(id);
        draft();
      };
    }
    row.querySelector('button')!.onclick = () => {
      for (const k of locales) {
        current[id][k] = base[id][k];
        row.querySelector<HTMLTextAreaElement>('textarea[lang=' + k + ']')!.value = base[id][k];
      }
      refresh(id);
      draft();
      filter();
    };
    refresh(id);
    list.append(row);
  }
  $('#rows').append(list);
  search.oninput = filter;
  dirty.onchange = invalid.onchange = filter;
  $('#reset').onclick = () => {
    search.value = selected = '';
    dirty.checked = invalid.checked = false;
    filter();
  };
  filter();
  update();
}
async function commit() {
  if (save.disabled) return;
  const texts = structuredClone(current);
  busy = true;
  update();
  status('Сохранение…');
  try {
    const response = await fetch('./__texts', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: revision, texts }),
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.error);
    base = texts;
    revision = result.version;
    for (const id of rows.keys()) refresh(id);
    draft();
    filter();
    if (!edits.size) status('Сохранено в src/i18n/texts.json. Игру можно открыть по ссылкам сверху.');
  } catch (e) {
    status(e instanceof Error ? e.message : 'Не удалось сохранить переводы', true);
  } finally {
    busy = false;
    update();
  }
}
async function init() {
  const response = await fetch('./__texts');
  const data = await response.json();
  if (!response.ok) throw Error(data.error);
  revision = data.version;
  base = data.texts;
  current = structuredClone(base);
  let stale = false;
  try {
    const saved = JSON.parse(localStorage.getItem(storage) ?? 'null');
    if (saved?.revision === revision) {
      for (const [id, row] of Object.entries(saved.entries as Catalog)) {
        if (Object.hasOwn(base, id) && locales.every((k) => typeof row[k] === 'string')) current[id] = row;
      }
    } else if (saved) stale = true;
  } catch {
    /* Local drafts are optional. */
  }
  draw();
  status(
    stale
      ? 'Файл изменился с момента черновика. Открыта версия проекта.'
      : edits.size
        ? 'Восстановлен локальный черновик.'
        : 'Открыт файл проекта src/i18n/texts.json',
    stale,
  );
  save.onclick = commit;
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
      e.preventDefault();
      void commit();
    }
  });
  $('#backup').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(current, null, 2)], { type: 'application/json' }));
    a.download = 'alterro-texts.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
}
void init().catch((e) => status(e.message, true));
