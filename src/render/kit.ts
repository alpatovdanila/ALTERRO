import { weather } from './patina';
import * as T from 'three';
import { casting } from './forge';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const up = new T.Vector3(0, 1, 0);
const surfaces = new Map<string, T.Material>();

export function metal(color: number, roughness = 0.56, metalness = 0.62) {
  const key = [color, roughness, metalness].join('/');
  let m = surfaces.get(key);
  if (!m) {
    m = weather(new T.MeshStandardMaterial({ color, roughness, metalness }));
    surfaces.set(key, m);
  }
  return m;
}

export function light(color: number, intensity = 2) {
  const key = 'l' + color + '/' + intensity;
  let m = surfaces.get(key);
  if (!m) {
    m = new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(intensity) });
    surfaces.set(key, m);
  }
  return m;
}

type Surface = T.Material | number;
export function part(
  parent: T.Object3D,
  geometry: T.BufferGeometry,
  surface: Surface,
  x: number,
  y: number,
  z: number,
  w = 1,
  h = 1,
  d = 1,
) {
  const m = new T.Mesh(geometry, typeof surface === 'number' ? metal(surface) : surface);
  m.position.set(x, y, z);
  m.scale.set(w, h, d);
  m.castShadow = m.receiveShadow = m.material instanceof T.MeshStandardMaterial;
  parent.add(m);
  return m;
}

export function group(parent: T.Object3D, x = 0, y = 0, z = 0) {
  const g = new T.Group();
  parent.add(g);
  g.position.set(x, y, z);
  return g;
}

// Match tessellation to the visible span. Keep thin rails and brackets
// on one shared casting so an entire room can instance them together.
export function panelName(w: number, h: number, d: number) {
  if (Math.min(w, h, d) <= 0.185 || Math.max(w, h, d) < 0.64) return 'Trim';
  return h > 2 * Math.max(w, d) ? 'Girder' : 'Deck';
}

export function spindleName(r: number, h: number) {
  if (h < r) return r <= 0.31 ? 'Washer' : 'Coupling';
  return r < 0.22 ? 'Stem' : 'Spindle';
}

export function panel(
  parent: T.Object3D,
  mat: Surface,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
) {
  return part(parent, casting(panelName(w, h, d)), mat, x, y, z, w, h, d);
}

export function spindle(
  parent: T.Object3D,
  mat: Surface,
  x: number,
  y: number,
  z: number,
  r: number,
  h: number,
) {
  return part(parent, casting(spindleName(r, h)), mat, x, y, z, 2 * r, h, 2 * r);
}
export function rod(
  parent: T.Object3D,
  mat: Surface,
  r: number,
  start: T.Vector3Tuple,
  end: T.Vector3Tuple,
  tip = false,
) {
  const [x, y, z] = start;
  const [a, b, c] = end;
  const dir = new T.Vector3(a - x, b - y, c - z);
  const m = part(
    parent,
    casting(tip ? 'Blade' : spindleName(r, dir.length())),
    mat,
    (x + a) / 2,
    (y + b) / 2,
    (z + c) / 2,
    2 * r,
    dir.length(),
    2 * r,
  );
  if (tip) m.material.side = T.DoubleSide;
  m.quaternion.setFromUnitVectors(up, dir.normalize());
  return m;
}

// Bake only rigid components. Pivots, lights and interactive objects remain
// separate. Geometry belongs to the resulting group, materials stay shared.
export function bake(root: T.Group) {
  root.updateWorldMatrix(true, true);
  const inv = root.matrixWorld.clone().invert();
  const batches = new Map<T.Material, T.BufferGeometry[]>();
  root.traverse((o) => {
    if (!(o instanceof T.Mesh)) return;
    const geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    geo.applyMatrix4(new T.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    let batch = batches.get(o.material);
    if (!batch) batches.set(o.material, (batch = []));
    batch.push(geo);
  });
  root.clear();
  for (const [mat, geometries] of batches) {
    const mesh = part(root, mergeGeometries(geometries), mat, 0, 0, 0);
    mesh.userData.ownedGeometry = true;
  }
}

// A smooth radial falloff used for both contact shadows and light scatter.
function falloff() {
  const n = 128;
  const data = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const r = Math.hypot(((i % n) + 0.5) / n - 0.5, (Math.floor(i / n) + 0.5) / n - 0.5) * 2;
    data.set([255, 255, 255, Math.round(255 * Math.max(0, 1 - r * r) ** 4)], i * 4);
  }
  const map = new T.DataTexture(data, n, n);
  map.magFilter = map.minFilter = T.LinearFilter;
  map.needsUpdate = true;
  return map;
}

export const spot = falloff();
const shadow = new T.MeshBasicMaterial({
  map: spot,
  color: 0x020306,
  depthWrite: false,
  transparent: true,
  opacity: 0.85,
});
const quad = new T.PlaneGeometry(1, 1);
export function contact(parent: T.Object3D, size: number) {
  const m = part(parent, quad, shadow, 0, 0.028, 0, size, size * 0.86);
  m.rotation.x = -Math.PI / 2;
  m.layers.set(1);
  m.renderOrder = 2;
}

export function halo(
  parent: T.Object3D,
  color: number,
  x: number,
  y: number,
  z: number,
  size: number,
  strength = 0.5,
  aspect = 1,
) {
  const key = 'h' + color + '/' + strength;
  let mat = surfaces.get(key) as T.SpriteMaterial | undefined;
  if (!mat) {
    mat = new T.SpriteMaterial({
      map: spot,
      color,
      blending: T.AdditiveBlending,
      fog: false,
      transparent: true,
      depthWrite: false,
      opacity: strength,
    });
    surfaces.set(key, mat);
  }
  const m = new T.Sprite(mat);
  m.position.set(x, y, z);
  m.scale.set(size, size * aspect, 1);
  m.layers.set(1);
  parent.add(m);
  return m;
}

// Preserve authored indexed geometry when a casting occurs hundreds of
// times. Only the translation, orientation and scale vary between fittings.
export function instanceFittings(root: T.Group) {
  const batches = new Map<string, T.Mesh[]>();
  root.updateWorldMatrix(true, true);
  const local = root.matrixWorld.clone().invert();
  root.traverse((o) => {
    if (!(o instanceof T.Mesh)) return;
    const k = o.geometry.id + '/' + o.material.id;
    let group = batches.get(k);
    if (!group) batches.set(k, (group = []));
    group.push(o);
  });
  root.clear();
  const transform = new T.Matrix4();
  for (const parts of batches.values()) {
    const src = parts[0];
    const m = new T.InstancedMesh(src.geometry, src.material, parts.length);
    // The thin pressed strips and ground chips sit flush against a larger
    // caster. Retain contact shading without drawing every chip twice.
    m.castShadow = src.castShadow && !['Scree', 'Sliver', 'Trim'].includes(src.geometry.name);
    m.receiveShadow = src.receiveShadow;
    for (let i = 0; i < parts.length; i++)
      m.setMatrixAt(i, transform.multiplyMatrices(local, parts[i].matrixWorld));
    m.computeBoundingSphere();
    root.add(m);
  }
}
