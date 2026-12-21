import 'fake-indexeddb/auto';
import { deleteDB } from 'idb';
import { expect, it } from 'vitest';
import { act, opponent, startBattle } from '../src/battle/battle';
import { createGrowth } from '../src/sphere/board';
import { applyMarket, createInventory, grantPracticeDrops, totalStats, type Market } from '../src/inventory/store';
import { openSaveRepository } from '../src/save/repository';

function fresh(): Market {
  const growth = createGrowth();
  return { inventory: createInventory(growth), growth, gold: 500 };
}

it('changes four equipment slots using shared ownership and automatically removes an incompatible shield', () => {
  let state = fresh();
  state.gold = 2000;
  expect(totalStats(state, 'attacker').atk).toBe(33);
  expect(totalStats(state, 'healer').mp).toBe(33);
  expect(state.growth.members.healer?.mp).toBe(30);
  expect(() => applyMarket(state, { kind: 'equip', memberId: 'tank', slot: 'weapon', id: 'copper-greatsword' })).toThrow('空いている');
  state = applyMarket(state, { kind: 'buy', category: 'equipment', id: 'copper-greatsword', quantity: 1 });
  state = applyMarket(state, { kind: 'equip', memberId: 'tank', slot: 'weapon', id: 'copper-greatsword' });
  expect(state.inventory.loadouts.tank?.shield).toBeUndefined();
  expect(state.inventory.equipment['wooden-shield']).toBe(1);
  expect(() => applyMarket(state, { kind: 'equip', memberId: 'tank', slot: 'shield', id: 'wooden-shield' })).toThrow('同時');
});

it('uses the purchase and sale prices, caps quantities, and buys back once', () => {
  const source = fresh();
  const purchased = applyMarket(source, { kind: 'buy', category: 'item', id: 'herb', quantity: 2 });
  expect(purchased.gold).toBe(460);
  expect(purchased.inventory.item.herb).toBe(12);
  expect(source.inventory.item.herb).toBe(10);
  expect(() => applyMarket(purchased, { kind: 'sell', category: 'equipment', id: 'copper-sword', quantity: 1 })).toThrow('装備中');
  const locked = applyMarket(purchased, { kind: 'lock', id: 'copper-sword' });
  expect(() => applyMarket(locked, { kind: 'sell', category: 'equipment', id: 'copper-sword', quantity: 1 })).toThrow('ロック');
  const sold = applyMarket(purchased, { kind: 'sell', category: 'item', id: 'herb', quantity: 3 });
  expect(sold.gold).toBe(490);
  const action = { kind: 'buyback', index: 0, expected: sold.inventory.buyback[0]! } as const;
  const boughtBack = applyMarket(sold, action);
  expect(boughtBack.gold).toBe(460);
  expect(boughtBack.inventory.item.herb).toBe(12);
  expect(() => applyMarket(boughtBack, action)).toThrow('更新');
});

it('draws equipment, items and spheres independently without exceeding a stack limit', () => {
  const state = fresh();
  state.inventory.item.herb = 999;
  expect(grantPracticeDrops(state, () => 0)).toEqual(['銅片手剣', 'HPスフィア（小）']);
  expect(state.inventory.item.herb).toBe(999);
  expect(state.inventory.equipment['copper-sword']).toBe(2);
  expect(state.growth.inventory['hp-small']).toBe(2);
});

it('uses items as an action even when sealed and revives without acting this round', () => {
  const source = fresh();
  const state = startBattle(source.growth, 'debug', 42, 'standard', undefined, source.inventory);
  const attacker = state.allies.find(({ id }) => id === 'attacker')!;
  const healer = state.allies.find(({ id }) => id === 'healer')!;
  attacker.effects = [{ id: 'seal', amount: 1, duration: 3 }];
  healer.hp = 0;
  const revived = act(state, { kind: 'item', id: 'revival-medicine', target: 'healer' });
  expect(revived.spentItem).toBe('revival-medicine');
  expect(revived.allies.find(({ id }) => id === 'healer')?.hp).toBe(27);
  expect(revived.order[revived.turn]).toBe(opponent.id);
});

it('saves a single item debit and the next turn atomically under a retry', async () => {
  const name = 'bodyquest-market-test';
  const repo = await openSaveRepository(name);
  try {
    await repo.initialize();
    const begun = await repo.beginBattle('4c323f96-ac70-4d9a-bbae-76dfbccace42', 42);
    const battle = begun.battle!;
    const command = { kind: 'item', id: 'herb', target: 'attacker' } as const;
    const results = await Promise.allSettled([
      repo.battleAction(battle.id, battle.revision, command), repo.battleAction(battle.id, battle.revision, command),
    ]);
    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(await repo.load()).toMatchObject({ gold: 500, inventory: { item: { herb: 9 } }, battle: { revision: 1 } });
  } finally {
    repo.close();
    await deleteDB(name);
  }
});
