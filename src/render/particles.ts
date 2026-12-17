import framesPerAnimation from './atlas.json';
import type { Stage } from './scene';
import { changed, preparePool } from './instances';
import * as THREE from 'three';
import { FX_LAYER } from './pipeline';
import { combustion, turbulence } from './atmosphere';

// Billboarded particle pools. The camera never rotates (fixed-angle 2.5D), so
// billboards are just planes locked to the camera quaternion — no per-frame
// re-orientation math. Two pools: additive (sparks / fire / electricity /
// embers) and alpha-blended (smoke, blood mist).

const ADD_MAX = 1024;
const SMOKE_MAX = 320;

interface P {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  size0: number;
  size1: number;
  c0: THREE.Color;
  c1: THREE.Color;
  gravity: number;
  drag: number;
  /** electricity teleports randomly instead of flying */
  jitter: number;
  /** stretch along velocity (sparks) */
  stretch: boolean;
  spin: number;
  rot: number;
  phase: number;
  /** Atlas cell and count, or a negative procedural effect ID. */
  frame0: number;
  frameCount: number;
}

function makeP(): P {
  return {
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    life: 0,
    maxLife: 1,
    size0: 0.1,
    size1: 0.1,
    c0: new THREE.Color(),
    c1: new THREE.Color(),
    gravity: 0,
    drag: 0,
    jitter: 0,
    stretch: false,
    spin: 0,
    rot: 0,
    phase: 0,
    frame0: 0,
    frameCount: 1,
  };
}

// The offline atlas layout and animation ranges share one frame manifest.
const GRID = 8;
const ATLAS = GRID * 32;
interface Anim {
  start: number;
  count: number;
}
export const ANIMS: Record<string, Anim> = {};
let frameStart = 0;
for (const [family, count] of Object.entries(framesPerAnimation)) {
  ANIMS[family] = { start: frameStart, count };
  frameStart += count;
}
ANIMS.flame = { start: -1, count: 1 };
ANIMS.smoke = { start: -2, count: 1 };
ANIMS.filament = { start: -3, count: 1 };

const atlasTex = new THREE.Texture();
atlasTex.colorSpace = THREE.SRGBColorSpace;
atlasTex.magFilter = atlasTex.minFilter = THREE.LinearFilter;
atlasTex.generateMipmaps = false;
export const particlesReady = new THREE.ImageLoader().loadAsync('particles/atlas.png').then((image) => {
  atlasTex.image = image;
  atlasTex.needsUpdate = true;
});

/** uvRect (x, y, w, h) for an atlas cell — canvas rows top-down, uv bottom-up */
function cellRect(index: number): [number, number, number, number] {
  const col = index % GRID;
  const row = Math.floor(index / GRID);
  const inset = 0.5 / ATLAS;
  return [col / GRID + inset, 1 - (row + 1) / GRID + inset, 1 / GRID - inset * 2, 1 / GRID - inset * 2];
}

const frames = Array.from({ length: GRID * GRID }, (_, i) => cellRect(i));
const tmpMat = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpQ2 = new THREE.Quaternion();
const tmpS = new THREE.Vector3();
const tmpV = new THREE.Vector3();
const tmpC = new THREE.Color();
const Z_AXIS = new THREE.Vector3(0, 0, 1);

class Pool {
  mesh: THREE.InstancedMesh;
  ps: P[] = [];
  cursor = 0;
  private phase = 0;
  camQuat = new THREE.Quaternion();
  camRight = new THREE.Vector3(1, 0, 0);
  camUp = new THREE.Vector3(0, 1, 0);

  private uvAttr: THREE.InstancedBufferAttribute;

