import * as THREE from 'three';
import type { Enemy, Game, Destructible } from './game';
import { aimAtRider } from './conveyors';
import type { Projectile } from './entities';
import { Bolt } from '../render/bolts';
import { buildMortarOrb, buildGlob } from '../render/meshes';
import { HALF_D, HALF_W, sweep } from './arena';
import { OVERCHARGE } from '../data/ultimates';
import { BILE } from '../data/enemies';
import { losClear } from './flowfield';
import { sfx } from '../core/sfx';

type Kind = number | 'glob' | 'mortar';
type Shot = Projectile & { kind: Kind };
const reserves = new Map<Kind, Shot[]>();
const up = new THREE.Vector3(0, 1, 0);
const globDir = new THREE.Vector3();
const spreadAngles = [-0.32, 0, 0.32];
const single = [0],
  pair = [-0.11, 0.11];

function reserve(kind: Kind) {
  let pool = reserves.get(kind);
  if (!pool) {
    pool = [];
    reserves.set(kind, pool);
  }
  return pool;
}

// Kind-specific pools keep meshes, hit sets and transforms between rooms.
// A free shot must never retain a reference to an enemy or a live light.
function makeShot(kind: Kind): Shot {
  const mesh = kind === 'mortar' ? buildMortarOrb() : kind === 'glob' ? buildGlob() : new Bolt(kind);
  return {
    kind,
    mesh,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    damage: 0,
    fromPlayer: typeof kind === 'number',
    duringUltimate: false,
    targetEnemies: false,
    hit: new Set(),
    life: 0,
    critical: false,
    pierceLeft: 0,
    ricochetLeft: 0,
    burnDps: 0,
    pierceObstacles: false,
    hitRadius: kind === 'mortar' ? 0.8 : 0.5,
    light: null,
  };
}

export function prepareShots() {
  const sizes: [Kind, number][] = [
    [0x4aa0ff, 128],
    [0xffdf8a, 16],
    [0xff6a3c, 8],
    ['glob', 24],
    ['mortar', 6],
  ];
  for (const [kind, count] of sizes) {
    const pool = reserve(kind);
    while (pool.length < count) pool.push(makeShot(kind));
  }
}

export class Projectiles {
  private projectiles: Shot[] = [];
  get count() {
    return this.projectiles.length;
  }
  constructor(private g: Game) {}

  private spawn(
    kind: Kind,
    x: number,
    z: number,
    dir: THREE.Vector3,
    speed: number,
    damage: number,
    life: number,
  ) {
    const p = reserve(kind).pop() ?? makeShot(kind);
    p.pos.set(x, 0, z);
    p.vel.copy(dir).multiplyScalar(speed);
    p.damage = damage;
    p.duringUltimate = p.fromPlayer && this.g.ultActive;
    p.life = life;
    p.mesh.position.set(x, 0.85, z);
    this.g.stage.scene.add(p.mesh);
    this.projectiles.push(p);
    return p;
  }

  private recycle(p: Shot) {
    p.mesh.removeFromParent();
    this.g.stage.releaseLight(p.light);
    p.light = null;
    p.hit.clear();
    reserve(p.kind).push(p);
  }

  clear() {
    for (const p of this.projectiles) this.recycle(p);
    this.projectiles.length = 0;
  }

