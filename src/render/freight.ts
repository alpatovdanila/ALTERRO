import * as T from 'three';
import { Rng } from '../core/rng';
import { group, instanceFittings, metal, panel, part, rod, spindle } from './kit';
import { weather } from './patina';
import type { FxReg } from './zones';

const yellow = 0xffaa17,
  dark = 0x18202c,
  nickel = 0xb4bdc4,
  red = 0xbb3324;
const label = new T.PlaneGeometry(1, 1);
const ink = new Map<string, T.MeshStandardMaterial>();

function enamel(color: number, glow: number, brightness: number) {
  return weather(
    new T.MeshStandardMaterial({
      color,
      roughness: 0.38,
      metalness: 0.26,
      emissive: glow,
      emissiveIntensity: brightness,
    }),
  );
}
const teal = enamel(0x89e2df, 0x1ac5de, 1.27);
const beacon = enamel(0xda4013, 0xff2806, 2.4);
const glass = enamel(0x70b0bd, 0x128299, 0.58);
const amber = enamel(0xffc74b, 0xffb53d, 0.079);

type Sign = 'bars' | 'stop' | 'air' | 'frozen' | 'motor' | 'spares' | 'crane';
function enamelSign(name: Sign) {
  const prior = ink.get(name);
  if (prior) return prior;
  const tile = document.createElement('canvas');
  tile.width = 512;
  tile.height = 192;
  const c = tile.getContext('2d')!;
  const board = (color: string, x: number, y: number, w: number, h: number) => {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  };
  const lettering = (text: string, x: number, y: number, size: number, width: number, color: string) => {
    c.font = '900 ' + size + 'px Arial';
    c.fillStyle = color;
    c.fillText(text, x, y, width);
  };
  const rng = new Rng(2507 + name.length * 13);
  const black = '#13181d',
    white = '#f3ead4',
    yellow = '#ffc12d';
  if (name === 'bars' || name === 'stop') {
    board(name === 'bars' ? yellow : '#f1e2d2', 0, 0, 512, 192);
    c.save();
    c.transform(1, 0, -0.52, 1, 0, 0);
    for (let i = 0; i < 6; i++) board(name === 'bars' ? black : '#d42713', 128 * i, 0, 64, 192);
    c.restore();
  } else if (name === 'air') {
    board('#b3251b', 0, 0, 512, 192);
    board(white, 36, 29, 53, 134);
    board(white, 0, 70, 126, 53);
    lettering('O₂', 148, 127, 144, 157, white);
    lettering('RESCUE', 324, 81, 46, 161, white);
    lettering('02 / 17', 324, 139, 56, 161, white);
  } else if (name === 'crane') {
    board(black, 0, 0, 512, 192);
    lettering('04', 8, 151, 177, 185, yellow);
    lettering('HOIST', 215, 96, 98, 285, white);
    lettering('SWL  /  12 t', 221, 158, 56, 266, yellow);
  } else {
    const cold = name === 'frozen',
      tag = cold ? 'C-5' : name === 'motor' ? 'M-4' : 'F-7';
    const stripe = cold ? '#12496b' : black;
    board(white, 0, 0, 512, 192);
    board(stripe, 0, 0, 193, 192);
    if (cold) {
      c.save();
      c.translate(96, 96);
      for (let j = 0; j < 6; j++) {
        board(white, -6, 0, 12, 76);
        for (const s of [-1, 1]) {
          c.save();
          c.translate(0, 39);
          c.rotate(s * 0.8);
          board(white, -5, 0, 10, 37);
          c.restore();
        }
        c.rotate(Math.PI / 3);
      }
      c.restore();
    } else {
      for (const x of [51, 140]) {
        board(yellow, x - 12, 54, 24, 80);
        c.beginPath();
        c.moveTo(x, 19);
        c.lineTo(x - 34, 66);
        c.lineTo(x + 34, 66);
        c.fill();
      }
      board(yellow, 17, 144, 160, 14);
    }
    lettering(tag, 204, 115, 128, 191, stripe);
    lettering(cold ? '-78°' : name === 'motor' ? '3/8' : '6/9', 405, 66, 54, 98, stripe);
    lettering(cold ? 'CULTURE' : name === 'motor' ? 'MOTOR' : 'PARTS', 405, 108, 32, 98, stripe);
    for (let u = 206; u < 493; u += rng.range(5, 12)) board(black, u, 132, rng.range(1.5, 5), 43);
  }
  for (let i = 0; i < 630; i++)
    board(
      i % 3 ? '#1e222b51' : '#e6d5aa45',
      rng.range(0, 512),
      rng.range(0, 192),
      rng.range(0.42, 6.1),
      rng.range(0.31, 2.8),
    );
  const map = new T.CanvasTexture(tile);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  const mat = weather(
    new T.MeshStandardMaterial({
      map,
      metalness: 0.13,
      roughness: 0.56,
      emissiveMap: map,
      emissive: 0xffffff,
      emissiveIntensity: name === 'air' ? 0.32 : name === 'frozen' ? 0.22 : 0.062,
    }),
  );
  ink.set(name, mat);
  return mat;
}

