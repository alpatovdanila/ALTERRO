import { changed, DECAL_LAYER, preparePool } from '../render/instances';
import { casting } from '../render/forge';
import { DebrisWorld } from './debris';
import { sweep } from './arena';
import * as THREE from 'three';
import { spriteTex } from '../render/textures';
import { Blood, Stain } from '../render/blood';

// Violence with weight (DESIGN.md pillar 2, §6.2, §11).
// Gibs: one InstancedMesh + a lightweight impulse tick (gravity, bounce, settle).
// Blood: one InstancedMesh of floor decals that pool/spread over ~2s and persist
// for the whole room. Both are budget-capped; oldest decals get recycled.

const MAX_GIBS = 1024;
const MAX_DECALS = 1400;

interface Gib {
  active: boolean;
  settled: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  angVel: THREE.Vector3;
  scale: number;
  life: number;
  maxLife: number;
  meat: boolean;
  bounced: boolean;
}

interface Decal {
  active: boolean;
  x: number;
  z: number;
  /** height — used by wall decals */
  y: number;
  rotY: number;
  scale: number;
  targetScale: number;
  /** >1 stretches the decal along rotY — directional sprays */
  aspect: number;
  /** 0 = floor; 1..4 = arena wall; 5 = free vertical surface (prop flank) */
  wall: number;
  /** wall 5 only: yaw of the surface normal in the ground plane */
  nAng: number;
  /** Oil is a separate, flammable layer above blood and scorch marks. */
  oil: boolean;
}

// base orientations mapping the flat decal (+Y normal) onto each wall's
// inward face; spin composes around the surface normal
const WALL_ALIGN = [
  new THREE.Quaternion(), // floor (identity — geometry is already flat)
  new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0)),
  new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, 0, 0)),
  new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)),
  new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1)),
];
const WALL_DOWN = [0, Math.PI / 2, -Math.PI / 2, 0, Math.PI];

const tmpMat = new THREE.Matrix4();
const tmpQuat = new THREE.Quaternion();
const tmpQuat2 = new THREE.Quaternion();
const tmpScale = new THREE.Vector3();
const tmpVec = new THREE.Vector3();
const tmpVec2 = new THREE.Vector3();
const tmpEuler = new THREE.Euler();
const tmpColor = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

export class Gore {
  private gibMesh: THREE.InstancedMesh;
  private gibs: Gib[] = [];
  private decalMesh: THREE.InstancedMesh;
  private oilMesh: THREE.InstancedMesh;
  private decals: Decal[] = [];
  // Only live floor slicks participate in sweeps. Blood and wall stains
  // share the decal ring and must drop a slot from this index on reuse.
  private floorOil = new Set<number>();
  readonly physics: DebrisWorld;
  readonly blood: Blood;
  private decalCursor = 0;
  private decalLimit = 0;
  private gibCursor = 0;

  private rand: () => number;

  constructor(scene: THREE.Scene, rand: () => number = Math.random) {
    this.physics = new DebrisWorld(scene, (x, z) => this.splat(x, z, this.rand, 2, 0.8));
    this.rand = rand;
    // finer meat — smaller chunks, more of them (matte: gore isn't lacquered)
    const gibGeo = casting('Shrapnel').clone().scale(0.09, 0.07, 0.08);
    const gibMat = new THREE.MeshStandardMaterial({
      roughness: 0.82,
      metalness: 0.05,
    });
    this.gibMesh = new THREE.InstancedMesh(gibGeo, gibMat, MAX_GIBS);
    preparePool(this.gibMesh);
    // Sub-decimetre chips already sit on the impact decal. Only the larger
    // physics pieces need a second draw into the directional shadow map.
    this.gibMesh.castShadow = false;
    this.gibMesh.frustumCulled = false;
    scene.add(this.gibMesh);

    // Keep the soft mask for char and oil. Blood has its own coverage atlas
    // and dries over time in the same instanced draw as the scorch marks.
    const decalGeo = new THREE.PlaneGeometry(1.35, 1.35);
    decalGeo.rotateX(-Math.PI / 2);
    const splatAlpha = spriteTex('big_smoke_2');
    const decalMat = new THREE.MeshLambertMaterial({
      transparent: true,
      alphaMap: splatAlpha,
      opacity: 0.94,
      depthWrite: false, // painter's order decides layering, never z-fights
    });
    this.blood = new Blood(scene, decalGeo, decalMat, MAX_DECALS);
    this.decalMesh = new THREE.InstancedMesh(decalGeo, decalMat, MAX_DECALS);
    const oilMat = new THREE.MeshStandardMaterial({
      roughness: 0.12, // slick film — catches the practicals
      metalness: 0.3,
      transparent: true,
      alphaMap: splatAlpha,
      opacity: 0.94,
      depthWrite: false,
    });
    this.oilMesh = new THREE.InstancedMesh(decalGeo, oilMat, MAX_DECALS);
    // oil is a hazard (it burns) — it must ALWAYS read on top of blood
    this.decalMesh.renderOrder = 1;
    this.oilMesh.renderOrder = 2;
    for (const m of [this.decalMesh, this.oilMesh]) {
      preparePool(m);
      m.instanceMatrix.array.fill(0);
      m.layers.set(DECAL_LAYER);
      m.receiveShadow = true;
      m.frustumCulled = false;
      scene.add(m);
    }

    for (let i = 0; i < MAX_GIBS; i++) {
      this.gibs.push({
        active: false,
        settled: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        angVel: new THREE.Vector3(),
        scale: 1,
        life: 0,
        maxLife: 6,
        meat: false,
        bounced: false,
      });
    }
    for (let i = 0; i < MAX_DECALS; i++) {
      this.decals.push({
        active: false,
        x: 0,
        z: 0,
        y: 0,
        rotY: 0,
        scale: 0,
        targetScale: 0,
        aspect: 1,
        wall: 0,
        nAng: 0,
        oil: false,
      });
    }
  }

