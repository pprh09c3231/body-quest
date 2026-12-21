import economy from '../../data/economy.json';
import { goldLimit } from '../core/initial-state';

export const economyRules = economy;

export function sellGold(internalGold: number) {
  if (!Number.isSafeInteger(internalGold) || internalGold < 0) throw new Error('売価の元になる価格が不正です。');
  return Math.floor(internalGold * economy.sellRate);
}

export function creditGold(gold: number, reward: number, bonuses: readonly number[] = []) {
  const boost = Math.min(100, Math.max(0, bonuses.reduce((sum, value) => sum + value, 0)));
  return Math.min(goldLimit, gold + Math.floor(reward * (100 + boost) / 100));
}

export function drawDrop<T>(entries: readonly { item: T; percent: number }[], roll: number, bonuses: readonly number[] = []): T | undefined {
  if (!Number.isFinite(roll) || roll < 0 || roll >= 1) throw new Error('ドロップ抽選値が不正です。');
  if (entries.some(({ percent }) => !Number.isFinite(percent) || percent < 0 || percent > 100)) {
    throw new Error('ドロップ率が不正です。');
  }
  const multiplier = 1 + Math.min(100, Math.max(0, bonuses.reduce((sum, value) => sum + value, 0))) / 100;
  const total = entries.reduce((sum, { percent }) => sum + percent, 0);
  if (!total) return;
  // When the boosted total crosses 100%, draw on the base weights so normalization
  // cannot introduce a tiny rounding-induced no-drop interval.
  const normalized = multiplier * total > 100;
  let remaining = roll * (normalized ? total : 100);
  for (const { item, percent } of entries) {
    remaining -= normalized ? percent : percent * multiplier;
    if (remaining < 0) return item;
  }
}

export type WeaponClass = 'one-handed-sword' | 'staff' | 'tome' | 'two-handed-sword' | 'fists';
export function canUseShield(weapon: WeaponClass | undefined) {
  return weapon !== 'two-handed-sword' && weapon !== 'fists';
}
