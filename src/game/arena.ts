import { Vector3, MathUtils } from 'three';
import type { Collider } from '../render/zones';
import type { Enemy } from './game';

export const HALF_W = 12;
export const HALF_D = 15;
export const FINAL_ROOM = 15;

// Swept point vs circle in the combat plane. Return the first time of
// contact in [0,1] or Infinity. Also handles overlap at the segment start.
export function sweep(x: number, z: number, dx: number, dz: number, cx: number, cz: number, r: number) {
  const mx = x - cx,
    mz = z - cz;
  const c = mx * mx + mz * mz - r * r;
  if (c <= 0) return 0;
  const b = mx * dx + mz * dz,
    a = dx * dx + dz * dz;
  if (b >= 0 || a === 0) return Infinity;
  const disc = b * b - a * c;
  if (disc < 0) return Infinity;
  const t = (-b - Math.sqrt(disc)) / a;
  return t <= 1 ? t : Infinity;
}

export function constrain(pos: Vector3, radius: number, obstacles: Collider[], margin = radius) {
  // A second pass resolves a slide along adjoining pieces of cover.
  for (let pass = 0; pass < 2; pass++) {
    let hit = false;
    for (const o of obstacles) {
      const dx = pos.x - o.x,
        dz = pos.z - o.z;
      const sum = radius + o.r;
      const sq = dx * dx + dz * dz;
      if (sq >= sum * sum) continue;
      const inv = sq > 1e-10 ? sum / Math.sqrt(sq) : 0;
      pos.x = o.x + (inv ? dx * inv : sum);
      pos.z = o.z + dz * inv;
      hit = true;
    }
    pos.x = MathUtils.clamp(pos.x, -HALF_W + margin, HALF_W - margin);
    pos.z = MathUtils.clamp(pos.z, -HALF_D + margin, HALF_D - margin);
    if (!hit) break;
  }
}

function inverseMass(e: Enemy) {
  if (e.def.speed === 0 || (e.def.behavior === 'shocker' && e.state === 'windup')) return 0;
  return 1 / Math.max(0.45, e.def.scale);
}

export function separate(agents: Enemy[]) {
  for (let i = 0; i < agents.length; i++) {
    const a = agents[i];
    for (let j = i + 1; j < agents.length; j++) {
      const b = agents[j];
      let dx = b.pos.x - a.pos.x,
        dz = b.pos.z - a.pos.z;
      const reach = a.radius + b.radius,
        sq = dx * dx + dz * dz;
      if (sq >= reach * reach) continue;
      const ia = inverseMass(a),
        ib = inverseMass(b);
      if (ia + ib === 0) continue;
      const dist = Math.sqrt(sq);
      dx = dist ? dx / dist : 1;
      dz = dist ? dz / dist : 0;
      const shift = (reach - dist) / (ia + ib);
      a.pos.x -= dx * shift * ia;
      a.pos.z -= dz * shift * ia;
      b.pos.x += dx * shift * ib;
      b.pos.z += dz * shift * ib;
      // Transfer only impact velocity, leaving deliberate steering intact.
      const relative = (b.kb.x - a.kb.x) * dx + (b.kb.z - a.kb.z) * dz;
      if (relative >= 0) continue;
      const impulse = (-relative * 0.68) / (ia + ib);
      a.kb.x -= dx * impulse * ia;
      a.kb.z -= dz * impulse * ia;
      b.kb.x += dx * impulse * ib;
      b.kb.z += dz * impulse * ib;
    }
  }
}
