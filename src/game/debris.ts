import { casting } from '../render/forge';
import * as C from 'cannon-es';
import * as T from 'three';
import type { Collider } from '../render/zones';
import { Rng } from '../core/rng';
import { part } from '../render/kit';
import type { Destructible, Enemy } from './game';
import { HALF_D, HALF_W } from './arena';

interface Fragment {
  mesh: T.Object3D;
  body: C.Body;
  life: number;
  stain: boolean;
}

const limit = 68;
const debrisLayer = 1;
const solidLayer = 2;
const up = new C.Vec3(0, 1, 0);
const spin = new C.Vec3();
const impulse = new C.Vec3();

// A separate rigid body world for loose parts. Actors drive kinematic
// proxies so a charging enemy can sweep debris aside, but a loose panel
// cannot change pathfinding, damage or block the exit.
export class DebrisWorld {
  private world = new C.World({ gravity: new C.Vec3(0, -20, 0), allowSleep: true });
  private parts: Fragment[] = [];
  private proxies = new Map<T.Vector3, C.Body>();
  private cover = new Map<Collider, C.Body>();
  private random = new Rng(317);
  private floor: C.Body;

  constructor(
    private scene: T.Scene,
    private land: (x: number, z: number) => void,
  ) {
    this.world.broadphase = new C.SAPBroadphase(this.world);
    this.world.defaultContactMaterial.friction = 0.54;
    this.world.defaultContactMaterial.restitution = 0.26;
    this.floor = this.fixed(new C.Plane(), 0, 0, 0);
    this.floor.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    for (const s of [-1, 1]) {
      this.fixed(new C.Box(new C.Vec3(0.25, 4, HALF_D)), s * (HALF_W + 0.25), 4, 0);
      this.fixed(new C.Box(new C.Vec3(HALF_W, 4, 0.25)), 0, 4, s * (HALF_D + 0.25));
    }
  }

  private fixed(shape: C.Shape, x: number, y: number, z: number) {
    const body = new C.Body({
      shape,
      position: new C.Vec3(x, y, z),
      collisionFilterGroup: solidLayer,
      collisionFilterMask: debrisLayer,
    });
    this.world.addBody(body);
    return body;
  }

  moveCover(o: Collider) {
    const body = this.cover.get(o);
    if (!body) return;
    body.position.x = o.x;
    body.position.z = o.z;
    body.aabbNeedsUpdate = true;
    this.world.broadphase.dirty = true;
  }

  setCover(obstacles: Collider[]) {
    for (const o of this.cover.keys())
      if (!obstacles.includes(o)) {
        this.world.removeBody(this.cover.get(o)!);
        this.cover.delete(o);
      }
    for (const o of obstacles)
      if (!this.cover.has(o)) {
        const height = T.MathUtils.clamp(o.r * 1.35, 0.55, 2.4);
        this.cover.set(o, this.fixed(new C.Cylinder(o.r, o.r, height, 10), o.x, height * 0.5, o.z));
      }
  }

  private proxy(pos: T.Vector3, r: number, dt: number) {
    let b = this.proxies.get(pos);
    if (!b) {
      b = new C.Body({
        type: C.Body.KINEMATIC,
        shape: new C.Sphere(r),
        collisionFilterGroup: solidLayer,
        collisionFilterMask: debrisLayer,
        position: new C.Vec3(pos.x, r * 0.66, pos.z),
      });
      this.proxies.set(pos, b);
      this.world.addBody(b);
    }
    const dx = pos.x - b.position.x,
      dz = pos.z - b.position.z;
    if (dx * dx + dz * dz > 1) {
      // blink/teleport, never sweep across a hall
      b.position.set(pos.x, r * 0.66, pos.z);
      b.velocity.setZero();
    } else b.velocity.set(dx / dt, 0, dz / dt);
  }

  follow(player: T.Vector3, enemies: Enemy[], dt: number) {
    if (!this.parts.length) return;
    this.proxy(player, 0.53, dt);
    for (const e of enemies) if (e.state !== 'spawn') this.proxy(e.pos, e.radius, dt);
    for (const [pos, b] of this.proxies) {
      if (pos !== player && !enemies.some((e) => e.pos === pos)) {
        this.world.removeBody(b);
        this.proxies.delete(pos);
      }
    }
  }

