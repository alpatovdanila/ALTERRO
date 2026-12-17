import { instrument } from './instruments';
import { hullFor } from './hull';
import { turntable } from './turntable';
import { clearFootings, pressureDoor } from './freight';
import { damage } from './damage';
import { casting } from './forge';
import { salvage } from './salvage';
import * as T from 'three';
import { Rng } from '../core/rng';
import {
  instanceFittings,
  panel as panelPiece,
  spindle,
  group,
  halo,
  light,
  metal,
  part,
  rod,
  spot,
} from './kit';
import { texturedStd } from './textures';
import { rockGeo } from './geocache';
import { mask, origin } from './skylight';
import type { RoomBuild, ZoneDef } from './zones';

const pebble = casting('Scree').clone().scale(2, 2, 2);
const frame = 0x323d46;
const dark = 0x13181f;
const brass = 0xb87532;
const steel = 0x78838b;
const warning = light(0xff6725, 3);
const white = light(0x9fdfff, 2.4);

// Attach detailing to the same local transform as each original cover volume.
// The visual pass uses its own seed and never contributes collision shapes.
function dressCover(scene: T.Group, kit: T.Group, zone: ZoneDef, rng: Rng, room: number) {
  const panel = texturedStd('panel', 0x91a0ad, 0.61, 0.53, 1.3);
  const cap = metal(0x677079);
  const accent = light(zone.lamp, 1.64);
  for (const mesh of scene.children) {
    if (!(mesh instanceof T.Mesh) || !(mesh.material instanceof T.MeshStandardMaterial)) continue;
    const geometry = mesh.geometry;
    if (
      geometry.userData.spindle &&
      geometry.userData.spindle.radiusTop >= 0.45 &&
      geometry.userData.spindle.height < 3.6 &&
      mesh.quaternion.w === 1 &&
      mesh.position.y < 1.6 &&
      room !== 9 &&
      room !== 10
    ) {
      const { height, radiusTop: r } = geometry.userData.spindle;
      const hub = group(kit);
      hub.position.copy(mesh.position);
      hub.quaternion.copy(mesh.quaternion);
      for (const end of [-1, 1]) {
        spindle(hub, dark, 0, end * (height * 0.49), 0, r * 1.03, 0.095);
        spindle(hub, cap, 0, end * (height * 0.49), 0, r * 1.045, 0.04);
      }
      for (let i = 0; i < 8; i++) {
        const mount = group(hub);
        mount.rotation.y = (i * Math.PI) / 4;
        panelPiece(mount, frame, 0, 0, r, 0.12, height, 0.075);
        panelPiece(mount, accent, 0, 0.24 * height, r + 0.04, 0.045, 0.18 * height, 0.035);
      }
    }
    if (!geometry.userData.panel) continue;
    const { width: w, height: h, depth: d } = geometry.userData.panel;
    if (
      mesh.material.transparent ||
      mesh.userData.mobile ||
      w < 1.28 ||
      h < 0.28 ||
      mesh.position.y > 3.4 ||
      w > 10 ||
      (room === 6 && d < 0.46)
    )
      continue;
    const plate = group(kit);
    plate.position.copy(mesh.position);
    plate.quaternion.copy(mesh.quaternion);
    plate.scale.copy(mesh.scale);
    // Burned hull plates, twisted stringers and caution paint.
    if (d < 0.46 && h > 1) {
      mesh.material = panel;
      for (const edge of [-1, 1]) {
        panelPiece(plate, dark, 0, edge * h * 0.45, 0, w + 0.09, 0.12, d + 0.12);
        panelPiece(plate, edge < 0 ? frame : brass, edge * w * 0.39, 0, 0, 0.11, h + 0.09, d + 0.12);
        for (let j = 0; j < 4; j++) {
          const x = w * (j * 0.18 - 0.27);
          panelPiece(plate, frame, x, 0.045, edge * (d * 0.5 + 0.03), 0.06, h * 0.79, 0.09);
          panelPiece(plate, steel, x, 0.32 * h, edge * (d * 0.5 + 0.085), 0.075, 0.07, 0.03);
        }
      }
      panelPiece(plate, warning, 0.27 * w, h * 0.5, 0, 0.32, 0.048, d * 0.5);
      rod(plate, frame, 0.062, [-w * 0.36, -h * 0.4, d * 0.5], [w * 0.32, h * 0.39, d * 0.5]);
      for (let j = 0; j < 4; j++) {
        const x = rng.range(-w * 0.45, w * 0.45);
        rod(
          plate,
          steel,
          0.024,
          [x, h * 0.44, 0],
          [x + rng.range(-0.25, 0.25), h * 0.5 + rng.range(0.08, 0.38), rng.range(-0.2, 0.2)],
        );
      }
      continue;
    }
    if (d < 0.55 || h < 0.42 || w > 4.5) continue;
    // Ribs, load rails, corner guards and paired latches.
    for (const side of [-1, 1]) {
      panelPiece(plate, frame, 0, h * 0.48, side * d * 0.5, w + 0.08, 0.087, 0.09);
      panelPiece(plate, steel, side * (w * 0.5 - 0.16), h * 0.5, 0, 0.075, 0.05, d + 0.055);
      panelPiece(plate, frame, 0, -h * 0.46, side * d * 0.5, w + 0.07, 0.11, 0.08);
      for (const end of [-1, 1]) {
        panelPiece(plate, dark, side * w * 0.49, 0, end * d * 0.5, 0.135, h + 0.065, 0.12);
        panelPiece(plate, brass, side * w * 0.49, h * 0.46, end * d * 0.5, 0.15, 0.152, 0.135);
        panelPiece(plate, steel, side * w * 0.31, h * 0.29, end * d * 0.5, 0.1, h * 0.23, 0.11);
      }
    }
    const cargo = room === 4 || room === 5;
    if (cargo && mesh.position.y > 1.3 && rng.chance(0.62)) {
      const strap = rng.pick([-1, 1]);
      panelPiece(plate, 0xa37943, w * 0.274 * strap, h * 0.5 + 0.026, 0, 0.077, 0.022, d * 0.97);
      for (const side of [-1, 1])
        panelPiece(plate, 0xa37943, w * 0.274 * strap, 0.016, d * 0.506 * side, 0.073, h * 0.974, 0.021);
    }
    for (let i = -2; i <= 2; i++) {
      panelPiece(plate, frame, w * i * 0.12, h * 0.5, 0, 0.063, 0.045, d * 0.68);
      if (cargo) panelPiece(plate, frame, w * i * 0.12, 0, d * 0.5, 0.044, h * 0.81, 0.05);
    }
    panelPiece(plate, cargo ? brass : accent, -w * 0.22, h * 0.54, 0.24 * d, 0.29, 0.035, 0.086);
  }
}

