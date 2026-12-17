import * as T from 'three';
import { Rng } from '../core/rng';
import type { RoomBuild, Collider } from './zones';
import { ribbing } from './textures';
import { casting } from './forge';
import { group, metal, panel, part, spindle } from './kit';
import { salvage } from './salvage';
import { fits, reservations, spill } from './aftermath';

// One indexed draw for all the torn, ribbed service lines in a room.
// Transport the section along the curve to keep a consistent winding on
// vertical drops and the tight bends next to the wall.
class Loom {
  private coords: number[] = [];
  private uv: number[] = [];
  private tint: number[] = [];
  private faces: number[] = [];
  cable(path: T.Vector3Tuple[], r: number, color: number) {
    const curve = new T.CatmullRomCurve3(path.map(([x, y, z]) => new T.Vector3(x, y, z)));
    const length=curve.getLength();
    const n = Math.max(path.length * 2, Math.ceil(length * 6));
    const frames = curve.computeFrenetFrames(n, false);
    const c = new T.Color(color);
    const rings = 6;
    const pos = new T.Vector3();
    for (let i = 0; i <= n; i++) {
      const origin = curve.getPointAt(i / n);
      const clamp = length>.5 && (i === 1 || i === n - 1);
      const radius = r * (clamp ? 1.26 : 1);
      const start = this.coords.length / 3;
      for (let j = 0; j < rings; j++) {
        const a = (j * Math.PI * 2) / rings;
        pos
          .copy(origin)
          .addScaledVector(frames.normals[i], radius * Math.cos(a))
          .addScaledVector(frames.binormals[i], radius * Math.sin(a));
        this.coords.push(pos.x, Math.max(0.002, pos.y), pos.z);
        this.uv.push(.5, length * 12.5 * i / n);
        if (clamp) this.tint.push(0.26, 0.17, 0.085);
        else this.tint.push(c.r, c.g, c.b);
        if (i === 0) continue;
        const u = start + j,
          v = start + ((j + 1) % rings);
        this.faces.push(u - rings, v - rings, v, u - rings, v, u);
      }
    }
  }
  finish(root: T.Group) {
    if (!this.faces.length) return;
    const geo = new T.BufferGeometry();
    geo.name='Cable loom';
    geo.setIndex(this.faces);
    geo.setAttribute('uv', new T.Float32BufferAttribute(this.uv,2));
    geo.setAttribute('position', new T.Float32BufferAttribute(this.coords, 3));
    geo.setAttribute('color', new T.Float32BufferAttribute(this.tint, 3));
    geo.computeVertexNormals();
    part(root, geo, rubber, 0, 0, 0);
  }
}
const rubber = new T.MeshStandardMaterial({ map: ribbing(.46), vertexColors: true, metalness: 0.23, roughness: 0.48 });

