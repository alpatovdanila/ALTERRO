import { MathUtils, type PerspectiveCamera } from 'three';
import { HALF_D, HALF_W, sweep } from '../game/arena';
import type { Collider } from './zones';

// Both player views look independently of the suit's firing direction
// so switching targets never snaps the player's view around.
export class PlayerCamera {
  private listeners = new AbortController();
  private pointer: number | null = null;
  private yaw = 0;
  private pitch = -0.16;
  private reach = 1;
  private cover: readonly Collider[] = [];
  private active = false;
  private original: { near: number; fov: number; order: PerspectiveCamera['rotation']['order'] };

  constructor(
    readonly mode: 'fps' | 'ots',
    private camera: PerspectiveCamera,
    canvas: HTMLCanvasElement,
  ) {
    this.original = { near: camera.near, fov: camera.fov, order: camera.rotation.order };
    camera.near = 0.08;
    this.resize();
    const options = { signal: this.listeners.signal };
    let x = 0,
      y = 0;
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        if (!this.active || this.pointer !== null || e.button !== 0) return;
        if (e.pointerType === 'touch' && e.clientY >= innerHeight / 2) return;
        this.pointer = e.pointerId;
        canvas.setPointerCapture(e.pointerId);
        x = e.clientX;
        y = e.clientY;
      },
      options,
    );
    canvas.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerId !== this.pointer) return;
        const sensitivity = Math.PI / Math.max(1, Math.min(innerWidth, innerHeight));
        this.yaw -= (e.clientX - x) * sensitivity;
        const pitch = this.pitch - (e.clientY - y) * sensitivity;
        this.pitch = MathUtils.clamp(pitch, -1.2, this.mode === 'ots' ? 0.5 : 1.2);
        x = e.clientX;
        y = e.clientY;
      },
      options,
    );
    canvas.addEventListener(
      'lostpointercapture',
      (e) => {
        if (e.pointerId === this.pointer) this.pointer = null;
      },
      options,
    );
  }

  resize() {
    this.pointer = null;
    const portrait = this.camera.aspect < 1;
    this.camera.fov = this.mode === 'ots' ? (portrait ? 86 : 62) : portrait ? 92 : 68;
    this.camera.updateProjectionMatrix();
  }

  playing(active: boolean) {
    this.active = active;
    if (!active) this.pointer = null;
  }

  reset(cover: readonly Collider[] = []) {
    this.yaw = 0;
    this.pitch = this.mode === 'ots' ? -0.22 : -0.16;
    this.cover = cover;
    this.reach = 1;
    this.pointer = null;
  }

  orient(move: { x: number; z: number }) {
    const { x, z } = move;
    const c = Math.cos(this.yaw),
      s = Math.sin(this.yaw);
    move.x = c * x + s * z;
    move.z = c * z - s * x;
  }

  update(dt: number, x: number, z: number, shake: number) {
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    const pos = this.camera.position;
    const eye = 1.62 + shake * 0.25;
    if (this.mode === 'fps') {
      pos.set(x, eye, z);
      return;
    }

    // Swing the right shoulder and the trailing distance together, including
    // the sideways offset in collision checks when orbiting beside a wall.
    const portrait = this.camera.aspect < 1;
    pos.set(portrait ? 0.45 : 0.92, 0.12, portrait ? 2.45 : 2.15).applyQuaternion(this.camera.quaternion);
    const pad = 0.22;
    let limit = 1;
    if (pos.x) limit = Math.min(limit, (HALF_W - pad - Math.sign(pos.x) * x) / Math.abs(pos.x));
    if (pos.z) limit = Math.min(limit, (HALF_D - pad - Math.sign(pos.z) * z) / Math.abs(pos.z));
    for (const o of this.cover) {
      limit = Math.min(limit, sweep(x, z, pos.x, pos.z, o.x, o.z, o.r + pad));
    }
    // Pull in immediately, lifting over the backpack. Ease back out after
    // the obstruction clears so walking past a corner doesn't jerk the view.
    this.reach = Math.min(limit, MathUtils.damp(this.reach, 1, 10, dt));
    pos.multiplyScalar(this.reach);
    pos.x += x;
    pos.y += eye + (1 - this.reach) * 0.68;
    pos.z += z;
  }

  dispose() {
    this.listeners.abort();
    this.camera.near = this.original.near;
    this.camera.fov = this.original.fov;
    this.camera.rotation.reorder(this.original.order);
    this.camera.updateProjectionMatrix();
  }
}
