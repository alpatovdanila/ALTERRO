import { execFile } from 'node:child_process';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import ffmpeg from '@ffmpeg-installer/ffmpeg';
import sharp from 'sharp';

const root = resolve(import.meta.dirname, '../..');
const source = join(root, 'resources/masters');
const target = join(root, 'public');
const run = promisify(execFile);

async function save(name, bytes) {
  const file = join(target, name);
  await mkdir(resolve(file, '..'), { recursive: true });
  await writeFile(file, bytes);
  console.log(name, bytes.length);
}

// Use the original PCM/FLAC or supplied music exactly once. Preserve all
// channels, sample timing, silence and loop lengths. No loudness processing.
async function opus(file, rate) {
  const { stdout } = await run(
    ffmpeg.path,
    [
      '-loglevel',
      'error',
      '-i',
      join(source, 'audio', file),
      '-map',
      '0:a:0',
      '-map_metadata',
      '-1',
      '-bitexact',
      '-c:a',
      'libopus',
      '-b:a',
      rate + 'k',
      '-vbr',
      'constrained',
      '-ar',
      '48000',
      '-f',
      'ogg',
      'pipe:1',
    ],
    { encoding: 'buffer', maxBuffer: 32 * 1024 * 1024 },
  );
  return stdout;
}

async function audio() {
  const loops = [
    ['menu.mp3', 80],
    ['theme.mp3', 96],
    ['ambience.wav', 80],
  ];
  await Promise.all(
    loops.map(async ([name, rate]) => {
      await save('audio/' + name.split('.')[0] + '.ogg', await opus(name, rate));
    }),
  );

  // One request for all effects. Keep complete Ogg streams separate for
  // Web Audio so pitch, simultaneous hits and the spell loop work as before.
  const ignored = new Set(['ambience.wav', 'iceball.wav', 'rifle.wav', 'shotgun.wav']);
  const names = (await readdir(join(source, 'audio')))
    .filter((name) => /\.(flac|wav)$/.test(name) && !ignored.has(name))
    .sort();
  const lengths = {};
  const parts = [];
  for (const name of names) {
    const bytes = await opus(name, /^(win|lose|levelup)/.test(name) ? 96 : 80);
    lengths[name] = bytes.length;
    parts.push(bytes);
  }
  await save('audio/effects.bin', Buffer.concat([Buffer.from(JSON.stringify(lengths) + '\n'), ...parts]));
}

// Preserve texel density and independent normal components. 4:2:0
// subsampling would blend the data channels across neighbouring texels.
async function material(name) {
  const dir = 'pbr/' + name;
  const src = (kind) => sharp(join(source, dir, name + '_' + kind + '_1k.png')).removeAlpha();
  const encode = async (slot, image, quality) =>
    save(
      dir + '/' + slot + '.avif',
      await image.avif({ quality, effort: 5, chromaSubsampling: '4:4:4' }).toBuffer(),
    );
  await encode('color', src('color'), 64);
  await encode('normal', src('normal_gl'), 69);
  // Match Three's standard samplers, red for occlusion, green for roughness.
  const [ao, roughness] = await Promise.all(
    ['ambient_occlusion', 'roughness'].map((slot) =>
      src(slot).extractChannel(0).raw().toBuffer({ resolveWithObject: true }),
    ),
  );
  const { width, height } = ao.info;
  if (width !== roughness.info.width || height !== roughness.info.height) throw Error(name + ' dimensions');
  const data = Buffer.alloc(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    data[i * 3] = ao.data[i];
    data[i * 3 + 1] = roughness.data[i];
  }
  await encode('ar', sharp(data, { raw: { width, height, channels: 3 } }), 59);
}

async function textures() {
  const maps = ['metal_plates_01', 'concrete_tiles_01', 'metal_01', 'cliff_rocks_03', 'ground_02'];
  await Promise.all(maps.map((name) => material(name)));
}

async function sprites() {
  const atlas = JSON.parse(await readFile(join(root, 'src/render/atlas.json'), 'utf8'));
  const src = (name) => join(source, 'particles', name + '.png');
  for (const id of [2, 7]) {
    const name = 'big_smoke_' + id;
    await save('particles/' + name + '.png', await readFile(src(name)));
  }
  const images = [];
  for (const [family, frames] of Object.entries(atlas)) {
    for (let i = 0; i < frames; i++) {
      const file =
        family === 'crit'
          ? 'critical_hit'
          : family === 'smoke'
            ? 'big_smoke_' + i
            : frames === 1 || family === 'flame'
              ? family
              : family + '_' + i;
      const frame = sharp(src(file));
      if (family === 'flame') frame.extract({ left: 0, top: i * 32, width: 32, height: 32 });
      const input = await frame.resize(32, 32, { kernel: 'linear' }).png().toBuffer();
      images.push({ input, left: (images.length % 8) * 32, top: Math.floor(images.length / 8) * 32 });
    }
  }
  if (images.length > 64) throw Error('Atlas overflow');
  const canvas = sharp({ create: { width: 256, height: 256, channels: 4, background: '#00000000' } });
  await save('particles/atlas.png', await canvas.composite(images).png({ compressionLevel: 9 }).toBuffer());
}

const jobs = { audio, textures, sprites };
const selected = process.argv.slice(2);
await Promise.all((selected.length ? selected : Object.keys(jobs)).map((key) => jobs[key]()));
