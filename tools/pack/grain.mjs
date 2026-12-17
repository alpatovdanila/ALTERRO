import sharp from 'sharp';

// Seamless detail at a much smaller world pitch than a floor plate. R/G
// carry signed normal slopes. B is fibre/peak exposure and controls both
// scattering and pigment. Bake offline so even castings need just one lookup.
const cell = 512,
  pad = 16,
  n = cell - 2 * pad;
const width = cell * 4,
  height = cell * 2;
const wrap = (i, k) => i - k * Math.floor(i / k);
const smooth = (x) => x * x * (3 - 2 * x);
const sat = (x) => Math.max(0, Math.min(1, x));
const turn = 2 * Math.PI;
function hash(x, y) {
  let s = Math.imul(x + 11431, 0x297a2d39) ^ Math.imul(y + 129, 0x46c9df5b);
  s = Math.imul(s ^ (s >>> 16), 0x45d9f3b);
  return ((s ^ (s >>> 16)) >>> 0) / 2147483648 - 1;
}
function noise(x, y, w, h = w) {
  x *= w / n;
  y *= h / n;
  const i = Math.floor(x),
    j = Math.floor(y),
    u = smooth(x - i),
    v = smooth(y - j);
  const a = wrap(i, w),
    b = wrap(j, h),
    c = (a + 1) % w,
    d = (b + 1) % h;
  return (hash(a, b) * (1 - u) + hash(c, b) * u) * (1 - v) + (hash(a, d) * (1 - u) + hash(c, d) * u) * v;
}
// Radial distance to the nearest seed and width of its cell boundary.
function grains(x, y, w, h = w) {
  x *= w / n;
  y *= h / n;
  const i = Math.floor(x),
    j = Math.floor(y);
  let nearest = 4,
    second = 4,
    value = 0;
  for (let ix = i - 1; ix <= i + 1; ix++)
    for (let iy = j - 1; iy <= j + 1; iy++) {
      const u = wrap(ix, w),
        v = wrap(iy, h);
      const dx = x - ix - 0.5 - 0.46 * hash(u, v),
        dy = y - iy - 0.5 - 0.46 * hash(u + 413, v);
      const d = dx * dx + dy * dy;
      if (d < nearest) {
        second = nearest;
        nearest = d;
        value = hash(u, v + 732);
      } else if (d < second) second = d;
    }
  return [Math.sqrt(nearest), Math.sqrt(second) - Math.sqrt(nearest), value];
}
function sample(tile, x, y) {
  const speck = hash(x, y),
    cloud = noise(x, y, 11) + 0.6 * noise(x, y, 27) + 0.35 * noise(x, y, 51);
  const fine = noise(x, y, 147) + speck * 0.42;
  switch (tile) {
    case 0: {
      // Brushed sheet. Long parallel grinds broken by crossing scuffs.
      const brush = noise(x, y, 10, 360) + 0.53 * noise(x, y, 41, 197);
      const nick = sat((noise(x, y + x, 11, 330) - 0.69) * 5);
      const cut = sat((noise(x, y, 17, 430) - 0.75) * 8);
      return [
        0.14 * brush + 0.045 * fine - 0.48 * nick - 0.31 * cut,
        0.19 * brush + 0.082 * cloud + 0.29 * cut - 0.31 * nick,
      ];
    }
    case 1: {
      // Rolled scale, pores and chipped powder coat.
      const [d, b, v] = grains(x, y, 66);
      const pore = sat((0.16 + 0.11 * v - 0.08 * cloud - d) * 10);
      const chip = sat((0.035 - b) * 27) * sat(-cloud * 2 - 0.55);
      return [
        0.14 * fine + 0.13 * cloud - 0.52 * pore - 0.32 * chip,
        0.13 * cloud + 0.095 * fine - 0.41 * pore + 0.33 * chip,
      ];
    }
    case 2: {
      // The saw grazes bent rings around a knot. Vessels follow the grain.
      const [k] = grains(x, y, 2, 1);
      const u = x + 17 * Math.exp(-k * k * 41) + 6 * noise(x, y, 5, 3) + 1.2 * noise(x, y, 57, 9);
      const ring = Math.pow(0.5 + 0.5 * Math.cos(turn * ((17 * u) / n + 0.42 * noise(u, y, 11, 2))), 6);
      const grain = noise(u, y, 213, 8) + 0.5 * noise(u, y, 129, 27);
      const pore = sat((noise(u, y, 307, 23) - 0.61) * 5),
        heart = sat((0.094 - k) * 14);
      return [
        0.093 * grain - 0.19 * pore - 0.065 * ring + 0.028 * speck,
        0.21 * grain - 0.19 * ring + 0.1 * cloud - 0.21 * pore - 0.43 * heart + 0.03,
      ];
    }
    case 3: {
      // 2 over, 2 under. Alternating warp and weft twist.
      const u = (x + 0.46 * cloud) / 5,
        v = (y + 0.32 * noise(x, y, 11)) / 5;
      const warp = wrap(Math.floor(u) - Math.floor(v), 4) < 2;
      const a = warp ? u : v,
        b = warp ? v : u;
      const fibre = Math.sin(Math.PI * wrap(a, 1)) ** 0.56;
      const thread = fibre * (0.85 + 0.11 * Math.cos(turn * (2 * a + 0.58 * b)) + 0.097 * speck);
      return [
        0.86 * thread + 0.037 * cloud,
        0.52 * (thread - 0.58) + (warp ? 0.052 : -0.052) + 0.078 * cloud + 0.08 * speck,
      ];
    }
    case 4: {
      // Injection moulded pebbled plastic, softer at polished high points.
      const [d, b, val] = grains(x + 0.3 * fine, y, 109);
      const pebble = 0.48 - d - 0.42 * sat((0.092 - b) * 8);
      return [0.47 * pebble + 0.034 * speck, 0.17 * pebble + 0.059 * val + 0.047 * cloud + 0.04 * fine];
    }
    case 5: {
      // Broken mineral aggregate with a finer matrix between stones.
      const [d, b, val] = grains(x + fine, y + cloud, 34);
      const stone = sat((b - 0.04 + 0.028 * fine) * 5) * sat(0.92 - d + 0.64 * val + 0.34 * cloud);
      return [
        0.28 * fine + 0.92 * stone + 0.34 * cloud,
        0.18 * cloud + 0.18 * fine + 0.38 * stone * val - 0.06,
      ];
    }
    case 6: {
      // Fired glaze. Pinholes, faint crazing and orange peel.
      const [d, b, v] = grains(x + 0.27 * fine, y + 0.2 * fine, 12);
      const crack = sat((0.021 - b) * 58) * sat((cloud - 0.38) * 2);
      const air = sat((0.072 - d) * 26) * sat(v + 0.17);
      return [
        0.058 * fine - 0.48 * air - 0.22 * crack + 0.15 * cloud,
        0.058 * fine + 0.073 * cloud - 0.37 * air - 0.43 * crack,
      ];
    }
    case 7: {
      // Bark splits lengthwise into warped carbonised ridges.
      const u = x + 5 * noise(x, y, 8, 7) + 0.9 * fine;
      const [d, b, v] = grains(u, y, 29, 6);
      const ridge = sat(b * 5) * (0.87 + 0.25 * v);
      const splinter = noise(u, y, 112, 19);
      return [
        1.32 * ridge + 0.28 * splinter + 0.22 * fine,
        0.49 * (ridge - 0.6) + 0.16 * splinter + 0.16 * fine + 0.18 * cloud - 0.12 * d,
      ];
    }
  }
}