  private writeGib(i: number) {
    const g = this.gibs[i];
    const s = g.active ? g.scale : 0;
    tmpQuat.setFromEuler(g.rot);
    tmpMat.compose(g.pos, tmpQuat, tmpScale.set(s, s, s));
    this.gibMesh.setMatrixAt(i, tmpMat);
    changed(this.gibMesh.instanceMatrix, i);
  }

  private paint(i: number, kind: Stain) {
    const d = this.decals[i];
    const oil = d.oil;
    if (oil && d.wall === 0) this.floorOil.add(i);
    else this.floorOil.delete(i);
    if (!oil) {
      this.blood.stamp(i, kind);
      // The vertex shader spreads fresh blood. Its matrix only uploads once.
      if (kind !== Stain.Char) d.scale = d.targetScale;
    }
    const target = oil ? this.oilMesh : this.decalMesh;
    const other = oil ? this.decalMesh : this.oilMesh;
    target.count = Math.max(target.count, i + 1);
    target.setColorAt(i, tmpColor);
    changed(target.instanceColor!, i);
    // A slot can change pools on ignition or reuse. Only erase a matrix
    // that actually existed. Fresh blood never uploads the whole oil pool.
    const a = other.instanceMatrix.array;
    if (a[i * 16 + 15]) {
      a.fill(0, i * 16, (i + 1) * 16);
      changed(other.instanceMatrix, i);
    }
    this.writeDecal(i);
  }

  private writeDecal(i: number) {
    const d = this.decals[i];
    const s = d.active ? d.scale : 0;
    // spin around the surface normal, then align onto floor, wall, or prop flank
    tmpQuat.setFromEuler(tmpEuler.set(0, d.rotY, 0));
    if (d.wall === 5) {
      tmpQuat.premultiply(tmpQuat2.setFromUnitVectors(UP, tmpVec.set(Math.sin(d.nAng), 0, Math.cos(d.nAng))));
    } else {
      tmpQuat.premultiply(WALL_ALIGN[d.wall]);
    }
    // tiny per-index offset keeps overlapping splats off the host surface
    const lift = 0.013 + i * 0.00004;
    let px = d.x;
    let py = d.y;
    let pz = d.z;
    if (d.wall === 0) py = lift;
    else if (d.wall === 1) px = d.x + lift;
    else if (d.wall === 2) px = d.x - lift;
    else if (d.wall === 3) pz = d.z + lift;
    else if (d.wall === 4) pz = d.z - lift;
    else {
      px = d.x + Math.sin(d.nAng) * lift;
      pz = d.z + Math.cos(d.nAng) * lift;
    }
    tmpMat.compose(tmpVec2.set(px, py, pz), tmpQuat, tmpScale.set(s * d.aspect, 1, s));
    const target = d.oil ? this.oilMesh : this.decalMesh;
    target.setMatrixAt(i, tmpMat);
    changed(target.instanceMatrix, i);
  }

