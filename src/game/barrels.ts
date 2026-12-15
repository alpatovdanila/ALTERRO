import type { Vector3 } from 'three';
import type { Game } from './game';
import { HALF_D, HALF_W } from './arena';

// Transfer only the inward component of a step. At 60 Hz a drum travels
// at most 8 cm per tick. Its solid collider stays live through the slide.
export function pushBarrels(g: Game, velocity: Vector3, dt: number) {
  let moved = false;
  for (const { slide, collider: body, pos, mesh } of g.destructibles) {
    if (!slide || !body) continue; // bolted fuel racks
    const dx = body.x - g.playerPos.x;
    const dz = body.z - g.playerPos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < body.r + 0.55 && dist > 0.001) {
      const along = (dx * velocity.x + dz * velocity.z) / dist;
      if (along > 0) {
        const push = Math.min(4.8, along * 0.8) / dist;
        slide.set(dx * push, 0, dz * push);
      }
    }
    if (slide.lengthSq() < 0.0025) continue;
    const x = Math.max(body.r - HALF_W, Math.min(HALF_W - body.r, body.x + slide.x * dt));
    const z = Math.max(body.r - HALF_D, Math.min(HALF_D - body.r, body.z + slide.z * dt));
    if (
      g.belts.some((b) => b.overlaps(x, z, body.r)) ||
      g.obstacles.some((o) => o !== body && (x - o.x) ** 2 + (z - o.z) ** 2 < (body.r + o.r) ** 2) ||
      g.enemies.some((e) => (x - e.pos.x) ** 2 + (z - e.pos.z) ** 2 < (body.r + e.radius) ** 2)
    ) {
      slide.setScalar(0);
      continue;
    }
    if (x === body.x) slide.x = 0;
    if (z === body.z) slide.z = 0;
    slide.multiplyScalar(Math.exp(-8 * dt));
    if (x === body.x && z === body.z) continue;
    mesh.position.x = pos.x = body.x = x;
    mesh.position.z = pos.z = body.z = z;
    g.gore.physics.moveCover(body);
    moved = true;
  }
  return moved;
}
