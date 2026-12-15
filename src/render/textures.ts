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
  t.anisotropy = 2;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function pbrSet(name: string): TexSet {
  const base = 'pbr/' + name + '/' + name + '_';
  return {
    map: tex(base + 'color_1k.png', true),
    roughnessMap: tex(base + 'roughness_1k.png'),
    normalMap: tex(base + 'normal_gl_1k.png'),
    aoMap: tex(base + 'ambient_occlusion_1k.png'),
  };
}

// The scans pack occlusion and roughness into red and green respectively.
// Both samplers use one GPU texture. All detail projections have metric UVs.
function scan(name: string): TexSet {
  const base = 'pbr/recovery/' + name + '_';
  const arm = tex(base + 'arm_1k.jpg');
  return {
    map: tex(base + 'diff_1k.jpg', true),
    normalMap: tex(base + 'nor_gl_1k.jpg'),
    roughnessMap: arm,
    aoMap: arm,
  };
}

function loadLibrary() {
  return {
    deck: pbrSet('metal_plates_01'),
    tile: pbrSet('concrete_tiles_01'),
    panel: pbrSet('metal_01'),
    rock: pbrSet('cliff_rocks_03'),
    ground: scan('brown_mud_03'),
    steel: scan('metal_plate_02'),
    grit: scan('concrete_floor_02'),
    rust: tex('pbr/recovery/rusty_metal_04_diff_1k.jpg', true),
    oxideNormal: tex('pbr/recovery/rusty_metal_04_nor_gl_1k.jpg'),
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
