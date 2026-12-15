import * as T from 'three';
import { Rng } from '../core/rng';
import { changed } from './instances';
import { FX_LAYER } from './pipeline';

// Bake one small, seamless volume during loading. Linear 3D sampling lets
// the folds advect through the cloud without frame or viewing-angle steps.
function densityTexture() {
  const size = 64;
  const sum = new Float32Array(size ** 3);
  const rng = new Rng(4321);
  for (let n = 4; n <= size; n *= 2) {
    const grid = Float32Array.from({ length: n ** 3 }, () => rng.next());
    const mask = n - 1;
    const stride = n / size;
    const weight = 2.064 / n;
    let i = 0;
    for (let z = 0; z < size; z++) {
      const w = z * stride,
        iz = Math.floor(w),
        fz = w - iz;
      const back = iz * n * n,
        front = ((iz + 1) & mask) * n * n;
      for (let y = 0; y < size; y++) {
        const v = y * stride,
          iy = Math.floor(v),
          fy = v - iy;
        const low = iy * n,
          high = ((iy + 1) & mask) * n;
        for (let x = 0; x < size; x++) {
          const u = x * stride,
            a = Math.floor(u),
            b = (a + 1) & mask,
            fx = u - a;
          const p = grid[back + low + a] * (1 - fx) + grid[back + low + b] * fx;
          const q = grid[back + high + a] * (1 - fx) + grid[back + high + b] * fx;
          const r = grid[front + low + a] * (1 - fx) + grid[front + low + b] * fx;
          const s = grid[front + high + a] * (1 - fx) + grid[front + high + b] * fx;
          sum[i++] += weight * (((1 - fy) * p + fy * q) * (1 - fz) + ((1 - fy) * r + fy * s) * fz);
        }
      }
    }
  }
  const tex = new T.Data3DTexture(
    Uint8Array.from(sum, (v) => Math.round(v * 255)),
    size,
    size,
    size,
  );
  tex.format = T.RedFormat;
  tex.wrapR = tex.wrapT = tex.wrapS = T.RepeatWrapping;
  tex.minFilter = tex.magFilter = T.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

const capacity = 18;
const lifetime = 1.65;
const vertexShader = `
  attribute vec3 origin, burst;
  uniform float seconds;
  varying vec2 uvBlast;
  varying float age, seed;
  void main() {
    age = max(0.,seconds-burst.x);
    seed = burst.z;
    uvBlast = position.xy;
    // Pressure expands quickly. The cooling cloud then rises on its own.
    float expansion = 1.-exp(-age*10.);
    float rise = .15+.42*expansion+.80*age;
    float radius = burst.y*(.36+1.14*expansion+.24*age);
    vec4 center = viewMatrix*vec4(origin+vec3(0.,rise*burst.y,0.),1.);
    center.xy += radius*uvBlast;
    gl_Position = projectionMatrix*center;
  }`;

const fragmentShader = `
  uniform highp sampler3D density;
  varying vec2 uvBlast;
  varying float age, seed;
  void main() {
    float rr = dot(uvBlast,uvBlast);
    if(rr>1.) discard;
    float depth = sqrt(1.-rr);
    float fade = 1.-smoothstep(.27,${lifetime},age);
    float pulse = exp(-age*17.);
    float cool = smoothstep(.015,.84,age);
    float lift = age*(.42+.14*seed);
    vec3 offset = vec3(seed*2.7, seed-lift, seed*5.31);
    vec3 light = vec3(0.);
    float through = 1.;
    const int steps = 20;
    float dz = 2.*depth/float(steps);
    for(int i=0;i<steps;i++){
      float z=depth-(float(i)+.5)*dz;
      vec3 p=vec3(uvBlast,z)*mat3(viewMatrix);
      float r=length(p);
      vec3 q=p*.62+offset;
      q.y+=.36*age*dot(p.xz,p.xz);
      float billow=texture(density,q).r-.5;
      float fold=texture(density,q.zxy*2.66+billow*.6+vec3(.11*age,.29,seed)).r-.5;
      float grit=texture(density,q*7.9+fold*.83+billow*.28).r-.5;
      float n=billow*.78+fold*.48+grit*.22;
      float body=.59-r+n*1.26+.09*p.y;
      float gas=smoothstep(-.075,.14,body)*(1.-smoothstep(.8,1.,r));
      float a=1.-exp(-gas*dz*(5.65+1.42*cool)*fade);
      // Fuel pockets burn through the turbulent front. Soot closer to
      // the eye absorbs the core instead of adding white on top of it.
      float heat=clamp(.81-.86*r+n*1.28+.58*fold-.95*cool+.36*pulse,0.,1.);
      float scatter=clamp(.42+.46*p.y+.24*z+n*1.38,0.,1.);
      vec3 ash=mix(vec3(.009,.008,.009),vec3(.135,.115,.096),scatter*scatter);
      vec3 flame=vec3(2.73,.19,.007)*smoothstep(.12,.67,heat)
                +vec3(2.35,1.24,.15)*smoothstep(.47,.88,heat)
                +vec3(2.8,3.8,2.1)*smoothstep(.75,1.,heat);
      light+=through*a*(ash+flame);
      through*=1.-a;
      if(through<.015) break;
    }
    light+=vec3(7.,3.4,.51)*pulse*exp(-rr*4.6)*(1.-smoothstep(.68,1.,rr));
    gl_FragColor=vec4(light,1.-through);
  }`;

// One draw for simultaneous impacts. Reuse an expired slot, or the oldest
// smoke when a large chain reaction exhausts the pool.
export class Detonations {
  private geo = new T.InstancedBufferGeometry();
  private origin = new T.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  private burst = new T.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  private cursor = 0;
  private seed = 0;

  constructor(scene: T.Scene, seconds: { value: number }) {
    this.geo.setAttribute(
      'position',
      new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3),
    );
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.geo.setAttribute('origin', this.origin.setUsage(T.DynamicDrawUsage));
    this.geo.setAttribute('burst', this.burst.setUsage(T.DynamicDrawUsage));
    this.geo.instanceCount = 0;
    const mat = new T.ShaderMaterial({
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      premultipliedAlpha: true,
      uniforms: { seconds, density: { value: densityTexture() } },
    });
    const volumes = new T.Mesh(this.geo, mat);
    volumes.layers.set(FX_LAYER);
    volumes.renderOrder = 8;
    volumes.frustumCulled = false;
    scene.add(volumes);
  }

  ignite(p: T.Vector3, size: number, time: number) {
    const i = this.geo.instanceCount < capacity ? this.geo.instanceCount++ : this.cursor++ % capacity;
    this.seed = (this.seed + 0.618034) % 1;
    this.origin.setXYZ(i, p.x, p.y, p.z);
    this.burst.setXYZ(i, time, size, this.seed);
    changed(this.origin, i);
    changed(this.burst, i);
  }

  update(time: number) {
    for (let i = this.geo.instanceCount - 1; i >= 0; i--) {
      if (time - this.burst.getX(i) < lifetime) continue;
      const last = --this.geo.instanceCount;
      if (last !== i) {
        this.origin.copyAt(i, this.origin, last);
        this.burst.copyAt(i, this.burst, last);
        changed(this.origin, i);
        changed(this.burst, i);
      }
    }
  }

  clear() {
    this.geo.instanceCount = this.cursor = 0;
  }
}
