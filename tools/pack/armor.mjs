import sharp from 'sharp';

// UV tiles match build_marine.py. RG = tangent slopes, B = cavity + edge wear.
// Leave tile 0 flat for undersides, cables, glass and illuminated cells.
export async function armorTrim() {
  const N = 160,
    size = N * 4,
    out = Buffer.alloc(size * size * 3);
  const clamp = (x) => Math.max(0, Math.min(1, x));
  const abs = Math.abs;
  function relief(id, x, y) {
    if (!id) return [0, 0.8];
    let h = 0,
      ao = 0.8;
    const step = (d, w) => clamp(0.5 - d / w);
    function stamp(d, height, shade, w = 0.033) {
      const t = step(d, w);
      h += height * t;
      ao += shade * t + 0.12 * step(abs(d - w * 0.46) - 0.006, 0.013);
    }
    const box = (x, y, w, h, r = 0.024) =>
      Math.hypot(Math.max(0, abs(x) - w + r), Math.max(0, abs(y) - h + r)) - r;
    const seam = (d, w = 0.009) => stamp(abs(d) - w, -1.16, -0.48, 0.027);
    const bolt = (x, y) => {
      const r = Math.hypot(x, y);
      stamp(r - 0.049, -1.4, -0.54);
      stamp(r - 0.031, 1.56, 0.53, 0.012);
      if (r < 0.024) seam(y + 0.47 * x, 0.004);
    };
    const X = abs(x),
      Y = abs(y);
    stamp(Math.max(X, Y) - 0.965, -2.05, -0.36, 0.083);
    const cut = box(x, y, 0.854, 0.856, 0.142);
    if ([1, 2, 5, 7, 9, 13, 14, 15].includes(id)) {
      seam(cut, 0.012);
      stamp(cut + 0.03, 0.68, 0.01, 0.052);
      bolt(X - 0.699, Y - 0.682);
    }
    if (id === 3 || id === 12) {
      const f = abs(((y + 1.5) % 0.25) - 0.125);
      stamp(f - 0.054, 0.79, 0.023, 0.034);
      seam(f - 0.094);
      if (id === 12) seam(abs(((x + y * 0.22 + 1.5) % 0.25) - 0.125) - 0.084);
    }
    if ([4, 6, 9, 10, 11].includes(id)) {
      const bays = id === 10 ? 8 : 6;
      const u = abs((((x + 1) * bays * 0.5) % 1) - 0.5) * 2;
      const d = box(u, y, 0.908, 0.784, 0.16);
      seam(d, 0.027);
      stamp(d + 0.04, 0.97, 0.015, 0.077);
      if (id !== 6) bolt(u - 0.614, Y - 0.546);
      if (id === 4 || id === 11 || id === 10) {
        for (let i = -1; i <= 1; i++)
          stamp(box(u, y + i * 0.216 - 0.14 * u, 0.492, 0.053, 0.051), -1.6, -0.52, 0.053);
      }
    }
    if (id === 2 || id === 7 || id === 14) {
      seam(Y - 0.493 + 0.37 * X, 0.016);
      if (id === 14) stamp(X - 0.093, 1.47, 0.075, 0.05);
      else stamp(Math.hypot(x, y) - 0.206, -0.88, -0.25);
    }
    if ([5, 8, 13, 15].includes(id)) {
      const u = id === 5 ? X * 0.95 + 0.05 : x;
      const v = id === 13 ? y - 0.156 * x : id === 5 ? (y - 0.262 * x + 0.127) * 1.59 : y;
      stamp(box(u, v, 0.649, 0.52, 0.139), -0.69, -0.21);
      for (let j = -2; j <= 2; j++) {
        if (id === 13 && abs(j) > 1) continue;
        const d = box(u, v + j * 0.179, 0.54 - 0.029 * abs(j), 0.046, 0.044);
        stamp(d, -1.35, -0.49);
        stamp(box(u, v + j * 0.179 - 0.061, 0.49, 0.014, 0.013), 0.55, 0.098);
      }
    }
    return [h, clamp(ao)];
  }
  for (let id = 0; id < 16; id++) {
    const heights = new Float32Array(N * N);
    const offset = (i) => 3 * (((id >> 2) * N + Math.floor(i / N)) * size + (id % 4) * N + (i % N));
    for (let i = 0; i < N * N; i++) {
      const norm = (t) => Math.max(-1, Math.min(1, (((t + 0.5) / N - 0.5) * 2) / 0.93));
      const [h, ao] = relief(id, norm(i % N), norm(Math.floor(i / N)));
      heights[i] = h;
      out[offset(i) + 2] = Math.round(255 * ao);
    }
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const i = y * N + x;
        const dx = heights[x ? i - 1 : i] - heights[x < N - 1 ? i + 1 : i];
        const dy = heights[y ? i - N : i] - heights[y < N - 1 ? i + N : i];
        const k = 127 / Math.hypot(dx, dy, 1.55);
        out[offset(i)] = Math.round(128 + dx * k);
        out[offset(i) + 1] = Math.round(128 + dy * k);
      }
  }
  return sharp(out, { raw: { width: size, height: size, channels: 3 } })
    .webp({ lossless: true, effort: 6 })
    .toBuffer();
}
