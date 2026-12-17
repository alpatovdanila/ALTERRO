import { detachSkin } from '../render/grafted';
import * as THREE from 'three';
import type { Game, Enemy } from './game';
import { HALF_D, HALF_W } from './arena';
import { zoneForRoom } from '../render/zones';
import { sfx } from '../core/sfx';

export class Impact {
  constructor(private g: Game) {}

  damageEnemy(
    e: Enemy,
    amount: number,
    source: 'player' | 'ult' | 'enemy',
    opts: {
      vaporize?: boolean;
      execute?: boolean;
      selfInflicted?: boolean;
      /** impact direction — shoves the target, scaled down by its bulk */
      dir?: THREE.Vector3;
      kbForce?: number;
      noCharge?: boolean;
      /** DoT ticks: no hit-flash, no shove — the flames are the feedback */
      silent?: boolean;
    } = {},
  ) {
    // A projectile can resolve later in the same tick as a lethal hit.
    // Once the result is locked it cannot heal the marine or kill the boss.
    if (this.g.over || e.hp <= 0 || e.state === 'spawn') return;
    const before = e.hp;
    // Resolve the target's health band once per hit, including fire and missiles.
    if (source !== 'enemy' && !opts.selfInflicted) {
      if (before > 0.7 * e.maxHp) amount *= 1 + this.g.stats.openingBonus;
      else if (before < 0.3 * e.maxHp) amount *= 1 + this.g.stats.finisherBonus;
    }
    e.hp -= amount;
    if (!opts.silent) e.hitFlashT = 0.09;
    if (!opts.silent && e.def.gore === 'machine') {
      // armor takes the round: sparks grind off on every hit
      this.g.particles.sparks(e.pos.clone().setY(0.6 * e.def.scale), 4, opts.dir, 0.9);
      if (this.g.rng.chance(0.3)) this.g.particles.electric(e.pos.clone().setY(0.7 * e.def.scale), 2);
    }
    e.aggroed = true; // pain wakes the distant ones
    if (opts.dir && !e.mount && e.def.behavior !== 'boss' && e.def.behavior !== 'artillery') {
      let force = (opts.kbForce ?? 3.2) / Math.max(0.5, e.def.scale);
      // A sustained volley used to shove a ram back faster than it could walk.
      if (source === 'player' && e.def.behavior === 'charger') {
        force *= e.state === 'windup' || e.state === 'lunge' ? 0 : 0.25;
      }
      e.kb.addScaledVector(opts.dir, force);
      if (e.kb.length() > 10) e.kb.setLength(10);
    }
    // heavy hits on the living: flinch, and sometimes something comes off
    if (e.hp > 0 && amount > e.maxHp * 0.25 && e.def.behavior !== 'boss') {
      // Hits do not interrupt a marked area attack.
      if (e.state === 'windup' && e.def.behavior !== 'artillery' && e.def.behavior !== 'shocker') {
        e.state = 'recover';
        e.stateT = 0.3; // staggered out of the attack
      }
      if (source === 'player' && this.g.rng.chance(0.45)) {
        const arms = (['armL', 'armR'] as const).filter(
          (k) => (e.mesh.rig as Record<string, THREE.Object3D | undefined>)[k] && !e.torn.has(k),
        );
        if (arms.length > 0) {
          this.dismember(e, this.g.rng.pick(arms), opts.dir, 0.8);
          this.g.stage.addShake(0.075);
        }
      }
    }
    const dealt = Math.min(amount, before);
    if (source === 'player') {
      this.g.stats2.damageDealt += dealt;
      // Pay for the fraction actually removed. Room HP scaling, critical
      // overkill and a burst of simultaneous pellets can't mint more charge.
      if (!opts.noCharge) this.g.addDread((e.def.dread * dealt) / e.maxHp);
      if (this.g.stats.lifesteal > 0) {
        this.g.playerHp = Math.min(this.g.stats.maxHp, this.g.playerHp + dealt * this.g.stats.lifesteal);
      }
    } else if (source === 'ult') {
      this.g.stats2.damageDealt += dealt;
    }
    if (e.hp <= 0) {
      const overkill = opts.execute || amount >= before * 2;
      this.killEnemy(e, { overkill, ...opts });
    } else if (!opts.silent) {
      sfx.hit(e.pos);
    }
  }

