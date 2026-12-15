import * as T from 'three';
import { fbmField } from './noise';

// One seamless turbulence field for static fires, drifting mist and short-lived
// effects. Sample it in continuous time so large plumes have no flipbook steps.
export const turbulence = new T.DataTexture(
  Uint8Array.from(fbmField(256, 6, 6, 417), (f) => Math.round(f * 255)),
  256,
  256,
  T.RedFormat,
);
turbulence.wrapS = turbulence.wrapT = T.RepeatWrapping;
turbulence.magFilter = turbulence.minFilter = T.LinearFilter;
turbulence.needsUpdate = true;

export const combustion = `
  // Rising folds run at different speeds. A low sheet feeds the main tongue
  // and a shorter split tongue. Vary their heights independently.
  vec4 flameAt(vec2 uv, float t, float lean) {
    float h=uv.y;
    float x=2.*uv.x-1.;
    vec2 p=vec2(x*.49,h*.88-t*.68);
    vec2 twist=vec2(texture2D(field,p*.61+vec2(.05*t,0.)).r,
                    texture2D(field,p.yx*.88+vec2(-.21*t,.37)).r)-.5;
    p+=twist*(.12+.31*h);
    float folds=texture2D(field,p*vec2(1.43,.84)+vec2(.13,-.25*t)).r;
    float fine=texture2D(field,p*vec2(3.21,1.93)+twist*.18+vec2(.11*t,-.35*t)).r;
    float u=x-h*(.64*lean+.14*sin(t*4.6-h*6.))+(twist.x*.86+twist.y*.43)*(h+.17);
    float reach=.68+.12*sin(t*3.23)+.09*sin(t*5.4);
    float mainJet=reach-h-abs(u+.09)*1.13;
    float split=.46+.11*sin(t*5.13+1.3)-h-abs(u-.36+h*.11)*1.56;
    float sheet=.32-h-.49*abs(u);
    float fuel=max(sheet,max(mainJet,split)) + (folds-.47)*.76 + (fine-.5)*.37 + twist.y*.29;
    float cover=smoothstep(-.105,.075,fuel);
    float root=.015+.143*x*x+.097*abs(twist.y)+.07*(folds-.35);
    cover*=smoothstep(root,root+.13,h)*(1.-smoothstep(.78,1.,h))*(1.-smoothstep(.67,.985,abs(x)));
    vec3 glow=mix(vec3(.8,.023,.002),vec3(2.28,.218,.009),smoothstep(-.11,.19,fuel));
    glow=mix(glow,vec3(3.9,1.33,.19),smoothstep(.18,.58,fuel));
    glow+=vec3(1.,1.37,.78)*smoothstep(.52,.97,fuel);
    return vec4(glow,cover);
  }`;

export const fire = `
  varying vec2 v;
  varying float time;
  uniform sampler2D field;
  varying vec3 drift;
  ${combustion}
  void main(){
    if(drift.z<=0.) {
      gl_FragColor=flameAt(v,time*drift.y,drift.x);
      return;
    }
    // A low sheet of burning fuel marks the footprint of a live pool. Fold
    // ribbons through it at two speeds so the leading edge breaks up.
    vec2 p=v*2.-1.;
    vec2 flow=vec2(p.x*.62,p.y*.41-time*.39);
    float eddy=texture2D(field,flow*.77+vec2(.027*time,0.)).r-.5;
    float gas=texture2D(field,flow+eddy*.41).r;
    float lace=texture2D(field,flow*2.71+gas*.35-time*.08).r;
    float r=length(p);
    float fuel=.67*gas+.33*lace+.13*eddy-.13*r;
    float edge=1.-smoothstep(.72,1.01,r+eddy*.19);
    vec3 coal=mix(vec3(.29,.012,.002),vec3(1.34,.116,.005),smoothstep(.25,.55,fuel));
    coal+=vec3(1.34,.76,.19)*smoothstep(.51,.78,fuel);
    gl_FragColor=vec4(coal,edge*(.31+.64*smoothstep(.22,.62,fuel))*drift.z);
  }`;