// Labels sit on the pressed centre of a face, inside the rolled edges.
function placard(
  parent: T.Group,
  name: Sign,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  top = false,
) {
  const m = part(parent, label, enamelSign(name), x, y, z, w, h, 1);
  if (top) m.rotation.x = -Math.PI / 2;
  m.castShadow = false;
}

function crate(g: T.Group, paint: number, mark: Sign) {
  panel(g, metal(paint, 0.46, 0.38), 0, 0.579, 0, 2.14, 1.022, 1.2);
  for (const s of [-1, 1]) {
    panel(g, dark, 0, 0.034, s * 0.415, 2.19, 0.068, 0.25);
    panel(g, nickel, 0, 1.125, s * 0.56, 2.17, 0.07, 0.08);
    for (const k of [-1, 1]) {
      panel(g, dark, s * 1.035, 0.575, k * 0.625, 0.112, 1.06, 0.051);
      panel(g, yellow, s * 0.735, 0.578, k * 0.62, 0.142, 1.036, 0.04);
      panel(g, nickel, s * 0.735, 0.376, k * 0.6675, 0.207, 0.19, 0.055);
      panel(g, dark, s * 0.735, 0.376, k * 0.7015, 0.112, 0.066, 0.013);
    }
    panel(g, yellow, 0.735 * s, 1.108, 0, 0.142, 0.036, 1.036);
    panel(g, paint, 1.093 * s, 0.58, 0, 0.046, 0.83, 0.078);
    for (const x of [0.483, 0.919]) panel(g, paint, s * x, 0.581, 0.623, 0.059, 0.84, 0.046);
  }
  placard(g, mark, 0, 1.094, 0, 1.21, 0.68, true);
  placard(g, mark, 0, 0.633, 0.606, 0.806, 0.399);
}

