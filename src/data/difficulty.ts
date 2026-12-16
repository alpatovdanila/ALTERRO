import { t } from '../i18n';
export const difficulties = {
  normal: {
    get label() {
      return t('difficulty.normal');
    },
    get hint() {
      return t('difficulty.normalHint');
    },
    speed: 1,
    shotSpeed: 1,
    cooldown: 1,
    lead: 0,
    damage: 1,
    minHit: 0,
    wave: 1,
    reinforce: 2,
    charge: 1,
    healing: 1,
    warning: 0,
    interval: 0,
    radius: 0,
    artilleryDamage: 0,
  },
  hard: {
    get label() {
      return t('difficulty.hard');
    },
    get hint() {
      return t('difficulty.hardHint');
    },
    speed: 1.15,
    shotSpeed: 1.14,
    cooldown: 0.86,
    lead: 0.44,
    damage: 1.23,
    minHit: 30,
    wave: 1.09,
    reinforce: 3,
    charge: 0.89,
    healing: 0.64,
    warning: 1.38,
    interval: 3.8,
    radius: 2.22,
    artilleryDamage: 34,
  },
  nightmare: {
    get label() {
      return t('difficulty.nightmare');
    },
    get hint() {
      return t('difficulty.nightmareHint');
    },
    speed: 1.28,
    shotSpeed: 1.26,
    cooldown: 0.76,
    lead: 0.78,
    damage: 1.53,
    minHit: 53,
    wave: 1.18,
    reinforce: 4,
    charge: 0.72,
    healing: 0.38,
    warning: 1.1,
    interval: 2.85,
    radius: 2.44,
    artilleryDamage: 55,
  },
} as const;
export type Difficulty = keyof typeof difficulties;
export const modes = Object.keys(difficulties) as Difficulty[];
