import * as T from 'three';
import { casting } from './forge';
import { light, spot } from './kit';
import { preparePool, changed } from './instances';

// Keep each pooled simulation root for Motion's interpolated transform.
// Its only render cost is one entry in the shared streams below.
export class Bolt extends T.Group {
  readonly tint: T.Color;
  constructor(color: number) {
    super();
    this.tint = new T.Color(color);
  }
}

const streak = casting('Flare')
  .clone()
  .scale(0.15, 1.24, 0.15)
  .rotateX(-Math.PI / 2)
  .translate(0, 0, -0.54);
const core = casting('Flux').clone().scale(0.068, 0.071, 0.15);
const glow = new T.PlaneGeometry(0.89, 0.89);
const halo = new T.MeshBasicMaterial({
  map: spot,
  blending: T.AdditiveBlending,
  fog: false,
  transparent: true,
  depthWrite: false,
  opacity: 0.73,
});
const capacity = 512;

class Batch {
  readonly trail = new T.InstancedMesh(streak, light(0xffffff, 3.8), capacity);
  readonly tip = new T.InstancedMesh(core, light(0xfffee6, 6), capacity);
  readonly light = new T.InstancedMesh(glow, halo, capacity);
  constructor(scene: T.Scene) {
    preparePool(this.trail);
    this.tip.instanceMatrix = this.trail.instanceMatrix;
    this.light.instanceColor = this.trail.instanceColor;
    this.light.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.light.layers.set(1);
    for (const mesh of [this.trail, this.tip, this.light]) {
      mesh.frustumCulled = mesh.matrixAutoUpdate = false;
      mesh.count = 0;
      scene.add(mesh);
    }
  }

  finish(count: number, recolor: boolean) {
    this.trail.count = this.tip.count = this.light.count = count;
    changed(this.trail.instanceMatrix, 0, count);
    changed(this.light.instanceMatrix, 0, count);
    if (recolor) changed(this.trail.instanceColor!, 0, count);
  }
}

export class Bolts {
  private batches: Batch[];
  private billboard = new T.Matrix4();
  private position = new T.Vector3();

  constructor(private scene: T.Scene) {
    this.batches = [new Batch(scene)];
  }

  draw(camera: T.Camera) {
    this.billboard.makeRotationFromQuaternion(camera.quaternion);
    let page = 0,
      batch = this.batches[0],
      count = 0,
      recolor = false;
    for (const bolt of this.scene.children) {
      if (!(bolt instanceof Bolt) || !bolt.visible) continue;
      if (count === capacity) {
        batch.finish(count, recolor);
        batch = this.batches[++page] ??= new Batch(this.scene);
        count = 0;
        recolor = false;
      }
      const m = bolt.matrixWorld;
      batch.trail.setMatrixAt(count, m);
      const colors = batch.trail.instanceColor!;
      if (
        colors.getX(count) !== Math.fround(bolt.tint.r) ||
        colors.getY(count) !== Math.fround(bolt.tint.g) ||
        colors.getZ(count) !== Math.fround(bolt.tint.b)
      ) {
        batch.trail.setColorAt(count, bolt.tint);
        recolor = true;
      }
      this.position.set(0, 0, -0.074).applyMatrix4(m);
      batch.light.setMatrixAt(count, this.billboard.setPosition(this.position));
      count++;
    }
    batch.finish(count, recolor);
    for (let i = page + 1; i < this.batches.length; i++) this.batches[i].finish(0, false);
  }
}
