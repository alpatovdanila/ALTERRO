import * as THREE from 'three';
import type { Game, Enemy } from './game';
import type { Projectile } from './entities';
import { Rng } from '../core/rng';
import { RAM } from '../data/enemies';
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

  readonly strikes: {
    source: Enemy;
    origin: THREE.Vector3;
    pos: THREE.Vector3;
    time: number;
    warning: number;
    flight: number;
    radius: number;
    damage: number;
    friendly: boolean;
    fireSeconds: number;
  }[] = [];

  reset() {
    this.stillTime = 0;
    this.strikes.length = 0;
  }

  get postInterval() {
    return this.g.rules.interval || 5;
  }

  arm(source: Enemy, target: THREE.Vector3) {
    const { rules } = this.g;
    const interval = source.post ? this.postInterval : rules.interval;
    if (this.strikes.length || (source.boss ? !source.boss.phase2 : !interval)) return;
    // The fixed posts and the foundry share the more forgiving Easy warning.
    const warning = rules.warning || 1.65;
    const pos = target.clone();
    if (target === this.g.playerPos && !this.easyTarget)
      pos.addScaledVector(this.g.playerVel, rules.lead * 0.53);
    pos.x = THREE.MathUtils.clamp(pos.x, -11.4, 11.4);
    pos.z = THREE.MathUtils.clamp(pos.z, -14.4, 14.4);
    // A Foreman's main attack runs in parallel on its own turn clock.
    if (!source.boss) {
      source.state = 'windup';
      source.stateT = warning;
      source.attackCd = interval / rules.cooldown;
    }
    this.strikes.push({
      source,
      origin: source.pos.clone(),
      pos,
      time: warning,
      warning,
      flight: warning * 0.78,
      radius: rules.radius || 2.05,
      damage: rules.artilleryDamage || 25,
      friendly: source.frenzied,
      fireSeconds: source.def.fireSeconds ?? 0,
    });
    sfx.mortarShot(source.pos);
  }

  cancel(source: Enemy) {
    const strike = this.strikes[0];
    if (strike?.source === source && strike.time > strike.flight) this.reset();
  }

  private updateStrike(dt: number) {
    const strike = this.strikes[0];
    if (!strike) return;
    const { source, pos, friendly, radius, damage } = strike;
    const g = this.g;
    // The first 22% is the windup. Once airborne the shell owns its
    // clock, origin, target and allegiance, even if the shooter dies.
    const aiming = strike.time > strike.flight;
    const channeling = source.hp > 0 && source.state === (source.boss ? 'chase' : 'windup');
    if (g.over || (aiming && (!channeling || source.frenzied !== friendly))) {
      this.reset();
      if (source.state === 'windup') source.state = 'chase';
      return;
    }
    if (g.ultRunner.lockPlayer) return;
    if (aiming) strike.origin.copy(source.pos);
    strike.time -= dt;
    if (channeling && !source.boss) source.stateT = strike.time;
    if (strike.time > 0) return;
    this.reset();
    if (channeling && !source.boss) {
      source.state = 'recover';
      source.stateT = 0.82;
    }
    g.stage.ring(pos, radius, 0xff6421, 0.32);
    g.particles.explosion(pos, 1.24);
    g.particles.sparks(pos, 13, undefined, 1.4);
    g.gore.scorch(pos.x, pos.z, () => g.rng.next(), 1.1);
    g.gore.physics.blast(pos, radius, 6);
    sfx.explosion(pos);
    if (strike.fireSeconds) {
      // Repeated strikes on the same spot renew the fire without stacking damage.
      const existing = g.burnZones.find(
        (z) => z.incendiary && z.hurtsPlayer === !friendly && Math.hypot(z.x - pos.x, z.z - pos.z) < 0.15,
      );
      if (existing) existing.t = strike.fireSeconds;
      else
        g.burnZones.push({
          x: pos.x,
          z: pos.z,
          r: radius,
          t: strike.fireSeconds,
          dps: 8,
          burnSource: friendly ? 'ult' : 'enemy',
          hurtsPlayer: !friendly,
          incendiary: true,
        });
    }
    if (!friendly && g.playerPos.distanceTo(pos) < radius) g.damagePlayer(damage);
    if (g.tauntPos && g.tauntPos.distanceTo(pos) < radius) g.tauntDamage(damage);
    for (const e of [...g.enemies])
      if (e !== source && e.pos.distanceTo(pos) < radius && !e.boss) g.damageEnemy(e, 30, 'enemy');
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

  // Keep the quarter-second damage clock across repeated hits. Touching a
  // short-lived patch must not overwrite an active direct burn's owner.
  igniteEnemy(e: Enemy, duration: number, dps: number, source: Enemy['burnSource'] = 'ult', noCharge = false) {
    if (e.burnT > duration || (e.burnT === duration && e.burnDps > dps)) return;
    if (e.burnT <= 0) e.burnTickT = 0.25;
    e.burnT = duration;
    e.burnDps = dps;
    e.burnSource = source;
    e.burnNoCharge = noCharge;
  }

  private oilHits: { x: number; z: number; r: number }[] = [];

  igniteOil(x: number, z: number, r: number, heat: Projectile | Enemy, dx = 0, dz = 0) {
    const g = this.g;
    const pools = g.gore.igniteOilNear(x, z, r, dx, dz, this.oilHits);
    if (!pools.length) return;
    const shot = 'duringUltimate' in heat;
    const burnSource = shot ? 'player' : heat.burnSource ?? 'ult';
    const burnNoCharge = shot ? heat.duringUltimate : heat.burnNoCharge;
    const dps = burnSource === 'player' ? heat.burnDps : 8;
    let lit = 0;
    if (pools.length > 1) pools.sort((a, b) => b.r - a.r);
    for (const p of pools) {
      // Repeated shots at the same machine can shed dozens of overlapping
      // droplets. Refresh covered areas without stacking damage or emitters.
      const radius = p.r + 0.15;
      const existing = g.burnZones.find(
        (b) =>
          b.burnSource === burnSource &&
          b.burnNoCharge === burnNoCharge &&
          !b.incendiary &&
          b.r >= radius &&
          (p.x - b.x) ** 2 + (p.z - b.z) ** 2 <= (b.r - radius) ** 2,
      );
      if (existing) {
        existing.t = 4.5;
        continue;
      }
      g.burnZones.push({ x: p.x, z: p.z, r: radius, t: 4.5, dps, hurtsPlayer: true, burnSource, burnNoCharge });
      if (++lit <= 6) {
        g.particles.fire(this.contact.set(p.x, 0.08, p.z), 4, 1.2);
        g.particles.puff(this.contact.set(p.x, 0.6, p.z), 2, { size: 1, dark: true, life: 1.6 });
      }
    }
    if (lit) sfx.fire({ x, z });
  }

  private spentFuel: Game['burnZones'] = [];

  // Lay fuel behind the machine only after it has cleared the spot. Sampling
  // distance, rather than a timer, keeps the trail continuous in slow motion.
  traceRam(tread: THREE.Vector3, current: THREE.Vector3) {
    if (tread.distanceToSquared(current) < RAM.trailSpacing ** 2) return;
    const zone = this.spentFuel.pop() ?? {
      x: 0,
      z: 0,
      r: RAM.trailRadius,
      t: 0,
      dps: 0,
      hurtsPlayer: true,
      ramFlame: 1,
    };
    zone.x = tread.x;
    zone.z = tread.z;
    zone.t = RAM.trailLife;
    zone.ramFlame = this.faults.range(0.76, 1.74);
    this.g.burnZones.push(zone);
    this.contact.copy(tread).setY(0.12);
    this.g.particles.ember(this.contact, 1);
    tread.copy(current);
  }

  private updateBurnZones(dt: number) {
    for (let i = this.g.burnZones.length - 1; i >= 0; i--) {
      const z = this.g.burnZones[i];
      z.t -= dt;
      if (z.t <= 0) {
        if (z.ramFlame) this.spentFuel.push(z);
        this.g.burnZones.splice(i, 1);
        continue;
      }
      if (z.ramFlame) {
        // Enemy exhaust cannot ignite the ram or its allies. The normal
        // hurt cooldown limits overlapping tracks to one grazing hit.
        const dx = this.g.playerPos.x - z.x,
          dz = this.g.playerPos.z - z.z;
        if (z.t > 0.18 && dx * dx + dz * dz < z.r * z.r) this.g.damagePlayer(6);
        continue;
      }
      if (this.faults.chance(dt * (z.incendiary ? 11 : 3.2))) {
        const a = this.faults.range(0, Math.PI * 2);
        const r = this.faults.range(0, z.r * 0.83);
        this.contact.set(z.x + Math.cos(a) * r, 0.05, z.z + Math.sin(a) * r);
        this.g.particles.fire(this.contact, 1, Math.min(1.34, z.r, z.t * 3));
        if (z.incendiary && this.faults.chance(0.35)) this.g.particles.ember(this.contact, 2);
      }
      for (const e of this.g.enemies) {
        if (e.state === 'spawn') continue;
        const dx = e.pos.x - z.x,
          dz = e.pos.z - z.z;
        if (dx * dx + dz * dz < (z.r + e.radius) ** 2)
          this.igniteEnemy(e, 0.3, z.dps, z.burnSource, z.burnNoCharge);
      }
      // The marked circle gives the exact safe boundary for an incendiary strike.
      const reach = z.incendiary ? z.r : z.r + 0.4;
      if (z.hurtsPlayer && Math.hypot(this.g.playerPos.x - z.x, this.g.playerPos.z - z.z) < reach) {
        this.g.damagePlayer(6); // hurt cooldown gates this to grazing ticks
        if (this.faults.chance(dt * 18)) this.g.particles.fire(this.g.playerPos.clone().setY(0.9), 2, 0.9);
      }
    }
  }
}
