import { checkModels, limits } from './budgets.mjs';
import { orbit } from './orbit.mjs';
import { armorTrim } from './armor.mjs';
import { interiors } from './interiors.mjs';
import { grain } from './grain.mjs';
import { execFile } from 'node:child_process';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import ffmpeg from '@ffmpeg-installer/ffmpeg';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRDracoMeshCompression } from '@gltf-transform/extensions';
import draco from 'draco3dgltf';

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

async function music() {
  const rates = { main_menu: 80, main_battle_theme: 96, boss_fight: 96 };
  await Promise.all(
    Object.entries(rates).map(async ([name, rate]) => {
      await save('audio/' + name + '.ogg', await opus(name + '.mp3', rate));
    }),
  );
}

async function audio() {
  await save('audio/ambience.ogg', await opus('ambience.wav', 80));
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
async function material(name, scan = false) {
  const dir = 'pbr/' + (scan ? 'recovery/' : '') + name;
  const src = (kind) =>
    sharp(
      join(source, scan ? 'pbr/recovery' : dir, name + '_' + kind + (scan ? '_1k.jpg' : '_1k.png')),
    ).removeAlpha();
  const encode = async (slot, image, quality) =>
    save(
      dir + '/' + slot + '.avif',
      await image.avif({ quality, effort: 5, chromaSubsampling: '4:4:4' }).toBuffer(),
    );
  await encode('color', src(scan ? 'diff' : 'color'), 64);
  await encode('normal', src(scan ? 'nor_gl' : 'normal_gl'), 69);
  if (name === 'rusty_metal_04') return;
  if (scan) return encode('ar', src('arm'), 59);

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
  const maps = ['metal_plates_01', 'concrete_tiles_01', 'metal_01', 'cliff_rocks_03'];
  await Promise.all(maps.map((name) => material(name)));
  const scans = ['brown_mud_03', 'concrete_floor_02', 'rusty_metal_04'];
  await Promise.all(scans.map((name) => material(name, true)));
}

async function sprites() {
  const atlas = JSON.parse(await readFile(join(root, 'src/render/atlas.json'), 'utf8'));
  const src = (name) => join(source, 'particles', name + '.png');
  for (const id of [2]) {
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

// Draco omits zero-area faces with exactly coincident corners on lathed parts.
function activeIndices(prim) {
  const pos = prim.getAttribute('POSITION').getArray(),
    indices = prim.getIndices().getArray();
  const same = (a, b) =>
    pos[3 * a] === pos[3 * b] && pos[3 * a + 1] === pos[3 * b + 1] && pos[3 * a + 2] === pos[3 * b + 2];
  let live = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i],
      b = indices[i + 1],
      c = indices[i + 2];
    if (!same(a, b) && !same(a, c) && !same(b, c)) live += 3;
  }
  return live;
}

// Preserve rig nodes, mesh splits, named materials and vertex paint.
// No decimation. Compression happens only after the Blender export.
async function models(props = false) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'draco3d.encoder': await draco.createEncoderModule(),
    'draco3d.decoder': await draco.createDecoderModule(),
  });
  const signature = (doc, input = false) => {
    const root = doc.getRoot();
    return JSON.stringify({
      nodes: root.listNodes().map((n) => n.getName()),
      meshes: root
        .listMeshes()
        .map((m) =>
          m
            .listPrimitives()
            .map((p) => [
              p.getMaterial()?.getName(),
              p.listSemantics().sort(),
              input ? activeIndices(p) : p.getIndices().getCount(),
            ]),
        ),
    });
  };
  const stats = new Map(),
    pending = [];
  for (const name of props ? ['aftermath'] : ['forge', 'marine', 'grafted', 'salvage']) {
    const doc = await io.read(join(source, 'models', name + '.glb'));
    const original = signature(doc, true);
    doc
      .createExtension(KHRDracoMeshCompression)
      .setRequired(true)
      .setEncoderOptions({
        method: KHRDracoMeshCompression.EncoderMethod.EDGEBREAKER,
        encodeSpeed: 1,
        decodeSpeed: 4,
        quantizationBits: { POSITION: 20, NORMAL: 12, COLOR: 16 },
      });
    const data = await io.writeBinary(doc);
    const decoded = await io.readBinary(data);
    if (signature(decoded) !== original) throw Error('Model mismatch: ' + name);
    for (const node of decoded.getRoot().getDefaultScene().listChildren()) {
      let triangles = 0;
      node.traverse((part) => {
        for (const p of part.getMesh()?.listPrimitives() ?? []) {
          if (p.getMode() !== 4) throw Error('Budget expects triangles');
          triangles += p.getIndices().getCount() / 3;
        }
      });
      stats.set(node.getName(), triangles);
    }
    pending.push(['models/' + name + '.draco.glb', data]);
  }
  const checked = checkModels(Object.fromEntries(stats), props ? 'props' : 'original');
  for (const [asset, count] of Object.entries(checked))
    console.log(asset, count, '/', limits[asset]);
  if (!props) pending.push(['models/armor.webp', await armorTrim()]);
  await Promise.all(pending.map(([name, bytes]) => save(name, bytes)));
}

const jobs = {
  studio: async () => save('studio/orbit.webp', await orbit()),
  audio,
  music,
  textures,
  sprites,
  models,
  props: () => models(true),
  interiors: () => interiors(save),
  grain: () => grain(save),
};
const selected = process.argv.slice(2);
await Promise.all((selected.length ? selected : Object.keys(jobs)).map((key) => jobs[key]()));
