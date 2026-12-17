import * as THREE from 'three';
import type { Game, Destructible } from './game';
import { zoneForRoom, type Collider, type FloorCup } from '../render/zones';
import { buildExplosiveBarrel, buildSmallProp } from '../render/meshes';
import { HALF_D, HALF_W, FINAL_ROOM } from './arena';
import { sfx } from '../core/sfx';

// The maximum population of loose props fits in a fixed reserve. Fixtures
// such as the two racks in fire control belong to their cached room.
export const looseProps = {
  barrel: Array.from({ length: 2 }, () => buildExplosiveBarrel()),
  crate: Array.from({ length: 5 }, () => buildSmallProp('crate')),
  canister: Array.from({ length: 5 }, () => buildSmallProp('canister')),
  cup: Array.from({ length: 5 + 8 }, () => buildSmallProp('cup')),
};

export class Cover {
  constructor(private g: Game) {}

  /** breakable set dressing: exploding barrels + small cathartic clutter */
  place(
    room: number,
    reserved: Collider[],
    zoneExplosives?: { x: number; z: number; r: number; mesh: THREE.Object3D }[],
    floorCups: FloorCup[] = [],
  ) {
    // zone-authored explosives (ammo racks, fuel piles) become live barrels
    for (const ex of zoneExplosives ?? []) {
      const collider: Collider = { x: ex.x, z: ex.z, r: ex.r };
      this.g.obstacles.push(collider);
      this.g.destructibles.push({
        kind: 'barrel',
        pos: new THREE.Vector3(ex.x, 0, ex.z),
        r: ex.r,
        hp: 12,
        mesh: ex.mesh,
        collider,
        fuse: 0,
      });
    }
    if (room === FINAL_ROOM) return;
    const spot = (): { x: number; z: number } | null => {
      for (let a = 0; a < 25; a++) {
        const x = this.g.rng.range(-HALF_W + 2, HALF_W - 2);
        const z = this.g.rng.range(-HALF_D + 2.5, HALF_D - 7);
        if (room === 8 && Math.abs(x) > 9.3) continue; // outer aisles behind the benches
        if (Math.abs(x) < 2.64 && (z < -10 || z > 6.7)) continue;
        if (this.g.belts.some((b) => b.overlaps(x, z, 0.68))) continue;
        if (floorCups.some((c) => Math.hypot(c.x - x, c.z - z) < 0.93)) continue;
        if (reserved.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + 0.67)) continue; // door lane
        if (this.g.obstacles.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + 1.2)) continue;
        if (this.g.destructibles.some((d) => Math.hypot(d.pos.x - x, d.pos.z - z) < 2)) continue;
        return { x, z };
      }
      return null;
    };
    // fuel barrels (from room 2 on)
    if (room >= 2) {
      const barrels = this.g.rng.int(1, 2);
      for (let i = 0; i < barrels; i++) {
        const s = spot();
        if (!s) continue;
        const mesh = looseProps.barrel[i];
        mesh.position.set(s.x, 0, s.z);
        this.g.stage.scene.add(mesh);
        const collider: Collider = { x: s.x, z: s.z, r: 0.6 };
        this.g.obstacles.push(collider);
        this.g.destructibles.push({
          kind: 'barrel',
          pos: new THREE.Vector3(s.x, 0, s.z),
          r: 0.55,
          slide: new THREE.Vector3(),
          hp: 10,
          mesh,
          collider,
          fuse: 0,
        });
      }
    }
    // small breakables, themed loosely by where we are
    const zone = zoneForRoom(room);
    const smallKind: Destructible['kind'] = zone.outdoor
      ? 'canister'
      : room === 6 || room === 7
        ? 'cup'
        : 'crate';
    const count = this.g.rng.int(3, 5);
    for (let i = 0; i < count; i++) {
      const s = spot();
      if (!s) continue;
      const mesh = looseProps[smallKind][i];
      mesh.position.set(s.x, 0, s.z);
      mesh.rotation.y = this.g.rng.range(0, Math.PI * 2);
      this.g.stage.scene.add(mesh);
      this.g.destructibles.push({
        kind: smallKind,
        pos: new THREE.Vector3(s.x, 0, s.z),
        r: smallKind === 'cup' ? 0.22 : 0.42,
        hp: 1,
        mesh,
        collider: null,
        fuse: 0,
      });
    }
    for (let i = 0; i < floorCups.length; i++) {
      const { x, z, yaw } = floorCups[i];
      const mesh = looseProps.cup[5 + i];
      mesh.position.set(x, 0.088, z);
      mesh.rotation.set(Math.PI / 2, yaw, 0, 'YXZ');
      this.g.stage.scene.add(mesh);
      this.g.destructibles.push({
        kind: 'cup',
        pos: new THREE.Vector3(x, 0, z),
        r: 0.22,
        hp: 1,
        mesh,
        collider: null,
        fuse: 0,
      });
    }
  }

  damage(d: Destructible, amount: number) {
    if (!this.g.destructibles.includes(d)) return;
    d.hp -= amount;
    if (d.hp > 0) return;
    const idx = this.g.destructibles.indexOf(d);
    this.g.destructibles.splice(idx, 1);
    d.mesh.removeFromParent(); // works whether it lives on the scene or in the room group
    if (d.collider) {
      const ci = this.g.obstacles.indexOf(d.collider);
      if (ci >= 0) this.g.obstacles.splice(ci, 1);
      this.g.refreshSolidObstacles();
    }
    const rand = () => this.g.rng.next();
    const p = d.pos.clone().setY(0.4);
    if (d.kind === 'barrel') this.g.gore.physics.blast(p, 5, 9);
    this.g.gore.physics.fracture(d);
    if (d.kind === 'barrel') {
      // the whole point of painting it red
      sfx.explosion(d.pos);
      this.g.stage.addShake(0.55);
      this.g.stage.ring(d.pos, 4, 0xff8a3a, 0.4);
      this.g.particles.explosion(p, 1.5);
      this.g.particles.sparks(p, 10, undefined, 1.6);
      this.g.particles.puff(p.clone().setY(0.8), 4, { size: 1.3, dark: true, life: 1.8 });
      this.g.gore.burst(p, rand, 10, 1.6, 'metal');
      this.g.gore.scorch(d.pos.x, d.pos.z, rand, 1.8);
      this.g.stage.vents.push({ pos: p.clone().setY(0.2), kind: 'smoke', rate: 4, ttl: 3 });
      for (const e of [...this.g.enemies]) {
        if (e.state === 'spawn') continue;
        const dist = e.pos.distanceTo(d.pos);
        if (dist < 3.2) {
          const dir = new THREE.Vector3().subVectors(e.pos, d.pos).setY(0).normalize();
          this.g.damageEnemy(e, 32, 'ult', { dir, kbForce: 6 });
        }
      }
      if (this.g.playerPos.distanceTo(d.pos) < 3.2) this.g.damagePlayer(16);
      for (const other of [...this.g.destructibles]) {
        if (other.fuse <= 0 && other.pos.distanceTo(d.pos) < 3.2) {
          other.fuse = other.kind === 'barrel' ? 0.14 : 0.05; // chain reaction
        }
      }
    } else {
      sfx.propBreak(d.pos);
      this.g.gore.burst(
        p.setY(0.25),
        rand,
        d.kind === 'cup' ? 5 : 7,
        0.6,
        d.kind === 'cup' ? 'bone' : 'brass',
      );
    }
  }

  update(dt: number) {
    // Heavy footsteps shatter loose clutter. Fuel and bolted racks stay
    // solid. Removing the current item is safe while iterating backwards.
    for (let i = this.g.destructibles.length - 1; i >= 0; i--) {
      const d = this.g.destructibles[i];
      if (d.fuse > 0 && (d.fuse -= dt) <= 0) {
        this.damage(d, 999);
        continue;
      }
      if (d.collider) continue;
      if (
        d.pos.distanceToSquared(this.g.playerPos) < (0.55 + d.r) ** 2 ||
        this.g.enemies.some(
          (e) => e.state !== 'spawn' && d.pos.distanceToSquared(e.pos) < (e.radius + d.r * 0.82) ** 2,
        )
      )
        this.damage(d, 1);
    }
  }
}
