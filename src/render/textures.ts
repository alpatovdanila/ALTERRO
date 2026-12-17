import * as THREE from 'three';

export interface TexSet {
  map: THREE.Texture;
  roughnessMap: THREE.Texture;
  normalMap: THREE.Texture;
  aoMap?: THREE.Texture;
}

const manager = new THREE.LoadingManager();
const loader = new THREE.TextureLoader(manager);

let resolveReady: (() => void) | null = null;
let settled = false;
/** resolves once every queued texture finished loading (boot awaits this) */
export const texturesReady = new Promise<void>((r) => {
  resolveReady = r;
});
manager.onLoad = () => {
  if (!settled) {
    settled = true;
    resolveReady?.();
  }
};
manager.onError = (url) => console.error('texture failed:', url);

function tex(path: string, srgb = false): THREE.Texture {
  const t = loader.load(path);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// One copy of the packed normal/cavity tiles serves armour and ship fittings.
export let trimAtlas: THREE.Texture;
export const trimReady = new THREE.TextureLoader()
  .loadAsync(import.meta.env.BASE_URL + 'models/armor.webp?rev=3')
  .then((t) => {
    t.flipY = false;
    t.anisotropy = 4;
    trimAtlas = t;
  });

// One cross-section of a cable sheath or copper winding. The pattern
// repeats along the length of the surface instead of modelling each ridge.
export function ribbing(depth: number) {
  const size = 32,
    pixels = new Uint8Array(4 * size);
  for (let i = 0; i < size; i++) {
    const t = (i + 0.5) / size;
    const value =
      255 * Math.min(1, 1 - depth * (1 - Math.sin(t * Math.PI) ** 1.4) + 0.17 * Math.sin(2 * t * Math.PI));
    pixels.fill(Math.max(0, value), 4 * i, 4 * i + 3);
    pixels[4 * i + 3] = 255;
  }
  const map = new THREE.DataTexture(pixels, 1, size);
  map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.needsUpdate = true;
  return map;
}

// ARM stores occlusion in red and roughness in green. Three reads those
// channels directly, so both samplers can share one linear texture.
function pbrSet(name: string): TexSet {
  const base = 'pbr/' + name + '/';
  const finish = tex(base + 'ar.avif');
  finish.format = THREE.RGFormat;
  return {
    map: tex(base + 'color.avif', true),
    normalMap: tex(base + 'normal.avif'),
    roughnessMap: finish,
    aoMap: finish,
  };
}

function loadLibrary() {
  const microstructure = tex('pbr/grain.avif');
  // The tile addresses in grainAt start at the first scan line.
  microstructure.flipY = false;
    // Armour and weathering sample only the two tangent offsets.
    const oxideNormal = tex('pbr/recovery/rusty_metal_04/normal.avif');
    oxideNormal.format = THREE.RGFormat;
  return {
    finishes: tex('pbr/finishes.avif?rev=2', true),
    relief: tex('pbr/relief.avif?rev=2'),
    microstructure,
    deck: pbrSet('metal_plates_01'),
    tile: pbrSet('concrete_tiles_01'),
    panel: pbrSet('metal_01'),
    rock: pbrSet('cliff_rocks_03'),
    ground: pbrSet('recovery/brown_mud_03'),
    grit: pbrSet('recovery/concrete_floor_02'),
    rust: tex('pbr/recovery/rusty_metal_04/color.avif', true),
    oxideNormal,
  };
}
let library: ReturnType<typeof loadLibrary> | undefined;
export function getTexLib() {
  return (library ??= loadLibrary());
}

/**
 * textured standard material for props: clones the set's maps (cheap — shares
 * image data) so per-prop repeat doesn't fight the floor's.
 *
 * Memoized by every parameter: identical props (same kind/color/finish/tiling)
 * share ONE material AND one clone-set of textures. Cargo rooms alone drop from
 * ~78 texture clones to a handful. Safe — these materials are never mutated.
 */
const texturedCache = new Map<string, THREE.MeshStandardMaterial>();
export function texturedStd(
  kind: 'deck' | 'panel' | 'rock',
  color: number,
  rough: number,
  metal: number,
  repeat = 1,
  repeatY = repeat, // NEVER stretch: big non-square faces tile per-axis
): THREE.MeshStandardMaterial {
  const key = `${kind}|${color}|${rough}|${metal}|${repeat}|${repeatY}`;
  const hit = texturedCache.get(key);
  if (hit) return hit;
  const set = getTexLib()[kind];
  const map = set.map.clone();
  const roughnessMap = set.roughnessMap.clone();
  const normalMap = set.normalMap.clone();
  for (const t of [map, roughnessMap, normalMap]) {
    t.repeat.set(repeat, repeatY);
    t.needsUpdate = true;
  }
  const mat = new THREE.MeshStandardMaterial({
    map,
    roughnessMap,
    normalMap,
    normalScale: new THREE.Vector2(0.5, 0.5),
    color,
    roughness: rough,
    metalness: metal,
  });
  // The scanned metal already contains the colour of the bare stock.
  // Reapply tint as paint with retained mid-tones on its raised surfaces.
  if (kind !== 'rock') mat.color.multiplyScalar(2.4);
  else mat.userData.substrate = 5;
  texturedCache.set(key, mat);
  return mat;
}

/** a pack sprite loaded as a plain texture (fog sheets, decal alpha) */
export function spriteTex(name: string, pixelArt = false): THREE.Texture {
  const t = loader.load(`particles/${name}.png`);
  t.colorSpace = THREE.SRGBColorSpace;
  if (pixelArt) {
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestFilter;
  }
  return t;
}
