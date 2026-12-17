import type { DirectionalLight, HemisphereLight, PointLight, Scene } from 'three';
import { activeLook } from './depth-look';
import { depthLight, setAperture } from './skylight';

type Pool = [x: number, z: number, color: number, intensity: number, height?: number];
type Rig = [key: number, strength: number, fill: number, x: number, z: number, ...pools: Pool[]];
const arc = 0xb3deec,
  tungsten = 0xffbb78,
  sodium = 0xff8346;

// Intensities are in scene-linear light. Keep the low emergency fill directional
// enough to pick out a helmet rim even at the bottom of a lamp's power dip.
const rigs: Rig[] = [
  // Low sunlight from the open end of the street cuts across the sidewalk
  // and through the burned tree. Additional lights are placed at the posts.
  [0xc1dbff, 3.64, 0.38, 9.3, 13.7],
  [0xffbf80, 5.26, 0.37, 19, -10, [0, 8, 0xb6c1ff, 49], [-6, -4, tungsten, 27]],
  [0x93d4ff, 0.58, 0.12, -16, -4],
  [0xd3fffb, 2.49, 0.24, -8, -14, [4.5, 9.4, arc, 34, 3.2], [-6, 1, tungsten, 24]],
  [
    0x909eee,
    1.27,
    0.15,
    13,
    -7,
    [1, 1, arc, 24, 2.68],
    [-5, 4, sodium, 42],
    [5.26, 6.85, 0x72ffff, 6.5, 1.95],
    [-4.3, -9.93, tungsten, 18, 3],
  ],
  [0xffb780, 1.12, 0.18, -10, -5, [-4, 6, 0xffb26a, 44, 2.7], [3, -5, 0xffcc93, 36, 3.3]],
  [0xcdffe7, 1.68, 0.24, -11, -10, [4, 7, 0xffba93, 24], [-4, -3, 0xc6ffeb, 28]],
  [0xffdf96, 7.72, 0.31, 7.6, -13.5, [-5, -2, 0xe9f9b9, 18], [4, 7, 0xffe6a3, 21]],
  [
    0xffc05e,
    4.16,
    0.2,
    -4.7,
    -6,
    [0, 5, 0x80e6ed, 41, 3],
    [5, -4, 0xffd680, 38],
    [0.26, -1.43, 0xffdf8d, 25, 3.34],
  ],
  [0xc3acff, 0.63, 0.106, 10, -13],
  [0x92d6ff, 2.24, 0.31, -14, -8, [-6, 7, 0x7ad0ff, 26], [6, -5, arc, 36]],
  [0xa1ffe6, 1.93, 0.17, -11, -13, [6, 2, 0xb5ffdf, 29], [-5, 8, 0x54f8c7, 47]],
  [0xffbcf5, 1.61, 0.14, 13, -10, [-3, 5, 0xd1e4ff, 17], [5, -8, 0x78baff, 23]],
  [
    0xffb0a7,
    2.38,
    0.2,
    -16,
    -4,
    [-3, -7, 0xff3f18, 53],
    [-5, 8, arc, 27],
    [-6.4, -11.9, arc, 29],
    [5.5, -11.5, arc, 23],
  ],
  [
    0x8db6ff,
    3.36,
    0.23,
    13,
    -10,
    [-7, -1, sodium, 66],
    [5, 4, arc, 45],
    [2, -10, sodium, 59],
    [4.4, -12.56, 0x97cfff, 23, 4.5],
  ],
];

