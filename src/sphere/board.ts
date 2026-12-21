import grid from '../../data/sphere-grid.json';
import skills from '../../data/skills.json';
import spheres from '../../data/spheres.json';
import { calculateStats, characterTypes, clampResources, type Size, type Stat, type StatBonus } from './stats';

type Coordinates = { id: string; region: string; stage: number; x: number; y: number };
export type Node = Coordinates & (
  | ({ kind: 'ability' } & StatBonus)
  | { kind: 'skill' | 'passive' | 'resistance'; skillId: string }
  | { kind: 'blank' }
  | { kind: 'lock'; level: number }
);
export const nodes = grid.nodes as Node[];
export const edges = grid.edges as [string, string][];
export const regions: Record<string, string> = grid.regions;
export const starts: Record<string, string> = grid.starts;
export const abilitySizes: readonly Size[] = ['small', 'medium', 'large'];
export const sizeLabels: Record<Size, string> = { small: '小', medium: '中', large: '大' };
const skillById = new Map(skills.map((skill) => [skill.id, skill]));
const nodeById = new Map(nodes.map((node) => [node.id, node]));
const neighbors = new Map(nodes.map((node) => [node.id, [] as string[]]));
for (const [a, b] of edges) {
  neighbors.get(a)!.push(b);
  neighbors.get(b)!.push(a);
}
const lockTp = [0, 10, 30, 80, 200];
const skillTp = [0, 6, 12, 24, 60];

export interface Member {
  position: string;
  visited: string[];
  activated: Record<string, Size | true>;
  hp: number;
  mp: number;
}
export interface Growth {
  members: Record<string, Member>;
  unlocked: string[];
  installed: Record<string, StatBonus>;
  inventory: Record<string, number>;
}

export function getNode(id: string) {
  const node = nodeById.get(id);
  if (!node) throw new Error('ノードが見つかりません。');
  return node;
}

export function getSkill(id: string) {
  const skill = skillById.get(id);
  if (!skill) throw new Error('スキルが見つかりません。');
  return skill;
}

export function describeNode(node: Node, growth: Growth) {
  if (node.kind === 'ability') return node.stat.toUpperCase() + sizeLabels[node.size];
  if (node.kind === 'lock') return `ロック Lv${node.level}`;
  if (node.kind === 'blank') {
    const installed = growth.installed[node.id];
    return installed ? installed.stat.toUpperCase() + sizeLabels[installed.size] + '（空白）' : '空白ノード';
  }
  return getSkill(node.skillId).name;
}

export function createGrowth(): Growth {
  return {
    members: Object.fromEntries(characterTypes.filter(({ initial }) => initial).map(({ id, base }) => {
      const start = starts[id]!;
      return [id, { position: start, visited: [start], activated: { [start]: true }, hp: base.hp, mp: base.mp }];
    })),
    unlocked: [],
    installed: {},
    inventory: { ...spheres.initialInventory },
  };
}

function isLocked(id: string, unlocked: Set<string>) {
  return getNode(id).kind === 'lock' && !unlocked.has(id);
}

export function planMove(growth: Growth, member: Member, target: string) {
  getNode(target);
  const visited = new Set(member.visited);
  const unlocked = new Set(growth.unlocked);
  if (isLocked(target, unlocked)) return undefined;
  const costs = new Map([[member.position, 0]]);
  const previous = new Map<string, string>();
  const queues: string[][] = [[member.position]];
  for (let cost = 0; cost < queues.length; cost++) {
    const queue = queues[cost]!;
    for (const id of queue) {
      if (costs.get(id) !== cost) continue;
      if (id === target) {
        const path = [target];
        let last = target;
        while (last !== member.position) {
          last = previous.get(last)!;
          path.push(last);
        }
        return { cost, path: path.reverse().slice(1) };
      }
      for (const next of neighbors.get(id)!) {
        const nextCost = cost + (visited.has(next) ? 0 : 1);
        if (isLocked(next, unlocked) || (costs.get(next) ?? Infinity) <= nextCost) continue;
        costs.set(next, nextCost);
        previous.set(next, id);
        (queues[nextCost] ??= []).push(next);
      }
    }
  }
}