  /** blood/oil plastered onto a wall face (1=west 2=east 3=north 4=south) */
  wallSplat(
    x: number,
    y: number,
    z: number,
    wall: number,
    rand: () => number,
    count = 2,
    sizeMult = 1,
    oil = false,
  ) {
    for (let n = 0; n < count; n++) {
      const i = this.decalCursor;
      this.decalCursor = (this.decalCursor + 1) % MAX_DECALS;
      this.decalLimit = Math.max(this.decalLimit, i + 1);
      const d = this.decals[i];
      d.active = true;
      d.oil = oil;
      d.wall = wall;
      d.x = x;
      d.z = z;
      d.y = Math.max(0.25, y + (rand() - 0.5) * 0.8);
      if (wall <= 2) d.z = z + (rand() - 0.5) * 1.2;
      else d.x = x + (rand() - 0.5) * 1.2;
      d.rotY = oil ? rand() * Math.PI * 2 : (WALL_DOWN[wall] ?? 0) + (rand() - 0.5) * 0.12;
      d.scale = 0.15;
      d.targetScale = (0.6 + rand() * 1.0) * sizeMult;
      d.aspect = 1;
      if (oil) tmpColor.setHSL(0.6, 0.12, 0.03 + rand() * 0.02);
      else tmpColor.setHSL(0.003, 0.975, 0.14 + rand() * 0.07);
      this.paint(i, Stain.Wall);
    }
  }

  /** Blood splashes out immediately. Oil keeps spreading for ~2 seconds. */
  splat(
    x: number,
    z: number,
    rand: () => number,
    count = 3,
    sizeMult = 1,
    oil = false,
    dir?: { x: number; z: number },
  ) {
    const heading = dir && !oil ? Math.atan2(dir.z, dir.x) : undefined;
    for (let n = 0; n < count; n++) {
      const i = this.decalCursor;
      this.decalCursor = (this.decalCursor + 1) % MAX_DECALS;
      this.decalLimit = Math.max(this.decalLimit, i + 1);
      const d = this.decals[i];
      d.active = true;
      d.oil = oil;
      d.wall = 0;
      d.y = 0;
      if (heading !== undefined) {
        const a = heading + (rand() - 0.5) * 0.62;
        const distance = (0.53 + rand() * 1.26) * sizeMult;
        d.x = x + Math.cos(a) * distance;
        d.z = z + Math.sin(a) * distance;
        d.rotY = -a + (rand() - 0.5) * 0.16;
        d.aspect = 1.72;
      } else {
        d.x = x + (rand() - 0.5) * 1.2 * sizeMult;
        d.z = z + (rand() - 0.5) * 1.2 * sizeMult;
        d.rotY = rand() * Math.PI * 2;
        d.aspect = 1;
      }
      d.scale = 0.15;
      d.targetScale = (0.7 + rand() * 1.2) * sizeMult;
      if (oil)
        tmpColor.setHSL(0.6, 0.12, 0.03 + rand() * 0.02); // near-black machine oil
      else {
        d.targetScale *= 1.16;
        tmpColor.setHSL(0.003, 0.98, 0.115 + rand() * 0.085);
      }
      this.paint(i, heading === undefined || n % 2 ? Stain.Splash : Stain.Streak);
    }
  }

  /** one big pool that keeps widening — what's left where something died */
  pool(x: number, z: number, sizeMult = 1, oil = false) {
    const i = this.decalCursor;
    this.decalCursor = (this.decalCursor + 1) % MAX_DECALS;
    this.decalLimit = Math.max(this.decalLimit, i + 1);
    const d = this.decals[i];
    d.active = true;
    d.oil = oil;
    d.wall = 0;
    d.y = 0;
    d.x = x;
    d.z = z;
    d.rotY = this.rand() * Math.PI * 2;
    d.scale = 0.25;
    d.targetScale = (1.9 + this.rand() * 1.0) * sizeMult;
    d.aspect = 1;
    if (oil) tmpColor.setHSL(0.6, 0.15, 0.025 + this.rand() * 0.015);
    else {
      d.targetScale *= 1.27;
      tmpColor.setHSL(0.002, 0.975, 0.075 + this.rand() * 0.045);
    }
    this.paint(i, Stain.Pool);
  }