// Air between the camera and deck, sky and floor bounce, then split tone.
// Grading is applied to the world before weapon colors and alert overlays.
type Palette = [haze: number, sky: number, bounce: number, shadows: number, highlights: number];
const palettes: Palette[] = [
  [0x263244, 0xbad7ff, 0x9d6450, 0x91c7fe, 0xffe1c1],
  [0x4c3237, 0xbeacff, 0x94502c, 0xc1a7ff, 0xffc171],
  [0x122139, 0x72b5ff, 0x783c4f, 0x75b4ff, 0xbcecff],
  [0x16353c, 0x8ecad9, 0x796053, 0x78d0e3, 0xc1ffeb],
  [0x1d1b3c, 0x8f9cf3, 0x89543e, 0x8889ff, 0xffbd81],
  [0x45231a, 0xffddbe, 0x964f31, 0xc38982, 0xffcc81],
  [0x29443c, 0xdcf3e5, 0xe6997a, 0x96dacd, 0xffeed9],
  [0x394638, 0xadf1e7, 0x91cd5f, 0x71d99c, 0xffdd7c],
  [0x402513, 0x6dd6de, 0xff8c36, 0x77cde1, 0xffc569],
  [0x241733, 0x927eff, 0x9f542a, 0xb494ff, 0xffb96c],
  [0x1f4565, 0x8ac7ff, 0x5683cd, 0x6199ff, 0xb3efff],
  [0x0d2935, 0x56dad3, 0x396ec0, 0x488eff, 0x74ffcb],
  [0x323657, 0x89bfff, 0x764995, 0x8791ff, 0xffafff],
  [0x39161d, 0xc7d7e5, 0xd52718, 0xcd7976, 0xffaa8d],
  [0x45231f, 0x98baff, 0xff5b16, 0x7aa9ff, 0xffb04e],
];

export function rigFor(room: number) {
  const [color, strength, fill, x, z, ...pools] = rigs[room - 1];
  const [haze, sky, bounce, shadows, highlights] = palettes[room - 1];
  const blackout = room === 3 || room === 10;
  return { room, color, strength, fill, x, z, pools, haze, sky, bounce, shadows, highlights, blackout };
}
export type RoomRig = ReturnType<typeof rigFor>;

const degree = Math.PI / 180;
type ClipPlanes = { near: number; far: number; top: number; bottom: number };
const originalClip = new WeakMap<DirectionalLight, ClipPlanes>();

function aimKey(key: DirectionalLight, rig: RoomRig | null, azimuth: number, elevation: number) {
  // Always start at the authored position, including when returning from B.
  let x = rig?.x ?? -13;
  let y = rig ? 14 : 16;
  let z = rig?.z ?? -3;
  const offset = azimuth !== 0 || elevation !== 0;
  const original = originalClip.get(key);
  const camera = key.shadow.camera;
  if (offset) {
    const distance = Math.hypot(x, y, z);
    const yaw = Math.atan2(x, z) + azimuth * degree;
    const pitch = Math.min(80 * degree, Math.max(17 * degree, Math.asin(y / distance) + elevation * degree));
    const radial = distance * Math.cos(pitch);
    x = radial * Math.sin(yaw);
    y = distance * Math.sin(pitch);
    z = radial * Math.cos(yaw);
    if (key.position.x === x && key.position.y === y && key.position.z === z) return;

    // At grazing angles a corner of the 24 x 30 deck can be behind the
    // light position. The orthographic shadow volume can extend both ways.
    const { near, far, top, bottom } = original ?? camera;
    if (!original) originalClip.set(key, { near, far, top, bottom });
    camera.near = Math.min(near, distance - 21);
    camera.far = Math.max(far, distance + 21);
    camera.top = Math.max(top, 21);
    camera.bottom = Math.min(bottom, -19.5);
  } else if (original) {
    Object.assign(camera, original);
    originalClip.delete(key);
  } else if (key.position.x === x && key.position.y === y && key.position.z === z) return;

  key.position.set(x, y, z);
  camera.updateProjectionMatrix();
  key.shadow.needsUpdate = true;
  if (rig) setAperture(rig.room, x * (14 / y), z * (14 / y));
  else setAperture(0);
}

export function applyDepthLighting(
  key: DirectionalLight,
  hemi: HemisphereLight,
  scene: Scene,
  rig: RoomRig | null,
) {
  const { shadow, indirect, specular, azimuth, elevation } = activeLook();
  // Both live and cached shadow maps use this gain at sample time. Once
  // the key is fully blocked, darken only the fill in occluded areas.
  key.shadow.intensity = Math.min(1, Math.max(0, shadow));
  // Keep the outlines of cover visible between emergency lamp pulses.
  const occlusion = (rig?.blackout ? 0.45 : 0.8) * Math.min(1, Math.max(0, shadow - 1));
  depthLight.value.set(key.shadow.intensity, occlusion, specular);
  hemi.intensity = (rig ? rig.fill * 1.65 : 0.82) * indirect;
  scene.environmentIntensity = (rig?.fill ?? 0.27) * indirect;
  aimKey(key, rig, azimuth, elevation);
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