export function memberStats(memberId: string, growth: Growth) {
  const character = characterTypes.find(({ id }) => id === memberId);
  const member = growth.members[memberId];
  if (!character || !member) throw new Error('キャラクターが見つかりません。');
  const bonuses: StatBonus[] = [];
  for (const [id, size] of Object.entries(member.activated)) {
    if (size === true) continue;
    const node = getNode(id);
    if (node.kind === 'ability') bonuses.push({ stat: node.stat, size });
    if (node.kind === 'blank') bonuses.push({ stat: growth.installed[id]!.stat, size });
  }
  return calculateStats(character.base, bonuses);
}

function parseSphere(id: string): StatBonus | undefined {
  const [stat, size, extra] = id.split('-');
  if (extra === undefined && stat && Object.hasOwn(spheres.bonuses, stat) && abilitySizes.includes(size as Size)) {
    return { stat: stat as Stat, size: size as Size };
  }
}

export function availableSpheres(growth: Growth, node: Node) {
  if (node.kind !== 'blank') return [];
  const previous = growth.installed[node.id];
  return Object.entries(growth.inventory).flatMap(([id, quantity]) => {
    const sphere = parseSphere(id);
    if (!sphere || !quantity) return [];
    if (previous && (previous.stat !== sphere.stat ||
      abilitySizes.indexOf(previous.size) >= abilitySizes.indexOf(sphere.size))) return [];
    return [{ id, quantity, ...sphere }];
  });
}

export type Action = { memberId: string; nodeId: string } & (
  | { kind: 'move' | 'activate' | 'unlock' }
  | { kind: 'install'; sphereId: string }
);

export function quote(growth: Growth, action: Action): { cost: number; path?: string[] } {
  const member = growth.members[action.memberId];
  if (!member) throw new Error('このキャラクターはまだ加入していません。');
  const node = getNode(action.nodeId);
  if (action.kind === 'move') {
    if (node.id === member.position) throw new Error('ここは現在地です。');
    const move = planMove(growth, member, node.id);
    if (!move) throw new Error('現在地から移動できません。');
    return move;
  }
  if (action.kind === 'unlock') {
    if (node.kind !== 'lock' || growth.unlocked.includes(node.id)) throw new Error('解除できるロックがありません。');
    if (!neighbors.get(member.position)!.includes(node.id)) throw new Error('ロックに隣接してください。');
    return { cost: lockTp[node.level]! };
  }
  if (member.position !== node.id) throw new Error('ノードへ移動してください。');
  if (action.kind === 'install') {
    if (!availableSpheres(growth, node).some(({ id }) => id === action.sphereId)) {
      throw new Error('使用できるスフィアがありません。');
    }
    return { cost: 0 };
  }
  if (node.kind === 'lock') throw new Error('このノードは発動できません。');
  const previous = member.activated[node.id];
  const size = node.kind === 'ability' ? node.size : node.kind === 'blank' ? growth.installed[node.id]?.size : undefined;
  if (previous === true || (previous && previous === size)) throw new Error('発動済みです。');
  if (size) {
    return { cost: spheres.sizes[size].activationTp - (previous ? spheres.sizes[previous].activationTp : 0) };
  }
  if (node.kind === 'blank' || node.kind === 'ability') throw new Error('スフィアを設置してください。');
  return { cost: node.kind === 'skill' ? skillTp[node.stage]! : node.kind === 'passive' ? 30 : 40 };
}

