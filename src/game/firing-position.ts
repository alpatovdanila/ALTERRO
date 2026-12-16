import type { Game } from './game';
import type { EnemyDef } from '../data/enemies';
import { losClear } from './flowfield';
import { HALF_D, HALF_W } from './arena';

// A rooted enemy cannot walk around cover. Search the firing lanes around
// the marine at wave time, including props that would absorb its first shot.
export function firingPosition(g: Game, def: EnemyDef) {
  const { playerPos: p, enemies, obstacles, destructibles, reservations, rng } = g;
  const clearance = def.radius + 0.25;
  const props = destructibles.map(({ pos, r }) => ({ x: pos.x, z: pos.z, r }));
  const crossfire =
    g.room === 6 && def.behavior === 'turret' ? enemies.find((e) => e.def === def) : undefined;
  const start = rng.range(0, 2 * Math.PI);
  // A golden-angle sweep tests both flanks before revisiting a blocked sector.
  for (let i = 0; i < 128; i++) {
    const angle = start + i * 2.39996323;
    const distance = rng.range(6.1, 12);
    const x = p.x + Math.cos(angle) * distance;
    const z = p.z + Math.sin(angle) * distance;
    if (Math.abs(x) > HALF_W - 1.6 || Math.abs(z) > HALF_D - 1.6) continue;
    if (Math.abs(x) < 2.5 && Math.abs(z) > 10) continue;
    if (crossfire && i < 72 && (x - p.x) * (crossfire.pos.x - p.x) >= 0) continue;
    if (def.behavior === 'artillery' && z > p.z - 3.5) continue;
    if (g.belts.some((b) => b.overlaps(x, z, clearance))) continue;
    if (obstacles.some((o) => Math.hypot(x - o.x, z - o.z) < o.r + clearance)) continue;
    if (reservations.some((o) => Math.hypot(x - o.x, z - o.z) < o.r + clearance)) continue;
    if (props.some((o) => Math.hypot(x - o.x, z - o.z) < o.r + clearance)) continue;
    if (enemies.some((e) => Math.hypot(x - e.pos.x, z - e.pos.z) < Math.max(1.4, e.radius + clearance)))
      continue;
    // Prefer a broad lane so one sidestep doesn't hide every nest again.
    if (!losClear(x, z, p.x, p.z, obstacles, i < 64 ? 0.52 : 0.28)) continue;
    if (!losClear(x, z, p.x, p.z, props, 0.18)) continue;
    return { x, z };
  }
  return null;
}
