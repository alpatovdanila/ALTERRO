import sharp from 'sharp';

// One block per room, a square deck plus a shorter bulkhead sample below it.
// Edge texels wrap through a 16px gutter so mip selection never joins decks.
const width = 1536,
  height = 3840;
const size = 480;
const mod = (x, n) => x - n * Math.floor(x / n);
const edge = (x, n) => Math.min(mod(x, n), n - mod(x, n));
const hash = (x, y) => {
  const a = Math.sin(x * 37.53 + y * 84.17) * 41894;
  return a - Math.floor(a);
};
const tau = 2 * Math.PI;
const grain = (x, y) => Math.sin(x * 0.45 + Math.sin(y * 0.08) + 2 * Math.sin(x * 0.042 + y * 0.027));
const dot = (x, y) => Math.sqrt(x * x + y * y);

// RGB paint, relief height in texels and perceptual roughness.
function sample(rgb, h, roughness, gain = 1) {
  return [((rgb >> 16) & 255) * gain, ((rgb >> 8) & 255) * gain, (rgb & 255) * gain, h, roughness];
}
function plates(x, y, w, h, body, trim, cut = 0, rough = 0.58) {
  const u = edge(x, w),
    v = edge(y, h),
    d = Math.min(u, v, (u + v - cut) * 0.707);
  const bolt = dot(u - 9, v - 9);
  if (d < 1.55) return sample(0x171c22, -2, 0.81);
  if (d < 3.6) return sample(trim, -0.64, 0.36, 1.14);
  if (bolt < 3.4) return sample(bolt > 2.65 || bolt < 1.4 ? 0x292d30 : 0x9e957e, -0.77, 0.41);
  return sample(body, 0, rough, 0.9 + hash(Math.floor(x / w), Math.floor(y / h)) * 0.18);
}
function slats(x, y, w = 10, h = 40) {
  const d = Math.min(edge(x, w), edge(y, h));
  return d < 2.1 ? sample(0x686967, 0.54, 0.42, 1 - d * 0.145) : sample(0x171b1b, -2, 0.85);
}
function wood(x, y) {
  const row = Math.floor(x / 30);
  const along = y + 60 * mod(row * 5, 4);
  const d = Math.min(edge(x, 30), edge(along, 240));
  if (d < 0.74) return sample(0x34251c, -0.69, 0.67);
  const knot = dot(edge(x + 6 * row, 30), edge(along + 17, 160) * 0.28);
  const wave = x + Math.sin((y * tau) / 120) * 0.34 + 5 * Math.exp(-knot * 0.18);
  const shade =
    0.88 +
    0.22 * hash(row, mod(Math.floor(along / 240), 2)) +
    0.055 * grain(wave * 5.6, y * 0.17) +
    0.038 * Math.sin(wave * 8.6);
  return sample(0xb77b50, 0.055 * Math.sin(wave * 3), 0.47, shade);
}
function paving(x, y, w, h, body, other) {
  const u = edge(x, w),
    v = edge(y, h);
  const d = Math.min(u, v);
  const alt = mod(Math.floor(x / w) + Math.floor(y / h), 2);
  if (d < 1.5) return sample(0x57534b, -0.91, 0.73);
  return sample(
    alt ? body : other,
    Math.min(0, (d - 3) * 0.51),
    0.34,
    0.93 + 0.12 * hash(Math.floor(x / w), Math.floor(y / h)),
  );
}
function deck(room, x, y) {
  const u = edge(x, 240),
    v = edge(y, 240);
  switch (room) {
    case 1:
    case 2: {
      const shift = 9 * Math.sin((x * tau) / 240) + 4 * Math.cos((y * tau) / 160);
      const d = Math.sin(((y + shift) * tau) / 40) + 0.63 * Math.cos(((x + shift) * tau) / 24);
      const ash = room === 1;
      return sample(ash ? 0x878b92 : 0x985e3c, d * (ash ? 0.31 : 0.78), 0.89, 0.9 + 0.14 * d);
    }
    case 3: {
      if (v < 16) return slats(x, y + 20, 8, 40);
      if (v < 21) return sample(0x91694c, 0.68, 0.44);
      const seam = edge(x + (y > 240 ? 120 : 0), 240);
      if (seam < 1.8) return sample(0x1e252b, -1, 0.74);
      if (seam < 4.2) return sample(0x84969e, 0.58, 0.4);
      if (seam < 12 && edge(y, 40) < 3.1) return sample(0x4c4946, -0.92, 0.52);
      return sample(0x65727b, 0.08 * grain(x, y), 0.51, 0.91 + 0.09 * Math.sin(x * 0.19));
    }
    case 4: {
      if (u < 13) return slats(y, x, 12, 30);
      if (u < 20) return sample(0xbd8236, 0.3, 0.46);
      const p = plates(x, y, 240, 240, 0x807d72, 0x889093);
      const a = edge(x + y, 20),
        b = edge(x - y, 20);
      if (v > 17 && Math.min(a, b) < 2.1 && Math.max(a, b) > 4) return sample(0x948f82, 0.47, 0.42);
      return p;
    }
    case 5: {
      if (v < 15) return sample(mod(x - y, 40) < 19 ? 0x9d542d : 0x3a3532, -0.33, 0.68);
      if (v < 20) return sample(0x94806e, 0.61, 0.41);
      if (u < 12) return slats(y, x, 8, 30);
      const p = plates(x, y, 120, 240, 0x625e55, 0xad7754, 8);
      if (edge(x, 120) > 18 && edge(x, 15) < 2.65 && v > 33) return sample(0x514b44, -0.64, 0.65);
      return p;
    }
    case 6:
      return wood(x, y);
    case 7: {
      const p = paving(x, y, 60, 60, 0xa7a894, 0x718481);
      if (edge(x, 60) > 4 && edge(y, 60) > 4 && hash(Math.floor(x / 2), Math.floor(y / 2)) > 0.93) {
        p[0] *= 0.83;
        p[1] *= 0.87;
        p[2] *= 0.84;
      }
      return p;
    }
    case 8: {
      if (u < 13) return slats(y, x + 20, 8, 40);
      if (u < 17) return sample(0xa48651, 0.31, 0.43);
      return paving(x + mod(Math.floor(y / 48), 2) * 48, y, 96, 48, 0x93755a, 0x987e60);
    }
    case 9: {
      if (u < 27 && v > 12) return slats(y, x, 7.5, 60);
      if (u < 30) return sample(0xaf8236, 0.32, 0.5);
      if (v > 12 && edge(x, 20) < 2 && u > 42) return sample(0x747169, 0.65, 0.47);
      return plates(x, y, 240, 120, 0x625e55, 0x8c8170);
    }
    case 10: {
      if (v < 22 && u > 10) return slats(x, y, 8, 60);
      if (u < 14 || v < 28) return plates(x, y, 240, 240, 0x6a5246, 0x926947, 4);
      const stripe = edge(y + u * 0.5, 20);
      return stripe < 2.1 ? sample(0x7d6854, 0.72, 0.44) : sample(0x4d4640, 0, 0.51);
    }
    case 11: {
      if (u < 15) return sample(u < 4 ? 0x243b4b : 0x428997, u < 4 ? -1 : 0.17, 0.37);
      if (u > 31 && edge(y, 120) > 29 && edge(y, 15) < 2.5) return sample(0x3d5765, -0.88, 0.5);
      return plates(x, y, 240, 120, 0x708798, 0x97aaa8, 15, 0.39);
    }
    case 12: {
      const d = Math.min(u, v, (u + v - 44) * 0.707);
      if (d < 0) return slats(x, y, 10, 30);
      if (d > 8 && d < 11) return sample(0xa7844a, 0.19, 0.3);
      if (d > 29 && d < 32) return sample(0x263936, -0.62, 0.45);
      return plates(x, y, 240, 240, 0x526561, 0xa17f53, 44, 0.53);
    }
    case 13: {
      const p = plates(x, y, 120, 120, 0xdbe3e4, 0x9caab2, 7, 0.4);
      if (edge(x, 120) < 18 && edge(y, 120) > 51) return sample(0x8097a8, -0.52, 0.49);
      return p;
    }
    case 14: {
      if (u > 46 && edge(x, 120) < 7 && edge(y, 60) > 6) return sample(0x282e37, -1, 0.76);
      if (u > 10 && u < 16 && v > 11) return sample(0x97433b, 0.17, 0.62);
      return plates(x, y, 240, 60, 0x616873, 0x67696b);
    }
    case 15: {
      if (edge(y, 120) < 12 && u > 13) return slats(x, y + 15, 8, 30);
      if (u > 15 && u < 21) return sample(0xbf8048, 0.62, 0.48);
      return plates(x, y, 240, 120, 0x795b48, 0xab7b48, 14, 0.63);
    }
  }
}

