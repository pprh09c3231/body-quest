import { expect, it } from 'vitest';
import items from '../data/items.json';
import { canUseShield, creditGold, drawDrop, economyRules, sellGold } from '../src/inventory/economy';

it('defines 35 distinct items and all initial item references', () => {
  const ids = new Set(items.map(({ id }) => id));
  expect(ids.size).toBe(35);
  expect(items).toHaveLength(35);
  for (const id of Object.keys(economyRules.initialItems)) expect(ids.has(id)).toBe(true);
  expect(economyRules.initialItems).toEqual({ herb: 10, 'mana-vial': 3, antidote: 3, 'revival-medicine': 2, 'return-stone': 1 });
  expect(items.find(({ id }) => id === 'life-stone')?.buyGold).toBeNull();
  expect(items.find(({ id }) => id === 'holy-water')).toMatchObject({ steps: 200, buyGold: 300 });
});

it('draws one equipment entry, keeps the no-drop interval, and normalizes boosted rates', () => {
  const entries = [{ item: 'common', percent: 5 }, { item: 'uncommon', percent: 2 }, { item: 'rare', percent: .5 }];
  expect(drawDrop(entries, .049)).toBe('common');
  expect(drawDrop(entries, .05)).toBe('uncommon');
  expect(drawDrop(entries, .071)).toBe('rare');
  expect(drawDrop(entries, .075)).toBeUndefined();
  expect(drawDrop(entries, .12, [60, 80])).toBe('uncommon');
  const large = [{ item: 'epic', percent: 40 }, { item: 'legendary', percent: 20 }];
  expect(drawDrop(large, .665, [100])).toBe('epic');
  expect(drawDrop(large, .67, [100])).toBe('legendary');
  expect(drawDrop(large, .999999, [100])).toBe('legendary');
});

it('caps gold and enforces shield compatibility', () => {
  expect(sellGold(300)).toBe(150);
  expect(creditGold(500, 20, [60, 80])).toBe(540);
  expect(creditGold(999999995, 20)).toBe(999999999);
  expect(['one-handed-sword', 'staff', 'tome'].map((kind) => canUseShield(kind as 'staff')))
    .toEqual([true, true, true]);
  expect(canUseShield('two-handed-sword')).toBe(false);
  expect(canUseShield('fists')).toBe(false);
});
