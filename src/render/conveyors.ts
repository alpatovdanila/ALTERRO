import * as T from 'three';
import type { Belt } from '../game/conveyors';
import { casting } from './forge';
import { instanceFittings, metal, part } from './kit';
import { getTexLib } from './textures';
import { projectSkylight } from './skylight';

// One swept section per conveyor. Below the two raised lips sit a return
// channel, the chain guides and the lower flight of the moving tread.
const profile = [
  [-1, 0.004],
  [-0.988, 0.049],
  [-0.958, 0.073],
  [-0.876, 0.073],
  [-0.851, 0.052],
  [-0.846, 0.015],
  [-0.787, 0.015],
  [-0.779, 0.043],
  [-0.752, 0.052],
  [-0.705, 0.052],
  [-0.687, 0.041],
  [0.687, 0.041],
  [0.705, 0.052],
  [0.752, 0.052],
  [0.779, 0.043],
  [0.787, 0.015],
  [0.846, 0.015],
  [0.851, 0.052],
  [0.876, 0.073],
  [0.958, 0.073],
  [0.988, 0.049],
  [1, 0.004],
];

function sweep(belt: Belt) {
  const pos = [],
    uv = [],
    indices = [];
  const stops = belt.stops,
    last = stops.length - 1;
  for (let i = 0; i <= last; i++) {
    const p = stops[i];
    const a = stops[i - 1] ?? (belt.drive === 'loop' ? stops[last - 1] : p);
    const b = stops[i + 1] ?? (belt.drive === 'loop' ? stops[1] : p);
    const left = Math.hypot(p.x - a.x, p.z - a.z) || 1,
      right = Math.hypot(b.x - p.x, b.z - p.z) || 1;
    const dx = (p.x - a.x) / left + (b.x - p.x) / right;
    const dz = (p.z - a.z) / left + (b.z - p.z) / right;
    const scale = (0.5 * belt.width) / Math.hypot(dx, dz);
    for (let j = 0; j < profile.length; j++) {
      const [u, h] = profile[j];
      pos.push(p.x - dz * scale * u, h, p.z + dx * scale * u);
      uv.push(u, p.s);
      if (i === last || j + 1 === profile.length) continue;
      const k = i * profile.length + j,
        next = k + profile.length;
      indices.push(k, k + 1, next, next, k + 1, next + 1);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Tread, guide chains and painted arrows use distance, never screen-space
// motion. The pitch is an integer divisor of a lap, including in the bends.
function driveMaterial(belt: Belt) {
  const mat = new T.MeshStandardMaterial({ metalness: 0.63, roughness: 0.54 });
  const lib = getTexLib();
  mat.customProgramCacheKey = () => 'conveyor';
  mat.onBeforeCompile = (shader) => {
    projectSkylight(shader);
    Object.assign(shader.uniforms, {
      scuff: { value: lib.rust },
      travel: belt.scroll,
      forwardSign: belt.direction,
      track: {
        value: new T.Vector3(
          belt.length,
          Math.round(belt.length / (belt.drive === 'express' ? 3.64 : 2.45)) / belt.length,
          belt.drive === 'loop' ? 0 : 1,
        ),
      },
      rapid: { value: belt.drive === 'express' ? 1 : 0 },
      paint: { value: new T.Color(belt.drive === 'express' ? 0x65bcbf : 0xffad43) },
    });
    const data = 'varying vec2 laneUV;\n';
    shader.vertexShader =
      data + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n laneUV=uv;');
    shader.fragmentShader =
      data +
      `
      uniform float travel, forwardSign, rapid;
      uniform vec3 track, paint;
      uniform sampler2D scuff;
      float narrowBand(float x,float w) {
        float aa=max(0.001,fwidth(x)*0.63);
        return 1.-smoothstep(w-aa,w+aa,abs(x));
      }
    ` +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `
      #include <color_fragment>
      float crossLane=abs(laneUV.x), s=laneUV.y;
      float cap=track.z*(1.-smoothstep(.07,.29,min(s,track.x-s)));
      // Mask the ends spatially. Multiplying travel by a fade would
      // stretch the last link further on every revolution.
      float run=1.-step(.783,crossLane);
      float v=(s-travel*run)*track.y;
      float pitch=mix(5.,4.,rapid);
      float fixedV=s*track.y;
      float wear=texture2D(scuff,vec2(laneUV.x*.34,v*.57)).g;
      float finish=clamp(.24+wear*2.7,.28,1.);
      float section=fract(v*pitch)-.5;
      float division=narrowBand(section,.034);
      float chamfer=narrowBand(section-.063,.027);
      float rail=step(.85,crossLane);
      float chain=narrowBand(crossLane-.73,.042);
      float stripe=step(.52,crossLane)*step(crossLane,.65);
      float pin=length(vec2((crossLane-mix(.73,.917,rail))*1.6,(abs(section)-.27)*.62));
      float screw=narrowBand(pin-.031,.014)*(chain+rail);
      vec3 steel=mix(vec3(.051,.059,.063),vec3(.16,.18,.18),chain+rail);
      steel*=1.-.81*narrowBand(crossLane-.814,.028);
      steel+=vec3(.18,.17,.155)*(chamfer*(1.-.57*rapid)+.69*screw);
      steel*=1.-(.85-.25*rapid)*division;
      float grooves=narrowBand(fract(crossLane*9.)-.5,.094);
      steel*=1.-.31*grooves*rapid*run;
      steel+=vec3(.046,.05,.058)*rapid*run*narrowBand(crossLane-.36,.09)*finish;
      float arrow=fract(v+forwardSign*crossLane*mix(.245,.144,rapid))-.5;
      float arrows=max(narrowBand(arrow,.035),narrowBand(arrow+.112,.035))*(1.-smoothstep(.38,.435,crossLane));
      float teeth=stripe*smoothstep(-.1,.1,sin(6.28318*(v*pitch+crossLane*.88)));
      float bracket=fract(fixedV*2.+abs(crossLane-.906)*1.8)-.5;
      float markers=narrowBand(bracket,.038)*narrowBand(crossLane-.906,.066);
      float guide=narrowBand(crossLane-.947,.014)*narrowBand(fract(v)-.5,.23);
      float ink=mix(max(arrows*run,max(teeth,guide)),max(.53*arrows*run,markers),rapid);
      ink*=mix(.48,1.,finish)*(1.-.84*division);
      steel=mix(steel,paint*.77,ink);
      vec3 rim=mix(vec3(.045,.054,.06),vec3(.43,.227,.039),smoothstep(.0,.24,sin(21.*laneUV.x)));
      steel=mix(steel,rim,cap);
      diffuseColor.rgb=steel*(.48+.65*finish);
      vec3 indicators=paint*(ink*mix(.32,.23,rapid)+guide*mix(1.6,.47,rapid)+rapid*markers*1.75)*(1.-cap);
    `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
      roughnessFactor=clamp(.74-.32*finish-.17*chamfer+.15*ink,.23,.95);`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
      totalEmissiveRadiance+=indicators;`,
        );
  };
  return mat;
}

// Recessed feed drums in the bulkhead, fixed chain guards and a short
// comb plate at the walk-off end. These use the ship's existing castings.
function terminal(kit: T.Group, belt: Belt) {
  const { x, z } = belt.stops[0],
    end = belt.stops[1].x;
  const dir = Math.sign(end - x);
  const frame = metal(0x4a5260, 0.42, 0.75),
    bright = metal(0x9ea5a6, 0.36, 0.84);
  const dark = metal(0x22262b, 0.68, 0.58),
    edge = metal(0x95602c, 0.48, 0.66);
  const plate = casting('Deck'),
    shaft = casting('Spindle'),
    lug = casting('Hatch');
  part(kit, lug, dark, x - dir * 0.57, 0.21, z, 0.64, 0.42, 2.1);
  part(kit, shaft, bright, x - dir * 0.12, 0.008, z, 0.29, 1.53, 0.29).rotation.x = Math.PI / 2;
  for (const sign of [-1, 1]) {
    const rail = z + sign * 0.831;
    part(kit, lug, frame, x - dir * 0.16, 0.096, rail, 0.74, 0.19, 0.27);
    part(kit, plate, edge, x + dir * 0.035, 0.195, rail, 0.18, 0.018, 0.235);
    part(kit, shaft, bright, x - dir * 0.17, 0.114, rail + sign * 0.151, 0.105, 0.06, 0.105).rotation.x =
      Math.PI / 2;
    part(kit, plate, frame, end, 0.036, rail, 0.56, 0.074, 0.2);
    part(kit, shaft, bright, end, 0.079, rail, 0.067, 0.017, 0.067);
  }
  part(kit, plate, dark, end + dir * 0.196, 0.013, z, 0.39, 0.026, 1.64);
  for (let i = 0; i < 3; i++)
    part(kit, shaft, bright, end + dir * (0.025 + i * 0.094), 0.015, z, 0.083, 1.5, 0.083).rotation.x =
      Math.PI / 2;
  for (let i = -6; i <= 6; i++)
    part(kit, plate, frame, end + dir * 0.331, 0.031, z + i * 0.119, 0.185, 0.021, 0.081);
}

export function fitConveyors(parent: T.Group, belts: Belt[]) {
  const kit = new T.Group();
  for (const belt of belts) {
    const track = new T.Mesh(sweep(belt), driveMaterial(belt));
    track.name = 'Conveyor ' + belt.drive;
    track.receiveShadow = true;
    parent.add(track);
    if (belt.drive === 'express') terminal(kit, belt);
  }
  if (kit.children.length) {
    instanceFittings(kit);
    parent.add(kit);
  }
}
