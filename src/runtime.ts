import { finishModelLoading } from './render/models';
import { Motion } from './render/motion';
import type { Difficulty } from './data/difficulty';
import { graftedReady } from './render/grafted';
import { Input } from './core/input';
import { Rng } from './core/rng';
import { Loop, STEP } from './core/loop';
import { sfx } from './core/sfx';
import { rollCards } from './data/cards';
import type { TraitId } from './data/traits';
import { ULTIMATES, type UltimateDef } from './data/ultimates';
import { FINAL_ROOM, Game } from './game/game';
import { Gore } from './game/gore';
import { Stage } from './render/scene';
import { Particles, particlesReady } from './render/particles';
import { texturesReady } from './render/textures';
import { suitReady } from './render/crusader';
import { salvageReady } from './render/salvage';
import { warmup } from './render/warmup';
import { Hud } from './ui/hud';
import { adjustVolume } from './ui/settings';
import { diagnostics } from './ui/diagnostics';
import { showStart, showWheel, showDeath, showVictory, showPause, clearScreen, cheats } from './ui/screens';

type Mode = 'loading' | 'menu' | 'active' | 'pause' | 'upgrade' | 'crossing' | 'results';
const screen = document.getElementById('screen')!;
const fade = document.getElementById('fx-fade')!;
const stage = new Stage(document.getElementById('canvas-host')!);
const rng = new Rng(0x5eed);
const gore = new Gore(stage.scene, () => rng.next());
const particles = new Particles(stage, () => rng.next());
const input = new Input();
document.body.classList.toggle('using-touch', input.lastInput === 'touch');
const hud = new Hud();
const motion = new Motion();
const monitor = diagnostics(stage, input, () => invalidate());
let mode: Mode = 'loading';
let foreground = !document.hidden && document.hasFocus();
sfx.setMuted(!foreground);
let run: Game | null = null;
let crossing = 0;
let needsDraw = true;
const invalidate = () => {
  needsDraw = true;
};
window.addEventListener('resize', invalidate);
document.getElementById('gtao-panel')!.addEventListener('input', invalidate);

// Only this state transition owns pause and screen lifetimes. Inputs that
// picked an option must not also activate a charged relic on the same tick.
function enter(next: Mode) {
  if (monitor.enabled) monitor.reset();
  if (mode === 'pause') sfx.setMuted(!foreground);
  mode = next;
  input.touch.playing(mode === 'active');
  invalidate();
  motion.reset();
  clearScreen();
  input.consumeUltimate();
  fade.style.opacity = next === 'crossing' ? '1' : '0';
  if (run) run.paused = next !== 'active';
  hud.show(!!run && next !== 'results');
}

function leaveRun() {
  run?.destroy();
  run = null;
  particles.clear();
  stage.clearRoom();
  stage.hangar.hide();
  stage.camera.clearViewOffset();
}

function showMenu() {
  leaveRun();
  enter('menu');
  stage.scene.add(stage.hangar.root);
  stage.hangar.dress(ULTIMATES[0]);
  sfx.setMusicMode('normal');
  sfx.startMusic('menu');
  showStart(begin, (u, t) => stage.hangar.dress(u ?? ULTIMATES[0], t ?? undefined), monitor);
}

function begin(
  ult: UltimateDef,
  trait: TraitId,
  difficulty: Difficulty = 'normal',
  seed = crypto.getRandomValues(new Uint32Array(1))[0],
) {
  leaveRun();
  sfx.unlock();
  sfx.setMusicMode('normal');
  const g: Game = new Game(
    stage,
    gore,
    particles,
    input,
    seed,
    ult,
    trait,
    {
      onCeremony: () => hud.announce('НОВЫЙ УРОВЕНЬ', undefined, true),
      onNotify: (title, sub) => hud.announce(title, sub),
      onLevelUp(count = 1) {
        if (run !== g || g.over) return;
        // The entire draft is one pause. Roll each hand only after the
        // previous card updated its rank, caps and eligibility.
        enter('upgrade');
        const choose = (pick: number) => {
          const cards = rollCards(3, g.cardCtx, () => g.cardRng.next());
          if (!cards.length) return enter('active');
          showWheel(
            cards,
            (card) => {
              card.apply(g.cardCtx);
              if (pick < count) choose(pick + 1);
              else enter('active');
            },
            g.cardRanks,
            pick,
            count,
          );
        };
        choose(1);
      },
      onRoomStart(room) {
        sfx.startMusic(room === FINAL_ROOM ? 'boss' : 'game');
      },
      onRoomExit() {
        if (mode !== 'active') return;
        crossing = 0.38;
        enter('crossing');
      },
      onDeath() {
        if (run !== g) return;
        enter('results');
        sfx.setMusicMode('off');
        sfx.loseJingle();
        showDeath(
          g.stats2,
          g.revivesLeft,
          () => {
            g.resurrect();
            sfx.setMusicMode('normal');
            enter('active');
          },
          showMenu,
          difficulty === 'nightmare'
            ? () => {
                g.restartRoom();
                hud.announceRoom(g.room);
                sfx.setMusicMode('normal');
                enter('active');
              }
            : undefined,
        );
      },
      onVictory() {
        if (run !== g) return;
        enter('results');
        sfx.setMusicMode('low');
        sfx.winJingle();
        showVictory(g.stats2, () => begin(ult, trait, difficulty), showMenu);
      },
    },
    difficulty,
  );
  run = g;
  if (cheats.room > 1) g.loadRoom(cheats.room, false);
  stage.update(0, 0, g.playerPos.z);
  g.cheatFullUlt = cheats.fullUlt;
  enter('active');
  hud.setRingColor(ult.cssColor, ult.id);
  stage.setReadyColor(ult.cssColor);
  hud.announceRoom(g.room);
}

