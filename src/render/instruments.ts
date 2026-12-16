import * as T from 'three';
import { fbmField } from './noise';

export const instrumentClock = { value: 0 };
const field = new T.DataTexture(
  Uint8Array.from(fbmField(128, 5, 6, 347), (n) => 255 * n),
  128,
  128,
  T.RedFormat,
);
field.wrapS = field.wrapT = T.RepeatWrapping;
field.magFilter = field.minFilter = T.LinearFilter;
field.needsUpdate = true;
const materials = new Map<string, T.ShaderMaterial>();

// Additive fringes around the molten crust and failing displays feed the
// same HDR bloom pass as the practical lighting.
export function instrument(color: number, type: 'monitor' | 'slag' | 'core' | 'plasma') {
  const key = type + color;
  let m = materials.get(key);
  if (m) return m;
  m = new T.ShaderMaterial({
    uniforms: { clock: instrumentClock, ink: { value: new T.Color(color) }, field: { value: field } },
    vertexShader: `
      varying vec2 coord;
      varying vec3 pos;
      varying vec2 orb;
      void main(){
        coord=uv;
        vec4 local=vec4(position,1.);
        #ifdef USE_INSTANCING
          local=instanceMatrix*local;
        #endif
        vec4 world=modelMatrix*local;
        pos=world.xyz;
        ${type==='plasma' ? `
        vec4 center=modelViewMatrix[3];
        float radius=length(modelViewMatrix[0].xyz);
        orb=vec2(center.z,radius);
        center.xy+=position.xy*radius;
        gl_Position=projectionMatrix*center;
        ` : 'gl_Position=projectionMatrix*viewMatrix*world;'}
      }`,
    fragmentShader: `
      ${type === 'plasma' ? 'uniform mat4 projectionMatrix;' : ''}
      uniform float clock;
      uniform vec3 ink;
      uniform sampler2D field;
      varying vec2 coord;
      varying vec3 pos;
      varying vec2 orb;
      void main(){
        ${
          type === 'plasma'
            ? `
          // Filaments and a hotter centre give incoming shots depth while
          // preserving a continuous rim at their actual gameplay radius.
          vec2 xy=2.*coord-1.;
          float r2=dot(xy,xy);
          if(r2>1.) discard;
          vec3 n=vec3(xy,sqrt(1.-r2));
          vec4 surface=projectionMatrix*vec4(0.,0.,orb.x+orb.y*n.z,1.);
          gl_FragDepth=.5+.5*surface.z/surface.w;
          float t=clock*1.72;
          vec2 uv=n.xy*.39;
          float eddy=texture2D(field,uv*.86+vec2(.13,-.28)*t).r;
          vec2 spin=vec2(-n.y,n.x)*(.13+.4*eddy);
          float f=texture2D(field,uv+spin+vec2(t*.31,-.27*t)).r;
          float veins=1.-smoothstep(.0,.092,abs(f+.31*eddy-.68));
          float edge=pow(1.-clamp(n.z,0.,1.),2.);
          float heart=smoothstep(.72,.99,n.z+.21*(f-.5));
          float body=.28+f*.79+veins*.97+edge*1.24;
          gl_FragColor=vec4(ink*body+vec3(3.21,2.77,1.64)*heart,1.);
          `
            : type === 'core'
              ? `
          vec2 uv=vec2(atan(pos.z+7.,pos.x)*.4774648,pos.y*.44-clock*.21);
          float boil=texture2D(field,uv*.6666667).r;
          vec2 flow=uv+vec2(.55*boil+clock*.18,boil*.44);
          float current=texture2D(field,flow).r;
          float foam=texture2D(field,flow*2.+vec2(0.,-.23)*clock).r;
          float streak=smoothstep(.29,.83,foam*.34+current*.73);
          float arc=exp(-19.*abs(boil-current));
          vec3 fuel=ink*(.18+streak*1.24+arc*.46)+vec3(.29,.51,.48)*pow(streak,4.);
          gl_FragColor=vec4(fuel*(.84+.23*sin(clock*1.1+pos.y)),1.);
          `
              : type === 'slag'
                ? `
          vec2 uv=pos.xz*.19;
          float n=texture2D(field,uv+vec2(.01,-.11)*clock).r;
          float b=texture2D(field,uv*2.7+vec2(-.04,-.15)*clock+n*.18).r;
          float seam=1.-smoothstep(.0,.075,abs(n-.41));
          float crust=smoothstep(.38,.77,b*.63+n*.52);
          gl_FragColor=vec4((ink+vec3(.21,.02,.004))*(.046+crust*1.29)+seam*vec3(1.19,.44,.11),1.);
        `
                : `
          vec2 p=coord*2.-1.;
          float pulse=fract(clock*.36+p.x*.47);
          float burst=step(.93,sin(floor(clock*9.+pos.x*.03)*73.15));
          p.x+=burst*step(.91,sin(39.*p.y+clock))*.21;
          float grid=step(.933,max(cos(p.x*39.),cos(p.y*18.)));
          float signal=.45*sin(p.x*6.+.52*clock)+.11*sin(p.x*14.+clock);
          float trace=exp(-19.*abs(p.y-signal));
          float flash=step(.73,cos(p.y*57.))*step(.69,p.x);
          float scan=.84+.16*sin(gl_FragCoord.y*2.+clock);
          gl_FragColor=vec4(ink*scan*(.42+.37*grid+trace*2.8+1.6*pow(pulse,11.)+flash)*(1.-.6*burst),1.);
        `
        }
      }`,
  });
  materials.set(key, m);
  return m;
}
