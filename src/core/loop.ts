// One clock for gameplay, animation, physics and frame stepping. Six ticks
// of headroom absorb jitter without replaying minutes after a tab switch.
export const STEP = 1 / 60;

export class Loop {
  private last = 0;
  private carry = 0;
  private minFrameMs = 0;

  constructor(
    private tick: (interpolate: boolean) => void,
    private poll: () => void,
    private draw: (start: number, ticks: number, alpha: number, elapsed: number) => void,
  ) {}

  start(paceToSimulation = false) {
    // Leave room for timestamp jitter. A strict 16.667 ms test would reject
    // normal 16.6 ms frames and introduce 33 ms gaps on a 60 Hz display.
    this.minFrameMs = paceToSimulation ? STEP * 1000 - 1.5 : 0;
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }

  private frame = (now: number) => {
    const start = performance.now();
    this.poll();
    // A touch can raise the display from 60 to 120 Hz. Skip whole refreshes
    // without advancing the clock, so the next draw gets all elapsed time.
    // A late frame becomes the new reference instead of causing a burst.
    if (this.minFrameMs && now - this.last < this.minFrameMs) {
      requestAnimationFrame(this.frame);
      return;
    }
    const elapsed = Math.max(0, Math.min(6 * STEP, (now - this.last) / 1000));
    this.carry += elapsed;
    this.last = now;
    const steps = Math.floor(this.carry / STEP);
    this.carry -= steps * STEP;
    this.advance(steps, start, this.carry / STEP, elapsed);
    requestAnimationFrame(this.frame);
  };

  advance(steps: number, start = performance.now(), alpha = 1, elapsed = steps * STEP) {
    for (let i = 0; i < steps; i++) this.tick(alpha < 1 && i === steps - 1);
    this.draw(start, steps, alpha, elapsed);
  }
}
