// Per-run ranks are part of the room checkpoint. Neither a stale choice nor
// a duplicated input may grant a one-off effect twice.
export type Rarity = 'common' | 'honed' | 'consecrated' | 'forbidden';
export const RARITY_LABEL: Record<Rarity, string> = {
  common: 'ШТАТНАЯ',
  honed: 'УСИЛЕННАЯ',
  consecrated: 'РЕДКАЯ',
  forbidden: 'ЭКСПЕРИМЕНТАЛЬНАЯ',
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
  name: string,
  desc: string,
  install?: (s: PlayerStats, c: CardContext) => void,
): CardDef {
  const available = (c: CardContext) => (c.ranks[id] ?? 0) < cap;
  return {
    id,
    group,
    rarity,
    cap,
    name,
    desc,
    available,
    apply(c) {
      if (!available(c)) return;
      c.ranks[id] = (c.ranks[id] ?? 0) + 1;
      install?.(c.stats, c);
    },
  };
}

export const CARDS: CardDef[] = [
  card('sharpened', 'attack', 'common', 3, 'Ударное ядро', '+3 к базовому урону выстрела.', (s) => {
    s.damage += 3;
  }),
  card(
    'litany',
    'attack',
    'common',
    3,
    'Быстрый затвор',
    '+0,3 залпа в секунду к базовому темпу стрельбы.',
    (s) => {
      s.fireRate += 0.3;
    },
  ),
  card(
    'crit',
    'attack',
    'honed',
    3,
    'Баллистический сканер',
    'Шанс нанести двойной урон растёт на 10% за ранг.',
    (s) => {
      s.critChance += 0.1;
    },
  ),
  card(
    'pierce',
    'attack',
    'honed',
    1,
    'Сквозной выстрел',
    'Пробивает одного врага. Сохраняет 70% урона.',
    (s) => {
      s.pierce = 1;
    },
  ),
  card(
    'ricochet',
    'attack',
    'consecrated',
    1,
    'Рикошет',
    'После попадания летит к соседней цели с 60% урона.',
    (s) => {
      s.ricochet = 1;
    },
  ),
  card(
    'burn',
    'attack',
    'honed',
    1,
    'Зажигательные снаряды',
    'Огонь наносит 6 урона в секунду. Каждое попадание продлевает горение до 3 секунд.',
    (s) => {
      s.burnDps = 6;
    },
  ),
  card(
    'split',
    'attack',
    'consecrated',
    2,
    'Расщепление',
    'Два снаряда по 70% урона вместо одного. На втором ранге — три по 52%.',
    (s) => {
      s.multishot++;
    },
  ),
  card(
    'opening',
    'attack',
    'honed',
    1,
    'Первый натиск',
    '+25% урона снарядов по целям со здоровьем выше 70%.',
    (s) => {
      s.openingBonus = 0.25;
    },
  ),
  card(
    'finisher',
    'attack',
    'honed',
    1,
    'Добивающий импульс',
    '+40% урона снарядов по целям со здоровьем ниже 30%.',
    (s) => {
      s.finisherBonus = 0.4;
    },
  ),
  card(
    'plate',
    'support',
    'common',
    3,
    'Усиленная броня',
    '+18 к запасу здоровья. Сразу восстанавливает 25 здоровья.',
    (s, c) => {
      s.maxHp += 18;
      c.heal(25);
    },
  ),
  card('sabatons', 'support', 'common', 2, 'Сервоприводы', '+0,5 м/с к скорости движения.', (s) => {
    s.moveSpeed += 0.5;
  }),
  card('whetted', 'support', 'honed', 2, 'Конденсатор', '+12% к базовой скорости зарядки суперспособности.', (s) => {
    s.chargeRateBonus += 0.12;
  }),
  // The acquired rank itself is a ticket. Spending it survives room retries.
  card(
    'rebirth',
    'support',
    'consecrated',
    1,
    'Полевой реаниматор',
    '+1 воскрешение с полным здоровьем до конца операции.',
  ),
  card(
    'leech',
    'support',
    'forbidden',
    1,
    'Регенератор',
    'Возвращает в виде здоровья 1% нанесённого оружием урона.',
    (s) => {
      s.lifesteal = 0.01;
    },
  ),
  card(
    'guard',
    'support',
    'honed',
    2,
    'Демпфер',
    '−40% урона от первого удара в секторе. На втором ранге защищает от двух ударов.',
    (s) => {
      s.guardHits++;
    },
  ),
  card(
    'adrenal',
    'support',
    'consecrated',
    2,
    'Автоинъектор',
    'Если после удара осталось менее 50% здоровья, лечит на 12 за ранг. Раз за сектор.',
    (s) => {
      s.emergencyHeal += 12;
    },
  ),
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