  constructor(scene: THREE.Scene, max: number, blending: THREE.Blending, opacity: number) {
    const mat = new THREE.MeshBasicMaterial({
      map: atlasTex,
      transparent: true,
      opacity,
      blending,
      depthWrite: false,
      // scene fog must NOT tint billboards — it darkens the quads into
      // visible rectangles ("dark edge" artifacts)
      fog: false,
    });
    // Reuse the four atlas coordinates for procedural effects. A negative
    // cell carries the kind, lifetime and a stable offset into the field.
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.field = { value: turbulence };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 uvRect; varying vec3 plume;')
        .replace(
          '#include <uv_vertex>',
          `#include <uv_vertex>
          plume=uvRect.xyz;
          if(uvRect.x>=0.) vMapUv=vMapUv*uvRect.zw+uvRect.xy;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 plume;
          uniform sampler2D field;
          ${combustion}`,
        )
        .replace(
          '#include <map_fragment>',
          `
          if(plume.x>=0.) {
            #include <map_fragment>
          } else {
            float age=plume.y;
            float seed=plume.z;
            if(plume.x< -2.5) {
              // Molten filament with a tapering amber tail. The particle
              // pool rotates each streak to its projected velocity.
              vec2 q=vMapUv*2.-1.;
              float taper=1.-smoothstep(.12,1.,abs(q.x));
              float hot=exp(-q.y*q.y*13.);
              diffuseColor.a*=hot*taper*(1.-age);
              diffuseColor.rgb*=vec3(5.,2.8,1.6);
            } else if(plume.x< -1.5) {
              vec2 q=vMapUv*2.-1.;
              vec2 p=q*.38+vec2(seed,-age*.24);
              float warp=texture2D(field,p*.75).r-.5;
              float billow=texture2D(field,p+warp*.25+age*.07).r;
              float fold=texture2D(field,p*2.7+billow*.19).r;
              float cloud=billow*.64+fold*.36;
              float body=1.-smoothstep(.05,.94,length(q)+warp*.22);
              diffuseColor.a*=body*(.69+smoothstep(.18,.75,cloud))*
                              (1.-smoothstep(.33,1.,age));
              diffuseColor.rgb*=.41+1.14*cloud;
            } else {
              diffuseColor*=flameAt(vMapUv,age*.71+seed*3.,.46*sin(seed*37.));
              diffuseColor.a*=1.-smoothstep(.39,1.,age);
            }
          }`,
        );
    };
    const geo = new THREE.PlaneGeometry(1, 1);
    this.uvAttr = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.uvAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('uvRect', this.uvAttr);
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    // FX layer: drawn after the AO composite so GTAO can't darken sprite edges
    this.mesh.layers.set(FX_LAYER);
    preparePool(this.mesh);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    scene.add(this.mesh);
    for (let i = 0; i < max; i++) this.ps.push(makeP());
  }

  setCamera(cam: THREE.Camera) {
    this.camQuat.copy(cam.quaternion);
    this.camRight.set(1, 0, 0).applyQuaternion(this.camQuat);
    this.camUp.set(0, 1, 0).applyQuaternion(this.camQuat);
  }

  write(i: number) {
    const p = this.ps[i];
    const k = 1 - p.life / p.maxLife;
    if (p.frame0 < 0) this.uvAttr.setXYZW(i, p.frame0, k, p.phase, 0);
    else {
      const frame = p.frame0 + Math.min(p.frameCount - 1, Math.floor(k * p.frameCount));
      const rect = frames[frame];
      this.uvAttr.setXYZW(i, rect[0], rect[1], rect[2], rect[3]);
    }
    const size = p.size0 + (p.size1 - p.size0) * k;
    let sx = size;
    let rotQ = this.camQuat;
    if (p.stretch && p.vel.lengthSq() > 0.5) {
      const vr = p.vel.dot(this.camRight);
      const vu = p.vel.dot(this.camUp);
      const ang = Math.atan2(vu, vr);
      tmpQ2.setFromAxisAngle(Z_AXIS, ang);
      tmpQ.copy(this.camQuat).multiply(tmpQ2);
      rotQ = tmpQ;
      sx = size * (1.5 + Math.min(3, p.vel.length() * 0.25));
    } else if (p.spin !== 0) {
      tmpQ2.setFromAxisAngle(Z_AXIS, p.rot);
      tmpQ.copy(this.camQuat).multiply(tmpQ2);
      rotQ = tmpQ;
    }
    // keep the whole billboard above the floor — a sprite whose lower half
    // dips into the ground gets depth-clipped into a hard "cut" edge
    const y = Math.max(p.pos.y, size * 0.55 + 0.03);
    tmpMat.compose(tmpV.set(p.pos.x, y, p.pos.z), rotQ, tmpS.set(sx, size, 1));
    this.mesh.setMatrixAt(i, tmpMat);
    tmpC.copy(p.c0).lerp(p.c1, k);
    this.mesh.setColorAt(i, tmpC);
  }

  spawn(anim: string): P {
    const full = this.mesh.count === this.ps.length;
    const p = this.ps[full ? this.cursor : this.mesh.count++];
    if (full) this.cursor = (this.cursor + 1) % this.ps.length;
    p.jitter = 0;
    p.stretch = false;
    p.spin = 0;
    p.rot = 0;
    p.gravity = 0;
    p.drag = 0;
    const a = ANIMS[anim] ?? { start: 0, count: 1 };
    if (a.start < 0) p.phase = this.phase = (this.phase + 0.618034) % 1;
    p.frame0 = a.start;
    p.frameCount = a.count;
    return p;
  }

  update(dt: number, rand: () => number) {
    for (let i = 0; i < this.mesh.count; i++) {
      const p = this.ps[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.ps[i] = this.ps[--this.mesh.count];
        this.ps[this.mesh.count] = p;
        i--;
        continue;
      }
      if (p.jitter > 0) {
        p.pos.x += (rand() - 0.5) * p.jitter;
        p.pos.y += (rand() - 0.5) * p.jitter * 0.6;
        p.pos.z += (rand() - 0.5) * p.jitter;
      }
      p.vel.y += p.gravity * dt;
      if (p.drag > 0) {
        const d = Math.exp(-p.drag * dt);
        p.vel.multiplyScalar(d);
      }
      p.pos.addScaledVector(p.vel, dt);
      if (p.pos.y < 0.03) {
        p.pos.y = 0.03;
        p.vel.y = Math.abs(p.vel.y) * 0.3;
      }
      p.rot += p.spin * dt;
      this.write(i);
    }
    const count = this.mesh.count;
    changed(this.mesh.instanceMatrix, 0, count);
    changed(this.uvAttr, 0, count);
    changed(this.mesh.instanceColor!, 0, count);
  }
}

