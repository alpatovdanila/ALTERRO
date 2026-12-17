import { preloadAudio } from './audio-bank';
import { Equalizer } from './equalizer';
import impactTrims from './impact-trims.json';
import { connectPoint, spatialMix, type Point } from './spatial';

// Sample-based audio engine. Clip IDs retain their source names inside the packed bank.
// All buffers are fetched and decoded up front —
// nothing loads mid-fight, so nothing hitches. The master chain keeps the
// lowpass "muffle" bus for the nuke deafness effect; music and ambience run
// through it too.

interface SoundDef {
  files: string[];
  vol: number;
  rate?: number;
  rateVar?: number;
  /** minimum ms between triggers — protects the mix from machine-gun spam */
  throttle?: number;
  /** Simultaneous tails of the same world sound or automatic weapon. */
  limit?: number;
}

const hits = (from: number, to: number) => {
  const out: string[] = [];
  for (let i = from; i <= to; i++) out.push(`hit${String(i).padStart(2, '0')}.flac`);
  return out;
};
const nums = (base: string, from: number, to: number, ext: string) => {
  const out: string[] = [];
  for (let i = from; i <= to; i++) out.push(`${base}${i}${ext}`);
  return out;
};

export const LIB: Record<string, SoundDef> = {
  shot: { files: ['shot.wav'], vol: 0.32, rate: 1.12, rateVar: 0.09, throttle: 60, limit: 4 },
  cannon: { files: ['cannon.wav'], vol: 0.35, rate: 1.05, rateVar: 0.1, throttle: 90 },
  glob: { files: ['glob.wav'], vol: 0.5, rateVar: 0.12 },
  mortar: { files: ['mortar.wav'], vol: 0.55, rateVar: 0.08 },
  biglaunch: { files: ['biglaunch.wav'], vol: 0.65 },
  hitLight: { files: hits(20, 37), vol: 0.5, rateVar: 0.18, throttle: 45, limit: 6 },
  hitHeavy: { files: hits(1, 5), vol: 0.85, rate: 0.88, rateVar: 0.12, throttle: 60, limit: 6 },
  hitWet: { files: hits(6, 15), vol: 0.7, rate: 0.85, rateVar: 0.15, throttle: 50 },
  hitTear: { files: hits(16, 19), vol: 0.85, rate: 0.62, rateVar: 0.1, throttle: 70 },
  execute: { files: hits(21, 30), vol: 0.75, rate: 1.08, rateVar: 0.12, throttle: 80 },
  scream: { files: nums('scream', 0, 4, '.wav'), vol: 0.42, rateVar: 0.2, throttle: 120 },
  roar: { files: nums('roar', 0, 1, '.wav'), vol: 0.8, rate: 0.92, rateVar: 0.1, throttle: 300, limit: 2 },
  spellWindup: { files: ['spell0.wav'], vol: 0.6 },
  spellSting: { files: ['spell1.wav'], vol: 0.5, rateVar: 0.08 },
  spellZap: { files: ['spell1.wav'], vol: 0.32, rate: 1.35, rateVar: 0.2, throttle: 130 },
  spellDark: { files: ['spell2.wav'], vol: 0.6 },
  spellBig: { files: ['spell3.wav'], vol: 0.65 },
  spellWhisper: { files: ['spell4.wav'], vol: 0.55, rate: 0.8 },
  clank: { files: nums('clank', 0, 2, '.wav'), vol: 0.55, rateVar: 0.12, throttle: 100, limit: 3 },
  levelup: { files: ['levelup.wav'], vol: 0.5 },
  pickup: { files: nums('pickup', 0, 4, '.wav'), vol: 0.45, rateVar: 0.1 },
  door: { files: ['door.wav'], vol: 0.6 },
  select: { files: ['select.wav'], vol: 0.5 },
  win: { files: ['win.wav'], vol: 0.65 },
  lose: { files: ['lose.wav'], vol: 0.65 },
  // the crusader's pain vocal — the scream set pitched WAY down reads as a
  // low human "ooh"; its own entry so enemy screams can't throttle it away
  grunt: { files: nums('scream', 0, 4, '.wav'), vol: 0.65, rate: 0.58, rateVar: 0.07, throttle: 260 },
  // heavy: power armor, not sneakers — loud, pitched down
  stepDirt: { files: nums('stepdirt', 0, 9, '.wav'), vol: 0.62, rate: 0.8, rateVar: 0.1, throttle: 180 },
  stepStone: { files: nums('stepdirt', 0, 4, '.wav'), vol: 0.7, rate: 0.75, rateVar: 0.1, throttle: 180 },
};

