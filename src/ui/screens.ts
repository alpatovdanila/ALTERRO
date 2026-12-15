import { difficulties, modes, type Difficulty } from '../data/difficulty';
import { CARDS, RARITY_LABEL, type CardDef } from '../data/cards';
import { sfx } from '../core/sfx';
import { ULTIMATES, type UltimateDef, chargeLabel } from '../data/ultimates';
import { TRAITS, type TraitId } from '../data/traits';
import { FINAL_ROOM, type RunStats } from '../game/game';
import { hint, kbd, padBtn } from './glyphs';
import { logo, sign } from './insignia';

const screen = document.getElementById('screen')!;
const query = new URLSearchParams(location.search);
const debug = import.meta.env.DEV || query.has('cheats');
const startRoom = Number(query.get('room'));
export const cheats = {
  fullUlt: false,
  room: debug && Number.isInteger(startRoom) && startRoom > 1 && startRoom <= FINAL_ROOM ? startRoom : 1,
};
let handlers = new AbortController();

export function clearScreen() {
  screen.inert = false;
  handlers.abort();
  handlers = new AbortController();
  screen.replaceChildren();
  screen.className = '';
}

function openPanel(type: string, html: string) {
  clearScreen();
  screen.className = type;
  screen.innerHTML = html;
}

function bind(id: string, fn: () => void) {
  screen.querySelector('#' + id)!.addEventListener('click', fn, { signal: handlers.signal });
}

const navigation = hint(
  kbd('↑') + ' ' + kbd('↓') + ' Выбор　' + kbd('ENTER') + ' Подтвердить',
  padBtn() + ' Выбор　' + padBtn('B') + ' Назад　 Стик — навигация',
);

