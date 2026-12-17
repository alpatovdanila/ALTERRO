import { t } from '../i18n';
import { orangery } from './orangery';
import { bridge } from './bridge';
import { Belt, machineryBelts } from '../game/conveyors';
import { salvage } from './salvage';
import { barrier, corpse, fits, prop, reservations, spill } from './aftermath';
import { group, rod, light, instanceFittings, panel } from './kit';
import * as THREE from 'three';
import { plateGeo, spindleGeo, raceGeo, rockGeo } from './geocache';
import { texturedStd } from './textures';
import { instrument } from './instruments';
import { grain } from './grain';
import { shoppingStreet } from './street';
import {
  bypass,
  chilledPipe,
  containment,
  engineReturns,
  pistonBanks,
  fireControl as targetingScreens,
} from './systems';
import { cargoStack, craneZ, intactCrane, fallenCrane } from './freight';
import { bunkDetails, tableside, serving, batchCrew } from './crew-deck';
import type { Rng } from '../core/rng';

// Deliberate level design: the 15-room descent tells a story you can read on
// screen. Crash site on a burning world → the torn hull → cargo → the crew's
// spaces → the ship's guts → its brain → its guns → the foundry where the
// Foreman waits. Each zone has its own surfaces, palette, set dressing, and
// animated lights. Decorators place combat cover deliberately, not randomly.

export interface Collider {
  x: number;
  z: number;
  r: number;
}

export interface ZoneVent {
  pos: THREE.Vector3;
  kind: 'fire' | 'steam' | 'spark' | 'smoke' | 'arc';
  /** Moving tip on a torn cable. Static sockets use their own world position. */
  anchor?: THREE.Object3D;
  arcIn?: number;
  /** average emissions per second */
  rate: number;
  /** optional lifetime in seconds — temporary emitters (post-strike smoke columns) */
  ttl?: number;
}

export interface FloorCup {
  x: number;
  z: number;
  yaw: number;
}

export interface RoomBuild {
  belts?: Belt[];
  /** Fixed bombardier positions behind the coolant pipes. */
  posts?: Collider[];
  floorCups?: FloorCup[];
  reservations?: Collider[];
  colliders: Collider[];
  vents: ZoneVent[];
  /** zone-authored ordnance the game arms as live destructibles */
  explosives?: { x: number; z: number; r: number; mesh: THREE.Object3D }[];
}

/** animation registry the Stage exposes to decorators */
export interface FxReg {
  blink(mat: THREE.MeshBasicMaterial, on: number, off: number, speed: number, phase?: number): void;
  pulseLight(l: THREE.PointLight, base: number, amp: number, speed: number, phase?: number): void;
  spin(o: THREE.Object3D, axis: 'x' | 'y' | 'z', speed: number): void;
  sway(o: THREE.Object3D, amp: number, speed: number): void;
  piston(o: THREE.Object3D, amp: number, speed: number, phase?: number): void;
}

export type DoorStyle = 'pass' | 'airlock' | 'bulkhead' | 'blast' | 'containment' | 'crew';

export interface ZoneDef {
  name: string;
  hullBreach?: boolean;
  floorTex: 'ground' | 'deck' | 'tile';
  wallTex: 'rock' | 'panel';
  /** open horizon bounded by rocks/dead trees instead of walls */
  outdoor?: boolean;
  /** what the north exit looks like */
  doorStyle: DoorStyle;
  floorTint: number;
  wallTint: number;
  accent: number;
  lamp: number;
  fog: number;
  fogDensity: number;
  /** floor roughness scalar (1 = dead matte; lower = worn metal / waxed tile) */
  floorGloss?: number;
  /** multiplier on the drifting fog sheet count */
  fogSheets?: number;
  /** kill the standard corner work lights (screen-lit rooms) */
  noCornerLights?: boolean;
  decorate(g: THREE.Group, rng: Rng, fx: FxReg): RoomBuild;
}

const AW = 24; // arena width  (x: -12..12)
const AD = 30; // arena depth (z: -15..15) — two screens; enter south, door north

// ------------------------------------------------------------- helpers
// Memoized: identical (color, rough, metal) props return the SAME material, so
// a room's ~50 static materials collapse to ~15 uniques — fewer allocations,
// and meshes that share a material can batch. SAFE because zone materials are
// never mutated after creation (the animated ones are MeshBasicMaterial made
// inline, not through std()).
const stdCache = new Map<string, THREE.MeshStandardMaterial>();
function std(color: number, rough = 0.75, metal = 0.5, substrate?: number): THREE.MeshStandardMaterial {
  const key = `${color}|${rough}|${metal}|${substrate}`;
  let m = stdCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
    m.userData.substrate = substrate;
    stdCache.set(key, m);
  }
  return m;
}

