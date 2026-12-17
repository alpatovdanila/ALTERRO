import * as T from 'three';
import { grain } from './grain';
import { group, instanceFittings } from './kit';

// The brass pictograms are part of the floor. Keep the route numbers,
// spill marks and footprints on the same canvas as the rest of the ship.
export function markCrew(c: CanvasRenderingContext2D, room: number) {
  c.save();
  const galley = room === 7;
  const ink = galley ? '#1e453eda' : '#edc68bc9';
  const trim = galley ? '#6c3727ad' : '#e5b16b8c';
  const line = (x: number, z: number, u: number, v: number, t: number) => {
    c.beginPath();
    c.moveTo(x, z);
    c.lineTo(u, v);
    c.lineWidth = t;
    c.stroke();
  };
  if (galley) {
    c.strokeStyle = trim;
    // The paint is rubbed through at the head of the queue.
    for (const x of [-9.9, -4.06]) {
      line(x, -10.65, x, -12.58, 0.086);
      for (let j = 0; j < 4; j++) line(x + (x < -7 ? 0.12 : -0.12), -11 - j * 0.44, x, -11 - j * 0.44, 0.05);
    }
    for (const x of [-9, -7, -5]) {
      line(x - 0.53, -12.47, x + 0.53, -12.47, 0.077);
      for (const s of [-1, 1]) line(x + s * 0.11, -11.72, x + s * 0.125, -12.02, 0.124);
    }
    // A mosaic plate, fork and knife set in a brass rim.
    c.translate(0, 4.35);
    const circle = (r: number) => {
      c.beginPath();
      c.arc(0, 0, r, 0, Math.PI * 2);
    };
    c.fillStyle = '#efe2bfc1';
    circle(1.32);
    c.fill();
    c.strokeStyle = trim;
    circle(1.37);
    c.lineWidth = 0.065;
    c.stroke();
    c.strokeStyle = ink;
    circle(1.26);
    c.lineWidth = 0.034;
    c.stroke();
    circle(0.592);
    c.lineWidth = 0.091;
    c.stroke();
    circle(0.437);
    c.lineWidth = 0.026;
    c.stroke();
    line(-0.844, -0.296, -0.844, 0.65, 0.096);
    line(-0.953, -0.214, -0.737, -0.214, 0.091);
    for (const x of [-0.953, -0.844, -0.737]) line(x, -0.61, x, -0.21, 0.055);
    line(0.842, 0.646, 0.842, -0.58, 0.107);
    c.fillStyle = ink;
    c.beginPath();
    c.moveTo(0.84, -0.63);
    c.quadraticCurveTo(0.685, -0.41, 0.7, 0.035);
    c.lineTo(0.84, 0.035);
    c.fill();
    for (let i = 0; i < 48; i++) {
      c.rotate(Math.PI / 24);
      line(1.155, 0, 1.204, 0, 0.032);
    }
  } else {
    c.strokeStyle = trim;
    for (const side of [-1, 1]) {
      for (let k = -29; k <= 29; k++) {
        const x = side * 1.262,
          z = k * 0.49;
        line(x, z - 0.08, x + side * 0.083, z, 0.032);
        line(x, z + 0.08, x + side * 0.083, z, 0.032);
      }
    }
    // A woven bed and crescent between the two runs of bunks.
    c.translate(0, 4.98);
    c.strokeStyle = ink;
    for (const x of [-0.918, 0.918]) line(x, x < 0 ? -0.374 : -0.064, x, 0.426, 0.129);
    line(-0.88, 0.18, 0.89, 0.18, 0.117);
    line(-0.704, -0.025, -0.453, -0.025, 0.149);
    line(-0.205, -0.038, 0.64, -0.038, 0.243);
    c.fillStyle = ink;
    c.beginPath();
    c.arc(0.206, -0.608, 0.324, -0.97, 1.012, true);
    c.arc(0.34, -0.608, 0.273, 1.385, -1.385, false);
    c.fill('evenodd');
    c.strokeStyle = trim;
    line(-0.86, 0.726, 0.86, 0.726, 0.032);
  }
  c.restore();
}

const box = new T.BoxGeometry(1, 1, 1);
const white = finish(0xf4e4c1, 0.87, 0, grain.fabric),
  oak = finish(0x71442b, 0.61, 0, grain.timber);
const iron = finish(0x343338, 0.52, 0.71),
  trim = finish(0xb78d55, 0.34, 0.86, grain.brushed);
const wine = finish(0x863a27, 0.92, 0, grain.fabric),
  petrol = finish(0x205261, 0.86, 0, grain.fabric);
