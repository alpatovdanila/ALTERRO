import { strict as assert } from 'node:assert';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { play } from './harness.mjs';

// Run with node tools/compare-memory.mjs after freezing both Vite roots.
// The probe queries WebGL bindings on storage changes. Never time a frame
// with this probe installed. Sub-image and sub-buffer writes do not resize.
function init() {
  localStorage.setItem('alterro-v3-graphics', 'mobile');
  const gl = WebGL2RenderingContext.prototype;
  const errors = [];
  const stores = new WeakMap();
  const living = new Set();
  let liveBytes = 0,
    peakBytes = 0;
  const formats = new Map();
  for (const [size, names] of [
    [1, 'R8 R8_SNORM R8I R8UI STENCIL_INDEX8'],
    [2, 'R16F R16I R16UI RG8 RG8_SNORM RG8I RG8UI RGB565 RGBA4 RGB5_A1 DEPTH_COMPONENT16'],
    [3, 'RGB8 RGB8_SNORM RGB8I RGB8UI SRGB8 DEPTH_COMPONENT24'],
    [
      4,
      'R32F R32I R32UI RG16F RG16I RG16UI RGBA8 RGBA8_SNORM RGBA8I RGBA8UI SRGB8_ALPHA8 RGB10_A2 RGB10_A2UI R11F_G11F_B10F RGB9_E5 DEPTH_COMPONENT32F DEPTH24_STENCIL8',
    ],
    [6, 'RGB16F RGB16I RGB16UI'],
    [8, 'RG32F RG32I RG32UI RGBA16F RGBA16I RGBA16UI DEPTH32F_STENCIL8'],
    [12, 'RGB32F RGB32I RGB32UI'],
    [16, 'RGBA32F RGBA32I RGBA32UI'],
  ]) {
    for (const name of names.split(' ')) formats.set(gl[name], { format: name, size });
  }
  function layout(internal, type = gl.UNSIGNED_BYTE) {
    if (formats.has(internal)) return formats.get(internal);
    // Unsized texImage formats specify their effective size via the type.
    const name = [
      'ALPHA',
      'LUMINANCE',
      'LUMINANCE_ALPHA',
      'RED',
      'RG',
      'RGB',
      'RGBA',
      'DEPTH_COMPONENT',
      'DEPTH_STENCIL',
    ].find((s) => gl[s] === internal);
    if (!name) throw Error('Unsupported internal format 0x' + internal.toString(16));
    const channels = { LUMINANCE_ALPHA: 2, RG: 2, RGB: 3, RGBA: 4 }[name] ?? 1;
    const packed = [gl.UNSIGNED_SHORT_5_6_5, gl.UNSIGNED_SHORT_4_4_4_4, gl.UNSIGNED_SHORT_5_5_5_1].includes(
      type,
    );
    const size = packed
      ? 2
      : type === gl.UNSIGNED_BYTE
        ? channels
        : type === gl.HALF_FLOAT || type === gl.UNSIGNED_SHORT
          ? channels * 2
          : type === gl.FLOAT
            ? channels * 4
            : type === gl.FLOAT_32_UNSIGNED_INT_24_8_REV
              ? 8
              : 4;
    return { format: name + '/' + size + 'B', size };
  }
  function hook(method, observe) {
    const issue = gl[method];
    gl[method] = function (...args) {
      const result = issue.apply(this, args);
      try {
        observe(this, ...args);
      } catch (e) {
        // Three catches upload exceptions. Keep unsupported allocations visible.
        if (errors.length < 10) errors.push(method + ': ' + e.message);
      }
      return result;
    };
  }
  function store(handle, kind) {
    if (!handle) throw Error('No bound ' + kind);
    if (!stores.has(handle)) {
      const row = { kind, bytes: 0 };
      stores.set(handle, row);
      living.add(row);
    }
    return stores.get(handle);
  }
  function resize(row, bytes) {
    if (!Number.isSafeInteger(bytes) || bytes < 0) throw Error('Invalid byte count ' + bytes);
    liveBytes += bytes - row.bytes;
    row.bytes = bytes;
    peakBytes = Math.max(peakBytes, liveBytes);
  }
  for (const type of ['Texture', 'Buffer', 'Renderbuffer']) {
    hook('delete' + type, (_, handle) => {
      const row = stores.get(handle);
      if (!row) return;
      resize(row, 0);
      living.delete(row);
      stores.delete(handle);
    });
  }
  // Query the actual binding so texture units and VAO element buffers cannot
  // alias one another. Only storage calls pay for the binding lookup.
  const targets = new Map(
    [
      'TEXTURE_2D',
      'TEXTURE_CUBE_MAP',
      'TEXTURE_3D',
      'TEXTURE_2D_ARRAY',
      'ARRAY_BUFFER',
      'ELEMENT_ARRAY_BUFFER',
      'COPY_READ_BUFFER',
      'COPY_WRITE_BUFFER',
      'PIXEL_PACK_BUFFER',
      'PIXEL_UNPACK_BUFFER',
      'TRANSFORM_FEEDBACK_BUFFER',
      'UNIFORM_BUFFER',
    ].map((name) => [gl[name], name]),
  );
  hook('bufferData', (ctx, target, data, usage, offset = 0, length = 0) => {
    const name = targets.get(target);
    const row = store(ctx.getParameter(gl[name + '_BINDING']), 'buffers');
    row.label = name;
    const stride = data?.BYTES_PER_ELEMENT ?? 1;
    resize(
      row,
      typeof data === 'number' ? data : length ? length * stride : data.byteLength - offset * stride,
    );
  });
  function rb(ctx, target, samples, internal, w, h) {
    const row = store(ctx.getParameter(gl.RENDERBUFFER_BINDING), 'renderbuffers');
    const { format, size } = layout(internal);
    row.label = format + ' ' + w + 'x' + h + ' ' + Math.max(samples, 1) + ' samples';
    resize(row, w * h * Math.max(samples, 1) * size);
  }
  hook('renderbufferStorage', (ctx, target, ...rest) => rb(ctx, target, 1, ...rest));
  hook('renderbufferStorageMultisample', rb);
  function texture(ctx, target) {
    const face = target - gl.TEXTURE_CUBE_MAP_POSITIVE_X;
    if (face >= 0 && face < 6) target = gl.TEXTURE_CUBE_MAP;
    const name = targets.get(target);
    const binding = gl[name.replace('TEXTURE_', 'TEXTURE_BINDING_')];
    const row = store(ctx.getParameter(binding), 'textures');
    row.target = name;
    row.faces ??= new Map();
    return row;
  }
  function level(row, face, index, info) {
    if (!row.faces.has(face)) row.faces.set(face, new Map());
    const levels = row.faces.get(face);
    const { w, h, d, size } = info;
    levels.set(index, { ...info, bytes: w * h * d * size });
  }
  function commit(row) {
    let bytes = 0;
    for (const levels of row.faces.values()) for (const l of levels.values()) bytes += l.bytes;
    resize(row, bytes);
  }
  function mipChain(row, face, base, stop, image) {
    const half = (n) => Math.max(1, Math.floor(n / 2));
    let { w, h, d } = image;
    for (let i = base; i < stop; i++) {
      level(row, face, i, { ...image, w, h, d });
      w = half(w);
      h = half(h);
      // Array layers stay constant while volumetric depth shrinks.
      if (row.target === 'TEXTURE_3D') d = half(d);
    }
  }
  function immutable(ctx, target, count, internal, w, h, d = 1) {
    const row = texture(ctx, target);
    row.immutable = true;
    row.faces.clear();
    const image = { ...layout(internal), w, h, d };
    for (let face = 0; face < (target === gl.TEXTURE_CUBE_MAP ? 6 : 1); face++)
      mipChain(row, face, 0, count, image);
    commit(row);
  }
  hook('texStorage2D', immutable);
  hook('texStorage3D', immutable);
  function mutable(ctx, target, index, internal, w, h, d, type) {
    const row = texture(ctx, target);
    const face = row.target === 'TEXTURE_CUBE_MAP' ? target - gl.TEXTURE_CUBE_MAP_POSITIVE_X : 0;
    level(row, face, index, { ...layout(internal, type), w, h, d });
    commit(row);
  }
  hook('texImage2D', (ctx, target, index, internal, ...args) => {
    if (args.length === 3) {
      const [, type, src] = args;
      mutable(
        ctx,
        target,
        index,
        internal,
        src.videoWidth || src.naturalWidth || src.width,
        src.videoHeight || src.naturalHeight || src.height,
        1,
        type,
      );
    } else mutable(ctx, target, index, internal, args[0], args[1], 1, args[4]);
  });
  hook('texImage3D', (ctx, target, i, fmt, w, h, d, border, source, type) =>
    mutable(ctx, target, i, fmt, w, h, d, type),
  );
  hook('copyTexImage2D', (ctx, target, i, fmt, x, y, w, h) => mutable(ctx, target, i, fmt, w, h, 1));
  // These builds upload uncompressed texels. Reject future block-compressed
  // requests explicitly instead of reporting their transfer size as storage.
  for (const method of ['compressedTexImage2D', 'compressedTexImage3D'])
    hook(method, () => {
      throw Error('Block-compressed textures need block size accounting');
    });
  hook('generateMipmap', (ctx, target) => {
    const row = texture(ctx, target);
    if (row.immutable) return;
    const base = ctx.getTexParameter(target, gl.TEXTURE_BASE_LEVEL);
    const max = ctx.getTexParameter(target, gl.TEXTURE_MAX_LEVEL);
    for (const [face, levels] of row.faces) {
      const image = levels.get(base);
      const span = Math.max(image.w, image.h, target === gl.TEXTURE_3D ? image.d : 1);
      mipChain(row, face, base, 1 + Math.min(max, base + Math.floor(Math.log2(span))), image);
    }
    commit(row);
  });
  window.storageSnapshot = (detail) => {
    if (errors.length) throw Error(errors.join('\n'));
    const summary = { bytes: liveBytes, peakBytes };
    for (const kind of ['textures', 'renderbuffers', 'buffers']) {
      const groups = new Map();
      const result = (summary[kind] = { count: 0, bytes: 0 });
      for (const row of living) {
        if (row.kind !== kind) continue;
        result.count++;
        result.bytes += row.bytes;
        if (!detail) continue;
        let label = row.label;
        if (row.faces) {
          const levels = row.faces.values().next().value;
          const { format, w, h, d } = levels.get(Math.min(...levels.keys()));
          label =
            row.target +
            ' ' +
            format +
            ' ' +
            w +
            'x' +
            h +
            'x' +
            d +
            ' ' +
            row.faces.size +
            ' faces ' +
            levels.size +
            ' levels';
        }
        if (!groups.has(label)) groups.set(label, { label, count: 0, bytes: 0 });
        const group = groups.get(label);
        group.count++;
        group.bytes += row.bytes;
      }
      if (detail) result.groups = [...groups.values()].sort((a, b) => b.bytes - a.bytes);
    }
    return summary;
  };
}

