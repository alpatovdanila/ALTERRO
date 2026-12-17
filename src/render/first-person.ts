import { MathUtils, type PerspectiveCamera } from 'three';

// Optional ?fps preview. Looking is independent of the suit's firing direction
// so switching targets never snaps the player's view around.
export class FirstPerson {
  private listeners = new AbortController();
  private pointer: number | null = null;
  private yaw = 0;
  private pitch = -0.16;
  private active = false;
  private original: { near: number; fov: number; order: PerspectiveCamera['rotation']['order'] };

  constructor(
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
        this.pitch = MathUtils.clamp(this.pitch - (e.clientY - y) * sensitivity, -1.2, 1.2);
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
    this.camera.fov = this.camera.aspect < 1 ? 92 : 68;
    this.camera.updateProjectionMatrix();
  }

  playing(active: boolean) {
    this.active = active;
    if (!active) this.pointer = null;
  }

  reset() {
    this.yaw = 0;
    this.pitch = -0.16;
    this.pointer = null;
  }

  orient(move: { x: number; z: number }) {
    const { x, z } = move;
    const c = Math.cos(this.yaw),
      s = Math.sin(this.yaw);
    move.x = c * x + s * z;
    move.z = c * z - s * x;
  }

  update(x: number, z: number, shake: number) {
    this.camera.position.set(x, 1.62 + shake * 0.25, z);
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }

  dispose() {
    this.listeners.abort();
    this.camera.near = this.original.near;
    this.camera.fov = this.original.fov;
    this.camera.rotation.reorder(this.original.order);
    this.camera.updateProjectionMatrix();
  }
}
