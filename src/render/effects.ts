import { Discharge } from './discharge';
import * as T from 'three';
import { FX_LAYER } from './pipeline';
import { Rng } from '../core/rng';
import { turbulence, fire, vapor, shimmer } from './atmosphere';
import type { ZoneVent } from './zones';

const surface = new T.PlaneGeometry(2, 2);
// Overscan the glow on both sides of the crest. Even the widest scan
// fades out inside the annulus, before it reaches any geometric edge.
// The shader draws the actual circle. Even at a segment midpoint the
// outside edge is 1.24 * cos(pi/16) > 1.20, beyond the last visible pixel.
const pulseBand = new T.RingGeometry(0.54, 1.24, 16);
const vert = `
  varying vec2 v;
  void main() {
    v=position.xy;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
  }`;

interface Effect {
  object: T.Object3D;
  age: number;
  duration: number;
  advance: (progress: number) => void;
  release: () => void;
}

const circle = `
  uniform vec3 tint;
  uniform float age;
  varying vec2 v;
  void main(){
    vec2 p=v;
    float r=length(p);
    float d=abs(r-.95);
    float a=atan(p.y,p.x);
    float tick=smoothstep(.7,.92,cos(36.*a+age*2.));
    float inner=abs(r-.81-.025*sin(a*12.+age*15.));
    float edge=1.-smoothstep(.006,.021+fwidth(r),d);
    float energy=1.6*edge+.7*exp(-d*19.)+tick*.82*exp(-inner*52.);
    float fade=smoothstep(.57,.72,r)*(1.-smoothstep(1.015,1.20,r));
    gl_FragColor=vec4((tint+.22*edge)*energy,fade*(1.-age*age));
  }`;

// Batch flames, vapor and heat into three draws. Static jets stay at the
// front of the buffer. Burning oil occupies the remaining slots.
type Burn = { x: number; z: number; r: number; t: number; ramFlame?: number };
const nozzle = `
  attribute vec4 outlet, flow;
  varying vec2 v;
  varying vec3 drift;
  varying float time;
  uniform float seconds;
  uniform vec3 marine;
  varying vec2 offsetToMarine;
  void main() {
    v=uv;
    time=seconds+dot(outlet.xz,vec2(.73,1.31));
    drift=flow.yzw;
    vec4 origin=modelViewMatrix*vec4(outlet.xyz,1.);
    if(flow.x<0.) {
      #ifdef SHIMMER
        gl_Position=vec4(0.,0.,2.,1.);
        return;
      #endif
      // The burning slick follows the ground, including at the frame edges.
      origin+=modelViewMatrix*vec4(position.x*outlet.w,0.,-position.y*outlet.w,0.);
    } else {
      vec2 span=vec2(outlet.w,flow.x);
      #ifdef SHIMMER
        span*=vec2(1.16,1.49);
      #endif
      origin.x+=position.x*span.x;
      float h=uv.y*span.y;
      origin.y+=h*.74;
      origin.z+=h*.48;
    }
    vec3 hero=(viewMatrix*vec4(marine,1.)).xyz;
    offsetToMarine=origin.xy-hero.xy*(origin.z/hero.z);
    gl_Position=projectionMatrix*origin;
  }`;

