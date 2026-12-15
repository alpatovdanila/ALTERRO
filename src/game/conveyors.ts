import type { Vector3 } from 'three';
import type { Enemy } from './entities';

type Point = { x: number; z: number };
type Stop = Point & { s: number };
type Drive = 'loop' | 'shuttle' | 'express';

// Distances along the same centreline drive the transport, the moving tread
// and the marine's targeting. The path is sampled only when a room is built.
export class Belt {
  readonly stops: Stop[] = [];
  readonly length: number;
  readonly width: number;
  time = 0;
  travel = 0;
  delta = 0;
  readonly scroll = { value: 0 };
  readonly direction = { value: 1 };

  constructor(
    readonly drive: Drive,
    path: number[][],
    readonly speed: number,
    readonly mounts: number[] = [],
  ) {
    let length = 0;
    for (const [x, z] of path) {
      const prev = this.stops[this.stops.length - 1];
      if (prev) length += Math.hypot(x - prev.x, z - prev.z);
      this.stops.push({ x, z, s: length });
    }
    this.length = length;
    this.width = drive === 'express' ? 1.86 : 1.62;
  }

  private offset(t: number) {
    if (this.drive !== 'shuttle') return this.speed * t;
    // Keep the entire turret on the track. Ease into each turnaround.
    const span = this.length - 2;
    return span * (0.5 - 0.5 * Math.cos((2 * this.speed * t) / span));
  }

  reset() {
    this.time = this.travel = this.delta = this.scroll.value = 0;
    this.direction.value = 1;
  }

  step(dt: number) {
    this.time += dt;
    const next = this.offset(this.time);
    this.delta = next - this.travel;
    this.travel = next;
    this.direction.value = this.delta < 0 ? -1 : 1;
  }

  // Draw at the same instant as the interpolated riders, including on pause.
  draw(delay: number) {
    this.scroll.value = this.offset(Math.max(0, this.time - delay));
  }

  sample(start: number, out: Point, ahead = 0) {
    let s = start + (ahead ? this.offset(this.time + ahead) : this.travel);
    if (this.drive === 'loop') s = ((s % this.length) + this.length) % this.length;
    else s = Math.min(this.length, Math.max(0, s));
    const stops = this.stops;
    for (let i = 1; i < stops.length; i++) {
      const b = stops[i];
      if (b.s < s) continue;
      const a = stops[i - 1];
      const u = (s - a.s) / (b.s - a.s);
      out.x = a.x + (b.x - a.x) * u;
      out.z = a.z + (b.z - a.z) * u;
      return;
    }
  }

  // Closest point on the strip. Only the moving deck carries the marine,
  // while clearance for placed props also includes the two fixed rails.
  private nearest(x: number, z: number, radius: number) {
    let best = radius * radius,
      hit = -1;
    for (let i = 1; i < this.stops.length; i++) {
      const a = this.stops[i - 1],
        b = this.stops[i];
      const dx = b.x - a.x,
        dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (b.s - a.s) ** 2));
      const d = (x - a.x - t * dx) ** 2 + (z - a.z - t * dz) ** 2;
      if (d < best) {
        hit = a.s + (b.s - a.s) * t;
        best = d;
      }
    }
    return hit;
  }

  overlaps(x: number, z: number, r: number) {
    return this.nearest(x, z, this.width / 2 + r) >= 0;
  }

  carry(pos: Vector3, velocity: Vector3, dt: number) {
    const s = this.nearest(pos.x, pos.z, this.width / 2 - 0.14);
    if (s < 0 || !this.delta) return;
    if (this.drive !== 'loop' && (s < 1e-5 || this.length - s < 1e-5)) return;
    // Use the path displacement instead of snapping feet to the centre.
    this.sample(s - this.travel, from);
    const end = this.drive === 'loop' ? s + this.delta : Math.min(this.length, Math.max(0, s + this.delta));
    this.sample(end - this.travel, to);
    let dx = to.x - from.x,
      dz = to.z - from.z;
    // Deliberately walking against the express belt acts as a brake.
    if (this.drive === 'express') {
      const against = -(velocity.x * dx + velocity.z * dz) / (dt * this.speed);
      const drive = Math.max(0.25, 1 - Math.max(0, against) * 0.15);
      dx *= drive;
      dz *= drive;
    }
    pos.x += dx;
    pos.z += dz;
  }
}

const from = { x: 0, z: 0 },
  to = { x: 0, z: 0 };
export interface Mount {
  belt: Belt;
  start: number;
}

export function aimAtRider(enemy: Enemy, origin: Vector3, speed: number, out: Vector3) {
  out.copy(enemy.pos);
  const mount = enemy.mount;
  if (!mount) return out;
  // Refine flight time against the actual future path, even on a bend.
  for (let i = 0; i < 3; i++) mount.belt.sample(mount.start, out, origin.distanceTo(out) / speed);
  return out;
}

function circuit() {
  const x = 9.55,
    aft = 10.36,
    fore = -12.98,
    r = 2.12;
  const path = [[0, aft]];
  for (const [cx, cz, quarter] of [
    [x - r, aft - r, 1],
    [x - r, fore + r, 0],
    [r - x, fore + r, -1],
    [r - x, aft - r, -2],
  ]) {
    for (let i = 0; i <= 12; i++) {
      const angle = ((quarter - i / 12) * Math.PI) / 2;
      path.push([cx + r * Math.cos(angle), cz + r * Math.sin(angle)]);
    }
  }
  path.push([0, aft]);
  return new Belt('loop', path, 2.1, [-11.55, 7.65, -7.65, 11.55]);
}

export function machineryBelts(deep: boolean) {
  if (!deep) return [circuit()];
  const shuttle = (x: number, end: number, speed: number) =>
    new Belt(
      'shuttle',
      [
        [x, 9.42],
        [x, end],
      ],
      speed,
      [1],
    );
  return [shuttle(-9.65, -9.24, 2.72), shuttle(9.65, -8.33, 3.06)];
}
