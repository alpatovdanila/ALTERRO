import * as T from 'three';
import { fbmField } from './noise';
import { volumeRay } from './volume';

// The flat slick, drifting mist and short-lived particles share a seamless
// turbulence field. Larger plumes use the 3D field in volume.ts.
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

// The persistent effects share world-space bounds and a 3D turbulence map.
// Flame, vapor and heat distortion still occupy one draw each.
const column = `
  ${volumeRay}
  varying float time;
  varying vec3 drift;
`;

export const fire = `
  ${column}
  uniform sampler2D field;

  vec4 slick() {
    vec3 ray=exitPoint-cameraPosition;
    if(length(ray)>opaqueDistance(normalize(ray))) discard;
    vec2 p=(exitPoint.xz-center.xz)/extent.xz;
    vec2 flow=vec2(p.x*.62,p.y*.41-time*.39);
    float eddy=texture2D(field,flow*.77+vec2(.027*time,0.)).r-.5;
    float gas=texture2D(field,flow+eddy*.41).r;
    float lace=texture2D(field,flow*2.71+gas*.35-time*.08).r;
    float r=length(p);
    float fuel=.67*gas+.33*lace+.13*eddy-.13*r;
    float edge=1.-smoothstep(.72,1.01,r+eddy*.19);
    vec3 coal=mix(vec3(.29,.012,.002),vec3(1.34,.116,.005),smoothstep(.25,.55,fuel));
    coal+=vec3(1.34,.76,.19)*smoothstep(.51,.78,fuel);
    float alpha=edge*(.31+.64*smoothstep(.22,.62,fuel))*drift.z;
    return vec4(coal*alpha,alpha);
  }

  void main(){
    if(drift.z>0.) {
      gl_FragColor=slick();
      return;
    }
    // A wide, slower front feeds the two jets, with smaller, faster
    // pockets peeling away at the crest. Integrate emission through fuel.
    vec3 p,stepBy;
    int steps=extent.y<1.?8:16;
    rayInterval(float(steps),p,stepBy);
    float t=time*drift.y;
    float reach=.73+.08*sin(t*3.23)+.07*sin(t*5.4);
    float side=.49+.16*sin(t*5.13+1.3);
    float flicker=.31+.11*cos(t*6.81);
    float optical=length(stepBy)*5.85/extent.x;
    vec3 light=vec3(0.);
    float through=1.;
    for(int i=0;i<steps;i++,p+=stepBy) {
      float h=.5+.5*p.y/extent.y;
      vec2 u=p.xz/extent.xz;
      float edge=1.-smoothstep(.72,1.,dot(u,u));
      if(edge<=0.) continue;
      u.x-=h*(.74*drift.x+.19*sin(t*4.6-h*8.));
      vec3 q=vec3(u.x*.5,h*.84-t*.64,u.y*.5);
      vec4 curl=texture(density,q*.66+vec3(.05*t,0.,.28))-.5;
      q+=curl.rba*(.16+.28*h);
      vec4 fold=texture(density,q*vec3(1.38,.92,1.38)-vec3(0.,.26*t,0.))-.5;
      float fine=texture(density,q*3.85+fold.rba*.33-vec3(.37*t,.5*t,0.)).r-.5;
      u+=(curl.rb+.51*fold.ba)*(.23+.81*h);
      float jet=reach-length(u+vec2(.13,.08))*1.78;
      float split=side-length(u-vec2(.32-.2*h,.14))*2.12;
      float lip=flicker-length(u+vec2(.45-.23*h,-.18))*1.92;
      float base=.28-length(u)*.55;
      float fuel=max(max(jet,split),max(base,lip))-h+.78*fold.r+.42*fine+.23*curl.a;
      float body=edge*smoothstep(-.075,.095,fuel)*smoothstep(0.,.074,h)*(1.-smoothstep(.82,1.,h));
      float a=1.-exp(-optical*body);
      if(a<=0.) continue;
      vec3 heat=vec3(.56,.012,.001)+vec3(1.18,.087,.004)*smoothstep(-.045,.14,fuel)
            +vec3(2.85,1.44,.14)*smoothstep(.11,.42,fuel)
            +vec3(2.5,2.52,1.33)*smoothstep(.34,.66,fuel);
      light+=through*a*heat;
      through*=1.-a;
      if(through<.02) break;
    }
    gl_FragColor=vec4(light,1.-through)*mix(.38,1.,sightline());
  }`;

