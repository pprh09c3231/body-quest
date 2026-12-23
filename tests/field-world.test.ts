import 'fake-indexeddb/auto';
import { deleteDB } from 'idb';
import { expect, it } from 'vitest';
import { areaAt, coordinate, createField, fieldMap, stepField, type FieldState, validateField } from '../src/field/world';
import { openSaveRepository } from '../src/save/repository';

function at(x: number, y: number, seed = 42) {
  const field = createField(seed);
  field.position = { x, y };
  field.explored = [...new Set([...field.explored, coordinate(field.position)])];
  return field;
}

it('has stable entrances and a bridge between base and town', () => {
  let field = createField(42);
  expect(areaAt(field.position)).toBe('base');
  for (let index = 0; index < 22; index++) {
    field = stepField(field, 'right').field;
  }
  expect(field.position).toEqual(fieldMap.town);
  expect(areaAt(field.position)).toBe('town');
  expect(field.steps).toBe(22);
  expect(field.explored).toContain('15,6');
  expect(validateField(field)).toEqual(field);
});

it('keeps separate terrain counters and saves the RNG used by the encounter', () => {
  const original = at(5, 6);
  original.encounter = { road: { remaining: 2 }, grass: { remaining: 1 } };
  const road = stepField(original, 'right').field;
  expect(road.encounter.road?.remaining).toBe(1);
  expect(road.encounter.grass?.remaining).toBe(1);
  const first = stepField(road, 'down');
  const replay = stepField(validateField(JSON.parse(JSON.stringify(road))), 'down');
  expect(first).toEqual(replay);
  expect(first.encounter).toBe(true);
  expect(first.field.encounter.grass).toBeUndefined();
  expect(first.field.encounter.road?.remaining).toBe(1);
});

it('protects the final Holy Water step, preserves the encounter countdown, and does not count blocked steps', () => {
  const field = at(14, 5);
  field.holySteps = 1;
  field.encounter.road = { remaining: 1 };
  expect(stepField(field, 'right').field).toBe(field);
  const protectedStep = stepField(field, 'down');
  expect(protectedStep.protectionEnded).toBe(true);
  expect(protectedStep.encounter).toBe(false);
  expect(protectedStep.field.holySteps).toBe(0);
  const bridge = stepField(protectedStep.field, 'right');
  expect(bridge.encounter).toBe(false);
  expect(stepField(bridge.field, 'right').encounter).toBe(true);
});

it('saves encounter position and combat together and consumes field items atomically', async () => {
  const name = 'bodyquest-field-test';
  let repo = await openSaveRepository(name);
  try {
    const old = await repo.initialize();
    const { field: omitted, ...v6 } = old;
    const migrated = await repo.restoreBackup(JSON.stringify({ ...v6, schemaVersion: 6, tp: 9, gold: 321 }));
    expect(migrated).toMatchObject({ schemaVersion: 9, tp: 9, gold: 321, field: { position: fieldMap.start } });
    const field: FieldState = at(5, 6, 42);
    field.encounter.road = { remaining: 1 };
    await repo.save((current) => ({
      ...current, field, inventory: { ...current.inventory, item: { ...current.inventory.item, 'holy-water': 2 } },
    }));
    expect((await repo.useFieldItem('holy-water')).field.holySteps).toBe(200);
    expect(await repo.useFieldItem('holy-water')).toMatchObject({ inventory: { item: { 'holy-water': 0 } }, field: { holySteps: 200 } });
    const safe = await repo.fieldStep('right', 10000);
    expect(safe.field.holySteps).toBe(199);
    await repo.save((current) => ({ ...current, field }));
    const encounter = await repo.fieldStep('right', 16000);
    expect(encounter.battle?.id).toBe(encounter.field.battleId);
    repo.close();
    repo = await openSaveRepository(name);
    expect((await repo.initialize()).field.position).toEqual({ x: 6, y: 6 });
    await expect(repo.useFieldItem('return-stone')).rejects.toThrow('戦闘中');
    await repo.save((current) => ({ ...current, battle: null, field: { ...current.field, battleId: null } }));
    const returned = await repo.useFieldItem('return-stone');
    expect(returned).toMatchObject({ field: { position: fieldMap.start }, inventory: { item: { 'return-stone': 0 } } });
  } finally {
    repo.close();
    await deleteDB(name);
  }
});