function togglePause() {
  const g = run;
  if (!g || g.over) return;
  const resume = () => {
    enter('active');
    sfx.setMusicMode('normal');
  };
  if (mode === 'pause') return resume();
  if (mode !== 'active') return;
  enter('pause');
  sfx.setMusicMode('off');
  showPause(
    () => {
      g.restartRoom();
      hud.announceRoom(g.room);
      resume();
    },
    resume,
    showMenu,
    monitor,
  );
}

document.getElementById('touch-pause')!.addEventListener('click', togglePause);

function backOrPause() {
  const close = document.getElementById('settings-back');
  if (close) close.click();
  else togglePause();
}

function navigate(step: number, confirm: boolean, horizontal = false) {
  if (horizontal && adjustVolume(step)) return;
  const items = Array.from(screen.querySelectorAll<HTMLButtonElement>('button:enabled'));
  if (!items.length) return;
  const focused = document.activeElement?.closest('.channel')?.querySelector('button') ?? document.activeElement;
  const current = items.findIndex((o) => o === focused || o.classList.contains('gp-focus'));
  const index = current === -1 ? 0 : (current + step + items.length) % items.length;
  items.forEach((o, i) => o.classList.toggle('gp-focus', i === index));
  if (step) {
    items[index].focus({ preventScroll: true });
    items[index].scrollIntoView({ block: 'nearest' });
    sfx.uiSelect();
  }
  if (confirm) {
    input.consumeUltimate();
    items[index].click();
  }
}

function poll() {
  if (!foreground) return;
  input.pollGamepad();
  const pad = input.lastInput === 'gamepad';
  document.body.classList.toggle('using-gamepad', pad);
  document.body.classList.toggle('using-touch', input.lastInput === 'touch');
  const nav = input.consumeNav(),
    confirm = input.consumeConfirm(),
    back = input.consumeBack();
  if (input.consumeStart() || (back && (mode === 'pause' || mode === 'menu'))) backOrPause();
  if (
    !screen.inert &&
    screen.childElementCount &&
    (nav || confirm || (pad && !screen.querySelector('.gp-focus')))
  )
    navigate(nav?.x || nav?.z || 0, confirm, !!nav?.x);
  if (mode !== 'active' || run?.over) input.consumeUltimate();
}

// A visible tab can still be in an unfocused window. Blur and visibility
// events can arrive in either order. Never resume a fight on focus alone.
function setForeground(active: boolean) {
  if (foreground === active) return;
  foreground = active;
  if (!active) {
    sfx.setMuted(true);
    input.release();
    if (mode === 'active') togglePause();
  } else {
    // Buttons held while another tab had focus are not fresh menu presses.
    input.pollGamepad();
    input.release();
    if (mode !== 'pause') sfx.setMuted(false);
    invalidate();
  }
}
const syncFocus = () => setForeground(!document.hidden && document.hasFocus());
window.addEventListener('blur', () => setForeground(false));
window.addEventListener('focus', syncFocus);
document.addEventListener('visibilitychange', syncFocus);

window.addEventListener('keydown', (e) => {
  if (!foreground) return;
  if (e.code === 'F3' || e.code === 'F4') {
    e.preventDefault();
    if (!e.repeat) {
      if (e.code === 'F3' && e.shiftKey && monitor.enabled) monitor.saveLog();
      else monitor.toggle(e.code);
    }
  } else if (e.code === 'Escape' && !e.repeat) backOrPause();
  else if (!screen.inert && screen.childElementCount && e.code.startsWith('Arrow')) {
    e.preventDefault();
    const horizontal = e.code === 'ArrowLeft' || e.code === 'ArrowRight';
    navigate(e.code === 'ArrowLeft' || e.code === 'ArrowUp' ? -1 : 1, false, horizontal);
  } else if (screen.childElementCount && e.code === 'Enter' && document.activeElement === document.body) {
    e.preventDefault();
    navigate(0, true);
  }
});
screen.addEventListener('pointermove', () => screen.querySelector('.gp-focus')?.classList.remove('gp-focus'));
window.addEventListener('pointerdown', () => sfx.unlock(), { once: true });
window.addEventListener('gamepadconnected', () => hud.announce('ГЕЙМПАД ПОДКЛЮЧЁН'));
window.addEventListener('gamepaddisconnected', () => hud.announce('ГЕЙМПАД ОТКЛЮЧЁН'));

