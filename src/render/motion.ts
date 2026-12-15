import { Camera, Group, Mesh, Object3D, Quaternion, Scene, Vector3 } from 'three';

class Pose {
  object: Object3D | null = null;
  position = new Vector3();
  rotation = new Quaternion();
  endPosition = new Vector3();
  endRotation = new Quaternion();
  moved = false;
}

// Fixed 60 Hz simulation, variable display rate. Only interpolate dynamic
// scene roots. Joint animation and collision tests always see the true pose.
// Never blend a teleport, a room change, or a recycled object across the map.
export class Motion {
  private samples: Pose[] = [];
  private count = 0;

  reset() {
    for (let i = 0; i < this.count; i++) this.samples[i].object = null;
    this.count = 0;
  }
  private remember(object: Object3D) {
    const sample = (this.samples[this.count] ??= new Pose());
    this.count++;
    sample.object = object;
    sample.position.copy(object.position);
    sample.rotation.copy(object.quaternion);
  }

  capture(scene: Scene, camera: Camera) {
    this.reset();
    this.remember(camera);
    for (const o of scene.children) {
      if (o.visible && o.matrixAutoUpdate && (o instanceof Group || o instanceof Mesh)) this.remember(o);
    }
  }

  blend(alpha: number) {
    for (let i = 0; i < this.count; i++) {
      const s = this.samples[i],
        o = s.object!;
      const d = s.position.distanceToSquared(o.position);
      s.moved = (i === 0 || !!o.parent) && d < 4 && (d > 0 || !s.rotation.equals(o.quaternion));
      if (!s.moved) continue;
      s.endPosition.copy(o.position);
      s.endRotation.copy(o.quaternion);
      o.position.lerpVectors(s.position, s.endPosition, alpha);
      o.quaternion.slerpQuaternions(s.rotation, s.endRotation, alpha);
    }
  }

  restore() {
    for (let i = 0; i < this.count; i++) {
      const s = this.samples[i];
      if (!s.moved) continue;
      s.object!.position.copy(s.endPosition);
      s.object!.quaternion.copy(s.endRotation);
    }
  }
}