  fireVolley(target: Enemy) {
    const speed = 18;
    const dir = aimAtRider(target, this.g.playerPos, speed, new THREE.Vector3())
      .sub(this.g.playerPos)
      .setY(0)
      .normalize();
    // A moving marine keeps his stride heading even on the exact tick of a shot.
    if (!this.g.moving) this.g.facing = Math.atan2(dir.x, dir.z);
    const n = this.g.stats.multishot;
    // Keep even volleys close to the aim line. Extra splits fill the same
    // cone so the outer pair can still hit a crawler six metres away.
    // Each barrel gains 40% total damage on the first split, 16% more on
    // the second. Further debug pellets only divide the same damage budget.
    const perBolt = this.g.stats.damage * (n === 1 ? 1 : n === 2 ? 0.7 : 1.56 / n);
    const spread = Math.min(0.048, 0.096 / Math.max(1, n - 1));
    for (let i = 0; i < n; i++) {
      const off = (i - (n - 1) / 2) * spread;
      const d = dir.clone().applyAxisAngle(up, off);
      // Twin Barrel doctrine: every bolt is a parallel PAIR (side by side,
      // same heading — not a spread), and every future volley upgrade keeps it
      const lateral = this.g.trait === 'twinbarrel' ? pair : single;
      const right = new THREE.Vector3(d.z, 0, -d.x);
      const overload = this.g.overloadT > 0;
      for (const lat of lateral) {
        const crit = this.g.rng.chance(this.g.stats.critChance);
        const boltColor = overload ? 0x4aa0ff : crit ? 0xff6a3c : 0xffdf8a;
        const ox = this.g.playerPos.x + right.x * lat;
        const oz = this.g.playerPos.z + right.z * lat;
        const damage = perBolt * (crit ? 2 : 1) * (overload ? OVERCHARGE.damageScale : 1);
        const p = this.spawn(boltColor, ox, oz, d, speed, damage, 2.2);
        p.mesh.rotation.y = Math.atan2(d.x, d.z);
        p.critical = crit;
        p.pierceObstacles = overload;
        p.pierceLeft = this.g.stats.pierce;
        p.ricochetLeft = this.g.stats.ricochet;
        p.burnDps = this.g.stats.burnDps;
        p.light = this.g.stage.lendLight(overload ? 0x4aa0ff : 0xffb054, 6, 5);
      }
    }
    // firing has a body: recoil, flash, brass, sparks, smoke — and a rumble
    // that grows with the weight of the volley
    const volleyBolts = n * (this.g.trait === 'twinbarrel' ? 2 : 1);
    this.g.recoil = 0.14;
    this.g.stage.muzzleFlash(this.g.playerPos.x, this.g.playerPos.z);
    const shakeMul = this.g.overloadT > 0 ? 1.18 : 1;
    this.g.stage.addShake(Math.min(0.17, 0.05 + volleyBolts * 0.018) * shakeMul);
    const muzzle = this.g.playerPos.clone().addScaledVector(dir, 0.75);
    muzzle.y = 1.05;
    this.g.particles.sparks(muzzle, 3, dir, 0.5);
    this.g.particles.puff(muzzle, 1, { size: 0.55, life: 0.8 });
    const right = new THREE.Vector3(dir.z, 0, -dir.x);
    const eject = this.g.playerPos.clone().addScaledVector(right, 0.4);
    eject.y = 1;
    this.g.gore.burst(eject, () => this.g.rng.next(), 1, 0.45, 'brass');
    sfx.shot();
  }

  fireBile(from: Enemy, target: THREE.Vector3) {
    // Singles aim at release and fire from the body. Fans keep their committed heading.
    const yaw = from.bileFan ? from.facing : Math.atan2(target.x - from.pos.x, target.z - from.pos.z);
    const speed = from.bileFan ? BILE.fanSpeed : BILE.singleSpeed;
    const x = from.pos.x + Math.sin(from.facing) * BILE.reach;
    const z = from.pos.z + Math.cos(from.facing) * BILE.reach;
    // Keep the normal collision path if the hands would reach through cover.
    const clear = from.bileFan && losClear(from.pos.x, from.pos.z, x, z, this.g.obstacles, 0.15);
    const ox = clear ? x : from.pos.x;
    const oz = clear ? z : from.pos.z;
    for (const offset of from.bileFan ? spreadAngles : single) {
      const angle = yaw + offset;
      const p = this.spawn(
        'glob',
        ox,
        oz,
        globDir.set(Math.sin(angle), 0, Math.cos(angle)),
        speed * this.g.rules.shotSpeed,
        from.damage * (from.frenzied ? 2 : 1),
        3.5,
      );
      p.targetEnemies = from.frenzied;
      p.hit.add(from);
      p.light = offset === 0 ? this.g.stage.lendLight(0x9dff4a, 5, 4) : null;
    }
    sfx.enemyShot({ x: ox, z: oz });
  }

