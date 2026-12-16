import type { Enemy, Game } from './game';
import type { RoomBuild } from '../render/zones';
import { losClear } from './flowfield';
import { firingPosition } from './firing-position';
import { ENEMIES, FOREMEN, type EnemyDef } from '../data/enemies';
import { HALF_W, HALF_D, FINAL_ROOM } from './arena';
import { sfx } from '../core/sfx';

// Reactor, control deck, armory. The armory already opens with three rams.
const lateArmor = [
  [ENEMIES.ram, ENEMIES.ram, ENEMIES.bulwark],
  [ENEMIES.bulwark, ENEMIES.ram, ENEMIES.bulwark],
  [null, ENEMIES.ram, ENEMIES.bulwark],
];

// The opening encounter, overlaps at two survivors, and the longer gap
// after a total wipe all use the same wave budget and the run's RNG.
export class Encounter {
  bossTurn: Enemy | null = null;
  private remaining = 0;
  private quiet = 0;
  private rams = 0;
  private entrance = 0;

  constructor(private g: Game) {}

  start(room: number, posts?: RoomBuild['posts']) {
    this.bossTurn = null;
    this.quiet = this.rams = 0;
    this.entrance = room === 1 ? 3 : 0;
    // Reserve waves follow the opening group.
    this.remaining = room === FINAL_ROOM ? 0 : room <= 2 ? 1 : room <= 9 ? 2 : 3;
    if (room === 7) this.remaining += 2;
    if (room === 9 || room === 10) this.remaining++;
    if (room === FINAL_ROOM) {
      this.bossTurn = this.g.spawnEnemy(FOREMEN[0], -4.8, -8.5);
      this.g.spawnEnemy(FOREMEN[1], 4.8, -8.5);
      for (const side of [-1, 1]) {
        this.g.spawnEnemy(ENEMIES.husk, 4 * side, -5);
        this.g.spawnEnemy(ENEMIES.spitter, 8 * side, 0);
      }
      sfx.bossRoar();
      this.g.stage.addShake(0.5);
    } else if (!this.entrance) this.spawnWave(false, posts);
  }

  // Hold the turn from the start of the warning through the last frame
  // of the attack. Losing the waiting machine must not interrupt a rush.
  passBossTurn(from: Enemy) {
    if (this.bossTurn !== from) return;
    const partner = this.g.enemies.find((e) => e.boss && e !== from);
    this.bossTurn = partner ?? this.g.boss;
    if (partner?.boss) partner.boss.cooldown = Math.max(partner.boss.cooldown, 0.65);
  }

  get ended() {
    return !this.remaining && this.entrance <= 0 && this.g.room !== FINAL_ROOM && !this.g.enemies.length;
  }

  update(dt: number) {
    if (this.entrance > 0) {
      this.entrance -= dt;
      if (this.entrance <= 0) this.spawnWave(false);
      return;
    }
    const { enemies, ultRunner } = this.g;
    if (!this.remaining || ultRunner.active) return;
    this.quiet = enemies.length ? 0 : this.quiet + dt;
    const thinning =
      enemies.length > 0 &&
      enemies.length <= this.g.rules.reinforce &&
      enemies.every((e) => e.state !== 'spawn');
    if (thinning || this.quiet >= 2 * this.g.rules.cooldown) {
      this.quiet = 0;
      this.remaining--;
      this.spawnWave(true);
    }
  }

