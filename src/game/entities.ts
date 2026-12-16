import type * as THREE from 'three';
import type { Collider } from '../render/zones';
import type { BuiltMesh } from '../render/meshes';
import type { Mount } from './conveyors';
import type { EnemyDef } from '../data/enemies';

export type EnemyState = 'spawn' | 'chase' | 'windup' | 'lunge' | 'recover' | 'stun' | 'doomed';

export interface Enemy {
  def: EnemyDef;
  hp: number;
  maxHp: number;
  pos: THREE.Vector3;
  radius: number;
  damage: number;
  state: EnemyState;
  stateT: number;
  attackCd: number;
  /** knockback velocity — hits shove things (weight!) */
  kb: THREE.Vector3;
  lungeDir: THREE.Vector3;
  lungeHit: boolean;
  /** Last point actually traversed during a ram's charge. */
  tread?: THREE.Vector3;
  readonly bileFan: boolean;
  mount?: Mount;
  /** The shield is breached once per attempt, even if the marine retreats. */
  post?: { unlockZ: number; shielded: boolean };
  mesh: BuiltMesh;
  hitFlashT: number;
  burnT: number;
  burnDps: number;
  burnTickT: number;
  frenzied: boolean;
  frenzyDotT: number;
  targetEnemy: Enemy | null;
  /** attached flame light while burning (capped globally for perf) */
  fireLight: THREE.PointLight | null;
  facing: number;
  /** procedural animation state */
  walkPhase: number;
  animSpeed: number;
  /** rig parts already torn off (dismemberment) */
  torn: Set<string>;
  /** woken by damage — ignores the distance leash */
  aggroed: boolean;
  boss: null | {
    attack: 'idle' | 'charge-warn' | 'charging' | 'slam-warn';
    attackT: number;
    cooldown: number;
    chargeDir: THREE.Vector3;
    chargeHit: boolean;
    phase2: boolean;
    addsSpawned: [boolean, boolean];
    /** add waves owed but held back — never spawned in the same instant as
     * the hit that earned them (an airstrike must not conjure enemies) */
    addsPending: number;
    addsDelayT: number;
  };
}

export function targetable(e: Enemy) {
  return e.state !== 'spawn' && !e.post?.shielded;
}

export interface Projectile {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  damage: number;
  fromPlayer: boolean;
  /** A delayed impact or a ricochet must remember when this bolt was fired. */
  duringUltimate: boolean;
  /** frenzy-fired enemy shots hurt other enemies */
  targetEnemies: boolean;
  critical: boolean;
  pierceLeft: number;
  ricochetLeft: number;
  hit: Set<Enemy>;
  burnDps: number;
  mesh: THREE.Object3D;
  life: number;
  /** Overload bolts punch through cover and breakables — nothing stops them */
  pierceObstacles?: boolean;
  /** collision radius vs the player (mortars are big and dodgeable) */
  hitRadius: number;
  /** borrowed from the stage's light pool; returned on death */
  light: THREE.PointLight | null;
}

export interface Orb {
  pos: THREE.Vector3;
  mesh: THREE.Object3D;
  t: number;
  flying: boolean;
  flyT: number;
}

/** breakable set dressing — barrels explode, the rest just shatters */
export interface Destructible {
  kind: 'barrel' | 'crate' | 'cup' | 'canister';
  pos: THREE.Vector3;
  r: number;
  hp: number;
  mesh: THREE.Object3D;
  /** barrels block movement — their collider entry, removed on death */
  collider: Collider | null;
  slide?: THREE.Vector3;
  /** chain-reaction delay */
  fuse: number;
}

/** dropped experience — sits where the enemy died, harvested on room clear */
export interface XpMote extends Orb {
  xp: number;
}

export interface GameEvents {
  onLevelUp(count: number): void;
  /** the visible level-up moment, before the wheel appears */
  onCeremony(): void;
  onDeath(): void;
  onVictory(): void;
  onRoomStart(room: number): void;
  onRoomExit(): void;
  /** a transient center banner from the sim (e.g. the strike found no targets) */
  onNotify(text: string, sub?: string): void;
}

export interface RunStats {
  kills: number;
  damageDealt: number;
  ultUses: number;
  room: number;
  timeSec: number;
}