  /** turret mortar: big, slow, glowing — the whole point is walking out of the way */
  fireMortar(from: Enemy, targetPos: THREE.Vector3) {
    const dir = new THREE.Vector3().subVectors(targetPos, from.pos).setY(0).normalize();
    const p = this.spawn(
      'mortar',
      from.pos.x,
      from.pos.z,
      dir,
      3.3 * this.g.rules.shotSpeed,
      from.damage,
      14,
    );
    p.targetEnemies = from.frenzied;
    p.hit.add(from);
    p.light = this.g.stage.lendLight(0xff8038, 8, 5);
    const muzzle = from.pos.clone().setY(1);
    this.g.particles.sparks(muzzle, 4, dir, 0.6);
    this.g.particles.puff(muzzle, 2, { size: 0.8, dark: true });
    sfx.mortarShot(from.pos);
  }

  private impact(p: Projectile, e: Enemy) {
    p.hit.add(e);
    const impactDir = p.vel.clone().setY(0).normalize();
    const isCrit = p.critical;
    if (isCrit) this.g.stage.addShake(0.08); // big hits rumble
    this.g.damageEnemy(e, p.damage, p.fromPlayer ? 'player' : 'enemy', {
      dir: impactDir,
      noCharge: p.duringUltimate,
      kbForce: isCrit ? 5.2 : 3.2, // crits shove HARD
    });
    const wound = e.pos.clone().setY(0.7 * e.def.scale);
    if (e.def.gore === 'machine') {
      // armor-piercing impact (sparks come from damageEnemy): parts, oil
      this.g.gore.burst(wound, () => this.g.rng.next(), 3, 0.6, 'metal', impactDir);
      this.g.gore.splat(e.pos.x, e.pos.z, () => this.g.rng.next(), 1, 0.6, true);
    } else {
      // wet impact: meat chips off, mist hangs, spatter walks away from the wound
      this.g.gore.burst(wound, () => this.g.rng.next(), 5, isCrit ? 1 : 0.65, 'meat', impactDir);
      this.g.particles.mist(wound, 3, impactDir);
      this.g.gore.splat(e.pos.x, e.pos.z, () => this.g.rng.next(), 2, isCrit ? 1.1 : 0.82, false, impactDir);
      if (this.g.rng.chance(0.35) || isCrit) {
        this.g.gore.spray(e.pos.x, e.pos.z, impactDir.x, impactDir.z, 3, isCrit ? 1.12 : 0.85);
      }
    }
    if (p.burnDps > 0) {
      if (e.hp > 0) this.g.hazards.igniteEnemy(e, 3, p.burnDps, 'player', p.duringUltimate);
      // Include oil spilled by this hit, even if the machine died.
      this.g.hazards.igniteOil(e.pos.x, e.pos.z, e.radius, p);
    }
  }

  // A piercing hit still sheds one independent ricochet. Prefer a target
  // outside the straight bolt's path. If everyone is lined up, retain the
  // bounce for the next impact instead of hitting the same target twice.
  private splitRicochet(p: Shot) {
    const { x, z } = p.pos,
      speed = p.vel.length();
    let next: Enemy | undefined,
      nearest = 81;
    for (const e of this.g.enemies) {
      if (e.state === 'spawn' || p.hit.has(e)) continue;
      const dx = e.pos.x - x,
        dz = e.pos.z - z,
        d = dx * dx + dz * dz;
      if (d >= nearest || !d) continue;
      if (
        dx * p.vel.x + dz * p.vel.z > 0 &&
        Math.abs(dx * p.vel.z - dz * p.vel.x) <= (e.radius + 0.18) * speed
      )
        continue;
      if (!p.pierceObstacles && !losClear(x, z, e.pos.x, e.pos.z, this.g.solidObstacles, 0.1)) continue;
      next = e;
      nearest = d;
    }
    if (!next) return;
    const branch = this.spawn(p.kind, x, z, p.vel, 1, p.damage * 0.6, p.life);
    branch.vel.subVectors(next.pos, p.pos).setY(0).setLength(speed);
    branch.mesh.rotation.y = Math.atan2(branch.vel.x, branch.vel.z);
    branch.critical = p.critical;
    branch.pierceObstacles = p.pierceObstacles;
    branch.duringUltimate = p.duringUltimate;
    branch.burnDps = p.burnDps;
    branch.pierceLeft = branch.ricochetLeft = 0;
    for (const hit of p.hit) branch.hit.add(hit);
    p.ricochetLeft--;
  }

