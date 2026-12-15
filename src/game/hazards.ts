import * as THREE from 'three';
import type { Game, Enemy } from './game';
import { Rng } from '../core/rng';
import { sfx } from '../core/sfx';

export class Hazards {
  private ambientSparkT = 20;
  private stillTime = 0;

  // Standing still gives the bombardier an early lock. A moving target
  // is still vulnerable to the normal, predictive shot on cooldown.
  trackPlayer(dt: number) {
    this.stillTime = this.g.moving || this.g.ultRunner.lockPlayer ? 0 : this.stillTime + dt;
  }

  get easyTarget() {
    return this.stillTime >= 0.5 - 1e-8;
  }
  private faults = new Rng(0xa7c);
  private spray = new THREE.Vector3();
  private contact = new THREE.Vector3();
  constructor(private g: Game) {}

  readonly strikes: { source: Enemy; pos: THREE.Vector3; readonly time: number; friendly: boolean }[] = [];

  reset() {
    this.stillTime = 0;
    this.strikes.length = 0;
  }

  arm(source: Enemy, target: THREE.Vector3) {
    const { rules } = this.g;
    if (!rules.interval || this.strikes.length) return;
    const pos = target.clone();
    if (target === this.g.playerPos && !this.easyTarget) pos.addScaledVector(this.g.playerVel, rules.lead * 0.53);
    pos.x = THREE.MathUtils.clamp(pos.x, -11.4, 11.4);
    pos.z = THREE.MathUtils.clamp(pos.z, -14.4, 14.4);
    source.state = 'windup';
    source.stateT = rules.warning;
    source.attackCd = rules.interval / rules.cooldown;
    this.strikes.push({
      source,
      pos,
      friendly: source.frenzied,
      get time() {
        return source.stateT;
      },
    });
    sfx.mortarShot();
  }

  cancel(source: Enemy) {
    if (this.strikes[0]?.source === source) this.reset();
  }

  private updateStrike(dt: number) {
    const strike = this.strikes[0];
    if (!strike) return;
    const { source, pos, friendly } = strike;
    const g = this.g,
      r = g.rules;
    if (source.hp <= 0 || source.state !== 'windup' || g.over || source.frenzied !== friendly) {
      this.reset();
      if (source.state === 'windup') source.state = 'chase';
      return;
    }
    if (g.ultRunner.lockPlayer) return;
    source.stateT -= dt;
    if (source.stateT > 0) return;
    this.reset();
    source.state = 'recover';
    source.stateT = 0.82;
    g.stage.ring(pos, r.radius, 0xff6421, 0.32);
    g.particles.explosion(pos, 1.24);
    g.particles.sparks(pos, 13, undefined, 1.4);
    g.gore.scorch(pos.x, pos.z, () => g.rng.next(), 1.1);
    g.gore.physics.blast(pos, r.radius, 6);
    sfx.explosion();
    if (!friendly && g.playerPos.distanceTo(pos) < r.radius) g.damagePlayer(r.artilleryDamage);
    if (g.tauntPos && g.tauntPos.distanceTo(pos) < r.radius) g.tauntDamage(r.artilleryDamage);
    for (const e of [...g.enemies])
      if (e !== source && e.pos.distanceTo(pos) < r.radius && !e.boss) g.damageEnemy(e, 30, 'enemy');
  }

  update(dt: number) {
    this.updateStrike(dt);
    this.updateBurnZones(dt);
    this.g.stage.burn(this.g.burnZones);
    this.updateVents(dt);
    this.ambientSparkT -= dt;
    if (this.ambientSparkT > 0) return;
    this.ambientSparkT = this.g.rng.range(35, 60);
    const rng = this.g.rng;
    const sp = new THREE.Vector3(
      rng.range(-10, 10),
      rng.range(2.2, 3.8),
      this.g.playerPos.z + rng.range(-9, 4),
    );
    const ang = rng.range(0, Math.PI * 2);
    this.g.particles.streak(sp, new THREE.Vector3(Math.cos(ang), rng.range(-0.15, 0.05), Math.sin(ang)));
  }

