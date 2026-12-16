import { difficulties, type Difficulty } from '../data/difficulty';
import { t } from '../i18n';
import * as THREE from 'three';
import type { Stage, Collider } from '../render/scene';
import type { Input } from '../core/input';
import type { Particles } from '../render/particles';
import type { Gore } from './gore';
import type { PlayerStats, CardContext } from '../data/cards';
import type { TraitId } from '../data/traits';
import { targetable, type Destructible, type Enemy, type GameEvents, type RunStats } from './entities';
import { OVERCHARGE, WINDUP_SECONDS, type UltimateDef, TIER_MULT } from '../data/ultimates';
import { type EnemyDef, scaleDamage, scaleHp } from '../data/enemies';
import { Rng } from '../core/rng';
import { sfx } from '../core/sfx';
import { buildEnemy } from '../render/meshes';
import { Actors } from '../render/actors';
import { Behavior } from './behavior';
import { Cover } from './cover';
import { Encounter } from './encounter';
import { Hazards } from './hazards';
import { Impact } from './impact';
import { Projectiles } from './projectiles';
import { Rewards } from './rewards';
import { FlowField, losClear } from './flowfield';
import type { Belt } from './conveyors';
import { pushBarrels } from './barrels';
import { UltimateRunner } from './ultimates';
import { HALF_D, HALF_W, FINAL_ROOM, constrain } from './arena';

export type { Enemy, EnemyState, GameEvents, Destructible, RunStats } from './entities';
export { FINAL_ROOM } from './arena';

// A run owns persistent progression. Encounter, effects, agents and shots
// have room lifetimes. No browser timers outlive the run that scheduled them.
export class Game {
  readonly rng: Rng;
  readonly cardRng: Rng;
  readonly playerPos = new THREE.Vector3();
  readonly playerVel = new THREE.Vector3();
  readonly stats: PlayerStats = {
    maxHp: 100,
    damage: 10.4,
    fireRate: 2,
    moveSpeed: 5.72,
    multishot: 1,
    pierce: 0,
    ricochet: 0,
    burnDps: 0,
    lifesteal: 0,
    critChance: 0,
    chargeRateBonus: 0,
    openingBonus: 0,
    finisherBonus: 0,
    guardHits: 0,
    emergencyHeal: 0,
  };
  private readonly baseFireRate = this.stats.fireRate;
  readonly stats2: RunStats = { kills: 0, damageDealt: 0, ultUses: 0, room: 1, timeSec: 0 };
  playerHp = this.stats.maxHp;
  invulnT = 0;
  private spentRevives = 0;
  get revivesLeft() {
    return 1 + (this.cardRanks.rebirth ?? 0) - this.spentRevives;
  }
  resDropT = 0;
  resShieldT = 0;
  recoil = 0;
  facing = Math.PI;
  moving = false;
  private fireCd = 0;
  private hurtCdT = 0;
  private stepT = 0;
  private redTime = 0;
  private ending: { result: 'victory' | 'death'; delay: number } | null = null;
  // Wall time feeds the results screen. World time drives animation during a target lock.
  worldTime = 0;
  ultTier = 1;
  ultCharge = 0;
  // Charge earned faster than the capacitor recovers is banked, never lost.
  // Recovery alone cannot grant charge. The first charge has no rate limit.
  private recovered = 1;
  get chargeFraction() {
    return Math.min(this.recovered, this.ultCharge / this.ultChargeNeed);
  }
  cardRanks: Record<string, number> = {};
  private spentGuards = 0;
  private guardRecovery = 0;
  private injectorCooldown = 0;
  ultWindupT = 0;
  overloadT = 0;
  shieldHitT = 0;
  cheatFullUlt = false;
  level = 1;
  xp = 0;
  xpNext = 12;
  room = 1;
  roomCleared = false;
  paused = false;
  over = false;
  tauntPos: THREE.Vector3 | null = null;
  tauntDamage: (amount: number) => void = () => {};
  readonly burnZones: {
    x: number;
    z: number;
    r: number;
    t: number;
    dps: number;
    hurtsPlayer?: boolean;
    incendiary?: boolean;
    /** Flame height for the ram's trail. Ordinary pools have no vertical jet. */
    ramFlame?: number;
  }[] = [];
  readonly enemies: Enemy[] = [];
  readonly destructibles: Destructible[] = [];
  obstacles: Collider[] = [];
  belts: Belt[] = [];
  reservations: Collider[] = [];
  solidObstacles: Collider[] = [];
  readonly flow = new FlowField(2 * HALF_W, 2 * HALF_D);
  private flowT = 0;
  private coverMoved = false;
  readonly ultRunner = new UltimateRunner(this);
  readonly encounter = new Encounter(this);
  readonly shots = new Projectiles(this);
  readonly rewards = new Rewards(this);
  private readonly ai = new Behavior(this);
  private readonly cover = new Cover(this);
  private readonly hits = new Impact(this);
  readonly hazards = new Hazards(this);
  private readonly actors: Actors;

