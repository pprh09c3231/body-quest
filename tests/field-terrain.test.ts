import { expect, it } from 'vitest';
import { consumeProtectedStep, encounterRange, moveOnGrid, type Terrain } from '../src/field/terrain';

it('moves one tile in four directions and blocks water, mountains and map edges', () => {
  const grid: Terrain[][] = [['mountain', 'bridge', 'grass'], ['road', 'town', 'water']];
  expect(moveOnGrid(grid, { x: 1, y: 1 }, 'up')).toEqual({ position: { x: 1, y: 0 }, terrain: 'bridge' });
  expect(moveOnGrid(grid, { x: 1, y: 1 }, 'left')).toEqual({ position: { x: 0, y: 1 }, terrain: 'road' });
  expect(moveOnGrid(grid, { x: 1, y: 1 }, 'right')).toBeUndefined();
  expect(moveOnGrid(grid, { x: 1, y: 1 }, 'down')).toBeUndefined();
  expect(moveOnGrid(grid, { x: 1, y: 0 }, 'left')).toBeUndefined();
});

it('uses specified encounter bounds and never encounters on bridge or town tiles', () => {
  expect(encounterRange('road')).toEqual({ min: 15, average: 40, max: 65 });
  expect(encounterRange('forest')).toEqual({ min: 5, average: 15, max: 25 });
  expect(encounterRange('dungeon')).toEqual({ min: 5, average: 20, max: 35 });
  for (const terrain of ['bridge', 'town', 'mountain', 'water'] as const) expect(encounterRange(terrain)).toBeUndefined();
});

it('protects exactly 200 successful steps, announces expiry on the last one and stays at zero', () => {
  let steps = 200;
  for (let index = 0; index < 200; index++) {
    const state = consumeProtectedStep(steps);
    expect(state.protected).toBe(true);
    expect(state.ended).toBe(index === 199);
    steps = state.remaining;
  }
  expect(consumeProtectedStep(steps)).toEqual({ protected: false, remaining: 0, ended: false });
});
