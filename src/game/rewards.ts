import * as THREE from 'three';
import { LEVEL_DAMAGE } from '../data/cards';
import type { Game, Enemy } from './game';
import type { Orb, XpMote } from './entities';
import { buildOrb, buildXpMote } from '../render/meshes';
import { sfx } from '../core/sfx';

const motes: XpMote[] = [];
const heals: Orb[] = [];
const dir = new THREE.Vector3();

export function preparePickups() {
  while (motes.length < 24)
    motes.push({ mesh: buildXpMote(), pos: new THREE.Vector3(), xp: 0, flying: false, flyT: 0, t: 0 });
  while (heals.length < 6)
    heals.push({ mesh: buildOrb(), pos: new THREE.Vector3(), t: 0, flying: false, flyT: 0 });
}

export class Rewards {
  pendingLevelUps = 0;
  private moteCombo = 0;
  private halfway = 0;
  private promoting = false;
  private harvest = 0;
  private ceremonyAge = 0;
  private orbs: Orb[] = [];
  private xpMotes: XpMote[] = [];
  constructor(private g: Game) {}

  get blocksExit() {
    return this.promoting || this.pendingLevelUps > 0;
  }

  get celebrating() {
    return this.ceremonyAge > 0;
  }

  clear(bank: boolean) {
    for (const m of this.xpMotes) {
      if (bank) this.grantXp(m.xp);
      m.mesh.removeFromParent();
      motes.push(m);
    }
    if (bank && this.g.roomCleared) this.heal(this.orbs.length);
    for (const o of this.orbs) {
      o.mesh.removeFromParent();
      heals.push(o);
    }
    this.orbs.length = this.xpMotes.length = 0;
    this.promoting = false;
    this.harvest = this.ceremonyAge = this.halfway = this.moteCombo = 0;
  }

  drop(e: Enemy) {
    if (e.def.xp > 0) {
      const m = motes.pop() ?? {
        mesh: buildXpMote(),
        pos: new THREE.Vector3(),
        xp: 0,
        flying: false,
        flyT: 0,
        t: 0,
      };
      m.pos.set(e.pos.x, 0.3, e.pos.z);
      m.mesh.position.copy(m.pos);
      m.xp = e.def.xp;
      m.flying = false;
      m.flyT = 0;
      m.t = this.g.rng.range(0, 6.28);
      this.g.stage.scene.add(m.mesh);
      this.xpMotes.push(m);
    }
    if (this.g.rng.chance(0.1)) {
      const orb = heals.pop() ?? { mesh: buildOrb(), pos: new THREE.Vector3(), t: 0, flying: false, flyT: 0 };
      orb.pos.set(e.pos.x, 0, e.pos.z);
      orb.mesh.position.set(e.pos.x, 0.4, e.pos.z);
      orb.flying = false;
      orb.flyT = orb.t = 0;
      this.g.stage.scene.add(orb.mesh);
      this.orbs.push(orb);
    }
  }

  collect() {
    this.harvest = 0.2;
    this.halfway = Math.floor(this.xpMotes.length / 2);
    // Know whether a draft is due even when its last mote is across the
    // arena. Keep the exit closed until we have offered all earned cards.
    this.promoting = this.g.xp + this.xpMotes.reduce((sum, m) => sum + m.xp, 0) >= this.g.xpNext;
  }