  /**
   * tear a rig part off — the actual mesh leaves the body and tumbles away,
   * bleeding. `key` is the AnimRig field so animation stops driving it.
   */
  private dismember(
    e: Enemy,
    key: 'head' | 'armL' | 'armR' | 'legL' | 'legR' | 'legL2' | 'legR2',
    dir?: THREE.Vector3,
    power = 1,
  ): boolean {
    const rig = e.mesh.rig as Record<string, THREE.Object3D | undefined>;
    const part = rig[key];
    if (!part || e.torn.has(key)) return false;
    e.torn.add(key);
    rig[key] = undefined;
    const wp = new THREE.Vector3();

    part.getWorldPosition(wp);

    detachSkin(part);
    this.g.stage.scene.attach(part);
    const rand = () => this.g.rng.next();
    const vel = new THREE.Vector3((rand() - 0.5) * 3, 3.5 + rand() * 3.5, (rand() - 0.5) * 3);
    if (dir) vel.addScaledVector(dir, (3.5 + rand() * 3) * power);
    this.g.gore.physics.detach(
      part,
      vel,
      new THREE.Vector3((rand() - 0.5) * 16, (rand() - 0.5) * 16, (rand() - 0.5) * 16),
      e.def.gore !== 'machine',
    );
    if (e.def.gore === 'machine') {
      // sheared joint: sparks, hydraulic fluid, no blood
      this.g.particles.sparks(wp, 6, undefined, 1);
      this.g.particles.electric(wp, 3);
      this.g.gore.burst(wp, rand, 3, 0.9, 'metal', dir);
      this.g.gore.splat(wp.x, wp.z, rand, 2, 0.8, true);
      sfx.clank(wp);
    } else {
      // the stump erupts
      this.g.particles.mist(wp, 4, dir);
      this.g.gore.burst(wp, rand, 3, 0.9, 'meat', dir);
      this.g.gore.splat(wp.x, wp.z, rand, 2, 0.8, false, dir);
      sfx.tear(wp);
    }
    return true;
  }

  /** which parts this enemy can still lose */
  private tearableKeys(e: Enemy): ('head' | 'armL' | 'armR' | 'legL' | 'legR' | 'legL2' | 'legR2')[] {
    const rig = e.mesh.rig as Record<string, THREE.Object3D | undefined>;
    const all = ['head', 'armL', 'armR', 'legL', 'legR', 'legL2', 'legR2'] as const;
    return all.filter((k) => rig[k] && !e.torn.has(k));
  }

  killEnemy(
    e: Enemy,
    opts: {
      overkill?: boolean;
      vaporize?: boolean;
      selfInflicted?: boolean;
      execute?: boolean;
      dir?: THREE.Vector3;
    } = {},
  ) {
    const idx = this.g.enemies.indexOf(e);
    if (idx === -1) return;
    this.g.enemies.splice(idx, 1);
    if (e.boss || e.def.behavior === 'artillery') this.g.hazards.cancel(e);

    if (e.fireLight) {
      this.g.stage.releaseLight(e.fireLight);
      e.fireLight = null;
    }
    this.g.stats2.kills++;

    const rand = () => this.g.rng.next();
    const p = e.pos.clone();
    p.y = 0.5 * e.def.scale;
    const isBoss = e.def.behavior === 'boss';
    const machine = e.def.gore === 'machine';
    const chunk: 'meat' | 'metal' = machine ? 'metal' : 'meat';

    if (opts.vaporize) {
      // per-ultimate death state: no blood, just ash and a scorch shadow
      this.g.gore.burst(p, rand, 10, 0.9, 'ash');
      this.g.gore.scorch(e.pos.x, e.pos.z, rand, e.def.scale);
    } else if (opts.overkill || opts.selfInflicted) {
      // the body comes APART — real limbs first, then everything else
      if (opts.execute || opts.selfInflicted) this.dismember(e, 'head', opts.dir, 1.4); // executions take the head
      let torn = 0;
      for (const key of this.tearableKeys(e)) {
        if (torn >= (isBoss ? 2 : 4)) break;
        if (this.g.rng.chance(0.85)) {
          this.dismember(e, key, opts.dir, 1.2);
          torn++;
        }
      }
      this.g.gore.burst(p, rand, 28 + Math.floor(e.def.scale * 12), 1.5, chunk, opts.dir);
      this.g.gore.burst(p, rand, 8, 1.2, machine ? 'metal' : 'bone', opts.dir);
      this.g.gore.splat(e.pos.x, e.pos.z, rand, 7, 1.4 * e.def.scale, machine, opts.dir);
      this.g.gore.pool(e.pos.x, e.pos.z, e.def.scale, machine);
      if (opts.dir)
        this.g.gore.spray(e.pos.x, e.pos.z, opts.dir.x, opts.dir.z, 6, 1.1 * e.def.scale, machine);
      if (machine) {
        this.g.particles.explosion(p, isBoss ? 1.9 : 0.87);
        this.g.particles.sparks(p, 12, undefined, 1.4);
        this.g.particles.electric(p, 6);
        this.g.particles.puff(p, 3, { size: 0.9, dark: true });
        sfx.explosion(e.pos);
      } else {
        this.g.particles.mist(p, 8, opts.dir);
        sfx.splat(true, e.pos);
      }
      this.g.stage.addShake(0.4);
      this.splatterWalls(e.pos, 1.3 * e.def.scale, machine, opts.dir);
    } else {
      // even a clean kill loses pieces
      const keys = this.tearableKeys(e);
      if (keys.length > 0) this.dismember(e, this.g.rng.pick(keys), opts.dir, 0.9);
      if (keys.length > 2 && this.g.rng.chance(0.5))
        this.dismember(e, this.g.rng.pick(this.tearableKeys(e)), opts.dir, 0.9);
      this.g.gore.burst(p, rand, 12, 0.95, chunk, opts.dir);
      this.g.gore.splat(e.pos.x, e.pos.z, rand, 4, e.def.scale, machine, opts.dir);
      this.g.gore.pool(e.pos.x, e.pos.z, 0.8 * e.def.scale, machine);
      if (opts.dir && this.g.rng.chance(0.6))
        this.g.gore.spray(e.pos.x, e.pos.z, opts.dir.x, opts.dir.z, 4, 0.8 * e.def.scale, machine);
      if (machine) {
        this.g.particles.sparks(p, 7, undefined, 1);
        this.g.particles.puff(p, 2, { size: 0.7, dark: true });
        sfx.clank(e.pos);
      } else {
        this.g.particles.mist(p, 4, opts.dir);
        sfx.splat(false, e.pos);
      }
      this.g.stage.addShake(0.18); // every kill lands
      this.splatterWalls(e.pos, 0.9 * e.def.scale, machine, opts.dir);
    }

    this.g.stage.scene.remove(e.mesh.root);

    if (e.def.behavior === 'boss') {
      this.g.stage.addShake(1);
      this.g.gore.burst(p, rand, 60, 2.6, 'meat', opts.dir);
      this.g.gore.burst(p, rand, 16, 2.2, 'bone', opts.dir);
      this.g.gore.splat(e.pos.x, e.pos.z, rand, 18, 3, false, opts.dir);
      this.g.gore.pool(e.pos.x, e.pos.z, 2.6);
      this.g.particles.mist(p, 14, opts.dir);
      sfx.bossRoar(e.pos);
      this.g.encounter.passBossTurn(e);
      if (!this.g.boss) this.g.finish('victory');
      return;
    }

    this.g.rewards.drop(e);
    if (this.g.encounter.ended && !this.g.roomCleared) {
      this.g.roomCleared = true;
      this.g.endOverload();
      this.g.stage.setDoorOpen(true);
      this.g.rewards.collect();
      sfx.door({ x: 0, z: -HALF_D });
    }
  }