function lines(
  scene: T.Group,
  root: T.Group,
  kit: T.Group,
  rng: Rng,
  room: number,
  blocks: Collider[],
  build: RoomBuild,
) {
  const loom = new Loom();
  const breach = (side: number, y: number, z: number) => {
    salvage(root, 'ServiceBreach', side * 11.91, y, z, (-side * Math.PI) / 2);
    // A cut lead hangs clear of the intact run to the deck socket.
    const tip: T.Vector3Tuple = [side * 11.34, y - 0.42, z - side * 0.14];
    loom.cable(
      [[side * 11.82, y + 0.14, z], [side * 11.57, y - 0.25, z + side * 0.06], tip],
      0.043,
      0x321f1b,
    );
    const pos = new T.Vector3(...tip).add(new T.Vector3(-side * 0.085, -0.05, -side * 0.074));
    loom.cable([tip, pos.toArray()], 0.021, 0xe9a160);
    build.vents.push({ pos, kind: 'arc', rate: 0.53 + 0.11 * Math.sin(z * side) });
  };
  for (const s of [-1, 1]) {
    let remaining = room > 8 ? 2 : 1;
    const bays = [-10.5, -7.5, -4.5, -1.5, 1.5, 4.5, 7.5, 10.5];
    const start = rng.int(0, bays.length - 1);
    for (const z of [...bays.slice(start), ...bays.slice(0, start)]) {
      if (!remaining) break;
      // randomise the first damaged bay without changing the combat seed
      if (room === 3 && s === -1 && z < 0 && z > -6) continue;
      if (rng.next() < 0.56) continue;
      if (blocks.some((o) => Math.hypot(s * 11.87 - o.x, z - o.z) < o.r + 0.96)) continue;
      if (room === 15) {
        // Keep all drops clear of the molten runners.
        if (Math.abs(z) < 3) breach(s, 1.16, z);
        continue;
      }
      const bend = rng.pick([-1, 1]);
      const run = rng.range(1.48, 3.39);
      const endX = s * rng.range(9.08, 10.52);
      const endZ = z + bend * run;
      if (!fits(blocks, endX, endZ, 0.61)) continue;
      const line: T.Vector3Tuple[] = [
        [s * 11.81, 0.68, z],
        [s * 11.6, 0.37, z + 0.12 * bend],
        [s * 11.32, 0.116, z + 0.13 * bend],
        [s * 10.86, 0.078, z + 0.29 * bend],
        [s * 10.64, 0.077, z + bend * run * 0.53],
        [endX + s * 0.25, 0.074, endZ - bend * 0.38],
        [endX, 0.077, endZ],
      ];
      if (line.some(([x, , p]) => blocks.some((o) => Math.hypot(o.x - x, o.z - p) < o.r + 0.49))) continue;
      breach(s, 1.25, z);
      remaining--;
      loom.cable(line, 0.067, 0x242833);
      if (bend < 0 || room > 8)
        loom.cable(
          line.map(([x, y, p]) => [x - s * 0.096, y, p - bend * 0.134]),
          0.038,
          0x925332,
        );
      // A low conduit socket. Only the footprint is excluded from loose
      // clutter, so walking, shots and pathfinding stay on the original mesh.
      spindle(kit, 0x202126, endX, 0.061, endZ, 0.249, 0.12);
      spindle(kit, 0x826440, endX, 0.117, endZ, 0.201, 0.045);
      spindle(kit, 0x212327, endX, 0.141, endZ, 0.139, 0.032);
      const area = { x: endX, z: endZ, r: 0.28 };
      reservations(scene).push(area);
      blocks.push(area);
      for (const [x, , p] of line.slice(3, -1)) {
        const area = { x, z: p, r: 0.17 };
        reservations(scene).push(area);
        blocks.push(area);
      }
    }
  }
  loom.finish(root);
}