const directory = resolve(process.env.BENCH_DIR || 'shots/performance-v35');
const viewport = {
  width: Number(process.env.BENCH_WIDTH ?? 390),
  height: Number(process.env.BENCH_HEIGHT ?? 844),
};
const report = {
  viewport,
  deviceScaleFactor: 3,
  audio: false,
  preset: 'mobile',
  measurement:
    'WebGL2 requested bytes outstanding after explicit deletions. Peak includes startup. Excludes canvas, browser and driver overhead, CPU-side copies and shader programs.',
};
// Run sequentially to keep each inventory in a clean browser context.
for (const name of ['v3', 'v35']) {
  await play(
    viewport,
    true,
    async (page) => {
      const data = await page.evaluate(() => {
        const app = window.__alterro;
        const stage = app.stage;
        const ctx = stage.renderer.getContext();
        const graphics = {
          preset: stage.preset,
          aa: stage.aaMode,
          world: [stage.worldSize.width, stage.worldSize.height],
        };
        const capture = (detail) => {
          if (ctx.isContextLost()) throw Error('Lost WebGL context');
          return { ...window.storageSnapshot(detail), three: { ...stage.renderer.info.memory } };
        };
        const menu = capture(true);
        app.beginRun('overload', 'runandgun', 724, 'hard');
        const rooms = [];
        for (let room = 1; room <= 15; room++) {
          if (room > 1) app.game.loadRoom(room, false);
          app.game.invulnT = 90;
          app.game.playerPos.set(0, 0, 4);
          stage.snapCamera(4);
          app.step(15);
          rooms.push({ room, ...capture(room === 15) });
        }
        return { graphics, menu, rooms };
      });
      assert.equal(data.graphics.preset, report.preset);
      assert(data.menu.textures.bytes && data.menu.buffers.bytes);
      report[name] = data;
    },
    { root: resolve(directory, name), mobile: true, deviceScaleFactor: 3, init },
  );
}
assert.deepEqual(report.v3.graphics, report.v35.graphics);
const delta = (a, b) => ({
  bytes: b.bytes - a.bytes,
  textures: b.textures.bytes - a.textures.bytes,
  renderbuffers: b.renderbuffers.bytes - a.renderbuffers.bytes,
  buffers: b.buffers.bytes - a.buffers.bytes,
  peakBytes: b.peakBytes - a.peakBytes,
});
report.deltaBytes = {
  menu: delta(report.v3.menu, report.v35.menu),
  room15: delta(report.v3.rooms.at(-1), report.v35.rooms.at(-1)),
};
const path = resolve(directory, 'memory.json');
await writeFile(path, JSON.stringify(report, null, 2) + '\n');
console.table(
  [
    ['v3', report.v3],
    ['v35', report.v35],
  ].flatMap(([name, data]) =>
    [data.menu, data.rooms.at(-1)].map((s) => ({
      name,
      room: s.room ?? 'menu',
      bytes: s.bytes,
      textures: s.textures.bytes,
      buffers: s.buffers.bytes,
      renderbuffers: s.renderbuffers.bytes,
      peakBytes: s.peakBytes,
    })),
  ),
);
console.log(path);
