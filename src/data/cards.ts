import { t, type TextId } from '../i18n';
// Per-run ranks are part of the room checkpoint. Neither a stale choice nor
// a duplicated input may grant a one-off effect twice.
export type Rarity = 'common' | 'honed' | 'consecrated' | 'forbidden';
export const RARITY_LABEL: Record<Rarity, string> = {
  get common() {
    return t('upgrade.common');
  },
  get honed() {
    return t('upgrade.honed');
  },
  get consecrated() {
    return t('upgrade.consecrated');
  },
  get forbidden() {
    return t('upgrade.forbidden');
  },
};
const RARITY_WEIGHT: Record<Rarity, number> = {
  common: 100,
  honed: 72,
  consecrated: 44,
  forbidden: 28,
};
export const LEVEL_DAMAGE = 1;

export interface PlayerStats {
  maxHp: number;
  damage: number;
  fireRate: number;
  moveSpeed: number;
  multishot: number;
  pierce: number;
  ricochet: number;
  burnDps: number;
  lifesteal: number;
  critChance: number;
  chargeRateBonus: number;
  openingBonus: number;
  finisherBonus: number;
  guardHits: number;
  emergencyHeal: number;
}
export interface CardContext {
  stats: PlayerStats;
  ranks: Record<string, number>;
  heal(amount: number): void;
}
export interface CardDef {
  id: string;
  name: string;
  desc: string;
  rarity: Rarity;
  group: 'attack' | 'support';
  cap: number;
  available(c: CardContext): boolean;
  apply(c: CardContext): void;
}

function card(
  id: string,
  group: CardDef['group'],
  rarity: Rarity,
  cap: number,
  name: TextId,
  desc: TextId,
  install?: (s: PlayerStats, c: CardContext) => void,
): CardDef {
  const available = (c: CardContext) => (c.ranks[id] ?? 0) < cap;
  return {
    id,
    group,
    rarity,
    cap,
    get name() {
      return t(name);
    },
    get desc() {
      return t(desc);
    },
    available,
    apply(c) {
      if (!available(c)) return;
      c.ranks[id] = (c.ranks[id] ?? 0) + 1;
      install?.(c.stats, c);
    },
  };
}

export const CARDS: CardDef[] = [
  card('sharpened', 'attack', 'common', 3, 'card.sharpened', 'card.sharpenedHint', (s) => {
    s.damage += 3;
  }),
  card('litany', 'attack', 'common', 3, 'card.litany', 'card.litanyHint', (s) => {
    s.fireRate += 0.3;
  }),
  card('crit', 'attack', 'honed', 3, 'card.crit', 'card.critHint', (s) => {
    s.critChance += 0.1;
  }),
  card('pierce', 'attack', 'honed', 1, 'card.pierce', 'card.pierceHint', (s) => {
    s.pierce = 1;
  }),
  card('ricochet', 'attack', 'consecrated', 1, 'card.ricochet', 'card.ricochetHint', (s) => {
    s.ricochet = 1;
  }),
  card('burn', 'attack', 'honed', 1, 'card.burn', 'card.burnHint', (s) => {
    s.burnDps = 6;
  }),
  card('split', 'attack', 'consecrated', 2, 'card.split', 'card.splitHint', (s) => {
    s.multishot++;
  }),
  card('opening', 'attack', 'honed', 1, 'card.opening', 'card.openingHint', (s) => {
    s.openingBonus = 0.25;
  }),
  card('finisher', 'attack', 'honed', 1, 'card.finisher', 'card.finisherHint', (s) => {
    s.finisherBonus = 0.4;
  }),
  card('plate', 'support', 'common', 3, 'card.plate', 'card.plateHint', (s, c) => {
    s.maxHp += 18;
    c.heal(25);
  }),
  card('sabatons', 'support', 'common', 2, 'card.sabatons', 'card.sabatonsHint', (s) => {
    s.moveSpeed += 0.5;
  }),
  card('whetted', 'support', 'honed', 2, 'card.whetted', 'card.whettedHint', (s) => {
    s.chargeRateBonus += 0.12;
  }),
  // The acquired rank itself is a ticket. Spending it survives room retries.
  card('rebirth', 'support', 'consecrated', 1, 'card.rebirth', 'card.rebirthHint'),
  card('leech', 'support', 'forbidden', 1, 'card.leech', 'card.leechHint', (s) => {
    s.lifesteal = 0.01;
  }),
  card('guard', 'support', 'honed', 2, 'card.guard', 'card.guardHint', (s) => {
    s.guardHits++;
  }),
  card('adrenal', 'support', 'consecrated', 2, 'card.adrenal', 'card.adrenalHint', (s) => {
    s.emergencyHeal += 12;
  }),
];

// Draw a combat and a support option while both are available, then a flex
// slot from the full remaining pool. Shuffle to keep keyboard picks unbiased.
export function rollCards(n: number, ctx: CardContext, rand: () => number): CardDef[] {
  const pool = CARDS.filter((c) => c.available(ctx));
  const out: CardDef[] = [];
  while (out.length < n && pool.length) {
    const group = n < 2 ? undefined : (['attack', 'support'] as const)[out.length];
    const matching = group && pool.filter((c) => c.group === group);
    const candidates = matching?.length ? matching : pool;
    let r = rand() * candidates.reduce((sum, c) => sum + RARITY_WEIGHT[c.rarity], 0);
    const next = candidates.find((c) => (r -= RARITY_WEIGHT[c.rarity]) <= 0) ?? candidates[0];
    pool.splice(pool.indexOf(next), 1);
    const i = Math.floor(rand() * (out.length + 1));
    out.splice(i, 0, next);
  }
  return out;
}