  // Local bounds include the off-centre pivot of a limb and exclude its
  // light sprites. Put the centre of mass at the centre of the actual part.
  detach(obj: T.Object3D, velocity: T.Vector3, angular: T.Vector3, stain: boolean) {
    const origin = obj.position.clone(),
      rotation = obj.quaternion.clone();
    obj.position.setScalar(0);
    obj.quaternion.identity();
    obj.updateMatrixWorld(true);
    const bounds = new T.Box3();
    obj.traverse((o) => {
      if (!(o instanceof T.Mesh)) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      bounds.union(o.geometry.boundingBox!.clone().applyMatrix4(o.matrixWorld));
    });
    const center = bounds.getCenter(new T.Vector3());
    const half = bounds.getSize(new T.Vector3()).multiplyScalar(0.5).clampScalar(0.06, 0.69);
    const shell = new T.Group();
    shell.position.copy(center).applyQuaternion(rotation).add(origin);
    shell.quaternion.copy(rotation);
    obj.position.copy(center).negate();
    shell.add(obj);
    this.add(shell, half, velocity, angular, stain);
  }

  fracture(d: Destructible) {
    const rng = this.random;
    const count = d.kind === 'cup' ? 3 : d.kind === 'barrel' ? 10 : 6;
    const r = d.r * 0.47;
    const colors =
      d.kind === 'barrel' ? [0x912013, 0xc53421, 0x354351, 0xe29a31] : [0x5d5644, 0xb58a5c, 0x9b9b8c];
    for (let i = 0; i < count; i++) {
      const half = new T.Vector3(r * rng.range(0.34, 0.69), 0.036, r * rng.range(0.55, 0.88));
      const mesh = new T.Group();
      part(mesh, casting('Shrapnel'), rng.pick(colors), 0, 0, 0, 2 * half.x, 2 * half.y, 2 * half.z);
      const a = (i * Math.PI * 2) / count;
      mesh.position.copy(d.pos).add(new T.Vector3(Math.cos(a) * r, 0.24 + i * 0.054, Math.sin(a) * r));
      mesh.rotation.set(0.5, a, rng.next());
      const speed = d.kind === 'barrel' ? 5 : 2;
      this.add(
        mesh,
        half,
        new T.Vector3(Math.cos(a) * speed, rng.range(2, 7), Math.sin(a) * speed),
        new T.Vector3(rng.range(-12, 12), rng.range(-16, 16), rng.range(-14, 14)),
        false,
      );
    }
  }

  private add(mesh: T.Object3D, half: T.Vector3, velocity: T.Vector3, angular: T.Vector3, stain: boolean) {
    if (this.parts.length >= limit) this.remove(0);
    const { x, y, z } = mesh.position;
    const body = new C.Body({
      mass: T.MathUtils.clamp(half.x * half.y * half.z * 68, 0.25, 5),
      shape: new C.Box(new C.Vec3(half.x, half.y, half.z)),
      position: new C.Vec3(x, Math.max(y, half.y), z),
      velocity: new C.Vec3(velocity.x, velocity.y, velocity.z),
      angularVelocity: new C.Vec3(angular.x, angular.y, angular.z),
      angularDamping: 0.28,
      linearDamping: 0.1,
      collisionFilterGroup: debrisLayer,
      sleepSpeedLimit: 0.32,
      sleepTimeLimit: 0.45,
    });
    const q = mesh.quaternion;
    body.quaternion.set(q.x, q.y, q.z, q.w);
    this.world.addBody(body);
    this.scene.add(mesh);
    this.parts.push({ body, mesh, life: 12, stain });
  }

  blast(pos: T.Vector3, radius: number, speed: number) {
    for (const { body } of this.parts) {
      const { x, y, z } = body.position;
      const dist = Math.hypot(x - pos.x, z - pos.z, y * 0.5);
      if (dist >= radius) continue;
      impulse.set(x - pos.x, 0.65 + dist * 0.29, z - pos.z);
      impulse.normalize();
      impulse.scale(speed * Math.pow(1 - dist / radius, 1.4) * Math.sqrt(body.mass), impulse);
      up.cross(impulse, spin);
      spin.scale(0.018, spin);
      body.applyImpulse(impulse, spin);
    }
  }

  update(dt: number) {
    if (!this.parts.length) return;
    this.world.step(dt);
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i],
        b = p.body;
      const { x, y, z } = b.position,
        q = b.quaternion;
      p.life -= dt;
      if (p.life <= 0 || y < -1) {
        this.remove(i);
        continue;
      }
      p.mesh.position.set(x, y, z);
      p.mesh.quaternion.set(q.x, q.y, q.z, q.w);
      if (p.life < 0.64) p.mesh.scale.setScalar(p.life / 0.64);
      if (
        p.stain &&
        this.world.contacts.some(
          (c) => (c.bi === this.floor && c.bj === b) || (c.bj === this.floor && c.bi === b),
        )
      ) {
        this.land(x, z);
        p.stain = false;
      }
    }
  }

  private remove(i: number) {
    const [p] = this.parts.splice(i, 1);
    p.mesh.removeFromParent();
    this.world.removeBody(p.body);
  }

  clear() {
    while (this.parts.length) this.remove(this.parts.length - 1);
    for (const b of this.proxies.values()) this.world.removeBody(b);
    this.proxies.clear();
    this.setCover([]);
  }
}
