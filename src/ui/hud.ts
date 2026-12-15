import { difficulties } from '../data/difficulty';
import { FOREMEN } from '../data/enemies';
import { sign } from './insignia';
import type { Game } from '../game/game';
import { FINAL_ROOM } from '../game/game';
import { zoneForRoom } from '../render/zones';
import { sfx } from '../core/sfx';
import { kbd, padBtn, hint } from './glyphs';

/** "press this to fire the ult", under the big МОДУЛЬ ГОТОВ banner: the
 * keyboard variant is a full space-bar cap; the gamepad variant a circled A */
const ULT_HINT = hint(`${kbd('ПРОБЕЛ', true)} — АКТИВИРОВАТЬ`, `${padBtn('A')} — АКТИВИРОВАТЬ`);
/** lighter variant tucked under the small Dread ring */
const RING_HINT = hint('ПРОБЕЛ — АКТИВИРОВАТЬ', `${padBtn('A')} — АКТИВИРОВАТЬ`);

// HUD: integrity, rite (level/xp), room, boss vitality, and the Dread ring.
// The ring ignites when charged — low choir drone until spent (DESIGN.md §8).

const RING_CIRC = 263.9;

export class Hud {
  private root = document.getElementById('hud')!;
  private hpFill = document.getElementById('hp-fill')!;
  private xpFill = document.getElementById('xp-fill')!;
  private levelNum = document.getElementById('level-num')!;
  private roomLabel = document.getElementById('room-label')!;
  private bossWrap = document.getElementById('boss-wrap')!;
  private bosses = FOREMEN.map((def) => {
    const row = document.createElement('div');
    const bar = document.createElement('div');
    const fill = document.createElement('div');
    row.className = 'foreman';
    row.style.setProperty('--lens', '#' + def.eyeColor.toString(16).padStart(6, '0'));
    row.textContent = def.name;
    bar.className = 'boss-bar';
    fill.className = 'boss-fill';
    bar.append(fill);
    row.append(bar);
    this.bossWrap.append(row);
    return { def, row, fill, lastHp: -1 };
  });
  private dreadWrap = document.getElementById('dread-wrap')!;
  private dreadFill = document.getElementById('dread-fill') as unknown as SVGCircleElement;
  private dreadHint = document.getElementById('dread-hint')!;
  private announceEl = document.getElementById('announce')!;
  private ultTimer = document.getElementById('ult-timer')!;
  // Rewind the same compositor animations. Reading offsetWidth to restart
  // a CSS animation forced layout inside the hit or level-up simulation tick.
  private banner = new Animation(
    new KeyframeEffect(
      this.announceEl,
      [
        { opacity: 0, transform: 'translate(-50%, -50%) scale(1.1)' },
        { opacity: 1, transform: 'translate(-50%, -50%) scale(1)', offset: 0.12 },
        { opacity: 1, offset: 0.75 },
        { opacity: 0, transform: 'translate(-50%, -55%) scale(0.98)' },
      ],
      { duration: 1600, easing: 'ease-out' },
    ),
  );
  private countdown = new Animation(
    new KeyframeEffect(
      this.ultTimer,
      [
        { opacity: 0.2, transform: 'translate(-50%, -50%) scale(1.7)' },
        { opacity: 1, transform: 'translate(-50%, -50%)', offset: 0.3 },
        { opacity: 0.85, transform: 'translate(-50%, -50%)' },
      ],
      { duration: 500, easing: 'ease-out' },
    ),
  );
  private wasCharged = false;
  /** last time ANY center banner was posted (ms) — the ready re-post waits for
   * the area to be idle so it never stomps a room/level/notify announcement */
  private lastAnnounceAt = -9999;
  /** last whole-second shown on the Overload countdown */
  private lastUltTimer = -1;
  // last written values — the HUD only touches the DOM (and only reflows) when
  // a value actually changes, not 60× a second
  private lastHp = -1;
  private lastXp = -1;
  private lastLevel = -1;
  private lastRoom = -1;
  private lastDash = -1;

  private revives = document.getElementById('revive-num')!;
  private hpNum = document.getElementById('hp-num')!;
  private xpNum = document.getElementById('xp-num')!;
  private chargeNum = document.getElementById('charge-num')!;
  private exit = document.createElement('div');
  private nest = document.createElement('div');
  private nestHp = document.createElement('i');

