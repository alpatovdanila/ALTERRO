import * as T from 'three';
import { Rng } from '../core/rng';
import { HALF_D, HALF_W } from '../game/arena';
import { turbulence } from './atmosphere';
import { changed } from './instances';
import { FX_LAYER } from './pipeline';

export const enum Stain {
  Char,
  Splash,
  Pool,
  Streak,
  Wall,
}

// Bake once at startup. The four tiles have different silhouettes and
// satellite drops. Never repaint a texture when a shot lands.
function makeAtlas() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const ctx = c.getContext('2d')!;
  const rng = new Rng(23891);
  const tau = 2 * Math.PI;
  ctx.fillRect(0, 0, 512, 512);
  ctx.fillStyle = ctx.strokeStyle = '#fff';
  ctx.lineCap = 'round';
  const bead = (x: number, y: number, r: number, stretch = 1, angle = 0) => {
    ctx.beginPath();
    ctx.ellipse(x, y, r * stretch, r, angle, 0, tau);
    ctx.fill();
  };
  for (let tile = 0; tile < 4; tile++) {
    ctx.setTransform(1, 0, 0, 1, 128 + (tile % 2) * 256, 128 + (tile >> 1) * 256);
    const pool = tile === 1,
      streak = tile === 2,
      wall = tile === 3;
    const cx = streak ? -44 : 0,
      cy = wall ? -27 : 0;
    const radius = pool ? 74 : streak ? 23 : 38;
    // Break the contact line at multiple scales, keeping a solid centre.
    ctx.beginPath();
    for (let j = 0; j < 340; j++) {
      const a = (j / 340) * tau;
      const r =
        radius *
        (1 +
          0.13 * Math.sin(3 * a) +
          0.1 * Math.cos(7 * a + tile) +
          0.06 * Math.sin(16 * a) +
          0.05 * Math.cos(29 * a) +
          rng.range(-0.06, 0.06));
      ctx.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a) * (pool ? 0.82 : 1));
    }
    ctx.fill();
    for (let j = 0; j < (pool ? 66 : 148); j++) {
      const a = streak ? rng.range(-0.61, 0.61) : rng.next() * tau;
      const d = rng.range(radius * 0.73, streak ? 145 : wall ? 83 : 110);
      const x = cx + d * Math.cos(a),
        y = cy + d * Math.sin(a);
      const r = 0.65 + rng.next() ** 3 * (j < 15 ? 6.1 : 3.2);
      if (j < 15 && !pool) {
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(x, y);
        ctx.lineWidth = r * 0.92;
        ctx.stroke();
      }
      bead(x, y, r, streak ? 1.8 : 1.16, a);
    }
    if (wall) {
      for (let j = 0; j < 8; j++) {
        const x = rng.range(-33, 33),
          y = rng.range(20, 111),
          w = rng.range(1.2, 4.5);
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(x, cy);
        ctx.bezierCurveTo(x + 2, 0, x - 2, y * 0.6, x, y);
        ctx.stroke();
        bead(x, y, w * 0.82);
      }
    }
  }
  const texture = new T.CanvasTexture(c);
  texture.name = 'Blood coverage';
  return texture;
}

// Each drop gets its launch position and velocity once. Gravity, projected
// stretch and the taper from a liquid thread to a bead run on the GPU.
const capacity = 1024;
const bounds = `vec2(${HALF_W.toFixed(1)}, ${HALF_D.toFixed(1)})`;
const vertexShader = `
  uniform float bloodTime;
  attribute vec4 origin, impulse;
  varying vec2 q;
  varying float tint;
  void main() {
    float t = max(0., bloodTime - origin.w);
    vec3 at = origin.xyz + impulse.xyz*t;
    at.y -= 11.*t*t;
    if (at.y < .025 || any(greaterThan(abs(at.xz), ${bounds}))) {
      gl_Position = vec4(2.,2.,2.,1.);
      return;
    }
    vec4 center = modelViewMatrix * vec4(at, 1.);
    vec2 v = (viewMatrix * vec4(impulse.xyz - vec3(0.,22.*t,0.),0.)).xy;
    float speed = length(v);
    vec2 axis = speed > .001 ? v/speed : vec2(1.,0.);
    q = position.xy;
    float width = impulse.w;
    float thread = fract(width * 373.);
    float tail = min(width * 10.,speed * .039) * (.15+.85*thread) * (1.-smoothstep(.02,.33,t));
    center.xy += axis * (q.x * width + (q.x - 1.) * tail) + vec2(-axis.y,axis.x) * q.y * width;
    tint = .65 + .52 * fract(width * 421.);
    gl_Position = projectionMatrix * center;
  }`;
const fragmentShader = `
  varying vec2 q;
  varying float tint;
  void main() {
    float r = length(vec2(q.x,q.y/(.6+.4*smoothstep(-.4,.7,q.x))));
    float glint = 1.-smoothstep(.03,.24,length(q-vec2(.55,.36)));
    vec3 red = mix(vec3(.34,.004,.002),vec3(.073,.001,.002),smoothstep(.24,1.,r));
    gl_FragColor = vec4(red*tint+vec3(.22,.08,.05)*glint, .97*(1.-smoothstep(.6,1.,r)));
  }`;

export class Blood {
  private clock = { value: 0 };
  private now = 0;
  private rng = new Rng(873);
  private marks: T.InstancedBufferAttribute;
  private drops = new T.InstancedBufferGeometry();
  private origin = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
  private impulse = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
  private cursor = 0;
  private lastLanding = 0;