// The three vacuum jackets share a low sled and an insulated header.
// Their aluminium shoulders shield the glass when cassettes stack.
function cultureRack(g: T.Group) {
  panel(g, 0x496681, 0, 0.083, 0, 2.17, 0.166, 1.24);
  panel(g, dark, 0, 0.578, -0.481, 1.94, 0.824, 0.27);
  for (const side of [-1, 1]) {
    panel(g, nickel, side * 1.028, 0.6, 0, 0.114, 0.868, 1.13);
    panel(g, yellow, side * 1.03, 1.097, 0, 0.183, 0.126, 1.15);
    panel(g, 0x396682, side * 1.03, 0.53, 0.589, 0.117, 0.37, 0.056);
  }
  for (const x of [-0.637, 0, 0.637]) {
    spindle(g, 0x567985, x, 0.276, 0.039, 0.3, 0.22);
    spindle(g, glass, x, 0.635, 0.039, 0.268, 0.498);
    spindle(g, teal, x, 0.90425, 0.039, 0.282, 0.0405);
    spindle(g, nickel, x, 0.983, 0.039, 0.298, 0.117);
    spindle(g, teal, x, 1.063, 0.039, 0.194, 0.043);
    spindle(g, 0x25445f, x, 1.115, 0.039, 0.114, 0.06);
    panel(g, teal, x, 0.62, 0.318, 0.074, 0.31, 0.026);
    for (const side of [-1, 1]) panel(g, nickel, x + side * 0.249, 0.635, 0.214, 0.046, 0.498, 0.047);
  }
  panel(g, nickel, 0, 0.31, 0.553, 1.942, 0.288, 0.105);
  placard(g, 'frozen', 0, 0.31, 0.61, 0.794, 0.256);
  panel(g, 0x7d91a3, 0, 1.04, -0.448, 1.94, 0.1, 0.312);
  placard(g, 'frozen', 0, 1.094, -0.448, 1.08, 0.29, true);
}

export function cargoStack(
  kit: T.Group,
  rng: Rng,
  x: number,
  z: number,
  yaw: number,
  paint: number,
  high: boolean,
  cold: boolean,
  palette: number[],
) {
  const layer = (u: number, v: number, rot: number, color: number, n: number) => {
    const g = group(kit, u, n * 1.16, v);
    g.rotation.y = rot;
    if (cold) cultureRack(g);
    else crate(g, color, x > 0 !== (n % 2 === 0) ? 'motor' : 'spares');
  };
  layer(x, z, yaw, paint, 0);
  if (!high) return;
  // Preserve the deterministic layout draws, including the offset of a
  // third load nudged sideways during impact.
  const second = rng.pick(palette);
  layer(x + rng.range(-0.15, 0.15), z + rng.range(-0.1, 0.1), yaw + rng.range(-0.1, 0.1), second, 1);
  if (!rng.chance(0.5)) return;
  const third = rng.pick(palette);
  layer(x + rng.range(-0.25, 0.25), z + rng.range(-0.12, 0.12), yaw + rng.range(-0.18, 0.18), third, 2);
}

function truss(g: T.Group, span: number, damaged = false) {
  const count = damaged ? 6 : 16;
  const w = span / count;
  for (const s of [-1, 1]) {
    panel(g, amber, 0, s * 0.419, 0, span, 0.135, 0.671);
    panel(g, dark, 0, s * 0.414, 0.374, span, 0.088, 0.077);
    for (let i = 0; i < count / 2; i++)
      placard(g, 'bars', w * (1 + i * 2) - span * 0.5, 0.492, s * 0.155, 1.98 * w, 0.245, true);
  }
  for (let i = 0; i < count; i++) {
    const brace = panel(
      g,
      amber,
      w * (0.5 + i) - span * 0.5,
      0,
      0.026,
      Math.hypot(w - 0.09, 0.597),
      0.114,
      0.317,
    );
    brace.rotation.z = (i % 2 ? 1 : -1) * Math.atan2(0.597, w - 0.09);
    panel(g, nickel, w * (0.5 + i) - span * 0.5, 0.0, -0.235, 0.074, 0.701, 0.069);
  }
}

export const craneZ = -9.83;
const support = 11.56;

export function clearFootings(kit: T.Group) {
  // Keep the seeded scatter intact everywhere outside the two baseplates.
  for (const o of kit.children.slice()) {
    if (!(o instanceof T.Mesh) || !['Scree', 'Sliver'].includes(o.geometry.name)) continue;
    const r = Math.max(o.scale.x, o.scale.z) * 0.71;
    if (Math.abs(Math.abs(o.position.x) - support) < 0.362 + r && Math.abs(o.position.z - craneZ) < 0.385 + r)
      o.removeFromParent();
  }
}