// Wall samples run bottom to top. Tall seams locate feet and ceiling rails.
function wall(room, x, y) {
  const u = edge(x, 240);
  if (room <= 2) return sample(0x5c5752, 0, 0.8);
  if (y < 13 || y > 213) return sample(0x272d30, -0.32, 0.56);
  if (y < 17 || y > 208) return sample(0x867a62, 0.75, 0.33);
  if (room === 6) {
    if (y < 78) return wood(x, y);
    if (y < 85) return sample(0xbd8b52, 1.12, 0.33);
    if (edge(x, 80) < 2) return sample(0x866044, -1.2, 0.53);
    return sample(0xc9a87f, 0.11 * grain(x, y), 0.76, 0.92 + 0.08 * Math.sin((x * tau) / 10));
  }
  if (room === 7 || room === 8) {
    if (y > 67 && y < 82) return sample(room === 7 ? 0x2d625f : 0xb1914e, 0.58, 0.36);
    if (room === 7) return paving(x, y, 48, 36, 0xc0c3ad, 0xb6bea8);
    return paving(x + mod(Math.floor(y / 30), 2) * 30, y, 60, 30, 0x346457, 0x487360);
  }
  if (room === 13) {
    if (y < 41) return slats(x, y, 10, 48);
    if (y < 53) return sample(0x548596, 0.66, 0.29);
    if (u < 5) return sample(0x495861, -1.8, 0.47);
    if (y > 145 && y < 150) return sample(0x86b9c9, -0.35, 0.4);
    return plates(x, y - 38, 120, 176, 0xe2edef, 0x8eabb7, 9, 0.35);
  }
  if (room === 9 || room === 10 || room === 15) {
    const dark = room === 10;
    if (y > 145 && y < 185) return slats(y, x, 8, 60);
    if (y > 79 && y < 92) return sample(dark ? 0x9a4f23 : 0xc39143, 1.15, 0.42);
    if (edge(x, 30) < 5) return sample(0x3d3936, -1, 0.74);
    return plates(x, y - 14, 120, 194, dark ? 0x62422c : room === 9 ? 0x89724d : 0x885031, 0x866950);
  }
  if (u < 15 && y > 45 && y < 166) return slats(y, x, 7, 40);
  if (y > 64 && y < 97) {
    const tint = room === 11 ? 0x498fa7 : room === 12 ? 0x6da794 : room === 4 ? 0xc1944f : 0xa75039;
    return sample(y < 68 || y > 94 ? 0x303a40 : tint, 0.2, 0.4);
  }
  const tint =
    room === 11
      ? 0x829eae
      : room === 12
        ? 0x495850
        : room === 4
          ? 0x82806f
          : room === 14
            ? 0x535e6c
            : room === 3
              ? 0x5b6568
              : 0x6b5750;
  return plates(x, y - 13, 240, 200, tint, 0x828278, 18);
}