  /** directional spray — a fan of elongated streaks along the kill vector */
  spray(x: number, z: number, dirX: number, dirZ: number, count = 5, sizeMult = 1, oil = false) {
    const baseAng = Math.atan2(dirX, dirZ);
    for (let n = 0; n < count; n++) {
      const i = this.decalCursor;
      this.decalCursor = (this.decalCursor + 1) % MAX_DECALS;
      this.decalLimit = Math.max(this.decalLimit, i + 1);
      const d = this.decals[i];
      const dist = (0.5 + n * 0.45 + this.rand() * 0.4) * sizeMult;
      const ang = baseAng + (this.rand() - 0.5) * 0.7;
      d.active = true;
      d.oil = oil;
      d.wall = 0;
      d.y = 0;
      d.x = x + Math.sin(ang) * dist;
      d.z = z + Math.cos(ang) * dist;
      d.rotY = ang + (oil ? 1 : -1) * Math.PI / 2;
      d.scale = 0.1;
      d.targetScale = (0.55 - n * 0.05 + this.rand() * 0.25) * sizeMult;
      d.aspect = oil ? 1.9 : 2.6;
      if (oil) tmpColor.setHSL(0.6, 0.12, 0.025 + this.rand() * 0.015);
      else {
        d.targetScale *= 1.35;
        tmpColor.setHSL(0.003, 0.98, 0.135 + this.rand() * 0.065);
      }
      this.paint(i, Stain.Streak);
    }
  }

  /**
   * a flame touched spilled oil: the WHOLE contiguous slick catches — flood
   * fill through overlapping oil decals from the ignition point. Each ignited
   * decal chars on the spot (matte, near-black, no longer oil) and its
   * position/size is returned so the game can lay fire over it.
   */
  igniteOilNear(
    x: number,
    z: number,
    r: number,
    dx = 0,
    dz = 0,
    out: { x: number; z: number; r: number }[] = [],
  ) {
    out.length = 0;
    // The shot stops at its first contact. The results double as the queue
    // for subsequent circular ignitions with no extra per-shot allocation.
    for (let j = -1; j < out.length && this.floorOil.size; j++) {
      if (j >= 0) {
        ({ x, z, r } = out[j]);
        dx = dz = 0;
      }
      for (const i of this.floorOil) {
        const d = this.decals[i];
        const dr = d.targetScale * 0.7;
        if (sweep(x, z, dx, dz, d.x, d.z, r + dr) === Infinity) continue;
        d.oil = false; // burnt oil is spent: charred and matte
        tmpColor.setHSL(0.07, 0.25, 0.03);
        this.paint(i, Stain.Char); // also removes this entry from floorOil
        out.push({ x: d.x, z: d.z, r: dr });
      }
    }
    return out;
  }

  /** scorch mark (Deadhand, Pyre) */
  scorch(x: number, z: number, rand: () => number, sizeMult = 1) {
    const i = this.decalCursor;
    this.decalCursor = (this.decalCursor + 1) % MAX_DECALS;
    this.decalLimit = Math.max(this.decalLimit, i + 1);
    const d = this.decals[i];
    d.active = true;
    d.oil = false; // char is bone-dry
    d.wall = 0;
    d.y = 0;
    d.aspect = 1;
    d.x = x;
    d.z = z;
    d.rotY = rand() * Math.PI * 2;
    d.scale = 0.3;
    d.targetScale = (0.9 + rand() * 0.8) * sizeMult;
    tmpColor.setHSL(0.08, 0.2, 0.02 + rand() * 0.02);
    this.paint(i, Stain.Char);
  }