const TRACKS = { menu: 'main_menu.ogg', game: 'main_battle_theme.ogg', boss: 'boss_fight.ogg' };
const MUSIC = new Set(Object.values(TRACKS));
const STREAMS = [...MUSIC, 'ambience.ogg'];

export type Channel = 'music' | 'effects' | 'ambience';

function preferences(loadSaved: boolean) {
  const values = {
    music: { level: 100, on: true },
    effects: { level: 75, on: true },
    ambience: { level: 100, on: true },
  };
  if (!loadSaved) return values;
  try {
    const saved = JSON.parse(localStorage.getItem('alterro-v3-audio') ?? '{}');
    for (const key of Object.keys(values) as Channel[]) {
      const row = saved[key];
      if (row && typeof row.on === 'boolean' && Number.isFinite(row.level) && row.level > 0 && row.level <= 100)
        values[key] = { level: row.level, on: row.on };
    }
  } catch {
    // Storage is optional.
  }
  return values;
}

interface Voice {
  name: string;
  file: string;
  start: number;
  end: number;
  pan: number | null;
  gain: number;
  offset: number;
  rate: number;
  faded?: boolean;
}

// An offline pass schedules the same one-shots and channels against an
// explicit timeline. It never advances the game's random stream.
interface OfflinePass {
  ctx: OfflineAudioContext;
  buffers: Map<string, AudioBuffer>;
  now: () => number;
  random: () => number;
  flat?: boolean;
  rawHits?: boolean;
  omitSignal?: boolean;
  voices: Voice[];
}

export class SfxEngine {
  readonly eq: Equalizer;
  private ctx: AudioContext | OfflineAudioContext | null = null;
  private listener: Point | null = null;
  private master!: GainNode;
  private lowpass!: BiquadFilterNode;
  private output?: GainNode;
  private muted = false;
  private musicGain!: GainNode;
  private strikeGain!: GainNode;
  private strikeLocked = false;
  private buffers = new Map<string, AudioBuffer>();
  private lastPlay = new Map<string, number>();
  private tails = new Map<string, { voice: Voice; src: AudioBufferSourceNode; gain: AudioParam }[]>();
  private droneNodes: { src: AudioBufferSourceNode; g: GainNode } | null = null;
  private musicStarted = false;
  private currentTrack = '';
  private muffleT = 0;
  private loaded = false;
  private loading = false;
  /** music dynamics: swells in combat, settles between fights */
  private combat = false;
  private readonly mix: ReturnType<typeof preferences>;
  private readonly channels = new Map<Channel, GainNode>();
  /** screen state: 'off' on death/pause, 'low' on victory, 'normal' otherwise */
  private musicMode: 'normal' | 'low' | 'off' = 'normal';
  /** whole-mix duck window (ultimate windup owns the soundstage) */
  private duckT = 0;

  constructor(private readonly offline?: OfflinePass) {
    this.mix = preferences(!offline);
    this.eq = new Equalizer(offline ? (offline.flat ? 'flat' : 'default') : 'saved');
  }

  setListener(player: Point | null) {
    this.listener = player;
    this.lastPlay.clear();
  }