  private splatterWalls(pos: THREE.Vector3, sizeMult: number, oil: boolean, dir?: THREE.Vector3) {
    const zone = zoneForRoom(this.g.room);
    if (zone.outdoor) return; // no walls out there
    const rand = () => this.g.rng.next();
    const y = 0.5 + this.g.rng.next() * 0.9;
    const reach = 2.2 * sizeMult;
    if (dir && !oil) {
      // Follow the shot to the first bulkhead, including diagonal shots.
      const tx = dir.x ? (Math.sign(dir.x) * HALF_W - pos.x) / dir.x : Infinity;
      const tz = dir.z ? (Math.sign(dir.z) * HALF_D - pos.z) / dir.z : Infinity;
      const t = Math.min(tx, tz);
      if (t < 0 || t >= reach) return;
      const x = pos.x + t * dir.x;
      const z = pos.z + t * dir.z;
      const wall = tx < tz ? (dir.x < 0 ? 1 : 2) : dir.z < 0 ? 3 : 4;
      if (wall === 1 && zone.hullBreach && z > -6 - reach && z < reach) return;
      if (wall === 3 && Math.abs(x) <= 2.4) return;
      this.g.gore.wallSplat(x, y, z, wall, rand, 3, sizeMult);
      return;
    }
    // The west bulkhead is missing between z = -6 and 0 in the breach.
    const breach = zone.hullBreach && pos.z > -6 - reach && pos.z < reach;
    if (!breach && pos.x + HALF_W < reach)
      this.g.gore.wallSplat(-HALF_W, y, pos.z, 1, rand, 3, sizeMult, oil);
    if (HALF_W - pos.x < reach) this.g.gore.wallSplat(HALF_W, y, pos.z, 2, rand, 3, sizeMult, oil);
    if (pos.z + HALF_D < reach && Math.abs(pos.x) > 2.4)
      this.g.gore.wallSplat(pos.x, y, -HALF_D, 3, rand, 3, sizeMult, oil);
    if (HALF_D - pos.z < reach) this.g.gore.wallSplat(pos.x, y, HALF_D, 4, rand, 3, sizeMult, oil);
  }
}
