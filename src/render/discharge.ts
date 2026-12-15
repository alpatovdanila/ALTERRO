import * as T from 'three';
import { HALF_W, HALF_D } from '../game/arena';
import type { Rng } from '../core/rng';

// One draw per branching arc. Endpoints are in world space. The vertex
// shader expands each segment towards the camera so the core stays legible
// even when the bolt is vertical. Reuse all buffers on the next discharge.
const SPOKES = 11;
const MAX_STEPS = 23;
const VERTICES = 6 * (MAX_STEPS + 2 * Math.ceil(MAX_STEPS / 4));
const vertexShader = `
  attribute vec3 direction;
  attribute vec3 edge;
  varying float crossSection;
  void main(){
    vec4 p=modelViewMatrix*vec4(position,1.);
    vec2 d=(modelViewMatrix*vec4(direction,0.)).xy;
    d/=max(.0001,length(d));
    p.xy+=vec2(-d.y,d.x)*edge.x*edge.y+edge.z*d*edge.y*.32;
    crossSection=edge.x;
    gl_Position=projectionMatrix*p;
  }
`;
const fragmentShader = `
  uniform vec3 tint;
  uniform float power;
  varying float crossSection;
  void main(){
    float x=abs(crossSection);
    float core=1.-smoothstep(.07,.29,x);
    float rim=(1.-x)*(1.-x);
    gl_FragColor=vec4((vec3(3.)*core+tint*rim*2.7)*power,1.);
  }
`;
const path = Array.from({ length: MAX_STEPS + 1 }, () => new T.Vector3());
const fork = new T.Vector3();
const side = [-1, 1, -1, 1, 1, -1];
const end = [0, 0, 1, 0, 1, 1];

const hub = new T.Vector3(),
  joint = new T.Vector3(),
  tip = new T.Vector3();
function attribute(size: number, radial: boolean) {
  return new T.BufferAttribute(new Float32Array(size * VERTICES * (radial ? SPOKES * 3 : 1)), size).setUsage(
    T.DynamicDrawUsage,
  );
}

export class Discharge {
  private positions: T.BufferAttribute;
  private directions: T.BufferAttribute;
  private edges: T.BufferAttribute;
  private index = 0;
  private tint = new T.Color();
  private power = { value: 1 };
  readonly mesh: T.Mesh;
  constructor(private readonly radial = false) {
    this.positions = attribute(3, radial);
    this.directions = attribute(3, radial);
    this.edges = attribute(3, radial);
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', this.positions);
    geo.setAttribute('direction', this.directions);
    geo.setAttribute('edge', this.edges);
    const mat = new T.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: { tint: { value: this.tint }, power: this.power },
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      side: T.DoubleSide,
      forceSinglePass: true,
    });
    this.mesh = new T.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(1);
  }
  fade(t: number) {
    this.power.value = 1 - t;
  }

  private segment(a: T.Vector3, b: T.Vector3, width: number) {
    for (let i = 0; i < 6; i++) {
      const p = end[i] ? b : a;
      const sign = end[i] ? 1 : -1;
      if (this.radial) {
        this.positions.setXYZ(
          this.index,
          T.MathUtils.clamp(p.x, -HALF_W, HALF_W),
          p.y,
          T.MathUtils.clamp(p.z, -HALF_D, HALF_D),
        );
      } else this.positions.setXYZ(this.index, p.x, p.y, p.z);
      this.directions.setXYZ(this.index, b.x - a.x, b.y - a.y, b.z - a.z);
      this.edges.setXYZ(this.index, side[i], width, sign);
      this.index++;
    }
  }

  trace(from: T.Vector3, to: T.Vector3, color: number, rng: Rng) {
    this.tint.setHex(color);
    this.power.value = 1;
    this.index = 0;
    this.branch(from, to, rng, 1);
    this.commit();
  }

  // Entire electrical field in a single draw. Fork at the floor, then crawl
  // out to the exact telegraph radius. Redraw a new path on each restrike.
  field(center: T.Vector3, radius: number, rng: Rng) {
    this.tint.setHex(0x429aff);
    this.index = 0;
    hub.copy(center).setY(1.22);
    const turn = rng.range(0, Math.PI * 2);
    for (let i = 0; i < SPOKES; i++) {
      const a = turn + (i + rng.range(-0.2, 0.2)) * ((2 * Math.PI) / SPOKES);
      const r = radius * rng.range(0.34, 0.62);
      joint.set(center.x + Math.cos(a) * r, rng.range(0.1, 0.32), center.z + Math.sin(a) * r);
      this.branch(hub, joint, rng, 1.05);
      for (let side = -1; side <= 1; side += 2) {
        const b = a + rng.range(0.04, 0.28) * side;
        const reach = side === 1 ? radius : radius * rng.range(0.68, 0.94);
        tip.set(center.x + Math.cos(b) * reach, 0.1, center.z + Math.sin(b) * reach);
        this.branch(joint, tip, rng, side === 1 ? 0.88 : 0.56);
      }
    }
    this.commit();
  }

  private branch(from: T.Vector3, to: T.Vector3, rng: Rng, thickness: number) {
    const length = from.distanceTo(to);
    const scale = Math.min(1, 0.2 + length * 0.53);
    const steps = Math.max(6, Math.min(MAX_STEPS, Math.ceil(length * 2.25)));
    for (let i = 0; i <= steps; i++) {
      const p = path[i].copy(from).lerp(to, i / steps);
      if (i > 0 && i < steps) {
        p.x += rng.range(-0.24, 0.24) * scale;
        p.z += rng.range(-0.24, 0.24) * scale;
        p.y += rng.range(-0.08, 0.38) * scale;
      }
      if (i) this.segment(path[i - 1], p, 0.083 * scale * thickness);
    }
    for (let i = 2; i < steps - 1; i += 4) {
      fork
        .set(rng.range(-0.52, 0.52), 0.28, 0.21)
        .multiplyScalar(scale)
        .add(path[i + 1]);
      this.segment(path[i], fork, 0.033 * scale);
      this.segment(fork, path[i + 2], 0.033 * scale);
    }
  }

  private commit() {
    this.mesh.geometry.setDrawRange(0, this.index);
    this.positions.needsUpdate = this.directions.needsUpdate = this.edges.needsUpdate = true;
  }
}
