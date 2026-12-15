import * as T from 'three';
import { casting, model } from './forge';
import { fieldGeo, raceGeo } from './geocache';
import { halo, light, part } from './kit';
import type { BuiltMesh } from './grafted';

export { buildPlayer } from './crusader';
export { buildEnemy, type BuiltMesh, type AnimRig } from './grafted';

export const buildExplosiveBarrel = () => model('Fuel');
export const buildSmallProp = (kind: 'crate' | 'cup' | 'canister') =>
  model({ crate: 'Crate', cup: 'Cup', canister: 'Canister' }[kind]);

const streak = casting('Flare')
  .clone()
  .scale(0.15, 1.24, 0.15)
  .rotateX(-Math.PI / 2);
export function buildBolt(color = 0xffdf8a) {
  const g = new T.Group();
  part(g, streak, light(color, 3.8), 0, 0, -0.54);
  part(g, casting('Flux'), light(0xfffee6, 6), 0, 0, 0, 0.068, 0.071, 0.15);
  halo(g, color, 0, 0, -0.074, 0.89, 0.73);
  return g;
}

function plasma(color: number, r: number) {
  const root = new T.Group();
  part(root, fieldGeo(r), light(color, 2.6), 0, 0, 0);
  part(root, casting('Flux'), light(0xfffee6, 3), 0, r * 0.5, r * 0.51, r * 0.53, r * 0.53, r * 0.53);
  halo(root, color, 0, 0, 0, 6 * r, 0.82);
  halo(root, color, 0, 0, 0, 9 * r, 0.5, 0.21);
  return root;
}

export const buildGlob = (scale = 1) => plasma(0x93f619, 0.18 * scale);
export const buildMortarOrb = () => plasma(0xff5414, 0.32);
export const buildGravelightOrb = (scale: number) => plasma(0x5aff94, 0.71 * scale);

const moteGeo = casting('Sliver').clone().scale(0.19, 0.35, 0.19);
export function buildXpMote() {
  const m = new T.Mesh(moteGeo, light(0xffbd36, 3.5));
  halo(m, 0xffb637, 0, 0, 0, 1.05, 0.44);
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
