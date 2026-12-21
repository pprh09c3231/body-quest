import 'fake-indexeddb/auto';
import { deleteDB } from 'idb';
import { expect, it } from 'vitest';
import { act, currentFighter, startBattle, type Command } from '../src/battle/battle';
import { dungeonAction, dungeonMap, dungeonVictory, newDungeon, type DungeonLocation, type DungeonState } from '../src/field/dungeon';
import { createField } from '../src/field/world';
import { createInventory } from '../src/inventory/store';
import { openSaveRepository } from '../src/save/repository';
import { createGrowth } from '../src/sphere/board';

function sample(location?: DungeonLocation): DungeonState {
  const growth = createGrowth();
  const field = createField(42);
  field.holySteps = 200;
  const dungeon = newDungeon();
  if (location) {
    dungeon.location = location;
    dungeon.visited = [`${location.floor}:${location.x},${location.y}`];
  }
  return { growth, field, dungeon, inventory: createInventory(growth), gold: 500 };
}

it('opens a keyed door and hidden path only after the correct actions', () => {
  const closed = sample({ floor: 'B1', x: 6, y: 5 });
  expect(dungeonAction(closed, { kind: 'step', direction: 'right' }).state).toBe(closed);
  const key = dungeonAction(sample({ floor: 'B1', x: 3, y: 3 }), { kind: 'interact' }).state;
  closed.dungeon.flags = key.dungeon.flags;
  expect(dungeonAction(closed, { kind: 'step', direction: 'right' }).state.dungeon.flags).toContain('door');
  const hidden = sample({ floor: 'B1', x: 6, y: 8 });
  expect(dungeonAction(hidden, { kind: 'step', direction: 'right' }).state).toBe(hidden);
  hidden.dungeon.flags = dungeonAction(sample({ floor: 'B1', x: 5, y: 7 }), { kind: 'interact' }).state.dungeon.flags;
  expect(dungeonAction(hidden, { kind: 'step', direction: 'right' }).state.dungeon.flags).toContain('hidden');
});

it('uses trap, warp and checkpoint destinations and does not heal during transport', () => {
  const pit = dungeonAction(sample({ floor: 'B1', x: 10, y: 4 }), { kind: 'step', direction: 'right' });
  expect(pit.state.dungeon.location).toEqual({ floor: 'B2', x: 2, y: 7 });
  const warp = dungeonAction(sample({ floor: 'B1', x: 9, y: 3 }), { kind: 'step', direction: 'right' });
  expect(warp.state.dungeon.location).toEqual({ floor: 'B1', x: 11, y: 7 });
  const checkpoint = dungeonAction(sample({ floor: 'B2', x: 2, y: 5 }), { kind: 'step', direction: 'right' }).state;
  expect(checkpoint.dungeon.flags).toContain('checkpoint');
  checkpoint.growth.members.attacker!.hp = 7;
  const back = dungeonAction(checkpoint, { kind: 'entrance' }).state;
  const forward = dungeonAction(back, { kind: 'checkpoint' }).state;
  expect(forward.dungeon.location).toEqual(dungeonMap.checkPoint);
  expect(forward.growth.members.attacker!.hp).toBe(7);
});

it('grants treasure and the first boss prize once and counts boss quest wins after acceptance', () => {
  const chest = sample({ floor: 'B1', x: 4, y: 5 });
  const opened = dungeonAction(chest, { kind: 'interact' }).state;
  expect(opened.gold).toBe(550);
  expect(opened.inventory.item.herb).toBe(12);
  expect(() => dungeonAction(opened, { kind: 'interact' })).toThrow();
  dungeonVictory(opened, 'boss');
  expect(opened.inventory.equipment['antidote-ring']).toBe(1);
  dungeonVictory(opened, 'boss');
  expect(opened.inventory.equipment['antidote-ring']).toBe(1);
  let guild = dungeonAction(opened, { kind: 'accept', quest: 'main' }, true).state;
  expect(() => dungeonAction(guild, { kind: 'report', quest: 'main' }, true)).toThrow();
  dungeonVictory(guild, 'boss');
  guild = dungeonAction(guild, { kind: 'report', quest: 'main' }, true).state;
  expect(guild.dungeon.quest.main?.status).toBe('completed');
  const accepted = dungeonAction(guild, { kind: 'accept', quest: 'herbs' }, true).state;
  const paid = dungeonAction(accepted, { kind: 'report', quest: 'herbs' }, true).state;
  expect(paid.inventory.item.herb).toBe(9);
  expect(paid.gold).toBe(650);
  expect(() => dungeonAction(paid, { kind: 'report', quest: 'herbs' }, true)).toThrow();
});

it('uses a distinct boss and disallows escaping', () => {
  const state = sample();
  const boss = startBattle(state.growth, 'debug', 42, 'standard', undefined, state.inventory, true);
  expect(boss.enemies[0]?.id).toBe(dungeonMap.boss.id);
  expect(() => act(boss, { kind: 'escape' })).toThrow('ボス戦');
  expect(() => act(boss, { kind: 'item', id: 'smoke-ball' })).toThrow('ボス戦');
});

it('persists a boss encounter and only awards the first victory prize across rematches', async () => {
  const name = 'bodyquest-dungeon-test';
  let repo = await openSaveRepository(name);
  try {
    const save = await repo.initialize();
    await repo.save((current) => ({ ...current, dungeon: sample({ floor: 'B2', x: 11, y: 5 }).dungeon }));
    for (let win = 1; win <= 2; win++) {
      const started = (await repo.dungeon({ kind: 'interact' })).saved;
      expect(started.battle?.id).toBe(started.dungeon.fight?.id);
      repo.close();
      repo = await openSaveRepository(name);
      for (let i = 0; i < 100; i++) {
        const current = (await repo.load())!;
        const battle = current.battle!;
        if (battle.result !== 'ongoing') break;
        const command: Command = currentFighter(battle)?.id === dungeonMap.boss.id
          ? { kind: 'enemy' } : { kind: 'attack', target: dungeonMap.boss.id };
        await repo.battleAction(battle.id, battle.revision, command);
      }
      const resolved = (await repo.load())!;
      expect(resolved.battle?.result).toBe('victory');
      expect(resolved.dungeon.bossWins).toBe(win);
      expect(resolved.inventory.equipment['antidote-ring']).toBe(1);
      expect(resolved.gold).toBe(save.gold + win * 500);
      await repo.closeBattle(resolved.battle!.id);
    }
  } finally {
    repo.close();
    await deleteDB(name);
  }
});
