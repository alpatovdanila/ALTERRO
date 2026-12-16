import * as T from 'three';
import { Rng } from '../core/rng';
import { instrumentClock } from './instruments';
import { projectSkylight } from './skylight';
import type { Collider, FxReg, ZoneVent } from './zones';

const pi = Math.PI,
  turn = 2 * pi;
const up = new T.Vector3(0, 1, 0);
const vec = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const radial = (at: T.Vector3, angle: number, r: number, rise = 0) =>
  vec(at.x + r * Math.cos(angle), at.y + rise, at.z + r * Math.sin(angle));
type Point = T.Vector3;

// One indexed surface per finish. Branches, leaf folds, spun metal mouldings
// and glass all share the same grid builder. Nothing is rebuilt during play.
class Surface {
  xyz: number[] = [];
  rgb: number[] = [];
  uv: number[] = [];
  faces: number[] = [];
  point(p: Point, color: T.Color, tone = 1, u = 0, v = 0) {
    this.xyz.push(p.x, p.y, p.z);
    this.rgb.push(color.r * tone, color.g * tone, color.b * tone);
    this.uv.push(u, v);
  }
  grid(n: number, rows: number, visit: (i: number, j: number) => void) {
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= n; i++) {
        const k = this.xyz.length / 3,
          prev = k - n - 1;
        visit(i, j);
        if (i && j) this.faces.push(prev - 1, k - 1, prev, prev, k - 1, k);
      }
  }
  // Sweep a continuously changing radius down a curved centre line.
  stem(path: Point[], start: number, end: number, color: number, sides = 5) {
    const shade = new T.Color(color);
    const dir = vec(),
      across = vec(1, 0, 0),
      other = vec(),
      p = vec();
    const last = path.length - 1;
    this.grid(sides, last, (i, j) => {
      if (!i) {
        dir.subVectors(path[Math.min(j + 1, last)], path[Math.max(0, j - 1)]).normalize();
        if (Math.abs(dir.dot(across)) > 0.98) across.copy(Math.abs(dir.y) > 0.9 ? vec(0, 0, 1) : up);
        other.crossVectors(across, dir).normalize();
        across.crossVectors(dir, other).normalize();
      }
      const a = (i * turn) / sides,
        r = T.MathUtils.lerp(start, end, j / last);
      p.copy(path[j])
        .addScaledVector(across, r * Math.cos(a))
        .addScaledVector(other, r * Math.sin(a));
      this.point(p, shade, 0.86 + 0.14 * Math.cos(a * 3));
    });
  }
  spin(center: Point, profile: [number, number][], color: number, segments = 32) {
    const shade = new T.Color(color);
    this.grid(segments, profile.length - 1, (i, j) => {
      const [radius, y] = profile[j];
      this.point(
        radial(center, (i * turn) / segments, radius, y),
        shade,
        1,
        i / segments,
        j / (profile.length - 1),
      );
    });
  }
  attach(root: T.Group, material: T.Material, name: string, cast = true) {
    const geometry = new T.BufferGeometry();
    geometry.name = name;
    geometry.setAttribute('position', new T.Float32BufferAttribute(this.xyz, 3));
    geometry.setAttribute('color', new T.Float32BufferAttribute(this.rgb, 3));
    geometry.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
    geometry.setIndex(this.faces);
    geometry.computeVertexNormals();
    const mesh = new T.Mesh(geometry, material);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  }
}

// One shared mipmapped cutout for every leaf, including its shadow pass.
// The texture carries the serrated outline, midrib, folded edges and veins.
function leafTexture() {
  const size = 96;
  const pixels = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) {
    const t = (j + 0.5) / size;
    const arc = Math.sin(t * pi) ** 0.72;
    for (let i = 0; i < size; i++) {
      const x = (2 * i + 1) / size - 1;
      const d = Math.abs(x);
      const vein = Math.cos((t - 0.21 * d) * 64);
      const edge = arc * (0.956 + 0.029 * vein);
      const tone = 0.86 - 0.17 * d + 0.067 * vein + 0.25 * Math.exp(-d * 34) + 0.085 * x;
      const k = 4 * (j * size + i);
      pixels[k] = pixels[k + 1] = pixels[k + 2] = Math.min(255, tone * 240);
      pixels[k + 3] = d <= edge ? 255 : 0;
    }
  }
  const texture = new T.DataTexture(pixels, size, size);
  texture.generateMipmaps = true;
  texture.magFilter = T.LinearFilter;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// Feather the canopy only where the marine is actually behind the foliage.
