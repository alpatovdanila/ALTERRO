import * as T from 'three';
import { Rng } from '../core/rng';
import { turbulence } from './atmosphere';
import { instrumentClock } from './instruments';
import { group, instanceFittings, light, metal, panel, spindle, spot } from './kit';
import type { FxReg } from './zones';

// The forward screen is replaying the last orbital approach. The traced
// descent and the playback marks stay registered to the glass while the
// star field behind them has a slight parallax.
function sky() {
  return new T.ShaderMaterial({
    uniforms: { field: { value: turbulence }, clock: instrumentClock },
    side: T.DoubleSide,
    vertexShader: `
      varying vec2 coord;
      void main() {
        coord=uv;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec2 coord;
      uniform float clock;
      uniform sampler2D field;
      vec3 stars(vec2 p,float scale) {
        p*=scale;
        vec3 h=fract(floor(p).xyx*vec3(.113,.107,.094));
        h+=dot(h,h.yzx+17.1);
        h=fract(h.xzy*h.yyx*3.47);
        vec2 d=fract(p)-.2-.6*h.xy;
        float s=max(.028,length(fwidth(p))*.27);
        float power=smoothstep(.71,.99,h.z)*min(1.,.049/s);
        float star=exp(-dot(d,d)/(s*s));
        return mix(vec3(.39,.66,1.),vec3(1.,.76,.49),h.x)*power*star;
      }
      float descent(float x) { return 2.69-.022*(x+4.9)*(x+4.9); }
      vec3 track(vec2 p) {
        float aa=clamp(.65*length(fwidth(p)),.012,.11);
        float progress=min(1.,fract(.092*clock+.31)*1.12);
        float head=mix(-7.3,4.2,progress);
        vec2 crosshair=p-vec2(head,descent(head));
        float path=abs(descent(p.x)-p.y);
        float line=1.-smoothstep(.0,aa+.012,path);
        line*=smoothstep(-7.32,-7.2,p.x)*(1.-smoothstep(4.12,4.21,p.x));
        line*=mix(.12+.26*step(.29,fract(4.*p.x)),.72,step(p.x,head));
        float marker=length(crosshair);
        float glass=1.-smoothstep(.0,aa+.024,abs(marker-.144));
        glass+=1.-smoothstep(.028,.062+aa,marker);
        float tick=abs(fract(p.x*4.+.5)-.5)*.25;
        float height=mix(.051,.119,step(abs(fract(p.x+.5)-.5),.09));
        float scale=(1.-smoothstep(0.,aa+.014,tick))*(1.-smoothstep(height,height+aa,abs(p.y-3.31)));
        scale*=1.-smoothstep(7.7,8.,abs(p.x));
        vec2 play=p-vec2(-8.88,2.7);
        float triangle=max(-play.x,abs(play.y)+.65*play.x-.165);
        vec2 stop=p-vec2(4.2,descent(4.2));
        float target=abs(abs(stop.x)+abs(stop.y)-.23);
        float warn=(1.-smoothstep(0.,aa+.036,target))*(.84+.5*progress);
        warn+=1.-smoothstep(.0,aa,triangle);
        return vec3(.11,.84,1.36)*(line+glass+scale*.49)+vec3(2.51,.61,.087)*warn;
      }
      void main() {
        vec2 surface=coord*vec2(1.,3.7);
        vec2 p=surface+vec2(cameraPosition.x*.021,cameraPosition.y*.014);
        float n=texture2D(field,p*.16).r;
        float wisps=texture2D(field,p*vec2(.073,.37)+n*.7).r;
        vec3 colour=vec3(.001,.002,.013)+vec3(.056,.026,.13)*pow(1.33*wisps,3.);
        colour+=stars(p,3.8)*2.1+stars(p,7.7);
        // Distant city lights vanish under the unlit limb. Two layers of
        // moving clouds catch the sun at different altitudes.
        vec2 q=p-vec2(-2.2,-28.);
        float r=length(q)-29.78;
        float day=smoothstep(.16,1.4,n+q.x*.058+.51);
        float wool=texture2D(field,vec2(p.x*.095+clock*.00084,r*.73)+wisps*.34).r;
        float detail=texture2D(field,vec2(p.x*.69-clock*.004,r*3.2)+wool).r;
        float cloud=smoothstep(.37,.75,wool+.32*detail-.08);
        float city=smoothstep(.68,.89,detail)*smoothstep(.41,.69,n)*(1.-cloud);
        vec3 planet=vec3(.004,.012,.029)+vec3(.024,.146,.33)*day;
        planet+=vec3(.24,.42,.64)*cloud*day+vec3(1.8,.47,.03)*city;
        planet+=vec3(.09,.34,.61)*exp(-abs(r)*5.3);
        colour=mix(planet,colour,smoothstep(-.02,.02,r));
        colour+=vec3(.24,.71,1.43)*exp(-abs(r)*17.);
        colour+=vec3(.04,.19,.61)*exp(-abs(r)*3.2);
        vec2 sun=p-vec2(6.7,.58);
        float d=length(sun);
        colour+=vec3(1.,.43,.144)*(.071/(.019+d*d)+.67*exp(-abs(sun.y)*45.-abs(sun.x)*1.32));
        colour+=vec3(4.,3.,1.9)*(1.-smoothstep(.16,.18,d));
        gl_FragColor=vec4(colour+track(surface),1.);
      }`,
  });
}

