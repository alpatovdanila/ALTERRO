import { BufferGeometry, Float32BufferAttribute } from 'three';
import { Rng } from '../core/rng';
import { HALF_D, HALF_W } from '../game/arena';

// A torn shelf of basalt, the fault below it and the distant terrain are one
// continuous surface. Pin the inner edge exactly to the combat floor. Keep the
// north bridge flush with the 3.2 m exit, even when the next room is a canyon.
export function rift(airlock: boolean) {
  const rng = new Rng(airlock ? 15924 : 6421);
  const position: number[] = [],
    uv: number[] = [],
    color: number[] = [],
    index: number[] = [];
  const bands = 12;
  let sections = 0;
  function section(x: number, z: number, nx: number, nz: number) {
    const bridge = z === -HALF_D ? Math.min(1, Math.max(0, (Math.abs(x) - 1.6) / 0.65)) : 1;
    const seam = 0.1 * Math.sin(x * 2.9 + z) + 0.065 * Math.cos(z * 4.68 + x) + rng.range(-0.049, 0.049);
    const inner = rng.range(0.04, 0.18);
    const heat = airlock ? 0.6 : 1;
    const lip = rng.range(0.036, 0.16);
    const reach = 1.22 + seam + rng.range(0, 0.15);
    const glow = heat * rng.range(0.41, 1);
    // Red channel stores reflected light, G is albedo, B exposes the fault bed.
    // Unwrap by distance along the rock, so a nearly vertical face has
    // texel density comparable to the flat ground on either side.
    let previousOffset = 0,
      previousHeight = 0,
      extra = 0;
    const add = (offset: number, height: number, light: number, brightness: number, bed = 0) => {
      const u = x + nx * offset,
        v = z + nz * offset;
      height *= bridge;
      const run = offset - previousOffset;
      extra += Math.hypot(run, height - previousHeight) - run;
      previousOffset = offset;
      previousHeight = height;
      position.push(u, height, v);
      uv.push(0.5 + (u + nx * extra) / 72, 0.5 - (v + nz * extra) / 84);
      color.push(light * bridge, 1 + (brightness - 1) * bridge, bed * bridge);
    };
    add(0, 0, 0, 0.68);
    add(inner, lip, 0, 1.18);
    add(inner + 0.078, lip * 0.71, 0.028, 0.75);
    add(inner + 0.135, -0.26, 0.15, 0.27);
    add(inner + 0.15, -0.52, 0.38 * glow, 0.08);
    add(0.56 + seam, -0.76, glow, 0.024, 1);
    add(0.72 + seam, -0.79, glow, 0.024, 1);
    add(reach - 0.29, -0.58, 0.24 * glow, 0.07);
    add(reach - 0.17, -0.29, 0.132 * glow, 0.12);
    add(reach, rng.range(-0.09, 0.125), 0.012, 0.49);
    add(reach + 0.43, -0.04, 0, 0.36);
    add(26, -0.04, 0, 0.23);
    sections++;
  }
  // Sweep clockwise. The two faces at a corner use the same diagonal row.
  for (let i = 0; i < 4; i++) {
    const length = i % 2 ? HALF_D : HALF_W;
    const count = Math.ceil(length * 5);
    for (let j = 0; j < count; j++) {
      const along = -length + (2 * length * j) / count + (j ? rng.range(-0.105, 0.105) : 0);
      const end = j === 0 ? -1 : 0;
      if (i === 0) section(along, -HALF_D, end, -1);
      if (i === 1) section(HALF_W, along, 1, end);
      if (i === 2) section(-along, HALF_D, -end, 1);
      if (i === 3) section(-HALF_W, -along, -1, -end);
    }
  }
  for (let s = 0; s < sections; s++) {
    for (let j = 0; j < bands - 1; j++) {
      const a = s * bands + j,
        b = ((s + 1) % sections) * bands + j;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new BufferGeometry();
  geo.setIndex(index);
  geo.setAttribute('position', new Float32BufferAttribute(position, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new Float32BufferAttribute(color, 3));
  geo.computeVertexNormals();
  return geo;
}