export function showStart(
  onBegin: (u: UltimateDef, t: TraitId, difficulty: Difficulty) => void,
  onChange: (u: UltimateDef | null, t: TraitId | null) => void,
) {
  const relics = ULTIMATES.filter((u) => !u.locked);
  let difficulty: Difficulty = 'normal';
  let saved: string | null = null;
  try {
    saved = localStorage.getItem('alterro.difficulty');
  } catch {
    /* Storage can be disabled. */
  }
  if (modes.includes(saved as Difficulty)) difficulty = saved as Difficulty;
  let relic: UltimateDef | null = null;
  let skill: TraitId | null = null;
  function card(id: string, title: string, text: string, color: string, info?: string) {
    return `<button class="card ${info ? 'ult' : 'trait'}-card" aria-pressed="false" style="--ink:${color}" data-id="${id}">
      <span class="c-top">${sign(id)}<span class="c-name">${title}</span></span>
      <span class="c-desc">${text}</span>
      ${info ? `<span class="c-charge"><i></i>${info}</span>` : ''}
      <span class="check"></span></button>`;
  }
  openPanel(
    'reliquary',
    `
    <section class="loadout">
      <header>${logo}
        <div class="subtitle"><b>АКТ I</b><i></i>Незапланированное вторжение</div>
      </header>
      <section>
        <h2><b>01</b>Выбери реликвию</h2>
        <div class="choices" id="ult-row">
          ${relics.map((u) => card(u.id, u.name, u.short, u.id === 'overload' ? '#77ccff' : '#ffb25e', chargeLabel(u))).join('')}
        </div>
      </section>
      <section>
        <h2><b>02</b>Выбери умение</h2>
        <div class="choices" id="trait-row">
          ${TRAITS.map((t) => card(t.id, t.name, t.short, '#dfddd3')).join('')}
        </div>
      </section>
      <section class="risk">
        <h2><b>03</b>Сложность</h2>
        <div class="levels">${modes.map((id) => `<button data-mode="${id}" aria-pressed="false">${difficulties[id].label}</button>`).join('')}</div>
        <div class="risk-hint"></div>
      </section>
      <footer>
        <button class="btn primary" id="begin-btn" disabled>${cheats.room === 1 ? 'Начать спуск' : 'Тест зала ' + String(cheats.room).padStart(2, '0')} ${sign('down')}</button>
        <div class="hint-line">${hint(
          kbd('WASD') + ' Движение　' + kbd('ПРОБЕЛ', true) + ' Ульта　' + kbd('ESC') + ' Пауза',
          'Стик — движение　' + padBtn() + ' / RT — ульта　 START — пауза',
        )}</div>
        <div class="fire-hint"></div>
      </footer>
    </section>
    ${
      debug
        ? `<label class="cheat-toggle" id="cheat-ult">
      <input type="checkbox" ${cheats.fullUlt ? 'checked' : ''}/> Ульта всегда готова</label>`
        : ''
    }
  `,
  );
  const begin = screen.querySelector<HTMLButtonElement>('#begin-btn')!;
  const update = () => {
    for (const button of screen.querySelectorAll<HTMLButtonElement>('[data-mode]')) {
      button.setAttribute('aria-pressed', String(button.dataset.mode === difficulty));
    }
    screen.querySelector('.risk-hint')!.textContent = difficulties[difficulty].hint;
    begin.disabled = !(relic && skill);
    screen.querySelector('.fire-hint')!.textContent =
      skill === 'runandgun' ? 'Автоогонь в движении и с места' : 'Остановись, чтобы открыть огонь';
    for (const card of screen.querySelectorAll<HTMLButtonElement>('.card')) {
      const active = card.dataset.id === relic?.id || card.dataset.id === skill;
      card.classList.toggle('selected', active);
      card.setAttribute('aria-pressed', String(active));
    }
  };
  update();
  screen.querySelectorAll<HTMLButtonElement>('.card').forEach((button) => {
    button.onclick = () => {
      const id = button.dataset.id;
      const u = relics.find((r) => r.id === id);
      if (u) relic = u;
      else skill = TRAITS.find((t) => t.id === id)!.id;
      sfx.uiSelect();
      update();
      onChange(relic, skill);
    };
  });
  screen.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((button) => {
    button.onclick = () => {
      difficulty = button.dataset.mode as Difficulty;
      try {
        localStorage.setItem('alterro.difficulty', difficulty);
      } catch {
        /* Keep the selection for this run. */
      }
      sfx.uiSelect();
      update();
    };
  });
  const cheatBox = screen.querySelector<HTMLInputElement>('#cheat-ult input');
  if (cheatBox)
    cheatBox.onchange = () => {
      cheats.fullUlt = cheatBox.checked;
      sfx.uiSelect();
    };
  bind('begin-btn', () => {
    if (relic && skill) onBegin(relic, skill, difficulty);
  });
}

function drawWheel(cards: CardDef[]) {
  openPanel(
    'modal',
    `<section class="wheel">
    <div class="kicker">Новый уровень</div><h1>Новая способность</h1>
    <div id="wheel-row">${cards
      .map(
        (c, i) => `<button class="card wheel-card r-${c.rarity}">
      <span class="corner-key">${hint(kbd(String(i + 1)), padBtn())}</span>
      ${sign(c.id)}<span class="c-rarity">${RARITY_LABEL[c.rarity]}</span>
      <span class="c-name">${c.name}</span><span class="c-desc">${c.desc}</span>
    </button>`,
      )
      .join('')}</div>
    <div class="hint-line">${hint(kbd('1') + ' ' + kbd('2') + ' ' + kbd('3') + ' Выбор способности', padBtn() + ' Выбор　 Стик — навигация')}</div>
  </section>`,
  );
}

// Exercise browser rasterization during the loading screen. No handlers
// or choices are active until the actual level-up.
export function warmWheel() {
  drawWheel(CARDS.slice(0, 3));
  screen.inert = true;
}

