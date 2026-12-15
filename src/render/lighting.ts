import type { PointLight } from 'three';

type Pool = [x: number, z: number, color: number, intensity: number, height?: number];
type Rig = [key: number, strength: number, fill: number, x: number, z: number, ...pools: Pool[]];
const arc = 0xb3deec,
  tungsten = 0xffbb78,
  sodium = 0xff8346;

// Screen-left/right and fore/aft key positions follow the exposed side of
// each set. Fill also controls the intensity of indirect reflections. Pools
// are listed in order of importance on layouts with many local emitters.
const rigs: Rig[] = [
  [0xc1dbf5, 2.77, 0.35, -12, -7, [-4, 3, arc, 33], [5, -4, sodium, 35]],
  [0xe8c19a, 2.34, 0.31, 13, -8, [0, 8, arc, 38], [-6, -4, tungsten, 31]],
  [0x93afc6, 0.83, 0.16, -16, -4, [-6, 0, arc, 52], [4, -9, tungsten, 32]],
  [0xc6d8d6, 2.31, 0.31, -8, -14, [5, 6, arc, 41], [-6, 1, tungsten, 29]],
  [0xa6bedc, 1.14, 0.18, 13, -7, [1, 1, arc, 42, 2.68], [-5, 4, sodium, 36]],
  [0xdedbc9, 1.85, 0.29, 14, -6, [-4, 6, arc, 41], [3, -5, tungsten, 25]],
  [0xb6ccc5, 1.98, 0.33, -11, -10, [4, 7, tungsten, 37], [-4, -3, arc, 35]],
  [0x90b6bc, 1.53, 0.28, 9, -14, [-5, -2, 0xdfefb6, 36], [4, 7, arc, 46]],
  [0xf8ceac, 1.82, 0.29, -15, -6, [0, 5, arc, 48], [5, -4, arc, 36]],
  [0xa1b1cf, 0.74, 0.14, 10, -13, [-4, -4, sodium, 41], [5, 7, arc, 32]],
  [0xc0e7f2, 1.8, 0.29, -14, -8, [-6, 7, tungsten, 34], [6, -5, arc, 35]],
  [0x98b9c9, 1.47, 0.24, -11, -13, [6, 2, tungsten, 37], [-4, 8, sodium, 29]],
  [0xb9c8dc, 1.07, 0.19, 9, -12, [-3, 5, tungsten, 32], [5, -8, arc, 39]],
  [0xbdd1dc, 2.07, 0.29, -16, -4, [-3, -7, arc, 46], [-5, 8, arc, 28]],
  [0xc6cfdf, 2.08, 0.27, 13, -10, [-7, -1, sodium, 64], [5, 4, arc, 48], [2, -10, sodium, 46]],
];

export function rigFor(room: number) {
  const [color, strength, fill, x, z, ...pools] = rigs[room - 1];
  return { room, color, strength, fill, x, z, pools };
}

export function assignPool(light: PointLight, pool?: Pool) {
  light.userData.watts = light.intensity = 0;
  if (!pool) return;
  const [x, z, color, power, height = 3.6] = pool;
  light.color.setHex(color);
  light.position.set(x, height, z);
  light.userData.watts = light.intensity = power;
  light.distance = 10;
  light.decay = 1.83;
}

// Two brief dips per cycle, offset for each fixture. No per-frame randomness.
export function supply(now: number, phase: number) {
  const t = (now + phase) % (6.4 + 1.7 * Math.sin(phase));
  const dip = Math.max(0, 1 - Math.abs(t - 0.32) * 4.3);
  const echo = Math.max(0, 1 - Math.abs(t - 0.79) * 11);
  return 1 + 0.065 * Math.sin(now * 5 + phase) - 0.91 * dip - 0.56 * echo;
}
