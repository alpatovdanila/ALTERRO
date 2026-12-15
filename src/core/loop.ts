// One clock for gameplay, animation, physics and frame stepping. Six ticks
// of headroom absorb jitter without replaying minutes after a tab switch.
export const STEP = 1 / 60;

export class Loop {
  private last = 0;
  private carry = 0;

  constructor(
    private tick: (interpolate: boolean) => void,
    private poll: () => void,
    private draw: (start: number, ticks: number, alpha: number) => void,
    private minInterval: () => number,
  ) {}

  start() {
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }

  private frame = (now: number) => {
    // Only skip whole refreshes. The next frame gets all elapsed time,
    // keeping the simulation at 60 Hz and the interpolated camera in sync.
    if (now - this.last < this.minInterval()) {
      requestAnimationFrame(this.frame);
      return;
    }
    const start = performance.now();
    this.poll();
    this.carry += Math.max(0, Math.min(6 * STEP, (now - this.last) / 1000));
    this.last = now;
    const steps = Math.floor(this.carry / STEP);
    this.carry -= steps * STEP;
    this.advance(steps, start, this.carry / STEP);
    requestAnimationFrame(this.frame);
  };

  advance(steps: number, start = performance.now(), alpha = 1) {
    for (let i = 0; i < steps; i++) this.tick(alpha < 1 && i === steps - 1);
    this.draw(start, steps, alpha);
  }
}
