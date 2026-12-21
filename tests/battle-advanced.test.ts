import { expect, it } from 'vitest';
import { skillCatalog, skillRules, skillTargets, skillCost, statusLabels, executeAttack } from '../src/battle/advanced';
import { act, currentFighter, startBattle } from '../src/battle/battle';
import { chooseAction } from '../src/battle/tactics';
import { createGrowth } from '../src/sphere/board';

function arena(type: string, seed = 42) {
  return startBattle(createGrowth(), 'debug', seed, 'advanced', { type, defense: 'ice' });
}

it('maps all 117 active skills to commands and preserves all 28 passive/resistance references', () => {
  expect(skillRules.size).toBe(117);
  expect([...skillCatalog.values()].filter(({ kind }) => kind === 'passive')).toHaveLength(21);
  expect([...skillCatalog.values()].filter(({ kind }) => kind === 'resistance')).toHaveLength(7);
  for (const [id] of skillRules) {
    const entry = skillCatalog.get(id)!;
    const battle = arena(entry.characterType);
    const actor = currentFighter(battle)!;
    const target = skillTargets(battle, actor, id).find((unit) => !skillRules.get(id)?.transfer || unit !== actor);
    expect(target, id).toBeDefined();
    const next = act(battle, { kind: 'skill', id, target: target?.id, amount: 1 });
    expect(next.revision, id).toBe(1);
    expect(battle.revision).toBe(0);
  }
});

it('keeps free actions on the same combatant and keeps their effect on a complete miss', () => {
  let battle = arena('mage');
  const actor = currentFighter(battle)!;
  expect(skillCost(actor, 'mage-skill-19')).toBe(48);
  battle = act(battle, { kind: 'skill', id: 'mage-skill-19' });
  expect(currentFighter(battle)?.id).toBe(actor.id);
  const mage = currentFighter(battle)!;
  expect(mage.mp).toBe(actor.mp - 48);
  mage.stats.hit = 0;
  const next = act(battle, { kind: 'skill', id: 'fire', target: battle.enemies[0]!.id });
  expect(statusLabels(next.allies.find(({ id }) => id === actor.id)!)).toContain('連続魔');
});

it('consumes charges through a wall and allows the next hit after endurance to knock out', () => {
  const battle = arena('attacker');
  const attacker = currentFighter(battle)!;
  const target = battle.enemies[0]!;
  target.effects = [{ id: 'wall', amount: 1, duration: 0 }];
  target.learned = ['tank-skill-19'];
  target.hp = 1;
  attacker.effects = [{ id: 'fury', amount: 2, duration: 0 }];
  const log: string[] = [];
  executeAttack(battle, attacker, [target], skillRules.get('attacker-skill-14')!, () => 0, (line) => log.push(line));
  expect(log.some((line) => line.includes('BLOCK'))).toBe(true);
  expect(log.some((line) => line.includes('食いしばった'))).toBe(true);
  expect(target.hp).toBe(0);
  expect(attacker.effects?.some(({ id }) => id === 'fury')).toBe(false);
});

it('stops recoil at one HP and keeps manual and normal-only tactics distinct', () => {
  const battle = arena('fighter');
  const actor = currentFighter(battle)!;
  actor.hp = 1;
  expect(chooseAction(battle, actor, 'manual')).toBeUndefined();
  expect(chooseAction(battle, actor, 'normal')).toMatchObject({ kind: 'attack' });
  const next = act(battle, { kind: 'skill', id: 'fighter-skill-12', target: battle.enemies[0]!.id });
  expect(next.allies.find(({ id }) => id === actor.id)?.hp).toBe(1);
});