  constructor() {
    this.exit.id = 'exit';
    this.exit.className = 'hidden';
    this.exit.innerHTML = sign('down') + 'К шлюзу';
    this.root.appendChild(this.exit);
    this.nest.id = 'bombardier';
    this.nest.hidden = true;
    this.nest.append('Бомбардир', this.nestHp);
    this.root.appendChild(this.nest);
    document.getElementById('hp-label')!.insertAdjacentHTML('afterbegin', sign('vitality'));
    document.getElementById('revives')!.insertAdjacentHTML('afterbegin', sign('rebirth'));
    document.getElementById('xp-label')!.insertAdjacentHTML('afterbegin', sign('rank'));
    // the ring hint reads ПРОБЕЛ on keyboard, (A) on a pad — CSS picks which
    this.dreadHint.innerHTML = RING_HINT;
  }

  /** big center text, fades on its own — notification only. `sub` is optional
   * centered HTML (a control hint) shown under the title. */
  announce(text: string, sub?: string, promotion = false) {
    this.announceEl.classList.toggle('promotion', promotion);
    this.announceEl.innerHTML = sub
      ? `<span class="ann-main">${text}</span><span class="ann-sub">${sub}</span>`
      : `<span class="ann-main">${text}</span>`;
    this.banner.currentTime = 0;
    this.banner.play();
    this.lastAnnounceAt = performance.now();
  }

  /** the hall introduces itself as you step through the door — with a short hint for moving floors */
  announceRoom(n: number) {
    const tip =
      n === 9
        ? 'Турели движутся по периметру'
        : n === 10
          ? 'Боковые ленты меняют направление'
          : n === 11
            ? 'Бирюзовые ленты ведут к проходам между трубами'
            : undefined;
    this.announce(n === FINAL_ROOM ? 'ЛИТЕЙНЫЙ ДОК' : zoneForRoom(n).name.toUpperCase(), tip);
  }

  warmCharge() {
    this.dreadWrap.classList.add('charged');
    this.dreadHint.classList.remove('hidden');
    this.dreadFill.style.strokeDashoffset = '0';
    this.lastDash = -1;
    this.announce('МОДУЛЬ ГОТОВ', ULT_HINT);
  }

  show(visible: boolean) {
    this.root.classList.toggle('hidden', !visible);
    if (!visible) {
      sfx.setDrone(false);
      this.wasCharged = false;
      this.dreadWrap.classList.remove('charged');
      this.dreadHint.classList.add('hidden');
      this.banner.cancel();
      this.countdown.cancel();
      this.lastUltTimer = -1;
      this.ultTimer.classList.add('hidden');
    }
  }

  setRingColor(css: string, id: string) {
    this.lastRoom = -1;
    document.getElementById('dread-icon')!.innerHTML = sign(id);
    document.documentElement.style.setProperty('--relic', css);
    (this.dreadFill.style as CSSStyleDeclaration).stroke = css;
  }

