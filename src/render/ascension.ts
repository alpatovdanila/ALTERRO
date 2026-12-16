import * as T from 'three';
import { FX_LAYER } from './pipeline';

// Identical rings, staggered in one draw. Each follows the marine from
// boot height until it has faded away above the helmet.
const COUNT = 4;
const INTERVAL = 0.15;
const FLIGHT = 0.55;
const DURATION = (COUNT - 1) * INTERVAL + FLIGHT;

function halo() {
  const pos: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  for (let layer = 0; layer < COUNT; layer++) {
    for (let i = 0; i <= 96; i++) {
      const u = i / 96;
      const a = u * Math.PI * 2;
      const k = pos.length / 3;
      for (const side of [-1, 1]) {
        const r = 0.91 + side * 0.18;
        pos.push(Math.cos(a) * r, 0, Math.sin(a) * r);
        uv.push(u, side, layer * INTERVAL);
      }
      if (i) indices.push(k - 2, k - 1, k, k, k - 1, k + 1);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute('surface', new T.Float32BufferAttribute(uv, 3));
  geo.setIndex(indices);
  geo.boundingSphere = new T.Sphere(new T.Vector3(0, 1.8, 0), 2.2);
  return geo;
}

const vertexShader = `
  attribute vec3 surface;
  varying vec2 v;
  varying float t;
  uniform float seconds,birth;
  void main(){
    v=surface.xy;
    t=clamp((seconds-birth-surface.z)/${FLIGHT},0.,1.);
    vec4 feet=modelViewMatrix[3];
    vec4 center=feet+modelViewMatrix[1]*(.075+3.45*t);
    // Compensate for perspective as the ring travels toward the camera.
    vec4 offset=modelViewMatrix*vec4(position,0.);
    gl_Position=projectionMatrix*(center+offset*(center.z/feet.z));
  }`;
const fragmentShader = `
  varying vec2 v;
  varying float t;
  void main(){
    float fade=smoothstep(.0,.09,t)*(1.-smoothstep(.26,1.,t));
    float d=abs(v.y);
    float core=1.-smoothstep(.02,.09+fwidth(v.y)*.5,d);
    float halo=exp(-4.3*d)*(1.-smoothstep(.72,1.,d));
    float glint=pow(abs(cos((v.x+t*.28)*9.42478)),10.);
    vec3 c=vec3(.48,1.42,2.1)*core+vec3(.01,.38,1.85)*halo;
    gl_FragColor=vec4(c*(1.+.8*glint),fade);
  }`;

export class Ascension {
  private birth = { value: 0 };
  private ring: T.Mesh;
  private source: T.Vector3 | null = null;
  private lamp: T.PointLight | null = null;

  constructor(scene: T.Scene, seconds: T.IUniform<number>) {
    const material = new T.ShaderMaterial({
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      side: T.DoubleSide,
      forceSinglePass: true,
      uniforms: { seconds, birth: this.birth },
    });
    this.ring = new T.Mesh(halo(), material);
    this.ring.layers.set(FX_LAYER);
    this.ring.renderOrder = 8;
    this.ring.visible = false;
    scene.add(this.ring);
  }

  rise(source: T.Vector3, now: number, lamp: T.PointLight | null) {
    this.source = source;
    this.lamp = lamp;
    if (lamp) lamp.userData.life = DURATION;
    this.birth.value = now;
    this.ring.position.copy(source);
    this.ring.visible = true;
    return DURATION;
  }

  update(now: number) {
    if (!this.source) return;
    const t = now - this.birth.value;
    if (t >= DURATION) return this.clear();
    this.ring.position.copy(this.source);
    if (this.lamp) {
      this.lamp.position.copy(this.source).setY(0.65 + t * 2.8);
      this.lamp.intensity = 25 * Math.min(1, t * 12, (DURATION - t) * 3);
    }
  }

  clear() {
    this.ring.visible = false;
    this.lamp = this.source = null;
  }
}
