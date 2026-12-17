import * as T from 'three';
import { type RoomRig, supply } from './lighting';
import { apertureUV, mask, origin, rotor, turnExtractor } from './skylight';
import { turbulence } from './atmosphere';
import { group, instanceFittings, panel, rod, spindle } from './kit';
import { getTexLib } from './textures';
import { backdropShader } from './backdrop';

// The lamp's lens, the direct BRDF and the cone of suspended dust use the
// same origin, direction, radiance and faltering power supply.
type Lamp = [x: number, y: number, z: number, aimX: number, aimZ: number, rgb: number, watts: number];
const fixtures: Partial<Record<number, Lamp[]>> = {
  3: [
    [11.4, 2.7, 6, 1.48, -1.57, 0x9fe5ff, 690],
    [-11.4, 2.7, -7, -1.5, -4.1, 0xc2eaff, 870],
  ],
  5: [[11.4, 3.3, -5.2, -3.72, -10.52, 0xffcb72, 1380]],
  10: [
    [-11.4, 3, 4.6, -1.5, 6.2, 0xffbc68, 960],
    [11.4, 3, 0.75, -0.63, -3.15, 0xffda96, 640],
  ],
};
const angle = 0.185;
const reach = 17;
const white = new T.Color();

function splitTone(value: T.Color, tint: number) {
  value.setHex(tint);
  const mean = 0.2126 * value.r + 0.7152 * value.g + 0.0722 * value.b;
  value.multiplyScalar(1 / mean).lerp(white, 0.76);
}

export class Beams {
  private lights = [new T.SpotLight(), new T.SpotLight()];
  private lenses = [new T.MeshBasicMaterial(), new T.MeshBasicMaterial()];
  private active?: Lamp[];
  readonly uniforms = {
    sector: { value: 0 },
    lampCount: { value: 0 },
    lampTip: { value: this.lights.map((l) => l.position) },
    lampAxis: { value: [new T.Vector3(), new T.Vector3()] },
    lampFlux: { value: [new T.Color(), new T.Color()] },
    skylight: { value: mask },
    aperture: { value: origin },
    rotor: { value: rotor },
    airNoise: { value: turbulence },
    lowTone: { value: new T.Color() },
    highTone: { value: new T.Color() },
    skyKey: { value: new T.Color() },
    skyFill: { value: new T.Color() },
    cladding: { value: getTexLib().panel.map },
    relief: { value: getTexLib().panel.normalMap },
    beamTime: { value: 0 },
  };

  constructor(scene: T.Scene) {
    // Exactly two slots even in the hangar, so loading a blackout room never
    // invalidates Three's light-count-dependent program cache.
    for (const l of this.lights) {
      l.distance = reach;
      l.angle = angle;
      l.penumbra = 0.44;
      l.decay = 1.86;
      l.intensity = 0;
      scene.add(l, l.target);
    }
  }

  setRoom(rig?: RoomRig) {
    const room = rig?.room ?? 0;
    this.uniforms.sector.value = room;
    splitTone(this.uniforms.lowTone.value, rig?.shadows ?? 0xffffff);
    splitTone(this.uniforms.highTone.value, rig?.highlights ?? 0xffffff);
    this.uniforms.skyKey.value.setHex(rig?.color ?? 0xffffff);
    this.uniforms.skyFill.value.setHex(rig?.sky ?? 0xffffff);
    this.active = fixtures[room];
    this.uniforms.lampCount.value = this.active?.length ?? 0;
    for (const l of this.lights) l.intensity = 0;
    this.active?.forEach(([x, y, z, endX, endZ, color], i) => {
      const l = this.lights[i];
      l.color.setHex(color);
      l.position.set(x, y, z);
      l.target.position.set(endX, 0, endZ);
      this.uniforms.lampAxis.value[i].subVectors(l.target.position, l.position).normalize();
    });
  }