  constructor(
    readonly stage: Stage,
    readonly gore: Gore,
    readonly particles: Particles,
    readonly input: Input,
    seed: number,
    readonly ultDef: UltimateDef,
    readonly trait: TraitId,
    readonly events: GameEvents,
    readonly difficulty: Difficulty = 'normal',
  ) {
    this.rng = new Rng(seed);
    this.cardRng = new Rng(seed ^ 0x74696572);
    this.actors = new Actors(this);
    this.loadRoom(1);
  }

  get rules() {
    return difficulties[this.difficulty];
  }
  private rigs: ReturnType<typeof buildEnemy>[] = [];
  private entry!: ReturnType<Game['snapshot']>;
  private snapshot() {
    return {
      rng: this.rng.snapshot(),
      cards: this.cardRng.snapshot(),
      stats: { ...this.stats },
      run: { ...this.stats2 },
      pending: this.rewards.pendingLevelUps,
      data: {
        playerHp: this.playerHp,
        ultCharge: this.ultCharge,
        recovered: this.recovered,
        worldTime: this.worldTime,
        xp: this.xp,
        xpNext: this.xpNext,
        level: this.level,
        ultTier: this.ultTier,
        cardRanks: { ...this.cardRanks },
      },
    };
  }

  restartRoom() {
    // Restore the exact room-entry roll. Restarts cannot farm XP, healing
    // or charge. Spending either resurrection is permanent.
    this.rng.restore(this.entry.rng);
    this.cardRng.restore(this.entry.cards);
    Object.assign(this.stats, this.entry.stats);
    Object.assign(this.stats2, this.entry.run);
    Object.assign(this, this.entry.data);
    this.cardRanks = { ...this.entry.data.cardRanks };
    // A ticket already spent inside a failed room can't be rolled again.
    if (this.spentRevives > 1) this.cardRanks.rebirth = 1;
    this.rewards.pendingLevelUps = this.entry.pending;
    this.over = false;
    this.ending = null;
    this.resShieldT = this.resDropT = this.invulnT = this.hurtCdT = 0;
    this.actors.playerMesh.root.visible = true;
    this.loadRoom(this.room, false);
  }

  private clearRoom(bank: boolean) {
    this.ultRunner.abort();
    this.shots.clear();
    this.rewards.clear(bank);
    this.gore.clear();
    this.hazards.reset();
    for (const rig of this.rigs) rig.release();
    this.rigs.length = 0;
    this.particles.clear();
    this.stage.resetEffects();
    for (const d of this.destructibles) d.mesh.removeFromParent();
    this.enemies.length = this.destructibles.length = this.burnZones.length = 0;
    this.tauntPos = null;
    this.tauntDamage = () => {};
    this.redTime = 0;
    document.getElementById('fx-red')!.style.opacity = '0';
  }

  destroy() {
    this.clearRoom(false);
    this.actors.dispose();
  }