  update(g: Game) {
    const source = g.enemies.find((e) => e.def.behavior === 'artillery' && e.state !== 'spawn');
    const hidden = !source || g.over;
    if (this.nest.hidden !== hidden) this.nest.hidden = hidden;
    if (source && !g.over) {
      const { x, y } = g.stage.toScreen(source.pos.x, 2.12, source.pos.z);
      const left = Math.max(67, Math.min(innerWidth - 67, x));
      const top = Math.max(98, Math.min(innerHeight - 44, y));
      this.nest.style.translate = Math.round(left) + 'px ' + Math.round(top) + 'px';
      this.nest.style.setProperty('--bearing', Math.atan2(left - x, y - top || 1) + 'rad');
      this.nest.classList.toggle('armed', source.state === 'windup' && !source.frenzied);
      this.nestHp.style.transform = 'scaleX(' + Math.max(0, source.hp / source.maxHp) + ')';
    }
    this.exit.classList.toggle(
      'hidden',
      !g.roomCleared || g.over || g.paused || g.rewards.pendingLevelUps > 0,
    );
    const hpText = Math.ceil(g.playerHp) + ' / ' + g.stats.maxHp;
    const xpText = g.xp + ' / ' + g.xpNext;
    const returns = '×' + g.revivesLeft;
    if (this.revives.textContent !== returns) this.revives.textContent = returns;
    if (this.hpNum.textContent !== hpText) this.hpNum.textContent = hpText;
    if (this.xpNum.textContent !== xpText) this.xpNum.textContent = xpText;
    const hp = Math.max(0, Math.round((g.playerHp / g.stats.maxHp) * 100));
    if (hp !== this.lastHp) {
      this.hpFill.style.transform = 'scaleX(' + hp / 100 + ')';
      this.lastHp = hp;
    }
    const xp = Math.min(100, Math.round((g.xp / g.xpNext) * 100));
    if (xp !== this.lastXp) {
      this.xpFill.style.transform = 'scaleX(' + xp / 100 + ')';
      this.lastXp = xp;
    }
    if (g.level !== this.lastLevel) {
      this.levelNum.textContent = String(g.level);
      this.lastLevel = g.level;
    }
    if (g.room !== this.lastRoom) {
      document.getElementById('room-count')!.textContent =
        (g.difficulty === 'normal' ? '' : difficulties[g.difficulty].label + ' · ') +
        'Сектор ' +
        String(g.room).padStart(2, '0') +
        ' / ' +
        FINAL_ROOM;
      this.roomLabel.textContent =
        g.room === FINAL_ROOM ? 'ЛИТЕЙНЫЙ ДОК' : zoneForRoom(g.room).name.toUpperCase();
      this.lastRoom = g.room;
    }

    const inFoundry = g.room === FINAL_ROOM && !!g.boss;
    this.bossWrap.classList.toggle('hidden', !inFoundry);
    if (inFoundry) {
      for (const gauge of this.bosses) {
        const boss = g.enemies.find((e) => e.def === gauge.def);
        const hp = boss ? Math.ceil((boss.hp / boss.maxHp) * 100) : 0;
        if (hp !== gauge.lastHp) {
          gauge.row.classList.toggle('down', !boss);
          gauge.fill.style.transform = 'scaleX(' + hp / 100 + ')';
          gauge.lastHp = hp;
        }
        gauge.row.classList.toggle('lead', g.encounter.bossTurn === boss);
      }
    }

    const frac = g.chargeFraction;
    const dash = Math.round(RING_CIRC * (1 - frac));
    if (dash !== this.lastDash || g.ultReady !== this.wasCharged) {
      this.chargeNum.textContent = Math.floor(frac * 100) + '%';
      this.dreadFill.style.strokeDashoffset = String(dash);
      this.lastDash = dash;
    }
    const charged = g.ultReady;
    this.dreadWrap.classList.toggle('charged', charged);
    this.dreadHint.classList.toggle('hidden', !charged);
    if (charged && !this.wasCharged) {
      sfx.ready();
      sfx.setDrone(true);
      this.announce('МОДУЛЬ ГОТОВ', ULT_HINT);
    } else if (!charged && this.wasCharged) {
      sfx.setDrone(false);
    }
    this.wasCharged = charged;
    // while the relic sits ready and unused, re-post the banner every 3s — but
    // ONLY when the banner area has been idle 3s, so it never stomps a room-name,
    // level-up, or "no targets" announcement sharing the same element (silent)
    if (charged && !g.ultActive && !g.paused && !g.over && performance.now() - this.lastAnnounceAt >= 3000) {
      this.announce('МОДУЛЬ ГОТОВ', ULT_HINT);
    }

    // Overcharge's last 5 seconds: a big ticking countdown, notification-style
    const ot = g.overloadT;
    if (ot > 0 && ot <= 5 && !g.paused && !g.over) {
      const sec = Math.max(1, Math.ceil(ot));
      if (sec !== this.lastUltTimer) {
        this.ultTimer.textContent = String(sec);
        this.countdown.currentTime = 0;
        this.countdown.play();
        this.lastUltTimer = sec;
      }
      this.ultTimer.classList.remove('hidden');
    } else if (this.lastUltTimer !== -1) {
      this.ultTimer.classList.add('hidden');
      this.lastUltTimer = -1;
    }
  }
}
