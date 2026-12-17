import * as T from 'three';
import { Rng } from '../core/rng';
import type { RoomBuild } from './zones';
import { markStreet } from './street';
import { markCrew } from './crew-deck';

const tau = 2 * Math.PI;
type Fluid = 'oil' | 'water' | 'sap' | 'tea';
const residue = {
  oil: ['#302a34b3', '#0a0c12e0', '#887754ae'],
  water: ['#8cb0b56d', '#49697a91', '#d2e8d6cd'],
  sap: ['#80933c85', '#314421a1', '#bec56cc0'],
  tea: ['#a1502899', '#51200eae', '#713319cc'],
};

// Colour lives on the existing painted deck. A second, single-channel
// sheet carries physical response. 128 leaves the substrate unchanged,
// lower values recess and roughen the surface, higher values pool liquid.
export function paintTraces(c: CanvasRenderingContext2D, room: number, build: RoomBuild, density: number) {
  const scale = density / 2;
  const canvas = document.createElement('canvas');
  canvas.width = 24 * scale;
  canvas.height = 30 * scale;
  const response = canvas.getContext('2d', { willReadFrequently: true })!;
  response.setTransform(scale, 0, 0, scale, canvas.width / 2, canvas.height / 2);
  response.fillStyle = '#808080';
  response.fillRect(-12, -15, 24, 30);
  const rng = new Rng(18771 * room);
  const range = (a: number, b: number) => rng.range(a, b);
  const stroke = (p: Path2D, color: string, w: number, ctx = c) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.stroke(p);
  };
  const rect = (x: number, z: number, w: number, d: number, color: string) => {
    c.fillStyle = color;
    c.fillRect(x, z, w, d);
  };
  function deposit(x: number, z: number, w: number, h: number, r: number, fluid: Fluid) {
    const [rim, dark, chalk] = residue[fluid];
    const phase = range(0, tau);
    const shape = (radius: number, shift: number) => {
      const p = new Path2D();
      const points: [number, number][] = [];
      for (let j = 0; j < 108; j++) {
        const a = (j * tau) / 108;
        const k =
          radius *
          (1 +
            0.145 * Math.sin(3 * a + phase) +
            0.12 * Math.cos(5 * a + shift) +
            0.069 * Math.sin(11 * a - phase) +
            range(-0.035, 0.035));
        const u = (w * radius + Math.min(w, h * 1.25) * (k - radius)) * Math.cos(a);
        const v = (h * radius + Math.min(h, w * 1.25) * (k - radius)) * Math.sin(a);
        points.push([x + u * Math.cos(r) - v * Math.sin(r), z + u * Math.sin(r) + v * Math.cos(r)]);
      }
      for (let i = 0; i <= points.length; i++) {
        const [u, v] = points[i % points.length],
          [a, b] = points[(i + 1) % points.length];
        if (i === 0) p.moveTo((u + a) / 2, (v + b) / 2);
        else p.quadraticCurveTo(u, v, (u + a) / 2, (v + b) / 2);
      }
      p.closePath();
      return p;
    };
    const pool = shape(0.79, 0.56);
    const high = shape(1, 0.1);
    c.fillStyle = rim;
    c.fill(high);
    stroke(high, chalk, 0.035);
    c.fillStyle = dark;
    c.fill(pool);
    response.fillStyle = fluid === 'tea' ? '#bcbcbc' : '#fafafa';
    response.fill(pool);
    stroke(high, '#505050', 0.065, response);
    // Droplets that escaped the meniscus and the dried outer tidemark.
    for (let j = 0; j < 61; j++) {
      const a = range(0, tau),
        k = range(0.81, 1.6);
      const u = w * k * Math.cos(a),
        v = h * k * Math.sin(a);
      const drop = new Path2D();
      drop.arc(
        x + u * Math.cos(r) - v * Math.sin(r),
        z + u * Math.sin(r) + v * Math.cos(r),
        0.012 + rng.next() ** 3 * 0.079,
        0,
        tau,
      );
      c.fillStyle = j % 4 ? rim : dark;
      c.fill(drop);
      if (j % 4 === 0) response.fill(drop);
    }
  }

  function crack(x: number, z: number, length: number, angle: number, arms = 4) {
    // Continue each branch from the very same vertex, then expose a thin
    // edge of primer on just one side of the cut.
    const branch = (x: number, z: number, a: number, l: number, minor: boolean) => {
      const p = new Path2D();
      p.moveTo(x, z);
      const n = minor ? 6 : 14;
      for (let i = 1; i <= n; i++) {
        const dir = a + range(-0.76, 0.76);
        x += (Math.cos(dir) * l) / n;
        z += (Math.sin(dir) * l) / n;
        p.lineTo(x, z);
        if (!minor && (i === 6 || i === 9)) branch(x, z, a + (i === 6 ? -0.84 : 0.9), l * 0.34, true);
      }
      c.save();
      c.translate(0.02, 0.026);
      stroke(p, '#d8ba8796', minor ? 0.023 : 0.044);
      c.restore();
      stroke(p, '#08090be3', minor ? 0.026 : 0.059);
      stroke(p, '#111111', minor ? 0.04 : 0.077, response);
    };
    for (let i = 0; i < arms; i++)
      branch(x, z, angle + (tau * i) / arms + range(-0.28, 0.28), length * range(0.62, 1.2), false);
  }

  function tracks(x: number, z: number, angle: number, length: number, gauge: number, heavy = false) {
    c.save();
    c.translate(x, z);
    c.rotate(angle);
    for (const side of [-1, 1]) {
      const d = side * gauge;
      rect(0, d - 0.077, length, 0.154, '#0e1114a1');
      rect(0, d + 0.09, length, 0.036, '#c8af827c');
      for (let t = 0; t < length; t += heavy ? 0.29 : 0.142) {
        c.save();
        c.translate(t, d);
        c.rotate(0.23 * side);
        rect(0, -0.139, heavy ? 0.167 : 0.059, 0.278, rng.pick(['#0b0d0fd9', '#28211caf', '#1f1b1b8c']));
        c.restore();
      }
    }
    c.restore();
  }

  function steps(x: number, z: number, angle: number, count: number) {
    c.save();
    c.translate(x, z);
    c.rotate(angle);
    for (let i = 0; i < count; i++) {
      const side = i % 2 ? -1 : 1;
      c.save();
      c.translate(i * 0.594, side * 0.14 + range(-0.06, 0.06) + 0.17 * Math.sin(i * 0.62));
      c.rotate(side * range(0.04, 0.21));
      c.globalAlpha = 1 - (0.67 * i) / count;
      rect(-0.21, -0.087, 0.108, 0.174, '#0f1011d4');
      for (let j = 0; j < 4; j++) rect(-0.04 + j * 0.061, -0.096, 0.039, 0.192, '#191211cc');
      c.restore();
    }
    c.restore();
  }

  function box(x: number, z: number, w: number, d: number, color: string) {
    for (const s of [-1, 1])
      for (const t of [-1, 1]) {
        rect(x + s * w, z + t * d, -s * 0.76, -t * 0.105, color);
        rect(x + s * w, z + t * d, -s * 0.105, -t * 0.65, color);
      }
  }

  const arc = (x: number, z: number, r: number, start: number, end: number, color: string, w: number) => {
    const p = new Path2D();
    p.arc(x, z, r, start, end);
    stroke(p, color, w);
  };
  c.save();
  c.lineCap = response.lineCap = 'round';
  c.lineJoin = response.lineJoin = 'round';
  if (room === 6 || room === 7) markCrew(c, room);
  switch (room) {
    case 1: {
      const car = build.colliders[3];
      const side = Math.sign(car.x);
      markStreet(c, rng);
      for (const wheel of [-0.76, 0.76]) {
        const path = new Path2D();
        path.moveTo(car.x + 0.31 * side, car.z + wheel);
        path.bezierCurveTo(
          car.x + side * 2.64,
          car.z + wheel + 0.28,
          side * 2.35 + wheel,
          6.5,
          side * 2.19 + wheel,
          9.21,
        );
        stroke(path, '#171315ca', 0.172);
      }
      deposit(car.x - 0.74, car.z + 0.55, 1.45, 0.58, -0.54, 'oil');
      crack(car.x - 0.76, car.z, 2.4, 0.15);
      for (const index of [1, 4]) {
        const { x, z } = build.colliders[index];
        c.save();
        c.translate(x, z);
        for (let i = 0; i < 112; i++) {
          c.save();
          c.rotate(range(0, tau));
          rect(0.13, range(-0.16, 0.16), range(0.23, 1.42), range(0.012, 0.14), '#1c0c06a4');
          c.restore();
        }
        c.restore();
        crack(x, z, 2.41, 0.84, 3);
      }
      break;
    }
    case 2: {
      const bell = build.colliders[5],
        engine = build.colliders[0];
      tracks(bell.x, bell.z, 1.96, 7.3, 0.579, true);
      crack(bell.x, bell.z, 2.94, -0.44, 6);
      deposit(engine.x - 0.55, engine.z + 0.93, 2.49, 0.74, -1.21, 'oil');
      const rover = build.colliders[6];
      tracks(rover.x, rover.z, 1.7, 5.61, 0.71);
      break;
    }
    case 3:
      tracks(6.68, 1.27, 3.682, 4.14, 0.28);
      crack(-10.8, -3.1, 4.27, 0.1, 8);
      crack(-4.44, 6.13, 2.73, 0.65);
      for (let i = 0; i < 89; i++) {
        c.save();
        c.translate(-11.77, -2.83);
        c.rotate(range(-0.61, 0.82));
        rect(
          0.3,
          range(-0.71, 0.71),
          range(1.7, 6.7),
          range(0.021, 0.083),
          i % 3 ? '#130e0a9c' : '#cbb68a72',
        );
        c.restore();
      }
      break;
    case 4:
      for (const [j, o] of build.colliders.slice(0, 6).entries()) {
        box(o.x - 0.41, o.z + 0.44, 1.62, 1.28, '#e5ad4bd6');
        for (let k = 0; k < 8; k++)
          rect(o.x - 1.6 + k * 0.119, o.z + 1.84, 0.069, 0.17 + ((k + j) % 3) * 0.07, '#e1ce94bb');
      }
      tracks(3.76, 8.14, -0.57, 5.83, 0.47);
      tracks(3.76, 8.14, Math.PI - 0.57, 3.74, 0.342);
      deposit(-6, -5.7, 1.46, 0.63, 0.54, 'oil');
      break;
    case 5:
      deposit(5.42, 7.39, 2.43, 0.95, 0.52, 'water');
      crack(-4, -10.51, 3.56, 1.42, 6);
      crack(-9, -10.35, 2.31, 0.16);
      tracks(-7.1, -10.7, 1.4, 3.97, 0.45, true);
      break;
    case 6:
      steps(-2.87, 2.66, 0.47, 15);
      steps(5.5, -11.18, 2.48, 10);
      for (const [x, z] of [
        [-2.1, 1.29],
        [3.85, 1.42],
        [-11, 1.4],
      ]) {
        deposit(x, z, 0.58, 0.34, 0.19, 'tea');
        arc(x + 0.43, z + 0.32, 0.26, 0.18, 5.78, '#472515cb', 0.037);
      }
      break;
    case 7:
      deposit(4.21, 2.48, 2.91, 0.73, -0.63, 'tea');
      for (const cup of build.floorCups ?? [])
        arc(cup.x + 0.44, cup.z - 0.24, 0.136, cup.yaw, cup.yaw + 5.73, '#80461fcc', 0.041);
      crack(3.39, 5.29, 1.78, -0.47);
      deposit(-6.83, -12.88, 1.83, 0.34, 0.06, 'water');
      break;
    case 8:
      deposit(-3.64, 4.91, 2.73, 1.15, 0.297, 'sap');
      deposit(-5.84, 8.64, 1.45, 0.93, -0.33, 'water');
      deposit(5.48, 1.19, 1.6, 0.68, 0.28, 'sap');
      crack(-4.8, 4.67, 1.64, 0.18, 3);
      for (let i = 0; i < 160; i++) {
        const bed = rng.pick([
          [-4.8, 8.56],
          [-3.55, -1.56],
          [4.13, 0.5],
          [3.95, 9.76],
        ]);
        c.beginPath();
        c.ellipse(bed[0] + range(-3, 3), bed[1] + range(-1.93, 2.19), 0.115, 0.037, range(0, tau), 0, tau);
        c.fillStyle = rng.pick(['#536124d6', '#894b1bb2', '#939629b5']);
        c.fill();
      }
      break;
    case 9: {
      const drive = build.colliders.find((o) => o.r === 1.25)!;
      // Service envelopes are stencilled around the moving shafts.
      for (const [x, z] of [
        [-6.5, -10.5],
        [6.5, -10.5],
        [1.83, 4.5],
        [drive.x, -3],
      ]) {
        const brass = '#edaf4bbf';
        arc(x, z, 2.1, 0, tau, brass, 0.055);
        for (let i = 0; i < 36; i++) {
          c.save();
          c.translate(x, z);
          c.rotate((i * tau) / 36);
          rect(-0.063, 1.77, 0.126, i % 3 ? 0.18 : 0.32, brass);
          c.restore();
        }
      }
      deposit(drive.x + 0.49, -2.12, 2.11, 1.09, -0.59, 'oil');
      deposit(2.84, 5.55, 2.16, 0.74, 0.36, 'oil');
      steps(drive.x + 0.69, -2.26, -0.77, 9);
      break;
    }
    case 10:
      for (const x of [-3.82, 0, 3.82]) {
        const z = x === 0 ? -7.3 : 2.78;
        for (let i = 0; i < 33; i++) {
          c.save();
          c.translate(x, z);
          c.rotate((i * tau) / 33);
          c.transform(1, 0, -0.43, 1, 0, 0);
          rect(0.814, 2.02, 0.16, 0.29, '#f8c45bcb');
          c.restore();
        }
      }
      deposit(-3.87, 7.91, 2.38, 0.912, 0.34, 'oil');
      crack(-3.61, 7.18, 2.94, 1.71);
      for (let i = 0; i < 16; i++)
        arc(
          1.75,
          -3,
          range(1.37, 1.78),
          range(-0.74, 0.72),
          range(1.83, 3.2),
          i % 3 ? '#201419c0' : '#c5824b96',
          range(0.018, 0.067),
        );
      crack(3.26, -2.82, 1.92, 0.17, 3);
      break;
    case 11:
      for (const z of [-8.5, -1, 7]) {
        for (const sign of [-1, 1]) {
          const x = sign * 9.34;
          c.save();
          c.translate(x, z + 1.79);
          arc(0, 0, 0.81, 0, tau, '#b3fbf9c9', 0.046);
          for (let i = 0; i < 6; i++) {
            rect(-0.039, 0, 0.078, 0.647, '#dcfffcec');
            for (const k of [-1, 1]) {
              c.save();
              c.translate(0, 0.334);
              c.rotate(0.83 * k);
              rect(-0.026, 0, 0.052, 0.281, '#dcfffceb');
              c.restore();
            }
            c.rotate(tau / 6);
          }
          c.restore();
        }
      }
      for (const { kind, pos } of build.vents) {
        if (kind !== 'steam') continue;
        const tower = Math.abs(pos.z) > 12;
        deposit(
          pos.x,
          pos.z + (tower ? -0.46 * Math.sign(pos.z) : 0.93),
          tower ? 0.8 : 1.04,
          tower ? 0.77 : pos.z > 0 ? 1.37 : 1.97,
          0.085 * pos.z,
          'water',
        );
      }
      break;
    case 12:
      for (let j = 0; j < 3; j++) {
        const a = (tau * j) / 3 + Math.PI * 0.346;
        c.lineCap = 'butt';
        arc(0, -7, 4.14, a, a + 1.047, '#ffc24da9', 1.56);
        arc(0, -7, 5.25, a - 0.14, a + 1.19, '#ffb643df', 0.089);
        c.lineCap = 'round';
      }
      crack(7, -3, 3.86, 0.13, 9);
      tracks(3.41, 9.81, -1.84, 3.66, 0.14);
      for (const x of [-3.5, 3.5]) {
        arc(x, 7.74, 0.79, 0, tau, '#eac160ba', 0.064);
        arc(x, 7.74, 0.093, 0, tau, '#eac160ba', 0.12);
        for (let i = 0; i < 3; i++)
          arc(x, 7.74, 0.46, (i * tau) / 3, (i * tau) / 3 + 0.89, '#efc261bc', 0.32);
      }
      break;
    case 13:
      for (const r of [2.41, 2.56, 3.19]) arc(0, -4, r, 0, tau, '#264f6dc9', 0.04);
      for (let i = 0; i < 72; i++) {
        c.save();
        c.translate(0, -4);
        c.rotate((i * tau) / 72);
        rect(-0.032, 2.59, 0.064, i % 6 ? 0.15 : 0.45, '#234463ce');
        c.restore();
      }
      for (const x of [-0.088, 0.053]) rect(x, -13, 0.036, 10, '#906d36d8');
      for (const r of [1.12, 1.46]) arc(5.52, 5.33, r, 0.96, 2.97, '#322c30b2', 0.058);
      crack(5.33, 6.61, 1.51, 0.06, 3);
      break;
    case 14:
      // Ordnance silhouettes give both live racks a clear orientation.
      for (const [x, z] of [
        [-5.29, 4.2],
        [6.48, 6.6],
        [-6.8, -5.7],
        [5.2, -3.48],
      ]) {
        c.save();
        c.translate(x, z);
        c.rotate(-x * 0.061);
        const color = z > 0 ? '#ffd998cc' : '#aaa7a895';
        for (const s of [-1, 1]) {
          for (let i = 0; i < 8; i++) rect(-1.3 + i * 0.338, s * 1.22, 0.16, 0.113, color);
        }
        c.translate(-0.83, 1.78);
        c.beginPath();
        for (const [u, v] of [
          [0, 0],
          [0.41, -0.159],
          [1.17, -0.159],
          [1.51, -0.283],
          [1.51, 0.283],
          [1.17, 0.159],
          [0.41, 0.159],
        ])
          c.lineTo(u, v);
        c.fillStyle = color;
        c.fill();
        rect(0.39, -0.17, 0.09, 0.34, '#16171bd8');
        c.restore();
      }
      for (const x of [-8.66, -4.81, 6.12]) {
        for (const s of [-1, 1]) rect(x + s * 0.83, -12, 0.055, 6.3, '#ebd3a9ad');
        for (let j = 0; j < 16; j++)
          rect(x - 0.82, -11.46 + j * 0.31, j % 4 ? 0.17 : 0.46, 0.051, '#ffd3a9a2');
      }
      for (const o of build.explosives ?? []) box(o.x, o.z, 1.91, 1.53, '#dc7a3aaf');
      crack(-6.51, -5.31, 2.84, 0.42, 5);
      break;
    case 15:
      for (const s of [-1, 1]) {
        tracks(3.43 * s, -13.6, Math.PI / 2 + s * 0.19, 8.62, 0.51, true);
        for (const z of [-8, 0, 8]) crack(10.49 * s, z, 3.4, 0.55, 6);
        for (let i = 0; i < 55; i++)
          arc(
            0,
            0,
            range(5.9, 6.63),
            i * 0.123,
            i * 0.123 + range(0.062, 0.226),
            i % 3 ? '#2a141397' : '#ffae4ab5',
            0.083,
          );
      }
  }
  c.restore();

  const { width, height } = canvas;
  const src = response.getImageData(0, 0, width, height).data;
  const pixels = new Uint8Array(width * height);
  for (let i = 0; i < pixels.length; i++) pixels[i] = src[i * 4];
  const map = new T.DataTexture(pixels, width, height, T.RedFormat);
  map.flipY = true;
  map.generateMipmaps = true;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  return map;
}
