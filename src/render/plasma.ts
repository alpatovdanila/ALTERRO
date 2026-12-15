import * as T from 'three';
import { fieldGeo } from './geocache';
import { halo, part } from './kit';
import { instrument } from './instruments';

function plasma(color: number, r: number) {
  const root = new T.Group();
  part(root, fieldGeo(r), instrument(color, 'plasma'), 0, 0, 0);
  halo(root, color, 0, 0, 0, 6.42 * r, 0.64);
  halo(root, color, 0, 0, 0, 8.48 * r, 0.36, 0.15);
  return root;
}

export const buildGlob = (scale = 1) => plasma(0x93f619, 0.18 * scale);
export const buildMortarOrb = () => plasma(0xff5414, 0.32);
export const buildGravelightOrb = (scale: number) => plasma(0x5aff94, 0.71 * scale);
