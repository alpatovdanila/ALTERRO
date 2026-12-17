import { weather } from './patina';
import { markEnemy } from './enemy-visibility';
import * as T from 'three';
import { loadModel } from './models';
import { FOREMEN, type EnemyDef } from '../data/enemies';
import { buildGlob } from './plasma';
import { contact, halo } from './kit';

export interface AnimRig {
  legL?: T.Object3D;
  legR?: T.Object3D;
  legL2?: T.Object3D;
  legR2?: T.Object3D;
  armL?: T.Object3D;
  armR?: T.Object3D;
  torso?: T.Object3D;
  head?: T.Object3D;
  extra?: T.Object3D;
  charge?: T.Object3D;
}

export interface BuiltMesh {
  root: T.Group;
  flashMats: T.MeshStandardMaterial[];
  eyeMats: T.MeshBasicMaterial[];
  rig: AnimRig;
}

const prototypes = new Map<string, T.Object3D>();
const skin = weather(new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.2, roughness: 0.54 }));
const uniform = weather(new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.08, roughness: 0.74 }));
const eye = new T.MeshBasicMaterial();
const deadLens = new T.MeshBasicMaterial({ color: 0x30150e });

// A severed joint no longer receives the actor's fading hit flash. Use the
// shared vertex-painted skin until the rig resets.
export function detachSkin(joint: T.Object3D) {
  joint.traverse((part) => {
    if (part instanceof T.Sprite) part.visible = false;
    if (part instanceof T.Mesh)
      part.material = part.material instanceof T.MeshBasicMaterial ? deadLens : skin;
  });
}

const joints = new Set(['head', 'torso', 'legL', 'legR', 'legL2', 'legR2', 'armL', 'armR', 'extra']);

export const graftedReady = loadModel('grafted').then(({ scene }) => {
  for (const body of scene.children) {
    const surface = body.name.startsWith('crew') ? uniform : skin;
    body.traverse((o) => {
      if (!(o instanceof T.Mesh)) return;
      o.material = o.material.name === 'Iris' ? eye : surface;
      o.castShadow = o.receiveShadow = true;
    });
    prototypes.set(body.name, body);
  }
});

export function fallenCrew(variant: number) {
  return prototypes.get('crew' + (variant % 3))!.clone();
}

// Joint names and bind offsets come from the Blender file. The same hierarchy
// drives walking, attack anticipation and detachable limbs in the physics sim.
function assembleEnemy(def: EnemyDef) {
  const root = new T.Group();
  const body = prototypes.get(def.fireTrail ? 'ram' : def.id)!.clone();
  body.scale.setScalar(def.behavior === 'boss' ? 1 : def.scale * (def.behavior === 'swarm' ? 1.18 : 1));
  root.add(body);
  contact(root, def.radius * 4.3);
  const rig: AnimRig = {};
  const paint = weather(skin.clone());
  markEnemy(paint, body, root);
  const lens = eye.clone();
  lens.color.setHex(def.eyeColor).multiplyScalar(1.95);
  body.traverse((o) => {
    const joint = o.name.split('_').pop()!;
    if (joint === 'sac') root.userData.sac = o;
    if (joints.has(joint)) rig[joint as keyof AnimRig] = o;
    if (o instanceof T.Mesh) {
      if (o.material === skin) o.material = paint;
      if (o.material === eye) o.material = lens;
    }
  });
  if (def.behavior === 'artillery') halo(rig.head!, def.eyeColor, 0, 0.69, 0, 1.46, 0.63);
  else if (rig.head) halo(rig.head, def.eyeColor, 0, 0.074, 0.34, 0.59, 0.31);
  if (def.behavior === 'boss') {
    paint.color.setHex(def === FOREMEN[1] ? 0x94c9ff : 0xffc97d);
    root.userData.stackL = new T.Vector3(-0.71, 3.06, -0.67);
    root.userData.stackR = new T.Vector3(0.71, 3.06, -0.67);
    halo(rig.torso!, def.eyeColor, 0, 1.21, 1.12, 2.4, 0.51);
  }
  if (def.fireTrail && rig.extra) {
    // Shared casting, distinct enamel and hot exhaust grilles. Their halos
    // are attached to the animated engine block, not to the deck.
    paint.color.setHex(def.bodyColor);
    for (const side of [-1, 1]) halo(rig.extra, 0xff6214, side * 0.164, 0.38, -0.045, 0.56, 0.95, 1.9);
  }
  if (def.behavior === 'ranged') {
    rig.charge = buildGlob();
    rig.charge.visible = false;
    root.add(rig.charge);
  }
  // Save bind transforms once. A detached joint may spend the rest of the
  // room in the physics world, so recycle the rig only after debris clears.
  const neutral = { ...rig };
  const bind = [...Object.values(rig), root.userData.sac as T.Object3D | undefined]
    .filter((o): o is T.Object3D => !!o)
    .map((o) => ({
      o,
      parent: o.parent!,
      position: o.position.clone(),
      quaternion: o.quaternion.clone(),
      scale: o.scale.clone(),
    }));
  return {
    root,
    rig,
    flashMats: [paint],
    eyeMats: [lens],
    release() {
      root.removeFromParent();
      root.rotation.set(0, 0, 0);
      root.scale.setScalar(1);
      root.visible = true;
      paint.emissive.set(0);
      lens.color.setHex(def.eyeColor).multiplyScalar(1.95);
      for (const b of bind) {
        if (b.o.parent !== b.parent) {
          b.parent.add(b.o);
          b.o.traverse((part) => {
            if (part instanceof T.Sprite) part.visible = true;
            if (part instanceof T.Mesh) part.material = part.material === deadLens ? lens : paint;
          });
        }
        b.o.position.copy(b.position);
        b.o.quaternion.copy(b.quaternion);
        b.o.scale.copy(b.scale);
      }
      Object.assign(rig, neutral);
      if (rig.charge) rig.charge.visible = false;
      pool(def).push(this);
    },
  };
}

// The same model id can have different armour and shared halo materials.
const rigs = new Map<EnemyDef, ReturnType<typeof assembleEnemy>[]>();
function pool(def: EnemyDef): ReturnType<typeof assembleEnemy>[] {
  let available = rigs.get(def);
  if (!available) rigs.set(def, (available = []));
  return available;
}

export function buildEnemy(def: EnemyDef) {
  return pool(def).pop() ?? assembleEnemy(def);
}
