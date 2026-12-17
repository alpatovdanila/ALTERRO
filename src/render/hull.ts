import * as T from 'three';
import { HALF_D, HALF_W } from '../game/arena';
import type { Collider } from './zones';
import { grain } from './grain';

type Section = (t: number, offset: number) => [number, number];
type Band = [offset: number, height: number, colour: number, roughness: number, metal: number];

// Keep the full-width deployment lane and the existing exit sockets. Only
// the four corners change the playable footprint. The deck, pressure shell
// and tangent collision circles are derived from the same boundary.
function makeHull(round: boolean) {
  const north = round ? 2.45 : 3.2;
  const south = round ? 5.2 : 3.2;
  const lampInset = 1.9;
  const cover: Collider[] = [];
  const perimeter: [number, number][] = [];
  const positions: number[] = [],
    colors: number[] = [],
    finish: number[] = [],
    faces: number[] = [];
  const body = round ? 0x778698 : 0x345754;
  const rail = round ? 0xb9c9de : 0xad6a41;
  const lamp = round ? 0x67ccff : 0x80fcd6;
  const dark = 0x1c2836;
  // Brushed rail, recessed pressure plates and a luminous navigation strip
  // on the top edge. The sill drops towards the near side of the camera.
  const bands: Band[] = [
    [0, -0.015, dark, 0.63, 0.57],
    [0, 0.09, rail, 0.34, 0.78],
    [0.04, 0.12, body, 0.54, 0.52],
    [0.04, 0.27, dark, 0.58, 0.54],
    [0.09, 0.3, body, 0.44, 0.54],
    [0.09, 0.73, rail, 0.37, 0.82],
    [0.04, 0.76, body, 0.42, 0.54],
    [0.04, 0.84, lamp, -1.52, 0.03],
    [0.04, 0.87, dark, 0.54, 0.45],
    [0, 0.91, body, 0.42, 0.52],
    [0, 0.97, rail, 0.32, 0.8],
    [0.055, 1, dark, 0.58, 0.47],
    [0.128, 1, lamp, -1.76, 0.03],
    [0.196, 1, dark, 0.58, 0.47],
    [0.27, 1, body, 0.49, 0.54],
    [0.744, 1, rail, 0.34, 0.74],
    [0.8, 0.95, dark, 0.54, 0.68],
    [0.8, -0.015, dark, 0.54, 0.68],
  ];
  function sweep(path: Section, steps: number, height: (t: number) => number, reverse = false) {
    for (let i = 0; i < steps; i++) {
      for (let j = 0; j < bands.length - 1; j++) {
        const [, , tint, rough, metal] = bands[j];
        const gap = rough < 0 && i % 4 === 3;
        const paint = new T.Color(gap ? dark : tint);
        const a = positions.length / 3;
        for (const k of [j, j + 1]) {
          const [offset, y] = bands[k];
          for (const t of [i / steps, (i + 1) / steps]) {
            const [x, z] = path(t, offset);
            positions.push(x, y * height(t), z);
            colors.push(paint.r, paint.g, paint.b, ((metal > 0.6 ? grain.brushed : grain.casting) + 0.5) / 8);
            finish.push(gap ? 0.52 : rough, metal);
          }
        }
        if (reverse) faces.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
        else faces.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
  }
  // The straight panels have bevelled ends. Close the exposed returns at
  // these seams, leaving the continuous low sill open at its two mitres.
  const endFaces = T.ShapeUtils.triangulateShape(
    bands.map(([d, h]) => new T.Vector2(d, h)),
    [],
  );
  function cap(path: Section, t: number, reverse: boolean) {
    const first = positions.length / 3;
    const paint = new T.Color(dark);
    for (const [offset, height] of bands) {
      const [x, z] = path(t, offset);
      positions.push(x, height * 2.2, z);
      colors.push(paint.r, paint.g, paint.b, (grain.brushed + 0.5) / 8);
      finish.push(0.48, 0.71);
    }
    for (const [a, b, c] of endFaces) {
      if (reverse) faces.push(first + a, first + b, first + c);
      else faces.push(first + c, first + b, first + a);
    }
  }
  for (const [sx, sz] of [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ]) {
    const r = sz > 0 ? south : north;
    const flipped = sx * sz < 0;
    const corner: Section = (t, d) => {
      const a = (t * Math.PI) / 2;
      return [
        sx * (HALF_W - r + (r + d) * (round ? Math.cos(a) : 1 - t)),
        sz * (HALF_D - r + (r + d) * (round ? Math.sin(a) : t)),
      ];
    };
    const steps = round ? (sz > 0 ? 12 : 8) : 6;
    for (let i = 0; i <= steps; i++) perimeter.push(corner(flipped ? 1 - i / steps : i / steps, 0));
    sweep(corner, steps, (t) => (sz < 0 ? 2.2 : 2.2 - 1.64 * T.MathUtils.smoothstep(t, 0, 0.59)), flipped);
    cap(corner, 0, flipped);
    if (sz < 0) cap(corner, 1, !flipped);

    // Large, overlapping circles outside the deck keep the slide smooth
    // and seal the joins to the existing rectangular arena limits. The
    // radius includes the chord error halfway between adjacent tangents.
    const reach = 3.6;
    const n = round ? (sz > 0 ? 10 : 6) : 4;
    const error = round
      ? Math.hypot((r + reach) * Math.sin(Math.PI / (4 * n)), (r + reach) * Math.cos(Math.PI / (4 * n)) - r)
      : Math.hypot(reach, (r * Math.SQRT1_2) / n);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const [x, z] = corner(t, 0);
      const a = round ? (t * Math.PI) / 2 : Math.PI / 4;
      cover.push({ x: x + sx * reach * Math.cos(a), z: z + sz * reach * Math.sin(a), r: error + 0.018 });
    }
    if (!round) cover.push({ x: sx * (HALF_W - lampInset), z: sz * (HALF_D - lampInset), r: 0.16 });
  }
  sweep(
    (t, d) => [(HALF_W - south) * (1 - 2 * t), HALF_D + d],
    12,
    () => 0.56,
  );
  const wall = new T.BufferGeometry();
  wall.name = round ? 'Bridge coaming' : 'Reactor shielding';
  wall.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  wall.setAttribute('color', new T.Float32BufferAttribute(colors, 4));
  wall.setAttribute('uv', new T.Float32BufferAttribute(finish, 2));
  wall.setIndex(faces);
  wall.computeVertexNormals();

  // Same local XY frame and deck coordinates as the standard floor grid.
  const deck = new T.BufferGeometry();
  const floor = [0, 0, 0],
    uv = [0.5, 0.5],
    indices: number[] = [];
  perimeter.forEach(([x, z], i) => {
    floor.push(x, -z, 0);
    uv.push(0.5 + x / (2 * HALF_W), 0.5 - z / (2 * HALF_D));
    indices.push(0, 1 + ((i + 1) % perimeter.length), 1 + i);
  });
  deck.setAttribute('position', new T.Float32BufferAttribute(floor, 3));
  deck.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  deck.setIndex(indices);
  deck.computeVertexNormals();
  return { north, south, lampInset, wall, deck, cover };
}

const hulls: Record<number, ReturnType<typeof makeHull>> = {};
export function hullFor(room: number) {
  if (room === 12 || room === 13) return (hulls[room] ??= makeHull(room === 13));
}
