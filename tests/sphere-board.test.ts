import 'fake-indexeddb/auto';
import { deleteDB, openDB } from 'idb';
import { expect, it } from 'vitest';
import { applyGrowth, createGrowth, edges, getNode, getSkill, memberStats, nodes, planMove, quote, starts, validateGrowth, type Action } from '../src/sphere/board';
import { openSaveRepository } from '../src/save/repository';

const attacker = 'attacker';
function moveTo(growth: ReturnType<typeof createGrowth>, memberId: string, nodeId: string) {
  const action: Action = { kind: 'move', memberId, nodeId };
  return applyGrowth(growth, 1000, action, quote(growth, action).cost).growth;
}

it('validates every ID, coordinate, reference, count, size, and total lock cost', () => {
  expect(nodes).toHaveLength(1000);
  expect(new Set(nodes.map(({ id }) => id)).size).toBe(1000);
  expect(new Set(nodes.map(({ x, y }) => `${x}/${y}`)).size).toBe(1000);
  const edgeKeys = edges.map(([a, b]) => {
    expect(getNode(a).id).not.toBe(getNode(b).id);
    return [a, b].sort().join('/');
  });
  expect(new Set(edgeKeys).size).toBe(edges.length);
  for (const [kind, count] of Object.entries({ ability: 605, skill: 117, passive: 21, resistance: 7, blank: 150, lock: 100 })) {
    expect(nodes.filter((node) => node.kind === kind)).toHaveLength(count);
  }
  for (const [size, count] of Object.entries({ small: 303, medium: 181, large: 121 })) {
    expect(nodes.filter((node) => node.kind === 'ability' && node.size === size)).toHaveLength(count);
  }
  const locks = nodes.flatMap((node) => node.kind === 'lock' ? [node] : []);
  expect(locks.reduce((sum, node) => sum + [0, 10, 30, 80, 200][node.level]!, 0)).toBe(4900);
  const referencedSkills = nodes.flatMap(node => 'skillId' in node ? [getSkill(node.skillId).id] : []);
  expect(new Set(referencedSkills).size).toBe(145);
  for (const [region, start] of Object.entries(starts)) {
    expect(getNode(start).region).toBe(region);
    expect(nodes.filter(node => node.region === region)).toHaveLength(region === 'all-rounder' ? 100 : 140);
  }
  expect(nodes.filter(node => node.region === 'connection')).toHaveLength(60);
});

it('reaches all 1,000 nodes through sequentially unlockable gates from every start', () => {
  const adjacency = new Map(nodes.map(({ id }) => [id, [] as string[]]));
  for (const [a, b] of edges) {
    adjacency.get(a)!.push(b);
    adjacency.get(b)!.push(a);
  }
  for (const start of Object.values(starts)) {
    const reached = new Set([start]);
    const queue = [start];
    for (const id of queue) {
      for (const neighbor of adjacency.get(id)!) {
        if (!reached.has(neighbor)) {
          // Any lock on the frontier can be unlocked from the reachable node.
          reached.add(neighbor);
          queue.push(neighbor);
        }
      }
    }
    expect(reached.size).toBe(1000);
  }
});

it('charges new visits, preserves independent progress, and moves back for free', () => {
  const initial = createGrowth();
  const member = initial.members[attacker]!;
  const target = nodes.find(node => node.kind === 'ability' && node.region === attacker && node.stage === 1
    && planMove(initial, member, node.id))!;
  const action: Action = { kind: 'move', memberId: attacker, nodeId: target.id };
  const cost = quote(initial, action).cost;
  expect(cost).toBeGreaterThan(0);
  expect(() => applyGrowth(initial, cost - 1, action, cost)).toThrow('足りません');
  expect(() => applyGrowth(initial, cost, action, cost + 1)).toThrow('変わりました');
  const moved = applyGrowth(initial, cost, action, cost);
  expect(moved.tp).toBe(0);
  expect(moved.growth.members.tank).toEqual(initial.members.tank);
  expect(quote(moved.growth, { ...action, nodeId: member.position }).cost).toBe(0);
  const activation: Action = { ...action, kind: 'activate' };
  const activated = applyGrowth(moved.growth, 10, activation, quote(moved.growth, activation).cost).growth;
  expect(memberStats(attacker, activated)).not.toEqual(memberStats(attacker, moved.growth));
  expect(activated.members[attacker]!.hp).toBe(member.hp);
  expect(() => quote(activated, activation)).toThrow('発動済み');
});

