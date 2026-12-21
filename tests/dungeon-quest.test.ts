import { expect, it } from 'vitest';
import { damageFloor, markOnce } from '../src/field/dungeon-rules';
import { beginQuest, canCompleteQuest, recordQuestEvent, reportQuest, type Objective } from '../src/quest/progress';

it('holds living units at one HP and leaves fallen units unchanged on damage tiles', () => {
  expect(damageFloor(50, 100)).toBe(45);
  expect(damageFloor(3, 100)).toBe(1);
  expect(damageFloor(1, 100)).toBe(1);
  expect(damageFloor(0, 100)).toBe(0);
});

it('marks the same chest or checkpoint only once', () => {
  const first = markOnce([], 'a');
  expect(first).toEqual(['a']);
  expect(markOnce(first, 'a')).toBe(first);
});

it('counts matching kills after acceptance, caps progress, and reports only once', () => {
  const objective: Objective = { kind: 'defeat', enemyId: 'slime', quantity: 1 };
  const accepted = beginQuest();
  expect(canCompleteQuest(accepted, objective, {})).toBe(false);
  expect(recordQuestEvent(accepted, objective, { kind: 'defeat', enemyId: 'other' })).toBe(accepted);
  const ready = recordQuestEvent(accepted, objective, { kind: 'defeat', enemyId: 'slime' });
  const completed = reportQuest(ready, objective, {});
  expect(completed.status).toBe('completed');
  expect(() => reportQuest(completed, objective, {})).toThrow();
});

it('allows items owned before accepting a collection quest', () => {
  const objective: Objective = { kind: 'collect', itemId: 'herb', quantity: 2 };
  expect(canCompleteQuest(beginQuest(), objective, { herb: 2 })).toBe(true);
  expect(canCompleteQuest(beginQuest(), objective, { herb: 1 })).toBe(false);
});
