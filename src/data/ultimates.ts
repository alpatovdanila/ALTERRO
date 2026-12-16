// Ultimate definitions (DESIGN.md §5.5). Runtime behavior lives in game/ultimates.ts;
// this module is pure data so the roster can grow without engine changes.

export const WINDUP_SECONDS = 0.4;
export const OVERCHARGE = { startup: 1, duration: 13, radius: 1.15, rpm: 800, damageScale: 0.4 } as const;

export type UltimateId =
  | 'overload'
  | 'gravelight'
  | 'quiet-word'
  | 'red-choir'
  | 'deadhand'
  | 'waltz'
  | 'grasp'
  | 'casket'
  | 'pyre';

export interface UltimateDef {
  id: UltimateId;
  name: string;
  epithet: string;
  desc: string;
  /** one punchy line for the casual select screen */
  short: string;
  /** charge needed for one activation */
  chargeNeed: number;
  /** Minimum recovery after firing, before charge-rate upgrades. */
  recoverySeconds?: number;
  /** relic glow + VFX identity color */
  color: number;
  cssColor: string;
  /** armor livery: the trim/accent color the crusader wears for this relic */
  accent: number;
  /** locked relics show as teasers — full roster unlocks via meta-progression */
  locked?: boolean;
}

export function chargeLabel(u: UltimateDef): string {
  return u.chargeNeed <= 750 ? 'БЫСТРЫЙ ЗАРЯД' : u.chargeNeed <= 1000 ? 'СРЕДНИЙ ЗАРЯД' : 'ДОЛГИЙ ЗАРЯД';
}

export const ULTIMATES: UltimateDef[] = [
  {
    id: 'overload',
    name: 'Перегрузка вооружений',
    epithet: 'FULL AUTO',
    desc: `For ${OVERCHARGE.duration} seconds, fire at ${OVERCHARGE.rpm} base RPM at 40% damage per shot with all upgrades. The shield absorbs incoming projectiles.`,
    short: 'Временная неуязвимость и сумасшедшее усиление оружия.',
    chargeNeed: 950,
    recoverySeconds: 16,
    color: 0x4aa0ff,
    cssColor: '#4aa0ff',
    accent: 0x2f6096, // cobalt livery
  },
  {
    id: 'gravelight',
    name: 'Плазменная сфера',
    epithet: 'PLASMA DISCHARGE',
    desc: 'Fire a colossal slow-moving orb that lashes lethal filaments into every enemy near its path, detonating against the far wall.',
    short: 'Огромный шар испепеляет всё на своём пути.',
    locked: true,
    chargeNeed: 700,
    color: 0x66ff88,
    cssColor: '#66ff88',
    accent: 0x2f6096, // cobalt livery
  },
  {
    id: 'quiet-word',
    name: 'Нейроимпульс',
    epithet: 'NEURAL PULSE',
    desc: 'A neural pulse overloads the nervous systems of nearby hostiles. Bosses are wounded and stunned.',
    short: 'Импульс поражает нервную систему пришельцев и оглушает стражей.',
    locked: true,
    chargeNeed: 1000,
    color: 0xb8c4ff,
    cssColor: '#b8c4ff',
    accent: 0x2f6096,
  },
  {
    id: 'red-choir',
    name: 'Нейровирус',
    epithet: 'FRENZY PLAGUE',
    desc: 'For 8 seconds all enemies turn on each other with doubled damage and frothing speed. Survivors keep bleeding after the virus fades.',
    short: 'Враги сходят с ума и рвут друг друга.',
    locked: true,
    chargeNeed: 650,
    color: 0xff2222,
    cssColor: '#ff4444',
    accent: 0x8a2a1e,
  },
  {
    id: 'deadhand',
    name: 'Удар с орбиты',
    epithet: 'ORBITAL DELETION',
    desc: 'Launch a missile at each marked target. A direct hit destroys the target or takes a quarter of a boss’s health.',
    short: 'Запускает град из самонаводящихся ракет.',
    chargeNeed: 1200,
    color: 0xffe9a8,
    cssColor: '#ffe9a8',
    accent: 0xa8841e, // hazard yellow — the orbital strike liveries
  },
  {
    id: 'waltz',
    name: 'Фазовый рывок',
    epithet: 'EXECUTION CHAIN',
    desc: 'Blink between up to 12 enemies, executing each in a single stroke. You cannot be touched during a jump.',
    short: 'Серия телепортаций с ударами по ближайшим целям.',
    locked: true,
    chargeNeed: 800,
    color: 0xff9a3c,
    cssColor: '#ff9a3c',
    accent: 0xa8841e,
  },
  {
    id: 'grasp',
    name: 'Сингулярность',
    epithet: 'SINGULARITY',
    desc: 'Open a black sphere at the heart of the room: it drags everything in, crushes it, and ejects the remains as a shockwave of gore.',
    short: 'Гравитационное поле стягивает и сжимает противников.',
    locked: true,
    chargeNeed: 950,
    color: 0x9a4ae0,
    cssColor: '#b06af0',
    accent: 0x5a3c8a,
  },
  {
    id: 'casket',
    name: 'Десантная турель',
    epithet: 'WAR ENGINE',
    desc: 'An automated turret drops from orbit and fights beside you for 20 seconds, drawing fury and answering it with twin cannons.',
    short: 'Боевая машина падает с орбиты и дерётся рядом.',
    locked: true,
    chargeNeed: 850,
    color: 0x8adfff,
    cssColor: '#8adfff',
    accent: 0x2f6096,
  },
  {
    id: 'pyre',
    name: 'Термоволна',
    epithet: 'FLAME PURGE',
    desc: 'A ring of white fire expands from your feet, igniting all it touches. The burning spread, and the burning ground, remain.',
    short: 'Кольцо огня сжигает всё, чего коснётся.',
    locked: true,
    chargeNeed: 750,
    color: 0xfff3c4,
    cssColor: '#fff3c4',
    accent: 0xa8841e,
  },
];

export function ultimateById(id: UltimateId): UltimateDef {
  const def = ULTIMATES.find((u) => u.id === id);
  if (!def) throw new Error(`unknown ultimate: ${id}`);
  return def;
}

/** Power scaling for reserve modules. */
export const TIER_MULT = [1, 1.6, 2.5];
