import { t } from '../i18n';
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
    get name() {
      return t('trait.runandgun');
    },
    get short() {
      return t('trait.runandgunHint');
    },
    cssColor: '#e8a13c',
  },
  {
    id: 'twinbarrel',
    get name() {
      return t('trait.twinbarrel');
    },
    get short() {
      return t('trait.twinbarrelHint');
    },
    cssColor: '#c8503c',
  },
];