  loadRoom(n: number, bank = true) {
    this.clearRoom(bank);
    this.entry = this.snapshot();
    this.room = n;
    this.spentGuards = this.guardRecovery = this.injectorCooldown = 0;
    this.stats2.room = Math.max(this.stats2.room, n);
    this.roomCleared = false;
    this.fireCd = this.recoil = this.ultWindupT = this.overloadT = this.shieldHitT = 0;
    this.playerPos.set(0, 0, HALF_D - 2);
    this.playerVel.setScalar(0);
    this.moving = false;
    this.facing = Math.PI;
    const build = this.stage.buildRoom(this.rng, {
      room: n,
      boss: n === FINAL_ROOM,
      elite: n === 5 || n === 10,
    });
    this.obstacles = build.colliders;
    this.belts = build.belts ?? [];
    this.reservations = build.reservations ?? [];
    // Reserve fixed enemy positions for loose props only. Once the opening
    // wave spawns, the enemies themselves occupy those spaces.
    const reserved = build.posts ? this.reservations.concat(build.posts) : this.reservations;
    this.cover.place(n, reserved, build.explosives, build.floorCups);
    this.refreshSolidObstacles();
    this.stage.snapCamera(this.playerPos.z);
    this.stage.setDoorOpen(false);
    this.events.onRoomStart(n);
    this.encounter.start(n, build.posts);
    this.actors.playerMesh.root.rotation.y = this.facing;
    this.actors.update(0);
  }

  refreshSolidObstacles() {
    this.gore.physics.setCover(this.obstacles);
    this.solidObstacles = this.obstacles.filter((o) => !this.destructibles.some((d) => d.collider === o));
    this.flow.setObstacles(this.obstacles);
    this.flow.compute(this.playerPos.x, this.playerPos.z);
    this.flowT = 0.25;
  }

  damageDestructible(d: Destructible, amount: number) {
    this.cover.damage(d, amount);
  }
  damageEnemy(...args: Parameters<Impact['damageEnemy']>) {
    this.hits.damageEnemy(...args);
  }
  killEnemy(...args: Parameters<Impact['killEnemy']>) {
    this.hits.killEnemy(...args);
  }
  consumeLevelUp() {
    return this.rewards.consumeLevelUp();
  }

  get boss() {
    return this.enemies.find((e) => e.boss) ?? null;
  }
  get overloadShield() {
    return this.overloadT > 0 || (this.ultDef.id === 'overload' && this.ultWindupT > 0);
  }
  get ultActive() {
    return this.ultRunner.active || this.overloadT > 0;
  }
  refundDread(fraction: number) {
    this.ultCharge = this.ultChargeNeed * fraction;
    this.recovered = 1;
  }

  addDread(points: number) {
    if (this.ultWindupT > 0 || this.ultActive) return;
    const rate = (1 + this.stats.chargeRateBonus) * this.rules.charge;
    this.ultCharge = Math.min(this.ultChargeNeed, this.ultCharge + points * rate);
  }

  nearestEnemy(from: THREE.Vector3, exclude?: Set<Enemy> | Enemy, visible = false) {
    let best: Enemy | null = null,
      dist = Infinity;
    for (const enemy of this.enemies) {
      if (!targetable(enemy) || enemy === exclude || (exclude instanceof Set && exclude.has(enemy)))
        continue;
      const d = from.distanceToSquared(enemy.pos);
      if (d >= dist) continue;
      if (visible && !losClear(from.x, from.z, enemy.pos.x, enemy.pos.z, this.solidObstacles, 0.25)) continue;
      best = enemy;
      dist = d;
    }
    return best;
  }

  nearestVisibleEnemy(from: THREE.Vector3) {
    return this.nearestEnemy(from, undefined, true);
  }

  endOverload() {
    if (this.ultDef.id !== 'overload') return;
    this.ultWindupT = this.overloadT = this.shieldHitT = 0;
    this.stage.setCamLift(0);
  }

  get canExit() {
    return this.roomCleared && !this.rewards.blocksExit && !this.hazards.strikes.length;
  }

  finish(result: 'victory' | 'death') {
    if (this.over) return;
    this.over = true;
    if (result === 'victory') this.endOverload();
    this.ultRunner.abortStrike();
    this.ending = { result, delay: result === 'victory' ? 1.4 : 1.2 };
  }