function finish(color: number, roughness: number, metalness: number, substrate: number = grain.casting) {
  const mat = new T.MeshStandardMaterial({ color, roughness, metalness });
  mat.userData.substrate = substrate;
  return mat;
}

function slat(
  parent: T.Group,
  mat: T.Material,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
) {
  const obj = new T.Mesh(box, mat);
  obj.scale.set(w, h, d);
  obj.position.set(x, y, z);
  obj.castShadow = obj.receiveShadow = true;
  parent.add(obj);
  return obj;
}

// Raised fabric, screen-printed enamel and paper share the same physically
// lit material path. Each print is generated once and reused on cached decks.
function print(w: number, h: number, paint: (c: CanvasRenderingContext2D) => void, fabric = false) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  paint(canvas.getContext('2d')!);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  const mat = finish(0xffffff, fabric ? 0.92 : 0.46, 0, fabric ? grain.fabric : grain.glaze);
  mat.map = texture;
  return mat;
}
const pillow = new T.SphereGeometry(1, 10, 6);
{
  const p = pillow.attributes.position;
  const fold = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), 0.485);
  for (let i = 0; i < p.count; i++)
    p.setXYZ(i, fold(p.getX(i)) * 0.214, fold(p.getY(i)) * 0.081, fold(p.getZ(i)) * 0.351);
  pillow.computeVertexNormals();
}
const drape = new T.PlaneGeometry(1, 1, 18, 3);
{
  const p = drape.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i);
    const fold = Math.cos(x * 40);
    p.setXYZ(
      i,
      x * (1 - 0.067 * y),
      y - 0.021 * (0.5 - y) * fold,
      0.033 * fold + 0.008 * Math.sin(10 * x + 6 * y),
    );
  }
  drape.computeVertexNormals();
}
function striped(bg: string) {
  const m = print(
    256,
    256,
    (c) => {
      c.fillStyle = bg;
      c.fillRect(0, 0, 256, 256);
      c.fillStyle = '#fff0c5';
      for (const y of [10, 219, 239]) c.fillRect(0, y, 256, 4);
      c.fillStyle = '#df9d61';
      c.fillRect(0, 226, 256, 8);
      c.fillStyle = '#19232764';
      for (let j = 0; j < 18; j++) c.fillRect(j * 15, 0, 1, 256);
    },
    true,
  );
  m.side = T.DoubleSide;
  return m;
}
const screens = [striped('#1d4b52'), striped('#943a24')];
const berthLabels = Array.from({ length: 8 }, (_, i) =>
  print(128, 64, (c) => {
    c.fillStyle = i < 4 ? '#9f4b24' : '#174551';
    c.fillRect(0, 0, 128, 64);
    c.fillStyle = '#fff2ca';
    c.font = 'bold 47px Arial';
    c.textAlign = 'center';
    c.fillText('B' + (8 - i).toString().padStart(2, '0'), 64, 49);
  }),
);
const placard = new T.PlaneGeometry(1, 1);
export function bunkDetails(tubs: T.Group, bunk: T.Group, i: number, turns: number[]) {
  const kit = group(tubs, bunk.position.x, 0, bunk.position.z);
  kit.rotation.y = bunk.rotation.y;
  for (let j = 0; j < 2; j++) {
    const cushion = new T.Mesh(pillow, white);
    cushion.position.set(-0.769, 0.771 + j * 0.9, 0);
    cushion.rotation.y = turns[j];
    cushion.castShadow = cushion.receiveShadow = true;
    kit.add(cushion);
  }
  // Drawers are deliberately shallow to clear the ladder. A drawer left
  // ajar and a packed case mark the two bunks cleared in haste.
  const vacated = i === 1 || i === 7;
  for (const s of [-1, 1]) {
    const z = vacated && s === 1 ? 0.146 : 0;
    slat(kit, oak, s * 0.492, 0.228, z, 0.955, 0.343, 0.882);
    slat(kit, iron, s * 0.492, 0.232, z + 0.454, 0.251, 0.092, 0.026);
    slat(kit, trim, s * 0.492, 0.243, z + 0.477, 0.152, 0.025, 0.02);
  }
  slat(kit, iron, 0, 0.02825, 0, 1.978, 0.0565, 0.813);
  // A gathered dark-out curtain on the lower bunk. The top rail is
  // beyond the rolled edge of the blanket, on the sleeper's outer side.
  const width = [1.49, 0.31, 0.93, 0.58, 1.41, 0.87, 0.61, 0.26][i];
  const curtain = new T.Mesh(drape, screens[i % 2]);
  curtain.position.set(-1.039 + width * 0.5, 0.993, 0.568);
  curtain.scale.set(width, 0.688, 1);
  curtain.castShadow = curtain.receiveShadow = true;
  kit.add(curtain);
  slat(kit, trim, 0, 1.35, 0.567, 2.29, 0.032, 0.039);
  slat(kit, iron, -0.29, 1.836, 0.57, 1.67, 0.065, 0.044);
  for (const x of [-1.12, 0.54]) slat(kit, iron, x, 1.63, 0.57, 0.047, 0.378, 0.043);
  slat(kit, iron, -0.29, 1.43, 0.57, 1.71, 0.133, 0.046);
  slat(kit, trim, -0.31, 1.829, 0.596, 1.234, 0.014, 0.008);
  // The headboard is replaced with an articulated lamp on three bunks.
  if (!vacated && i !== 4) {
    slat(kit, iron, -1.141, 1.723, 0, 0.054, 0.374, 0.973);
    slat(kit, trim, -1.123, 1.926, 0, 0.125, 0.032, 1.031);
    slat(kit, iron, -1.12, 1.84, 0.517, 0.047, 0.046, 0.065);
  }
  const badge = new T.Mesh(placard, berthLabels[i]);
  badge.scale.set(0.36, 0.18, 1);
  slat(kit, iron, -0.86, 1.797, 0.595, 0.364, 0.184, 0.006);
  badge.position.set(-0.86, 1.797, 0.599);
  kit.add(badge);
  if (!vacated) {
    // A towel folded over the rail, worn darker at the centre.
    const towel = i % 2 ? white : wine;
    slat(kit, towel, 0.195, 1.705, 0.612, 0.306, 0.327, 0.026);
    slat(kit, towel, 0.195, 1.877, 0.584, 0.306, 0.017, 0.082);
    slat(kit, i % 2 ? wine : white, 0.195, 1.581, 0.627, 0.306, 0.016, 0.004);
  }
}
export function batchCrew(g: T.Group) {
  instanceFittings(g);
}