export function intactCrane(parent: T.Group, kit: T.Group, fx: FxReg) {
  const z = craneZ;
  const crane = group(kit, 0, 0, z);
  for (const x of [-support, support]) {
    panel(crane, amber, x, 2.376, 0, 0.485, 4.296, 0.56);
    panel(crane, dark, x, 2.31, 0.332, 0.121, 4.1, 0.105);
    panel(crane, dark, x, 0.114, 0, 0.724, 0.228, 0.77);
    panel(crane, nickel, x, 4.596, 0, 0.701, 0.144, 0.792);
    for (let j = 0; j < 3; j++) placard(crane, 'bars', x, 0.7 + j * 1.41, 0.288, 0.44, 0.69);
  }
  const span = group(crane, 0, 5.156, 0);
  truss(span, 23.78);
  const x = -2.87;
  // Paired bogies, opposing sheaves, the winch drum and its end covers.
  const motor = group(span, x, 0, 0);
  for (const s of [-1, 1]) {
    panel(motor, yellow, 0, 0, s * 0.58, 2.47, 1.12, 0.32);
    for (const k of [-1, 1]) {
      const axle = group(motor, k * 0.844, -0.062, s * 0.74);
      axle.rotation.x = (s * Math.PI) / 2;
      spindle(axle, dark, 0, 0.067, 0, 0.309, 0.134);
      spindle(axle, nickel, 0, 0.165, 0, 0.203, 0.062);
      spindle(axle, 0xb4551d, 0, 0.212, 0, 0.092, 0.032);
    }
    panel(motor, dark, s * 1.04, 0.63, 0, 0.246, 0.14, 1.43);
    spindle(motor, beacon, s * 1.037, 0.8025, 0, 0.101, 0.205);
  }
  panel(motor, dark, 0, -0.627, 0, 2.18, 0.134, 1.29);
  panel(motor, amber, 0, 0.586, 0, 1.76, 0.126, 0.828);
  placard(motor, 'crane', 0, 0.655, 0, 1.68, 0.78, true);
  placard(motor, 'crane', 0, 0, 0.749, 0.923, 0.505);
  // The ropes meet a moving spreader. Its single pivot keeps all four taut.
  const sling = group(parent, x, 4.456, z);
  sling.name = 'CraneSling';
  spindle(sling, nickel, 0, -0.051, 0, 0.114, 0.088);
  panel(sling, dark, 0, -0.145, 0, 1.08, 0.1, 0.59);
  for (const s of [-1, 1]) {
    for (const k of [-1, 1])
      rod(sling, nickel, 0.035, [s * 0.423, -0.215, k * 0.207], [s * 0.76, -0.78, k * 0.42]);
    panel(sling, dark, s * 0.76, -0.85, 0, 0.115, 0.1, 1.02);
  }
  const load = group(sling, 0, -1.77, 0);
  load.scale.set(0.835, 0.75, 0.797);
  crate(load, 0xb4381c, 'motor');
  instanceFittings(sling);
  fx.sway(sling, 0.072, 0.77);
}