class Plumes {
  private outlet: T.InstancedBufferAttribute;
  private flow: T.InstancedBufferAttribute;
  private attributes: T.InstancedBufferAttribute[];
  private geo = new T.InstancedBufferGeometry();
  private fixed = 0;
  constructor(
    scene: T.Scene,
    fragmentShader: string,
    capacity: number,
    clock: T.IUniform<number>,
    marine: T.IUniform<T.Vector3>,
    backdrop?: T.IUniform<T.Texture | null>,
  ) {
    this.outlet = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.flow = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.attributes = [this.outlet, this.flow];
    this.outlet.setUsage(T.DynamicDrawUsage);
    this.flow.setUsage(T.DynamicDrawUsage);
    this.geo.setIndex(surface.index);
    for (const attr of ['position', 'uv']) this.geo.setAttribute(attr, surface.getAttribute(attr));
    this.geo.setAttribute('outlet', this.outlet);
    this.geo.setAttribute('flow', this.flow);
    this.geo.instanceCount = 0;
    const mesh = new T.Mesh(
      this.geo,
      new T.ShaderMaterial({
        vertexShader: nozzle,
        fragmentShader,
        transparent: true,
        depthWrite: false,
        uniforms: { seconds: clock, field: { value: turbulence }, marine },
      }),
    );
    mesh.frustumCulled = false;
    mesh.layers.set(FX_LAYER);
    mesh.renderOrder = fragmentShader === vapor ? 6 : 7;
    scene.add(mesh);
    if (backdrop) {
      // Share the flame attributes and geometry. Draw heat ahead of smoke,
      // rings and particles, keeping the flame silhouette and indicators sharp.
      const heat = new T.Mesh(
        this.geo,
        new T.ShaderMaterial({
          defines: { SHIMMER: 1 },
          vertexShader: nozzle,
          fragmentShader: shimmer,
          transparent: true,
          depthWrite: false,
          uniforms: { seconds: clock, field: { value: turbulence }, backdrop },
        }),
      );
      heat.frustumCulled = false;
      heat.layers.set(FX_LAYER);
      heat.renderOrder = 0;
      scene.add(heat);
    }
  }

  add(pos: T.Vector3, width: number, height: number, kind: number, rng: Rng) {
    const i = this.fixed++;
    this.outlet.setXYZW(i, pos.x, pos.y, pos.z, width);
    this.flow.setXYZW(i, height, rng.range(-0.49, 0.53), rng.range(0.55, 1.05), kind);
    this.geo.instanceCount = this.fixed;
    this.outlet.needsUpdate = this.flow.needsUpdate = true;
  }

  burn(zones: readonly Burn[]) {
    let count = this.fixed;
    for (const z of zones) {
      if (count >= this.outlet.count) break;
      const heat = Math.min(1, z.t * 2.7);
      this.outlet.setXYZW(count, z.x, 0.092, z.z, z.r);
      this.flow.setXYZW(count++, -1, 0, 1, heat);
      if (z.ramFlame && count < this.outlet.count) {
        // One footprint and a curling flame share the existing oil / vent
        // buffers, turbulence clock and heat pass. No per-patch lights.
        const h = z.ramFlame;
        this.outlet.setXYZW(count, z.x, 0.04, z.z, (0.36 + 0.23 * h) * heat);
        this.flow.setXYZW(count++, h * heat, (h - 1.25) * 0.84, 0.68 + 0.22 * h, 0);
      }
    }
    this.geo.instanceCount = count;
    if (count > this.fixed) {
      for (const attr of this.attributes) {
        // There may be several simulation ticks before the next draw.
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, count * 4);
        attr.needsUpdate = true;
      }
    }
  }

  clear() {
    this.fixed = this.geo.instanceCount = 0;
    this.outlet.clearUpdateRanges();
    this.flow.clearUpdateRanges();
  }
}

function additive(fragmentShader: string, uniforms: Record<string, T.IUniform>) {
  return new T.ShaderMaterial({
    uniforms,
    fragmentShader,
    vertexShader: vert,
    depthWrite: false,
    transparent: true,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
    forceSinglePass: true,
  });
}

export class Effects {
  private rng = new Rng(712);
  private live: Effect[] = [];
  private flames: Plumes;
  private smoke: Plumes;
  readonly marine = { value: new T.Vector3(0, -100, 0) };
  readonly backdrop = { value: null as T.Texture | null };
  private pulses: T.Mesh<T.RingGeometry, T.ShaderMaterial>[] = [];
  constructor(
    private scene: T.Scene,
    clock: T.IUniform<number>,
  ) {
    // Reserve room for the oil pool, fixed vents and simultaneous charge trails.
    this.flames = new Plumes(scene, fire, 2048, clock, this.marine, this.backdrop);
    this.smoke = new Plumes(scene, vapor, 64, clock, this.marine);
  }

