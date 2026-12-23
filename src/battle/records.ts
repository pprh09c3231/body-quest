import { defaultDebuffResistance } from './advanced';
import { elements, elementMultiplier } from './elements';
import { battleEnemy } from './battle';
import type { BattleRecord } from './save';

export function bestiary(identified: readonly string[]) {
  return [battleEnemy(), battleEnemy(true)].map(({ id, name, stats, gold }) => ({
    id, name, details: identified.includes(id) ? { stats, gold, multipliers: elements.map((element) => elementMultiplier(element, 'none')), debuffResistance: defaultDebuffResistance } : undefined,
  }));
}

export function summarizeBattles(history: readonly BattleRecord[]) {
  const results = { victory: 0, defeat: 0, escaped: 0 };
  const rounds = history.reduce((sum, entry) => {
    results[entry.outcome]++;
    return sum + entry.round;
  }, 0);
  return { ...results, rounds, averageRounds: history.length ? rounds / history.length : 0 };
}