  // A socket on the wall cap, elbow bracket, three ferrules and a glazed
  // face. Use the same Blender castings as the rest of the ship.
  mount(parent: T.Group) {
    if (!this.active) return;
    const kit = group(parent);
    this.lights.forEach((lamp, i) => {
      if (!this.active?.[i]) return;
      const axis = this.uniforms.lampAxis.value[i];
      const { x, y, z } = lamp.position;
      const side = Math.sign(x);
      const steel = 0x61717a,
        dark = 0x242631;
      const base = 12.06 * side;
      panel(kit, steel, base, 2.25, z, 0.27, 0.1, 0.53);
      rod(kit, dark, 0.078, [base, 2.3, z], [base, y + 0.12, z]);
      rod(kit, steel, 0.064, [base, y + 0.12, z], [x - axis.x * 0.3, y - axis.y * 0.3, z - axis.z * 0.3]);
      const housing = group(kit, x, y, z);
      housing.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), axis);
      spindle(housing, dark, 0, -0.342, 0, 0.137, 0.126);
      spindle(housing, 0xdc853a, 0, -0.201, 0, 0.164, 0.156);
      spindle(housing, steel, 0, -0.072, 0, 0.191, 0.102);
      spindle(housing, this.lenses[i], 0, -0.011, 0, 0.151, 0.02);
    });
    instanceFittings(kit);
  }

  sample(time: number) {
    this.uniforms.beamTime.value = time;
    if (this.uniforms.sector.value === 9) turnExtractor(time);
    if (!this.active) return;
    for (let i = 0; i < this.active.length; i++) {
      const light = this.lights[i];
      const feed = 0.12 + 0.88 * supply(time, this.uniforms.sector.value + 2.13 * i);
      light.intensity = this.active[i][6] * feed;
      this.uniforms.lampFlux.value[i].copy(light.color).multiplyScalar(light.intensity / 900);
      this.lenses[i].color.copy(light.color).multiplyScalar(5 * feed);
    }
  }
}