  update(realDt: number) {
    if (this.paused) return;
    const dt = realDt * this.ultRunner.timeScale;
    if (this.redTime > 0 && (this.redTime -= dt) <= 0) document.getElementById('fx-red')!.style.opacity = '0';
    if (this.over) {
      if (this.ending && (this.ending.delay -= dt) <= 0) {
        const { result } = this.ending;
        this.ending = null;
        if (result === 'victory') this.events.onVictory();
        else this.events.onDeath();
      }
      return;
    }
    this.stats2.timeSec += realDt;
    this.worldTime += dt;
    this.invulnT = Math.max(0, this.invulnT - dt);
    this.hurtCdT = Math.max(0, this.hurtCdT - dt);
    // Combat time only. A hit resets the clean interval, not the injector.
    if (this.enemies.length) {
      if (this.spentGuards && (this.guardRecovery -= dt) <= 1e-8) {
        this.spentGuards--;
        this.guardRecovery = 14;
      }
      this.injectorCooldown = Math.max(0, this.injectorCooldown - dt);
    }
    if (!this.ultActive && this.ultWindupT <= 0 && this.recovered < 1) {
      const seconds = this.ultDef.recoverySeconds ?? 12.5;
      this.recovered = Math.min(1, this.recovered + (dt * (1 + this.stats.chargeRateBonus)) / seconds);
    }
    if (this.cheatFullUlt && this.ultWindupT <= 0) {
      this.ultCharge = this.ultChargeNeed;
      this.recovered = 1;
    }
    sfx.setCombat(this.enemies.length > 0);
    sfx.tick(realDt);
    this.flowT -= dt;
    if (this.flowT <= 0) {
      if (this.coverMoved) {
        this.flow.setObstacles(this.obstacles);
        this.coverMoved = false;
      }
      this.flow.compute(this.playerPos.x, this.playerPos.z);
      this.flowT = 0.25;
    }
    for (const belt of this.belts) belt.step(dt);
    for (const e of this.enemies) if (e.mount) e.mount.belt.sample(e.mount.start, e.pos);
    this.updatePlayer(dt, realDt);
    if (this.paused) return;
    this.ultRunner.update(dt, realDt);
    this.ai.update(dt);
    this.shots.update(dt);
    this.cover.update(dt);
    this.hazards.update(dt);
    this.gore.physics.follow(this.playerPos, this.enemies, dt);
    if (!this.over) {
      this.encounter.update(dt);
      this.updatePowers(dt);
      this.rewards.update(dt);
    }
    this.actors.update(dt);
  }

  private updatePowers(dt: number) {
    if (this.resDropT > 0) {
      this.resDropT -= dt;
      if (this.resDropT <= 0) {
        // impact: the crusader lands where he fell
        this.stage.addShake(0.55);
        this.gore.physics.blast(this.playerPos, 5, 7);
        this.stage.ring(this.playerPos, 4, 0xd8c25a, 0.5);
        this.particles.electric(this.playerPos.clone().setY(1), 8, 0xd8c25a);
        this.particles.puff(this.playerPos.clone().setY(0.3), 4, { size: 1 });
        sfx.slamWarn();
      }
    }
    if (this.resShieldT > 0) this.resShieldT -= dt;
    if (this.overloadShield) {
      this.shieldHitT = Math.max(0, this.shieldHitT - dt);
    }
    if (this.overloadT > 0) {
      this.overloadT = this.overloadT <= dt + 1e-8 ? 0 : this.overloadT - dt;
      // ambient blue crackle around the crusader while the relic runs hot
      if (this.rng.chance(dt * 10)) {
        this.particles.electric(this.playerPos.clone().setY(0.9 + this.rng.next()), 1, 0x4aa0ff);
      }
    }
    // pull the camera up an extra 10m while Overcharge OR the missile salvo runs
    this.stage.setCamLift(Math.max(this.overloadShield ? 10 : 0, this.ultRunner.camLift));
  }

  get cardCtx(): CardContext {
    return {
      stats: this.stats,
      ranks: this.cardRanks,
      heal: (n) => {
        this.playerHp = Math.min(this.stats.maxHp, this.playerHp + n);
      },
    };
  }

