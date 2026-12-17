// Wide cuts around the metallic impacts and pickup transients. The same
// five filters serve the entire mix, regardless of how many sounds are active.
export const bands = [
  { hz: 125, type: 'lowshelf', q: 1, db: 0, name: 'settings.bass' },
  { hz: 500, type: 'peaking', q: 0.9, db: -0.5, name: 'settings.lowMid' },
  { hz: 2000, type: 'peaking', q: 0.85, db: -2.5, name: 'settings.mid' },
  { hz: 4000, type: 'peaking', q: 1.1, db: -1.5, name: 'settings.presence' },
  { hz: 6500, type: 'highshelf', q: 1, db: -4, name: 'settings.high' },
] as const;
export const minDb = -12;
export const maxDb = 6;
const preference = 'alterro-v3-eq';
const defaults = (): number[] => bands.map((b) => b.db);

function configure(node: BiquadFilterNode, band: (typeof bands)[number]) {
  node.type = band.type;
  node.frequency.value = Math.min(band.hz, node.context.sampleRate * 0.49);
  node.Q.value = band.q;
}

export class Equalizer {
  private gains = defaults();
  private on = true;
  private filters: BiquadFilterNode[] = [];
  private trim?: GainNode;
  private probe?: BiquadFilterNode;
  // Log-spaced samples for the settings graph and peak compensation.
  readonly curve = new Float32Array(121);
  private frequencies = new Float32Array(this.curve.length);
  private magnitudes = new Float32Array(this.curve.length);
  private phases = new Float32Array(this.curve.length);

  constructor(preset: 'saved' | 'default' | 'flat' = 'saved') {
    if (preset !== 'saved') {
      this.on = preset !== 'flat';
      return;
    }
    try {
      const row = JSON.parse(localStorage.getItem(preference) ?? 'null');
      if (typeof row?.on === 'boolean' && Array.isArray(row.gains) && row.gains.length === bands.length &&
          row.gains.every((v: number) => Number.isFinite(v) && v >= minDb && v <= maxDb)) {
        this.on = row.on;
        this.gains = row.gains;
      }
    } catch { /* Start on the soft curve when storage is unavailable. */ }
  }

  get enabled() { return this.on; }
  get custom() { return bands.some((b, i) => this.gains[i] !== b.db); }
  gain(index: number) { return this.gains[index]; }

  connect(input: AudioNode) {
    const ctx = input.context;
    let tail = input;
    this.filters = bands.map((band) => {
      const node = ctx.createBiquadFilter();
      configure(node, band);
      tail = tail.connect(node);
      return node;
    });
    this.trim = ctx.createGain();
    tail.connect(this.trim);
    // An unconnected probe measures the requested response immediately,
    // while the actual signal follows a click-free ramp.
    this.probe = ctx.createBiquadFilter();
    const top = Math.min(20000, ctx.sampleRate * 0.49);
    for (let i = 0; i < this.frequencies.length; i++)
      this.frequencies[i] = 20 * (top / 20) ** (i / (this.frequencies.length - 1));
    this.apply(true);
    return this.trim;
  }

  setGain(index: number, db: number) {
    if (!bands[index] || !Number.isFinite(db)) return;
    this.gains[index] = Math.max(minDb, Math.min(maxDb, Math.round(db * 2) / 2));
    this.on = true;
    this.commit();
  }

  toggle() {
    this.on = !this.on;
    this.commit();
  }

  reset() {
    this.gains = defaults();
    this.on = true;
    this.commit();
  }

  private commit() {
    this.apply(false);
    try {
      localStorage.setItem(preference, JSON.stringify({ on: this.on, gains: this.gains }));
    } catch { /* Session only. */ }
  }

  private apply(immediate: boolean) {
    if (!this.trim || !this.probe) return;
    const now = this.trim.context.currentTime;
    const update = (param: AudioParam, value: number) => {
      if (immediate) param.value = value;
      else {
        const start = param.value;
        param.cancelScheduledValues(now);
        param.setValueAtTime(start, now);
        param.linearRampToValueAtTime(value, now + 0.025);
      }
    };
    this.curve.fill(0);
    for (const [i, filter] of this.filters.entries()) {
      const db = this.on ? this.gains[i] : 0;
      update(filter.gain, db);
      if (!db) continue;
      configure(this.probe, bands[i]);
      this.probe.gain.value = db;
      this.probe.getFrequencyResponse(this.frequencies, this.magnitudes, this.phases);
      for (let j = 0; j < this.curve.length; j++)
        this.curve[j] += 20 * Math.log10(this.magnitudes[j]);
    }
    // Leave cuts alone. Reserve headroom for positive gains, including
    // overlapping boosts. No compressor or additional look-ahead latency.
    const peak = Math.max(0, ...this.curve);
    update(this.trim.gain, 10 ** (-peak / 20));
  }
}
