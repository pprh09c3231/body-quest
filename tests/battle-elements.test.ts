import { expect, it } from 'vitest';
import { elementMultiplier, elements } from '../src/battle/elements';
import { damage } from '../src/battle/mechanics';
import { characterTypes } from '../src/sphere/stats';

it('evaluates all 49 attack and defense combinations', () => {
  const rows = [
    [1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1.5, 1, 0.5, 1, 1],
    [1, 0.5, 1, 1.5, 1, 1, 1],
    [1, 1, 0.5, 1, 1.5, 1, 1],
    [1, 1.5, 1, 0.5, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1.5],
    [1, 1, 1, 1, 1, 1.5, 1],
  ];
  expect(elements.map((attack) => elements.map((defense) => elementMultiplier(attack, defense)))).toEqual(rows);
});

it('applies elemental advantage, critical hit and guard with only one final rounding', () => {
  const attacker = characterTypes[0]!.base;
  const defender = characterTypes[1]!.base;
  expect(damage(attacker, defender, {
    type: 'physical', power: 1.5, critical: true, guarding: true, attackElement: 'water', defenseElement: 'fire',
  })).toBe(14);
});