export const gardenPlayer = { value: vec(0, -100, 0) };
function finish(leaf = false, metal = false) {
  const mat = new T.MeshStandardMaterial({
    vertexColors: true,
    map: leaf ? leafTexture() : null,
    alphaTest: leaf ? 0.43 : 0,
    side: T.DoubleSide,
    roughness: metal ? 0.36 : 0.68,
    metalness: metal ? 0.73 : 0.01,
  });
  mat.customProgramCacheKey = () => (leaf ? 'orangery-foliage' : 'orangery-frame');
  mat.onBeforeCompile = (s) => {
    projectSkylight(s);
    s.uniforms.gardenPlayer = gardenPlayer;
    s.uniforms.clock = instrumentClock;
    const varying = 'varying vec3 centre;\n';
    s.vertexShader =
      varying +
      'uniform vec3 gardenPlayer; uniform float clock;\n' +
      s.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      centre=-(viewMatrix*vec4(gardenPlayer,1.)).xyz;
      ${
        leaf
          ? `float wind=sin(position.x*1.41+position.z+clock*1.74)+.45*sin(position.z*3.1-clock*2.15);
               transformed.x+=.014*wind*uv.y*uv.y;
               transformed.y+=.009*wind*uv.y;`
          : ''
      }
    `,
      );
    s.fragmentShader =
      varying +
      s.fragmentShader.replace(
        '#include <color_fragment>',
        `
      #include <color_fragment>
      vec2 relative=vViewPosition.xy*centre.z/vViewPosition.z-centre.xy;
      float d=length(relative*vec2(1.,.77));
      if(vViewPosition.z<centre.z-.32 && d<1.6){
        float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
        if(noise>smoothstep(.85,1.6,d)) discard;
      }
      ${
        leaf
          ? `
        totalEmissiveRadiance+=diffuseColor.rgb*(gl_FrontFacing?.045:.085);
      `
          : ''
      }
    `,
      );
  };
  return mat;
}

function glazing() {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { clock: instrumentClock },
    vertexShader: `
      varying vec3 N,V; varying vec2 coord;
      void main(){
        vec4 mv=modelViewMatrix*vec4(position,1.);
        V=-mv.xyz;N=normalMatrix*normal;coord=uv;
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader: `
      varying vec3 N,V; varying vec2 coord;
      uniform float clock;
      void main(){
        vec3 n=normalize(N),v=normalize(V);
        float rim=pow(1.-clamp(dot(n,v),0.,1.),3.);
        vec3 R=reflect(-v,n);
        float strip=pow(max(0.,dot(R,normalize(vec3(-.5,.57,.61)))),44.);
        float lamp=pow(max(0.,dot(R,normalize(vec3(.69,.46,.41)))),110.);
        vec2 st=coord*vec2(165.,48.);
        float id=fract(sin(dot(floor(st),vec2(15.71,63.31)))*4751.);
        float dew=(1.-smoothstep(.03,.24,length(fract(st)-vec2(.2+.6*id,.53))))*step(.74,id);
        float rain=1.-smoothstep(.0,.032,abs(fract(st.x)-.5));
        float wet=dew*.42+rain*.13*smoothstep(.86,1.,sin(floor(st.x)*7.+clock*.5+coord.y*4.));
        float glare=strip*.73+lamp*.84+wet;
        gl_FragColor=vec4(vec3(.12,.33,.31)+rim*.42+glare, .032+.28*rim+glare*.42+.11*(1.-smoothstep(.0,.095,coord.y)));
      }`,
  });
}

