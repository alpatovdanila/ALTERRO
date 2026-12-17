import { h, escapeText, language, changeLanguage } from '../i18n';
import { difficulties, modes, type Difficulty } from '../data/difficulty';
import { CARDS, LEVEL_DAMAGE, RARITY_LABEL, type CardDef } from '../data/cards';
import { sfx } from '../core/sfx';
import { ULTIMATES, type UltimateDef, chargeLabel } from '../data/ultimates';
import { TRAITS, type TraitId } from '../data/traits';
import { FINAL_ROOM, type RunStats } from '../game/game';
import { hint, kbd, padBtn } from './glyphs';
import { cardSeal, crest, logo, sign, socket } from './insignia';
import { mountSettings, type Monitor } from './settings';

const screen = document.getElementById('screen')!;
const query = new URLSearchParams(location.search);
const showCheats = query.has('cheats');
const debug = import.meta.env.DEV || showCheats;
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

function backButton(id: string, label: string, primary = false) {
  return `<button id="${id}" data-back class="btn${primary ? ' primary' : ''}">${sign('back')}${label}</button>`;
}

function languageButton() {
  return `<button id="language-btn" class="btn" aria-label="${h('menu.language')}" title="${h('menu.language')}"><span class="${language === 'ru' ? 'active' : ''}">RU</span> / <span class="${language === 'en' ? 'active' : ''}">EN</span></button>`;
}
const navigation = () =>
  hint(
    kbd('↑') +
      ' ' +
      kbd('↓') +
      ' ' +
      h('input.select') +
      '　' +
      kbd('ENTER') +
      ' ' +
      h('input.confirm') +
      '　' +
      kbd('ESC') +
      ' ' +
      h('input.back'),
    padBtn() +
      ' ' +
      h('input.select') +
      '　' +
      padBtn('B') +
      ' ' +
      h('input.back') +
      '　' +
      h('input.navigation'),
  );