function wreckage(root: T.Group, kit: T.Group, rng: Rng, vents: RoomBuild['vents']) {
  const basalt = texturedStd('rock', 0x435768, 0.87, 0.09, 2);
  const cinder = metal(0x454142, 0.95, 0.08);
  const scraps = [frame, dark, brass, 0x564f45, steel];
  // Rock fields and the smouldering front of the crashed ship.
  for (const s of [-1, 1]) {
    for (let i = 0; kit.userData.heavy && i < 11; i++) {
      const r = rng.range(1.22, 2.39);
      const x = s * (13.55 + r * 1.35 + rng.range(0, 1.65));
      const z = -16 + i * 3.14;
      const rock = part(kit, rockGeo(i), basalt, x, r * 0.38, z, r, r * rng.range(0.62, 1.3), r);
      rock.rotation.y = rng.range(-3, 3);
    }
    for (let i = 0; i < 11; i++) {
      const x = s * (2.3 + 0.95 * i);
      panelPiece(kit, frame, x, 2.31, -17.35, 0.41, 7.3, 1.3).rotation.z = s * 0.08;
      panelPiece(kit, i % 4 ? warning : white, x, 3.8, -16.68, 0.22, 0.11, 0.09);
      panelPiece(kit, brass, x, 1.75, -16.66, 0.35, 0.47, 0.12);
    }
    // A fractured turbine at the landing site.
    if (s === 1 || kit.userData.heavy) continue;
    const turbine = salvage(root, 'Nacelle', s * 15.58, 1.12, 9 + s * 1.5, -0.41 * s);
    turbine.scale.setScalar(1.83);
    turbine.rotation.x = -0.37;
    turbine.rotation.z = s * 0.62;
    halo(root, 0xff721d, turbine.position.x - s * 0.83, 1.73, turbine.position.z + 1.6, 3, 0.6);
    vents.push({ pos: turbine.position.clone().add(new T.Vector3(-s, 0, 1.57)), kind: 'fire', rate: 11 });
  }
  // The canyon's debris is concentrated in large rockfalls. Keep the fine
  // aggregate in the material, avoiding hundreds of sub-pixel stones.
  const clusters = kit.userData.heavy ? 34 : 39;
  const clearance = new Map([
    ['CinderTree', 1.52],
    ['Hatchback', 2.54],
    ['DropBell', 1.5],
    ['StreetBin', 1.2],
    ['StreetLamp', 0.7],
  ]);
  const protectedProps = root.parent!.children.filter((o) => clearance.has(o.name));
  const chute = root.parent!.children.find((o) => o.name === 'Parachute');
  const fabric = chute && new T.Box3().setFromObject(chute, true).expandByScalar(0.24);
  const overlaps = (p: T.Vector3) =>
    protectedProps.some((o) => o.position.distanceTo(p) < clearance.get(o.name)!);
  for (let i = 0; i < clusters; i++) {
    const x = rng.range(-10.92, 10.92),
      z = rng.range(-14.04, 14.04);
    for (let j = 0; j < rng.int(4, 11); j++) {
      const a = x + rng.range(-0.9, 0.9),
        b = z + rng.range(-0.68, 0.68);
      const r = rng.range(0.032, 0.153) * (Math.abs(x) > 9 ? 1.7 : 1);
      const stone = part(kit, pebble, cinder, a, r * 0.14, b, r, r * 0.49, r * 0.72);
      stone.rotation.y = rng.range(-3, 3);
      if (overlaps(stone.position) || fabric?.containsPoint(stone.position)) stone.removeFromParent();
    }
    if (i % 3 === 0 && (kit.userData.heavy || Math.abs(x) > 6)) {
      for (let j = 0; j < 11; j++) {
        const a = x + rng.range(-0.19, 0.19),
          b = z + rng.range(-0.15, 0.15);
        const blade = rod(
          kit,
          0x806044,
          0.022,
          [a, 0, b],
          [a + rng.range(-0.21, 0.11), rng.range(0.17, 0.5), b + rng.range(-0.18, 0.24)],
          true,
        );
        if (overlaps(blade.position) || fabric?.containsPoint(blade.position)) blade.removeFromParent();
      }
    }
  }
  for (const vent of vents.filter((v) => v.kind === 'fire')) {
    for (let i = 0; i < 24; i++) {
      const strip = panelPiece(
        kit,
        rng.pick(scraps),
        vent.pos.x + rng.range(-1.6, 1.6),
        0.04,
        vent.pos.z + rng.range(-1.5, 1.5),
        rng.range(0.06, 0.68),
        rng.range(0.035, 0.16),
        rng.range(0.05, 0.2),
      );
      // Keep loose sheet metal on its side of the fault.
      const shelf = Math.abs(vent.pos.x) < 12;
      if (shelf)
        strip.position.set(
          T.MathUtils.clamp(strip.position.x, -11.68, 11.68),
          0.04,
          T.MathUtils.clamp(strip.position.z, -14.67, 14.67),
        );
      else strip.position.x = Math.sign(strip.position.x) * Math.max(14.03, Math.abs(strip.position.x));
      strip.rotation.set(rng.range(-0.4, 0.4), rng.range(-3, 3), rng.range(-0.3, 0.3));
      if (overlaps(strip.position) || fabric?.containsPoint(strip.position)) strip.removeFromParent();
    }
  }
  // Guide lights mark the traversable edges without adding an invisible wall.
  for (let i = -13; kit.userData.heavy && i <= 13; i += 3.25)
    for (const side of [-1, 1]) {
      const x = side * 11.96;
      panelPiece(kit, frame, x, 0.26, i, 0.13, 0.69, 0.14);
      const live = Math.cos(i * 2.39 + side * 2.76 + (kit.userData.heavy ? 1 : 0)) > -0.36;
      panelPiece(kit, live ? warning : dark, x, 0.62, i, 0.129, 0.15, 0.138);
      if (live) halo(root, 0xff752b, x, 0.66, i, 1.27, 0.27);
    }
}

