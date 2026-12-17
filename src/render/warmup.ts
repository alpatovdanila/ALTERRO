import { Bolt } from './bolts';
import { detachSkin } from './grafted';
import { looseProps } from '../game/cover';
import { incomingTrace, warmScan } from '../game/ultimates';
import { warmWheel } from '../ui/screens';
import { preparePickups } from '../game/rewards';
import { prepareShots } from '../game/projectiles';
import type { Hud } from '../ui/hud';
import { FINAL_ROOM, Game } from '../game/game';
import { Rng } from '../core/rng';
import type { Input } from '../core/input';
import { ULTIMATES } from '../data/ultimates';
import { Telegraphs } from './telegraphs';
import * as THREE from 'three';
import { Stage, layoutCount } from './scene';
import { Particles } from './particles';
import {
  buildEnemy,
  buildCasket,
  buildGravelightOrb,
  buildSingularity,
  buildMortarOrb,
  buildGlob,
  buildOrb,
  buildXpMote,
} from './meshes';
import { ENEMIES, FOREMEN, SHOCK } from '../data/enemies';
import { Gore } from '../game/gore';

// Draw behind the loader. compile() alone skips the shadow, composer,
// sprite and instancing passes and does not upload vertex or texture data.
export async function warmup(
  stage: Stage,
  gore: Gore,
  particles: Particles,
  input: Input,
  hud: Hud,
  progress: (room: number) => void,
) {
  prepareShots();
  preparePickups();
  const random = new Rng(302);
  const build = (room: number, variant: number) => {
    stage.resetEffects();
    stage.buildRoom(random, { room, boss: room === FINAL_ROOM, elite: room === 5 || room === 10 }, variant);
  };
  // Let the driver link independent programs while we build the other rooms.
  // One layout per room covers the material families. The real draws below
  // still upload every layout and warm up shadows, FX and postprocessing.
  const parallel = stage.renderer.extensions.has('KHR_parallel_shader_compile');
  const programs = [];
  if (parallel) {
    for (let room = 2; room <= FINAL_ROOM; room++) {
      build(room, 0);
      programs.push(stage.compileWorld());
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
  }
  const noop = () => {};
  const game = new Game(stage, gore, particles, input, 901, ULTIMATES[0], 'twinbarrel', {
    onCeremony: noop,
    onNotify: noop,
    onLevelUp: noop,
    onRoomStart: noop,
    onRoomExit: noop,
    onDeath: noop,
    onVictory: noop,
  });
  hud.show(true);
  hud.setRingColor(ULTIMATES[0].cssColor, ULTIMATES[0].id);
  hud.update(game);
  hud.warmCharge();
  const endScan = warmScan();
  const telegraph = new Telegraphs(game);
  telegraph.warm();
  const camera = stage.camera;
  camera.position.set(0, Math.min(68, Math.max(46, 43 / camera.aspect)), 5);
  camera.lookAt(0, 0, 0);
  game.playerPos.set(0, 0, 0);
  game.overloadT = 1;
  game.resShieldT = 1;
  game.update(1 / 60);
  const dummies: THREE.Object3D[] = [];
  const hide = (o: THREE.Object3D) => {
    o.position.set(0, 1, 0);
    stage.scene.add(o);
    dummies.push(o);
  };
  // Detached limbs can outlive a wave, so rigs stay checked out until
  // room exit. Cover common late-room counts up front, sharing geometry.
  const stock: Record<string, number> = {
    husk: 12,
    crawler: 18,
    spitter: 22,
    ram: 12,
    fireRam: 4,
    polyp: 8,
    wretch: 12,
    bombardier: 2,
    incendiary: 1,
    bulwark: 3,
  };
  const rigs = Object.values(ENEMIES).flatMap((def) =>
    def.behavior === 'boss'
      ? FOREMEN.map(buildEnemy)
      : Array.from({ length: stock[def.id] ?? 4 }, () => buildEnemy(def)),
  );
  for (const rig of rigs) hide(rig.root);
  // Detached skin has no enemy outline or hit flash. Exercise that shader
  // separately without changing any of the pooled joints.
  const limb = rigs.find(({ rig }) => rig.legL)?.rig.legL?.clone();
  if (limb) {
    detachSkin(limb);
    hide(limb);
  }
  hide(incomingTrace());
  stage.salvo.warm();
  hide(looseProps.cup[0]);
  hide(looseProps.canister[0]);
  hide(buildCasket().root);
  hide(buildGravelightOrb(1));
  hide(buildSingularity(1));
  hide(buildMortarOrb());
  hide(buildGlob());
  hide(new Bolt(0xffdf8a));
  hide(buildOrb());
  hide(buildXpMote());
  const barrel = looseProps.barrel[0];
  hide(barrel);
  hide(looseProps.crate[0]);
  const deep = new THREE.Vector3(0, 1, 0);
  // Exercise the first impacts, broadphase and contact solver during boot.
  gore.physics.fracture({ kind: 'barrel', pos: deep, r: 0.55, hp: 1, fuse: 0, mesh: barrel, collider: null });
  for (let i = 0; i < 48; i++) gore.physics.update(1 / 60);
  particles.explosion(deep);
  particles.sparks(deep, 2);
  particles.puff(deep, 2);
  particles.mist(deep, 2);
  particles.fire(deep, 2);
  particles.electric(deep, 2);
  particles.ember(deep, 1);
  for (const kind of ['meat', 'ash', 'bone', 'brass', 'metal'] as const) {
    gore.burst(deep, () => 0.5, 1, 0.1, kind);
  }
  gore.splat(0, 0, () => 0.5, 2, 0.75, false);
  gore.splat(1, 1, () => 0.5, 2, 0.75, true);
  for (let i = 0; i < 6; i++) stage.zap(deep, deep.clone().setX(i + 1), 0xffffff);
  particles.setCamera(stage.camera);
  particles.update(1 / 60);
  gore.update(1 / 60);
  stage.ring(deep, 1, 0xff603a, 0.5);
  stage.levelRing(deep);
  for (let i = 0; i < 4; i++) stage.shockField(deep, SHOCK.radius);
  if (parallel) await Promise.all([...programs, stage.compileWorld()]);
  stage.render();
  stage.salvo.clear();
  telegraph.dispose();
  for (const d of dummies) stage.scene.remove(d);
  for (const rig of rigs) rig.release();
  game.destroy();
  particles.clear();
  gore.clear();

  for (let n = 1; n <= FINAL_ROOM; n++) {
    if (n === 5) warmWheel();
    for (let i = 0; i < layoutCount(n); i++) {
      build(n, i);
      stage.render();
    }
    progress(n);
    // Yield to the loader, GPU driver and browser event queue between floors.
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  endScan();
  hud.show(false);
  stage.clearRoom();
}