function canopy(root: T.Group, fittings: T.Group) {
  const shell = metal(0x243240, 0.45, 0.74);
  const rail = metal(0x8e9eac, 0.39, 0.76);
  const points: number[] = [],
    uv: number[] = [],
    faces: number[] = [];
  function brace(a: T.Vector3, b: T.Vector3, size: number, mat: T.Material) {
    const axis = b.clone().sub(a);
    const p = a.clone().lerp(b, 0.5);
    const o = panel(fittings, mat, p.x, p.y, p.z, size, axis.length(), size);
    o.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), axis.normalize());
  }
  for (const s of [-1, 1]) {
    let prev: T.Vector3[] = [];
    for (const [k, u] of [0, 2.52, 5.84, 9.55, 10.82, 12.11, 13.4].entries()) {
      const arc = Math.max(0, (u - 9.55) / 2.45);
      const at = (d: number, y: number) =>
        new T.Vector3(
          s * (Math.min(9.55, u) + (2.45 + d) * Math.sin(arc)),
          y,
          -12.55 - (2.45 + d) * Math.cos(arc),
        );
      const a = at(-0.08, 2.84),
        b = at(2.24, 5.09);
      const index = points.length / 3;
      points.push(...a.toArray(), ...b.toArray());
      uv.push(s * u, 0, s * u, 1);
      if (k) {
        faces.push(index - 2, index - 1, index, index, index - 1, index + 1);
        brace(prev[0], a, 0.147, rail);
        brace(prev[1], b, 0.17, shell);
        if (k > 1) brace(prev[2], at(-0.08, 2.59), 0.34, shell);
        if (k > 1) brace(at(0.135, 2.2), at(0.004, 2.445), 0.157, rail);
      }
      if (k || s > 0) brace(a, b, 0.12, shell);
      prev = [a, b, at(-0.08, 2.59)];
    }
  }
  const glass = new T.BufferGeometry();
  glass.setAttribute('position', new T.Float32BufferAttribute(points, 3));
  glass.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  glass.setIndex(faces);
  glass.name = 'Forward observation canopy';
  root.add(new T.Mesh(glass, sky()));
}

// The same star catalogue appears in the orbit plot and the navigator’s
// two displays. Port shows the planned trajectory, starboard the failed
// correction burn. Keep the plot independent of the encounter seed.
function charts() {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const rng = new Rng(2389);
  const arc = (x: number, y: number, r: number, colour: string, width = 1) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.lineWidth = width;
    ctx.strokeStyle = colour;
    ctx.stroke();
  };
  ctx.fillStyle = '#061327';
  ctx.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < 2048; i += 32) {
    ctx.fillStyle = i % 128 ? '#142d44' : '#224358';
    ctx.fillRect(i, 0, 1, 256);
    ctx.fillRect(0, i, 2048, 1);
  }
  for (let i = 0; i < 3400; i++) {
    const r = rng.range(0.5, 2);
    ctx.fillStyle = rng.pick(['#70aac8', '#5f7c92', '#458cba', '#c2ecff']);
    ctx.fillRect(rng.range(0, 2048), rng.range(0, 256), r, r);
  }
  for (const side of [0, 1]) {
    const anchor = side * 1024;
    ctx.save();
    ctx.translate(anchor, 0);
    const tone = side ? '#ff8b49' : '#8afaff';
    const x = side ? 790 : 211;
    for (let i = 0; i < 6; i++) arc(x, 124, 23 + i * 23, '#478197', 1.8);
    arc(x, 124, 98, tone, 3);
    ctx.fillStyle = tone;
    for (let i = 0; i < 72; i++) {
      const a = (i * Math.PI) / 36;
      ctx.fillRect(x + 102 * Math.cos(a) - 1, 124 + 102 * Math.sin(a) - 1, 2.5, 2.5);
    }
    for (let i = 0; i < 7; i++) {
      const a = i * 2.37,
        r = 23 + 12 * i;
      arc(x + Math.sin(a) * r, 124 + Math.cos(a) * r, 3 + (i % 3), tone, 3);
    }
    // Plot the navigation fixes and the last extrapolated approach.
    const start = side ? 168 : 282;
    const nodes = Array.from({ length: 8 }, (_, j) => [
      start + j * 73,
      138 + 39 * Math.sin(j * 0.93) + rng.range(-36, 36),
    ]);
    ctx.beginPath();
    for (const [x, y] of nodes) ctx.lineTo(x, y);
    ctx.lineWidth = 3;
    ctx.strokeStyle = tone;
    ctx.stroke();
    for (const [x, y] of nodes) {
      arc(x, y, 7, 'white', 4);
      arc(x, y, 15, tone);
    }
    ctx.fillStyle = tone;
    for (let j = 0; j < 20; j++) {
      const w = rng.range(9, 94);
      ctx.fillRect(side ? 24 : 1000 - w, 27 + j * 10, w, 3.8);
    }
    for (let j = 0; j < 66; j++) ctx.fillRect(15 + j * 15, 238, 2, j % 5 === 0 ? 13 : 6);
    ctx.restore();
  }
  const atlas = new T.CanvasTexture(c);
  atlas.colorSpace = T.SRGBColorSpace;
  return atlas;
}