  private ensure() {
    if (!this.ctx) {
      try {
        this.ctx = this.offline?.ctx ?? new AudioContext();
        this.lowpass = this.ctx.createBiquadFilter();
        this.lowpass.type = 'lowpass';
        this.lowpass.frequency.value = 18000;
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.85;
        // User levels are independent of ducking, the missile lock and focus.
        for (const key of Object.keys(this.mix) as Channel[]) {
          const gain = this.ctx.createGain();
          gain.gain.value = this.volume(key) / 100;
          gain.connect(this.lowpass);
          this.channels.set(key, gain);
        }
        this.master.connect(this.channels.get('effects')!);
        this.output = this.ctx.createGain();
        this.output.gain.value = this.muted ? 0 : 1;
        this.eq.connect(this.lowpass).connect(this.output).connect(this.ctx.destination);
        this.musicGain = this.ctx.createGain();
        this.musicGain.gain.value = this.musicTarget();
        this.strikeGain = this.ctx.createGain();
        this.strikeGain.gain.value = this.strikeLocked ? 0.025 : 1;
        this.musicGain.connect(this.strikeGain).connect(this.channels.get('music')!);
      } catch {
        return null;
      }
    }
    if (!this.offline && this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  /** fetch + decode EVERYTHING up front — call once at boot */
  async preload() {
    if (this.loading) return;
    this.loading = true;
    const ctx = this.ensure();
    if (!ctx) return;
    if (this.offline) this.buffers = this.offline.buffers;
    else await preloadAudio(ctx, this.buffers, STREAMS);
    this.loaded = true;
  }

  unlock() {
    this.ensure();
    if (!this.loading) void this.preload();
  }

  // Music, ambience and effects use different gain envelopes. Silence them
  // together at the destination without changing the player's music setting.
  setMuted(muted: boolean) {
    if (muted === this.muted) return;
    this.muted = muted;
    if (!this.output || !this.ctx) return;
    const gain = this.output.gain;
    const now = this.ctx.currentTime;
    gain.cancelScheduledValues(now);
    if (muted) gain.setValueAtTime(0, now);
    else gain.setTargetAtTime(1, now, 0.012);
  }

  private random() {
    return this.offline?.random() ?? Math.random();
  }

  // Keep the new attack. Fade the oldest tail over 20 ms so dense volleys
  // don't stack seconds of decay. The audio clock also works when scheduling
  // an entire scene before rendering, when onended hasn't run yet.
  private limitTails(limit: number, voice: Voice, src: AudioBufferSourceNode, gain: AudioParam) {
    const active = this.tails.get(voice.name) ?? [];
    for (let i = active.length - 1; i >= 0; i--) {
      if (active[i].voice.end <= voice.start) active.splice(i, 1);
    }
    if (active.length >= limit) {
      const old = active.shift()!;
      const end = Math.min(voice.start + 0.02, old.voice.end);
      old.gain.setValueAtTime(old.voice.gain, voice.start);
      old.gain.linearRampToValueAtTime(0, end);
      old.src.stop(end);
      old.voice.end = end;
      old.voice.faded = true;
    }
    const entry = { voice, src, gain };
    active.push(entry);
    this.tails.set(voice.name, active);
    src.onended = () => {
      const i = active.indexOf(entry);
      if (i !== -1) active.splice(i, 1);
    };
  }

  private play(
    name: string,
    volMul = 1,
    rateMul = 1,
    at?: Point,
    role: 'detail' | 'warning' | 'player' = 'detail',
  ) {
    const ctx = this.ctx;
    const def = LIB[name];
    if (this.muted || !ctx || !def || !this.loaded) return;
    const now = this.offline?.now() ?? ctx.currentTime;
    // Sample both positions at emission. A pooled projectile or a dead enemy
    // may move or disappear before the sample's tail finishes.
    const point = at && this.listener && spatialMix(this.listener, at, role === 'warning');
    if (def.throttle) {
      // Debris must never consume a warning or damage cue. Simultaneous
      // warnings on opposite sides have independent cooldowns.
      const side = role === 'warning' && point ? Math.sign(point.pan) : 0;
      const key = `${role}:${name}:${side}`;
      if (now - (this.lastPlay.get(key) ?? -Infinity) < def.throttle / 1000) return;
      this.lastPlay.set(key, now);
    }
    const file = def.files[Math.floor(this.random() * def.files.length)];
    const buffer = this.buffers.get(file);
    if (!buffer) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const base = def.rate ?? 1;
    const varr = def.rateVar ?? 0;
    src.playbackRate.value = (base + (this.random() * 2 - 1) * varr) * rateMul;
    // Audited trims apply to the clip, including slowed-down explosion layers.
    // Offsets are measured in source seconds, independent of playback speed.
    const trim = this.offline?.rawHits ? undefined : impactTrims[file as keyof typeof impactTrims];
    const offset = trim && trim.skipMs / 1000 < buffer.duration ? trim.skipMs / 1000 : 0;
    const g = ctx.createGain();
    const gain = def.vol * volMul * (point ? point.gain : 1) * (trim ? 10 ** (trim.trimDb / 20) : 1);
    if (offset) {
      g.gain.setValueAtTime(0, now);
      g.gain.linearRampToValueAtTime(gain, now + 0.002);
    } else g.gain.value = gain;
    // A measurement pass can omit a cue without changing selection,
    // cooldowns or tail decisions for any subsequent voice.
    if (!this.offline?.omitSignal) src.connect(g);
    if (point) connectPoint(g, point.pan, this.master);
    else g.connect(this.master);
    src.start(now, offset);
    const rate = src.playbackRate.value;
    const voice = {
      name, file, start: now, end: now + (buffer.duration - offset) / rate,
      pan: point?.pan ?? null, gain, offset, rate,
    };
    if (def.limit && role === 'detail' && (point || name === 'shot'))
      this.limitTails(def.limit, voice, src, g.gain);
    this.offline?.voices.push(voice);
  }

  /** live looping sources by file — lets us prove exactly what is playing */
  private activeLoops = new Map<AudioBufferSourceNode, string>();

  get playingLoops(): string[] {
    return [...this.activeLoops.values()];
  }

  private loop(file: string, gainNode: GainNode): AudioBufferSourceNode | null {
    const ctx = this.ctx;
    const buffer = this.buffers.get(file);
    if (!ctx || !buffer) return null;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.connect(gainNode);
    src.onended = () => this.activeLoops.delete(src);
    this.activeLoops.set(src, file);
    src.start();
    return src;
  }

  /** Switch between the menu, regular combat and the final encounter.
   * Sweeps ALL music loops, not just the remembered one — a stop issued while
   * the context is still resuming from the first gesture can be dropped by
   * the browser, and no path may leak a second track. */
  startMusic(track: keyof typeof TRACKS) {
    if (!this.loaded || !this.ctx) return;
    const file = TRACKS[track];
    let alreadyPlaying = false;
    for (const [src, f] of [...this.activeLoops.entries()]) {
      if (!MUSIC.has(f)) continue;
      if (f === file) {
        alreadyPlaying = true;
        continue;
      }
      this.activeLoops.delete(src);
      try { src.stop(); } catch { /* already ended */ }
    }
    this.currentTrack = file;
    if (!alreadyPlaying) this.loop(file, this.musicGain);
    if (!this.musicStarted) {
      this.musicStarted = true;
      const ambGain = this.ctx.createGain();
      ambGain.gain.value = 0.14;
      ambGain.connect(this.channels.get('ambience')!);
      this.loop('ambience.ogg', ambGain);
    }
  }

  // ---------------- combat ----------------
  shot() { this.play('shot'); }
  casketShot(at: Point) { this.play('cannon', 1, 1, at); }
  enemyShot(at: Point) { this.play('glob', 1, 1, at, 'warning'); }
  mortarShot(at: Point) { this.play('mortar', 1, 1, at, 'warning'); }
  missileShot(at: Point) { this.play('mortar', 1, 1, at); }
  hit(at?: Point) { this.play('hitLight', 1, 1, at); }
  hurt() {
    // telegraphed pain: armor thud + a low "ooh" under it
    this.play('hitHeavy', 1, 1, undefined, 'player');
    this.play('grunt');
  }
  splat(big = false, at?: Point) {
    if (big) {
      this.play('hitHeavy', 1, 0.85, at);
      if (this.random() < 0.6) this.play('scream', 1, 1, at);
    } else {
      this.play('hitWet', 1, 1, at);
      if (this.random() < 0.25) this.play('scream', 0.8, 1, at);
    }
  }
  tear(at?: Point) {
    this.play('hitTear', 1, 1, at);
    if (this.random() < 0.4) this.play('scream', 0.9, 0.9, at);
  }
  execute(at: Point) { this.play('execute', 1, 1, at); }
  explosion(at?: Point) {
    this.play('hitHeavy', 1.2, 0.5, at);
    this.play('clank', 1, 0.7, at);
    this.play('roar', 0.55, 0.65, at);
  }
  zap(at?: Point) { this.play('spellZap', 1, 1, at, at ? 'detail' : 'player'); }
  fire(at?: Point) { this.play('mortar', 0.8, 0.8, at); }
  clank(at?: Point) { this.play('clank', 1, 1, at); }
  slamWarn(at?: Point) { this.play('clank', 1, 1, at, 'warning'); }
  propBreak(at: Point) { this.play('hitLight', 0.7, 1.7, at); }
  bossRoar(at?: Point) { this.play('roar', 1, 1, at, 'warning'); }
  frenzy() { this.play('roar', 0.9, 1.15); }
  whisper() { this.play('spellWhisper'); }
  windup() {
    // everything else steps back so the relic's intake is unmissable
    this.duck(0.95, 0.3);
    this.play('spellWindup', 3);
  }
  ready() { this.play('spellSting'); }
  bigLaunch() { this.play('biglaunch'); }
  darkSpell() { this.play('spellDark'); }
  ultLaunch() { this.play('spellBig'); }
  klaxon() {
    this.play('clank', 1.1, 1.2);
    setTimeout(() => this.play('clank', 1.1, 1.25), 480);
    setTimeout(() => this.play('clank', 1.1, 1.3), 960);
  }
  nuke() {
    this.explosion();
    this.muffle(3.0);
  }

  // ---------------- world / ui ----------------
  footstep(dirt: boolean) { this.play(dirt ? 'stepDirt' : 'stepStone'); }
  pickup() { this.play('pickup'); }
  /** XP mote tick — pitch climbs with the collection streak */
  mote(combo: number) {
    this.play('pickup', 0.8, Math.min(2.1, 1 + combo * 0.07));
  }
  /**
   * the level-up moment — layered samples standing in for a power chord
   * (no guitar riff in the pack; this is the heaviest combination we own)
   */
  levelUpRiff() {
    this.play('roar', 0.55, 1.35);
    this.play('spellSting', 1.0, 0.65);
    setTimeout(() => this.play('clank', 1.1, 0.7), 120);
    setTimeout(() => this.play('spellSting', 0.8, 1.0), 260);
  }
  door(at: Point) { this.play('door', 1, 1, at, 'warning'); }
  levelUp() {
    // heavy machine-shop clank, not a fanfare — the armor ratchets tighter
    this.play('clank', 1.1, 0.75);
    setTimeout(() => this.play('clank', 0.9, 1.05), 140);
  }
  uiSelect() { this.play('select'); }
  winJingle() {
    // no fanfare on a dead ship — heavy machinery seals the kill
    this.play('clank', 1.1, 0.6);
    setTimeout(() => this.play('roar', 0.5, 0.7), 150);
    setTimeout(() => this.play('clank', 1.0, 0.8), 420);
  }
  loseJingle() { this.play('lose'); }

  /** combat state drives the music level: louder in the fight, quiet after */
  setCombat(on: boolean) { this.combat = on; }
  volume(channel: Channel) {
    const { level, on } = this.mix[channel];
    return on ? level : 0;
  }

  setVolume(channel: Channel, level: number) {
    const row = this.mix[channel];
    row.on = level > 0;
    if (row.on) row.level = Math.min(100, level);
    const gain = this.channels.get(channel)?.gain;
    if (gain && this.ctx) {
      const t = this.ctx.currentTime;
      gain.cancelScheduledValues(t);
      gain.setValueAtTime(gain.value, t);
      gain.linearRampToValueAtTime(this.volume(channel) / 100, t + 0.018);
    }
    try {
      localStorage.setItem('alterro-v3-audio', JSON.stringify(this.mix));
    } catch { /* session only */ }
  }

  toggleChannel(channel: Channel) {
    const row = this.mix[channel];
    this.setVolume(channel, row.on ? 0 : row.level);
  }

  get musicEnabled() { return this.mix.music.on; }

  // Independent of the pause/mute and combat envelopes. Keep playback in sync.
  setStrikeLock(locked: boolean) {
    if (this.strikeLocked === locked) return;
    this.strikeLocked = locked;
    if (!this.ctx || !this.strikeGain) return;
    const gain = this.strikeGain.gain;
    const t = this.ctx.currentTime;
    const start = gain.value;
    gain.cancelScheduledValues(t);
    gain.setValueAtTime(start, t);
    gain.linearRampToValueAtTime(locked ? 0.025 : 1, t + (locked ? 0.18 : 0.16));
  }

  private musicTarget(): number {
    if (this.musicMode === 'off') return 0;
    let t = this.combat ? 0.48 : 0.28;
    if (this.musicMode === 'low') t *= 0.35;
    if (this.duckT > 0) t *= 0.35;
    return t;
  }

  /** death and pause silence the music; victory turns it down to an ember.
   * Applied immediately — the sim (and its tick) may be frozen on a screen. */
  setMusicMode(mode: 'normal' | 'low' | 'off') {
    this.musicMode = mode;
    if (this.ctx && this.musicGain) {
      const g = this.musicGain.gain;
      g.cancelScheduledValues(this.ctx.currentTime);
      g.setValueAtTime(g.value, this.ctx.currentTime);
      g.linearRampToValueAtTime(this.musicTarget(), this.ctx.currentTime + 0.5);
    }
  }

  /** Reduce effects and set the separate music envelope for this windup. */
  duck(dur = 0.9, level = 0.3) {
    const ctx = this.ensure();
    if (!ctx) return;
    this.duckT = dur;
    const g = this.master.gain;
    const now = this.offline?.now() ?? ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(0.85 * level, now);
    g.linearRampToValueAtTime(0.85, now + dur);
  }

  /** low arcane hum while the dread meter is full */
  setDrone(on: boolean) {
    const ctx = this.ctx;
    if (!ctx || !this.loaded) return;
    if (on && !this.droneNodes) {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.gain.linearRampToValueAtTime(0.11, ctx.currentTime + 1.0);
      g.connect(this.master);
      const src = this.loop('spell2.wav', g);
      if (src) {
        src.playbackRate.value = 0.6;
        this.droneNodes = { src, g };
      }
    } else if (!on && this.droneNodes) {
      const { src, g } = this.droneNodes;
      g.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.3);
      src.stop(ctx.currentTime + 0.4);
      this.droneNodes = null;
    }
  }

  /** duck the whole mix behind a lowpass, recovering over `dur` seconds */
  muffle(dur: number) {
    const ctx = this.ensure();
    if (!ctx) return;
    this.muffleT = dur;
    this.lowpass.frequency.cancelScheduledValues(ctx.currentTime);
    this.lowpass.frequency.setValueAtTime(320, ctx.currentTime);
    this.lowpass.frequency.exponentialRampToValueAtTime(18000, ctx.currentTime + dur);
  }

  get muffled(): boolean {
    return this.muffleT > 0;
  }
  tick(dt: number) {
    if (this.muffleT > 0) this.muffleT -= dt;
    if (this.duckT > 0) this.duckT -= dt;
    // enforcement: any music loop that isn't the current track dies here —
    // catches stops the browser lost during a suspended-context transition
    if (this.currentTrack) {
      for (const [src, f] of this.activeLoops) {
        if (f !== this.currentTrack && MUSIC.has(f)) {
          this.activeLoops.delete(src);
          try { src.stop(); } catch { /* already ended */ }
        }
      }
    }
    // music rides the fight: 0.48 in combat, 0.28 in the quiet, 0 when off,
    // and it steps aside with everything else while the relic winds up
    if (this.musicGain && this.ctx) {
      const target = this.musicTarget();
      const cur = this.musicGain.gain.value;
      this.musicGain.gain.value = cur + (target - cur) * Math.min(1, dt * 2.2);
    }
  }
}

export const sfx = new SfxEngine();