export function showWheel(cards: CardDef[], onPick: (c: CardDef) => void) {
  drawWheel(cards);
  const buttons = screen.querySelectorAll<HTMLButtonElement>('.wheel-card');
  buttons.forEach(
    (b, i) =>
      (b.onclick = () => {
        sfx.uiSelect();
        clearScreen();
        onPick(cards[i]);
      }),
  );
  window.addEventListener(
    'keydown',
    (e) => {
      if (!/^(Digit|Numpad)[123]$/.test(e.code) || e.repeat) return;
      e.preventDefault();
      buttons[Number(e.code.at(-1)) - 1]?.click();
    },
    { signal: handlers.signal },
  );
}

export function showPause(
  musicOn: boolean,
  toggle: () => boolean,
  restart: () => void,
  resume: () => void,
  quit: () => void,
  monitor: {
    readonly enabled: boolean;
    toggle(code: string): void;
    readonly graphics: string;
    cycleGraphics(): void;
  },
) {
  const graphics = () => 'Графика　' + monitor.graphics;
  const music = (on: boolean) => 'Музыка　' + (on ? 'Вкл' : 'Выкл');
  openPanel(
    'modal',
    `<section class="pause">
    <div class="kicker">Alterro</div><h1>Пауза</h1>
    <button class="btn primary" id="resume-btn">Продолжить</button>
    <button class="btn" id="music-btn">${music(musicOn)}</button>
    <button class="btn" id="graphics-btn">${graphics()}</button>
    <button class="btn" id="perf-btn" aria-pressed="${monitor.enabled}">Монитор FPS · F3</button>
    <button class="btn" id="restart-btn">Начать зал заново</button>
    <button class="btn" id="quit-btn">В главное меню</button>
    <div class="hint-line">${navigation}</div>
  </section>`,
  );
  bind('music-btn', () => {
    sfx.uiSelect();
    screen.querySelector('#music-btn')!.textContent = music(toggle());
  });
  bind('graphics-btn', () => {
    sfx.uiSelect();
    monitor.cycleGraphics();
    screen.querySelector('#graphics-btn')!.textContent = graphics();
  });
  bind('perf-btn', () => {
    sfx.uiSelect();
    monitor.toggle('F3');
  });
  bind('resume-btn', resume);
  bind('restart-btn', restart);
  bind('quit-btn', quit);
}

function results(s: RunStats, won: boolean, actions: string) {
  const time = Math.floor(s.timeSec / 60) + ':' + String(Math.floor(s.timeSec % 60)).padStart(2, '0');
  openPanel(
    'modal',
    `<section class="end">
    <div class="kicker">${won ? 'Акт I пройден' : 'Зал ' + s.room + ' из ' + FINAL_ROOM}</div>
    <h1>${won ? 'Прораб повержен' : 'Провал'}</h1>
    <div class="stats">${[
      ['Время', time],
      ['Убийства', s.kills],
      ['Урон', Math.round(s.damageDealt)],
      ['Ульта', s.ultUses],
    ]
      .map(([label, n]) => `<div><b>${n}</b>${label}</div>`)
      .join('')}</div>
    ${actions}<div class="hint-line">${navigation}</div>
  </section>`,
  );
}

export function showDeath(
  stats: RunStats,
  canReturn: boolean,
  revive: () => void,
  quit: () => void,
  retry?: () => void,
) {
  results(
    stats,
    false,
    `${canReturn ? '<button class="btn primary" id="res-btn">Восстать бесплатно</button>' : ''}
    ${retry ? '<button class="btn" id="retry-btn">Повторить зал</button>' : ''}
    <button class="btn" id="surrender-btn">Сдаться</button>`,
  );
  if (retry) bind('retry-btn', retry);
  if (canReturn) bind('res-btn', revive);
  bind('surrender-btn', quit);
}

export function showVictory(stats: RunStats, restart: () => void, choose: () => void) {
  results(
    stats,
    true,
    `<button class="btn primary" id="restart-btn">Спуститься вновь</button>
    <button class="btn" id="relic-btn">Сменить реликвию</button>`,
  );
  bind('restart-btn', restart);
  bind('relic-btn', choose);
}