// Sweep fragments into pockets below the failed wall fittings and around
// damaged machinery. Use their own random stream. The centre stays clear.
export function damage(scene: T.Group, root: T.Group, kit: T.Group, build: RoomBuild, room: number) {
  const rng = new Rng(734119 * room);
  const blocks = [...build.colliders, ...reservations(scene), ...(build.explosives ?? [])];
  blocks.push(...(build.floorCups ?? []).map(({ x, z }) => ({ x, z, r: 0.22 })));
  if (room > 2 && !(room >= 9 && room <= 11)) lines(scene, root, kit, rng, room, blocks, build);
  const shard = casting('Sliver');
  const scree = casting('Scree');
  const palette = [metal(0x302d2a, 0.76, 0.19), metal(0x646363, 0.64, 0.34), metal(0x644438, 0.67, 0.53)];
  const occupied: Collider[] = [];
  const maxX = room === 15 ? 10.37 : 11.61;
  const cluster = (x: number, z: number, radius: number, count: number) => {
    // Soil and fallen leaves dominate the conservatory. Save the scattered
    // metal for a few larger chips near the broken equipment.
    if (room === 8) count = Math.ceil(count * 0.26);
    for (let i = 0; i < count; i++) {
      const a = rng.range(-Math.PI, Math.PI),
        d = radius * rng.next() ** 1.25;
      const u = x + Math.sin(a) * d,
        v = z + Math.cos(a) * d * 0.71;
      const size = rng.range(0.038, 0.24) * (1 - (0.37 * d) / radius);
      const r = size * 0.52;
      if (Math.abs(u) + r > maxX || Math.abs(v) + r > 14.1 || (Math.abs(u) < 2 && Math.abs(v) > 10)) continue;
      if (build.belts?.some((b) => b.overlaps(u, v, r))) continue;
      if (blocks.some((o) => (o.x - u) ** 2 + (o.z - v) ** 2 < (o.r + r) ** 2)) continue;
      if (occupied.some((o) => (o.x - u) ** 2 + (o.z - v) ** 2 < (o.r + r) ** 2)) continue;
      if (
        room !== 15 &&
        Math.abs(u) < 10.45 &&
        v < 8 &&
        !build.colliders.some((o) => (o.x - u) ** 2 + (o.z - v) ** 2 < (o.r + 0.64) ** 2)
      )
        continue;
      const chip = rng.next() < 0.34;
      const h = size * rng.range(0.17, 0.43);
      const m = part(
        kit,
        chip ? shard : scree,
        rng.pick(palette),
        u,
        h * 0.45,
        v,
        size,
        h,
        size * (chip ? 0.42 : 0.81),
      );
      m.rotation.y = rng.range(-3, 3);
      occupied.push({ x: u, z: v, r });
    }
  };
  for (const s of [-1, 1]) {
    for (let i = 0; i < 9; i++)
      cluster(
        s * (maxX - rng.range(0.15, room === 15 ? 2.45 : 0.93)),
        rng.range(-14, 14),
        rng.range(0.42, 1.7),
        rng.int(16, 54),
      );
  }
  for (const o of build.colliders) {
    if (o.r < 0.52 || rng.next() < 0.26) continue;
    const a = rng.range(-3, 3);
    cluster(o.x + Math.sin(a) * (o.r + 0.21), o.z + Math.cos(a) * (o.r + 0.21), 1.36, 33);
  }
  if (room === 15) {
    for (let i = 0; i < 14; i++) {
      const a = rng.range(-3.14, 3.14);
      cluster(Math.sin(a) * 7, Math.cos(a) * 7, 1.51, 40);
    }
  }
  // Larger pieces tell which fitting failed. These lie in the same
  // clearance envelope as the cover, away from the loose item spawner.
  const breaks: Record<number, number[][]> = {
    3: [
      [-4.44, 6.13, -0.54],
      [-5.42, -2.16, -0.31],
      [6.68, 1.27, 2.18],
    ],
    5: [
      [-9, -10.7, 1.36],
      [-3.63, -10.7, 1.21],
    ],
    10: [[-3.61, 7.18, -1.69]],
    12: [[7, -3, -1.67]],
    14: [[-6.51, -5.31, 1.32]],
  };
  for (const [x, z, bearing] of breaks[room] ?? []) {
    const near = blocks.filter((o) => Math.hypot(o.x - x, o.z - z) < 2.7 && o.r > 0.5);
    if (!near.length) continue;
    spill(root, x + Math.cos(bearing), z + Math.sin(bearing), 2.16, 4.93, Math.PI * 0.5 - bearing, 0x151111);
    for (let i = 0; i < 38; i++) {
      const a = bearing + rng.range(-0.77, 0.77),
        d = rng.range(0.87, 2.26);
      const u = x + d * Math.cos(a),
        v = z + d * Math.sin(a);
      const w = rng.range(0.177, 0.52);
      const r = w * 0.51;
      if (!fits(blocks, u, v, r) || !near.some((o) => Math.hypot(u - o.x, v - o.z) < o.r + 0.83)) continue;
      if (occupied.some((o) => (o.x - u) ** 2 + (o.z - v) ** 2 < (o.r + r) ** 2)) continue;
      const piece = part(
        kit,
        i % 3 ? shard : scree,
        i % 4 ? rng.pick(palette) : 0x996c49,
        u,
        0.054,
        v,
        w,
        rng.range(0.079, 0.134),
        w * 0.39,
      );
      piece.rotation.y = -a + rng.range(-0.65, 0.45);
      occupied.push({ x: u, z: v, r });
    }
  }
  // Recesses with worn crossbars break up the wall bases away from cables.
  for (const s of [-1, 1])
    for (const z of [-11.2, -6.66, -3.18, 1.83, 6.51, 10.83]) {
      if (room <= 2 || room === 15 || (room === 3 && s < 0 && z < 0 && z > -6)) continue;
      if (rng.next() < 0.32 || !fits(blocks, s * 10.96, z, 0.838)) continue;
      const tray = group(kit, s * 10.96, 0, z);
      panel(tray, 0x11151b, 0, 0.012, 0, 0.614, 0.024, 1.44);
      for (const t of [-1, 1]) panel(tray, 0x706861, t * 0.298, 0.028, 0, 0.059, 0.046, 1.49);
      for (let i = -6; i <= 6; i++)
        panel(tray, i % 4 ? 0x4c4946 : 0x786558, 0, 0.036, i * 0.109, 0.55, 0.026, 0.043);
    }
}