  private roomPool(n: number): { def: EnemyDef; w: number }[] {
    const E = ENEMIES;
    // ranged presence runs HIGH throughout — the air should be full of things
    // to dodge, not just teeth to outrun
    // (spitter weights carry a 1.25x bump — the light ranged line leads the hell)
    if (n <= 2)
      return [
        { def: E.husk, w: 4 },
        { def: E.crawler, w: 3 },
        { def: E.spitter, w: 1.25 },
      ]; // surface
    if (n === 3)
      return [
        { def: E.husk, w: 3 },
        { def: E.crawler, w: 2 },
        { def: E.spitter, w: 2.5 },
      ];
    if (n <= 5)
      return [
        { def: E.ram, w: 3 },
        { def: E.polyp, w: 3 },
        { def: E.spitter, w: 1.25 },
        { def: E.crawler, w: 1 },
      ]; // cargo
    if (n === 6)
      return [
        { def: E.husk, w: 3 },
        { def: E.wretch, w: 2 },
        { def: E.spitter, w: 2.5 },
      ]; // quarters
    if (n === 7)
      return [
        { def: E.crawler, w: 5 },
        { def: E.spitter, w: 2.5 },
        { def: E.husk, w: 1 },
      ]; // mess
    if (n === 8)
      return [
        { def: E.spitter, w: 5 },
        { def: E.crawler, w: 2 },
        { def: E.polyp, w: 1 },
      ]; // hydroponics
    if (n <= 10)
      return [
        { def: E.ram, w: 3 },
        { def: E.polyp, w: 3 },
        { def: E.wretch, w: 1 },
        { def: E.spitter, w: 1.25 },
      ]; // engines
    if (n === 11)
      return [
        { def: E.wretch, w: 3 },
        { def: E.spitter, w: 2.5 },
        { def: E.ram, w: 1 },
        { def: E.polyp, w: 1 },
      ];
    if (n === 12)
      return [
        { def: E.wretch, w: 2 },
        { def: E.polyp, w: 3 },
        { def: E.spitter, w: 2.5 },
      ]; // reactor
    if (n === 13)
      return [
        { def: E.wretch, w: 3 },
        { def: E.spitter, w: 3.75 },
        { def: E.polyp, w: 1 },
      ]; // control
    return [
      { def: E.polyp, w: 4 },
      { def: E.ram, w: 2 },
      { def: E.spitter, w: 2.5 },
    ]; // fire control
  }

  private pickWeighted(pool: { def: EnemyDef; w: number }[]): EnemyDef {
    const total = pool.reduce((s, p) => s + p.w, 0);
    let r = this.g.rng.next() * total;
    for (const p of pool) {
      r -= p.w;
      if (r <= 0) return p.def;
    }
    return pool[0].def;
  }

