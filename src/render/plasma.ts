import * as T from 'three';
import { halo, part } from './kit';
import { instrument } from './instruments';

// The shader reconstructs the ball's smooth front surface and depth from
// its radius. All charge, flight and mortar instances reuse this UV domain.
const orb = new T.PlaneGeometry(2, 2);
orb.name = 'Plasma';
function plasma(color: number, r: number) {
  const root = new T.Group();
  part(root, orb, instrument(color, 'plasma'), 0, 0, 0, r, r, r);
  halo(root, color, 0, 0, 0, 6.42 * r, 0.64);
  halo(root, color, 0, 0, 0, 8.48 * r, 0.36, 0.15);
  return root;
}

export const buildGlob = (scale = 1) => plasma(0x93f619, 0.18 * scale);
export const buildMortarOrb = () => plasma(0xff5414, 0.32);
export const buildGravelightOrb = (scale: number) => plasma(0x5aff94, 0.71 * scale);
