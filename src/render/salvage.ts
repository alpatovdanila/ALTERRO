import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const assets = ['Nacelle', 'Fracture', 'Rover', 'Crucible', 'Orchid'] as const;
type Salvage = (typeof assets)[number];
const models = new Map<Salvage, T.Object3D>();

export const salvageReady = new GLTFLoader()
  .loadAsync(import.meta.env.BASE_URL + 'models/salvage.glb')
  .then(({ scene }) => {
    for (const name of assets) {
      const original = scene.getObjectByName(name);
      if (!original) throw new Error('Missing salvage model ' + name);
      original.traverse((o) => {
        if (!(o instanceof T.Mesh)) return;
        o.castShadow = o.receiveShadow = true;
        if (name === 'Orchid') o.material.side = T.DoubleSide;
      });
      models.set(name, original);
    }
  });

export function salvage(parent: T.Group, name: Salvage, x: number, y: number, z: number, yaw = 0) {
  const instance = models.get(name)!.clone();
  instance.position.set(x, y, z);
  instance.rotation.order = 'YXZ';
  instance.rotation.y = yaw;
  parent.add(instance);
  return instance;
}
