import characters from '../../data/characters.json';
import spheres from '../../data/spheres.json';

export const characterTypes = characters;
export type Stats = (typeof characters)[number]['base'];
export type Stat = keyof Stats;
export type Size = keyof typeof spheres.sizes;
export type StatBonus = { stat: Stat; size: Size };

const sizes: Size[] = ['small', 'medium', 'large'];

export function calculateStats(base: Stats, activatedBonuses: readonly StatBonus[]): Stats {
  const result = { ...base };
  for (const { stat, size } of activatedBonuses) {
    result[stat] += spheres.bonuses[stat][sizes.indexOf(size)]!;
  }
  return result;
}

export function clampResources(current: Pick<Stats, 'hp' | 'mp'>, stats: Stats) {
  return { hp: Math.min(current.hp, stats.hp), mp: Math.min(current.mp, stats.mp) };
}