  constructor(scene: T.Scene, surface: T.PlaneGeometry, material: T.MeshLambertMaterial, limit: number) {
    this.marks = new T.InstancedBufferAttribute(new Float32Array(limit * 2), 2);
    surface.setAttribute('stain', this.marks.setUsage(T.DynamicDrawUsage));
    const atlas = makeAtlas();
    material.onBeforeCompile = (shader) => {
      shader.uniforms.bloodTime = this.clock;
      shader.uniforms.coverage = { value: atlas };
      shader.uniforms.grain = { value: turbulence };
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float bloodTime;
          attribute vec2 stain;
          flat varying vec2 film;
          varying vec3 deck;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float age = max(0.,bloodTime-stain.y);
          film = vec2(stain.x,1.-smoothstep(.65,10.,age));
          if (stain.x > .5) {
            bool pool = stain.x == ${Stain.Pool}.;
            transformed.xz *= mix(pool ? .31 : .67,1.,smoothstep(0.,pool ? 1.5 : .12,age));
          }
          deck = (instanceMatrix * vec4(transformed,1.)).xyz;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform sampler2D coverage, grain;
          flat varying vec2 film;
          varying vec3 deck;`,
        )
        .replace(
          '#include <alphamap_fragment>',
          `
          if (film.x < .5) {
            #include <alphamap_fragment>
          } else {
            if (any(greaterThan(abs(deck.xz),${bounds})) || deck.y < 0. || deck.y > 2.2) discard;
            if (film.x == ${Stain.Wall}. && deck.z < -14.9 && abs(deck.x) < 1.6) discard;
            float tile = film.x - 1.;
            vec2 offset = vec2(mod(tile,2.),1.-floor(tile*.5));
            float mask = texture2D(coverage, (vAlphaMapUv+offset)*.5).r;
            float rim = max(0.,dFdy(mask));
            if (mask < .035) discard;
            // Anchor overlapping stains to the same surface, ignoring the
            // tiny depth offsets between floor decals. Two broad, rotated
            // fields bend the fine grain so wet glints don't form a grid.
            vec2 p = deck.xz;
            if (film.x == ${Stain.Wall}.) p += vec2(.37, 1.) * deck.y;
            vec2 flow = vec2(
              texture2D(grain, p * .187).r,
              texture2D(grain, mat2(.31, .17, -.17, .31) * p + vec2(.37, .2)).r
            ) - .5;
            float detail = texture2D(grain, mat2(.74, -.63, .63, .74) * p + flow * .48).r;
            float n = clamp(.5 + dot(flow, vec2(.30, .39)) + .65 * (detail - .5), 0., 1.);
            float wet = film.y;
            diffuseColor.a *= mask * (.86 + .14*n);
            diffuseColor.rgb *= (.55 + .87*n) * (.54 + .46*wet);
            float shine = smoothstep(.66,.88,n) + .43*rim;
            totalEmissiveRadiance += vec3(.12,.066,.049)*shine*wet;
          }`,
        );
    };

    this.drops.setAttribute(
      'position',
      new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3),
    );
    this.drops.setIndex([0, 1, 2, 0, 2, 3]);
    this.drops.setAttribute('origin', this.origin.setUsage(T.DynamicDrawUsage));
    this.drops.setAttribute('impulse', this.impulse.setUsage(T.DynamicDrawUsage));
    this.drops.instanceCount = 0;
    const mesh = new T.Mesh(
      this.drops,
      new T.ShaderMaterial({
        uniforms: { bloodTime: this.clock },
        vertexShader,
        fragmentShader,
        transparent: true,
        depthWrite: false,
      }),
    );
    mesh.layers.set(FX_LAYER);
    mesh.renderOrder = 2; // telegraphs and projectiles must remain legible
    mesh.frustumCulled = false;
    scene.add(mesh);
  }

  stamp(i: number, kind: Stain) {
    this.marks.setXY(i, kind, this.now);
    changed(this.marks, i);
  }

  jet(p: T.Vector3, count: number, power: number, dir?: { x: number; z: number }) {
    const rng = this.rng;
    const heading = dir ? Math.atan2(dir.z, dir.x) : 0;
    const y = Math.max(0.22, p.y);
    for (let n = 0; n < count; n++) {
      const i = this.cursor;
      this.cursor = (i + 1) % capacity;
      const angle = heading + rng.range(-1, 1) * (dir ? 0.36 : Math.PI);
      const speed = rng.range(dir ? 3.6 : 2.4, 10) * power;
      // Keep even the slower drops moving through the target on screen.
      const up = rng.range(-0.9 * power, dir ? Math.min(3.9 * power, speed * 0.48) : 5.6 * power);
      const size = (0.014 + 0.049 * rng.next() ** 2) * Math.min(1.25, power);
      this.origin.setXYZW(i, p.x, y, p.z, this.now);
      this.impulse.setXYZW(i, speed * Math.cos(angle), up, speed * Math.sin(angle), size);
      this.lastLanding = Math.max(this.lastLanding, this.now + (up + Math.sqrt(up * up + 44 * y)) / 22);
    }
    // Keep a burst in a single upload even if it wraps the circular buffer.
    const wrapped = this.cursor < count;
    const first = wrapped ? 0 : this.cursor - count;
    changed(this.origin, first, wrapped ? capacity : count);
    changed(this.impulse, first, wrapped ? capacity : count);
    this.drops.instanceCount = Math.min(capacity, this.drops.instanceCount + count);
  }

  update(dt: number) {
    this.clock.value = this.now += dt;
    if (this.now >= this.lastLanding) this.drops.instanceCount = this.cursor = 0;
  }

  sample(delay: number) {
    this.clock.value = this.now - delay;
  }

  clear() {
    this.clock.value = this.now = this.lastLanding = this.cursor = this.drops.instanceCount = 0;
  }
}