export function fallenCrane(kit: T.Group) {
  const wreck = group(kit, -6.7, 0.916, -10.7);
  wreck.rotation.z = -0.106;
  truss(wreck, 8.27, true);
  const sled = group(wreck, -2.41, 0, 0);
  panel(sled, red, 0, 0, 0.565, 1.82, 1.12, 0.28);
  panel(sled, dark, 0, 0, -0.564, 1.82, 1.12, 0.28);
  for (const s of [-1, 1]) {
    const axle = group(sled, s * 0.596, 0.023, 0.705);
    axle.rotation.x = Math.PI / 2;
    spindle(axle, dark, 0, 0.052, 0, 0.233, 0.104);
    spindle(axle, nickel, 0, 0.137, 0, 0.131, 0.066);
  }
  placard(sled, 'crane', 0, 0, 0.71, 0.65, 0.36);
  // The fallen beam rests on the stranded hoist drum at the port end.
  const wheel = group(kit, -9.11, 0.34, -10.7);
  wheel.rotation.x = Math.PI / 2;
  spindle(wheel, dark, 0, 0, 0, 0.34, 0.751);
  spindle(wheel, nickel, 0, 0.413, 0, 0.2, 0.075);
  for (const side of [-1, 1]) {
    rod(sled, dark, 0.061, [-0.88, 0.6, 0.54 * side], [-2.58, 0.82, 0.54 * side]);
  }
  for (let i = 0; i < 4; i++) {
    const torn = group(wreck, 4.13, i % 2 ? 0.412 : -0.405, i < 2 ? 0.21 : -0.21);
    torn.rotation.z = 0.33 + i * 0.129;
    panel(torn, i % 2 ? nickel : dark, 0.371, 0, 0, 0.742, 0.079, 0.087);
  }
}

export function pressureDoor(kit: T.Group) {
  // The port iris lost its central leaves. Bent tracks, pressure lines and
  // the remains of the jamb flank a clear aperture through to the outside.
  const door = group(kit, -13.49, 0, -3);
  door.name = 'PressureHatch';
  door.rotation.y = Math.PI / 2;
  for (const side of [-1, 1]) {
    const jamb = group(door, side * 2.52, 0, 0);
    panel(jamb, red, 0, 1.64, 0.01, 0.68, 3.28, 0.53);
    panel(jamb, dark, side * 0.24, 1.72, 0.355, 0.16, 3.11, 0.16);
    panel(jamb, beacon, 0, 1.72, 0.2925, 0.129, 2.59, 0.035);
    panel(jamb, nickel, 0, 3.356, 0.03, 0.87, 0.152, 0.83);
    for (let k = 0; k < 4; k++) {
      const deflection = 0.21 + k * 0.216;
      const blade = group(jamb, -side * (0.34 + 0.105 * Math.sin(deflection)), 0.41 + k * 0.677, 0.0);
      blade.rotation.y = -side * deflection;
      const width = [1.09, 0.49, 0.79, 1.47][k];
      panel(blade, 0x8493a3, -side * width * 0.5, 0, 0, width, 0.582, 0.21);
      panel(blade, dark, -side * width * 0.5, 0.324, 0.032, width, 0.066, 0.136);
      placard(blade, 'stop', -side * width * 0.5, 0.0, 0.111, width * 0.91, 0.184);
    }
    for (let k = 0; k < 3; k++) {
      const a = side * (0.91 + 0.363 * k),
        drop = 0.68 + 0.131 * k + 0.154 * side;
      spindle(door, nickel, a, 3.376, 0.168, 0.117, 0.116);
      spindle(door, k === 0 ? red : k === 1 ? nickel : dark, a, 3.318 - drop / 2, 0.168, 0.066, drop);
      spindle(door, beacon, a, 3.279 - drop, 0.168, 0.04, 0.078);
    }
  }
  panel(door, red, 0, 3.631, 0, 5.93, 0.394, 0.69);
  panel(door, dark, 0, 3.924, 0, 5.54, 0.19, 0.61);
  placard(door, 'stop', 0, 4.025, 0, 5.4, 0.554, true);
  panel(door, red, 0, 3.6, 0.442, 2.23, 0.843, 0.193);
  placard(door, 'air', 0, 3.6, 0.545, 2.17, 0.797);
  instanceFittings(door);
}

