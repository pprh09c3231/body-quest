import { expect, it, vi } from 'vitest';
import { criticalChance, damage, escapeChance, heal, hitChance } from '../src/battle/mechanics';
import { orderRound } from '../src/battle/turn-order';
import { characterTypes } from '../src/sphere/stats';

const attacker = characterTypes.find(({ id }) => id === 'attacker')!.base;
const tank = characterTypes.find(({ id }) => id === 'tank')!.base;
const healer = characterTypes.find(({ id }) => id === 'healer')!.base;

it('applies physical and magical defense, critical and guard before flooring', () => {
  expect(damage(attacker, tank, { type: 'physical', power: 1, critical: false, guarding: false })).toBe(0);
  expect(damage(attacker, tank, { type: 'physical', power: 1.5, critical: true, guarding: true })).toBe(9);
  expect(damage(healer, tank, { type: 'magic', power: 1, critical: false, guarding: false })).toBe(20);
});

it('clamps hit, critical and healing and increments capped escape chance', () => {
  expect(hitChance(attacker, tank)).toBe(93.2);
  expect(hitChance({ ...attacker, hit: 200 }, tank)).toBe(100);
  expect(criticalChance({ ...attacker, crt: 110 })).toBe(100);
  expect(heal(healer, attacker, 80, 1)).toBe(20);
  expect(heal(healer, attacker, 0, 1)).toBe(33);
  expect(escapeChance(1, 10, 1)).toBe(35);
  expect(escapeChance(10, 1, 4)).toBe(95);
});

it('sorts by speed, excludes KO units and draws randomness only for ties', () => {
  const draw = vi.fn(() => 0);
  expect(orderRound([
    { id: 'slow', speed: 1, hp: 1 }, { id: 'fast', speed: 10, hp: 1 },
    { id: 'tied', speed: 10, hp: 1 }, { id: 'ko', speed: 20, hp: 0 },
  ], draw)).toEqual(['tied', 'fast', 'slow']);
  expect(draw).toHaveBeenCalledExactlyOnceWith(2);
});