function ship(root: T.Group, kit: T.Group, zone: ZoneDef, room: number) {
  const finishes: Record<number, [number, number, number]> = {
    3: [0x273b4d, 0x121d28, 0x8c5452],
    4: [0x486873, 0x233d47, 0xe59a38],
    5: [0x443c56, 0x262336, 0xbb6939],
    6: [0x71503a, 0x956e4b, 0xc79962],
    7: [0x849391, 0x4e6766, 0xa9b8b2],
    8: [0x548269, 0x3e594d, 0xc4a868],
    9: [0xa76b36, 0x46443d, 0x9bbaae],
    10: [0x534254, 0x332c42, 0xbf733b],
    11: [0x709aa9, 0x2d455e, 0xc0e2e8],
    12: [0x43736b, 0x1f3842, 0xc78252],
    13: [0xd2d8de, 0x8097aa, 0xcbd6dc],
    14: [0x823831, 0x402022, 0xdbbca2],
    15: [0x754533, 0x2b354d, 0xd88740],
  };
  const [trim, frame, steel] = finishes[room] ?? [0x5b6878, 0x323d46, 0x78838b];
  const panel = texturedStd('panel', trim, 0.51, 0.51, 1.65);
  const strip = light(zone.lamp, 1.36);
  const foundry = room === 15;
  const hull = hullFor(room);
  const cutaway = [3, 4, 8, 11, 12, 13, 15].includes(room);
  for (const s of [-1, 1]) {
    // Layered maintenance tunnels beyond the collision walls. A recessed
    // trough keeps the playable edge distinct, even with a wide camera.
    if (!cutaway) panelPiece(kit, dark, s * 17, -1, 0, 8.5, 0.4, 42);
    if (foundry)
      for (const z of s < 0 ? [-10.5, 1.5, 7.5] : [-7.5, -1.5, 10.5]) {
        panelPiece(kit, frame, s * 14.49, -0.07, z, 2.92, 0.38, 2.48);
        const crucible = salvage(root, 'Crucible', s * 14.64, 0.12, z);
        crucible.scale.setScalar(1.015);
        spindle(
          kit,
          instrument(s > 0 ? 0xff8a43 : 0xff9f4f, 'slag'),
          s * 14.64,
          1.732,
          z,
          0.928,
          0.041,
        ).castShadow = false;
      }
    for (let i = 0; !cutaway && i < 5; i++) {
      const pipe = spindle(kit, i % 2 ? steel : frame, s * (13.46 + i * 0.62), 0.65 - i * 0.24, 0, 0.29, 39);
      pipe.rotation.x = Math.PI / 2;
    }
    for (let i = 0; i < 10; i++) {
      let z = -13.5 + 3 * i;
      if (room === 3 && s === -1 && z < 0 && z > -6) continue;
      let span = 3;
      if (hull) {
        const start = Math.max(z - 1.5, -15 + hull.north + 0.09);
        const end = Math.min(z + 1.5, 15 - hull.south);
        span = end - start;
        if (span < 2.2) continue;
        z = (start + end) / 2;
      }
      const joint = z - span / 2 + 0.08;
      panelPiece(kit, panel, s * 12.68, 1.1, z, 1.2, 2.38, span - 0.2);
      panelPiece(kit, frame, s * 12.76, 1.3, joint, 1.77, 2.8, 0.33);
      panelPiece(kit, dark, s * 12.65, 2.32, z, 0.91, 0.11, 1.97);
      for (let j = -4; j <= 4; j++) panelPiece(kit, steel, s * 12.65, 2.4, z + j * 0.205, 0.65, 0.064, 0.043);
      const live = (i * 17 + room * 13 + s * 3) % 7 > 1;
      panelPiece(kit, live ? strip : dark, s * 12.13, 2.37, z, 0.073, 0.065, 1.92);
      panelPiece(kit, live ? strip : dark, s * 11.88, 1.43, joint, 0.09, 1.16, 0.11);
      if (!cutaway) {
        panelPiece(kit, frame, s * 15.3, 1.12, z - 1.42, 4.36, 0.3, 0.34);
        panelPiece(kit, strip, s * 14.6, 0.19, z, 0.075, 0.15, 2.67);
      }
      if (live) halo(root, zone.accent, s * 11.94, 1.55, joint + 0.02, 2.65, 0.21);
      if (foundry) {
        for (let j = -3; j <= 3; j++)
          panelPiece(kit, frame, s * 11.1, 0.21, z + j * 0.43, 0.97, 0.081, 0.072);
      }
    }
    for (const end of [-1, 1]) {
      if (hull && end > 0) continue;
      const length = hull ? 12 - hull.north - 2.5 : 9;
      panelPiece(kit, frame, s * (2.5 + length / 2), 1.1, end * 16, length, 2.28, 1.94);
      for (let n = 0; n < 6; n++) {
        const x = s * (2.89 + 1.64 * n);
        if (hull && Math.abs(x) + 1.32 > 12 - hull.north) break;
        panelPiece(kit, steel, x, 1.21, end * 15, 0.19, 2.65, 0.24);
        panelPiece(kit, strip, x + s * 0.8, 1.86, end * 14.92, 1.03, 0.063, 0.1);
        panelPiece(kit, brass, x, 0.66, end * 14.92, 0.23, 0.46, 0.16);
      }
    }
  }
}