export function stencilHold(c: CanvasRenderingContext2D, room: number) {
  if (room < 3 || room > 5) return;
  c.save();
  c.textAlign = 'center';
  const text = (s: string, x: number, z: number, size: number, width: number, paint: string) => {
    c.save();
    c.translate(x, z);
    c.scale(0.01, 0.01);
    c.fillStyle = paint;
    c.font = '900 ' + Math.round(size * 100) + 'px Arial';
    c.fillText(s, 0, 0, width * 100);
    c.restore();
  };
  if (room === 3) {
    // Red lifeline to the rescue trolley, leading away from the hull split.
    for (const z of [-1.6, -0.39]) {
      c.fillStyle = '#ff593b';
      c.fillRect(-10.31, z, 16.3, 0.204);
      c.fillStyle = '#f8edd3ca';
      c.fillRect(-10.31, z + 0.217, 16.3, 0.071);
    }
    for (let i = 0; i < 8; i++) {
      const x = -9.16 + i * 1.72;
      c.beginPath();
      c.moveTo(x, -1.34);
      c.lineTo(x + 0.54, -0.933);
      c.lineTo(x, -0.531);
      c.strokeStyle = '#fff7df';
      c.lineWidth = 0.279;
      c.stroke();
    }
    c.fillStyle = '#d71c15dc';
    c.fillRect(4.9, 2.38, 4.52, 2.36);
    c.fillStyle = '#fff7e2';
    c.fillRect(5.2, 3.257, 1.66, 0.57);
    c.fillRect(5.75, 2.71, 0.56, 1.66);
    text('O₂', 8.05, 4.18, 1.75, 1.91, '#fff7e2');
    text('ΔP', -7.99, -5.62, 1.33, 2.91, '#ffd7bc');
    c.strokeStyle = '#ff8b38df';
    c.lineWidth = 0.15;
    for (const r of [4.38, 4.78]) {
      c.beginPath();
      c.arc(-11.82, -3, r, -1.49, 1.51);
      c.stroke();
    }
  } else if (room === 4) {
    for (const s of [-1, 1]) {
      const x = s * 2.35;
      c.fillStyle = '#f6b222ef';
      c.fillRect(x, -12, 0.155 * s, 18);
      c.fillRect(x + s * 0.29, -12, 0.061 * s, 18);
      for (let j = 0; j < 20; j++) c.fillRect(x + s * 0.38, -11.88 + j * 0.88, s * 0.197, 0.39);
    }
    for (const [x, z, id] of [
      [-6.55, -8.16, '01'],
      [7.39, -9.3, '02'],
      [3.14, -2.31, '03'],
      [-6.16, 4.41, '04'],
      [8.15, 0.85, '05'],
    ] as const) {
      c.strokeStyle = '#f4bf35eb';
      c.lineWidth = 0.152;
      c.strokeRect(x - 1.812, z - 1.33, 3.624, 2.66);
      c.fillStyle = '#f7aa18';
      c.fillRect(x - 1.89, z + 1.285, 1.81, 0.94);
      text(id, x - 0.975, z + 2.071, 0.91, 1.32, '#172a34');
    }
    text('12 t', 0, -8.666, 1.19, 3.16, '#ffe9b9cf');
  } else {
    for (const [x, z] of [
      [-7.53, -5.67],
      [4.61, -10.65],
      [8.38, -3.86],
      [-4.76, 1.8],
      [5.15, 6.33],
      [-7.5, 9.85],
    ]) {
      c.strokeStyle = '#85ecffdd';
      c.lineWidth = 0.139;
      c.strokeRect(x - 1.683, z - 1.284, 3.366, 2.568);
      text('-78°C', x, z + 2.36, 1.12, 2.91, '#b5f7ffef');
    }
    for (const s of [-1, 1]) {
      c.save();
      c.translate(s * 6.37, -1.07);
      c.strokeStyle = '#b8f5ffbf';
      c.lineWidth = 0.131;
      for (let j = 0; j < 6; j++) {
        c.rotate(Math.PI / 3);
        c.beginPath();
        c.moveTo(0, 0);
        c.lineTo(0, 1.245);
        c.moveTo(-0.419, 0.989);
        c.lineTo(0, 0.633);
        c.lineTo(0.419, 0.989);
        c.stroke();
      }
      c.restore();
    }
  }
  c.restore();
}
