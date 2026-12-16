import sharp from 'sharp';

// Bake the orbital sky into a single small image. No Three context, shader
// compilation or large textures are needed on the studio title card.
export async function orbit() {
  const width = 1920,
    height = 1080;
  let seed = 15015;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const grid = Float32Array.from({ length: 65536 }, () => random() - 0.5);
  const at = (x, y) => grid[(x & 255) + ((y & 255) << 8)];
  function field(x, y) {
    const i = Math.floor(x),
      j = Math.floor(y);
    let u = x - i,
      v = y - j;
    u = u * u * (3 - 2 * u);
    v = v * v * (3 - 2 * v);
    return (
      (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v
    );
  }
  function fbm(x, y) {
    let h = 0;
    for (let i = 0, k = 0.67; i < 8; i++, k *= 0.59) {
      h += k * field(x, y);
      const u = x * 1.72 - y * 1.17 + 1.94;
      y = x * 1.17 + y * 1.72;
      x = u;
    }
    return h;
  }
  const pixels = Buffer.alloc(width * height * 3);
  const clamp = (x) => Math.max(0, Math.min(1, x));
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const u = x / width,
        v = y / height;
      // A broad planetary limb, with a thin scattering layer and a single
      // shaft of copper light punching through a broken line of storm fronts.
      const d = Math.hypot(u - 0.61, ((v - 0.7) * height) / width - 1.026) - 1.026;
      const dx = u - 0.678,
        sun = Math.hypot(dx, d),
        streak = Math.exp(-Math.abs(d - 0.067 * dx) * 1630 - 16 * Math.abs(dx));
      const cloud = fbm(4 * u + 16, 3 * v);
      const dust = fbm(11 * u + 4 * v, 8 * v - 7 * u + cloud);
      const stars =
        Math.max(0, 1.05 - Math.abs(v + u * 0.44 - 0.462 + cloud * 0.16) * 4.6) *
        (1 + 0.58 * cloud + 1.63 * dust);
      let r = 3 + 6 * stars,
        g = 7 + 9 * stars,
        b = 11 + 13 * stars;
      if (d > 0) {
        const k = (9 + 21 * clamp(cloud + 0.3)) * Math.exp(-d * 12);
        r += k * 0.24;
        g += k * 0.55;
        b += k;
        if (random() < 0.00136) {
          const mag = 29 + random() ** 3 * 173;
          r += mag;
          g += mag;
          b += mag * 1.05;
        }
      } else {
        const tangent = Math.sqrt(-d);
        const a = fbm(14 * u, tangent * 11);
        const wind = fbm(38 * u + a * 3, tangent * 62 - a);
        const mountain = fbm(76 * u + wind * 1.4, tangent * 120 + a * 3);
        const lit = clamp(1.05 + 1.4 * wind + 0.8 * a + 1.77 * mountain) * Math.exp(35 * d);
        const valley = Math.max(0, 0.14 - Math.abs(mountain + 0.03)) * Math.max(0, 0.26 - wind);
        const spots = valley * (random() > 0.92 ? 1000 : 10);
        const haze = 35 * lit + spots;
        r = 3 + haze * 0.46;
        g = 5 + haze * 0.75;
        b = 7 + haze;
        const reflection =
          Math.exp(-26 * Math.abs(dx) + 21 * d) * clamp(mountain + wind * 0.6 + a * 0.4 + 0.24);
        r += 275 * reflection;
        g += 131 * reflection;
        b += 49 * reflection;
      }
      const limb = Math.exp(-Math.abs(d) * 495) * (1.26 + cloud * 0.48 + 1.1 * dust);
      const day = Math.exp(-Math.abs(dx) * 6);
      r += limb * (47 + 179 * day);
      g += limb * (112 + 54 * day);
      b += limb * (164 - 61 * day);
      const flare =
        210 * Math.exp(-sun * 33) + 125 * Math.exp(-sun * 9) + 254 * streak + 620 * Math.exp(-sun * 166);
      const glow = flare * (d > 0 ? 1 : 0.08 + 0.92 * Math.exp(320 * d));
      const shade = clamp(1.19 - 1.86 * ((u - 0.5) ** 2 + (v - 0.57) ** 2));
      const grain = (random() - 0.5) * 3;
      const offset = (y * width + x) * 3;
      pixels[offset] = Math.min(255, (r + glow * 1.32) * shade + grain);
      pixels[offset + 1] = Math.min(255, (g + glow * 0.596) * shade + grain);
      pixels[offset + 2] = Math.min(255, (b + glow * 0.287) * shade + grain);
    }
  return sharp(pixels, { raw: { width, height, channels: 3 } })
    .webp({ quality: 87, effort: 6 })
    .toBuffer();
}