export function showStart(
  onBegin: (u: UltimateDef, t: TraitId, difficulty: Difficulty) => void,
  onChange: (u: UltimateDef | null, t: TraitId | null) => void,
  monitor: Monitor,
  current?: { difficulty: Difficulty; relic: UltimateDef | null; skill: TraitId | null },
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
  if (current) ({ difficulty, relic, skill } = current);
  function card(id: string, title: string, text: string, color: string, info?: string) {
    return `<button class="card ${info ? 'ult' : 'trait'}-card" aria-pressed="false" style="--ink:${color}" data-id="${id}">
      ${socket(id)}<span class="engraving">
      <span class="c-top"><span class="c-name">${escapeText(title)}</span>
      ${info ? `<span class="c-charge"><i></i>${escapeText(info)}</span>` : ''}</span>
      <span class="c-desc">${escapeText(text)}</span></span>
      <span class="check"></span></button>`;
  }
  openPanel(
    'reliquary',
    `
    <header class="title-plate">${logo}
        <div class="subtitle"><b>${h('menu.tag')}</b><i></i>${h('menu.game')}</div>
        <p class="mission">${h('menu.mission')}</p>
    </header>
    <small class="build-number">${h('menu.build', { number: import.meta.env.BUILD_NUMBER })}</small>
    <section class="loadout console">
      <header class="armoury">${crest} <h1>${h('menu.loadout')}</h1>${languageButton()}
        <button class="btn" id="settings-btn">${sign('settings')}${h('settings.title')}</button>
      </header>
      <section>
        <h2><b>01</b>${h('menu.ability')}</h2>
        <div class="choices" id="ult-row">
          ${relics.map((u) => card(u.id, u.name, u.short, u.id === 'overload' ? '#77ccff' : '#ffb25e', chargeLabel(u))).join('')}
        </div>
      </section>
      <section>
        <h2><b>02</b>${h('menu.firing')}</h2>
        <div class="choices" id="trait-row">
          ${TRAITS.map((t) => card(t.id, t.name, t.short, '#dfddd3')).join('')}
        </div>
      </section>
      <section class="risk">
        <h2><b>03</b>${h('menu.difficulty')}</h2>
        <div class="levels">${modes.map((id) => `<button data-mode="${id}" aria-pressed="false"><i>${'<b></b>'.repeat(modes.indexOf(id) + 1)}</i>${escapeText(difficulties[id].label)}</button>`).join('')}</div>
        <div class="risk-hint"></div>
      </section>
      <footer>
        <button class="btn primary" id="begin-btn" disabled>${cheats.room === 1 ? h('menu.begin') : h('hud.sector', { room: String(cheats.room).padStart(2, '0') })} ${sign('down')}</button>
        <div class="hint-line">${hint(
          kbd('WASD') +
            ' ' +
            h('input.move') +
            '　' +
            kbd(h('input.space'), true) +
            ' ' +
            h('menu.ability') +
            '　' +
            kbd('ESC') +
            ' ' +
            h('pause.action'),
          h('input.moveStick') +
            '　' +
            padBtn() +
            ' / RT — ' +
            h('menu.ability') +
            '　 START — ' +
            h('pause.action'),
          h('input.tap'),
        )}</div>
      </footer>
    </section>
    ${
      showCheats
        ? `<label class="cheat-toggle" id="cheat-ult">
      <input type="checkbox" ${cheats.fullUlt ? 'checked' : ''}/> ${h('menu.cheat')}</label>`
        : ''
    }
  `,
  );
  bind('language-btn', () => {
    changeLanguage();
    showStart(onBegin, onChange, monitor, { relic, skill, difficulty });
    screen.querySelector<HTMLButtonElement>('#language-btn')?.focus({ preventScroll: true });
  });
  const rack = screen.querySelector<HTMLElement>('.loadout')!;
  const settings = screen.querySelector<HTMLButtonElement>('#settings-btn')!;
  settings.onclick = () => {
    sfx.uiSelect();
    // Detach the rack intact so returning preserves the selected loadout,
    // the difficulty and the hangar model.
    const options = document.createElement('section');
    options.className = 'loadout console preferences';
    options.innerHTML = `
      <header class="armoury">${backButton('settings-back', h('input.back'))}<h1>${h('settings.title')}</h1>${import.meta.env.DEV && showCheats ? `<a class="edit-texts" href="./texts.html" target="_blank" rel="noopener">${h('menu.editor')} ↗</a>` : '<i class="slots"></i>'}</header>
      <div class="settings"></div>
      <div class="hint-line">${hint(kbd('←') + ' ' + kbd('→') + ' ' + h('settings.volume') + '　' + kbd('ESC') + ' ' + h('input.back'), h('input.stick') + ' ← →　 ' + h('settings.volume') + '　' + padBtn('B') + ' ' + h('input.back'))}</div>`;
    mountSettings(options.querySelector('.settings')!, monitor);
    rack.replaceWith(options);
    options.querySelector<HTMLButtonElement>('#settings-back')!.onclick = () => {
      sfx.uiSelect();
      options.replaceWith(rack);
      settings.focus({ preventScroll: true });
    };
    options.querySelector<HTMLButtonElement>('#graphics-btn')!.focus({ preventScroll: true });
  };
  const begin = screen.querySelector<HTMLButtonElement>('#begin-btn')!;
  const update = () => {
    for (const button of screen.querySelectorAll<HTMLButtonElement>('[data-mode]')) {
      button.setAttribute('aria-pressed', String(button.dataset.mode === difficulty));
    }
    screen.querySelector('.risk-hint')!.textContent = difficulties[difficulty].hint;
    begin.disabled = !(relic && skill);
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

function rank(c: CardDef, ranks: Record<string, number>) {
  const count = ranks[c.id] ?? 0;
  if (c.cap === 1) return `<span class="rank">${h('upgrade.unique')}</span>`;
  const ticks = Array.from(
    { length: c.cap },
    (_, i) => `<i class="${i < count ? 'filled' : i === count ? 'next' : ''}"></i>`,
  ).join('');
  return `<span class="rank">${ticks} ${h('upgrade.rank', { rank: count + 1, max: c.cap })}</span>`;
}

function drawWheel(cards: CardDef[], ranks: Record<string, number> = {}, pick = 1, count = 1) {
  const title = count > 1 ? h('upgrade.pick', { pick, total: count }) : h('upgrade.level');
  openPanel(
    'modal',
    `<section class="wheel">
    <div class="kicker">${title}　 /　 ${h('upgrade.damage', { amount: LEVEL_DAMAGE })}</div><h1>${h('upgrade.title')}</h1>
    <div id="wheel-row">${cards
      .map(
        (
          c,
          i,
        ) => `<button class="card wheel-card r-${c.rarity}" data-card="${c.id}" style="--deal:${i * 65}ms">
      <span class="card-flip">${cardSeal}<span class="card-face">
      <span class="corner-key">${hint(kbd(String(i + 1)), padBtn())}</span>
      ${socket(c.id)}<span class="c-rarity">${escapeText(RARITY_LABEL[c.rarity])}</span>
      <span class="c-name">${escapeText(c.name)}</span><span class="c-desc">${escapeText(c.desc)}</span>${rank(c, ranks)}
      </span></span>
    </button>`,
      )
      .join('')}</div>
    <div class="hint-line">${hint(kbd('1') + ' ' + kbd('2') + ' ' + kbd('3') + ' ' + h('input.choose'), padBtn() + ' ' + h('input.select') + '　' + h('input.navigation'), h('input.chooseTap'))}</div>
  </section>`,
  );
}

// Exercise browser rasterization during the loading screen. No handlers
// or choices are active until the actual level-up.
export function warmWheel() {
  drawWheel(CARDS.slice(0, 3));
  screen.inert = true;
}

export function showWheel(
  cards: CardDef[],
  onPick: (c: CardDef) => void,
  ranks: Record<string, number>,
  pick: number,
  count: number,
) {
  drawWheel(cards, ranks, pick, count);
  const buttons = screen.querySelectorAll<HTMLButtonElement>('.wheel-card');
  buttons.forEach(
    (b, i) =>
      (b.onclick = () => {
        if (!b.isConnected) return;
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

export function showPause(restart: () => void, resume: () => void, quit: () => void, monitor: Monitor) {
  openPanel(
    'modal paused',
    `<section class="pause console">
    <header class="armoury">${crest}<h1>${h('pause.title')}</h1>${languageButton()}</header>
    ${backButton('resume-btn', h('pause.resume'), true)}
    <div class="settings"></div>
    <h2><b>03</b>${h('pause.operation')}</h2>
    <button class="btn" id="restart-btn">${h('pause.restart')}</button>
    <button class="btn" id="quit-btn">${h('pause.menu')}</button>
    <div class="hint-line">${navigation()}</div>
  </section>`,
  );
  mountSettings(screen.querySelector('.settings')!, monitor);
  bind('language-btn', () => {
    changeLanguage();
    showPause(restart, resume, quit, monitor);
    screen.querySelector<HTMLButtonElement>('#language-btn')?.focus({ preventScroll: true });
  });
  bind('resume-btn', resume);
  bind('restart-btn', restart);
  bind('quit-btn', quit);
}

function results(s: RunStats, won: boolean, actions: string) {
  const time = Math.floor(s.timeSec / 60) + ':' + String(Math.floor(s.timeSec % 60)).padStart(2, '0');
  openPanel(
    'modal',
    `<section class="end console ${won ? 'victory' : 'defeat'}">${crest}
    <div class="kicker">${won ? h('results.done') : h('results.sector', { room: s.room, total: FINAL_ROOM })}</div>
    <h1>${won ? h('results.won') : h('results.lost')}</h1>
    <div class="stats">${[
      [h('results.time'), time],
      [h('results.targets'), s.kills],
      [h('results.damage'), Math.round(s.damageDealt)],
      [h('results.uses'), s.ultUses],
    ]
      .map(([label, n]) => `<div><b>${n}</b>${label}</div>`)
      .join('')}</div>
    ${actions}<div class="hint-line">${navigation()}</div>
  </section>`,
  );
}

export function showDeath(
  stats: RunStats,
  revivesLeft: number,
  revive: () => void,
  quit: () => void,
  retry?: () => void,
) {
  results(
    stats,
    false,
    `${revivesLeft ? `<button class="btn primary" id="res-btn">${h('results.revive')}　×${revivesLeft}</button>` : ''}
    ${retry ? `<button class="btn" id="retry-btn">${h('results.retry')}</button>` : ''}
    ${backButton('surrender-btn', h('results.abort'))}`,
  );
  if (retry) bind('retry-btn', retry);
  if (revivesLeft) bind('res-btn', revive);
  bind('surrender-btn', quit);
}

export function showVictory(stats: RunStats, restart: () => void, choose: () => void) {
  results(
    stats,
    true,
    `<button class="btn primary" id="restart-btn">${h('results.restart')}</button>
    ${backButton('relic-btn', h('menu.back'))}`,
  );
  bind('restart-btn', restart);
  bind('relic-btn', choose);
}
