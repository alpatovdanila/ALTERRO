// Keep device detection stable across rotation and gamepad connections.
export const touchDevice = matchMedia('(pointer: coarse)').matches;

// Pointer capture lets the thumb leave the lower half once the stick is
// engaged. A second contact can use the charged ability without taking it.
export class TouchControls {
  x = 0;
  z = 0;
  private active = false;
  private owner: number | null = null;
  private originX = 0;
  private originY = 0;
  private radius = 0;
  private tap: number | null = null;
  private stick = document.getElementById('joystick')!;
  private thumb = this.stick.firstElementChild as HTMLElement;
  private ability = document.getElementById('dread-wrap')!;

  constructor(activate: () => void) {
    const host = document.getElementById('canvas-host')!;
    const field = document.getElementById('app')!;
    // Chrome can consume the next menu tap as the end of a native fling
    // when a drag crosses into a pause. Only the two stick surfaces opt out.
    const suppressGesture = (e: TouchEvent) => {
      if (this.active && e.cancelable) e.preventDefault();
    };
    host.addEventListener('touchstart', suppressGesture, { passive: false });
    this.ability.addEventListener('touchstart', suppressGesture, { passive: false });
    field.addEventListener('pointerdown', (e) => {
      if (!this.active || e.pointerType !== 'touch' || e.clientY < innerHeight / 2) return;
      const onRing = this.ability.contains(e.target as Node);
      if (!onRing && !host.contains(e.target as Node)) return;
      if (onRing && this.tap === null) this.tap = e.pointerId;
      if (this.owner !== null && this.tap !== e.pointerId) return;
      field.setPointerCapture(e.pointerId);
      if (this.owner !== null) return;
      this.owner = e.pointerId;
      this.originX = e.clientX;
      this.originY = e.clientY;
      this.radius = Math.min(64, Math.max(40, Math.min(innerWidth, innerHeight) * 0.116));
      this.stick.style.width = this.stick.style.height = 2 * this.radius + 'px';
      this.stick.style.transform = `translate3d(${e.clientX - this.radius}px,${e.clientY - this.radius}px,0)`;
      this.thumb.style.transform = '';
      this.stick.hidden = onRing;
    });
    field.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.owner) return;
      const dx = e.clientX - this.originX;
      const dy = e.clientY - this.originY;
      const d = Math.hypot(dx, dy);
      const dead = 5;
      if (d > dead) {
        this.stick.hidden = false;
        if (this.tap === e.pointerId) this.tap = null;
      }
      const speed = d <= dead ? 0 : Math.min(1, (d - dead) / (this.radius - dead)) / d;
      this.x = dx * speed;
      this.z = dy * speed;
      this.thumb.style.transform = `translate3d(${this.x * this.radius}px,${this.z * this.radius}px,0)`;
    });
    const up = (e: PointerEvent) => {
      if (this.tap === e.pointerId) {
        this.tap = null;
        if (e.type === 'pointerup' && this.active) activate();
      }
      if (this.owner === e.pointerId) this.center();
    };
    field.addEventListener('pointerup', up);
    field.addEventListener('pointercancel', up);
    field.addEventListener('lostpointercapture', up);
    window.addEventListener('resize', () => this.reset());
  }

  playing(enabled: boolean) {
    this.active = enabled;
    document.getElementById('hud')!.classList.toggle('controllable', enabled);
    if (!enabled) this.reset();
  }

  private center() {
    this.owner = null;
    this.x = this.z = 0;
    this.stick.hidden = true;
  }

  reset() {
    this.tap = null;
    this.center();
  }
}
