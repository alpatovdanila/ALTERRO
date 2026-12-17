import * as T from 'three';
import { changed } from './instances';
import { FX_LAYER, fxDepth } from './pipeline';
import { density, volumeBounds, volumeGeometry, volumeRay } from './volume';

const capacity = 18;
const lifetime = 1.86;
const burstShape = `
  varying float age, seed, size, front, lift, spread;
`;
const vertexShader = `
  ${volumeBounds}
  ${burstShape}
  attribute vec3 origin, burst;
  uniform float seconds;
  void main() {
    age=max(0.,seconds-burst.x);
    size=burst.y;
    seed=burst.z;
    // The pressure wave outruns the burning gas. The ground skirt and
    // column stay rooted while buoyancy carries the crown upward.
    front=1.-exp(-age*10.);
    lift=origin.y/size+.12+.54*front+1.65*age;
    spread=.26+.76*front+.24*age;
    float radius=.4+1.84*front+.18*age;
    extent=size*vec3(radius,(lift+1.29*spread)*.5,radius);
    center=vec3(origin.x,extent.y,origin.z);
    exitPoint=center+position*extent;
    gl_Position=projectionMatrix*viewMatrix*vec4(exitPoint,1.);
  }`;

const fragmentShader = `
  ${volumeRay}
  ${burstShape}
  void main() {
    const int steps=24;
    vec3 p,stepBy;
    rayInterval(float(steps),p,stepBy);
    p.y+=extent.y;
    p/=size;
    stepBy/=size;
    float fade=1.-smoothstep(.41,${lifetime},age);
    float pulse=exp(-age*17.);
    float cool=smoothstep(.03,1.08,age);
    float optical=length(stepBy)*fade;
    float roll=age*2.36;
    mat2 vortex=mat2(cos(roll),sin(roll),-sin(roll),cos(roll));
    vec3 phase=vec3(seed*2.7,seed-.37*age,seed*5.31);
    vec3 light=vec3(0.);
    float through=1.;
    for(int i=0;i<steps;i++,p+=stepBy) {
      float r=length(p.xz);
      float y=p.y-lift;
      float head=y/spread;
      float radial=r/spread;
      if(radial>=1.53 && (p.y>1.3 || age>.77)) continue;
      float height=clamp(p.y/lift,0.,1.);

      // Revolve the cross-section of a torus, rolling the burning rim
      // outward and down as the plume draws air up through its column.
      vec2 rim=vec2(radial-.68,head+.02);
      vec2 turn=(vortex*rim-rim)*.42*(1.-smoothstep(.2,.86,length(rim)));
      vec2 radialDir=p.xz/max(.02,r);
      vec3 q=vec3(p.xz+radialDir*turn.x*spread,y+turn.y*spread).xzy;
      q=q*.47+phase;
      vec4 curl=texture(density,q)-.5;
      vec4 fold=texture(density,q.zxy*2.67+curl.rba*.42+vec3(.11*age,.29,seed))-.5;
      float grit=texture(density,q*8.7+fold.rba*.64+curl.rba*.22).r-.5;
      float n=.63*curl.r+.24*curl.g+.49*fold.r+.16*fold.g+.29*grit;

      float crown=max(.76-length(vec2(radial,head-.08)),.44-length(rim));
      float throat=.32+.34*pow(abs(height*2.-1.),2.)-radial;
      float stem=min(throat,-head)*(1.-.15*height);
      float body=max(crown+n*1.18,stem+n*.84);
      float gas=smoothstep(-.074,.12,body)*(1.-smoothstep(1.29,1.53,radial));
      gas*=1.-smoothstep(1.02,1.28,head);
      float dustRing=length(vec2(r-1.74*front,(p.y-.14)*1.15));
      float skirt=(1.-smoothstep(.05,.4,dustRing-.98*n))*(1.-smoothstep(.19,.77,age));
      skirt*=1.-smoothstep(.85,1.,r*size/extent.x);
      float a=1.-exp(-optical*(gas*4.1+skirt*2.6)*smoothstep(0.,.07,p.y));
      if(a<=0.) continue;

      // Cooling is fastest in the thin shell. Nearby folds occlude the
      // ember bed and leave highlights on the upper, exposed surfaces.
      vec2 above=texture(density,q+vec3(-.052,.07,.032)).rg-.5;
      float shade=dot(curl.rg-above,vec2(1.23,.43));
      float scatter=clamp(.33+.27*max(-.8,head)+shade+1.23*n+.12*height,0.,1.);
      vec3 ash=mix(vec3(.006,.006,.008),vec3(.165,.146,.131),scatter*scatter);
      ash+=vec3(.14,.08,.037)*skirt*(.53+n);
      float heat=clamp(.31+.66*body+1.12*n+.39*fold.b-.81*cool+.78*pulse,0.,1.);
      heat*=gas;
      vec3 flame=vec3(1.8,.076,.002)*smoothstep(.14,.46,heat)
                +vec3(2.8,.96,.04)*smoothstep(.4,.74,heat)
                +vec3(3.2,3.8,1.52)*smoothstep(.65,.97,heat);
      light+=through*a*(ash+flame);
      through*=1.-a;
      if(through<.015) break;
    }
    gl_FragColor=vec4(light,1.-through)*mix(.17+.37*pulse,1.,sightline());
  }`;

// One draw for simultaneous impacts. Reuse an expired slot, or the oldest
// smoke when a large chain reaction exhausts the pool.
export class Detonations {
  private geo = volumeGeometry();
  private origin = new T.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  private burst = new T.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  private cursor = 0;
  private seed = 0;

  constructor(
    scene: T.Scene,
    seconds: { value: number },
    marine: T.IUniform<T.Vector3>,
  ) {
    this.geo.setAttribute('origin', this.origin.setUsage(T.DynamicDrawUsage));
    this.geo.setAttribute('burst', this.burst.setUsage(T.DynamicDrawUsage));

    const mat = new T.ShaderMaterial({
      vertexShader,
      fragmentShader,
      transparent: true,
      side: T.BackSide,
      depthTest: false,
      depthWrite: false,
      premultipliedAlpha: true,
      uniforms: { seconds, density, fxDepth, marine },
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
