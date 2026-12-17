import { preloadAudio } from '../src/core/audio-bank.ts';
import { Rng } from '../src/core/rng.ts';
import { LIB, SfxEngine } from '../src/core/sfx.ts';
import trims from '../src/core/impact-trims.json';
import { auditBank } from './audio-bank-audit.mjs';

export const sampleRate = 48000;
export const seed = 724;
const point = (x, z = 0) => ({ x, z });
const left = point(-8);
const right = point(8);

// Timelines are [seconds, public SfxEngine method, ...arguments]. Schedule
// in emission order, including ties. No timers, loops or soundtrack.
export const scenes = {
  bearings: [
    [0, 'mortarShot', left], [1, 'mortarShot', point(0, -8)], [2, 'mortarShot', right],
    [3, 'hit', point(-2)], [4, 'hit', point(-11, -9)],
  ],
  crossfire: [
    [0, 'shot'], [0.12, 'hit', left], [0.4, 'enemyShot', right], [0.5, 'shot'],
    [0.65, 'hit', left], [0.8, 'mortarShot', point(-5, -12)], [1, 'shot'],
    [1.12, 'splat', false, left], [1.5, 'shot'], [1.7, 'hit', right],
    [1.9, 'explosion', point(-3, -1)], [1.9, 'slamWarn', right],
    [2, 'shot'], [2.2, 'hit', right], [2.4, 'hurt'], [2.5, 'shot'],
  ],
  // 800 rpm snapped to a 60 Hz simulation. Impacts deliberately overlap.
  overcharge: [
    [0, 'windup'], [1, 'ultLaunch'],
    ...Array.from({ length: 32 }, (_, i) => {
      const t = 1 + Math.round(i * 4.5) / 60;
      return [[t, 'shot'], [t + 0.1, 'hit', point(i % 2 ? -4 : 4, -3)]];
    }).flat().sort((a, b) => a[0] - b[0]),
  ],
  // Twelve Deadhand missiles, 8 ticks apart and 9 ticks in flight.
  salvo: Array.from({ length: 12 }, (_, i) => {
    const x = (i % 4) * 4 - 6, z = -Math.floor(i / 4) * 3;
    return [[i * 8 / 60, 'missileShot', point(x, z - 3)], [(i * 8 + 9) / 60, 'explosion', point(x, z)]];
  }).flat().sort((a, b) => a[0] - b[0]),
};

export async function loadBank() {
  const buffers = new Map();
  await preloadAudio(new OfflineAudioContext(2, 1, sampleRate), buffers, []);
  return { buffers, ...auditBank(buffers, LIB, trims) };
}

function measure(buffer) {
  const l = buffer.getChannelData(0), r = buffer.getChannelData(1);
  let peak = 0, peakFrame = 0, left = 0, right = 0, mono = 0;
  for (let i = 0; i < buffer.length; i++) {
    const level = Math.max(Math.abs(l[i]), Math.abs(r[i]));
    if (level > peak) {
      peak = level;
      peakFrame = i;
    }
    left += l[i] ** 2;
    right += r[i] ** 2;
    mono += ((l[i] + r[i]) / 2) ** 2;
  }
  const energy = (left + right) / 2;
  if (!Number.isFinite(energy) || !energy) throw Error('Invalid or silent scene');
  const db = (power) => +(10 * Math.log10(Math.max(1e-12, power))).toFixed(2);
  return {
    peakDbfs: db(peak ** 2),
    peakMs: Math.round(1000 * peakFrame / sampleRate),
    rmsDbfs: db(energy / buffer.length),
    rightMinusLeftDb: db(right / left),
    monoLossDb: db(energy / mono),
  };
}

export async function render(buffers, events, {
  listener = point(0), seconds = 12, flat = false, rawHits = false, audioSeed = seed, omit,
} = {}) {
  const ctx = new OfflineAudioContext(2, sampleRate * seconds, sampleRate);
  const rng = new Rng(audioSeed);
  const voices = [];
  let time = 0;
  const pass = {
    ctx, buffers, flat, rawHits, now: () => time, random: () => rng.next(), voices,
  };
  const s = new SfxEngine(pass);
  await s.preload();
  s.setListener(listener);
  for (const [t, cue, ...args] of events) {
    if (t < time || t >= seconds) throw Error('Out of order or out of range: ' + cue);
    time = t;
    pass.omitSignal = cue === omit;
    s[cue](...args);
  }
  const buffer = await ctx.startRendering();
  const metrics = measure(buffer);
  metrics.starts = voices.length;
  metrics.faded = voices.filter((v) => v.faded).length;
  metrics.maxVoices = Math.max(...voices.map(({ start }) =>
    voices.filter((v) => v.start <= start && v.end > start).length));
  return { buffer, metrics, voices };
}

// Difference of two time-aligned renders through the same linear mix.
// Compare the warning with everything else during its first 200 ms.
export async function warningMargin(buffers, full, audioSeed) {
  const rest = await render(buffers, scenes.crossfire, { audioSeed, omit: 'slamWarn' });
  if (JSON.stringify(full.voices) !== JSON.stringify(rest.voices)) throw Error('Unmatched voice decisions');
  const start = scenes.crossfire.find(([, cue]) => cue === 'slamWarn')[0];
  const from = Math.round(start * sampleRate);
  const [l, r, a, b] = [full, rest].flatMap(({ buffer }) => [buffer.getChannelData(0), buffer.getChannelData(1)]);
  function ratio(mono) {
    let signal = 0, background = 0;
    for (let i = from; i < from + sampleRate * 0.2; i++) {
      const mix = mono ? (l[i] + r[i]) / 2 : r[i];
      const bed = mono ? (a[i] + b[i]) / 2 : b[i];
      signal += (mix - bed) ** 2;
      background += bed ** 2;
    }
    if (!(signal > 0 && background > 0)) throw Error('Missing warning or background');
    return +(10 * Math.log10(signal / background)).toFixed(2);
  }
  return { rightDb: ratio(false), monoDb: ratio(true) };
}
