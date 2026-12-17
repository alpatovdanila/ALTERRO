import * as T from 'three';
import { panelName, spindleName } from './kit';
import { casting } from './forge';

// The floorplans specify envelope dimensions in metres. Only detailed
// Blender castings go into these envelopes. Tiny lit inserts stay full size.
const cache = new Map<string, T.BufferGeometry>();
function shared(key: string, build: () => T.BufferGeometry) {
  const existing = cache.get(key);
  if (existing) return existing;
  const g = build();
  g.computeBoundingSphere();
  cache.set(key, g);
  return g;
}
export function plateGeo(width: number, height: number, depth: number) {
  return shared(['p', width, height, depth].join('/'), () => {
    const name =
      height <= 2 * Math.max(width, depth) &&
      Math.min(width, height, depth) > 0.34 &&
      Math.max(width, height, depth) < 5
        ? 'Hatch'
        : panelName(width, height, depth);
    const g = casting(name).clone().scale(width, height, depth);
    g.userData = { panel: { width, height, depth } };
    return g;
  });
}
export function spindleGeo(radiusTop: number, radiusBottom: number, height: number, _detail?: number) {
  return shared(['s', radiusTop, radiusBottom, height].join('/'), () => {
    const g = casting(spindleName(Math.max(radiusTop, radiusBottom), height)).clone();
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const d = 2 * T.MathUtils.lerp(radiusBottom, radiusTop, y + 0.5);
      p.setXYZ(i, d * p.getX(i), y * height, d * p.getZ(i));
    }
    g.userData = { spindle: { radiusTop, radiusBottom, height } };
    // The positions no longer occupy the cloned unit cylinder's bounds.
    g.computeBoundingBox();
    if (radiusBottom !== radiusTop) g.computeVertexNormals();
    return g;
  });
}

export function fieldGeo(r: number) {
  return shared('flux' + r, () => casting('Flux').clone().scale(r, r, r));
}

export function raceGeo(r: number, tube: number) {
  return shared(['race', r, tube].join('/'), () => {
    const g = casting('Race').clone(),
      p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        rad = Math.hypot(x, y);
      const k = (r + 10 * tube * (rad - 1)) / rad;
      p.setXYZ(i, x * k, y * k, p.getZ(i) * 10 * tube);
    }
    return g;
  });
}
export function rockGeo(variant: number) {
  const id = 'Cliff' + (Math.abs(variant) % 6);
  return shared(id, () => casting(id).clone().scale(2, 1.56, 2));
}