// Light the rolling edge and let denser soot absorb more light. The brightest
// scattering is near a steam jet, or down at the orange foot of a hot plume.
export const vapor = `
  varying vec2 offsetToMarine;
  varying vec2 v;
  uniform sampler2D field;
  varying float time;
  varying vec3 drift;
  void main(){
    float t=time*drift.y;
    float h=v.y;
    float steam=step(.5,drift.z);
    float hot=max(-drift.z,0.);
    float x=v.x*2.-1.;
    float u=x-drift.x*h*(.18+.64*h);
    float y=h-t*mix(.19,.35,steam);
    vec2 p=vec2(u*.53,y);
    vec2 curl=vec2(texture2D(field,p*.54+vec2(.038*t,.19)).r,
                   texture2D(field,p.yx*.66+vec2(.057*t,.65)).r)-.5;
    vec2 flow=p + curl*(.21+.18*h);
    float cloud=texture2D(field,flow*.91+vec2(-.049*t,-.049*t)).r;
    float fold=texture2D(field,flow*1.98+cloud*.19+vec2(.037*t,-.069*t)).r;
    float edge=texture2D(field,flow*4.15+curl*.33+fold*.13).r;
    float n=.52*cloud+.34*fold+.14*edge;
    float bend=curl.x*(.47+.86*h)+(fold-.5)*.21;
    float width=mix(.37,.11,steam)+.63*smoothstep(-.03,.86,h);
    float r=abs(u+bend*smoothstep(.0,.24,h))/width;
    float body=1.-smoothstep(.04,1.22,r+.65*(.5-n));
    float lobe=1.-smoothstep(.0,.75,abs(u-curl.y*h*.86)/width);
    float pressure=.68+.32*smoothstep(-.7,.32,sin(t*2.7-h*5.+curl.x));
    float envelope=smoothstep(.0,.07+.08*hot,h)*(1.-smoothstep(.41,.99,h));
    envelope*=1.-smoothstep(.68,.995,abs(x));
    float density=(body*1.56+lobe*.64)*(.39+smoothstep(.19,.71,n))*mix(1.,pressure,steam);
    float alpha=(1.-exp(-density))*envelope;
    float scatter=smoothstep(.18,.84,n+.18*curl.y+.14*edge);
    vec3 soot=mix(vec3(.012,.012,.014),vec3(.143,.136,.132),scatter);
    soot+=hot*vec3(1.06,.22,.036)*pow(1.-h,4.2);
    vec3 mist=mix(vec3(.096,.132,.163),vec3(.55,.65,.71),scatter);
    // Thin only the vapor directly in the player's sightline.
    vec2 d=offsetToMarine*vec2(1.0,.84);
    alpha*=mix(.18,1.,smoothstep(.18,1.85,dot(d,d)));
    gl_FragColor=vec4(mix(soot,mist,steam),alpha*mix(.96,.84,steam));
  }`;

// A single instanced draw. Anchor the wind to the deck so neighboring banks
// merge as they drift. The alarm markers are composited on top of the mist.
export function deckMist(clock: T.IUniform<number>) {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      field: { value: turbulence },
      time: clock,
      thickness: { value: 1 },
      tint: { value: new T.Color() },
    },
    vertexShader: `
      varying vec2 local,deck;
      void main(){
        local=position.xy*2.;
        vec4 p=modelMatrix*instanceMatrix*vec4(position,1.);
        deck=p.xz;
        gl_Position=projectionMatrix*viewMatrix*p;
      }`,
    fragmentShader: `
      varying vec2 local,deck;
      uniform sampler2D field;
      uniform float time,thickness;
      uniform vec3 tint;
      void main(){
        vec2 p=deck*vec2(.053,.06)+time*vec2(-.011,.0033);
        vec2 shear=vec2(texture2D(field,p).r,texture2D(field,p.yx+.17).r)-.5;
        float folds=texture2D(field,p*1.65+shear*.29+vec2(.47,-time*.012)).r;
        float lace=texture2D(field,p*3.48+shear*.52+folds*.16).r;
        float air=.52*folds+.26*lace+.22*(shear.y+.5);
        float falloff=1.-smoothstep(.06,1.,dot(local,local));
        float a=falloff*thickness*(.025+.236*smoothstep(.32,.75,air));
        gl_FragColor=vec4(tint*(.61+air),a);
      }`,
  });
}

// Refract the opaque scene underneath the plume. The distortion follows the
// outlet in local coordinates. Screen coordinates only fetch the background.
export const shimmer = `
  varying vec2 v;
  varying float time;
  varying vec3 drift;
  uniform sampler2D field,backdrop;
  void main(){
    float t=time*drift.y;
    float h=v.y;
    float x=v.x*2.-1.-.39*drift.x*h;
    vec2 p=vec2(x*.74,h*1.72-.39*t);
    float wave=texture2D(field,p+vec2(.082*t,0.)).r-.5;
    float swirl=texture2D(field,p.yx*1.73+wave*.21+vec2(-.18*t,.37)).r-.5;
    float weight=(1.-smoothstep(.0,.79,abs(x+wave*.26)))*
                 smoothstep(.02,.24,h)*(1.-smoothstep(.40,.98,h));
    vec2 offset=vec2(wave*5.6+swirl*2.7,swirl*2.1)*weight;
    vec2 uv=(gl_FragCoord.xy+offset)/vec2(textureSize(backdrop,0));
    gl_FragColor=vec4(texture2D(backdrop,uv).rgb,weight*.87);
  }`;