export function detailRoom(scene: T.Group, zone: ZoneDef, room: number, build: RoomBuild) {
  const rng = new Rng(13331 * room + Math.floor(build.colliders[0]?.x * 100 || 0));
  const root = group(scene);
  const kit = group(root);
  dressCover(scene, kit, zone, rng, room);
  kit.userData.heavy = room === 2;
  if (zone.outdoor) wreckage(root, kit, rng, build.vents);
  else ship(root, kit, zone, room);
  if (room === 3) pressureDoor(root);
  for (const v of build.vents) {
    if (v.kind !== 'fire') continue;
    const { x, y, z } = v.pos;
    halo(root, 0xff6119, x, y + 0.55, z, 3.75, 0.39);
    halo(root, 0xff9d3c, x, y + 0.45, z, 1.45, 0.82);
  }
  if (room === 15) turntable(root, kit);
  damage(scene, root, kit, build, room);
  if (room === 4) clearFootings(kit);
  instanceFittings(kit);
  // One draw for all airborne dust, independent of the combat particle pool.
  const scatter = new T.BufferGeometry();
  const positions = new Float32Array(680 * 3);
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] = rng.range(-13, 13);
    positions[i + 1] = rng.range(0, 5);
    positions[i + 2] = rng.range(-15, 15);
  }
  scatter.setAttribute('position', new T.BufferAttribute(positions, 3));
  const dust = new T.Points(
    scatter,
    new T.PointsMaterial({
      map: spot,
      color: new T.Color(zone.lamp).multiplyScalar(2.6),
      size: room === 8 ? 0.146 : zone.outdoor ? 0.102 : 0.074,
      blending: T.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: 0.7,
    }),
  );
  dust.layers.set(1);
  root.add(dust);
  // Advect in the vertex shader. Origins stay in a static GPU buffer.
  const wind = { value: zone.outdoor ? 0.46 : 0 },
    time = { value: 0 };
  dust.frustumCulled = false;
  dust.material.onBeforeCompile = (shader) => {
    shader.uniforms.wind = wind;
    shader.uniforms.time = time;
    shader.uniforms.skylight = { value: mask };
    shader.uniforms.aperture = { value: origin };
    shader.uniforms.pollen = { value: room === 8 };
    shader.vertexShader =
      `uniform float wind, time;
       uniform bool pollen;
       uniform sampler2D skylight;
       uniform vec4 aperture;
       varying float catchLight;\n` +
      shader.vertexShader
        .replace(
          '#include <begin_vertex>',
          `
        vec3 transformed = position;
        float id = float(gl_VertexID);
        transformed.y = mod(position.y + time*(.17+.076*mod(id,9.)), 5.);
        float drift = time*wind + .21*(cos(id)-cos(time+id));
        transformed.x = mod(position.x+drift+13.,26.)-13.;
        catchLight=1.;
        if(pollen){
          transformed.z+=.39*sin(.55*time+id);
          vec2 uv=aperture.zw+(transformed.xz-transformed.y*aperture.xy)*.00625;
          float pane=textureLod(skylight,vec2(uv.x,1.-uv.y),.8).r;
          catchLight=(.16+pane*4.15)*smoothstep(0.,.52,transformed.y)
            *(1.-smoothstep(4.29,5.,transformed.y))*(.76+.24*sin(id+time*2.7));
        }
      `,
        )
        .replace(
          '#include <project_vertex>',
          '#include <project_vertex>\nif(pollen) catchLight*=smoothstep(.76,6.,-mvPosition.z);',
        );
    shader.fragmentShader =
      'varying float catchLight;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        'outgoingLight*=catchLight;\n#include <opaque_fragment>',
      );
  };
  return {
    update(dt: number) {
      time.value += dt;
    },
    dispose() {
      kit.traverse((o) => {
        if (o instanceof T.InstancedMesh) o.dispose();
      });
      scatter.dispose();
      dust.material.dispose();
    },
  };
}