export async function interiors(save) {
  const rgb = Buffer.alloc(width * height * 3),
    relief = Buffer.alloc(rgb.length);
  for (let room = 1; room <= 15; room++) {
    const left = ((room - 1) % 3) * 512,
      top = Math.floor((room - 1) / 3) * 768;
    for (const [sampleFn, offset, rows] of [
      [deck, 0, size],
      [wall, 512, 224],
    ]) {
      const heights = new Float32Array(size * rows);
      const index = (x, y) => mod(y, rows) * size + mod(x, size);
      for (let y = 0; y < rows; y++)
        for (let x = 0; x < size; x++) {
          const [r, g, b, h, rough] = sampleFn(room, x, y);
          const j = ((top + offset + y + 16) * width + left + x + 16) * 3;
          const noise = hash(x, y) - 0.5;
          // Worn peaks and grime on the recessed flanks. Break up plain
          // areas with short grain-aligned scratches in the brushed finish.
          const metal = room >= 3 && (room < 6 || room > 8);
          const abrasion = metal && h > -0.5 && hash(Math.floor((x + (y % 19)) / 18), y) > 0.966;
          const speck = metal && noise > 0.476 && h < 0;
          const grain = abrasion ? 17 : speck ? -22 : metal ? 10 : 6;
          const lift = grain * noise + (abrasion ? 15 : speck ? -13 : 0);
          // Buffer truncation wraps an overbright channel to black. This
          // showed up as yellow freckles on the brightest bridge panels.
          const byte = (v) => Math.min(255, Math.max(0, v));
          rgb[j] = byte(r + lift);
          rgb[j + 1] = byte(g + lift);
          rgb[j + 2] = byte(b + lift);
          relief[j + 2] = byte(rough * 255 + noise * 19 + (abrasion ? -39 : speck ? 38 : 0));
          heights[index(x, y)] = h + noise * 0.065 - (abrasion ? 0.18 : speck ? 0.38 : 0);
        }
      for (let y = -16; y < rows + 16; y++)
        for (let x = -16; x < size + 16; x++) {
          const j = ((top + offset + y + 16) * width + left + x + 16) * 3;
          const from = ((top + offset + mod(y, rows) + 16) * width + left + mod(x, size) + 16) * 3;
          if (j !== from) {
            rgb[j] = rgb[from];
            rgb[j + 1] = rgb[from + 1];
            rgb[j + 2] = rgb[from + 2];
            relief[j + 2] = relief[from + 2];
          }
          const dx = heights[index(x - 1, y)] - heights[index(x + 1, y)];
          const dy = heights[index(x, y - 1)] - heights[index(x, y + 1)];
          const f = 127 / Math.sqrt(4 + dx * dx + dy * dy);
          relief[j] = 128 + f * dx;
          relief[j + 1] = 128 + f * dy;
        }
    }
  }
  await Promise.all(
    [
      ['finishes', rgb],
      ['relief', relief],
    ].map(async ([name, data]) => {
      const texture = sharp(data, { raw: { width, height, channels: 3 } });
      await save(
        'pbr/' + name + '.avif',
        await texture.avif({ quality: 65, effort: 5, chromaSubsampling: '4:4:4' }).toBuffer(),
      );
    }),
  );
}