  update(dt: number) {
    this.updateOrbs(dt);
    this.updateXpMotes(dt);
    if (this.harvest > 0) {
      this.harvest -= dt;
      if (this.harvest <= 0) {
        for (const m of this.xpMotes) m.flying = true;
        for (const o of this.orbs) o.flying = true;
      }
    }
    // Start the rings on launch. Trigger the hand halfway through the
    // stream, with a short lead-in for point-blank drops and a time limit
    // for a player sprinting away. All choices share one pause.
    if (this.harvest <= 0 && (this.promoting || this.pendingLevelUps)) {
      if (!this.ceremonyAge) {
        sfx.levelUpRiff();
        this.g.stage.levelRing(this.g.playerPos);
        this.g.stage.addShake(0.13);
        this.g.particles.levelSparks(this.g.playerPos, 22);
        this.g.events.onCeremony();
      }
      this.ceremonyAge += dt;
      if (this.ceremonyAge < 0.6 && this.g.rng.chance(dt * 20))
        this.g.particles.levelSparks(this.g.playerPos, 2);
      if (this.ceremonyAge >= 0.84 || (this.ceremonyAge >= 0.26 && this.xpMotes.length <= this.halfway)) {
        // Credit the tail once. Its visuals and pickup sounds resume after
        // the draft; crossing the airlock cannot bank the same XP again.
        for (const m of this.xpMotes) {
          if (!m.flying) continue;
          this.grantXp(m.xp);
          m.xp = 0;
        }
        this.promoting = false;
        this.ceremonyAge = 0;
        this.consumeLevelUp();
      }
    }
  }

  private grantXp(n: number) {
    this.g.xp += n;
    while (this.g.xp >= this.g.xpNext) {
      this.g.xp -= this.g.xpNext;
      this.g.level++;
      // A guaranteed baseline lets a defensive draft keep up with room HP.
      this.g.stats.damage += LEVEL_DAMAGE;
      // steep curve: ~1 level per room early, ~1 per 2 rooms by the deep floors
      this.g.xpNext = 10 + (this.g.level - 1) * 18;
      this.pendingLevelUps++;
    }
    // the wheel does NOT open here — the ceremony in update() paces it
  }

  consumeLevelUp(): boolean {
    if (this.pendingLevelUps <= 0) return false;
    const count = this.pendingLevelUps;
    this.pendingLevelUps = 0;
    this.g.events.onLevelUp(count);
    return true;
  }

  // XP and health follow the same accelerating path, even if the player is sprinting away.
  private home(o: Orb, dt: number) {
    o.flyT += dt;
    dir.set(this.g.playerPos.x - o.pos.x, 0.8 - o.pos.y, this.g.playerPos.z - o.pos.z);
    const step = (7 + o.flyT * 26) * dt;
    if (dir.length() < Math.max(1.1, step) || o.flyT > 2.5) return true;
    o.pos.addScaledVector(dir.normalize(), step);
    o.mesh.position.copy(o.pos);
    o.mesh.rotation.y += dt * 10;
    return false;
  }

  private updateXpMotes(dt: number) {
    for (let i = this.xpMotes.length - 1; i >= 0; i--) {
      const m = this.xpMotes[i];
      m.t += dt;
      if (!m.flying) {
        // idle glitter where it fell
        m.mesh.position.set(m.pos.x, 0.3 + Math.sin(m.t * 3) * 0.06, m.pos.z);
        m.mesh.rotation.y += dt * 2;
        continue;
      }
      if (this.home(m, dt)) {
        this.grantXp(m.xp);
        this.moteCombo++;
        sfx.mote(this.moteCombo);
        m.mesh.removeFromParent();
        motes.push(m);
        this.xpMotes.splice(i, 1);
      }
    }
    if (this.xpMotes.length === 0) this.moteCombo = 0;
  }

  private heal(count: number) {
    if (!count || this.g.over) return;
    this.g.playerHp = Math.min(
      this.g.stats.maxHp,
      this.g.playerHp + count * Math.round(15 * this.g.rules.healing),
    );
  }

  private updateOrbs(dt: number) {
    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const o = this.orbs[i];
      if (o.flying) {
        if (!this.home(o, dt)) continue;
      } else {
        o.t += dt;
        const d = o.pos.distanceTo(this.g.playerPos);
        if (d < 2.6) {
          dir.subVectors(this.g.playerPos, o.pos).normalize();
          o.pos.addScaledVector(dir, 8 * dt);
        }
        o.mesh.position.set(o.pos.x, 0.35 + Math.sin(o.t * 4) * 0.1, o.pos.z);
        if (d >= 0.6) continue;
      }
      this.heal(1);
      sfx.pickup();
      o.mesh.removeFromParent();
      heals.push(o);
      this.orbs.splice(i, 1);
    }
  }
}