  get ultPotencyMult(): number {
    return TIER_MULT[this.ultTier - 1];
  }
  get ultChargeNeed(): number {
    return this.ultDef.chargeNeed;
  }
  get ultReady(): boolean {
    if (this.roomCleared && this.ultDef.id === 'overload') return false;
    return this.chargeFraction >= 1 && !this.ultActive && this.ultWindupT <= 0;
  }
  spawnEnemy(def: EnemyDef, x: number, z: number): Enemy {
    const bileFan = def.behavior === 'ranged' && (this.room >= 5 || this.difficulty !== 'normal');
    const mesh = buildEnemy(def);
    this.rigs.push(mesh);
    mesh.root.position.set(x, -1.2, z);
    this.stage.scene.add(mesh.root);
    const e: Enemy = {
      def,
      hp: scaleHp(def.hp, this.room),
      maxHp: scaleHp(def.hp, this.room),
      pos: new THREE.Vector3(x, 0, z),
      radius: def.radius,
      damage: Math.max(this.rules.minHit, Math.round(this.rules.damage * scaleDamage(def.damage, this.room))),
      state: 'spawn',
      stateT: 0.8,
      attackCd: this.rng.range(0.2, 1),
      kb: new THREE.Vector3(),
      lungeDir: new THREE.Vector3(),
      lungeHit: false,
      tread: def.fireTrail ? new THREE.Vector3() : undefined,
      bileFan,
      mesh,
      hitFlashT: 0,
      burnT: 0,
      burnDps: 0,
      burnTickT: 0,
      frenzied: false,
      frenzyDotT: 0,
      targetEnemy: null,
      fireLight: null,
      facing: 0,
      walkPhase: this.rng.range(0, 6.28),
      animSpeed: 0,
      torn: new Set(),
      aggroed: false,
      boss:
        def.behavior === 'boss'
          ? {
              attack: 'idle',
              attackT: 0,
              cooldown: 2,
              chargeDir: new THREE.Vector3(),
              chargeHit: false,
              phase2: false,
              addsSpawned: [false, false],
              addsPending: 0,
              addsDelayT: 0,
            }
          : null,
    };
    this.enemies.push(e);

    return e;
  }

  resurrect() {
    if (!this.revivesLeft || !this.over) return;
    this.spentRevives++;
    this.over = false;
    this.playerHp = this.stats.maxHp;
    this.resDropT = 0.85;
    this.resShieldT = 0.85 + 3;
    this.invulnT = 0.85 + 3;
    this.actors.playerMesh.root.visible = true;
    // the landing marker burns on the deck while the body falls
    this.stage.ring(this.playerPos, 2.4, 0xd8c25a, 0.85, this.playerPos);
    sfx.levelUpRiff();
  }

  damagePlayer(amount: number, dir?: THREE.Vector3) {
    if (this.invulnT > 0 || this.hurtCdT > 0 || this.over) return;
    if (this.spentGuards < this.stats.guardHits) {
      this.spentGuards++;
      amount *= 0.6;
    }
    this.guardRecovery = 14;
    this.playerHp -= amount;
    if (
      this.stats.emergencyHeal &&
      this.injectorCooldown <= 1e-8 &&
      this.playerHp > 0 &&
      this.playerHp < this.stats.maxHp / 2
    ) {
      this.injectorCooldown = 30;
      this.playerHp += this.stats.emergencyHeal;
    }
    this.hurtCdT = 0.45;
    this.addDread(Math.min(75, amount * 2));
    this.stage.addShake(0.35);
    const wound = this.playerPos.clone().setY(0.9);
    this.particles.mist(wound, 2, dir);
    if (this.playerHp > 0) this.gore.blood.jet(wound, 14, 0.67, dir);
    this.gore.splat(this.playerPos.x, this.playerPos.z, () => this.rng.next(), 1, 0.6, false, dir);
    sfx.hurt();
    document.getElementById('fx-red')!.style.opacity = '1';
    this.redTime = 0.3;
    if (this.playerHp <= 0) {
      this.playerHp = 0;
      this.finish('death');
      const p = this.playerPos.clone();
      p.y = 0.8;
      this.gore.burst(p, () => this.rng.next(), 50, 2.0, 'meat', dir);
      this.gore.burst(p, () => this.rng.next(), 10, 1.6, 'bone', dir);
      this.gore.splat(p.x, p.z, () => this.rng.next(), 12, 2, false, dir);
      this.gore.pool(p.x, p.z, 2.2);
      this.particles.mist(p, 12, dir);
      this.actors.playerMesh.root.visible = false;
      sfx.splat(true);
      sfx.tear();
      this.stage.addShake(1);
    }
  }

