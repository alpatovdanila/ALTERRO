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
  Uint8Array.from(fbmField(256, 6, 6, 417), (f) => Math.floor(f * 255)),
  256,
  256,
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
    float x=abs(2.*v.x-1.+.84*(turb-.5)*v.y);
    float fuel=(1.-v.y)*(1.-x) + (turb-.5)*.81 + (fine-.5)*.67;
    float fade=smoothstep(.14,.66,fuel)*smoothstep(0.,.13,v.y)*(1.-smoothstep(.49,1.,x))*(1.-smoothstep(.71,1.,v.y));
    vec3 col=mix(vec3(1.7,.079,.006),vec3(3.5,1.51,.18),smoothstep(.48,.97,fuel));
    gl_FragColor=vec4(col,fade);
  }`;

// The billboards pivot at their nozzles, so a change of viewing angle never
// pulls the root of a plume down through the deck. The smoke column rolls
// across the wind as it opens. The hot gas at the base lights the soot.
const nozzle = `
  varying vec2 v;
  void main() {
    v=uv;
    vec4 origin=modelViewMatrix*vec4(0.,0.,0.,1.);
    origin.x+=position.x*length(modelMatrix[0].xyz);
    float h=uv.y*length(modelMatrix[1].xyz);
    origin.y+=h*.74;
    origin.z+=h*.48;
    gl_Position=projectionMatrix*origin;
  }`;

const vapor = `
  varying vec2 v;
  uniform sampler2D field;
  uniform float time;
  uniform vec3 drift;
  void main(){
    float t=time*drift.y;
    float h=v.y;
    float x=(v.x-.5)*2.-drift.x*h*h;
    vec2 p=vec2(x*.55,h-t*.13);
    vec2 wind=vec2(texture2D(field,p*.73).r,texture2D(field,p.yx*.86+.43).r)-.5;
    p+=wind*.28;
    float billow=texture2D(field,p+vec2(.068*t,-.113*t)).r;
    float folds=texture2D(field,p*2.7+billow*.33+vec2(.12*t,.057*t)).r;
    float eddies=texture2D(field,p*5.9+folds*.28).r;
    float density=billow*.54+folds*.31+eddies*.15;
    float steam=step(.5,drift.z);
    float width=mix(.34,.087,steam)+h*.66;
    float r=abs(x+wind.x*(.37+h*.52)+(.5-folds)*.28);
    float fade=smoothstep(.0,.13,h)*(1.-smoothstep(.36,1.,h))*(1.-smoothstep(.36,.5,abs(v.x-.5)));
    float air=1.-smoothstep(.07,1.,r/width);
    float puff=.5+.5*sin(time*1.14+wind.x*.58+t*.74-h*4.);
    float pressure=mix(.13,1.,smoothstep(.13,.74,puff));
    float opacity=fade*air*smoothstep(.21,.62,density+.083*air)*mix(1.,pressure,steam);
    float scatter=smoothstep(.23,.72,density+.13*wind.y);
    vec3 soot=mix(vec3(.016,.017,.024),vec3(.118,.108,.107),scatter);
    soot+=vec3(.66,.121,.023)*pow(1.-h,4.)*max(-drift.z,0.);
    vec3 mist=mix(vec3(.148,.193,.21),vec3(.62,.711,.77),scatter);
    gl_FragColor=vec4(mix(soot,mist,steam),opacity*mix(.79,.76,steam));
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

  private plume(pos: T.Vector3, source: string, width: number, height: number, kind: number) {
    const index = this.jets.findIndex((m) => m.material.fragmentShader === source);
    let mesh = this.jets[index];
    if (index >= 0) this.jets.splice(index, 1);
    else {
      const mat = additive(source, {
        field: { value: noise },
        time: { value: 0 },
        drift: { value: new T.Vector3() },
      });
      mat.vertexShader = nozzle;
      if (source === vapor) mat.blending = T.NormalBlending;
      mesh = new T.Mesh(surface, mat);
      mesh.frustumCulled = false;
      mesh.layers.set(1);
      mesh.renderOrder = source === vapor ? 7 : 6;
    }
    mesh.position.copy(pos);
    mesh.scale.set(width, height, 1);
    mesh.material.uniforms.drift.value.set(this.rng.range(-0.68, 0.64), this.rng.range(0.55, 1.05), kind);
    this.scene.add(mesh);
    this.fires.push(mesh);
  }

  ignite(vents: ZoneVent[]) {
    for (const v of vents) {
      if (v.kind === 'fire') {
        const flame =
          this.rng.range(0.83, 1.25) * (v.rate < 5 ? 0.73 + 0.25 * Math.sin(v.pos.z + v.pos.x) : 1);
        this.plume(v.pos, fire, 1.19 * flame, 2.38 * flame, 0);
        this.plume(v.pos, vapor, 2.11 * flame, 4.92 * flame, -1);
      } else if (v.kind === 'smoke') {
        this.plume(v.pos, vapor, 2.27, 4.26, 0);
      } else if (v.kind === 'steam') {
        const pressure = this.rng.range(0.72, 1.21) * T.MathUtils.clamp(v.rate * 0.16 + 0.32, 0.53, 1.19);
        this.plume(v.pos, vapor, 1.88 * pressure, 3.54 * pressure, 1);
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

  update(dt: number) {
    this.time += dt;
    this.fires.forEach((f, i) => {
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