// Whorls of folded, arched blades and pinnate fern fronds. Painted vertex
// values darken the crown interiors and vary independently on each blade.
export function orangery(root: T.Group, fx: FxReg, colliders: Collider[], vents: ZoneVent[]) {
  const rand = new Rng(81262),
    rr = (a: number, b: number) => rand.range(a, b);
  const wood = new Surface(),
    canopy = new Surface(),
    walls: Surface[] = [],
    frame = new Surface(),
    glass = new Surface(),
    lamps = new Surface();
  let leaves = canopy;
  const deep = [0x235f40, 0x285735, 0x398145, 0x629a3a, 0x67912d];
  const citrus = [0x437824, 0x638d2d, 0x829e28, 0x34632c, 0x7ea746];
  const lime = [0x78a536, 0x8dbb3c, 0x478143, 0x8fa733];
  const bark = 0x775436;
  function blade(
    base: Point,
    a: number,
    len: number,
    width: number,
    h: number,
    bend: number,
    color: number,
    steps = 4,
  ) {
    const shade = new T.Color(color).multiplyScalar(rr(0.5, 1.12));
    const roll = rr(-0.5, 0.5),
      twist = rr(-0.42, 0.42);
    // A single card per leaf. Only tall fronds need an extra bend.
    steps = steps === 5 && Math.abs(bend) > 0.21 && base.y < 3 ? 2 : 1;
    leaves.grid(1, steps, (i, j) => {
      const t = j / steps,
        s = i * 2 - 1,
        arch = Math.sin(t * pi);
      const w = s * width;
      const p = radial(base, a, len * t, h * t + bend * (steps === 1 ? 0.72 * t : arch));
      const v = radial(p, a + pi * 0.5, w + t * t * twist * width, w * roll);
      leaves.point(v, shade, 0.73 + 0.76 * t, i, t);
    });
  }
  function fan(base: Point, r: number, height: number, count: number, colors = deep) {
    const phi = rr(0, turn);
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      blade(
        base,
        phi + i * 2.4,
        r * rr(0.68, 1.08) * (1 - 0.59 * t),
        r * rr(0.093, 0.193),
        height * (t - 0.15) * rr(0.76, 1.23),
        rr(0.16, 0.44) * height,
        rand.pick(colors),
        5,
      );
    }
  }
  function fern(base: Point, a: number, r: number, h: number) {
    const pts: Point[] = [];
    for (let j = 0; j <= 10; j++) {
      const t = j / 10;
      const p = radial(base, a, r * t, h * t + r * 0.34 * Math.sin(pi * t));
      pts.push(p);
      if (!j) continue;
      for (const side of [-1, 1]) {
        const len = (1 - 0.74 * t) * r * 0.33;
        blade(p, a + side * 1.03, len, 0.21 * len, 0.023, 0.24 * len, rand.pick(lime), 2);
      }
    }
    // The thin central rib is a two-sided strip running through the leaflets.
    const shade = new T.Color(0xa0ae42);
    wood.grid(1, 5, (i, j) => {
      const halfWidth = T.MathUtils.lerp(0.012, 0.003, j / 5);
      wood.point(radial(pts[2 * j], a + pi / 2, i ? halfWidth : -halfWidth), shade);
    });
  }
  function fruit(p: Point, r: number, peel: number) {
    const q = radial(p, rr(0, turn), 0.019, -r * 1.17);
    // Two staggered rings with shared poles. Avoid almost coincident
    // vertices and sliver faces at both ends of each small fruit.
    const shade = new T.Color(peel);
    const k = wood.xyz.length / 3;
    wood.point(vec(q.x, q.y - r, q.z), shade, 0.64);
    for (let i = 0; i < 6; i++) {
      const a = (i * turn) / 6;
      wood.point(radial(q, a, r * 0.92, -r * 0.42), shade, 0.84);
      wood.point(radial(q, a + pi / 6, r * 0.92, r * 0.42), shade);
    }
    wood.point(vec(q.x, q.y + r, q.z), shade, 1.12);
    for (let i = 0; i < 6; i++) {
      const a = k + 1 + i * 2,
        b = k + 1 + ((i + 1) % 6) * 2;
      wood.faces.push(k, a, b, a, a + 1, b, b, a + 1, b + 1, k + 13, b + 1, a + 1);
    }
    blade(p, rr(0, turn), r * 1.36, r * 0.53, -0.043, 0.045, 0x57831e, 3);
  }
  function orangeTree(o: Point, r: number, h: number, type: number) {
    const phi = type * 1.7;
    const trunk = [
      o,
      radial(o, phi, 0.11 * r, h * 0.16),
      radial(o, phi + 2, 0.054 * r, h * 0.34),
      radial(o, phi + 3, 0.103 * r, h * 0.54),
      radial(o, phi + 1, 0.07 * r, h * 0.77),
    ];
    wood.stem(trunk, r * 0.116, r * 0.029, bark, 8);
    for (let i = 0; i < 8; i++) {
      const a = i * 2.4;
      wood.stem(
        [trunk[1], radial(o, a, 0.15 * r, 0.08 * h), radial(o, a + 0.36, 0.34 * r, 0.01)],
        0.044 * r,
        0.009 * r,
        bark,
      );
    }
    for (let i = 0; i < 14; i++) {
      const t = i / 14,
        a = i * 2.4 + phi,
        d = (0.37 + 0.28 * Math.sin(t * 4 + 0.4)) * r;
      const joint = trunk[i < 6 ? 2 : i < 11 ? 3 : 4];
      const fork = radial(o, a - 0.27, d * 0.62, h * (0.45 + t * 0.39));
      const tip = radial(o, a, d, h * (0.53 + t * 0.39 + rr(-0.034, 0.034)));
      wood.stem(
        [
          joint,
          joint
            .clone()
            .lerp(fork, 0.52)
            .addScaledVector(up, -h * 0.048),
          fork,
          tip,
        ],
        r * (0.043 - 0.024 * t),
        0.021,
        bark,
        5,
      );
      for (let j = -1; j <= 1; j++) {
        const yaw = a + j * 1.8;
        const end = radial(tip, yaw, r * rr(0.08, 0.14), 0.049 * h);
        const mid = tip.clone().lerp(end, 0.58).addScaledVector(up, -0.09);
        wood.stem([tip, mid, end], 0.022, 0.008, 0x62412a, 3);
        const count = type === 1 ? 10 : 12;
        for (let l = 0; l < count; l++) {
          const length = rr(0.108, 0.204) * r;
          const p = mid.clone().lerp(end, l / count);
          blade(
            p,
            yaw + l * 2.4,
            length,
            length * rr(0.186, 0.287),
            rr(-0.1, 0.14) * r,
            0.062 * r,
            rand.pick(type === 1 ? deep : citrus),
            4,
          );
        }
        if (rand.chance(0.65))
          fruit(mid, 0.062 * r, type === 1 ? 0xffbe27 : rand.pick([0xff8011, 0xf06012, 0xff9632]));
      }
    }
  }
  function dome(x: number, z: number, r: number, h: number, type: number) {
    const o = vec(x, 0, z),
      base = 0.52,
      knee = h * 0.6;
    const brass = 0xb68947,
      iron = 0x344c47;
    colliders.push({ x, z, r: r + 0.09 });
    frame.spin(
      o,
      [
        [r, 0.04],
        [r + 0.04, 0.08],
        [r + 0.04, 0.19],
        [r - 0.06, 0.24],
        [r - 0.06, 0.41],
        [r, 0.44],
        [r, 0.51],
        [r - 0.08, 0.55],
        [r - 0.14, 0.54],
        [r - 0.14, 0.38],
      ],
      iron,
    );
    wood.spin(
      o,
      [
        [r - 0.11, base - 0.03],
        [0.01, base],
      ],
      0x433322,
    );
    frame.spin(
      o,
      [
        [r + 0.047, 0.1],
        [r + 0.049, 0.157],
        [r + 0.046, 0.18],
      ],
      brass,
    );
    const arc: [number, number][] = [
      [r - 0.052, base],
      [r - 0.052, knee],
    ];
    for (let i = 1; i <= 8; i++) {
      const a = (i * 1.473) / 8;
      arc.push([(r - 0.052) * Math.cos(a), knee + (h - knee) * Math.sin(a)]);
    }
    glass.spin(o, arc, 0xffffff, 45);
    for (let i = 0; i < 9; i++) {
      const a = (turn * i) / 9 + type * 0.7;
      frame.stem(
        arc.map(([radius, y]) => radial(o, a, radius, y)),
        0.037,
        0.019,
        brass,
        4,
      );
      const foot = [0.2, 0.3, 0.51, 0.69].map((y, j) =>
        radial(o, a, r + (j === 0 ? 0.04 : j === 3 ? -0.054 : 0), y),
      );
      frame.stem(foot, 0.081, 0.037, iron, 4);
    }
    for (const [radius, y] of [arc[1], arc[5]]) {
      frame.spin(
        o,
        [
          [radius + 0.024, y - 0.023],
          [radius + 0.029, y],
          [radius + 0.023, y + 0.022],
        ],
        brass,
      );
    }
    frame.spin(
      o,
      [
        [0.14 * r, h - 0.03],
        [0.148 * r, h + 0.026],
        [0.113 * r, h + 0.08],
        [0.058 * r, h + 0.117],
        [0.008, h + 0.118],
      ],
      brass,
      16,
    );
    lamps.spin(
      o,
      [
        [r - 0.049, 0.335],
        [r - 0.048, 0.37],
      ],
      0xbdffac,
    );
    lamps.spin(
      o,
      [
        [r - 0.022, knee - 0.057],
        [r - 0.022, knee - 0.038],
      ],
      0xffe6a1,
    );
    const soil = vec(x, base, z);
    orangeTree(soil, r, h - base - 0.41, type);
    for (let i = 0; i < 24; i++) {
      const a = i * 2.4;
      const p = radial(soil, a, r * rr(0.18, 0.67));
      fan(p, r * 0.237, rr(0.29, 0.64), 9, i % 4 ? deep : lime);
      if (i % 3 === 0) fern(p, a + 2, 0.37 * r, 0.33);
    }
    const lamp = new T.PointLight(type === 1 ? 0xffde81 : 0xffeeb1, 6.1, r * 3.1, 1.7);
    lamp.position.set(x - 0.26, h - 0.28, z + 0.13);
    root.add(lamp);
    fx.pulseLight(lamp, 6.1, 0.81, 0.78, x);
  }
  dome(-7.23, -10.94, 2.13, 5.16, 0);
  dome(7.46, -10.57, 1.96, 4.87, 1);
  dome(8.06, 6.99, 1.72, 4.32, 2);

  // An older sample bed has outgrown the broken nutrient tank.
  for (let i = 0; i < 16; i++) {
    const p = radial(vec(-5, 0.063, 4.35), rr(0, turn), rr(0.74, 0.97));
    fan(p, 0.47, rr(0.33, 1.14), 9);
    if (i % 3 === 0) fern(p, rr(0, turn), 0.71, 0.56);
  }
  // Trailing vines descend from the wall irrigation rails. Longer sections
  // have secondary shoots, small flower clusters and exposed aerial roots.
  function vine(start: Point, length: number, angle: number) {
    const path: Point[] = [];
    const steps = Math.ceil(length / 0.135);
    const phi = rr(0, turn);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const p = radial(start, angle, Math.sin(t * 5 + phi) * 0.14, -t * length);
      path.push(p);
      const side = angle + (i % 2 ? pi : 0) + rr(-0.84, 0.84);
      const size = rr(0.21, 0.41) * (1 - 0.32 * t);
      blade(p, side, size, size * 0.46, -size * rr(0.37, 1.24), 0.07, rand.pick(deep), 3);
      if (i % 4 === 0) blade(p, side + 1.12, size * 0.87, size * 0.32, -0.18, 0.08, rand.pick(lime), 3);
    }
    wood.stem(
      path.filter((_, i) => i % 6 === 0 || i === steps),
      0.017,
      0.004,
      0x726534,
      3,
    );
  }
  for (const s of [-1, 1]) {
    for (const [k, z] of [-11.2, -4.2, 1.4, 8.5, 12.7].entries()) {
      if (s > 0 && k === 1) continue;
      // Separate irrigation rails so off-camera walls can be culled
      // without changing the plants visible in the play area.
      walls.push((leaves = new Surface()));
      const origin = vec(s * 11.51, 3.8, z + s * rr(-0.48, 0.48));
      const len = rr(0.71, 1.52);
      const rail = [radial(origin, pi / 2, -len), origin, radial(origin, pi / 2, len)];
      frame.stem(rail, 0.064, 0.064, 0x747756);
      for (let j = 0; j < 12; j++) {
        const f = j / 11;
        const p = radial(origin, pi / 2, len * (2 * f - 1));
        fan(p, 0.54, rr(0.39, 0.84), 7);
        vine(p, 0.38 + rr(0.9, 3.1) * Math.sin(f * pi), pi / 2);
      }
    }
    for (let j = 0; j < 27; j++) {
      if (j % 9 === 0) walls.push((leaves = new Surface()));
      const p = vec(s * (2.58 + j * 0.31), 3.88, -14.49);
      fan(p, 0.64, rr(0.46, 0.93), 8);
      vine(p, 0.67 + rr(0.6, 2.52) * Math.abs(Math.cos(j * 0.17 + s * 0.8)), 0);
    }
  }

  leaves = canopy;
  return {
    bed(x: number, z: number, length: number, yaw: number) {
      const row = (distance: number, height: number, side: number) =>
        radial(radial(vec(x, height, z), -yaw, distance), pi * 0.5 - yaw, side);
      const n = Math.floor(length / 0.26);
      const damaged = x < 0 && z > 8;
      for (let i = 1; i < n; i++) {
        const t = i / n,
          u = (t - 0.5) * length;
        const p = row(u, 0.57, rr(-0.32, 0.32));
        const height = rr(0.58, 1.39) * (0.87 + 0.22 * Math.sin(u * 2));
        if (damaged && t < 0.27) continue;
        fan(p, rr(0.41, 0.69), height, rand.int(9, 15), i % 4 ? deep : lime);
        if (i % 2 === 0) fern(p, rr(0, turn), rr(0.58, 0.93), rr(0.47, 1.07));
        if (i % 3 === 0) {
          const tip = radial(p, rr(0, turn), 0.19, height * 0.78);
          wood.stem([p, tip], 0.019, 0.01, 0x6f8029, 4);
          for (let j = 0; j < 7; j++) {
            const t = j / 7;
            blade(
              radial(tip, 0, 0, t * 0.32),
              j * 2.4,
              0.15 * (1 - t),
              0.047,
              0.17,
              0.036,
              x < 0 ? 0xf08a23 : 0xead28e,
              3,
            );
          }
        }
        if (i % 5 === 1) vine(row(u, 0.58, 0.55), 0.39, -yaw);
      }
      const head = row(-0.4 * length, 1.87, -0.39);
      if (x * z < 0) vents.push({ pos: head, kind: 'steam', rate: 1.55 });
      for (let i = 0; i < 11; i++) {
        const p = row((damaged ? 0.29 : -0.31) * length + rr(-0.54, 0.48), 1.99, -0.39);
        vine(p, rr(0.32, 1.22), -yaw);
      }
      // Shed leaves across the spill, low enough to walk straight over.
      for (let i = 0; i < 17; i++) {
        const p = row(rr(-0.48, 0.48) * length, 0.037, rr(0.66, 1.9) * (i % 2 ? 1 : -1));
        blade(
          p,
          rr(0, turn),
          rr(0.12, 0.34),
          rr(0.038, 0.097),
          0.021,
          0.034,
          rand.pick([0x687638, 0x77832e, 0xa67b30]),
          3,
        );
      }
    },
    build() {
      // The dense canopy and frame cast the shadow of each dome. Twigs
      // inside it already receive this shadow and baked vertex shading.
      wood.attach(root, finish(), 'Branches', false);
      frame.attach(root, finish(false, true), 'Dome ribs');
      lamps.attach(
        root,
        new T.MeshBasicMaterial({
          vertexColors: true,
          side: T.DoubleSide,
          color: new T.Color(2.2, 2.2, 2.2),
        }),
        'Grow lights',
        false,
      );
      const foliage = finish(true);
      canopy.attach(root, foliage, 'Foliage');
      // Wall vines sit against the bulkhead. Keep the shadowed canopy
      // over the deck and glass, and share its cutout atlas on the walls.
      for (const vines of walls) vines.attach(root, foliage, 'Wall vines', false);
      glass.attach(root, glazing(), 'Glazing', false);
    },
  };
}
