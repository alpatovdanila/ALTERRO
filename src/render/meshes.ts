import * as T from 'three';
import { casting, model } from './forge';
import { fieldGeo, raceGeo } from './geocache';
import { halo, light, part } from './kit';
import type { BuiltMesh } from './grafted';

export { buildGlob, buildMortarOrb, buildGravelightOrb } from './plasma';
export { buildPlayer } from './crusader';
export { buildEnemy, type BuiltMesh, type AnimRig } from './grafted';

export const buildExplosiveBarrel = () => model('Fuel');
export const buildSmallProp = (kind: 'crate' | 'cup' | 'canister') =>
  model({ crate: 'Crate', cup: 'Cup', canister: 'Canister' }[kind]);

// A coin-sized crystal. A small glint keeps it readable at phone resolution.
const moteGeo = casting('Sliver').clone().scale(0.032, 0.038, 0.032);
export function buildXpMote() {
  const m = new T.Mesh(moteGeo, light(0xffbd36, 3.5));
  halo(m, 0xffb637, 0, 0, 0, 0.27, 0.64);
  return m;
}
export function buildOrb() {
  const m = new T.Group();
  const vial = model('Vial');
  vial.position.y = -0.14;
  m.add(vial);
  halo(m, 0xff282c, 0, 0, 0, 1.36, 0.63);
  return m;
}
export function buildCasket(): BuiltMesh {
  const root = new T.Group();
  root.add(model('Casket'));
  return { root, rig: {}, flashMats: [], eyeMats: [] };
}

const horizon = raceGeo(1, 0.052);
export function buildSingularity(scale: number) {
  const root = new T.Group();
  part(root, fieldGeo(0.71 * scale), light(0x000000), 0, 0, 0);
  for (const s of [-1, 1]) {
    part(root, horizon, light(0xb275ff, 2.8), 0, 0, 0, scale, scale, scale).rotation.set(
      1.37,
      s * 0.48,
      s * 0.63,
    );
  }
  halo(root, 0x9b4dea, 0, 0, 0, 4.4 * scale, 1.25);
  return root;
}