// Condensate expands from a narrow, pulsing valve. Soot is lit underneath
// by the flame and above by the sky. A second tap towards the key tests
// exposure of the turbulent surface, giving the folds a shaded underside.
export const vapor = `
  ${column}
  void main(){
    const int steps=14;
    vec3 p,stepBy;
    rayInterval(float(steps),p,stepBy);
    float t=time*drift.y;
    float steam=step(.5,drift.z);
    float hot=max(-drift.z,0.);
    float lift=t*mix(.18,.36,steam);
    float optical=length(stepBy)/extent.x;
    vec3 light=vec3(0.);
    float through=1.;
    for(int i=0;i<steps;i++,p+=stepBy) {
      float h=.5+.5*p.y/extent.y;
      vec2 u=p.xz/extent.xz;
      float edge=1.-smoothstep(.65,1.,dot(u,u));
      if(edge<=0.) continue;
      u.x-=drift.x*h*(.18+.62*h);
      vec3 q=vec3(u.x*.58,1.34*h-lift,u.y*.58);
      vec4 curl=texture(density,q*.57+vec3(.042*t,.14,.67))-.5;
      q+=curl.rba*(.22+.16*h);
      vec4 cloud=texture(density,q)-.5;
      vec4 fold=texture(density,q*2.35+cloud.rba*.27+vec3(.037*t,-.069*t,0.))-.5;
      float grit=texture(density,q*6.38+fold.rba*.45+vec3(0.,-.12*t,0.)).r-.5;
      float n=.64*cloud.r+.15*cloud.g+.57*fold.r+.13*fold.g+.43*grit;
      float r=length(u+(curl.rb+.22*fold.ba)*(.24+.64*h));
      float width=mix(.21,.068,steam)+.39*smoothstep(-.04,.79,h);
      float body=1.-smoothstep(-.12,.15,r-width-n*.86);
      float pressure=.53+.47*smoothstep(-.7,.32,sin(t*2.7-h*5.+curl.x));
      float envelope=smoothstep(.0,.06+.095*hot,h)*(1.-smoothstep(.34,.99,h));
      float gas=body*edge*envelope*mix(1.,pressure,steam)*(.25+smoothstep(-.16,.22,n));
      float a=1.-exp(-gas*optical*mix(2.5,3.65,steam));
      if(a<=0.) continue;
      vec4 above=texture(density,q+vec3(-.043,.056,.025));
      float shade=dot(cloud.rg-above.rg+.5,vec2(1.26,.43));
      float scatter=clamp(.19+shade+.34*h+1.65*n,0.,1.);
      vec3 soot=mix(vec3(.006,.007,.011),vec3(.135,.119,.108),scatter*scatter);
      soot+=hot*vec3(.86,.119,.009)*pow(max(0.,1.-h),5.);
      vec3 mist=mix(vec3(.075,.101,.136),vec3(.62,.74,.85),scatter);
      light+=through*a*mix(soot,mist,steam);
      through*=1.-a;
    }
    // Thin only the vapor directly in the player's sightline.
    float opacity=mix(.18,1.,sightline())*mix(.92,.8,steam);
    gl_FragColor=vec4(light,1.-through)*opacity;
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

// Sample the centre of the hot interval, after clipping it to cover. Only
// the lookup of the opaque background uses screen coordinates.
export const shimmer = `
  ${column}
  uniform sampler2D backdrop;
  void main(){
    vec3 p,span;
    rayInterval(1.,p,span);
    p/=extent;
    float t=time*drift.y;
    float h=.5+.5*p.y;
    p.x-=.4*drift.x*h;
    vec3 q=p*.62-vec3(.082*t,.33*t,0.);
    vec4 wave=texture(density,q)-.5;
    vec2 swirl=texture(density,q*1.93+wave.rba*.26+vec3(-.18*t,.37,.11)).rb-.5;
    float weight=(1.-smoothstep(.0,.75,length(p.xz+wave.rb*.26)))*
                 smoothstep(.02,.24,h)*(1.-smoothstep(.40,.98,h));
    vec2 offset=(wave.rb*vec2(5.6,1.5)+swirl*vec2(2.7,1.4))*weight;
    vec2 uv=(gl_FragCoord.xy+offset)/vec2(textureSize(backdrop,0));
    gl_FragColor=vec4(texture2D(backdrop,uv).rgb,weight*.87*sightline());
  }`;