  // Resolve the closest contact along the full displacement. A glancing
  // shot can no longer skip a thin prop, or strike a target behind it.
  private fly(p: Shot, dt: number) {
    const { x, z } = p.pos,
      dx = p.vel.x * dt,
      dz = p.vel.z * dt;
    const g = this.g;
    let first = Infinity;
    let prop: Destructible | undefined;
    let enemy: Enemy | undefined;
    let player = false;
    if (!p.pierceObstacles) {
      for (const d of g.destructibles) {
        const t = sweep(x, z, dx, dz, d.pos.x, d.pos.z, d.r + 0.15);
        if (t < first) {
          first = t;
          prop = d;
        }
      }
      for (const o of g.solidObstacles) {
        const t = sweep(x, z, dx, dz, o.x, o.z, o.r);
        if (t < first) {
          first = t;
          prop = undefined;
        }
      }
    }
    if (p.fromPlayer || p.targetEnemies) {
      for (const e of g.enemies) {
        if (e.state === 'spawn' || p.hit.has(e)) continue;
        const t = sweep(x, z, dx, dz, e.pos.x, e.pos.z, e.radius + 0.18);
        if (t < first) {
          first = t;
          enemy = e;
          prop = undefined;
        }
      }
    } else {
      const reach = g.overloadShield ? OVERCHARGE.radius : p.hitRadius;
      const t = sweep(x, z, dx, dz, g.playerPos.x, g.playerPos.z, reach);
      if (t < first) {
        first = t;
        player = true;
        prop = undefined;
      }
    }
    p.pos.addScaledVector(p.vel, dt * Math.min(first, 1));
    if (p.burnDps > 0) g.hazards.igniteOil(x, z, 0.12, p, p.pos.x - x, p.pos.z - z);
    if (prop) g.damageDestructible(prop, p.damage);
    if (player) {
      if (g.overloadShield) {
        g.shieldHitT = 0.16;
        p.mesh.position.set(p.pos.x, 0.85, p.pos.z);
        g.particles.electric(p.mesh.position, 6, 0x66dbff);
      } else g.damagePlayer(p.damage, p.vel.clone().setY(0).normalize());
    }
    if (enemy) {
      this.impact(p, enemy);
      if (p.pierceLeft > 0) {
        if (p.ricochetLeft > 0) this.splitRicochet(p);
        p.pierceLeft--;
        p.damage *= 0.7;
        return true;
      }
      if (p.ricochetLeft > 0) {
        const next = g.nearestEnemy(p.pos, p.hit);
        if (next && p.pos.distanceToSquared(next.pos) < 81) {
          p.ricochetLeft--;
          p.damage *= 0.6;
          const speed = p.vel.length();
          p.vel.subVectors(next.pos, p.pos).setY(0).setLength(speed);
          p.mesh.rotation.y = Math.atan2(p.vel.x, p.vel.z);
          return true;
        }
      }
    }
    return first === Infinity && Math.abs(p.pos.x) < HALF_W - 0.2 && Math.abs(p.pos.z) < HALF_D - 0.2;
  }

  update(dt: number) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      if (p.life > 0 && this.fly(p, dt)) {
        p.light?.position.set(p.pos.x, 0.85, p.pos.z);
        p.mesh.position.set(p.pos.x, 0.85, p.pos.z);
        continue;
      }
      if (p.fromPlayer && p.life > 0) this.g.particles.sparks(p.pos.clone().setY(0.6), 4, undefined, 0.8);
      this.recycle(p);
      this.projectiles.splice(i, 1);
    }
  }
}