  /**
   * gib burst — meat and bone under impulse.
   * kind: 'meat' (red), 'ash' (vaporized), 'bone', 'brass' (casings), 'metal' (machine parts)
   */
  burst(
    pos: THREE.Vector3,
    rand: () => number,
    count: number,
    power = 1,
    kind: 'meat' | 'ash' | 'bone' | 'brass' | 'metal' = 'meat',
    dir?: { x: number; z: number },
  ) {
    if (kind === 'meat') {
      this.blood.jet(pos, Math.min(115, count * 4), Math.min(1.48, 0.48 + power * 0.66), dir);
    }
    const heading = dir && (kind === 'meat' || kind === 'bone') ? Math.atan2(dir.z, dir.x) : undefined;
    for (let n = 0; n < count; n++) {
      const full = this.gibMesh.count === MAX_GIBS;
      const i = full ? this.gibCursor : this.gibMesh.count++;
      if (full) this.gibCursor = (i + 1) % MAX_GIBS;
      const g = this.gibs[i];
      g.active = true;
      g.settled = false;
      g.pos.set(
        pos.x + (rand() - 0.5) * 0.3,
        Math.max(0.3, pos.y) + rand() * 0.4,
        pos.z + (rand() - 0.5) * 0.3,
      );
      const a = heading === undefined ? rand() * Math.PI * 2 : heading + (rand() - 0.5) * 0.76;
      const sp = ((heading === undefined ? 2 : 3.5) + rand() * 4.5) * power;
      const up = heading === undefined ? (3 + rand() * 5) * power : (0.12 + rand() * 0.39) * sp;
      g.vel.set(Math.cos(a) * sp, up, Math.sin(a) * sp);
      if (dir && heading === undefined) {
        // carried by the momentum of the killing blow
        g.vel.x += dir.x * 4.5 * power;
        g.vel.z += dir.z * 4.5 * power;
      }
      g.rot.set(rand() * 3, rand() * 3, rand() * 3);
      g.angVel.set((rand() - 0.5) * 18, (rand() - 0.5) * 18, (rand() - 0.5) * 18);
      g.scale = kind === 'brass' ? 0.42 + rand() * 0.2 : 0.5 + rand() * 0.95;
      g.maxLife = kind === 'brass' ? 2.5 + rand() : 5.5 + rand() * 4;
      g.life = g.maxLife;
      g.meat = kind === 'meat';
      g.bounced = false;
      if (kind === 'meat') tmpColor.setHSL(0.008, 0.88, 0.19 + rand() * 0.12, THREE.SRGBColorSpace);
      else if (kind === 'ash') tmpColor.setHSL(0.08, 0.05, 0.06 + rand() * 0.05);
      else if (kind === 'brass') tmpColor.setHSL(0.11, 0.65, 0.42 + rand() * 0.12);
      else if (kind === 'metal') tmpColor.setHSL(0.58, 0.06, 0.22 + rand() * 0.18);
      else tmpColor.setHSL(0.082, 0.23, 0.37 + rand() * 0.24, THREE.SRGBColorSpace);
      this.gibMesh.setColorAt(i, tmpColor);
      changed(this.gibMesh.instanceColor!, i);
    }
  }

  /** room transition: the next arena is clean (until it isn't) */
  clear() {
    this.floorOil.clear();
    for (let i = 0; i < this.gibMesh.count; i++) this.gibs[i].active = false;
    for (let i = 0; i < this.decalLimit; i++) this.decals[i].active = false;
    this.decalLimit = this.decalCursor = this.gibCursor = 0;
    this.oilMesh.count = this.decalMesh.count = this.gibMesh.count = 0;
    this.blood.clear();
    this.physics.clear();
  }

  update(dt: number) {
    this.blood.update(dt);
    for (let i = 0; i < this.gibMesh.count; i++) {
      const g = this.gibs[i];
      if (!g.active) continue;
      g.life -= dt;
      if (g.life <= 0) {
        g.active = false;
        // Move the last live piece into this hole and tick it once.
        const last = --this.gibMesh.count;
        if (last !== i) {
          this.gibs[i] = this.gibs[last];
          this.gibs[last] = g;
          this.gibMesh.getColorAt(last, tmpColor);
          this.gibMesh.setColorAt(i, tmpColor);
          changed(this.gibMesh.instanceColor!, i);
          this.writeGib(i);
          i--;
        }
        continue;
      }
      if (!g.settled) {
        g.vel.y -= 22 * dt;
        g.pos.addScaledVector(g.vel, dt);
        g.rot.x += g.angVel.x * dt;
        g.rot.y += g.angVel.y * dt;
        g.rot.z += g.angVel.z * dt;
        if (g.pos.y <= 0.07) {
          g.pos.y = 0.07;
          g.vel.y *= -0.35;
          g.vel.x *= 0.55;
          g.vel.z *= 0.55;
          g.angVel.multiplyScalar(0.5);
          // meat marks where it lands
          if (g.meat && !g.bounced && this.rand() < 0.6) {
            this.splat(g.pos.x, g.pos.z, this.rand, 1, 0.45 * g.scale);
          }
          g.bounced = true;
          if (Math.abs(g.vel.y) < 0.8) {
            g.settled = true;
            g.vel.set(0, 0, 0);
          }
        }
        this.writeGib(i);
      } else if (g.life < 0.6) {
        // sink away
        g.pos.y = 0.07 - (0.6 - g.life) * 0.15;
        this.writeGib(i);
      }
    }

    for (let i = 0; i < this.decalLimit; i++) {
      const d = this.decals[i];
      if (!d.active || d.scale >= d.targetScale) continue;
      d.scale = Math.min(d.targetScale, d.scale + dt * d.targetScale * 0.55);
      this.writeDecal(i);
    }

    this.physics.update(dt);
  }
}