  /** ambient zone emitters: burning wrecks, steam manifolds, sparking cables */
  private updateVents(dt: number) {
    for (let i = this.g.stage.vents.length - 1; i >= 0; i--) {
      const v = this.g.stage.vents[i];
      if (v.ttl !== undefined) {
        v.ttl -= dt;
        if (v.ttl <= 0) {
          this.g.stage.vents.splice(i, 1);
          continue;
        }
      }
      // Persistent gas and flame are continuous shaders. Only sparks, drifting
      // coals and temporary exhaust after a blast need particle simulation.
      if ((v.kind === 'smoke' || v.kind === 'steam') && v.ttl === undefined) continue;
      if (v.kind === 'arc') {
        // Keep cosmetic faults on an independent clock and random stream.
        // Sample a swinging tip only when it emits, then let the sparks fall.
        v.arcIn = (v.arcIn ?? this.faults.range(0.05, 1 / v.rate)) - dt;
        if (v.arcIn > 0) continue;
        v.arcIn = this.faults.range(0.53, 1.47) / v.rate;
        v.anchor?.getWorldPosition(v.pos);
        const { stage, particles } = this.g;
        const inward = -Math.sign(v.pos.x);
        this.spray.set(inward * 0.36, -0.07, this.faults.range(-0.21, 0.21));
        particles.sparks(v.pos, this.faults.int(10, 17), this.spray, 0.92, true);
        particles.electric(v.pos, 3, 0xa2e6ff);
        particles.puff(v.pos, 1, { size: 0.34, rise: 0.84, life: 0.64 });
        this.contact.set(v.pos.x - inward * 0.39, v.pos.y - 0.26, v.pos.z + this.spray.z);
        stage.zap(v.pos, this.contact, 0x71c8ff);
        const light = stage.lendLight(0x9edfff, 6, 2.45);
        if (light) {
          light.position.copy(v.pos);
          light.userData.life = 0.13;
          light.userData.flare = true;
        }
        continue;
      }
      if (!this.g.rng.chance(dt * v.rate)) continue;
      switch (v.kind) {
        case 'fire':
          this.g.particles.ember(v.pos, 1);
          break;
        case 'steam':
          this.g.particles.puff(v.pos, 1, { size: 0.7, rise: 2, life: 1.1 });
          break;
        case 'spark':
          this.g.particles.sparks(v.pos, 2, undefined, 0.7);
          if (this.g.rng.chance(0.3)) this.g.particles.electric(v.pos, 1);
          if (this.g.rng.chance(0.25)) this.g.particles.puff(v.pos, 1, { size: 0.5, dark: true, life: 0.9 }); // scorched wiring smolders
          break;
        case 'smoke':
          // rising column — tall, dark, slow
          this.g.particles.puff(v.pos, 1, { size: 1.6, dark: true, rise: 2.2, life: 2.6 });
          break;
      }
    }
  }

  private updateBurnZones(dt: number) {
    for (let i = this.g.burnZones.length - 1; i >= 0; i--) {
      const z = this.g.burnZones[i];
      z.t -= dt;
      if (z.t <= 0) {
        this.g.burnZones.splice(i, 1);
        continue;
      }
      if (this.g.rng.chance(dt * 3.2)) {
        const a = this.g.rng.range(0, Math.PI * 2);
        const r = this.g.rng.range(0, z.r * 0.83);
        this.g.particles.fire(
          new THREE.Vector3(z.x + Math.cos(a) * r, 0.05, z.z + Math.sin(a) * r),
          1,
          Math.min(1.34, z.r),
        );
      }
      for (const e of this.g.enemies) {
        if (e.state === 'spawn') continue;
        if (Math.hypot(e.pos.x - z.x, e.pos.z - z.z) < z.r + e.radius) {
          e.burnT = Math.max(e.burnT, 0.3);
          e.burnDps = Math.max(e.burnDps, z.dps);
        }
      }
      // ignited oil doesn't care whose boots are in it
      if (z.hurtsPlayer && Math.hypot(this.g.playerPos.x - z.x, this.g.playerPos.z - z.z) < z.r + 0.4) {
        this.g.damagePlayer(6); // hurt cooldown gates this to grazing ticks
        if (this.g.rng.chance(dt * 18)) this.g.particles.fire(this.g.playerPos.clone().setY(0.9), 2, 0.9);
      }
    }
  }
}
