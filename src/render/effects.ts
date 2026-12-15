import { Discharge } from './discharge';
import * as T from 'three';
import { Rng } from '../core/rng';
import { fbmField } from './noise';
import type { ZoneVent } from './zones';

const surface = new T.PlaneGeometry(2, 2);
const vert = `
  varying vec2 v;
  void main() {
    v=uv;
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
    vec2 p=v*2.-1.;
    float r=length(p);
    float d=abs(r-.95);
    float a=atan(p.y,p.x);
    float tick=smoothstep(.7,.92,cos(36.*a+age*2.));
    float inner=abs(r-.81-.025*sin(a*12.+age*15.));
    float edge=1.-smoothstep(.006,.021+fwidth(r),d);
    float energy=1.6*edge+.7*exp(-d*19.)+tick*.82*exp(-inner*52.);
    gl_FragColor=vec4((tint+.22*edge)*energy,1.-age*age);
  }`;

const noise = new T.DataTexture(
  Uint8Array.from(fbmField(128, 5, 5, 417), (f) => Math.floor(f * 255)),
  128,
  128,
  T.RedFormat,
);
noise.wrapS = noise.wrapT = T.RepeatWrapping;
noise.magFilter = noise.minFilter = T.LinearFilter;
noise.needsUpdate = true;

// Continuous fire beneath the particle tongues. Multiple moving samples
// of one tileable field form the rising hot core and the turbulent edge.
const fire = `
  varying vec2 v;
  uniform float time;
  uniform sampler2D field;
  void main(){
    vec2 uv=vec2(v.x,v.y*.94-time*.42);
    float turb=texture2D(field,uv*.84).r;
    float fine=texture2D(field,uv*1.72+vec2(time*.15,-time*.26)).r;
    float x=abs(2.*v.x-1.+.72*(turb-.5)*v.y);
    float fuel=(1.-v.y)*(1.-x) + (turb-.5)*.81 + (fine-.5)*.67;
    float fade=smoothstep(.22,.74,fuel)*smoothstep(0.,.16,v.y)*(1.-smoothstep(.54,1.,x));
    vec3 col=mix(vec3(1.7,.079,.006),vec3(3.5,1.51,.18),smoothstep(.48,.97,fuel));
    gl_FragColor=vec4(col,fade);
  }`;

const steam = `
  varying vec2 v;
  uniform sampler2D field;
  uniform float time;
  void main(){
    vec2 sampleAt=vec2(v.x*.49,v.y*.76-time*.19);
    float n=texture2D(field,sampleAt).r;
    float f=texture2D(field,sampleAt*2.2+vec2(n*.21,-time*.15)).r;
    float x=abs(2.*v.x-1.-.37*(n-.5)-v.y*.16*sin(time));
    float dense=(1.-smoothstep(.0,.08+.84*v.y,x))*smoothstep(.26,.64,f*.51+n*.49);
    float fog=dense*smoothstep(.03,.19,v.y)*(1.-smoothstep(.31,1.,v.y));
    gl_FragColor=vec4(.47,.68,.86,fog*.56);
  }`;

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
  private fires: T.Mesh<T.PlaneGeometry, T.ShaderMaterial>[] = [];
  private time = 0;
  private jets: T.Mesh<T.PlaneGeometry, T.ShaderMaterial>[] = [];
  private pulses: T.Mesh<T.PlaneGeometry, T.ShaderMaterial>[] = [];
  constructor(private scene: T.Scene) {}

  ignite(vents: ZoneVent[]) {
    for (const v of vents) {
      if (v.kind !== 'fire' && v.kind !== 'steam') continue;
      const vapor = v.kind === 'steam';
      const source = vapor ? steam : fire;
      const index = this.jets.findIndex((m) => m.material.fragmentShader === source);
      const flame =
        index >= 0
          ? this.jets.splice(index, 1)[0]
          : new T.Mesh(surface, additive(source, { field: { value: noise }, time: { value: 0 } }));
      const size = vapor ? 1.52 : this.rng.range(0.91, 1.33);
      flame.layers.set(1);
      flame.position.copy(v.pos);
      flame.position.y += size * 0.94;
      flame.scale.set(size * 0.73, size, 1);
      flame.renderOrder = 6;
      this.scene.add(flame);
      this.fires.push(flame);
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
      new T.Mesh(surface, additive(circle, { tint: { value: new T.Color() }, age: { value: 0 } }));
    const mat = disk.material;
    mat.uniforms.tint.value.setHex(color);
    mat.uniforms.age.value = 0;
    disk.layers.set(1);
    disk.rotation.x = -Math.PI / 2;
    disk.position.set(pos.x, 0.075, pos.z);
    disk.scale.setScalar(converge ? radius : 0.05);
    disk.renderOrder = 3;
    this.scene.add(disk);
    this.live.push({
      object: disk,
      duration,
      age: 0,
      advance: (t) => {
        const r = 0.05 + radius * (converge ? 1 - t : t);
        if (track) disk.position.set(track.x, 0.075, track.z);
        disk.scale.set(r, r, 1);
        mat.uniforms.age.value = converge ? t ** 5 : t;
      },
      release: () => this.pulses.push(disk),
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

  update(dt: number, camera: T.Camera) {
    this.time += dt;
    this.fires.forEach((f, i) => {
      f.quaternion.copy(camera.quaternion);
      f.material.uniforms.time.value = this.time + i * 7.52;
    });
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
    for (const f of this.fires) {
      f.removeFromParent();
      this.jets.push(f);
    }
    this.live = [];
    this.fires = [];
  }
}