export class Particles {
  private add: Pool;
  private smoke: Pool;
  private rand: () => number;

  constructor(
    private stage: Stage,
    rand: () => number,
  ) {
    const scene = stage.scene;
    this.rand = rand;
    this.add = new Pool(scene, ADD_MAX, THREE.AdditiveBlending, 1);
    this.smoke = new Pool(scene, SMOKE_MAX, THREE.NormalBlending, 0.34);
  }

  clear() {
    for (const pool of [this.add, this.smoke]) {
      pool.mesh.count = 0;
      pool.cursor = 0;
    }
  }

  setCamera(cam: THREE.Camera) {
    this.add.setCamera(cam);
    this.smoke.setCamera(cam);
  }

  /** hot metal sparks — muzzle flash, ricochets off steel */
  sparks(pos: THREE.Vector3, n: number, dir?: THREE.Vector3, spread = 1, filament = false) {
    for (let i = 0; i < n; i++) {
      const p = this.add.spawn(filament ? 'filament' : 'firefly');
      p.pos.copy(pos);
      const a = this.rand() * Math.PI * 2;
      const up = 1 + this.rand() * 3;
      p.vel.set(
        Math.cos(a) * spread * (1 + this.rand() * 3),
        up,
        Math.sin(a) * spread * (1 + this.rand() * 3),
      );
      if (dir) p.vel.addScaledVector(dir, 3 + this.rand() * 4);
      p.maxLife = p.life = 0.25 + this.rand() * 0.3;
      p.size0 = (filament ? 0.095 : 0.06) + this.rand() * 0.05;
      p.size1 = 0.012;
      p.c0.setHSL(0.09, 0.9, 0.75);
      p.c1.setHSL(0.02, 0.9, 0.3);
      p.gravity = -22;
      p.stretch = true;
    }
  }

  /** slow gray smoke — muzzle wisps, exhaust stacks, aftermath */
  puff(
    pos: THREE.Vector3,
    n: number,
    opts: { size?: number; rise?: number; dark?: boolean; life?: number } = {},
  ) {
    for (let i = 0; i < n; i++) {
      const p = this.smoke.spawn('smoke');
      p.pos.set(pos.x + (this.rand() - 0.5) * 0.2, pos.y, pos.z + (this.rand() - 0.5) * 0.2);
      p.vel.set(
        (this.rand() - 0.5) * 0.6,
        (opts.rise ?? 1) * (0.7 + this.rand() * 0.7),
        (this.rand() - 0.5) * 0.6,
      );
      p.maxLife = p.life = (opts.life ?? 1.2) * (0.7 + this.rand() * 0.6);
      const s = opts.size ?? 1;
      p.size0 = 0.3 * s;
      p.size1 = (1.3 + this.rand() * 0.8) * s;
      const l = opts.dark ? 0.08 : 0.22;
      p.c0.setHSL(0.07, 0.03, l + this.rand() * 0.05);
      p.c1.setHSL(0.07, 0.02, l * 0.6);
      p.drag = 1.2;
      p.spin = (this.rand() - 0.5) * 2;
    }
  }