export function applyGrowth(growth: Growth, tp: number, action: Action, expectedCost: number, preserveVitals = false) {
  const estimate = quote(growth, action);
  if (estimate.cost !== expectedCost) throw new Error('必要TPが変わりました。もう一度確認してください。');
  if (tp < estimate.cost) throw new Error('TPが足りません。');
  const next = structuredClone(growth);
  const member = next.members[action.memberId]!;
  const node = getNode(action.nodeId);
  switch (action.kind) {
    case 'move':
      if (!estimate.path) throw new Error('経路が見つかりません。');
      member.position = node.id;
      member.visited = [...new Set([...member.visited, ...estimate.path])];
      break;
    case 'unlock':
      next.unlocked.push(node.id);
      break;
    case 'install':
      next.installed[node.id] = parseSphere(action.sphereId)!;
      next.inventory[action.sphereId] = next.inventory[action.sphereId]! - 1;
      break;
    case 'activate':
      member.activated[node.id] = node.kind === 'ability' ? node.size
        : node.kind === 'blank' ? next.installed[node.id]!.size : true;
      if (!preserveVitals) Object.assign(member, clampResources(member, memberStats(action.memberId, next)));
      break;
  }
  return { growth: next, tp: Math.round((tp - estimate.cost) * 100) / 100 };
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('育成データの形式が正しくありません。');
  return value as Record<string, unknown>;
}

function uniqueIds(value: unknown) {
  if (!Array.isArray(value) || value.some((id) => typeof id !== 'string' || !nodeById.has(id))
    || new Set(value).size !== value.length) throw new Error('育成データのノードIDが正しくありません。');
  return value as string[];
}

export function validateGrowth(value: unknown, preserveVitals = false): Growth {
  const raw = object(value);
  const growth: Growth = { members: {}, unlocked: uniqueIds(raw.unlocked), installed: {}, inventory: {} };
  if (growth.unlocked.some((id) => getNode(id).kind !== 'lock')) throw new Error('ロック解除データが正しくありません。');
  for (const [id, item] of Object.entries(object(raw.installed))) {
    const { stat, size } = object(item);
    const bonus = parseSphere(`${stat}-${size}`);
    if (getNode(id).kind !== 'blank' || !bonus) throw new Error('空白ノードのデータが正しくありません。');
    growth.installed[id] = bonus;
  }
  for (const [id, quantity] of Object.entries(object(raw.inventory))) {
    if (!parseSphere(id) || typeof quantity !== 'number' || !Number.isInteger(quantity)
      || quantity < 0 || quantity > spheres.quantityLimit) throw new Error('スフィアの所持数が正しくありません。');
    growth.inventory[id] = quantity;
  }
  const unlocked = new Set(growth.unlocked);
  const rawMembers = object(raw.members);
  const roster = characterTypes.filter(({ initial }) => initial);
  if (Object.keys(rawMembers).length !== roster.length) throw new Error('加入キャラクターのデータが正しくありません。');
  for (const { id } of roster) {
    const { position, visited, activated, hp, mp } = object(rawMembers[id]);
    const visits = uniqueIds(visited);
    if (typeof position !== 'string' || !visits.includes(position) || !visits.includes(starts[id]!)
      || visits.some((node) => isLocked(node, unlocked)) || typeof hp !== 'number'
      || typeof mp !== 'number' || !Number.isFinite(hp) || !Number.isFinite(mp) || hp < 0 || mp < 0) {
      throw new Error('キャラクターの育成データが正しくありません。');
    }
    const entries: Member['activated'] = {};
    for (const [nodeId, applied] of Object.entries(object(activated))) {
      const node = getNode(nodeId);
      const installed = growth.installed[nodeId];
      if (!visits.includes(nodeId)
        || (node.kind === 'ability' ? applied !== node.size
          : node.kind === 'blank' ? !installed || !abilitySizes.includes(applied as Size)
            || abilitySizes.indexOf(applied as Size) > abilitySizes.indexOf(installed.size)
            : node.kind === 'lock' || applied !== true)) throw new Error('発動済みノードのデータが正しくありません。');
      entries[nodeId] = applied as Size | true;
    }
    if (entries[starts[id]!] !== true) throw new Error('初期スキルのデータが正しくありません。');
    const member = { position, visited: visits, activated: entries, hp, mp };
    growth.members[id] = member;
    if (!preserveVitals) Object.assign(member, clampResources(member, memberStats(id, growth)));
  }
  return growth;
}
