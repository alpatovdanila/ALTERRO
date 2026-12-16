// One clock for gameplay, animation, physics and frame stepping. Six ticks
// of headroom absorb jitter without replaying minutes after a tab switch.
export const STEP = 1 / 60;

export class Loop {
  private last = 0;
  private carry = 0;

  constructor(
    private tick: (interpolate: boolean) => void,
    private poll: () => void,
    private draw: (start: number, ticks: number, alpha: number, elapsed: number) => void,
  ) {}

  start() {
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }

  private frame = (now: number) => {
    // Draw on every browser frame. Fixed simulation ticks and interpolation
    // keep the same movement, fire rate and physics at every refresh rate.
    const start = performance.now();
    this.poll();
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
