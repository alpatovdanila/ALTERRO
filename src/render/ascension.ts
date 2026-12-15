import * as T from 'three';
import { FX_LAYER } from './pipeline';

// Both rims, their rotating graduations and the vertical light curtain share
// one buffer. Height is evaluated from the interpolated world clock.
function halo() {
  const pos: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  for (const layer of [0, 1, 2]) {
    const skirt = layer === 2;
    for (let i = 0; i <= 112; i++) {
      const u = i / 112,
        a = u * Math.PI * 2;
      const k = pos.length / 3;
      for (const side of [-1, 1]) {
        const r = skirt ? 1.24 : layer === 0 ? 1.24 + side * 0.39 : 1.05 + side * 0.2;
        pos.push(Math.cos(a) * r, skirt ? (side - 1) * 0.66 : 0, Math.sin(a) * r);
        uv.push(u, side, layer);
      }
      if (i) indices.push(k - 2, k - 1, k, k, k - 1, k + 1);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute('surface', new T.Float32BufferAttribute(uv, 3));
  geo.setIndex(indices);
  geo.boundingSphere = new T.Sphere(new T.Vector3(0, 2.4, 0), 3.7);
  return geo;
}

const vertexShader = `
  attribute vec3 surface;
  varying vec3 v;
  varying float age, height;
  uniform float seconds,birth;
  void main(){
    v=surface;
    age=max(0.,seconds-birth-(surface.z==1.? .135 : 0.));
    float t=clamp(age/1.14,0.,1.);
    vec3 p=position;
    height=.095+4.9*t*(.46+.54*t)+p.y;
    p.y=height;
    p.xz*=.70+.30*smoothstep(.0,.13,t)+.27*smoothstep(.7,1.,t);
    gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
  }`;
const fragmentShader = `
  varying vec3 v;
  varying float age,height;
  void main(){
    float fade=smoothstep(.0,.095,age)*(1.-smoothstep(.76,1.14,age));
    if(height<.06 || fade<=0.) discard;
    float phase=v.x+age*.42;
    vec3 blue=vec3(.016,.265,1.);
    vec3 ice=vec3(.51,1.28,1.85);
    vec3 c;
    if(v.z>1.5){
      float a=fract(phase*37.);
      float trail=pow(max(0.,v.y*.5+.5),2.);
      float rays=pow(abs(cos(a*3.14159)),22.)*(.52+.48*sin(v.x*81.6814+age*7.));
      c=blue*trail*(.17+.65*rays);
    }else{
      float d=abs(v.y);
      float lead=pow(abs(cos(phase*9.42478)),8.);
      float core=1.-smoothstep(.018,.075+fwidth(v.y)*.5,d);
      float halo=exp(-5.*d);
      float bands=step(.16,fract(phase*12.))*exp(-abs(v.y-.51)*34.);
      float ticks=step(.76,fract((v.x-age*.18)*60.))*step(.25,v.y)*step(v.y,.43);
      c=(ice*core*2.+blue*halo*1.25)*(.8+lead*1.3);
      if(v.z<.5)c+=blue*(ticks+bands*1.8);
      else c*=.47;
    }
    gl_FragColor=vec4(c*fade,1.);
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
    if (lamp) lamp.userData.life = 1.31;
    this.birth.value = now;
    this.ring.position.copy(source);
    this.ring.visible = true;
  }

  update(now: number) {
    if (!this.source) return;
    const t = now - this.birth.value;
    if (t >= 1.29) return this.clear();
    this.ring.position.copy(this.source);
    if (this.lamp) {
      this.lamp.position.copy(this.source).setY(0.65 + t * 2.8);
      this.lamp.intensity = 25 * Math.min(1, t * 12, (1.29 - t) * 2);
    }
  }

  clear() {
    this.ring.visible = false;
    this.lamp = this.source = null;
  }
}