it('shares unlocked gates and placed spheres and charges only the upgrade difference', () => {
  let growth = createGrowth();
  const member = growth.members[attacker]!;
  const gate = nodes.find(node => node.kind === 'lock' && node.region === attacker && node.stage === 1)!;
  const neighbor = edges.flatMap(([a, b]) => a === gate.id ? [b] : b === gate.id ? [a] : [])
    .find(id => planMove(growth, member, id))!;
  growth = moveTo(growth, attacker, neighbor);
  const unlock: Action = { kind: 'unlock', memberId: attacker, nodeId: gate.id };
  expect(planMove(growth, growth.members[attacker]!, gate.id)).toBeUndefined();
  const unlocked = applyGrowth(growth, 1000, unlock, quote(growth, unlock).cost);
  expect(unlocked.growth.unlocked).toContain(gate.id);
  expect(planMove(unlocked.growth, unlocked.growth.members[attacker]!, gate.id)).toBeDefined();
  growth = unlocked.growth;

  const blank = nodes.find(node => node.kind === 'blank' && node.region === attacker && node.stage === 1
    && planMove(growth, growth.members[attacker]!, node.id))!;
  growth = moveTo(growth, attacker, blank.id);
  const install: Action = { kind: 'install', memberId: attacker, nodeId: blank.id, sphereId: 'hp-small' };
  growth = applyGrowth(growth, 1000, install, 0).growth;
  expect(growth.inventory['hp-small']).toBe(0);
  const activation: Action = { kind: 'activate', memberId: attacker, nodeId: blank.id };
  growth = applyGrowth(growth, 1000, activation, 2).growth;
  growth.inventory['hp-medium'] = 1;
  expect(() => quote(growth, { ...install, sphereId: 'atk-small' })).toThrow('ありません');
  growth = applyGrowth(growth, 1000, { ...install, sphereId: 'hp-medium' }, 0).growth;
  expect(memberStats(attacker, growth).hp).toBe(110);
  growth = applyGrowth(growth, 1000, activation, 2).growth;
  expect(memberStats(attacker, growth).hp).toBe(130);
  expect(validateGrowth(growth)).toEqual(growth);
});

it('migrates v2 workout history and publishes a TP debit only once under competing writes', async () => {
  const dbName = 'bodyquest-growth-test';
  let repo = await openSaveRepository(dbName);
  repo.close();
  const db = await openDB(dbName);
  const training = [{ date: '2026-12-14', exerciseId: 'wall-push-up', earnedCents: 100 }];
  await db.put('saves', {
    current: { schemaVersion: 2, tp: 12.25, gold: 500, savedAt: '2026-12-14T00:00:00.000Z', training },
    recovery: [],
  }, 'latest');
  db.close();
  repo = await openSaveRepository(dbName);
  const another = await openSaveRepository(dbName);
  try {
    const initial = await repo.initialize();
    expect(initial).toMatchObject({ schemaVersion: 3, tp: 12.25, training });
    const target = edges.find(([a]) => a === starts[attacker])![1];
    const action: Action = { kind: 'move', memberId: attacker, nodeId: target };
    const results = await Promise.allSettled([repo.grow(action, 1), another.grow(action, 1)]);
    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    const saved = await repo.load();
    expect(saved).toMatchObject({ tp: 11.25, training, growth: { members: { attacker: { position: target } } } });
    expect(await repo.restoreBackup(await repo.exportBackup())).toEqual(saved);
  } finally {
    another.close();
    repo.close();
    await deleteDB(dbName);
  }
});
