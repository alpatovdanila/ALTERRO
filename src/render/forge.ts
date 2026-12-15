import { weatherParts } from './patina';
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const library = new Map<string, T.Object3D>();
const castings = new Map<string, T.BufferGeometry>();

export const forgeReady = new GLTFLoader()
  .loadAsync(import.meta.env.BASE_URL + 'models/forge.glb')
  .then(({ scene }) => {
    scene.traverse(weatherParts);
    for (const node of scene.children) {
      node.traverse((o) => {
        if (o instanceof T.Mesh) o.castShadow = o.receiveShadow = true;
      });
      library.set(node.name, node);
    }
  });

export function model(name: string, surfaces?: Record<string, T.Material>) {
  const instance = library.get(name)!.clone();
  if (surfaces)
    instance.traverse((o) => {
      if (o instanceof T.Mesh && surfaces[o.material.name]) o.material = surfaces[o.material.name];
    });
  return instance;
}

// Map the authored surface to the cover plan. Preserve split normals on the
// machined edges and use the dominant face for UV projection on cut stone.
export function casting(name: string) {
  let geo = castings.get(name);
  if (geo) return geo;
  const source = library.get(name);
  if (!(source instanceof T.Mesh)) throw Error('Missing casting ' + name);
  geo = source.geometry.clone() as T.BufferGeometry;
  if (name !== 'Race' && name !== 'Flux') {
    geo.center();
    const size = geo.boundingBox!.getSize(new T.Vector3());
    geo.scale(1 / (size.x || 1), 1 / (size.y || 1), 1 / (size.z || 1));
  }
  const p = geo.attributes.position,
    n = geo.attributes.normal;
  const uv = new T.BufferAttribute(new Float32Array(p.count * 2), 2);
  for (let i = 0; i < p.count; i++) {
    const x = Math.abs(n.getX(i)),
      y = Math.abs(n.getY(i)),
      z = Math.abs(n.getZ(i));
    if (name === 'Flux')
      uv.setXY(i, 0.5 + Math.atan2(p.getX(i), p.getZ(i)) / (2 * Math.PI), p.getY(i) * 0.5 + 0.5);
    else if (y >= x && y >= z) uv.setXY(i, p.getX(i) + 0.5, 0.5 - p.getZ(i));
    else uv.setXY(i, 0.5 + (x > z ? p.getZ(i) : p.getX(i)), p.getY(i) + 0.5);
  }
  geo.setAttribute('uv', uv);
  geo.name = name;
  castings.set(name, geo);
  return geo;
}

// Separate floor grid for continuous deck-space shading and decal placement.
export function deck(width: number, height: number) {
  const geom = new T.BufferGeometry();
  const vertices = [],
    texcoords = [],
    indices = [];
  const nx = Math.ceil(width / 2),
    ny = Math.ceil(height / 2);
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) {
      const u = i / nx,
        v = j / ny;
      vertices.push((u - 0.5) * width, (v - 0.5) * height, 0);
      texcoords.push(u, v);
      if (i === nx || j === ny) continue;
      const a = j * (nx + 1) + i,
        b = a + nx + 1;
      indices.push(a, a + 1, b, b, a + 1, b + 1);
    }
  geom.setIndex(indices);
  geom.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geom.setAttribute('uv', new T.Float32BufferAttribute(texcoords, 2));
  geom.computeVertexNormals();
  return geom;
}