function panelPart(
  w: number,
  h: number,
  d: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  parent: THREE.Object3D,
  ry = 0,
): THREE.Mesh {
  const m = new THREE.Mesh(plateGeo(w, h, d), mat);
  m.position.set(x, y, z);
  m.rotation.y = ry;
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function columnPart(
  rt: number,
  rb: number,
  h: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  parent: THREE.Object3D,
  segs = 12,
): THREE.Mesh {
  const m = new THREE.Mesh(spindleGeo(rt, rb, h, segs), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function pointLight(
  color: number,
  intensity: number,
  range: number,
  x: number,
  y: number,
  z: number,
  parent: THREE.Object3D,
): THREE.PointLight {
  const l = new THREE.PointLight(color, intensity, range, 1.9);
  l.position.set(x, y, z);
  parent.add(l);
  return l;
}

// Cover silhouettes and articulated props are placed in local coordinates.
/** shared cargo container — stackable, collidable */
function container(
  g: THREE.Group,
  rng: Rng,
  x: number,
  z: number,
  colliders: Collider[],
  twoHigh: boolean,
  kit: THREE.Group,
  cold: boolean,
  load?: 'LiftTruck' | 'CryoCrate',
) {
  const palette = [0x994533, 0x707953, 0x48677f, 0xa57931];
  const ry = rng.range(-0.15, 0.15);
  const paint = rng.pick(palette);
  if (load) {
    const yaw = load === 'LiftTruck' ? 0.57 : -0.28;
    salvage(g, load, x, 0, z, yaw);
    if (load === 'LiftTruck') barrier(colliders, x - 0.115, z + 0.073, yaw, 2.76, 0.776);
    else colliders.push({ x, z, r: 1.35 });
    return;
  }
  cargoStack(kit, rng, x, z, ry, paint, twoHigh, cold, palette);
  colliders.push({ x, z, r: 1.35 });
}

/** a personal terminal — hinged screen, still glowing */
function laptop(g: THREE.Group, fx: FxReg, x: number, y: number, z: number, ry: number, color = 0x3c8a5a) {
  const body = std(0x2c2f36, 0.6, 0.6);
  panelPart(0.36, 0.03, 0.26, body, x, y + 0.015, z, g, ry);
  const lid = panelPart(
    0.36,
    0.26,
    0.02,
    body,
    x - Math.sin(ry) * 0.12,
    y + 0.14,
    z - Math.cos(ry) * 0.12,
    g,
    ry,
  );
  lid.rotation.x = -0.35;
  const sm = new THREE.MeshBasicMaterial({ color });
  const scr = panelPart(
    0.3,
    0.2,
    0.006,
    sm,
    x - Math.sin(ry) * 0.105,
    y + 0.14,
    z - Math.cos(ry) * 0.105,
    g,
    ry,
  );
  scr.rotation.x = -0.35;
  scr.castShadow = false;
  fx.blink(sm, color, 0x0a0e12, 0.2 + (Math.abs(x * 7) % 1) * 2, x + z);
}

/** a work chair, shoved back the moment it all went wrong */
function chair(g: THREE.Group, x: number, z: number, ry: number) {
  const m = std(0x666b74, 0.32, 0.91);
  const shell = std(0x383e47, 0.47, 0, grain.polymer);
  panelPart(0.44, 0.06, 0.44, shell, x, 0.42, z, g, ry);
  panelPart(0.44, 0.5, 0.06, shell, x - Math.sin(ry) * 0.22, 0.7, z - Math.cos(ry) * 0.22, g, ry);
  columnPart(0.05, 0.05, 0.4, m, x, 0.2, z, g, 8);
  columnPart(0.128, 0.201, 0.058, m, x, 0.03, z, g);
}

// ------------------------------------------------------------- zones
const crashSite = (heavy: boolean): ZoneDef => ({
  get name() {
    return t(heavy ? 'zone.02' : 'zone.01');
  },
  outdoor: true,
  doorStyle: (heavy ? 'airlock' : 'pass') as DoorStyle,
  floorTex: 'ground',
  wallTex: 'rock',
  floorTint: 0x7f8587,
  wallTint: 0x6a6058,
  accent: 0xff5a14,
  lamp: 0xff8a4a,
  fog: 0x160a05,
  fogDensity: 0.017,
  decorate(g, rng, fx) {
    const colliders: Collider[] = [];
    const vents: ZoneVent[] = [];
    const sx = rng.pick([-1, 1]);
    const pass = heavy
      ? [
          [6.6, -9],
          [2.5, -5.7],
          [-5.7, -9],
          [-6.3, 1],
          [4.8, 4.2],
          [-3.4, 8.5],
        ]
      : [
          [-6.6, -8.7],
          [4, -9.6],
          [-4.7, -1.2],
          [1, 1.3],
          [7.2, 6.6],
        ];
    const scorch = texturedStd('panel', 0x211b16, 0.85, 0.4, 5, 2.4); // 16m silhouette — tile, don't stretch

    // the dying ship looms past the north wall — where you are headed
    const silhouette = panelPart(16, 7, 2.5, scorch, -2, 2.2, -19, g, 0.12);
    silhouette.rotation.z = 0.08;
    panelPart(5, 9, 2, scorch, 6.5, 2.5, -19.3, g, -0.1);
    const shipGlow = pointLight(0xff6a1c, 30, 18, 2, 5, -17.5, g);
    fx.pulseLight(shipGlow, 30, 8, 1.3);

    // buried hull shards, still burning, strewn down the whole approach
    for (let i = 0; i < pass.length; i++) {
      const x = sx * pass[i][0] + rng.range(-0.36, 0.36);
      const z = pass[i][1] + rng.range(-0.34, 0.34);
      const width = rng.range(1.4, 2.4),
        height = rng.range(1.2, 2.2);
      const lift = rng.range(0.63, 0.89),
        yaw = rng.range(0, 3),
        tilt = rng.range(-0.4, 0.4);
      const tree = !heavy && (i === 1 || i === 4);
      if (tree) {
        const trunk = salvage(g, 'CinderTree', x, 0, z, yaw);
        trunk.scale.setScalar(i === 1 ? 1.13 : 0.93);
      } else if (heavy && i === 5) {
        salvage(g, 'DropBell', x, -0.018, z, -0.39);
        const chute = salvage(g, 'Parachute', x, 0, z, 0.24 * Math.sign(x));
        chute.castShadow = false;
        reservations(g).push({ x: x + 0.82 * Math.sign(x), z: z + 3.46, r: 2.79 });
      } else if (!heavy && i === 3) {
        salvage(g, 'Hatchback', x, 0, z, -0.44 * sx);
      } else if (i === 2 || (heavy && i === 0)) {
        const engine = salvage(g, 'Nacelle', x, lift, z, yaw - 1.5);
        engine.rotation.x = -0.24 - Math.abs(tilt);
        engine.rotation.z = tilt;
        if (heavy && i === 0) {
          engine.position.y *= 0.67;
          engine.rotation.z += 0.74;
          engine.rotation.x -= 0.33;
          spill(g, x - 0.6, z + 1.23, 1.96, 5.6, -0.41, 0x151617);
        }
      } else {
        const shard = salvage(g, 'Fracture', x, -0.21, z, yaw);
        shard.scale.set(width * 0.5, height * 0.53, 1);
        shard.rotation.z = tilt;
        if (i === 1 || i === 3) {
          shard.rotation.x = -1.05;
          shard.position.y = 0.12;
        }
        if (i === 0) shard.rotation.x = -0.44;
      }
      colliders.push({ x, z, r: !heavy && i === 3 ? 0.99 : 1.1 });
      spill(g, x, z + 0.42, 3.8, 5.1, 0.42, 0x231d1d);
      const burning = i === 2 || i === 4 || rng.chance(0.38);
      if (tree && !burning) vents.push({ pos: new THREE.Vector3(x, 0.06, z), kind: 'fire', rate: 5 });
      if (burning) {
        const smolder = heavy && i === 0;
        vents.push({
          pos: tree ? new THREE.Vector3(x, 0.06, z + 0.12) : new THREE.Vector3(x + 0.18, 0.65, z + 0.59),
          kind: smolder ? 'smoke' : 'fire',
          rate: 11,
        });
        const watts = smolder ? 2 : 9;
        const fl = pointLight(0xff6a1c, watts, 5, x, 0.8, z, g);
        fx.pulseLight(fl, watts, smolder ? 1 : 4, 6 + rng.next() * 3);
      }
    }

    // Keep the first contact of each crash landmark at its centre so
    // deck scars, flames and the remaining wheel marks share their origin.
    if (!heavy) {
      const car = colliders[3];
      for (const dx of [-1.18, 0.96])
        colliders.push({
          x: car.x + dx * Math.cos(-0.44 * sx),
          z: car.z - dx * Math.sin(-0.44 * sx),
          r: 0.985,
        });
    }
    // a broken crawler-truck, thrown on its side
    if (heavy) {
      // The top half of the fuselage split down its length on impact.
      // The canyon wall carries alternating bays of torn passenger windows.
      for (const side of [-1, 1]) {
        const rib = salvage(g, 'HullRib', side * 13.39, 0.02, side * 4.6, side * 1.52);
        rib.rotation.x = side * 0.058;
      }
      const tx = sx * 3.1;
      const tz = -0.42;
      const wreckG = new THREE.Group();
      wreckG.position.set(tx, 0, tz);
      wreckG.rotation.y = rng.range(0, Math.PI);
      g.add(wreckG);
      corpse(g, rng, tx + sx * 3.13, tz - 0.3, false, -0.27);
      spill(g, tx + sx * 1.65, tz + 1.94, 1.42, 6, -sx * 0.3, 0x311a14);
      for (const side of [-1, 1]) spill(g, tx + side * 0.77, tz + 2.4, 0.35, 6.1, -0.12, 0x221e1d);
      const rover = salvage(wreckG, 'Rover', 0, 0, 0);
      rover.scale.set(1.6, 1.44, 1.32);
      rover.rotation.x = -1.52;
      rover.position.y = -new THREE.Box3().setFromObject(rover, true).min.y;
      for (let w = 0; w < 3; w++) {
        const wheel = columnPart(
          0.164,
          0.164,
          0.054,
          std(0x5b5f60, 0.9, 0.2),
          [-0.88, 0, 0.83][w] * 1.6,
          rover.position.y + 1.149,
          0.23,
          wreckG,
        );
        panelPart(0.23, 0.05, 0.06, std(0xc58b5c), 0, 0.024, 0, wheel);
        fx.spin(wheel, 'y', w === 1 ? 0.8 : 0); // one wheel still turning, slowly
      }
      colliders.push({ x: tx, z: tz, r: 1.53 });
      barrier(colliders, tx, tz, wreckG.rotation.y, 4.33, 1.22);
      vents.push({ pos: new THREE.Vector3(tx, 1.2, tz), kind: 'steam', rate: 3 });

      // sheer cliff walls climb into darkness on both flanks — the debris
      // field is a canyon, and the only way through is forward
      const cliff = texturedStd('rock', 0x2a241e, 0.98, 0.02, 2.2);
      for (const side of [-1, 1]) {
        for (let i = 0; i < 7; i++) {
          const cz3 = -14 + i * 4.6 + rng.range(-0.8, 0.8);
          const ch = rng.range(3.2, 5.18);
          const crag = new THREE.Mesh(rockGeo(rng.int(0, 5)), cliff);
          crag.scale.set(rng.range(2.2, 3.4), ch, rng.range(2.4, 3.6));
          crag.position.set(side * (AW / 2 + rng.range(5.61, 6.46)), ch * 0.32, cz3);
          crag.rotation.y = rng.next() * 3;
          crag.castShadow = true;
          crag.receiveShadow = true;
          g.add(crag);
        }
      }
    }

    if (!heavy) {
      // Collapsed wall panels on the transit shelter.
      const bx = 6.9 * sx,
        bz = -2.7;
      const wallM = texturedStd('panel', 0x4a423a, 0.8, 0.35, 1.3);
      panelPart(3.4, 2.2, 0.3, wallM, bx, 1.1, bz - 1.5, g, 0.05).rotation.z = -0.06;
      panelPart(0.3, 1.5, 2.6, wallM, bx - 1.6, 0.75, bz + 0.03, g).rotation.x = 0.08;
      panelPart(2.6, 0.19, 1.7, wallM, bx + 0.35, 0.17, bz + 0.44, g, 0.17).rotation.z = 0.055;
      prop(g, 'Crate', bx - 0.37, 0, bz - 0.92, 0.14);
      barrier(colliders, bx, bz - 1.46, 0, 3.46, 0.36);
      barrier(colliders, bx - 1.6, bz, Math.PI / 2, 2.69, 0.36);
      colliders.push({ x: bx + 0.35, z: bz + 0.44, r: 1.04 });
      vents.push({ pos: new THREE.Vector3(bx - 0.5, 0.6, bz), kind: 'smoke', rate: 2 });

      // a ground car, crushed flat under the plate that landed on it
      const carX = -sx * 3.45,
        carZ = 6.42,
        carRy = 0.92 * sx;
      const car = salvage(g, 'Rover', carX, 0, carZ, carRy);
      car.scale.set(1.6, 1.44, 1.32);
      car.position.y = -new THREE.Box3().setFromObject(car, true).min.y;
      const trail = group(g, carX, 0, carZ);
      trail.rotation.y = carRy;
      for (const side of [-1, 1]) spill(trail, 1.58, side * 0.89, 5.96, 0.43, 0, 0x181517);
      corpse(g, rng, carX + 2.51 * sx, carZ + 0.73, true, 0.45);
      barrier(colliders, carX, carZ, carRy, 4.37, 1.25);
      vents.push({ pos: new THREE.Vector3(carX, 0.7, carZ), kind: 'steam', rate: 2.5 });
    }

    for (const [x, z] of [
      [-8.3, 6.54],
      [3.1, -11.1],
      [-1.9, -6.76],
      [8.6, 2.41],
    ]) {
      if (fits([...colliders, ...reservations(g)], x * sx, z, 1.1))
        corpse(g, rng, x * sx, z, rng.chance(0.4));
    }
    if (!heavy) shoppingStreet(g, colliders, sx);
    const rock = texturedStd('rock', 0x535f69, 0.95, 0.1, 1.5);
    for (let i = 0; i < 12; i++) {
      const x = rng.range(-10, 10);
      const z = rng.range(-13.5, 12);
      if (!fits([...colliders, ...reservations(g)], x, z, 0.88)) continue;
      reservations(g).push({ x, z, r: 0.47 });
      const rk = new THREE.Mesh(rockGeo(rng.int(0, 5)), rock);
      // non-uniform: small rubble must read as broken shards, never as eggs
      const s = rng.range(0.22, 0.5);
      rk.scale.set(s * rng.range(0.75, 1.5), s * rng.range(0.45, 0.8), s * rng.range(0.75, 1.5));
      rk.position.set(x, 0.15, z);
      rk.rotation.set(rng.next() * 3, rng.next() * 3, rng.next() * 3);
      rk.castShadow = true;
      g.add(rk);
    }
    return { colliders, vents };
  },
});

const hullBreach: ZoneDef = {
  hullBreach: true,
  get name() {
    return t('zone.03');
  },
  doorStyle: 'bulkhead',
  floorTex: 'deck',
  wallTex: 'panel',
  floorTint: 0x6a655c,
  wallTint: 0x5c5850,
  accent: 0xe83a2a,
  lamp: 0xff6a52,
  fog: 0x0c0806,
  fogDensity: 0.014,
  decorate(g, rng, fx) {
    const colliders: Collider[] = [];
    const vents: ZoneVent[] = [];
    const hull = texturedStd('panel', 0x3c3e46, 0.55, 0.75, 1.2);
    // peeled hull plates, blown inward, all the way down the breach
    const fragments = [
      [-9.12, -4],
      [-7.94, 0.39],
      [-5.42, -2.16],
      [-2.15, -7.2],
      [5.47, -9.5],
      [6.68, 1.27],
      [-4.44, 6.13],
    ];
    for (let i = 0; i < fragments.length; i++) {
      const [x, z] = fragments[i];
      const width = rng.range(1.2, 2),
        height = rng.range(1.4, 2.4);
      if (i === 5) {
        salvage(g, 'AirCart', x, 0, z, -0.54);
        colliders.push({ x, z, r: 1 });
        continue;
      }
      const plate =
        i % 3 === 1
          ? panelPart(width, height, 0.18, hull, x, height * 0.49, z, g, 0.3 + i * 0.51)
          : salvage(g, 'Fracture', x, 0, z, rng.range(0, 3));
      // Pitch about the plate's local axis so the torn rail follows its yaw.
      plate.rotation.order = 'YXZ';
      plate.rotation.x = i === 1 || i === 3 ? -1.03 : rng.range(-0.6, -0.2);
      if (i % 3 === 1) {
        // Seat the bottom edge against the flange even on a tilted sheet.
        plate.position.y = 0.035 + height * 0.5 * Math.cos(plate.rotation.x);
      }
      // Pulled stringers and sheared feet still attached to the hull sheets.
      const flange = group(g, x, 0, z);
      flange.rotation.y = plate.rotation.y;
      if (i % 3 === 1) {
        const toe = -height * 0.5 * Math.sin(plate.rotation.x);
        panelPart(width + 0.16, 0.135, 0.29, hull, 0, 0.068, toe, flange);
        rod(flange, 0xa97741, 0.039, [-width * 0.36, 0.13, toe], [-width * 0.36 + 0.17, 0.13, toe + 0.25]);
      }
      for (const side of [-1, 1]) {
        const u = side * 0.38;
        panelPart(0.18, 0.122, 0.941, hull, u, 0.072, 0.113, flange, side * 0.11);
        rod(flange, 0x65554a, 0.045, [u, 0.116, 0.519], [u, 0.385, 0.079]);
        columnPart(0.073, 0.073, 0.06, std(0xa58b68, 0.46, 0.74), u, 0.143, -0.203, flange);
      }
      spill(g, x, z, 2.5, 3.54, 0.56, 0x101419);
      colliders.push({ x, z, r: 1.0 });
      if (rng.chance(0.6)) vents.push({ pos: new THREE.Vector3(x, 0.9, z), kind: 'spark', rate: 2.5 });
    }
    // torn cable bundles hanging from the wall line, spitting
    // The port bulkhead ripped inward, leaving torn ribs and arcing cables.
    for (let j = 0; j < 7; j++) {
      const x = -11.54 + 0.15 * (j % 3),
        z = -5.45 + j * 0.821;
      const segment = salvage(g, 'Fracture', x, 0.04, z, 1.57);
      segment.scale.set(0.39, 0.66 + 0.4 * Math.cos(j), 0.75);
      segment.rotation.x = -0.56;
      const wire = group(g, x, 1.6, z);
      rod(wire, 0x282e33, 0.046, [0, 0, 0], [0.45, -1, 0.3]);
      fx.sway(wire, 0.19, 1.51 + j * 0.21);
      const tip = group(wire, 0.45, -1, 0.3);
      vents.push({ pos: new THREE.Vector3(), anchor: tip, kind: 'arc', rate: 0.38 + 0.043 * (j % 4) });
      if (j % 4 === 2) vents.push({ pos: new THREE.Vector3(x + 0.45, 0.6, z + 0.3), kind: 'steam', rate: 6 });
    }
    const fault = pointLight(0xff431b, 30, 10, -10.7, 1.71, -3.03, g);
    fx.pulseLight(fault, 29, 18, 6.86);
    pointLight(0x74c9ee, 19, 10, -10.77, 2.58, -0.54, g);
    for (const [lx, lz] of [
      [-5, -7],
      [5, 2],
    ]) {
      const hl = pointLight(0xffd9a0, 20, 12, lx, 2.4, lz, g);
      fx.pulseLight(hl, 20, 9, 9, lx * 2);
    }
    // emergency strobes
    for (const sx of [-6, 6]) {
      const lampMat = new THREE.MeshBasicMaterial({ color: 0xff2a1a });
      panelPart(0.3, 0.16, 0.16, lampMat, sx, 2.0, -AD / 2 + 0.55, g);
      fx.blink(lampMat, 0xff2a1a, 0x2a0808, 2.2, sx);
      const l = pointLight(0xff2a1a, 0, 8, sx, 2.0, -AD / 2 + 1, g);
      fx.pulseLight(l, 7, 7, 2.2, sx);
    }
    corpse(g, rng, -7.82, 2.08, true, -0.56);
    corpse(g, rng, -3.11, -3.38, false, 0.11);
    return { colliders, vents };
  },
};

const cargoHold = (ruptured: boolean): ZoneDef => ({
  get name() {
    return t(ruptured ? 'zone.05' : 'zone.04');
  },
  doorStyle: 'blast',
  floorTex: 'deck',
  wallTex: 'panel',
  floorTint: 0x777a80,
  wallTint: 0x6e7076,
  accent: ruptured ? 0xe43721 : 0xffb02a,
  lamp: ruptured ? 0xff634a : 0xffd06a,
  fog: 0x0a0908,
  fogDensity: 0.011,
  floorGloss: 0.5, // old scratched deck steel — worn, but it still reflects
  decorate(g, rng, fx) {
    const colliders: Collider[] = [];
    const vents: ZoneVent[] = [];
    // container stacks — the hold is CRAMPED: six big stacks…
    const cargo = ruptured
      ? [
          [-7.53, -5.67],
          [4.61, -10.65],
          [8.38, -3.86],
          [-4.76, 1.8],
          [5.15, 6.33],
          [-7.5, 9.85],
        ]
      : [
          [-6.55, -8.16],
          [7.39, -9.3],
          [3.14, -2.31],
          [-6.16, 4.41],
          [3.76, 8.14],
          [8.15, 0.85],
        ];
    const freight = group(g);
    freight.name = 'Freight';
    cargo.forEach(([x, z], i) =>
      container(
        g,
        rng,
        x,
        z,
        colliders,
        i === 0 || i === 5 || (i === 3 && !ruptured),
        freight,
        ruptured,
        i === 4 ? (ruptured ? 'CryoCrate' : 'LiftTruck') : undefined,
      ),
    );
    for (const [x, z] of cargo.slice(2, 5)) spill(g, x + 0.48, z + 1.66, 1.35, 6.2, 0.29, 0x1d1b19);
    if (ruptured) {
      // A broken gantry trapped the operator under the smoking carriage.
      fallenCrane(freight);
      barrier(colliders, -6.7, -10.7, 0, 8.27, 0.69);
      corpse(g, rng, -5.67, -9.42, false, 0.26);
      vents.push(
        { pos: new THREE.Vector3(-8.88, 1.42, -10.31), kind: 'smoke', rate: 5 },
        { pos: new THREE.Vector3(-3.06, 0.53, -10.41), kind: 'spark', rate: 6 },
      );
      fx.pulseLight(pointLight(0xff3f18, 19, 13, -8, 2, -9, g), 19, 15, 4);
    } else {
      corpse(g, rng, -3.89, -7.86, true);
      for (const [x, z, yaw, tipped] of [
        [-6.93, -6.59, 0.48, 0],
        [-6.34, -5.78, 0.41, 1],
        [-5.65, -6.26, 1.8, 0],
        [-4.7, -4.76, -0.8, 1],
      ]) {
        const can = prop(g, 'Canister', x, tipped ? 0.17 : 0, z, yaw);
        if (tipped) can.rotation.z = Math.PI / 2;
        reservations(g).push({ x, z, r: tipped ? 0.63 : 0.36 });
      }
    }
    // …and a dozen loose crates between them
    for (let i = 0; i < (ruptured ? 8 : 11); i++) {
      const x = rng.range(-9.5, 9.5),
        z = rng.range(-12.5, 9.5);
      if (!fits([...colliders, ...reservations(g)], x, z, 1.26) || (!ruptured && z < -9)) continue;
      const s = rng.range(0.55, 0.9);
      panelPart(
        s,
        s,
        s,
        texturedStd('panel', rng.pick([0x4a5238, 0x5c4a22, 0x37424e]), 0.7, 0.45, 0.6),
        x,
        s / 2,
        z,
        g,
        rng.range(0, 3),
      );
      if (rng.chance(0.35)) {
        panelPart(
          s * 0.7,
          s * 0.7,
          s * 0.7,
          texturedStd('panel', 0x5a3028, 0.7, 0.45, 0.6),
          x + 0.15,
          s + s * 0.35,
          z,
          g,
          rng.range(0, 3),
        );
      }
      colliders.push({ x, z, r: s * 0.75 });
    }

    // The port floodlight above the far row has lost most of its power.
    if (!ruptured) {
      intactCrane(g, freight, fx);
      for (const lx of [-4.5, 4.5]) {
        const housing = panelPart(0.4, 0.3, 0.4, std(0x33302a, 0.5, 0.7), lx, 4.44, craneZ + 0.28, g);
        housing.rotation.x = 0.5;
        pointLight(0xffddb4, lx < 0 ? 8 : 38, 12, lx, 4.28, craneZ + 0.36, g);
      }
    }
    instanceFittings(freight);

    // pallets and drums
    const drum = std(0x37424e, 0.6, 0.7);
    for (let i = 0; i < 5; i++) {
      const x = rng.range(-9, 9);
      const z = rng.range(-13, 8);
      if (!fits([...colliders, ...reservations(g)], x, z, 1.23) || (!ruptured && z < -9)) continue;
      panelPart(1.1, 0.12, 1.1, std(0x4a3c28, 0.85, 0.2), x, 0.06, z, g, rng.range(0, 1.5));
      columnPart(0.32, 0.32, 0.7, drum, x + 0.1, 0.47, z, g);
      colliders.push({ x, z, r: 0.7 });
    }
    const nearLamp = pointLight(0xffd06a, 10, 9, 0, 3.2, 6, g);
    fx.pulseLight(nearLamp, 10, 2, 0.5, 3);
    return { colliders, vents };
  },
});

const quarters: ZoneDef = {
  get name() {
    return t('zone.06');
  },
  doorStyle: 'crew',
  floorTex: 'tile',
  wallTex: 'panel',
  floorTint: 0x8a8478,
  wallTint: 0x767065,
  accent: 0xd8c8a0,
  lamp: 0xffe8be,
  fog: 0x0a0a08,
  fogDensity: 0.012,
  floorGloss: 0.78,
  decorate(g, rng, fx) {
    const colliders: Collider[] = [];
    const vents: ZoneVent[] = [];
    const frame = std(0x3c4046, 0.6, 0.65);
    const mattress = std(0x827963, 0.95, 0, grain.fabric);
    const bloodMattress = std(0x4a2020, 0.9, 0, grain.fabric);
    const bedding = group(g);
    // bunk rows in both halves — someone died in their sleep. several someones.
    const bunkSpots: [number, number][] = [
      [-8.65, -12.56],
      [-5.45, -12.48],
      [-8.23, -7.94],
      [7.93, -5.28],
      [-7.54, 5.5],
      [5.5, 6.5],
      [-4.5, 9.8],
      [7.8, 10.2],
    ];
    for (let i = 0; i < bunkSpots.length; i++) {
      const [x, z] = bunkSpots[i];
      const bunk = group(g, x, 0, z);
      bunk.rotation.y = [0.032, 0, -0.46, 1.42, -0.19, 0.25, 1.02, -0.58][i];
      bunkDetails(bedding, bunk, i, [rng.range(-0.16, 0.16), rng.range(-0.16, 0.16)]);
      for (const y of [0.5, 1.4]) {
        panelPart(2.4, 0.12, 1.1, frame, 0, y, 0, bunk);
        panelPart(2.2, 0.13, 0.95, i === 1 && y < 1 ? bloodMattress : mattress, 0, y + 0.125, 0, bunk);
        if (y > 1) {
          if (i === 1 || i === 7)
            salvage(bunk, 'KitBag', i === 1 ? 0.41 : 0.19, y + 0.19, 0, i === 1 ? -0.31 : 0.16);
          else salvage(bunk, 'Quilt', 0.06 + 0.03 * Math.cos(i), y + 0.19, 0);
        } else if (i % 3 !== 1)
          panelPart(
            0.88,
            0.054,
            0.902,
            std(i % 2 ? 0x45535d : 0x5e493a, 0.87, 0, grain.fabric),
            0.48 + 0.134 * Math.cos(i),
            y + 0.217,
            0,
            bunk,
            0.045 * Math.sin(i + 3),
          );
      }
      for (const px of [-1.12, 1.12])
        for (const pz of [-0.47, 0.47]) panelPart(0.09, 1.69, 0.09, frame, px, 0.845, pz, bunk);
      if (i === 1 || i === 4 || i === 7) salvage(bunk, 'BunkLamp', -1.12, 1.69, -0.47, 0.3);
      for (let j = 1; j <= 4; j++) rod(bunk, frame, 0.025, [0.61, 0.3 * j, -0.514], [1.13, 0.3 * j, -0.514]);
      rod(bunk, frame, 0.031, [0.61, 0, -0.514], [0.61, 1.56, -0.514]);
      barrier(colliders, x, z, bunk.rotation.y, 2.5, 0.67);
    }
    batchCrew(bedding);
    // ---- the locker room: a walled-off corner of its own ----
    const partition = texturedStd('panel', 0x6a6458, 0.7, 0.5, 2.4, 1);
    panelPart(0.25, 2.2, 2.08, partition, 4.8, 1.1, -13.57, g);
    panelPart(0.25, 2.2, 1.17, partition, 4.8, 1.1, -9.63, g);
    panelPart(6.9, 2.2, 0.25, partition, 8.35, 1.1, -9.1, g); // room's south wall
    for (const c of [
      { x: 4.8, z: -13.96 },
      { x: 4.8, z: -13.07 },
      { x: 4.8, z: -9.74 },
      { x: 4.8, z: -9.25 },
      { x: 5.6, z: -9.1 },
      { x: 7.0, z: -9.1 },
      { x: 8.4, z: -9.1 },
      { x: 9.8, z: -9.1 },
      { x: 11.2, z: -9.1 },
    ])
      colliders.push({ ...c, r: 0.55 });
    const lockerM = std(0x4a545e, 0.55, 0.7);
    for (let i = 0; i < 5; i++) {
      const x = 6.2 + i * 1.05;
      if (x > 10.8) break;
      panelPart(0.95, 2.0, 0.55, lockerM, x, 1.0, -13.2, g);
      panelPart(0.08, 0.3, 0.04, std(0x9a9a9a, 0.4, 0.9), x + 0.3, 1.1, -12.9, g);
      colliders.push({ x, z: -13.2, r: 0.49 });
    }
    for (let i = 0; i < 3; i++) {
      panelPart(0.55, 2, 0.95, lockerM, 11.38, 1, -12.6 + i * 1.05, g);
      colliders.push({ x: 11.38, z: -12.6 + i * 1.05, r: 0.49 });
    }
    // one locker door blown open on the floor, its owner's light still on
    panelPart(0.9, 0.06, 1.9, lockerM, 7.5, 0.03, -11.2, g, 0.5);
    const lockerGlow = pointLight(0xffe8be, 12, 7, 8, 2.0, -11.2, g);
    fx.pulseLight(lockerGlow, 12, 2, 0.4, 5);

    // overturned tables — cover in the middle stretch
    for (const [tx, tz, angle] of [
      [-3.62, -3.66, 1.21],
      [-2.31, 1.86, 0.46],
    ]) {
      const toppled = group(g, tx, 0.55, tz);
      toppled.rotation.set(Math.PI / 2, angle, 0, 'YXZ');
      panelPart(2, 0.12, 1.1, std(0x876038, 0.52, 0, grain.timber), 0, 0, 0, toppled);
      for (const x of [-0.88, 0.88])
        for (const z of [-0.446, 0.446]) rod(toppled, frame, 0.056, [x, 0, z], [x, -0.68, z]);
      barrier(colliders, tx, tz, angle, 2.12, 0.66);
    }
    corpse(g, rng, -5.59, -10.61, false, -0.23);
    corpse(g, rng, 9.44, -11.01, false, 0.41);
    corpse(g, rng, -6.33, 7.77, false, -0.28);
    for (let i = 0; i < 12; i++) {
      const x = i < 5 ? -3.12 + i * 0.274 : -2.39 + (i - 4) * 0.502,
        z = i < 5 ? -3.34 + Math.sin(i * 3.86) * 0.362 : -2.91 + Math.sin(i * 2.83) * 1.13;
      panelPart(0.2, 0.009, 0.28, std(0xc6bca2, 0.97, 0), x, 0.0045, z, g, rng.next() * 3);
    }

    // people LIVED here — the deck lighting still runs warm and steady
    for (const [wx, wz] of [
      [-4, -6],
      [4, -1],
      [0, 7],
    ] as [number, number][]) {
      const power = wx < 0 ? 3 : 13;
      const ceil = pointLight(0xffeed0, power, 11, wx, 2.55, wz, g);
      fx.pulseLight(ceil, power, 1.5, 0.3, wx);
    }
    // mess tables the crew ate at — books, cups, a terminal still logged in
    const woodM = std(0x876038, 0.52, 0, grain.timber);
    for (const [tx2, tz2] of [
      [-1.5, -8.5],
      [3, 1.5],
    ] as [number, number][]) {
      panelPart(1.9, 0.1, 1.1, woodM, tx2, 0.72, tz2, g);
      for (const lx of [-0.8, 0.8]) panelPart(0.1, 0.72, 0.9, woodM, tx2 + lx, 0.36, tz2, g);
      colliders.push({ x: tx2, z: tz2, r: 1.05 });
      chair(g, tx2 - 0.6, tz2 + 1.0, 0.3);
      chair(g, tx2 + 0.7, tz2 - 1.0, Math.PI - 0.2);
      for (let i = 0; i < 3; i++) {
        panelPart(
          0.22,
          0.05,
          0.16,
          std(rng.pick([0x6a3a2a, 0x2a4a5a, 0x5a5a2a]), 0.9, 0.05),
          tx2 - 0.66 + i * 0.43,
          0.8,
          tz2 - 0.32,
          g,
          rng.next() * 0.62,
        );
      }
      prop(g, 'Cup', tx2 - 0.51, 0.77, tz2 + 0.13);
    }
    laptop(g, fx, -1.2, 0.77, -8.3, 0.4, 0x3c8a5a);
    laptop(g, fx, 3.3, 0.77, 1.7, Math.PI - 0.3, 0x3c6a9a);

    // the vending machine hums on, faithful to the end
    panelPart(0.95, 1.9, 0.75, std(0x7a2a28, 0.45, 0.6), -11.3, 0.95, 2, g);
    const vendM = new THREE.MeshBasicMaterial({ color: 0xaad4ff });
    panelPart(0.06, 1.1, 0.5, vendM, -10.82, 1.15, 2, g);
    fx.blink(vendM, 0xaad4ff, 0x3a5a70, 0.7, 4);
    const vendL = pointLight(0xaad4ff, 9, 6, -10.6, 1.2, 2, g);
    fx.pulseLight(vendL, 9, 2, 0.7, 1);
    colliders.push({ x: -11.3, z: 2, r: 0.85 });
    return { colliders, vents };
  },
};

const messHall: ZoneDef = {
  get name() {
    return t('zone.07');
  },
  doorStyle: 'crew',
  floorTex: 'tile',
  wallTex: 'panel',
  floorTint: 0x848078,
  wallTint: 0x707068,
  accent: 0xc8d8b0,
  lamp: 0xe8ffd0,
  fog: 0x090a08,
  fogDensity: 0.012,
  floorGloss: 0.35, // waxed galley tile — it was mopped every shift
  decorate(g, rng, fx) {
    const colliders: Collider[] = [];
    const vents: ZoneVent[] = [];
    const floorCups: FloorCup[] = [];
    const table = std(0x78573d, 0.45, 0, grain.timber);
    const bench = std(0x813926, 0.58, 0, grain.polymer);
    const settings = group(g);
    // Keep the two halves independently cullable in portrait. Only rigid
    // tableware and frames share draws. Floor cups are live breakables.
    const north = group(g),
      south = group(g);
    const tray = std(0x677078, 0.48, 0.5);
    // four long mess tables — cover spines in both halves of the hall
    // The aft table tore loose and took the starboard bench with it.
    for (const [x, z, yaw, length, broken] of [
      [-5.22, -7.7, 0.06, 6.12, 0],
      [5.49, -6.41, -0.09, 5.69, 0],
      [-5.66, 4.2, -0.18, 5.84, 0],
      [5.36, 3.8, 0.65, 5.26, 1],
    ]) {
      const hall = group(g, x, 0, z);
      hall.rotation.y = yaw;
      tableside(settings, hall, length, !!broken);
      const furniture = group(z < 0 ? north : south, x, 0, z);
      furniture.rotation.y = yaw;
      const frame = group(furniture, 0, broken ? 0.5 : 0.72, 0);
      if (broken) frame.rotation.x = Math.PI / 2;
      panel(frame, table, 0, broken ? 0 : -0.003, 0, length, broken ? 0.126 : 0.116, 1);
      for (const end of [-1, 0, 1]) {
        const u = (length / 2 - 0.34) * end;
        panel(frame, bench, u, -0.3905, 0, 0.13, 0.659, 0.87);
      }
      for (const s of [-1, 1]) {
        if (broken && s === -1) continue;
        const seat = group(furniture, 0, 0.42, s * (broken ? 1.52 : 1.04));
        if (broken) seat.rotation.y = -0.19;
        panel(seat, bench, 0, 0, 0, length, 0.1, 0.414);
        for (const t of [-1, 0, 1])
          panel(seat, table, t * (length / 2 - 0.42), -0.23, 0, 0.173, 0.38, 0.31);
      }
      barrier(colliders, x, z, yaw, length, broken ? 0.77 : 1.22);
      if (broken) {
        barrier(colliders, x + 1.52 * Math.sin(yaw), z + 1.52 * Math.cos(yaw), yaw - 0.19, length, 0.32);
        for (let i = 0; i < 8; i++) {
          // Cache only the spill layout. Each visit gets fresh, breakable cups.
          const u = i * 0.476 - 1.6;
          const v = -1.24 - rng.range(0, 1.35);
          const cx = x + u * Math.cos(yaw) + v * Math.sin(yaw);
          const cz = z + v * Math.cos(yaw) - u * Math.sin(yaw);
          floorCups.push({ x: cx, z: cz, yaw: yaw + i * 0.94 });
        }
        spill(hall, -0.12, -1.38, 4, 1.2, 0.25, 0x70472e);
        spill(hall, -0.72, 0.54, 4.77, 0.57, -0.39, 0x261d1a);
        continue;
      }
      for (let i = -2; i <= 2; i++) {
        const side = i % 2 ? 0.24 : -0.24;
        if (!rng.chance(0.84)) continue;
        if (i === 1 || i === -2) {
          const angle = rng.range(-0.06, 0.06);
          panel(furniture, tray, i, 0.8, side, 0.78, 0.034, 0.46).rotation.y = angle;
          salvage(hall, 'Supper', i - 0.144, 0.817, side, angle).scale.setScalar(0.94);
          continue;
        }
        panel(furniture, tray, i, 0.7995, side, 0.42, 0.033, 0.32).rotation.y = rng.range(-0.21, 0.21);
        columnPart(0.117, 0.139, 0.043, std(0xc3b691, 0.42, 0.3), i, 0.8375, side, furniture);
        prop(furniture, 'Cup', i + 0.355, 0.783, side);
      }
    }
    // serving counter — shifted west so the exit lane stays wide open
    serving(settings);
    batchCrew(settings);
    panelPart(6.4, 1.0, 1.08, texturedStd('panel', 0x6a6e76, 0.5, 0.75, 2.2, 1), -6.8, 0.5, -13.7, g);
    for (let x2 = -9.6; x2 <= -4.2; x2 += 1.35) colliders.push({ x: x2, z: -13.7, r: 0.75 });
    for (let i = 0; i < 3; i++) {
      salvage(g, 'TeaUrn', -9 + i * 2, 1, -13.86);
    }
    // counter clutter + its own service light
    for (const x of [-9.61, -9, -7.61, -7, -5.64, -5]) prop(north, 'Cup', x, 1, -13.425, rng.next());
    // The thin panels are the actual table tops, so keep their cast shadows.
    instanceFittings(north, true);
    instanceFittings(south, true);
    vents.push({ pos: new THREE.Vector3(-7, 1.9, -13.81), kind: 'steam', rate: 4 });
    const counterL = pointLight(0xffe9bd, 9, 8, -6.8, 2.88, -11.88, g);
    fx.pulseLight(counterL, 9, 1, 0.35, 7);

    // A failing pendant over the mess contrasts with the service counter.
    const mkLamp = (lx: number, lz: number, phase: number) => {
      const lampArm = new THREE.Group();
      lampArm.position.set(lx, 2.6, lz);
      g.add(lampArm);
      const side = Math.sign(lx);
      rod(g, bench, 0.059, [side * 12, 2.38, lz], [lx, 2.6, lz]);
      columnPart(0.02, 0.02, 0.9, std(0x1c1c20, 0.6, 0.6), 0, -0.45, 0, lampArm);
      const shade = columnPart(0.3, 0.42, 0.22, std(0x33363c, 0.5, 0.7), 0, -0.95, 0, lampArm);
      const power = phase === 1 ? 4 : 7;
      const bulb = new THREE.MeshBasicMaterial({ color: phase === 1 ? 0x735135 : 0xe8ffd0 });
      panelPart(0.12, 0.08, 0.12, bulb, 0, -1.02, 0, lampArm);
      shade.castShadow = false;
      const hl = pointLight(0xe8ffd0, power, 9, 0, -1.1, 0, lampArm);
      fx.sway(lampArm, 0.12, 0.5 + phase * 0.11);
      fx.pulseLight(hl, power, 3, 6 + phase);
    };
    mkLamp(-5.22, -7.7, 0);
    mkLamp(5.49, -6.41, 1);
    mkLamp(-5.66, 4.2, 2);
    corpse(g, rng, -5.16, -5.46, false, 0.19);
    corpse(g, rng, 7.44, 6.85, false, -0.49);
    corpse(g, rng, 3.24, 8.48, false, 1.42);
    return { colliders, vents, floorCups };
  },
};

const hydroponics: ZoneDef = {
  get name() {
    return t('zone.08');
  },
  doorStyle: 'crew',
  floorTex: 'tile',
  wallTex: 'panel',
  floorTint: 0x6f7a6c,
  wallTint: 0x5e6a5c,
  accent: 0x62bda5,
  lamp: 0xfff5cc,
  fog: 0x060a05,
  fogDensity: 0.014,
  floorGloss: 0.42, // condensation-slick tile
  fogSheets: 1.8, // the misters never stopped
  decorate(g, rng, fx) {
    const colliders: Collider[] = [];
    const vents: ZoneVent[] = [];
    const garden = orangery(g, fx, colliders, vents);
    // culture vats — something still grows in there
    for (const [vx, vz] of [
      [0, -4.5],
      [-5, 4.35],
    ]) {
      columnPart(0.75, 0.85, 0.5, std(0x3c4640, 0.55, 0.7), vx, 0.25, vz, g, 16);
      const tank = columnPart(0.65, 0.65, 1.5, garden.vatGlass, vx, 1.25, vz, g, 16);
      if (vz < 0) salvage(g, 'Heliotrope', vx, 2.033, vz, 0.32);
      const height = vz > 0 ? 0.19 : rng.range(0.79, 1.29);
      garden.fill(tank, height);
      if (vz > 0) {
        spill(g, vx + 0.98, vz + 0.37, 5.42, 2.49, -0.27, 0x638d35);
        for (let i = 0; i < 5; i++) {
          const x = vx + 1.27 + i * 0.612;
          const z = vz + rng.range(0.1, 0.83);
          const r = 0.31;
          if (!fits([...reservations(g), ...colliders, { x: vx, z: vz, r: 1.05 }], x, z, r)) continue;
          const leaf = salvage(g, 'Orchid', x, 0.036, z, i);
          leaf.scale.set(0.55, 0.21 + i * 0.043, 0.53);
          reservations(g).push({ x, z, r });
        }
        vents.push({ pos: new THREE.Vector3(vx + 0.47, 0.53, vz + 0.11), kind: 'steam', rate: 7 });
      }
      const gl = pointLight(0x7fbb62, 11, 7, vx, 1.3, vz, g);
      fx.pulseLight(gl, 11, 3, 0.8, vx);
      colliders.push({ x: vx, z: vz, r: 1.05 });
      if (rng.chance(0.5)) vents.push({ pos: new THREE.Vector3(vx, 2.1, vz), kind: 'steam', rate: 2 });
    }
    // planter troughs, overgrown with the wrong kind of growth
    for (const [x, tz, len, angle] of [
      [-3.55, -1.56, 7.8, 0.016],
      [4.13, 0.5, 5.65, -0.22],
      [-4.8, 8.56, 6.31, -0.23],
      [3.95, 9.76, 4.39, 0.21],
    ]) {
      garden.bed(x, tz, len, angle);
      const tray = group(g, x, 0, tz);
      tray.rotation.y = angle;
      const frame = std(0x49584e, 0.51, 0.72);
      panelPart(len, 0.49, 1.14, frame, 0, 0.245, 0, tray);
      panelPart(len - 0.12, 0.06, 0.826, std(0x382417, 0.94, 0.06), 0, 0.511, 0, tray);
      const count = Math.floor(len / 0.91);
      for (let i = 0; i < count; i++) {
        const u = ((i + 0.5) * len) / count - len / 2;
        const pot = columnPart(0.298, 0.219, 0.246, frame, u, 0.656, 0, tray);
        if ((tz > 8 && i === (x < 0 ? 1 : 2)) || (x > 0 && tz < 1 && i === 4)) {
          pot.rotateZ(x < 0 ? 0.64 : -0.53);
          pot.position.y += 0.083;
          spill(tray, u, 0.8, 1.78, 1.55, -0.41, 0x583524);
          continue;
        }
        const plant = salvage(tray, 'Orchid', u, 0.768, rng.range(-0.07, 0.07), rng.next() * 6.28);
        const size = rng.range(0.59, 0.972);
        plant.scale.set(size, rng.range(0.46, 1.52), size);
        if ((i === 3 && x < 0) || (i === 2 && tz < 1)) {
          plant.scale.y *= 0.49;
          plant.traverse((o) => {
            if (o instanceof THREE.Mesh) o.material = std(0x887044, 0.83, 0.07);
          });
        }
      }
      barrier(colliders, x, tz, angle, len, 0.667);
      for (const s of [-1, 1])
        rod(tray, frame, 0.056, [s * (len / 2 - 0.046), 0.42, -0.39], [s * (len / 2 - 0.046), 2.02, -0.39]);
      rod(tray, frame, 0.071, [-len / 2, 2, -0.39], [len / 2, 2, -0.39]);
      for (let i = 0; i < 3; i++)
        panelPart(len * 0.22, 0.035, 0.092, light(0xadffad, 1.94), (i - 1) * len * 0.27, 1.92, -0.39, tray);
    }
    garden.build();
    // Keep a continuous outer aisle behind the lab benches on both sides.
    const bench2 = std(0x4a525a, 0.45, 0.75);
    for (const side of [-1, 1]) {
      for (const bz of [-6, 2.5]) {
        const bx2 = side * (AW / 2 - 2.7);
        panelPart(1.1, 0.8, 2.6, bench2, bx2, 0.4, bz, g);
        barrier(colliders, bx2, bz, Math.PI / 2, 2.6, 0.61);
        // science clutter: vials, cans, a logbook, a terminal still sampling
        for (let i = 0; i < 4; i++) {
          const vz = bz - 1.04 + i * 0.289;
          if (rng.chance(0.5)) {
            const vialM = new THREE.MeshBasicMaterial({ color: rng.pick([0x62bda5, 0x4a9adc, 0xdcb04a]) });
            columnPart(
              0.045,
              0.045,
              rng.range(0.12, 0.22),
              vialM,
              bx2 + rng.range(-0.3, 0.3),
              0.88,
              vz,
              g,
              8,
            ).castShadow = false;
          } else {
            columnPart(0.07, 0.07, 0.16, std(0x8a8d94, 0.4, 0.8), bx2 + rng.range(-0.3, 0.3), 0.88, vz, g, 8);
          }
        }
        panelPart(0.34, 0.051, 0.26, std(0x5a4a32, 0.85, 0.1), bx2, 0.83, bz + 0.292, g, 0.23);
        laptop(g, fx, bx2, 0.8, bz + 0.87, side > 0 ? -Math.PI / 2 : Math.PI / 2, 0x3c8a5a);
      }
    }
    return { colliders, vents };
  },
};

const machinery = (deep: boolean): ZoneDef => ({
  get name() {
    return t(deep ? 'zone.10' : 'zone.09');
  },
  doorStyle: 'bulkhead',
  floorTex: 'deck',
  wallTex: 'panel',
  floorTint: 0x585550, // grittier: soot-dark working deck
  wallTint: 0x4c4a44,
  accent: deep ? 0xff9f21 : 0xffbf42,
  lamp: deep ? 0xffad48 : 0xffce65,
  fog: 0x0a0806,
  fogDensity: 0.013,
  decorate(g, rng, fx) {
    const colliders: Collider[] = [];
    const vents: ZoneVent[] = [];
    const block = texturedStd('deck', 0x565a62, 0.55, 0.75, 0.9);
    const steel = std(0x55595f, 0.35, 0.9);
    // piston engines — banks in both halves, hammering
    const bankRows: [number[], number][] = deep
      ? [
          [[-7.43, 4.76], -10.18],
          [[-5.83], -1.35],
          [[7.43], 2.96],
          [[-3.61], 7.18],
        ]
      : pistonBanks;
    const fittings = group(g);
    for (const [xs, bz] of bankRows) {
      for (const ex of xs) {
        const jam = deep && bz > 6;
        const bank = group(g, ex, 0, bz);
        panelPart(2.6, 1.13, 1.6, block, 0, 0.565, 0, bank);
        salvage(bank, 'Manometer', 0, 0.36, 0.89);
        if (!deep) bypass(fittings, ex, bz);
        for (const side of [-1, 1]) {
          for (let louver = 0; louver < 5; louver++)
            panel(fittings, 0x282f38, ex + side * 0.81, 0.39 + 0.102 * louver, bz + 0.83, 0.59, 0.051, 0.06);
          panel(fittings, jam ? 0x9c3e24 : 0xc98e39, ex + side * 1.19, 0.56, bz + 0.812, 0.063, 0.83, 0.04);
        }
        for (let p = 0; p < 3; p++) {
          const x = (p - 1) * 0.823;
          salvage(bank, 'Sleeve', x, p === 1 ? 1.118 : 1.13, 0);
          const piston = salvage(bank, 'Plunger', x, 1.145, 0);
          if (jam) piston.rotation.z = (1 - p) * 0.08;
          else fx.piston(piston, 0.208, 4.9, (p * Math.PI) / 3 + ex + bz);
        }
        if (jam) {
          vents.push(
            { pos: new THREE.Vector3(ex + 0.26, 1.44, bz + 0.41), kind: 'spark', rate: 6 },
            { pos: new THREE.Vector3(ex - 0.48, 1.32, bz), kind: 'smoke', rate: 6 },
          );
          fx.pulseLight(pointLight(0xff431b, 12, 10, ex, 2.13, bz, g), 12, 11, 7);
        }
        spill(g, ex + 0.67, bz + 0.56, 4.36, 2.93, ex, 0x11151c);
        barrier(colliders, ex, bz, 0, 2.78, 0.91);
        const inlet = (bz < -5 && ex > 0) || bz > 6 ? -1 : 1;
        vents.push({
          pos: new THREE.Vector3(ex + inlet * 1.1, 1.2, bz + (ex > 0 ? -0.29 : 0.24)),
          kind: 'steam',
          rate: jam ? 0.74 : bz < -5 ? (ex > 0 ? 4.65 : 1.55) : ex > 0 ? 2.45 : 3.74,
        });
      }
    }
    instanceFittings(fittings);
    // flywheel housing between the banks
    const fwx = deep ? 1.75 : rng.range(-2.51, 0.94);
    if (!deep) engineReturns(g, fwx);
    const housing = group(g, fwx, 0, -3);
    housing.rotation.y = deep ? -1.07 : -0.49;
    panelPart(0.6, 1.9, 1.9, block, 0, 0.95, 0, housing);
    for (const z of [-0.69, 0.69]) {
      panelPart(1.34, 0.168, 0.27, steel, 0, 0.085, z, housing);
      rod(housing, 0x756047, 0.068, [-0.62, 0.175, z], [-0.272, 0.796, z]);
      for (const x of [-0.543, 0.543]) columnPart(0.059, 0.068, 0.071, steel, x, 0.201, z, housing);
    }
    if (deep) {
      // The grate is flush with the walking plane. The vanes turn below
      // it on bearings, through the matching openings in the floor shader.
      for (const x of [-3.82, 3.82, 0]) {
        const z = x === 0 ? -7.3 : 2.78;
        salvage(g, 'DuctGrille', x, 0, z);
        const fan = salvage(g, 'DuctRotor', x, 0, z);
        fx.spin(fan, 'y', x > 0 ? -0.67 : x < 0 ? 2.18 : -1.32);
        reservations(g).push({ x, z, r: 2.03 });
      }
      // The vanes occupy r <= .79. The fixed shroud's bore starts at .835.
      const bearing = group(housing, 0.463, 0.99, 0);
      bearing.rotation.z = -Math.PI / 2;
      columnPart(0.932, 0.932, 0.017, steel, 0, -0.1545, 0, bearing);
      columnPart(0.148, 0.148, 0.042, steel, 0, -0.142, 0, bearing);
      salvage(bearing, 'Shroud', 0, 0, 0);
      const rotor = salvage(bearing, 'Impeller', 0, 0, 0);
      fx.spin(rotor, 'y', 0.38);
    } else {
      const wheel = columnPart(0.85, 0.85, 0.2, steel, 0.42, 0.95, 0, housing, 18);
      wheel.rotation.z = Math.PI / 2;
      for (let i = 0; i < 7; i++) {
        const a = (i * Math.PI * 2) / 7;
        rod(wheel, 0xd78e33, 0.058, [0, -0.116, 0], [0.716 * Math.cos(a), -0.116, 0.716 * Math.sin(a)]);
      }
      columnPart(0.171, 0.158, 0.22, steel, 0, -0.112, 0, wheel);
      fx.spin(wheel, 'y', 2.2);
      fx.spin(salvage(housing, 'Governor', 0, 1.9, 0), 'y', -3.3);
    }
    colliders.push({ x: fwx, z: -3, r: 1.25 });
    // overhead duct hugging the north wall — visible, never occluding
    panelPart(AW - 5, 0.5, 1.1, std(0x2e3138, 0.65, 0.75), 0, 3.6, -AD / 2 + 1.2, g);
    columnPart(0.14, 0.14, 1.6, std(0x2e3138, 0.65, 0.75), deep ? -5.1 : 5.1, 2.8, -13.8, g);
    // heat shimmer lamps
    for (const [lx, lz] of [
      [-9, -7],
      [9, -7],
      [-9, 8],
      [9, 8],
    ]) {
      const power = deep ? (lx > 0 ? 2 : 16) : 12;
      const l = pointLight(deep ? 0xff3419 : 0xffa253, power, 9, lx, 1.8, lz, g);
      fx.pulseLight(l, power, power * 0.43, 5, lx + lz);
    }
    // pipe runs clinging to both side walls, three tiers high
    const pipeM = std(0x4e4a42, 0.55, 0.8);
    for (const side of [-1, 1]) {
      const px2 = side * (AW / 2 - 0.55);
      for (const [py, pr] of [
        [0.8, 0.16],
        [1.5, 0.24],
        [2.2, 0.12],
      ] as [number, number][]) {
        const run = columnPart(pr, pr, AD - 3, pipeM, px2, py, 0, g, 10);
        run.rotation.x = Math.PI / 2;
      }
      for (let i = 0; i < 4; i++) {
        const jz = -11 + i * 6.5;
        columnPart(0.1, 0.1, 1.6, pipeM, px2, 1.5, jz, g, 8);
        if (rng.chance(0.5))
          vents.push({ pos: new THREE.Vector3(px2 - side * 0.4, 1.6, jz), kind: 'steam', rate: 2 });
      }
    }
    // wall control panels, still cycling their dead routines
    for (const [px3, pz3] of [
      [-11.04, -6],
      [11.04, 3],
    ]) {
      panelPart(0.25, 1.1, 1.5, std(0x333842, 0.5, 0.7), px3, 1.3, pz3, g);
      const pm = new THREE.MeshBasicMaterial({ color: 0xffa04a });
      panelPart(0.06, 0.5, 0.9, pm, px3 + (px3 < 0 ? 0.14 : -0.14), 1.4, pz3, g);
      fx.blink(pm, 0xffa04a, 0x2a1808, rng.range(0.5, 2), px3);
    }
    // the tech's stand, terminal still logged into the dying engine
    const deskX = deep ? -4.87 : 3.5,
      deskZ = deep ? -7.16 : -6.5;
    panelPart(0.9, 0.75, 0.6, std(0x3c4046, 0.6, 0.6), deskX, 0.375, deskZ, g, deep ? 0.26 : 0);
    laptop(g, fx, deskX, 0.75, deskZ, deep ? 0.26 : Math.PI, 0x9a6a2c);
    colliders.push({ x: deskX, z: deskZ, r: 0.7 });
    if (deep) corpse(g, rng, -6.03, -6.21, true, 1.28);
    else corpse(g, rng, 4.5, -5.39, false, -0.61);
    return { colliders, vents, belts: machineryBelts(deep) };
  },
});

const coolantDucts: ZoneDef = {
  get name() {
    return t('zone.11');
  },
  doorStyle: 'containment',
  floorTex: 'deck',
  wallTex: 'panel',
  floorTint: 0x687078,
  wallTint: 0x5c646e,
  accent: 0x5a9fe8,
  lamp: 0x8ec4ff,
  fog: 0x05070c,
  fogDensity: 0.014,
  decorate(g, rng, fx) {
    const colliders: Collider[] = [];
    const vents: ZoneVent[] = [];
    const pipeMat = chilledPipe();
    const belts: Belt[] = [];
    const posts: Collider[] = [];
    // floor trunk lines you have to move around
    for (const pz of [-8.5, -1, 7]) {
      const gap = (pz < -3 ? -3.93 : pz > 0 ? -1.67 : 3.88) + rng.range(-0.47, 0.47);
      const stripMat = new THREE.MeshBasicMaterial({ color: 0x6ab8ff });
      fx.blink(stripMat, 0x6ab8ff, 0x2a4a6a, 0.5, pz);
      for (const seg of [
        [-12, gap - 1.6],
        [gap + 1.6, 12],
      ]) {
        const cx = (seg[0] + seg[1]) / 2;
        const len = seg[1] - seg[0];
        if (len < 1) continue;
        const p = columnPart(0.45, 0.45, len, pipeMat, cx, 0.45, pz, g, 14);
        p.rotation.z = Math.PI / 2;
        // frost glow strip riding this segment only
        panelPart(len - 0.3, 0.05, 0.08, stripMat, cx, 0.922, pz, g);
        barrier(colliders, cx, pz, 0, len, 0.56);
        const clamps = Math.max(2, Math.ceil(len / 2.5));
        // Grow frost between the two adjacent bands, never through a clamp.
        const spacing = (len - 0.56) / (clamps - 1);
        const drip = seg[0] === -12 ? seg[1] - 0.28 - spacing * 0.5 : seg[0] + 0.28 + spacing * 0.5;
        salvage(g, 'Rime', drip, 0.56, pz + 0.45);
        for (let j = 0; j < clamps; j++) {
          const x = seg[0] + 0.28 + ((len - 0.56) * j) / (clamps - 1);
          const collar = columnPart(0.516, 0.516, 0.17, std(0x8c979d, 0.31, 0.89), x, 0.5, pz, g);
          collar.rotation.z = Math.PI / 2 + (pz === -1 && j === 0 && cx > 0 ? 0.104 : 0);
          if (j === 0 || j === clamps - 1) {
            const lip = columnPart(
              0.474,
              0.474,
              0.067,
              std(0x986842, 0.39, 0.69),
              x + (j === 0 ? 0.139 : -0.139),
              0.484,
              pz,
              g,
            );
            lip.rotation.z = collar.rotation.z;
          }
          panelPart(0.34, 0.204, 1.11, pipeMat, x, 0.102, pz, g);
        }
        const end = seg[0] === -12 ? seg[1] - 0.34 : seg[0] + 0.34;
        if (pz < 0 === (seg[0] === -12)) {
          const valve = new THREE.Mesh(raceGeo(0.255, 0.043), std(0xc6492b));
          valve.position.set(end, 1.261, pz);
          valve.rotation.x = -Math.PI / 2;
          g.add(valve);
          columnPart(0.066, 0.065, 0.37, pipeMat, end, 1.079, pz, g);
          for (let i = 0; i < 3; i++)
            panelPart(0.498, 0.042, 0.053, std(0xc6492b), end, 1.262, pz, g, i * 1.047);
        } else {
          vents.push({ pos: new THREE.Vector3(end, 0.871, pz + 0.142), kind: 'steam', rate: 7 });
          spill(
            g,
            end,
            pz + (pz < -3 ? 0.56 : 1.04),
            pz > 0 ? 2.16 : 3.19,
            pz < -3 ? 2.82 : 4.29,
            pz * 0.17,
            0x5686a3,
          );
        }
      }
      reservations(g).push({ x: gap, z: pz, r: 1.78 });
      // Enter from the south. The first two crossings expose opposite
      // flanks, leaving the full width of both express belts walkable.
      if (pz > -8.5) {
        posts.unshift({ x: pz > 0 ? 6 : -6, z: pz - 2, r: 1.12 });
      }
      // Feed each crossing from the side wall into the actual pipe gap.
      // Both openings shift between the two cached cooling layouts.
      if (pz < 0) {
        const z = pz < -3 ? -4.76 : 3.04;
        belts.push(
          new Belt(
            'express',
            [
              [pz < -3 ? 10.83 : -10.83, z],
              [gap, z],
            ],
            9.6,
          ),
        );
      }
    }
    // wall pipe tiers — the loop wraps the whole chamber
    for (const side of [-1, 1]) {
      const px2 = side * (AW / 2 - 0.55);
      for (const [py, pr] of [
        [1.0, 0.2],
        [1.8, 0.3],
      ] as [number, number][]) {
        const run = columnPart(pr, pr, AD - 3, pipeMat, px2, py, 0, g, 10);
        run.rotation.x = Math.PI / 2;
      }
    }
    // vertical manifolds — never in front of the exit hatch
    for (const [mx, mz] of [
      [-8.8, -13.79],
      [-6.92, -13.79],
      [6.9, -13.79],
      [8.35, 13.61],
      [-5.68, 13.54],
    ]) {
      colliders.push({ x: mx, z: mz, r: 0.51 });
      columnPart(0.35, 0.35, 1.94, pipeMat, mx, 0.97, mz, g, 12);
      salvage(g, 'Chiller', mx, 1.94, mz, mx);
      vents.push({ pos: new THREE.Vector3(mx, 1.9, mz + (mz < 0 ? 0.4 : -0.4)), kind: 'steam', rate: 5 });
    }
    // bright, cold, even — the one part of the ship still doing its job
    for (const lz of [-11, -3, 5, 12]) {
      const cl = pointLight(0x8ec8ff, 20, 14, 0, 2.6, lz, g);
      fx.pulseLight(cl, 20, 2, 0.5, lz);
    }
    return { colliders, vents, belts, posts };
  },
};

const reactor: ZoneDef = {
  get name() {
    return t('zone.12');
  },
  doorStyle: 'containment',
  floorTex: 'deck',
  wallTex: 'panel',
  floorTint: 0x565a52,
  wallTint: 0x4c524a,
  accent: 0x68dbc6,
  lamp: 0x9de8d4,
  fog: 0x050a04,
  fogDensity: 0.013,
  decorate(g, rng, fx) {
    const colliders: Collider[] = [];
    const vents: ZoneVent[] = [];
    // THE CORE — a pillar of sick light deep in the chamber, revealed on approach
    const cx = 0;
    const cz = -7;
    columnPart(1.5, 1.7, 0.5, std(0x3a4038, 0.5, 0.8), cx, 0.25, cz, g, 20);
    salvage(g, 'Condenser', cx, 0, cz);
    const coreMat = instrument(0x74f4da, 'core');
    const core = columnPart(0.55, 0.55, 3.4, coreMat, cx, 2.2, cz, g, 16);
    core.castShadow = false;

    const cage = std(0x445458, 0.45, 0.76);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      panelPart(0.18, 3.6, 0.18, cage, cx + Math.cos(a) * 1.15, 2.1, cz + Math.sin(a) * 1.15, g);
    }
    for (const ry of [1.1, 2.2, 3.3]) {
      const ring = new THREE.Mesh(raceGeo(1.18, 0.07), cage);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(cx, ry, cz);
      ring.castShadow = true;
      g.add(ring);
    }
    // Corroded copper cage and a cold spill across the deck.
    containment(g);
    const coreLight = pointLight(0x68dbc6, 77, 18, cx, 2.4, cz, g);
    fx.pulseLight(coreLight, 77, 17, 1.1);
    const coreWash = pointLight(0x6593a3, 16, 13, 0, 3, 3, g);
    fx.pulseLight(coreWash, 16, 4, 1.1, 2);
    colliders.push({ x: cx, z: cz, r: 1.85 });

    // Each bus meets a pylon. The severed feed stops short of the fallen mast.
    for (const [px, pz] of [
      [-7, -11],
      [7, -11],
      [-7, -3],
      [7, -3],
      [-5, 6],
      [5, 6],
    ]) {
      const broken = px === 7 && pz === -3;
      const a = Math.atan2(pz - cz, px - cx);
      const len = Math.hypot(pz - cz, px - cx) - 2 - (broken ? 1.29 : 0);
      const mx = cx + Math.cos(a) * (1.55 + len / 2),
        mz = cz + Math.sin(a) * (1.55 + len / 2);
      panelPart(len, 0.076, 0.412, cage, mx, 0.038, mz, g, -a);
      barrier(reservations(g), mx, mz, -a, len, 0.24);
      const glowMat = new THREE.MeshBasicMaterial({ color: 0x62bda5 });
      panelPart(len - 0.09, 0.019, 0.053, glowMat, mx, 0.087, mz, g, -a);
      fx.blink(glowMat, broken ? 0xb75c22 : 0x62bda5, 0x192f35, broken ? 9 : 1.1, px);
      if (broken) {
        const mast = salvage(g, 'Isolator', px + 0.58 + 1.4 * Math.cos(a), 0.542, pz + 1.4 * Math.sin(a), -a);
        mast.rotation.z = Math.PI / 2;
        barrier(colliders, px + 0.58, pz, -a, 2.84, 0.62);
        vents.push({ pos: new THREE.Vector3(px - 1.11, 0.41, pz - 0.48), kind: 'spark', rate: 9 });
        spill(g, px, pz, 4.72, 2.7, 0.69, 0x191913);
        const strand = group(g, mx + (Math.cos(a) * len) / 2, 0.056, mz + (Math.sin(a) * len) / 2);
        strand.rotation.y = -a;
        for (let i = -2; i <= 2; i++) {
          const elbow: THREE.Vector3Tuple = [0.19, 0.13 - 0.036 * i, 0.082 * i];
          rod(strand, i % 2 ? 0x844326 : 0x303135, 0.028, [-0.04, 0, i * 0.049], elbow);
          rod(strand, 0xbb7448, 0.017, elbow, [0.38 + 0.071 * i, 0.04 + 0.037 * Math.abs(i), 0.18 * i]);
        }
        continue;
      }
      salvage(g, 'Isolator', px, 0, pz, a);
      const warnMat = new THREE.MeshBasicMaterial({ color: 0xffc23c });
      columnPart(0.401, 0.401, 0.056, warnMat, px, 2.38, pz, g);
      fx.blink(warnMat, 0xffc23c, 0x4a3a10, 3, px + pz);
      colliders.push({ x: px, z: pz, r: 0.76 });
    }
    // shielding blocks near the entry — cover before the core comes into view
    for (const sx of [-3.5, 3.5]) {
      const caddy = group(g, sx, 0, 10);
      caddy.rotation.y = rng.range(-0.2, 0.2);
      salvage(caddy, 'LeadCase', 0, 0, 0);
      for (const x of [-0.491, 0, 0.491]) {
        if (sx > 0 && x === 0) continue;
        salvage(caddy, 'ControlRod', x, 0.761, 0);
      }
      colliders.push({ x: sx, z: 10, r: 1.2 });
    }
    vents.push({ pos: new THREE.Vector3(cx, 4.26, cz), kind: 'steam', rate: 3 });
    return { colliders, vents };
  },
};

const controlDeck: ZoneDef = {
  get name() {
    return t('zone.13');
  },
  doorStyle: 'bulkhead',
  floorTex: 'tile',
  wallTex: 'panel',
  floorTint: 0x787e88,
  wallTint: 0x666c78,
  accent: 0x8ec4ff,
  lamp: 0xc4e0ff,
  fog: 0x06080c,
  fogDensity: 0.011,
  noCornerLights: true, // recessed ceiling lights and console screens
  decorate(g, rng, fx) {
    const colliders: Collider[] = [];
    const vents: ZoneVent[] = [];
    const consoleBody = std(0x333842, 0.5, 0.7);
    const screenColors = [0x3c8a5a, 0x3c6a9a, 0x9a6a2c, 0x8a3c3c];

    const plotScreen = bridge(g, fx);
    const screenGlow = pointLight(0x3c6a9a, 14, 12, -7, 1.8, -AD / 2 + 2, g);
    fx.pulseLight(screenGlow, 14, 5, 0.23);

    // horseshoe of console banks — the ship's brain, pulled toward the middle
    // of the deck so the exit reads clean behind it
    const bankDefs: [number, number, number, number][] = [
      [-5.46, -9.6, 3.2, 0.35],
      [5.34, -9.23, 3.2, -0.37],
      [0, -8.22, 4.15, 0],
      [-4.5, 5, 1.7, 0.25],
      [4.5, 5, 1.7, -0.25],
      [-7.5, -1, 1.7, -0.5],
      [7.5, -1, 1.7, 0.5],
    ];
    const buttonShape = plateGeo(0.07, 0.025, 0.107);
    const buttonLight = light(0xffffff, 1.61);
    const buttonPose = new THREE.Matrix4();
    const buttonColor = new THREE.Color();
    for (const [station, [bx, bz, bw, bry]] of bankDefs.entries()) {
      const bank = group(g, bx, 0, bz);
      bank.rotation.y = bry;
      panelPart(bw, 0.85, 0.9, consoleBody, 0, 0.425, 0, bank);
      const bezel = group(bank, 0, 1.072, -0.3);
      bezel.rotation.x = -0.35;
      panelPart(bw, 0.53, 0.152, consoleBody, 0, 0, 0, bezel);
      const nScreens = Math.floor(bw / 0.8);
      // Batch the buttons per bank so the camera can still cull distant consoles.
      const buttons = new THREE.InstancedMesh(buttonShape, buttonLight, nScreens * 4);
      buttons.castShadow = buttons.receiveShadow = true;
      bank.add(buttons);
      for (let i = 0; i < nScreens; i++) {
        const color = rng.pick(screenColors),
          u = (i - (nScreens - 1) / 2) * 0.79;
        const offline = (bx < 0 && bz > 0) || (bx > 5 && i === 1);
        if (offline || (i + station) % 3 === 1) {
          const sm = offline ? std(0x151d21, 0.31, 0.52) : instrument(color, 'monitor');
          panelPart(0.614, 0.37, 0.036, sm, u, 0, 0.094, bezel);
        } else plotScreen(bezel, u, station + i * 2);
        for (let j = 0; j < 4; j++) {
          const index = i * 4 + j;
          buttons.setMatrixAt(index, buttonPose.makeTranslation(u - 0.194 + 0.135 * j, 0.863, 0.12));
          buttons.setColorAt(index, buttonColor.setHex(j === 0 ? color : 0x4c575c));
        }
      }
      barrier(colliders, bx, bz, bry, bw, 0.584);
    }
    // freestanding plot table — mid-room cover
    salvage(g, 'NavStand', 0, 0, -4);
    const axis = group(g, 0, 2.09, -4);
    fx.spin(salvage(axis, 'Globe', 0, 0, 0), 'y', 0.35);
    for (const [radius, tilt, speed] of [
      [0.81, -0.68, 0.73],
      [1.13, 0.84, -0.42],
    ]) {
      const gimbal = group(axis);
      gimbal.rotation.x = tilt;
      const orbit = salvage(gimbal, 'Meridian', 0, 0, 0);
      orbit.scale.setScalar(radius);
      fx.spin(orbit, 'y', speed);
    }
    fx.pulseLight(pointLight(0x3df8ee, 4, 3, 0, 2.52, -4, g), 4, 1.2, 2.8);
    colliders.push({ x: 0, z: -4, r: 1.35 });

    // indicator strips along both side walls — hundreds of tiny lights
    for (const side of [-1, 1]) {
      for (let i = 0; i < 12; i++) {
        const im = new THREE.MeshBasicMaterial({ color: rng.pick(screenColors) });
        panelPart(
          0.14,
          0.1,
          0.1,
          im,
          side * (AW / 2 - (i < 3 ? 0.13 : 0.075)),
          1.3 + (i % 3) * 0.35,
          -13 + Math.floor(i / 3) * 6.5,
          g,
        );
        fx.blink(im, rng.pick(screenColors), 0x0a0e12, rng.range(0.4, 6), i * 1.7 + side);
      }
    }
    // more stations mid-deck — the bridge is dense with dead iron
    chair(g, -7.5, 0.4, Math.PI + 0.5);
    chair(g, 7.5, 0.42, Math.PI - 0.5);
    for (const [x, z, r] of [
      [-4.81, -7.84, 0.42],
      [5.05, -7.71, -0.61],
      [-4.5, 6.3, 0.28],
    ])
      chair(g, x, z, Math.PI + r);
    colliders.push({ x: 0.46, z: -7.03, r: 0.53 });
    reservations(g).push({ x: 5.54, z: 6.66, r: 0.76 });
    const tipped = group(g, 5.54, 0.244, 6.66);
    tipped.rotation.set(0, 0.71, Math.PI / 2, 'YXZ');
    chair(tipped, 0, 0, 0);
    // no ceiling lights survive here — the SCREENS light the room
    for (const [gx, gz, gc] of [
      [-4.5, -9.4, 0x3c8a5a],
      [4.5, -9.4, 0x3c6a9a],
      [0, -4, 0x5adc9a],
      [4.5, 4.6, 0x9a6a2c],
      [-4.5, 4.6, 0x8a3c3c],
    ] as [number, number, number][]) {
      const gl2 = pointLight(gc, 10, 9, gx, 1.5, gz, g);
      fx.pulseLight(gl2, 10, 4, rng.range(1.5, 4), gx + gz);
    }
    corpse(g, rng, -1.45, -6.11, true, -0.32);
    corpse(g, rng, 4.12, 6.38, false, -0.32);
    vents.push({ pos: new THREE.Vector3(5.96, 1.29, -9.36), kind: 'spark', rate: 4 });
    return { colliders, vents };
  },
};

const fireControl: ZoneDef = {
  get name() {
    return t('zone.14');
  },
  doorStyle: 'blast',
  floorTex: 'deck',
  wallTex: 'panel',
  floorTint: 0x6e6862,
  wallTint: 0x605a56,
  accent: 0xe84a2a,
  lamp: 0xff7a52,
  fog: 0x0a0605,
  fogDensity: 0.012,
  decorate(g, rng, fx) {
    const colliders: Collider[] = [];
    const vents: ZoneVent[] = [];
    const explosives: NonNullable<RoomBuild['explosives']> = [];
    const tubeMat = texturedStd('deck', 0x4e525a, 0.45, 0.85, 0.9);
    // torpedo tubes raked against the north wall
    for (const tx of [-8.66, -4.81, 6.12]) {
      const tube = columnPart(0.55, 0.6, 3.6, tubeMat, tx, 1.5, -13.1, g, 14);
      tube.rotation.x = -1.1;
      panelPart(1.4, 0.8, 1.2, std(0x33363c, 0.55, 0.7), tx, 0.4, -12.4, g);
      colliders.push({ x: tx, z: -12.4, r: 1.1 });
      const wm = new THREE.MeshBasicMaterial({ color: 0xff3020 });
      panelPart(0.16, 0.1, 0.1, wm, tx + 0.5, 0.9, -11.9, g);
      fx.blink(wm, 0xff3020, 0x2a0808, 1.4, tx);
    }
    // shell racks — ordnance stacked in both halves. The near racks are LIVE:
    // one stray bolt and the whole pile goes up
    for (const [rx, rz] of [
      [-6.8, -5.7],
      [5.2, -3.48],
      [-5.29, 4.2],
      [6.48, 6.6],
    ]) {
      const live = rz > 0;
      const rackG = new THREE.Group();
      rackG.position.set(rx, 0, rz);
      g.add(rackG);
      rackG.rotation.y = rx * 0.061;
      panelPart(2.8, 0.2, 1.93, tubeMat, 0, 0.1, 0, rackG);
      for (const end of [-1, 1]) {
        for (const z of [-0.89, 0.89]) panelPart(0.12, 1.21, 0.119, tubeMat, 1.02 * end, 0.725, z, rackG);
        panelPart(0.146, 0.124, 1.85, tubeMat, 1.02 * end, 1.326, 0, rackG);
        panelPart(0.142, 0.116, 1.85, tubeMat, 1.02 * end, 0.735, 0, rackG);
      }
      for (let i = -1; i <= 1; i++)
        for (let row = 0; row < (rx < 0 && !live ? 1 : 2); row++) {
          if (live && i === 0 && row > 0 && rx < 0) continue;
          if (!live && rx < 0 && i === 1) {
            spill(rackG, 0, 0.91, 3.8, 2.37, 0.1, 0x241811);
            rod(rackG, 0x915b37, 0.048, [-1.02, 1.27, 0.79], [-0.12, 0.256, 0.61]);
            rod(rackG, 0x726557, 0.037, [0.14, 0.24, 0.68], [1.02, 0.91, 0.89]);
            continue;
          }
          const cell = salvage(rackG, live ? 'HotRound' : 'ColdRound', 0, 0.413 + row * 0.57, i * 0.561);
          cell.rotation.x = Math.PI / 4;
        }
      if (live) {
        const wm2 = new THREE.MeshBasicMaterial({ color: 0xff3020 });
        for (const s of [-1, 1]) panelPart(0.091, 0.041, 1.7, wm2, s * 1.02, 1.401, 0, rackG);
        fx.blink(wm2, 0xff3020, 0x2a0808, 2.2, rx);
        explosives.push({ x: rx, z: rz, r: 1.2, mesh: rackG });
      } else {
        colliders.push({ x: rx, z: rz, r: 1.5 });
      }
    }
    // targeting console island near the entry
    targetingScreens(g);
    colliders.push({ x: -3.52, z: 9.52, r: 1.05 });
    vents.push({ pos: new THREE.Vector3(-6.51, 0.653, -5.31), kind: 'smoke', rate: 3 });
    // launch-warning strobes sweep the room
    for (const [sx, sz] of [
      [-9.5, -8],
      [9.5, -8],
      [-9.5, 5],
      [9.5, 5],
    ]) {
      const l = pointLight(0xff3020, 0, 10, sx, 2.2, sz, g);
      fx.pulseLight(l, 6, 6, 1.4, sx + sz);
    }
    corpse(g, rng, rng.range(-3, 3), rng.range(0, 3), true);
    return { colliders, vents, explosives };
  },
};

const foundry: ZoneDef = {
  get name() {
    return t('zone.15');
  },
  doorStyle: 'blast',
  floorTex: 'deck',
  wallTex: 'panel',
  floorTint: 0x5e564e,
  wallTint: 0x544e48,
  accent: 0xff5a14,
  lamp: 0xff8a4a,
  fog: 0x120704,
  fogDensity: 0.014,
  noCornerLights: true,
  decorate(g, _rng, fx) {
    const colliders: Collider[] = []; // boss arena stays clear — the Foreman needs charge lanes
    const vents: ZoneVent[] = [];
    // slag channels along the east/west edges, glowing like open veins
    for (const side of [-1, 1]) {
      const sx = side * (AW / 2 - 0.9);
      panelPart(1.2, 0.1, AD - 2, std(0x2a2622, 0.7, 0.5), sx, 0.05, 0, g);
      const slag = panelPart(0.91, 0.061, AD - 2.6, instrument(0xff8234, 'slag'), sx, 0.116, 0, g);
      slag.castShadow = false;
      const sl = pointLight(0xff5a14, 20, 10, sx, 0.8, 0, g);
      fx.pulseLight(sl, 20, 6, 0.7, side);
      vents.push({ pos: new THREE.Vector3(sx, 0.3, -8), kind: 'fire', rate: 3 });
      vents.push({ pos: new THREE.Vector3(sx, 0.3, 0), kind: 'fire', rate: 3 });
      vents.push({ pos: new THREE.Vector3(sx, 0.3, 8), kind: 'fire', rate: 3 });
    }
    // the Foreman's gantry crane, idle above the kill floor
    const steel = std(0x4a4436, 0.5, 0.8);
    for (const s of [-1, 1]) {
      panelPart(0.43, 4.6, 0.55, steel, s * 11.65, 2.3, -13.5, g);
      for (const side of [-0.49, 0.49]) spill(g, s * 3.1 + side, -8.1, 0.81, 12.5, -s * 0.44, 0x151416);
    }
    panelPart(23.62, 0.6, 0.8, steel, 0, 4.6, -13.5, g);
    const chainHook = new THREE.Group();
    chainHook.position.set(3, 4.3, -13.5);
    g.add(chainHook);
    columnPart(0.058, 0.058, 0.66, std(0x1c1c20, 0.6, 0.6), 0, -0.33, 0, chainHook);
    const claw = salvage(chainHook, 'LoadClaw', 0, -0.66, 0, -0.28);
    fx.spin(claw, 'y', 0.19);
    fx.sway(chainHook, 0.1, 0.5);
    // crucibles at the far corners (outside the play bounds, glowing)
    for (const x of [-8.93, 8.93]) {
      const furnace = salvage(g, 'Crucible', x, 0, -13.27);
      furnace.rotation.y = x;
      const melt = columnPart(0.9, 0.9, 0.036, instrument(0xffb042, 'slag'), x, 1.587, -13.27, g);
      melt.castShadow = false;
      vents.push({ pos: new THREE.Vector3(x, 1.6, -13.27), kind: 'fire', rate: 8 });
      vents.push({ pos: new THREE.Vector3(x, 1.64, -13.27), kind: 'spark', rate: 4 });
    }
    return { colliders, vents };
  },
};

// room 1..15 → zone
const ROOM_ZONES: ZoneDef[] = [
  crashSite(false), // 1
  crashSite(true), // 2
  hullBreach, // 3
  cargoHold(false),
  cargoHold(true),
  quarters, // 6
  messHall, // 7
  hydroponics, // 8
  machinery(false), // 9
  machinery(true), // 10 (elite)
  coolantDucts, // 11
  reactor, // 12
  controlDeck, // 13
  fireControl, // 14
  foundry, // 15 (boss)
];

export function zoneForRoom(room: number): ZoneDef {
  return ROOM_ZONES[Math.min(ROOM_ZONES.length, Math.max(1, room)) - 1];
}
