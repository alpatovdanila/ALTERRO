import { t } from '../i18n';
// Act 1 bestiary — the Grafted (DESIGN.md §6.1).
// All stats are base values; per-room scaling is applied at spawn time.
// Damage tuning: every hit must matter — the weakest kill the crusader
// (100 hp) in 5 hits, the bulkiest in ~3. Bigger and tougher hits harder.

export type EnemyBehavior =
  | 'melee' // closes distance, lunges
  | 'swarm' // fast, weak, skittering
  | 'ranged' // kites and spits
  | 'turret' // rooted, lobs slow dodgeable mortars
  | 'artillery' // rooted brood sac, fires a delayed ground strike
  | 'shocker' // approaches mid-range, channels an electric arc
  | 'charger' // winds up, rams across the room
  | 'elite'
  | 'boss';

export interface EnemyDef {
  id: string;
  name: string;
  behavior: EnemyBehavior;
  hp: number;
  speed: number;
  damage: number;
  radius: number;
  xp: number;
  /** Total charge from depleting one full health bar with weapon hits. */
  dread: number;
  /** spawn-budget cost when composing a room */
  cost: number;
  /** ranged only: preferred firing distance */
  range?: number;
  fireSeconds?: number;
  fireTrail?: boolean;
  bodyColor: number;
  eyeColor: number;
  scale: number;
  /** what comes out when it breaks: meat bleeds, machines shed oil and parts */
  gore: 'meat' | 'machine';
}

// The last part of the windup is a visible commitment to the firing direction.
export const BILE = {
  singleSpeed: 6.98,
  fanSpeed: 3.49,
  grow: 0.65,
  hold: 0.35,
  reach: 0.62,
  recovery: 0.6,
} as const;

// At base speed a stationary marine clears the full radius, including the
// 0.55 body radius and acceleration, in 1.35 s. Keep a second to spare.
export const SHOCK = { radius: 6.5, windup: 2.4 } as const;

// Windup markers and movement use the same distance (speed × duration).
export const RAM = {
  trigger: 12,
  windup: 0.9,
  speed: 9.8,
  duration: 1.3,
  trailRadius: 0.52,
  trailSpacing: 0.45,
  trailLife: 2.2,
} as const;
export const BOSS_RUSH = { windup: 0.7, speed: 9, duration: 1.6 } as const;

const ram: EnemyDef = {
  id: 'ram',
  dread: 78,
  gore: 'machine',
  get name() {
    return t('enemy.ram');
  },
  behavior: 'charger',
  hp: 90,
  speed: 1.4,
  damage: 32,
  radius: 0.55,
  xp: 9,
  cost: 2.5,
  bodyColor: 0x5f7a4e,
  eyeColor: 0xffc23c,
  scale: 1.15,
};

const bombardier: EnemyDef = {
  id: 'bombardier',
  dread: 60,
  gore: 'meat',
  get name() {
    return t('enemy.bombardier');
  },
  behavior: 'artillery',
  hp: 29,
  speed: 0,
  damage: 0,
  radius: 0.69,
  xp: 8,
  cost: 2,
  range: 13,
  bodyColor: 0x943a26,
  eyeColor: 0xff5418,
  scale: 1.12,
};

export const ENEMIES: Record<string, EnemyDef> = {
  husk: {
    id: 'husk',
    dread: 25,
    gore: 'meat',
    get name() {
      return t('enemy.husk');
    },
    behavior: 'melee',
    hp: 26,
    speed: 1.89,
    damage: 25,
    radius: 0.42,
    xp: 4,
    cost: 1,
    bodyColor: 0x6b8556,
    eyeColor: 0xff7b1c,
    scale: 1,
  },
  crawler: {
    id: 'crawler',
    dread: 10,
    gore: 'meat',
    get name() {
      return t('enemy.crawler');
    },
    behavior: 'swarm',
    hp: 9,
    speed: 3.28,
    damage: 20,
    radius: 0.28,
    xp: 2,
    cost: 0.5,
    bodyColor: 0x5c7a48,
    eyeColor: 0xffa040,
    scale: 0.55,
  },
  spitter: {
    id: 'spitter',
    dread: 33,
    gore: 'meat',
    get name() {
      return t('enemy.spitter');
    },
    behavior: 'ranged',
    hp: 20,
    speed: 1.58,
    damage: 24,
    radius: 0.44,
    xp: 6,
    cost: 1.5,
    range: 7.5, // +15%: the bile reaches further than you'd like

    bodyColor: 0x6f9448,
    eyeColor: 0xa8ff3c,
    scale: 1,
  },
  polyp: {
    id: 'polyp',
    dread: 50,
    gore: 'meat',
    get name() {
      return t('enemy.polyp');
    },
    behavior: 'turret',
    hp: 40,
    speed: 0,
    damage: 28,
    radius: 0.55,
    xp: 7,
    cost: 2,
    range: 12,
    bodyColor: 0x7a8f54,
    eyeColor: 0xff8038,
    scale: 1.1,
  },
  bombardier,
  incendiary: {
    ...bombardier,
    id: 'incendiary',
    get name() {
      return t('enemy.incendiary');
    },
    fireSeconds: 4,
    bodyColor: 0x411907,
    eyeColor: 0xffbd30,
  },
  wretch: {
    id: 'wretch',
    dread: 46,
    gore: 'meat',
    get name() {
      return t('enemy.wretch');
    },
    behavior: 'shocker',
    hp: 24,
    speed: 1.4,
    damage: 26,
    radius: 0.42,
    xp: 7,
    cost: 2,
    range: 5,
    bodyColor: 0x6e8a64,
    eyeColor: 0x9adfff,
    scale: 1,
  },
  ram,
  fireRam: {
    ...ram,
    id: 'fireRam',
    get name() {
      return t('enemy.fireRam');
    },
    fireTrail: true,
    bodyColor: 0xff421f,
    eyeColor: 0xff6a12,
  },
  bulwark: {
    id: 'bulwark',
    dread: 115,
    gore: 'meat',
    get name() {
      return t('enemy.bulwark');
    },
    behavior: 'elite',
    hp: 170,
    speed: 1.09,
    damage: 34,
    radius: 0.8,
    xp: 25,
    cost: 6,
    bodyColor: 0x74905a,
    eyeColor: 0xff3c1c,
    scale: 1.9,
  },
  foreman: {
    id: 'foreman',
    dread: 920,
    gore: 'machine',
    get name() {
      return t('enemy.foreman');
    },
    behavior: 'boss',
    hp: 1500,
    speed: 1.64,
    damage: 20,
    radius: 1.25,
    xp: 0,
    cost: 0,
    bodyColor: 0x7d9146,
    eyeColor: 0xffc23c,
    scale: 3.2,
  },
};

// Both machines share a chassis. Each has its own lens, armour and HUD channel.
export const FOREMEN = [
  ENEMIES.foreman,
  {
    ...ENEMIES.foreman,
    get name() {
      return t('enemy.foreman2');
    },
    eyeColor: 0x7ddcff,
  },
] as const;

/** per-room stat scaling. The 1.25 factor = enemies effectively take 20% less
 * damage (buffing HP instead of resisting damage keeps executions working). */
export function scaleHp(base: number, room: number): number {
  return Math.round(base * 1.25 * (1 + (room - 1) * 0.13));
}
export function scaleDamage(base: number, room: number): number {
  return Math.round(base * (1 + (room - 1) * 0.05));
}