const checker = print(
  256,
  256,
  (c) => {
    c.fillStyle = '#efe1ad';
    c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 256; i += 64) {
      c.fillStyle = '#af291bc2';
      c.fillRect(i, 0, 32, 256);
      c.fillRect(0, i, 256, 32);
      c.fillStyle = '#8c2f25b9';
      for (let j = 0; j < 4; j++) {
        c.fillRect(i + 6 * j, 0, 1, 256);
        c.fillRect(0, i + 6 * j, 256, 1);
      }
    }
  },
  true,
);
checker.map!.wrapS = checker.map!.wrapT = T.RepeatWrapping;
checker.map!.repeat.set(7.5, 1.3);
const hem = checker.clone();
hem.map = checker.map!.clone();
hem.map.repeat.y = 0.26;
const plate = new T.LatheGeometry(
  [
    new T.Vector2(0.003, 0),
    new T.Vector2(0.106, 0),
    new T.Vector2(0.15, 0.046),
    new T.Vector2(0.14, 0.052),
    new T.Vector2(0.099, 0.018),
    new T.Vector2(0.003, 0.018),
  ],
  10,
);
const porcelain = finish(0xfaf3d9, 0.25, 0, grain.glaze),
  soup = finish(0xc15b27, 0.23, 0, grain.glaze);
const disc = new T.CylinderGeometry(0.132, 0.124, 0.006, 10);
const spoon = new T.CylinderGeometry(0.039, 0.039, 0.008, 7);
const scrap = new T.CylinderGeometry(0.03, 0.033, 0.031, 6);
const menu = print(1536, 256, (c) => {
  c.fillStyle = '#143633';
  c.fillRect(0, 0, 1536, 256);
  c.fillStyle = '#ffdc8c';
  c.font = 'bold 54px Arial';
  c.textAlign = 'center';
  for (let j = 0; j < 3; j++) {
    const x = 256 + j * 512;
    c.fillStyle = '#ffdc8c';
    c.fillText(['SOUP', 'HOT MEALS', 'TEA'][j], x, 213);
    c.fillStyle = '#f8efd1';
    c.strokeStyle = '#f8efd1';
    c.lineWidth = 9;
    if (j === 1) {
      c.beginPath();
      c.arc(x, 124, 80, Math.PI, 0);
      c.fill();
      c.fillRect(x - 104, 130, 208, 10);
      c.fillRect(x - 7, 29, 14, 18);
      c.fillStyle = '#b46131';
      c.fillRect(x - 50, 87, 9, 25);
    } else {
      c.beginPath();
      c.ellipse(x, 77, j === 0 ? 94 : 60, 59, 0, 0, Math.PI);
      c.fill();
      if (j === 2) {
        c.beginPath();
        c.arc(x + 51, 86, 24, -0.3, 1.75);
        c.stroke();
      }
      c.fillRect(x - 41, 130, 82, 10);
      c.lineWidth = 6;
      for (const s of [-1, 0, 1]) {
        c.beginPath();
        c.moveTo(x + 31 * s, 59);
        c.bezierCurveTo(x + 31 * s + 19, 40, x + 31 * s - 16, 40, x + 31 * s, 19);
        c.stroke();
      }
    }
    if (j < 2) c.fillRect(x + 253, 26, 3, 200);
  }
  c.strokeStyle = '#c0995c';
  c.lineWidth = 6;
  c.strokeRect(7, 7, 1522, 242);
});
menu.emissiveMap = menu.map;
menu.emissive.setHex(0xffffff);
menu.emissiveIntensity = 0.42;
menu.roughness = 0.91;