  burn(zones: readonly Burn[]) {
    this.flames.burn(zones);
  }

  ignite(vents: ZoneVent[], key: number) {
    const rng = new Rng(key * 9337);
    for (const v of vents) {
      if (v.kind === 'fire') {
        const flame = rng.range(0.86, 1.16) * T.MathUtils.clamp(0.48 + v.rate * 0.064, 0.56, 1.32);
        this.flames.add(v.pos, 1.34 * flame, rng.range(2.62, 3.63) * flame, 0, rng);
        this.smoke.add(v.pos, 2.29 * flame, 5.51 * flame, -1, rng);
      } else if (v.kind === 'smoke') {
        this.smoke.add(v.pos, 2.54, 4.95, 0, rng);
      } else if (v.kind === 'steam') {
        const pressure = rng.range(0.72, 1.21) * T.MathUtils.clamp(v.rate * 0.16 + 0.32, 0.53, 1.19);
        this.smoke.add(v.pos, 2.16 * pressure, 4.31 * pressure, 1, rng);
      }
    }
  }

  pulse(
    pos: T.Vector3,
    radius: number,
    color: number,
    duration: number,
    track?: T.Vector3,
    converge = false,
  ) {
    const disk =
      this.pulses.pop() ??
      new T.Mesh(pulseBand, additive(circle, { tint: { value: new T.Color() }, age: { value: 0 } }));
    const mat = disk.material;
    mat.uniforms.tint.value.setHex(color);
    mat.uniforms.age.value = 0;
    disk.layers.set(FX_LAYER);
    disk.rotation.x = -Math.PI / 2;
    disk.position.set(pos.x, 0.093, pos.z);
    disk.scale.setScalar(converge ? radius : 0.05);
    disk.renderOrder = 3;
    this.scene.add(disk);
    this.live.push({
      object: disk,
      duration,
      age: 0,
      advance: (t) => {
        const r = 0.05 + radius * (converge ? 1 - t : t);
        if (track) disk.position.set(track.x, 0.093, track.z);
        disk.scale.set(r, r, 1);
        mat.uniforms.age.value = converge ? t ** 5 : t;
      },
      release: () => this.pulses.push(disk),
    });
  }

  private fields: Discharge[] = [];
  storm(pos: T.Vector3, radius: number) {
    const field = this.fields.pop() ?? new Discharge(true);
    const center = pos.clone();
    this.scene.add(field.mesh);
    let pulse = -1;
    const advance = (t: number) => {
      const phase = t * 6;
      if (Math.floor(phase) !== pulse) {
        pulse = Math.floor(phase);
        field.field(center, radius, this.rng);
      }
      field.fade(1 - (1 - t) * (1 - 0.48 * (phase - pulse)));
    };
    advance(0);
    this.live.push({
      object: field.mesh,
      duration: 0.48,
      age: 0,
      advance,
      release: () => this.fields.push(field),
    });
  }

  private arcs: Discharge[] = [];
  arc(from: T.Vector3, to: T.Vector3, color: number) {
    const bolt = this.arcs.pop() ?? new Discharge();
    bolt.trace(from, to, color, this.rng);
    this.scene.add(bolt.mesh);
    this.live.push({
      object: bolt.mesh,
      duration: 0.16,
      age: 0,
      advance: (t) => bolt.fade(t),
      release: () => this.arcs.push(bolt),
    });
  }

  update(dt: number) {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const e = this.live[i];
      e.age += dt;
      if (e.age < e.duration) e.advance(e.age / e.duration);
      else {
        e.object.removeFromParent();
        e.release();
        this.live.splice(i, 1);
      }
    }
  }

  clear() {
    for (const e of this.live) {
      e.object.removeFromParent();
      e.release();
    }
    this.flames.clear();
    this.smoke.clear();
    this.live.length = 0;
  }
}