  /** one wave of themed enemies; reinforcements announce themselves */
  private spawnWave(reinforcement: boolean, posts?: RoomBuild['posts']) {
    const n = this.g.room;
    const { rules, difficulty } = this.g;
    let budget = (3.5 + n * 1.1) * 1.21 * rules.wave;
    const picks: EnemyDef[] = [];
    // Authored bombardiers lob over the pipes, unlike flat-firing turrets.
    // Spend the opening budget only once and stagger their first locks.
    if (posts) {
      for (const [i, { x, z, unlockZ }] of posts.entries()) {
        const e = this.g.spawnEnemy(ENEMIES.bombardier, x, z);
        e.post = { unlockZ, shielded: true };
        e.attackCd = (this.g.hazards.postInterval * (0.36 + i * 0.5)) / rules.cooldown;
        budget -= e.def.cost;
      }
    }
    // The opening battery replaces part of the existing wave. Never stack
    // extra static mortars on top of it. Stagger the first salvo.
    let riders = 0;
    if (!reinforcement && this.g.belts.length) {
      const g = this.g,
        p = g.playerPos;
      const props = g.destructibles.map(({ pos, r }) => ({ x: pos.x, z: pos.z, r }));
      for (const belt of g.belts) {
        for (const start of belt.mounts) {
          const point = { x: 0, z: 0 };
          belt.sample(start, point);
          const { x, z } = point;
          const distance = Math.hypot(x - p.x, z - p.z);
          if (distance < 6 || distance > 12 || !losClear(x, z, p.x, p.z, g.obstacles, 0.28)) continue;
          if (!losClear(x, z, p.x, p.z, props, 0.18)) continue;
          const e = g.spawnEnemy(ENEMIES.polyp, x, z);
          e.mount = { belt, start };
          e.attackCd = (1 + 0.58 * riders++) / rules.cooldown;
          budget -= e.def.cost;
        }
      }
    }
    if (!reinforcement && (n === 5 || n === 10 || (n === 11 && this.g.rng.chance(0.35)))) {
      picks.push(ENEMIES.bulwark);
      budget -= ENEMIES.bulwark.cost;
    }
    // Quarters: force a sidestep in the entrance aisle, then alternate
    // flanking fire with a second breach. Pay for both from the normal wave.
    if (n === 6) {
      const flanker = this.remaining === 1 ? ENEMIES.wretch : ENEMIES.ram;
      picks.push(ENEMIES.polyp, flanker);
      budget -= ENEMIES.polyp.cost + flanker.cost;
      // Easy has no bombardier. Split the sightline across both sides of
      // the bunks, including the second wave when the player has relocated.
      if (difficulty === 'normal') {
        picks.push(ENEMIES.polyp);
        budget -= ENEMIES.polyp.cost;
      }
    }
    if (!reinforcement && n === 14) {
      // the armory opens with three heavies bearing down the racks
      for (let i = 0; i < 3; i++) {
        picks.push(ENEMIES.ram);
        budget -= ENEMIES.ram.cost;
      }
    }
    // Reserve room in the formation for armour. The last reinforcement
    // must still present a threat after the opening relic burns out.
    if (n >= 12 && n <= 14) {
      const wave = 2 - this.remaining; // 0 opening, 1 first reserve, 2 final reserve
      const heavy = lateArmor[n - 12][wave];
      if (heavy) {
        picks.push(heavy);
        budget -= heavy.cost * 0.5;
      }
    }
    // Put predictable crossfire on opposite flanks. Keep the deck's main
    // enemy family and budget intact as the room population grows.
    if (difficulty !== 'normal') {
      // Replace one opening ranged slot. Clearing the nest buys the rest of the room.
      const siege =
        !reinforcement &&
        ([2, 4, 5, 6, 8, 10, 12, 14].includes(n) ||
          (difficulty === 'nightmare' && [3, 7, 9, 13].includes(n)));
      const nest = n === 10 || n === 12 || n === 14 ? ENEMIES.incendiary : ENEMIES.bombardier;
      picks.push(siege ? nest : ENEMIES.spitter, n < 4 ? ENEMIES.polyp : ENEMIES.crawler);
      if (difficulty === 'nightmare') picks.push(n % 2 ? ENEMIES.ram : ENEMIES.spitter);
      budget -= n <= 3 ? 0 : 2.5;
    }
    const pool = this.roomPool(n).filter(({ def }) => !riders || def.behavior !== 'turret');
    let guard = 60;
    while (budget > 0.4 && guard-- > 0) {
      const def = this.pickWeighted(pool);
      if (def.cost > budget + 0.3) continue;
      picks.push(def);
      budget -= def.cost;
    }

    let hasFireRam = this.g.enemies.some((e) => e.def.fireTrail);
    const placed: { x: number; z: number }[] = [];
    for (const pick of picks) {
      const fixed = pick.speed === 0;
      const lane = fixed ? firingPosition(this.g, pick) : null;
      // Preserve the wave when there is no clear lane. A spitter can reposition.
      const def = fixed && !lane ? ENEMIES.spitter : pick;
      let x = lane?.x ?? 0;
      let z = lane?.z ?? 0;
      let valid = !!lane;
      for (let attempt = 0; !valid && attempt < 100; attempt++) {
        x = this.g.rng.range(-HALF_W + 1.6, HALF_W - 1.6);
        z = this.g.rng.range(-HALF_D + 1.6, HALF_D - 7.5);
        if (difficulty !== 'normal' && placed.length < 3 && attempt < 32) {
          x = (placed.length % 2 ? -1 : 1) * this.g.rng.range(3.2, 9.7);
          z = Math.max(-12.4, Math.min(12.4, this.g.playerPos.z + this.g.rng.range(-6, 4)));
        }
        const dp = Math.hypot(x - this.g.playerPos.x, z - this.g.playerPos.z);
        if (dp < 6) continue;
        if (placed.some((p) => Math.hypot(p.x - x, p.z - z) < 1.4)) continue;
        if (
          this.g.obstacles.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + Math.max(0.8, def.radius + 0.25))
        )
          continue;
        const clearance = def.radius + 0.25;
        if (this.g.destructibles.some((d) => Math.hypot(d.pos.x - x, d.pos.z - z) < d.r + clearance))
          continue;
        if (this.g.reservations.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + clearance)) continue;
        if (this.g.enemies.some((e) => Math.hypot(e.pos.x - x, e.pos.z - z) < e.radius + clearance)) continue;
        valid = true;
        break;
      }
      if (!valid) continue;
      placed.push({ x, z });
      // Introduce the variant in Machinery. Replace the second, fifth, ...
      // successful ram placements without touching budgets or the spawn RNG.
      // Never overlap two incendiary rams across incoming waves.
      const upgrade = n >= 9 && def === ENEMIES.ram && this.rams++ % 3 === 1 && !hasFireRam;
      if (upgrade) hasFireRam = true;
      const e = this.g.spawnEnemy(upgrade ? ENEMIES.fireRam : def, x, z);
      if (def.behavior === 'artillery') e.attackCd = (this.g.rules.interval * 0.54) / rules.cooldown;
      if (reinforcement) {
        e.aggroed = true;
        this.g.stage.ring(e.pos, 1.6, 0xff5030, 0.6);
      }
    }
    if (reinforcement) {
      sfx.slamWarn();
      this.g.stage.addShake(0.2);
    }
  }
}
