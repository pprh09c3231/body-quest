import { describe, expect, it } from 'vitest';
import { battleEnemy } from '../src/battle/battle';
import { readMetrics } from '../src/battle/metrics';
import { bestiary, summarizeBattles } from '../src/battle/records';
import { sampleTraining, trainingRecords } from '../src/training/records';

describe('records', () => {
  it('uses whole days and integer TP across a month boundary', () => {
    const history = sampleTraining('2024-03-03');
    const records = trainingRecords(history, '2024-02-29');
    expect(records.calendar).toHaveLength(29);
    expect(records.days.at(-1)?.date).toBe('2024-02-29');
    expect(records.monthCents).toBe(history.filter((row) => row.date.startsWith('2024-02')).reduce((sum, row) => sum + row.earnedCents, 0));
    expect(records.weekCents).toBe(history.filter((row) => row.date >= '2024-02-26').reduce((sum, row) => sum + row.earnedCents, 0));
  });

  it('reveals only identified enemies and summarizes legacy battles', () => {
    expect(bestiary([]).every((entry) => entry.details === undefined)).toBe(true);
    expect(bestiary([battleEnemy().id]).map((entry) => !!entry.details)).toEqual([true, false]);
    expect(summarizeBattles([{ id: 'old', outcome: 'victory', round: 4, log: [] }])).toEqual({
      victory: 1, defeat: 0, escaped: 0, rounds: 4, averageRounds: 4,
    });
    expect(readMetrics(undefined, ['attacker'])).toBeUndefined();
    expect(() => readMetrics({ attacker: { dealt: -1 } }, ['attacker'])).toThrow();
  });
});