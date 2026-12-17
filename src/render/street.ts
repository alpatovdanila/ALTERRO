import * as T from 'three';
import { Rng } from '../core/rng';
import { grain, grainSource } from './grain';
import { projectSkylight } from './skylight';
import { getTexLib } from './textures';
import { group, instanceFittings, light, metal } from './kit';
import { fits, reservations } from './aftermath';
import { salvage } from './salvage';
import type { Collider } from './zones';

// Paving is flush with the road at the pedestrian crossings. Keep all steps
// in the normal and roughness channels so a moving foot never enters a slab.
export const streetSurface = `
  void street(vec2 p, float erosion, float wetness,
              inout vec3 albedo, out vec2 slope, out float rough) {
    float x=abs(p.x);
    vec2 grid=vec2((x-5.22)/1.12,(p.y+.6)/1.12);
    grid.y+=.5*mod(floor(grid.x),2.);
    vec2 edge=fract(grid)-.5;
    float kerb=1.-step(.32,abs(x-4.9));
    if(kerb>.5) edge=fract(vec2((x-4.58)/.64,(p.y-.6)/1.46))-.5;
    vec2 seam=smoothstep(.467,.5,abs(edge));
    float cut=max(seam.x,seam.y);
    float variation=fract(dot(floor(grid),vec2(.376,.459)));
    vec3 pavement=mix(vec3(.24,.236,.214),vec3(.385,.367,.331),variation);
    pavement*=1.-.75*cut;
    pavement*=.78+.37*erosion;
    float shoulder=smoothstep(4.565,4.59,x);
    float gutter=1.-smoothstep(.0,.21,abs(x-4.41));
    vec3 asphalt=mix(vec3(.04,.044,.055),vec3(.079,.086,.096),erosion);
    // Cold tar seams, polished traffic tracks and a double fall to the inlets.
    float worn=1.-smoothstep(.12,.58,abs(abs(x-2.28)-.88));
    asphalt*=.9+.27*worn-.55*gutter;
    albedo=mix(asphalt,pavement,shoulder)*(.79+.38*erosion);
    albedo*=mix(1.,.32,smoothstep(10.2,12.4,x));
    rough=mix(.89-.21*worn-.29*gutter,.73+.15*cut,shoulder)-.25*wetness;
    slope=vec2(sign(p.x),1.)*sign(edge)*seam*shoulder*.56;
    slope.x-=sign(p.x)*kerb*(1.-smoothstep(4.58,4.65,x))*.78;
    float crossing=step(min(abs(p.y-9.85),abs(p.y+6.46)),1.12);
    float warning=kerb*crossing*step(4.67,x)*step(x,5.13);
    vec2 dotPos=fract(p*12.)-.5;
    float stud=(1.-smoothstep(.19,.35,length(dotPos)))*warning;
    albedo=mix(albedo,vec3(.53,.295,.052)*(.64+.36*stud),warning*.95);
    slope+=dotPos*stud;
    if(abs(x-4.32)<.172 && abs(mod(p.y+1.,6.)-3.)<.44){
      float slit=step(.44,fract(p.y*10.))*step(.035,abs(x-4.32));
      albedo=vec3(.11,.12,.128)*(1.-.91*slit);
      rough=.46+slit*.48;
    }
  }
`;