  private updatePlayer(dt: number, realDt: number) {
    // Engage the field before resolving this tick's movement or automatic fire.
    if (this.input.consumeUltimate() && this.ultReady) {
      if (this.ultDef.id === 'deadhand' && this.enemies.length && this.enemies.every((e) => e.post?.shielded)) {
        this.events.onNotify(t('hud.noTargets'));
      } else {
        this.ultWindupT = this.ultDef.id === 'overload' ? OVERCHARGE.startup : WINDUP_SECONDS;
        this.ultCharge = 0;
        sfx.windup();
      }
    }
    const mv = this.input.move();
    const locked = this.ultRunner.lockPlayer || this.ultWindupT > 0 || this.resDropT > 0;
    this.moving = !locked && (mv.x !== 0 || mv.z !== 0);

    // heavy armor: accelerate in, coast out — not a hockey puck, not a tank.
    // Once the room is clear there is nothing left to dodge: double-time it.
    const sprint = this.roomCleared ? 1.55 : 1;
    const k = 1 - Math.exp(-(this.moving ? 9 : 13) * dt);
    this.playerVel.x += (mv.x * this.stats.moveSpeed * sprint * (locked ? 0 : 1) - this.playerVel.x) * k;
    this.playerVel.z += (mv.z * this.stats.moveSpeed * sprint * (locked ? 0 : 1) - this.playerVel.z) * k;
    if (!locked) for (const belt of this.belts) belt.carry(this.playerPos, this.playerVel, dt);
    this.playerPos.x += this.playerVel.x * dt;
    this.playerPos.z += this.playerVel.z * dt;
    if (this.moving) {
      this.facing = Math.atan2(mv.x, mv.z);

      if (this.trait !== 'runandgun' && this.overloadT <= 0) {
        this.fireCd = Math.max(this.fireCd, 0.08); // brief settle before firing resumes
      }
      this.stepT -= dt;
      if (this.stepT <= 0) {
        this.stepT = 0.3 / sprint;
        sfx.footstep(this.room <= 2); // dirt outside, deck plating inside
      }
    }
    this.recoil *= Math.exp(-11 * dt);
    if (pushBarrels(this, this.playerVel, dt)) this.coverMoved = true;
    constrain(this.playerPos, 0.55, this.obstacles, 0.6);
    // Clear the far edge of the pipe before the first shot can lock on.
    if (this.room === 11) {
      for (const e of this.enemies) {
        if (!e.post?.shielded || this.playerPos.z > e.post.unlockZ) continue;
        e.post.shielded = false;
        this.stage.ring(e.pos, 1.18, 0x68d8ff, 0.32, undefined, true);
        this.particles.electric(e.pos.clone().setY(1), 8, 0x68d8ff);
      }
    }

    // Twin Barrel needs a planted stance except during Overcharge.
    this.fireCd -= dt;
    const canFire = (!this.moving || this.trait === 'runandgun' || this.overloadT > 0) && !locked;
    if (canFire && this.fireCd <= 0) {
      // Overcharge sees and shoots through cover — LOS no longer matters
      const target =
        this.overloadT > 0 ? this.nearestEnemy(this.playerPos) : this.nearestVisibleEnemy(this.playerPos);
      if (target) {
        this.shots.fireVolley(target);
        // Apply the same rate upgrades to both firing modes.
        const rof =
          this.overloadT > 0
            ? (OVERCHARGE.rpm / 60) * (this.stats.fireRate / this.baseFireRate)
            : this.stats.fireRate;
        this.fireCd = Math.max(-dt, this.fireCd) + 1 / rof;
      }
    }

    if (this.ultWindupT > 0) {
      // The shield is already up. Start the weapon clock after a real-time second.
      this.ultWindupT -= realDt;
      this.invulnT = Math.max(this.invulnT, 0.1);
      if (this.ultWindupT <= 1e-8) {
        this.ultWindupT = 0;
        this.stats2.ultUses++;
        this.stage.addShake(0.35); // the relic answers
        if (this.ultDef.id === 'overload') this.fireCd = 0;
        this.ultRunner.start(this.ultDef.id);
        if (this.ultActive) this.recovered = 0;
      }
    }

    // door exit
    if (this.canExit && this.playerPos.z < -HALF_D + 1 && Math.abs(this.playerPos.x) < 1.6) {
      this.events.onRoomExit();
    }
  }
}
