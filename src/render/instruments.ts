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
export function instrument(color: number, type: 'monitor' | 'slag') {
  const key = type + color;
  let m = materials.get(key);
  if (m) return m;
  m = new T.ShaderMaterial({
    uniforms: { clock: instrumentClock, ink: { value: new T.Color(color) }, field: { value: field } },
    vertexShader: `
      varying vec2 coord;
      varying vec3 pos;
      void main(){
        coord=uv;
        vec4 world=modelMatrix*vec4(position,1.);
        pos=world.xyz;
        gl_Position=projectionMatrix*viewMatrix*world;
      }`,
    fragmentShader: `
      uniform float clock;
      uniform vec3 ink;
      uniform sampler2D field;
      varying vec2 coord;
      varying vec3 pos;
      void main(){
        ${
          type === 'slag'
            ? `
          vec2 uv=pos.xz*.19;
          float n=texture2D(field,uv+vec2(.01,-.11)*clock).r;
          float b=texture2D(field,uv*2.7+vec2(-.04,-.15)*clock+n*.18).r;
          float seam=1.-smoothstep(.0,.075,abs(n-.41));
          float crust=smoothstep(.22,.6,b*.63+n*.52);
          gl_FragColor=vec4((ink+vec3(.21,.02,.004))*(.36+crust*2.6)+seam*vec3(1.7,.89,.24),1.);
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
