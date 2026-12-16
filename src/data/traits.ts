// Permanent combat doctrines — chosen once before the descent, never traded.

export type TraitId = 'runandgun' | 'twinbarrel';

export interface TraitDef {
  id: TraitId;
  name: string;
  short: string;
  cssColor: string;
}

export const TRAITS: TraitDef[] = [
  {
    id: 'runandgun',
    name: 'Стрельба на бегу',
    short: 'Позволяет вести огонь в движении.',
    cssColor: '#e8a13c',
  },
  {
    id: 'twinbarrel',
    name: 'Двойной ствол',
    short: 'Два снаряда за выстрел.',
    cssColor: '#c8503c',
  },
];
