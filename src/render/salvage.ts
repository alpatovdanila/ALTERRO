import { ribbing } from './textures';
import { paintedCasting, weatherParts } from './patina';
import * as T from 'three';
import { loadModel } from './models';

const assets = [
  'Nacelle',
  'Fracture',
  'Rover',
  'Crucible',
  'Orchid',
  'Isolator',
  'Condenser',
  'ServiceBreach',
] as const;
const props = [
  'CinderTree',
  'Hatchback',
  'DropBell',
  'AirCart',
  'LiftTruck',
  'CryoCrate',
  'Quilt',
  'KitBag',
  'TeaUrn',
  'Supper',
  'Heliotrope',
  'Governor',
  'Impeller',
  'Shroud',
  'Chiller',
  'LeadCase',
  'ControlRod',
  'NavStand',
  'Meridian',
  'Globe',
  'HotRound',
  'ColdRound',
  'LoadClaw',
  'Sleeve',
  'Plunger',
  'Manometer',
  'BunkLamp',
  'StreetBin',
  'StreetLamp',
  'DuctRotor',
  'DuctGrille',
  'HullRib',
  'Rime',
  'Parachute',
] as const;
type Salvage = (typeof assets)[number] | (typeof props)[number];
const models = new Map<Salvage, T.Object3D>();

const propsReady = loadModel('aftermath').then(({ scene }) => {
  const material = paintedCasting();
  for (const name of props) {
    const mesh = scene.getObjectByName(name);
    if (!(mesh instanceof T.Mesh) || !mesh.geometry.attributes.color || !mesh.geometry.attributes.uv)
      throw Error('Missing painted casting ' + name);
    mesh.material = material;
    mesh.castShadow = mesh.receiveShadow = true;
    models.set(name, mesh);
  }
});

const wreckReady = loadModel('salvage').then(({ scene }) => {
  scene.traverse(weatherParts);
  for (const name of assets) {
    const original = scene.getObjectByName(name);
    if (!original) throw new Error('Missing salvage model ' + name);
    original.traverse((o) => {
      if (!(o instanceof T.Mesh)) return;
      o.castShadow = o.receiveShadow = true;
      if (name === 'Isolator' && o.material.name === 'Winding') {
        // The small copper caps share a mesh with the coil. Give caps
        // a constant sample so the windings end at the housing.
        const position = o.geometry.attributes.position;
        const uv = new T.BufferAttribute(new Float32Array(2 * position.count), 2);
        for (let i = 0; i < position.count; i++) {
          const y = position.getY(i);
          uv.setXY(i, 0.5, y < 0.55 || y > 2 ? 0.4 : (y - 0.56) / 0.133);
        }
        o.geometry.setAttribute('uv', uv);
        o.material = o.material.clone();
        o.material.map = ribbing(0.96);
      }
      if (name === 'Orchid') o.material.side = T.DoubleSide;
    });
    models.set(name, original);
  }
});

export const salvageReady = Promise.all([propsReady, wreckReady]);

export function salvage(parent: T.Group, name: Salvage, x: number, y: number, z: number, yaw = 0) {
  const instance = models.get(name)!.clone();
  instance.position.set(x, y, z);
  instance.rotation.order = 'YXZ';
  instance.rotation.y = yaw;
  parent.add(instance);
  return instance;
}
