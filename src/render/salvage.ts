import { ribbing } from './textures';
import { weatherParts } from './patina';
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
type Salvage = (typeof assets)[number];
const models = new Map<Salvage, T.Object3D>();

export const salvageReady = loadModel('salvage').then(({ scene }) => {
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
        const position=o.geometry.attributes.position;
        const uv=new T.BufferAttribute(new Float32Array(2*position.count),2);
        for(let i=0;i<position.count;i++){
          const y=position.getY(i);
          uv.setXY(i,.5, y<.55 || y>2 ? .4 : (y-.56)/.133);
        }
        o.geometry.setAttribute('uv',uv);
        o.material=o.material.clone();
        o.material.map=ribbing(.96);
      }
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