function setting(kit: T.Group, x: number, z: number, full: boolean, angle: number) {
  const place = group(kit, x, 0.783, z);
  place.rotation.y = angle;
  slat(place, iron, 0, 0.012, 0, 0.601, 0.024, 0.401);
  const dish = new T.Mesh(plate, porcelain);
  dish.position.set(-0.073, 0.024, 0);
  dish.castShadow = dish.receiveShadow = true;
  place.add(dish);
  if (full) {
    const fill = new T.Mesh(disc, soup);
    fill.position.set(-0.073, 0.067, 0);
    place.add(fill);
    for (const s of [-1, 1]) {
      const pea = new T.Mesh(scrap, s > 0 ? white : petrol);
      pea.position.set(-0.074 + s * 0.046, 0.081, s * 0.027);
      place.add(pea);
    }
  }
  slat(place, white, 0.184, 0.028, 0, 0.153, 0.008, 0.307);
  slat(place, trim, 0.184, 0.038, 0.03, 0.021, 0.012, 0.178);
  const head = new T.Mesh(spoon, trim);
  head.position.set(0.184, 0.038, -0.092);
  head.scale.z = 1.28;
  place.add(head);
}

export function tableside(settings: T.Group, hall: T.Group, length: number, broken: boolean) {
  const kit = group(settings, hall.position.x, 0, hall.position.z);
  kit.rotation.y = hall.rotation.y;
  if (broken) {
    // The last place slipped forward when the table tore free.
    const fallen = group(kit, 0, -0.783, 0);
    setting(fallen, -1.34, 0.491, false, -0.27);
    setting(fallen, 0.74, 0.36, false, 0.49);
    for (let i = 0; i < 8; i++) {
      const fragment = new T.Mesh(scrap, i % 2 ? white : wine);
      fragment.position.set(0.41 + 0.51 * Math.sin(7.1 * i), 0.016, -0.87 - 0.13 * Math.cos(i));
      kit.add(fragment);
    }
    return;
  }
  // Cotton gingham falls over the long sides. Keep the hanging edge
  // separate from the table top to preserve the folds at each end.
  slat(kit, checker, 0, 0.779, 0, length, 0.008, 1);
  for (const side of [-1, 1]) {
    slat(kit, hem, 0, 0.682, 0.505 * side, length, 0.202, 0.01);
    slat(kit, trim, 0, 0.42, 1.247 * side, length, 0.026, 0.008);
  }
  for (const i of [-2, -1, 0, 1]) {
    const side = i % 2 ? -1 : 1;
    setting(kit, i, side * 0.252, i === 1 || i === -2, (side < 0 ? Math.PI : 0) + Math.sin(i) * 0.044);
  }
}
export function serving(kit: T.Group) {
  // Backlit menu supported by two counter posts behind the copper urns.
  for (const s of [-1, 1]) slat(kit, trim, -6.8 + s * 2.51, 1.487, -14.172, 0.066, 0.974, 0.066);
  slat(kit, iron, -6.8, 2.489, -14.16, 5.87, 1.03, 0.161);
  const label = new T.Mesh(placard, menu);
  label.position.set(-6.8, 2.489, -14.077);
  label.scale.set(5.72, 0.953, 1);
  kit.add(label);
  for (const x of [-4.02, -6.1, -8.1]) {
    for (let j = 0; j < 5; j++) {
      const stacked = new T.Mesh(plate, porcelain);
      stacked.position.set(x, 1 + j * 0.027, -13.68);
      stacked.receiveShadow = true;
      kit.add(stacked);
    }
  }
  slat(kit, wine, -6.8, 0.91, -13.148, 6.31, 0.082, 0.022);
}