function commandSeat(fittings: T.Group) {
  const seat = group(fittings, 0.46, 0, -7.03);
  seat.rotation.y = -0.18;
  const graphite = metal(0x263344, 0.34, 0.72),
    gold = metal(0xe4ac52, 0.31, 0.74);
  const leather = metal(0x582e34, 0.68, 0);
  const amber = light(0xffaf39, 2.2);
  spindle(seat, graphite, 0, 0.061, 0, 0.35, 0.122);
  spindle(seat, gold, 0, 0.248, 0, 0.105, 0.254);
  panel(seat, graphite, 0, 0.43, 0, 0.835, 0.11, 0.73);
  panel(seat, leather, 0, 0.54, -0.055, 0.61, 0.11, 0.578);
  panel(seat, graphite, 0, 1.072, 0.291, 0.665, 1.17, 0.102);
  for (let j = 0; j < 6; j++) panel(seat, leather, 0, 0.677 + j * 0.149, 0.194, 0.553, 0.135, 0.091);
  panel(seat, leather, 0, 1.53, 0.174, 0.558, 0.196, 0.13);
  for (const s of [-1, 1]) {
    panel(seat, gold, 0.365 * s, 1.067, 0.288, 0.061, 1.137, 0.134);
    panel(seat, graphite, 0.37 * s, 0.623, -0.074, 0.095, 0.276, 0.37);
    panel(seat, graphite, 0.37 * s, 0.787, -0.081, 0.144, 0.052, 0.553);
    panel(seat, amber, 0.37 * s, 0.82, -0.26, 0.072, 0.013, 0.105);
    panel(seat, gold, 0.17 * s, 1.46, 0.36, 0.208, 0.045, 0.036);
  }
  panel(seat, amber, 0, 1.32, 0.351, 0.405, 0.043, 0.018);
}

export function bridge(root: T.Group, fx: FxReg) {
  const fittings = group(root);
  fittings.name = 'Bridge fittings';
  canopy(root, fittings);
  commandSeat(fittings);
  const map = charts();
  const mat = new T.MeshBasicMaterial({ map, color: new T.Color(1.33, 1.41, 1.55) });
  const frame = metal(0x1d2634, 0.36, 0.64);
  for (const s of [-1, 1]) {
    const quad = new T.PlaneGeometry(6.31, 1.57);
    const uv = quad.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 0.5 + (s > 0 ? 0.5 : 0));
    const screen = new T.Mesh(quad, mat);
    screen.position.set(s * 6.11, 1.38, -14.635);
    root.add(screen);
    panel(fittings, frame, s * 6.11, 1.38, -14.728, 6.53, 1.77, 0.18);
  }
  instanceFittings(fittings);

  // The brass spindle passes through the central cutout. The chart floats
  // above the engraved dial and below the outer gimbal at its lowest point.
  const hologram = new T.RingGeometry(0.117, 1.31, 80);
  const uv = hologram.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, 0.103 + (uv.getX(i) - 0.5) * 0.123);
  const dial = new T.Mesh(
    hologram,
    new T.MeshBasicMaterial({
      map,
      color: new T.Color(0.86, 1.95, 2.36),
      transparent: true,
      opacity: 0.77,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
  );
  dial.rotation.x = -Math.PI / 2;
  dial.position.set(0, 1.214, -4);
  root.add(dial);
  const field = new T.BufferGeometry();
  const rng = new Rng(83276);
  const dots: number[] = [];
  for (let i = 0; i < 98; i++) {
    const phi = rng.range(0, Math.PI * 2),
      r = rng.range(0.98, 1.37);
    dots.push(r * Math.cos(phi), rng.range(0, 1.16), r * Math.sin(phi));
  }
  field.setAttribute('position', new T.Float32BufferAttribute(dots, 3));
  const stars = new T.Points(
    field,
    new T.PointsMaterial({
      map: spot,
      color: new T.Color(0.6, 2.4, 3.52),
      size: 0.11,
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
  );
  stars.position.set(0, 1.25, -4);
  root.add(stars);
  fx.spin(stars, 'y', -0.17);

  // Repeat the relevant sector of the main plot at each duty station.
  // The screens all use the same material and star catalogue.
  const views = [211, 1837, 620, 1024, 1400].map((x) => {
    const crop = new T.PlaneGeometry(0.614, 0.37);
    const uv = crop.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, (x + (uv.getX(i) - 0.5) * 412) / 2048);
    return crop;
  });
  return (bezel: T.Group, u: number, sector: number) => {
    const display = new T.Mesh(views[sector % views.length], mat);
    display.position.set(u, 0, 0.083);
    bezel.add(display);
  };
}
