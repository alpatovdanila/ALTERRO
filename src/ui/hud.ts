import { t, h, escapeText, onLanguage } from '../i18n';
import { difficulties } from '../data/difficulty';
import { FOREMEN } from '../data/enemies';
import { sign } from './insignia';
import { Radar } from './radar';
import { mountEnemyComparison } from './enemy-comparison';
import type { Game } from '../game/game';
import { FINAL_ROOM } from '../game/game';
import { zoneForRoom } from '../render/zones';
import { sfx } from '../core/sfx';
import { kbd, padBtn, hint } from './glyphs';

const ultimateHint = () =>
  hint(
    kbd(h('input.space'), true) + ' — ' + h('hud.activate'),
    padBtn('A') + ' — ' + h('hud.activate'),
    h('hud.tap'),
  );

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
    const phase = document.createElement('span');

    phase.hidden = true;
    row.append(phase);
    bar.className = 'boss-bar';
    fill.className = 'boss-fill';
    bar.append(fill);
    row.append(bar);
    this.bossWrap.append(row);
    return { def, row, fill, phase, lastHp: -1 };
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
  readonly radar = new Radar(this.root);

  constructor() {
    mountEnemyComparison(this.root);
    this.exit.id = 'exit';
    this.exit.className = 'hidden';

    this.root.appendChild(this.exit);
    document.getElementById('hp-label')!.insertAdjacentHTML('afterbegin', sign('vitality'));
    document.getElementById('revives')!.insertAdjacentHTML('afterbegin', sign('rebirth'));
    document.getElementById('xp-label')!.insertAdjacentHTML('afterbegin', sign('rank'));
    onLanguage(() => {
      this.lastRoom = -1;
      this.exit.innerHTML = sign('down') + h('hud.exit');
      for (const { row, def, phase } of this.bosses) {
        row.firstChild!.textContent = def.name;
        phase.textContent = t('hud.phase');
      }
      this.dreadHint.innerHTML = hint(
        h('input.space') + ' — ' + h('hud.activate'),
        padBtn('A') + ' — ' + h('hud.activate'),
      );
    });
  }

  /** big center text, fades on its own — notification only. `sub` is optional
   * centered HTML (a control hint) shown under the title. */
  announce(text: string, sub?: string, promotion = false) {
    this.announceEl.classList.toggle('promotion', promotion);
    this.announceEl.innerHTML = sub
      ? `<span class="ann-main">${escapeText(text)}</span><span class="ann-sub">${sub}</span>`
      : `<span class="ann-main">${escapeText(text)}</span>`;
    this.banner.playbackRate = promotion ? 1.6 : 1;
    this.banner.currentTime = 0;
    this.banner.play();
    this.lastAnnounceAt = performance.now();
  }

  /** the hall introduces itself as you step through the door — with a short hint for moving floors */
  announceRoom(n: number) {
    const tip =
      n === 9 ? h('hud.belt9') : n === 10 ? h('hud.belt10') : n === 11 ? h('hud.belt11') : undefined;
    this.announce(zoneForRoom(n).name.toUpperCase(), tip);
  }

  warmCharge() {
    this.dreadWrap.classList.add('charged');
    this.dreadHint.classList.remove('hidden');
    this.dreadFill.style.strokeDashoffset = '0';
    this.lastDash = -1;
    this.announce(t('hud.ready'), ultimateHint());
  }

  show(visible: boolean) {
    this.root.classList.toggle('hidden', !visible);
    if (!visible) {
      this.radar.clear();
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
    this.exit.classList.toggle('hidden', !g.canExit || g.over || g.paused);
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
        difficulties[g.difficulty].label +
        ' · ' +
        t('hud.sector', { room: String(g.room).padStart(2, '0') }) +
        ' / ' +
        FINAL_ROOM;
      this.roomLabel.textContent = zoneForRoom(g.room).name.toUpperCase();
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
        const phase2 = !!boss?.boss?.phase2;
        if (gauge.phase.hidden === phase2) gauge.phase.hidden = !phase2;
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
      this.announce(t('hud.ready'), ultimateHint());
    } else if (!charged && this.wasCharged) {
      sfx.setDrone(false);
    }
    this.wasCharged = charged;
    // while the relic sits ready and unused, re-post the banner every 3s — but
    // ONLY when the banner area has been idle 3s, so it never stomps a room-name,
    // level-up, or "no targets" announcement sharing the same element (silent)
    if (charged && !g.ultActive && !g.paused && !g.over && performance.now() - this.lastAnnounceAt >= 3000) {
      this.announce(t('hud.ready'), ultimateHint());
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