export function markStreet(c: CanvasRenderingContext2D, rng: Rng) {
  function stripe(x: number, z: number, w: number, h: number, ink: string) {
    c.fillStyle = ink;
    c.fillRect(x, z, w, h);
    // Weathering eats only the existing paint, never changes foot clearance.
    for (let i = 0; i < Math.max(3, 55 * w * h); i++) {
      c.fillStyle = rng.pick(['#28232b33', '#25252959', '#1d1b226b']);
      c.fillRect(x + rng.next() * w, z + rng.next() * h, rng.range(0.015, 0.076), rng.range(0.014, 0.099));
    }
  }
  for (const s of [-1, 1]) {
    stripe(s * 4.06 - 0.065, -15, 0.13, 30, '#f3eedaae');
    for (let z = -14; z < 15; z += 3.8) {
      stripe(s * 3.47 - 0.018, z, 0.036, 2.4, '#adb5b944');
      stripe(s * 4.78 - 0.155, z, 0.31, 1.8, '#b5763966');
    }
    for (const [from, to] of [
      [-15, -7.72],
      [-5.21, 8.52],
      [11.15, 15],
    ]) {
      stripe(s * 0.106 - 0.046, from, 0.092, to - from, '#ffb93ed4');
    }
    for (const z of [-6.46, 9.85]) {
      for (let i = 0; i < 5; i++) stripe(s * (0.48 + i * 0.792) - 0.237, z - 1.08, 0.474, 2.16, '#e1e2dacf');
      stripe(s * 1.98 - 1.73, z + 1.6 * s, 3.46, 0.21, '#eee9d5bd');
    }
    c.save();
    c.translate(s * 2.28, s * 4.86);
    if (s < 0) c.rotate(Math.PI);
    stripe(-0.102, -0.64, 0.204, 1.84, '#e5e3d1c9');
    c.beginPath();
    for (const [x, z] of [
      [-0.54, -0.22],
      [0, -1.3],
      [0.54, -0.22],
      [0, -0.55],
    ])
      c.lineTo(x, z);
    c.fillStyle = '#eee9d5c9';
    c.fill();
    c.restore();
    // Ring covers, cast tread and two lifting eyes along the service line.
    for (const z of [-11, 2, 12.96]) {
      c.save();
      c.translate(s * 6.86, z + s * 0.46);
      c.rotate(z);
      c.beginPath();
      c.arc(0, 0, 0.423, 0, Math.PI * 2);
      c.fillStyle = '#121519ee';
      c.fill();
      c.strokeStyle = '#4b4d50';
      c.lineWidth = 0.039;
      c.stroke();
      c.beginPath();
      c.arc(0, 0, 0.35, 0, Math.PI * 2);
      c.clip();
      c.fillStyle = '#47464a';
      c.fill();
      c.fillStyle = '#131b21';
      for (let i = -5; i < 6; i++)
        for (let j = -4; j < 5; j++) c.fillRect(i * 0.087, j * 0.111, 0.039, 0.071);
      c.fillRect(-0.29, -0.056, 0.58, 0.087);
      c.restore();
    }
  }
}

const signs = [
  ['ORCHARD', 'PROVISIONS', '#1d5753', '#ffe3a2'],
  ['24 / 7', 'PHARMACY', '#173c43', '#88ebca'],
  ['NO. 9', 'COFFEE', '#883825', '#ffe0ac'],
  ['TRANSIT', 'CITY LINE', '#293349', '#ffbc45'],
] as const;
const lettering = new Map<number, T.MeshStandardMaterial>();
function enamel(id: number) {
  const cached = lettering.get(id);
  if (cached) return cached;
  const [name, caption, bg, fg] = signs[id];
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const c = canvas.getContext('2d')!;
  c.fillStyle = bg;
  c.fillRect(0, 0, 1024, 256);
  c.fillStyle = fg;
  c.strokeStyle = fg;
  c.lineWidth = 7;
  c.strokeRect(16, 16, 992, 224);
  c.textAlign = 'center';
  c.font = '900 145px Arial';
  c.fillText(name, 510, 155, 917);
  c.font = 'bold 54px Arial';
  c.fillText(caption.split('').join(' '), 512, 218, 600);
  c.fillRect(55, 195, 132, 6);
  c.fillRect(837, 195, 132, 6);
  const rng = new Rng(8312 + id);
  for (let i = 0; i < 5800; i++) {
    const u = rng.range(0, 1024),
      v = rng.range(0, 256);
    c.fillStyle = i % 3 ? '#1f16254f' : '#8060498b';
    c.fillRect(u, v, rng.range(0.6, 3), v < 23 ? rng.range(1, 43) : rng.range(1, 6));
  }
  const map = new T.CanvasTexture(canvas);
  map.anisotropy = 4;
  map.colorSpace = T.SRGBColorSpace;
  const mat = new T.MeshStandardMaterial({
    map,
    roughness: 0.36,
    metalness: 0.052,
    emissiveMap: map,
    emissive: 0xffffff,
    emissiveIntensity: 0.47,
  });
  mat.userData.substrate = grain.casting;
  lettering.set(id, mat);
  return mat;
}

const brick = new T.BoxGeometry(1, 1, 1);
const face = new T.PlaneGeometry(1, 1);

