import { t } from '../i18n';
// Ultimate definitions (DESIGN.md §5.5). Runtime behavior lives in game/ultimates.ts;
// this module is pure data so the roster can grow without engine changes.

export const WINDUP_SECONDS = 0.4;
export const OVERCHARGE = { startup: 1, duration: 13, radius: 1.15, rpm: 800, damageScale: 0.4 } as const;

export type UltimateId =
  'overload' | 'gravelight' | 'quiet-word' | 'red-choir' | 'deadhand' | 'waltz' | 'grasp' | 'casket' | 'pyre';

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
  return t(u.chargeNeed <= 750 ? 'ability.fast' : u.chargeNeed <= 1000 ? 'ability.medium' : 'ability.slow');
}

export const ULTIMATES: UltimateDef[] = [
  {
    id: 'overload',
    get name() {
      return t('ability.overload');
    },
    get epithet() {
      return t('details.overload');
    },
    get desc() {
      return t('details.overloadText', { seconds: OVERCHARGE.duration, rpm: OVERCHARGE.rpm });
    },
    get short() {
      return t('ability.overloadHint');
    },
    chargeNeed: 950,
    recoverySeconds: 16,
    color: 0x4aa0ff,
    cssColor: '#4aa0ff',
    accent: 0x2f6096, // cobalt livery
  },
  {
    id: 'gravelight',
    get name() {
      return t('ability.gravelight');
    },
    get epithet() {
      return t('details.gravelight');
    },
    get desc() {
      return t('details.gravelightText');
    },
    get short() {
      return t('ability.gravelightHint');
    },
    locked: true,
    chargeNeed: 700,
    color: 0x66ff88,
    cssColor: '#66ff88',
    accent: 0x2f6096, // cobalt livery
  },
  {
    id: 'quiet-word',
    get name() {
      return t('ability.quiet-word');
    },
    get epithet() {
      return t('details.quiet-word');
    },
    get desc() {
      return t('details.quiet-wordText');
    },
    get short() {
      return t('ability.quiet-wordHint');
    },
    locked: true,
    chargeNeed: 1000,
    color: 0xb8c4ff,
    cssColor: '#b8c4ff',
    accent: 0x2f6096,
  },
  {
    id: 'red-choir',
    get name() {
      return t('ability.red-choir');
    },
    get epithet() {
      return t('details.red-choir');
    },
    get desc() {
      return t('details.red-choirText');
    },
    get short() {
      return t('ability.red-choirHint');
    },
    locked: true,
    chargeNeed: 650,
    color: 0xff2222,
    cssColor: '#ff4444',
    accent: 0x8a2a1e,
  },
  {
    id: 'deadhand',
    get name() {
      return t('ability.deadhand');
    },
    get epithet() {
      return t('details.deadhand');
    },
    get desc() {
      return t('details.deadhandText');
    },
    get short() {
      return t('ability.deadhandHint');
    },
    chargeNeed: 1200,
    color: 0xffe9a8,
    cssColor: '#ffe9a8',
    accent: 0xa8841e, // hazard yellow — missile pack livery
  },
  {
    id: 'waltz',
    get name() {
      return t('ability.waltz');
    },
    get epithet() {
      return t('details.waltz');
    },
    get desc() {
      return t('details.waltzText');
    },
    get short() {
      return t('ability.waltzHint');
    },
    locked: true,
    chargeNeed: 800,
    color: 0xff9a3c,
    cssColor: '#ff9a3c',
    accent: 0xa8841e,
  },
  {
    id: 'grasp',
    get name() {
      return t('ability.grasp');
    },
    get epithet() {
      return t('details.grasp');
    },
    get desc() {
      return t('details.graspText');
    },
    get short() {
      return t('ability.graspHint');
    },
    locked: true,
    chargeNeed: 950,
    color: 0x9a4ae0,
    cssColor: '#b06af0',
    accent: 0x5a3c8a,
  },
  {
    id: 'casket',
    get name() {
      return t('ability.casket');
    },
    get epithet() {
      return t('details.casket');
    },
    get desc() {
      return t('details.casketText');
    },
    get short() {
      return t('ability.casketHint');
    },
    locked: true,
    chargeNeed: 850,
    color: 0x8adfff,
    cssColor: '#8adfff',
    accent: 0x2f6096,
  },
  {
    id: 'pyre',
    get name() {
      return t('ability.pyre');
    },
    get epithet() {
      return t('details.pyre');
    },
    get desc() {
      return t('details.pyreText');
    },
    get short() {
      return t('ability.pyreHint');
    },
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
