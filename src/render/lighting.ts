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
  [0xffce98, 1.39, 0.27, -10, -5, [-4, 6, 0xffb26a, 44, 2.7], [3, -5, 0xffcc93, 36, 3.3]],
  [0xd4eadd, 1.66, 0.28, -11, -10, [4, 7, 0xffd5a5, 34], [-4, -3, 0xd8fff4, 33]],
  [0xfff0cc, 2.82, 0.34, 8, -15, [-5, -2, 0xe9f9b9, 27], [4, 7, 0xffe6a3, 32]],
  [0xffd485, 1.21, 0.21, -15, -6, [0, 5, 0xffbf4c, 48, 3], [5, -4, 0xffd680, 38]],
  [0xf6c67b, 0.87, 0.17, 10, -13, [-4, -4, 0xffae33, 39], [5, 7, 0xffca64, 34]],
  [0x99d1f6, 1.84, 0.31, -14, -8, [-6, 7, 0x7ad0ff, 34], [6, -5, arc, 37]],
  [0x93e2cd, 1.48, 0.22, -11, -13, [6, 2, 0xb5ffdf, 38], [-5, 8, 0x54f8c7, 29]],
  [0xe9f5ff, 1.58, 0.29, 13, -10, [-3, 5, 0xdaffff, 26], [5, -8, 0xafd9ff, 22]],
  [0xd3c3b9, 1.75, 0.24, -16, -4, [-3, -7, 0xff683d, 48], [-5, 8, arc, 28]],
  [0xc6cfdf, 2.08, 0.27, 13, -10, [-7, -1, sodium, 64], [5, 4, arc, 48], [2, -10, sodium, 46]],
];

// Scattered light takes on the colour of the nearest large surfaces.
const haze: Record<number, number> = {
  1: 0x263244,
  2: 0x49332d,
  6: 0x432a1f,
  7: 0x314246,
  8: 0x7d8d6d,
  9: 0x302314,
  10: 0x2d2014,
  12: 0x153031,
  13: 0x527087,
  15: 0x39211b,
};
const skylight: Record<number, number> = {
  6: 0xffe6c6,
  7: 0xdcf3e5,
  8: 0xe9f7ff,
  9: 0xffdd94,
  10: 0xffd387,
  13: 0xe9f3ff,
};
const bounce: Record<number, number> = { 6: 0x964f31, 8: 0x85a76f, 13: 0x6a808b };
export function rigFor(room: number) {
  const [color, strength, fill, x, z, ...pools] = rigs[room - 1];
  return {
    room,
    color,
    strength,
    fill,
    x,
    z,
    pools,
    haze: haze[room] ?? 0x172636,
    sky: skylight[room] ?? 0x91bde5,
    bounce: bounce[room] ?? 0x5e4435,
  };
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