  /** blood mist at the wound */
  mist(pos: THREE.Vector3, n: number, dir?: THREE.Vector3) {
    for (let i = 0; i < n; i++) {
      const p = this.smoke.spawn('smoke');
      p.pos.copy(pos);
      if (dir) {
        const forward = 2.3 + this.rand() * 2.9;
        const side = (this.rand() - 0.5) * 1.6;
        p.vel.set(dir.x * forward - dir.z * side, 0.25 + this.rand() * 0.8, dir.z * forward + dir.x * side);
      } else {
        const a = this.rand() * Math.PI * 2;
        p.vel.set(
          Math.cos(a) * (0.5 + this.rand()),
          0.4 + this.rand() * 0.8,
          Math.sin(a) * (0.5 + this.rand()),
        );
      }
      p.maxLife = p.life = 0.32 + this.rand() * 0.33;
      p.size0 = 0.36;
      p.size1 = 1.05 + this.rand() * 0.5;
      p.c0.setHex(0xb10b06);
      p.c1.setHex(0x450404);
      p.drag = 2;
    }
  }

  /** Short-lived combustion on moving targets and impact bursts. */
  fire(pos: THREE.Vector3, n: number, size = 1) {
    const count = Math.ceil(n * 0.55);
    for (let i = 0; i < count; i++) {
      const p = this.add.spawn('flame');
      p.pos.set(pos.x + (this.rand() - 0.5) * 0.42 * size, pos.y, pos.z + (this.rand() - 0.5) * 0.42 * size);
      p.vel.set((this.rand() - 0.5) * 0.7, 1.15 + this.rand() * 1.7, (this.rand() - 0.5) * 0.65);
      p.maxLife = p.life = 0.28 + this.rand() * 0.42;
      p.size0 = (0.56 + this.rand() * 0.92) * size;
      p.size1 = p.size0 * 0.63;
      p.c0.setRGB(0.94, 0.89, 0.75);
      p.c1.setRGB(0.5, 0.29, 0.15);
      p.drag = 1.4;
    }
  }

  explosion(pos: THREE.Vector3, size = 1) {
    this.stage.detonate(pos, size);
    // Expanding skirt of ground dust with heavier, ballistic embers above it.
    const start = this.rand() * 2 * Math.PI;
    for (let i = 0; i < 9; i++) {
      const a = start + (i + this.rand() * 0.6) * ((2 * Math.PI) / 9);
      const dx = Math.cos(a),
        dz = Math.sin(a);
      const p = this.smoke.spawn('smoke');
      const speed = size * (4 + 4 * this.rand());
      p.pos.set(pos.x + dx * 0.3, 0.15, pos.z + dz * 0.3);
      p.vel.set(dx * speed, 0.6 + this.rand(), dz * speed);
      p.maxLife = p.life = 0.6 + this.rand() * 0.72;
      p.size0 = 0.28 * size;
      p.size1 = (1.3 + this.rand()) * size;
      p.c0.setRGB(0.65, 0.24, 0.063);
      p.c1.setRGB(0.055, 0.05, 0.045);
      p.drag = 4.5;
      p.spin = this.rand() - 0.5;
      const hot = this.add.spawn('filament');
      hot.pos.copy(pos);
      hot.vel.set(dx * speed * 1.48, 3.2 + this.rand() * 5.2, dz * speed * 1.48);
      hot.maxLife = hot.life = 0.54 + this.rand() * 0.56;
      hot.size0 = 0.088 + this.rand() * 0.066;
      hot.size1 = 0.014;
      hot.c0.setRGB(2.4, 1.16, 0.24);
      hot.c1.setRGB(0.55, 0.045, 0.002);
      hot.drag = 1.54;
      hot.gravity = -15;
      hot.stretch = true;
      // Lighter ejecta fan away from each ballistic streak, cooling sooner.
      // Derive the spread from the parent so no extra sim rolls are consumed.
      for (let k = -1; k <= 1; k += 2) {
        const spark = this.add.spawn('filament');
        spark.pos.copy(pos);
        spark.vel.copy(hot.vel).multiplyScalar(0.78 + 0.12 * k);
        spark.vel.x += dz * k * 1.6;
        spark.vel.z -= dx * k * 1.6;
        spark.vel.y += 1.5 * Math.sin(a * 3.1 + k);
        spark.maxLife = spark.life = hot.maxLife * 0.85;
        spark.size0 = hot.size0 * 0.6;
        spark.size1 = 0.008;
        spark.c0.copy(hot.c0);
        spark.c1.copy(hot.c1);
        spark.drag = 2.1;
        spark.gravity = -13;
        spark.stretch = true;
      }
    }
  }

