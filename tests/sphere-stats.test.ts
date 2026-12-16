import { expect, it } from 'vitest';
import spheres from '../data/spheres.json';
import { calculateStats, characterTypes, clampResources } from '../src/sphere/stats';

it('defines seven unique types and the specified initial roster and spheres', () => {
  expect(new Set(characterTypes.map(({ id }) => id)).size).toBe(7);
  expect(new Set(characterTypes.map(({ initialSkill }) => initialSkill.id)).size).toBe(7);
  expect(characterTypes.filter(({ initial }) => initial).map(({ id }) => id))
    .toEqual(['attacker', 'tank', 'healer']);
  expect(spheres.initialInventory).toEqual({ 'hp-small': 1, 'atk-small': 1 });
});

it('adds activated stat bonuses without modifying base values or refilling resources', () => {
  const { base } = characterTypes[0]!;
  const grown = calculateStats(base, [
    { stat: 'hp', size: 'medium' }, { stat: 'mp', size: 'large' },
    { stat: 'hit', size: 'medium' }, { stat: 'crt', size: 'small' },
  ]);
  expect(grown).toEqual({ ...base, hp: 130, mp: 25, hit: 97, crt: 10.5 });
  expect(clampResources({ hp: 100, mp: 15 }, grown)).toEqual({ hp: 100, mp: 15 });
  expect(clampResources({ hp: 130, mp: 25 }, base)).toEqual({ hp: 100, mp: 15 });
  expect(base.hp).toBe(100);
});