export const shafts = `
  uniform int sector,lampCount;
  uniform vec3 lampTip[2],lampAxis[2],lampFlux[2];
  uniform vec3 lowTone,highTone;
  uniform mat4 worldFromView,viewFromClip;
  uniform sampler2D skylight,airNoise;
  ${apertureUV}
  uniform float beamTime;
  ${backdropShader}

  // Integrate an elliptical chord at the closest approach to each lamp's
  // axis, truncated by the actual scene surface and the eye. This avoids
  // transparent cone faces or screen-aligned quads cutting through actors.
  float scatterLamp(vec3 eye,vec3 ray,float distanceToScene,vec3 tip,vec3 axis) {
    vec3 v=eye-tip;
    float b=dot(ray,axis), d=dot(v,ray), e=dot(v,axis);
    float slope=max(1.-b*b,.001);
    float t=clamp((b*e-d)/slope,0.,distanceToScene);
    float along=clamp(e+b*t,0.,${reach}.);
    t=clamp(along*b-d,0.,distanceToScene);
    vec3 relative=v+t*ray;
    float radius=.116+along*${Math.tan(angle)};
    vec3 miss=relative-along*axis;
    float r2=dot(miss,miss)/(radius*radius);
    if(r2>=1. || along>=${reach}.) return 0.;
    float span=radius*sqrt((1.-r2)/slope);
    float chord=min(t,span)+min(distanceToScene-t,span);
    vec3 p=relative+tip;
    vec2 flow=p.xz*.116+vec2(.029,-.011)*beamTime+p.y*.037;
    float wisps=textureLod(airNoise,flow,0.).r;
    float lace=textureLod(airNoise,flow*2.7+wisps*.34,0.).r;
    float pattern=.31+smoothstep(.15,.83,.68*wisps+.32*lace)*1.46;
    float fade=1.-smoothstep(8.,${reach}.,along);
    float lens=.26+.74*(1.-smoothstep(.06,.68,r2));
    return pattern*lens*fade*min(chord,3.)*.77/(1.3+along*along*.54);
  }

  // Follow the eye ray only through six metres of humid air. Each sample
  // looks up the very same iris as the opaque key, including the glazing ribs.
  vec3 greenhouse(vec3 eye,vec3 ray,float distanceToScene,float depth) {
    vec3 sun=normalize(vec3(aperture.x,1.,aperture.y));
    float y=abs(ray.y)<.0001?.0001:ray.y;
    vec2 cuts=(vec2(.03,6.35)-eye.y)/y;
    float nearEdge=max(min(cuts.x,cuts.y),0.);
    float farEdge=min(max(cuts.x,cuts.y),distanceToScene);
    float stepLength=clamp(farEdge-nearEdge,0.,23.)/12.;
    float jitter=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    vec3 p=eye+ray*(nearEdge+stepLength*jitter);
    vec2 projected=p.xz-p.y*aperture.xy;
    vec2 delta=(ray.xz-ray.y*aperture.xy)*stepLength;
    float sum=0.;
    for(int j=0;j<12;j++) {
      vec2 uv=aperture.zw+clamp(projected,-19.5,19.5)*.00625;
      float transmittance=textureLod(skylight,vec2(uv.x,1.-uv.y),.52).r;
      sum+=transmittance*transmittance;
      projected+=delta;
    }
    vec2 st=(p.xz+ray.xz*stepLength*6.)*.064+beamTime*vec2(.006,-.008);
    float haze=textureLod(airNoise,st,0.).r;
    float phase=.81+1.94*pow(max(0.,dot(ray,sun)),6.);
    float scatter=sum*stepLength/(1.+.037*max(0.,sum*stepLength-4.));
    vec3 light=vec3(1.,.693,.287)*scatter*phase*(.007+.024*haze);
    // The solar emitter lies above the combat camera's field of view.
    // Looking up from deck level reveals the brass iris and incandescent core.
    if(depth>=.999999 && eye.y<6. && ray.y>.001) {
      vec2 iris=vec2(-.9,1.65)+aperture.xy*16.8;
      vec2 q=(eye.xz+ray.xz*((16.8-eye.y)/ray.y)-iris)/vec2(1.,1.13);
      float r=length(q);
      float vane=smoothstep(.55,.78,cos(atan(q.y,q.x)*24.));
      float rim=1.-smoothstep(.035,.077,abs(r-2.51));
      float shell=(1.-smoothstep(.12,.19,abs(r-2.19)))*(.18+.82*vane);
      light*=1.-.84*lineAt(r-2.19,.33);
      light+=vec3(1.,.61,.12)*(rim*1.63+shell*1.48+1.7*exp(-r*r*.52));
      light+=vec3(4.,3.,1.4)*(1.-smoothstep(1.71,1.8,r));
    }
    return light;
  }

  vec3 gradeAndScatter(vec3 rgb,vec2 uv,float depth) {
    float intensity=dot(rgb,vec3(.2126,.7152,.0722));
    vec3 grade=mix(lowTone,highTone,smoothstep(.021,.34,intensity));
    rgb*=mix(grade,vec3(1.),smoothstep(.62,1.72,intensity));
    bool distant=depth>=.999999 && sector>0 && (worldFromView[3].y<6. || cutaway());
    if(lampCount==0 && sector!=8 && !distant) return rgb;

    vec4 view=viewFromClip*vec4(uv*2.-1.,depth*2.-1.,1.);
    vec3 offset=mat3(worldFromView)*view.xyz/view.w;
    float distanceToScene=length(offset);
    vec3 ray=offset/distanceToScene;
    vec3 eye=worldFromView[3].xyz;
    if(distant) rgb=eye.y<6. ? overhead(eye,ray) : beyond(eye,ray);
    if(sector==8) return rgb+greenhouse(eye,ray,distanceToScene,depth);
    for(int i=0;i<lampCount;i++)
      rgb+=lampFlux[i]*scatterLamp(eye,ray,distanceToScene,lampTip[i],lampAxis[i]);
    return rgb;
  }`;