  /** crackling electricity — shocker channels, relic at full charge, zap hits */
  electric(pos: THREE.Vector3, n: number, color = 0x9adfff) {
    for (let i = 0; i < n; i++) {
      const p = this.add.spawn('effect');
      p.pos.set(
        pos.x + (this.rand() - 0.5) * 0.3,
        pos.y + (this.rand() - 0.5) * 0.3,
        pos.z + (this.rand() - 0.5) * 0.3,
      );
      p.vel.set(0, 0, 0);
      p.maxLife = p.life = 0.1 + this.rand() * 0.15;
      p.size0 = 0.09 + this.rand() * 0.08;
      p.size1 = 0.02;
      p.c0.setHex(color);
      p.c1.setHex(0xffffff);
      p.jitter = 0.35;
    }
  }

  /**
   * embers from some far-off fire drifting lazily across the room at camera
   * height — loose cluster, slow, long-lived
   */
  streak(pos: THREE.Vector3, dir: THREE.Vector3, n = 8) {
    for (let i = 0; i < n; i++) {
      const p = this.add.spawn('firefly');
      p.pos.set(
        pos.x + (this.rand() - 0.5) * 2.6,
        pos.y + (this.rand() - 0.5) * 1.4,
        pos.z + (this.rand() - 0.5) * 2.2,
      );
      p.vel.copy(dir).multiplyScalar(2.0 + this.rand() * 1.6);
      p.vel.y += (this.rand() - 0.3) * 0.4; // gentle lift and fall
      p.maxLife = p.life = 2.8 + this.rand() * 2.2;
      p.size0 = 0.055 + this.rand() * 0.035;
      p.size1 = 0.015;
      p.c0.setHSL(0.08, 0.95, 0.62);
      p.c1.setHSL(0.02, 0.9, 0.2);
      p.gravity = -0.15;
      p.drag = 0.05;
      p.jitter = 0.02; // faint flutter
    }
  }

  /** Blue glints shed by the rising level-up ring. */
  levelSparks(pos: THREE.Vector3, count: number) {
    for (let i = 0; i < count; i++) {
      const p = this.add.spawn('firefly');
      const phi = this.rand() * Math.PI * 2;
      const r = 0.84 + this.rand() * 0.14;
      const x = Math.cos(phi), z = Math.sin(phi);
      p.pos.set(pos.x + r * x, 0.1 + this.rand() * 0.37, pos.z + r * z);
      p.vel.set(-z * 0.56, 3.2 + this.rand() * 3, x * 0.56);
      p.maxLife = p.life = 0.21 + this.rand() * 0.32;
      p.size0 = 0.045 + this.rand() * 0.055;
      p.size1 = 0.009;
      p.c0.setRGB(0.65, 2.7, 4);
      p.c1.setRGB(0.025, 0.24, 1.9);
      p.drag = 0.55;
    }
  }

  ember(pos: THREE.Vector3, n: number) {
    for (let i = 0; i < n; i++) {
      const p = this.add.spawn('firefly');
      p.pos.copy(pos);
      p.vel.set((this.rand() - 0.5) * 0.8, 0.8 + this.rand(), (this.rand() - 0.5) * 0.8);
      p.maxLife = p.life = 1 + this.rand() * 1.4;
      p.size0 = 0.045;
      p.size1 = 0.012;
      p.c0.setHSL(0.07, 1, 0.55);
      p.c1.setHSL(0.02, 1, 0.2);
      p.drag = 0.6;
    }
  }

  update(dt: number) {
    this.add.update(dt, this.rand);
    this.smoke.update(dt, this.rand);
  }
}
