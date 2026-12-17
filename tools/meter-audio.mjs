// Read one local, lossless stereo gameplay capture. No playback or audio files written.
import { spawnSync } from 'node:child_process';
import { realpathSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { extname } from 'node:path';

const formats = { '.wav': 'wav', '.flac': 'flac', '.aif': 'aiff', '.aiff': 'aiff' };
const codecs = [
  'flac', 'pcm_u8', 'pcm_s8', 'pcm_s16le', 'pcm_s16be', 'pcm_s24le', 'pcm_s24be',
  'pcm_s32le', 'pcm_s32be', 'pcm_f32le', 'pcm_f32be', 'pcm_f64le', 'pcm_f64be',
];

function ffmpegPath() {
  try {
    return createRequire(new URL('./pack/package.json', import.meta.url))('@ffmpeg-installer/ffmpeg').path;
  } catch {
    return 'ffmpeg';
  }
}

function measure(file) {
  const format = formats[extname(file ?? '').toLowerCase()];
  if (process.argv.length !== 3 || !format || /^(?:[\\/]{2}|[a-z][\w+.-]*:\/\/)/i.test(file))
    throw Error('Usage: node tools/meter-audio.mjs <local stereo PCM WAV/AIFF or FLAC>');
  const path = realpathSync.native(file);
  if (/^[\\/]{2}/.test(path) || !statSync(path).isFile()) throw Error('Expected a local capture file');

  // Force the demuxer and restrict input protocols. Only progress and meter text leave FFmpeg.
  const { status, error, stdout, stderr } = spawnSync(ffmpegPath(), [
    '-nostdin', '-hide_banner', '-nostats', '-xerror', '-progress', 'pipe:1',
    '-protocol_whitelist', 'file', '-f', format, '-codec_whitelist', codecs.join(','),
    '-i', path, '-map', '0:a:0', '-af', 'ebur128=peak=true:framelog=verbose', '-f', 'null', '-',
  ], { encoding: 'utf8', windowsHide: true });
  if (error?.code === 'ENOENT') throw Error('Install FFmpeg or run npm --prefix tools/pack ci');
  if (error) throw error;
  if (status !== 0) throw Error('FFmpeg failed: ' + stderr.trim().split('\n').at(-1));
  if (!/Audio: .*, stereo,/.test(stderr)) throw Error('Expected a stereo capture');

  const durationSec = Number([...stdout.matchAll(/^out_time_us=(\d+)/gm)].at(-1)?.[1]) / 1e6;
  const summary = stderr.split('Summary:').at(-1);
  const integrated = Number(summary.match(/\bI:\s+([\d.-]+) LUFS/)?.[1]);
  const range = Number(summary.match(/LRA:\s+([\d.]+) LU/)?.[1]);
  const peak = summary.match(/True peak:\s+Peak:\s+([\d.-]+|-inf) dB/)?.[1];
  const truePeakDbtp = peak === '-inf' ? null : Number(peak);
  if (!(durationSec > 0) || ![integrated, range, truePeakDbtp ?? 0].every(Number.isFinite))
    throw Error('Missing or invalid FFmpeg ebur128 summary. Check capture and true-peak support.');

  // FFmpeg reports -70 LUFS when no blocks pass the absolute gate.
  const lufsI = integrated <= -70 || durationSec < 0.4 ? null : integrated;
  const lraLu = lufsI === null || durationSec < 3 ? null : range;
  const under30Min = durationSec < 1800;
  const notes = ['Whole capture only. Review scene coverage and cue clarity separately.'];
  if (under30Min) notes.push('Under 30 minutes. Use a longer representative run for release review.');
  if (truePeakDbtp === null) notes.push('Silent capture.');
  else if (lufsI === null) notes.push('Too short or below the integrated loudness gate.');
  else if (lraLu === null) notes.push('Too short for loudness range.');
  return { durationSec, lufsI, truePeakDbtp, lraLu, under30Min, notes };
}

try {
  console.log(JSON.stringify(measure(process.argv[2]), null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