export async function grain(save) {
  const data = Buffer.alloc(width * height * 3);
  const z = new Float32Array(n * n),
    ink = new Float32Array(n * n);
  const index = (x, y) => wrap(y, n) * n + wrap(x, n);
  for (let tile = 0; tile < 8; tile++) {
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const i = index(x, y);
        [z[i], ink[i]] = sample(tile, x, y);
      }
    for (let y = -pad; y < n + pad; y++)
      for (let x = -pad; x < n + pad; x++) {
        const i = ((Math.floor(tile / 4) * cell + y + pad) * width + (tile % 4) * cell + x + pad) * 3;
        const dx = z[index(x - 1, y)] - z[index(x + 1, y)],
          dy = z[index(x, y - 1)] - z[index(x, y + 1)];
        const norm = 127 / Math.sqrt(4 + dx * dx + dy * dy);
        data[i] = Math.round(127.5 + norm * dx);
        data[i + 1] = Math.round(127.5 + norm * dy);
        data[i + 2] = Math.round(255 * sat(0.5 + ink[index(x, y)]));
      }
  }
  const image = sharp(data, { raw: { width, height, channels: 3 } });
  await save(
    'pbr/grain.avif',
    await image.avif({ quality: 79, effort: 5, chromaSubsampling: '4:4:4' }).toBuffer(),
  );
}