function tick(interpolate: boolean) {
  if (!foreground) return;
  if (mode === 'crossing' && run) {
    crossing -= STEP;
    if (crossing > 0) return;
    run.loadRoom(run.room + 1);
    hud.announceRoom(run.room);
    enter('active');
  }
  if (mode !== 'active' || !run) return;
  if (interpolate) motion.capture(stage.scene, stage.camera);
  worldStep = STEP * run.ultRunner.timeScale;
  run.update(STEP);
  stage.update(worldStep, run.playerPos.x, run.playerPos.z);
  particles.setCamera(stage.camera);
  particles.update(worldStep);
  gore.update(worldStep);
}

let worldStep = STEP;
let drawDelay = 0;
function render() {
  const g = mode === 'active' ? run : null;
  gore.blood.sample(drawDelay);
  stage.setWarning(!!g?.ultReady, !!g && g.playerHp > 0 && g.playerHp < g.stats.maxHp * 0.3);
  stage.render(drawDelay);
  // Project against the camera that actually drew the interpolated frame.
  if (g) hud.radar.update(g);
}
const loop = new Loop(
  tick,
  poll,
  (start, steps, alpha, elapsed) => {
    // CSS handles cards, fades and pause screens. Leave the last composited
    // world frame in place until the scene changes or its viewport is resized.
    if (!foreground || (!needsDraw && mode !== 'active' && mode !== 'menu')) return;
    if (mode === 'menu') stage.update(elapsed, 0);
    if (run && mode === 'active' && !run.over && (steps || needsDraw)) hud.update(run);
    needsDraw = false;
    // Sample the continuous shader fields at the same instant as the camera.
    drawDelay = mode === 'active' ? (1 - alpha) * worldStep : 0;
    if (mode === 'active' && alpha < 1) {
      motion.blend(alpha);
      try {
        monitor.render(start, steps, render, run);
      } finally {
        motion.restore();
      }
    } else monitor.render(start, steps, render, mode === 'active' ? run : null);
  },
);

function devTools() {
  Object.assign(window, {
    __alterro: {
      get game() {
        return run;
      },
      get mode() {
        return mode;
      },
      sfx,
      stage,
      input,
      beginRun(id: string, trait: TraitId = 'twinbarrel', seed?: number, difficulty: Difficulty = 'normal') {
        const def = ULTIMATES.find((u) => u.id === id);
        if (def) begin(def, trait, difficulty, seed);
        return !!def;
      },
      step(n = 1, alpha = 1) {
        loop.advance(n, undefined, alpha);
      },
      shot(w = 960) {
        stage.render();
        const src = stage.renderer.domElement;
        const c = document.createElement('canvas');
        c.width = w;
        c.height = Math.round((src.height * w) / src.width);
        c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
        return c.toDataURL('image/jpeg', 0.85);
      },
    },
  });
}

async function boot() {
  const label = document.getElementById('loader-text')!;
  const count = document.getElementById('loader-count')!;
  const fill = document.getElementById('loader-fill')!;
  const progress = (name: string, done: number, total: number) => {
    label.textContent = name;
    count.textContent = String(done).padStart(2, '0') + ' / ' + String(total).padStart(2, '0');
    fill.style.transform = 'scaleX(' + done / total + ')';
  };
  try {
    const resources = [
      texturesReady,
      graftedReady,
      particlesReady,
      suitReady,
      salvageReady,
      sfx.preload(),
      document.fonts.load('600 18px Oswald', 'АЛЬТЕРРО 123'),
      document.fonts.load('400 14px "Roboto Condensed"', 'Сектор 01'),
    ];
    let ready = 0;
    const total = resources.length + 1 + FINAL_ROOM;
    progress('Загрузка ресурсов', ready, total);
    await Promise.all(
      resources.map(async (resource) => {
        await resource;
        progress('Загрузка ресурсов', ++ready, total);
      }),
    );
    finishModelLoading();
    progress('Компиляция шейдеров', ++ready, total);
    await warmup(stage, gore, particles, input, hud, (step) => {
      progress('Подготовка секторов', ready + step, total);
    });
    showMenu();
    if (import.meta.env.DEV) devTools();
    loop.advance(1);
    document.getElementById('loader')!.remove();
    loop.start();
  } catch (e) {
    console.error(e);
    label.textContent = 'ОШИБКА ЗАГРУЗКИ. ОБНОВИ СТРАНИЦУ.';
  }
}
void boot();
