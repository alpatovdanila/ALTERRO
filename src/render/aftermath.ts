import * as T from 'three';
import { Rng } from '../core/rng';
import { fallenCrew } from './grafted';
import type { Collider } from './zones';
import { model } from './forge';
import { group } from './kit';
import { getTexLib } from './textures';

// Reserve the floor taken up by loose scenery separately from combat cover.
// A collapsed suit should deflect neither projectiles nor movement.
export function reservations(room: T.Group): Collider[] {
  return (room.userData.reservations ??= []);
}
export function fits(blocks: Collider[], x: number, z: number, r: number) {
  return (
    Math.abs(x) + r < 11.85 &&
    Math.abs(z) + r < 14.92 &&
    !(Math.abs(x) < 1.86 + r && (z < -10.9 - r || z > 9.6 - r)) &&
    blocks.every((o) => Math.hypot(o.x - x, o.z - z) > o.r + r)
  );
}

const stains = new Map<number, T.MeshStandardMaterial>();
const print = new T.PlaneGeometry(1, 1);
function blot(color: number) {
  let mat = stains.get(color);
  if (mat) return mat;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const ctx = cv.getContext('2d')!;
  const rng = new Rng(color);
  const drop = (x: number, y: number, r: number) => {
    const fade = ctx.createRadialGradient(x, y, 0, x, y, r);
    fade.addColorStop(0, '#fff');
    fade.addColorStop(0.71, '#ffffffcd');
    fade.addColorStop(1, '#ffffff00');
    ctx.fillStyle = fade;
    ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  };
  drop(128, 128, 44);
  for (let i = 0; i < 31; i++) drop(rng.range(54, 201), rng.range(92, 162), rng.range(11, 28));
  for (let i = 0; i < 136; i++) {
    const a = rng.next() * Math.PI * 2;
    const d = rng.range(28, 114);
    const r = d < 63 ? rng.range(5, 23) : rng.range(0.77, 5);
    drop(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, r);
  }
  mat = new T.MeshStandardMaterial({
    map: new T.CanvasTexture(cv),
    color: color === 0x5b0d0e ? 0x40090c : color === 0x5686a3 ? 0x324952 : color,
    transparent: true,
    depthWrite: false,
    normalMap: getTexLib().grit.normalMap,
    normalScale: new T.Vector2(0.29, 0.29),
    roughness: color === 0x5686a3 ? 0.17 : 0.31,
    metalness: 0.12,
    opacity: color === 0x5b0d0e ? 0.86 : color === 0x5686a3 ? 0.22 : 0.46,
  });
  stains.set(color, mat);
  return mat;
}

export function spill(g: T.Group, x: number, z: number, w: number, d: number, angle = 0, color = 0x5b0d0e) {
  const m = new T.Mesh(print, blot(color));
  m.rotation.set(-Math.PI / 2, angle, 0, 'YXZ');
  m.position.set(x, 0.023, z);
  m.scale.set(w, d, 1);
  m.receiveShadow = true;
  m.layers.set(1);
  g.add(m);
}

export function corpse(
  g: T.Group,
  rng: Rng,
  x: number,
  z: number,
  armored: boolean,
  angle = rng.range(-3, 3),
) {
  const site = group(g, x, 0, z);
  site.rotation.y = angle;
  const crew = fallenCrew(armored ? 0 : rng.int(1, 2));
  site.add(crew);
  spill(site, 0.12, 0, 2.4, 1.56, 0.21);
  if (armored) spill(site, -0.84, 0.13, 2.48, 0.43, -0.22);
  reservations(g).push({ x, z, r: 0.92 });
}

export function prop(g: T.Group, id: string, x: number, y: number, z: number, yaw = 0) {
  const m = model(id);
  m.position.set(x, y, z);
  m.rotation.y = yaw;
  g.add(m);
  return m;
}

// Chain of short collision spans keeps long tables and rails solid through
// their middles, including when a whole assembly has slipped out of square.
export function barrier(
  colliders: Collider[],
  x: number,
  z: number,
  angle: number,
  length: number,
  r: number,
) {
  const count = Math.max(1, Math.ceil((length - 2 * r) / (r * 1.35)));
  for (let i = 0; i <= count; i++) {
    const t = (i / count - 0.5) * (length - 2 * r);
    colliders.push({ x: x + t * Math.cos(angle), z: z - t * Math.sin(angle), r });
  }
}
