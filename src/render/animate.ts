import { MathUtils, type BufferGeometry, type Mesh, type Object3D } from 'three';
import { BILE, BOSS_RUSH, RAM, SHOCK } from '../data/enemies';
import type { Enemy } from '../game/game';
import type { AnimRig } from './meshes';

// Procedural animation over the articulated rigs. No keyframes — poses are
// functions of walk phase, state, and time. Cheap, robust, always in sync
// with the sim.

// The rigid claws swing only around X. Cache the lower outline of each
// foot in its YZ plane so both the talons and the heel meet the deck.
type Contact = { z: number; y: number };
const soles = new WeakMap<BufferGeometry, Contact[]>();
function outline(geo: BufferGeometry) {
  const pos = geo.attributes.position;
  const points = Array.from({ length: pos.count }, (_, i) => ({ z: pos.getZ(i), y: pos.getY(i) }));
  points.sort((a, b) => a.z - b.z || a.y - b.y);
  const hull: Contact[] = [];
  for (const p of points) {
    if (p.z === hull[hull.length - 1]?.z) continue;
    while (hull.length > 1) {
      const a = hull[hull.length - 2],
        b = hull[hull.length - 1];
      if ((b.z - a.z) * (p.y - a.y) > (b.y - a.y) * (p.z - a.z)) break;
      hull.pop();
    }
    hull.push(p);
  }
  soles.set(geo, hull);
  return hull;
}

function stepLeg(leg: Object3D | undefined, angle: number, lift: number) {
  if (!leg) return;
  const geo = (leg.children[0] as Mesh).geometry;
  const foot = soles.get(geo) ?? outline(geo);
  const c = Math.cos(angle),
    s = Math.sin(angle);
  let reach = 0;
  for (const point of foot) reach = Math.max(reach, point.z * s - point.y * c);
  leg.rotation.x = angle;
  leg.position.y = reach + 0.002 + Math.max(0, lift);
}

/** swing limbs from a walk phase; amount fades with animSpeed */
function walk(rig: AnimRig, phase: number, amount: number, armScale = 0.7) {
  const swing = Math.sin(phase) * amount;
  const lift = Math.cos(phase) * amount * 0.17;
  stepLeg(rig.legL, swing, -lift);
  stepLeg(rig.legR, -swing, lift);
  // quadruped rear pair runs counter-phase
  stepLeg(rig.legL2, -swing, lift);
  stepLeg(rig.legR2, swing, -lift);
  if (rig.armL && armScale > 0) rig.armL.rotation.x = -swing * armScale;
  if (rig.armR && armScale > 0) rig.armR.rotation.x = swing * armScale;
}