// Keep the cost of a shop interior to its window area. Intersect the eye
// ray with a recessed display, so the shelves move behind the mullions.
function displayWindow(lit: boolean) {
  const m = new T.MeshStandardMaterial({
    color: 0x24414b,
    metalness: 0,
    roughness: 0.14,
    envMapIntensity: 1.55,
  });
  m.customProgramCacheKey = () => 'display-window';
  m.onBeforeCompile = (s) => {
    projectSkylight(s);
    s.uniforms.power = { value: lit ? 1 : 0.15 };
    s.uniforms.microstructure = { value: getTexLib().microstructure };
    const link = 'varying vec3 pane,viewRay; varying float bay;\n';
    s.vertexShader =
      link +
      s.vertexShader.replace(
        '#include <project_vertex>',
        `
      #include <project_vertex>
      mat4 unit=modelMatrix*instanceMatrix;
      vec3 towardsEye=cameraPosition-(unit*vec4(position,1.)).xyz;
      pane=position*vec3(length(unit[0].xyz),length(unit[1].xyz),1.);
      viewRay=towardsEye*mat3(normalize(unit[0].xyz),normalize(unit[1].xyz),normalize(unit[2].xyz));
      bay=fract(dot(unit[3].xz,vec2(.73,.38)));
    `,
      );
    s.fragmentShader =
      link +
      grainSource +
      'uniform float power;\n' +
      s.fragmentShader
        .replace(
          '#include <color_fragment>',
          `
        #include <color_fragment>
        vec3 wear=grainAt(6.,pane.xy+bay);
        vec2 q=pane.xy-.23*viewRay.xy/max(.35,viewRay.z);
        float shade=(1.-smoothstep(.64,.86,abs(q.x)))*(1.-smoothstep(.85,1.25,abs(q.y)));
        float row=fract(q.y*2.7+bay);
        float shelf=step(row,.1);
        vec2 cell=floor(q*vec2(8.,2.7));
        float item=fract(dot(cell,vec2(.711,.439))+bay);
        float goods=step(.16,fract(q.x*8.))*step(row,.34+.53*item)*step(.25,item);
        float blind=step(.24+bay*.86,pane.y)*step(.27,fract(9.*pane.y));
        vec3 glow=mix(vec3(.59,.24,.086),vec3(.39,.64,.67),step(.59,bay));
        glow*=1.-.91*max(shelf,blind);
        glow*=1.-goods*vec3(.49,.67,.76);
        totalEmissiveRadiance+=glow*shade*power*(.86+.92*wear.b);
        diffuseColor.rgb*=1.+wear.b;
      `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `
        float roughnessFactor=clamp(.15-.24*wear.b+.16*blind,.095,.46);
      `,
        );
  };
  return m;
}
// The main road is kept clear. The buildings stand outside the footpath,
// with a low shop at street level and apartment lights above it.
export function shoppingStreet(scene: T.Group, colliders: Collider[], direction: number) {
  const city = group(scene),
    kit = group(city);
  city.name = 'Orchard Street';
  const concrete = new T.MeshStandardMaterial({ color: 0x9b8e79, roughness: 0.88 });
  concrete.userData.substrate = grain.mineral;
  const charcoal = metal(0x282e35, 0.72, 0.44),
    rust = metal(0x885136, 0.6, 0.46);
  const aluminium = metal(0x82929a, 0.37, 0.87);
  const glass = displayWindow(false),
    inside = displayWindow(true);
  const frame = (
    parent: T.Group,
    mat: T.Material,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) => {
    const m = new T.Mesh(brick, mat);
    m.position.set(x, y, z);
    m.scale.set(w, h, d);
    m.castShadow = m.receiveShadow = mat instanceof T.MeshStandardMaterial;
    parent.add(m);
    return m;
  };
  function sign(parent: T.Group, id: number, x: number, y: number, z: number, w: number, angle: number) {
    const support = group(parent, x, y, z);
    support.rotation.x = angle;
    frame(support, charcoal, 0, 0, -0.085, w + 0.1, w / 4 + 0.1, 0.17);
    const plate = new T.Mesh(face, enamel(id));
    plate.position.z = 0.002;
    plate.scale.set(w, w / 4, 1);
    plate.receiveShadow = true;
    support.add(plate);
  }
  const shop = (side: number, z: number, id: number, upper: boolean) => {
    const row = group(kit, side * 12.69, 0, z);
    row.rotation.y = (-side * Math.PI) / 2;
    const h = upper ? 7.46 : 4.19;
    const tone = id === 0 || id === 2 ? rust : concrete;
    const canvas = new T.MeshStandardMaterial({
      color: [0x287067, 0x34647a, 0x953929, 0xb27836][id],
      roughness: 0.82,
    });
    canvas.userData.substrate = grain.fabric;
    frame(row, tone, 0, h * 0.5 - 0.4, -2.36, 6.69, h + 0.8, 4.72);
    frame(row, concrete, 0, 0.24, 0.135, 6.69, 0.55, 0.27);
    for (const x of [-3.15, -1.62, 0, 1.62, 3.15]) {
      frame(row, charcoal, x, 1.65, 0.177, 0.129, 2.27, 0.14);
    }
    for (let i = 0; i < 4; i++) {
      const x = (i - 1.5) * 1.58;
      frame(row, (id + i) % 4 === 1 ? inside : glass, x, 1.65, 0.082, 1.45, 2.27, 0.081);
      frame(row, aluminium, x, 2.18, 0.182, 1.45, 0.058, 0.15);
      if (id === 1 || id === 3)
        for (let j = 0; j < (id === 3 ? 14 : 4 + i); j++)
          frame(row, charcoal, x, 2.66 - j * 0.144, 0.307, 1.48, 0.128, 0.09);
    }
    for (const x of [-2.4, 2.4]) frame(row, aluminium, x, 1.29, 0.21, 0.062, 0.61, 0.18);
    // Cloth over bowed outriggers. Coloured stripes continue down the valance.
    const awning = group(row, 0, 2.89, 0);
    awning.rotation.x = 0.33;
    for (let i = -6; i <= 6; i++) {
      const x = 0.49 * i,
        mat = i % 2 ? concrete : canvas;
      frame(awning, mat, x, 0, 0.675, 0.49, 0.063, 1.35);
      frame(awning, mat, x, -0.106, 1.345, 0.49, 0.149, 0.054);
    }
    frame(row, charcoal, 0, 3.54, 0.236, 6.75, 1.06, 0.47);
    sign(row, id, 0, 3.61, 0.704, 3.69, -0.39);
    if (upper) {
      frame(row, concrete, 0, 4.31, 0.16, 6.68, 0.22, 0.33);
      for (let j = 0; j < 4; j++) {
        const x = (j - 1.5) * 1.46;
        frame(row, charcoal, x, 5.83, 0.083, 1.24, 2.12, 0.166);
        frame(row, j === id && id !== 1 ? inside : glass, x, 5.83, 0.172, 1.075, 1.94, 0.035);
        frame(row, aluminium, x, 5.83, 0.214, 0.057, 1.94, 0.051);
        frame(row, concrete, x, 4.69, 0.246, 1.34, 0.16, 0.51);
      }
    }
    // Parapets, slotted air handlers and a pair of roof service lines.
    frame(row, charcoal, 0, h + 0.075, -2.36, 6.77, 0.15, 4.87);
    frame(row, concrete, 0, h + 0.256, -0.086, 6.67, 0.212, 0.209);
    frame(row, aluminium, id - 1, h + 0.49, -1.56, 1.64, 0.68, 1.21);
    for (let i = -4; i <= 4; i++)
      frame(row, charcoal, id - 1 + i * 0.154, h + 0.848, -1.56, 0.087, 0.036, 0.89);
    for (const p of [-2.88, -3.18]) frame(row, rust, 0, h + 0.231, p, 6.78, 0.162, 0.182);
  };
  for (const side of [-1, 1]) {
    shop(side, -11.27, side < 0 ? 2 : 0, true);
    shop(side, -4.41, side < 0 ? 3 : 1, false);
    shop(side, 2.45, side < 0 ? 1 : 2, side > 0);
    if (side > 0) shop(side, 9.31, 3, false);
    else {
      // The crashed turbine occupies the missing bay. The last brick
      // pier and bent fascia mark the break in the street wall.
      frame(kit, rust, -13.21, 1.46, 12.37, 0.96, 2.92, 0.94);
      frame(kit, charcoal, -13.25, 1.52, 10.38, 0.29, 0.27, 4.74).rotation.x = -0.64;
    }
  }
  // The kiosk uses the original L-shaped cover and footprint. A sheared
  // canopy, ticket slots and a map light turn the shelter into a tram stop.
  const stall = group(kit, 6.9 * direction, 0, -2.7);
  const roof = group(stall, 0, 2.324, -1.16);
  roof.rotation.z = -0.06;
  frame(roof, rust, 0, 0, 0, 3.61, 0.167, 1.18);
  for (let i = -5; i <= 5; i++) frame(roof, aluminium, i * 0.307, 0.107, 0, 0.067, 0.047, 1.13);
  sign(roof, 3, 0, -0.099, 0.874, 2.38, -0.72);
  for (let i = 0; i < 3; i++) {
    frame(stall, charcoal, 0.76 + i * 0.249, 1.12, -1.239, 0.212, 0.584, 0.12);
    frame(stall, light(0xffc167, 1.06), 0.76 + i * 0.249, 1.24, -1.174, 0.132, 0.065, 0.012);
  }
  instanceFittings(kit);
  // Set props back from the dropped kerbs and never close the through lane.
  function streetProp(name: 'StreetBin' | 'StreetLamp', side: number, z: number, x: number, r: number) {
    const blocks = [...colliders, ...reservations(scene)];
    for (const dz of [0, 0.9, -0.9, 1.8, -1.8]) {
      if (!fits(blocks, x * side, z + dz, r + 0.09)) continue;
      salvage(
        scene,
        name,
        side * x,
        0,
        z + dz,
        name === 'StreetBin' ? -side * 0.61 : side < 0 ? 0.08 : Math.PI - 0.08,
      );
      colliders.push({ x: side * x, z: z + dz, r });
      return;
    }
  }
  for (const s of [-1, 1]) {
    streetProp('StreetLamp', s, s < 0 ? 8.23 : -7.9, 5.68, 0.84);
    streetProp('StreetBin', s, s < 0 ? 2.45 : -5.68, 9.91, 0.96);
  }
}
