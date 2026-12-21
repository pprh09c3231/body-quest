import 'fake-indexeddb/auto';
import { deleteDB, openDB } from 'idb';
import { expect, it } from 'vitest';
import { act, currentFighter, opponent, startBattle, type Battle, type Command } from '../src/battle/battle';
import { settleBattle, validateBattle } from '../src/battle/save';
import { openSaveRepository } from '../src/save/repository';
import { createGrowth } from '../src/sphere/board';

const id = '4c323f96-ac70-4d9a-bbae-76dfbccace42';
const attack: Command = { kind: 'attack', target: opponent.id };
const guard: Command = { kind: 'guard' };

it('replays the exact same combat after serializing the order and RNG', () => {
  const growth = createGrowth();
  const result = act(startBattle(growth, id, 42), { kind: 'heavy-strike', target: opponent.id });
  expect(result.allies.find((unit) => unit.id === 'attacker')?.mp).toBe(13);
  expect(currentFighter(result)?.id).toBe('healer');
  const saved = validateBattle(JSON.parse(JSON.stringify(result)), growth)!;
  expect(act(saved, { kind: 'heal', target: 'attacker' })).toEqual(act(result, { kind: 'heal', target: 'attacker' }));
  expect(() => act(result, { kind: 'enemy' })).toThrow('行動順');
});

it('checks MP before acting and gives guard and defense buff their own lifetimes', () => {
  const growth = createGrowth();
  const noMp = startBattle(growth, id, 42, 'lowMp');
  expect(() => act(noMp, { kind: 'heavy-strike', target: opponent.id })).toThrow('MPが足りません');
  expect(noMp.revision).toBe(0);

  let battle = act(startBattle(growth, id, 42), guard);
  expect(battle.allies[0]?.guarding).toBe(true);
  battle = act(battle, guard);
  battle = act(battle, { kind: 'enemy' });
  expect(currentFighter(battle)?.id).toBe('tank');
  battle = act(battle, { kind: 'defense-up' });
  expect(battle.allies[1]?.defenseTurns).toBe(3);
  battle = act(battle, attack);
  expect(battle.allies[0]?.guarding).toBe(false);
  battle = act(battle, guard);
  battle = act(battle, { kind: 'enemy' });
  expect(act(battle, guard).allies[1]?.defenseTurns).toBe(2);
});

it('settles win, escape and defeat without mutating growth or TP', () => {
  const growth = createGrowth();
  const victory = act(startBattle(growth, id, 42, 'nearWin'), attack);
  expect(victory.result).toBe('victory');
  expect(settleBattle(victory, growth, 500).gold).toBe(520);
  const escaped = act(startBattle(growth, id, 42), { kind: 'escape' });
  expect(escaped.result).toBe('escaped');
  expect(settleBattle(escaped, growth, 500).gold).toBe(500);

  let losing: Battle = startBattle(growth, id, 42, 'lowHp');
  for (let i = 0; i < 50 && losing.result === 'ongoing'; i++) {
    const enemy = currentFighter(losing)?.id === opponent.id;
    losing = act(losing, enemy ? { kind: 'enemy' } : guard);
  }
  expect(losing.result).toBe('defeat');
  expect(settleBattle(losing, growth, 501)).toEqual({ growth, gold: 400 });
});

it('atomically writes and reloads battle actions and pays a winning action only once', async () => {
  const name = 'bodyquest-battle-test';
  let repository = await openSaveRepository(name);
  try {
    await repository.initialize();
    const source = await repository.beginBattle(id, 42);
    const db = await openDB(name);
    try {
      const history = await db.get('saves', 'latest');
      history.current.battle.enemies[0].hp = 1;
      await db.put('saves', history, 'latest');
    } finally {
      db.close();
    }
    repository.close();
    repository = await openSaveRepository(name);
    const restored = (await repository.initialize()).battle!;
    expect(restored.order).toEqual(source.battle?.order);
    expect(restored.rng).toBe(source.battle?.rng);
    const outcomes = await Promise.allSettled([
      repository.battleAction(restored.id, restored.revision, attack),
      repository.battleAction(restored.id, restored.revision, attack),
    ]);
    expect(outcomes.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(await repository.load()).toMatchObject({ tp: 0, gold: 520, battle: { result: 'victory' } });
    expect(await repository.closeBattle(id)).toMatchObject({ tp: 0, gold: 520, battle: null });
  } finally {
    repository.close();
    await deleteDB(name);
  }
});