export function animateEnemy(e: Enemy, time: number) {
  const rig = e.mesh.rig;
  const b = e.def.behavior;

  if (e.bileFan) {
    const winding = e.state === 'windup';
    const growth = winding ? Math.min(1, (BILE.grow + BILE.hold - e.stateT) / BILE.grow) : 0;
    // Cup both claws around the seed, then let the arms fall away after release.
    const lift = winding
      ? 1 - (1 - growth) ** 5
      : e.state === 'recover'
        ? Math.max(0, 1 - (BILE.recovery - e.stateT) / 0.28) ** 2
        : 0;
    const gait = e.animSpeed * (1 - lift);
    walk(rig, e.walkPhase, 0.55 * gait, 0);
    const swing = 0.38 * Math.sin(e.walkPhase) * gait;
    const pitch = -0.91 * lift;
    rig.armL?.rotation.set(pitch - swing, 0.31 * lift, 0, 'YXZ');
    rig.armR?.rotation.set(pitch + swing, -0.31 * lift, 0, 'YXZ');
    if (rig.torso) {
      rig.torso.rotation.x = 0.025 * Math.sin(time * 1.9 + e.walkPhase) * (1 - lift);
      rig.torso.rotation.z = Math.sin(e.walkPhase) * 0.07 * gait;
    }
    if (rig.head) rig.head.rotation.y = Math.sin(time * 0.9 + e.walkPhase) * 0.12 * (1 - lift);
    if (rig.charge) {
      rig.charge.visible = winding;
      if (winding) {
        rig.charge.position.set(0, 0.42 + 0.43 * lift, BILE.reach - 0.23 * (1 - lift));
        rig.charge.scale.setScalar(0.06 + 0.94 * growth);
      }
    }
    return;
  }

  switch (b) {
    case 'artillery': {
      const pulse = Math.sin(time * 2.8 + e.walkPhase);
      const raised = e.state === 'windup' ? Math.min(1, e.stateT * 2.6) : 0;
      if (rig.extra) {
        rig.extra.rotation.z = 0.042 * pulse;
        rig.extra.position.y = 0.33 + 0.027 * pulse + raised * 0.11;
      }
      if (rig.head) rig.head.scale.setScalar(1 + 0.038 * pulse + raised * 0.14);
      break;
    }
    case 'swarm':
      walk(rig, e.walkPhase * 2.2, 0.42 * e.animSpeed, 0);
      if (rig.torso) {
        rig.torso.rotation.z = Math.sin(e.walkPhase * 2.2) * 0.08 * e.animSpeed;
        rig.torso.rotation.x =
          e.state === 'windup' ? -0.11 * MathUtils.smoothstep(0.55 - e.stateT, 0, 0.4) : 0;
      }
      if (rig.head) rig.head.rotation.y = Math.sin(time * 11 + e.walkPhase) * 0.18; // vermin twitch
      break;
    case 'turret': {
      // rooted — the eye-cannon tracks, the stalk sways and slowly scans
      if (rig.extra) {
        rig.extra.rotation.x = Math.sin(time * 1.3) * 0.06;
        rig.extra.rotation.y = Math.sin(time * 0.6 + e.walkPhase) * 0.25;
        if (e.state === 'windup') {
          // pull back like a mortar before the shot
          rig.extra.position.z = -0.12 * (1 - e.stateT / 0.9);
        } else {
          rig.extra.position.z = e.state === 'recover' ? -0.12 * MathUtils.smoothstep(e.stateT, 0.6, 0.8) : 0;
        }
      }
      break;
    }
    case 'shocker': {
      walk(rig, e.walkPhase, 0.5 * e.animSpeed, 0.3);
      if (rig.torso) rig.torso.rotation.z = Math.sin(e.walkPhase) * 0.06 * e.animSpeed;
      if (e.state === 'windup' || e.state === 'recover') {
        const raise =
          e.state === 'windup'
            ? MathUtils.smoothstep(SHOCK.windup - e.stateT, 0, 0.39)
            : MathUtils.smoothstep(e.stateT, 0.64, 1.2);
        if (rig.armL) rig.armL.rotation.x = -1.3 * raise;
        if (rig.armR) rig.armR.rotation.x = -1.3 * raise;
        if (rig.extra) rig.extra.rotation.z = Math.sin(time * 40) * 0.05;
      } else if (rig.extra) {
        rig.extra.rotation.z = Math.sin(time * 3 + e.walkPhase) * 0.04;
      }
      break;
    }
    case 'charger': {
      walk(rig, e.walkPhase * 1.6, 0.24 * e.animSpeed, 0);
      if (rig.torso) {
        rig.torso.rotation.z = 0;
        if (rig.extra) rig.extra.position.z = -0.3;
        if (e.state === 'windup') {
          const crouch = MathUtils.smoothstep(RAM.windup - e.stateT, 0, RAM.windup);
          rig.torso.position.y = 0.42 - 0.064 * crouch;
          rig.torso.rotation.x = 0.052 * crouch;
        } else if (e.state === 'lunge') {
          rig.torso.position.y = 0.42;
          rig.torso.rotation.x = 0.116;
          if (rig.extra) rig.extra.position.z = -0.3 + Math.sin(time * 50) * 0.04; // pistons hammering
        } else {
          rig.torso.position.y = 0.42;
          rig.torso.rotation.x = 0;
          rig.torso.rotation.z = Math.sin(e.walkPhase * 1.6) * 0.05 * e.animSpeed; // hull rocks as it stalks
        }
      }
      break;
    }
    case 'boss': {
      const attack = e.boss?.attack;
      const left = e.boss?.attackT ?? 0;
      let pitch = 0,
        offset = Math.sin(time * 2.1) * 0.06;
      if (attack === 'slam-warn') {
        // Lift together, hang for a beat, then strike at the end of the tell.
        pitch =
          -0.49 * MathUtils.smoothstep(0.8 - left, 0, 0.52) +
          0.79 * MathUtils.smoothstep(0.16 - left, 0, 0.16);
        offset *= MathUtils.smoothstep(left, 0.25, 0.8);
      } else if (attack === 'charging' || attack === 'charge-warn') {
        const load = attack === 'charging' ? 1 : MathUtils.smoothstep(BOSS_RUSH.windup - left, 0, 0.54);
        pitch = 0.17 * load;
        offset = 0.088 * load * Math.sin(time * 18);
      }
      if (rig.armL) rig.armL.rotation.x = pitch + offset;
      if (rig.armR) rig.armR.rotation.x = pitch - offset;
      if (rig.torso) rig.torso.rotation.y = Math.sin(time * 0.8) * 0.03; // cabin surveys the room
      if (rig.torso && e.boss?.phase2) rig.torso.rotation.z = Math.sin(time * 27) * 0.012; // rattling apart
      break;
    }
    default: {
      // melee / single-shot ranged / elite bipeds
      const heavy = b === 'elite';
      walk(rig, e.walkPhase, (heavy ? 0.35 : 0.55) * e.animSpeed);
      if (rig.torso) {
        // gait: shoulders roll with the steps — the heavier the body, the
        // harder the roll; hips counter-twist a beat behind
        rig.torso.rotation.z = Math.sin(e.walkPhase) * (heavy ? 0.11 : 0.07) * e.animSpeed;
        rig.torso.rotation.y = Math.sin(e.walkPhase + Math.PI) * 0.05 * e.animSpeed;
      }
      if (rig.torso && e.state === 'windup') {
        const k = 1 - e.stateT / 0.7;
        rig.torso.rotation.x = (b === 'melee' ? 0.38 : 0) + 0.25 * k; // rear back to strike
      } else if (rig.torso) {
        // breathe: even the dead things heave
        rig.torso.rotation.x = (b === 'melee' ? 0.38 : 0) + Math.sin(time * 1.9 + e.walkPhase) * 0.025;
      }
      if (rig.head && !heavy) {
        rig.head.rotation.y = Math.sin(time * 0.9 + e.walkPhase) * 0.12; // wrong little scans
        rig.head.rotation.z = Math.sin(e.walkPhase) * 0.06 * e.animSpeed; // lolls with the gait
      }
      break;
    }
  }
}
