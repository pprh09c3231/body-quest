import monsters from '../../data/monsters.json';
import { characterTypes, type Stats } from '../sphere/stats';
import { memberStats, type Growth } from '../sphere/board';
import { escapeChance } from './mechanics';
import { afterAction, canUseSkill, skillCost, effectiveStats, executeAttack, learnedSkills, overrideAction, roundEnd, skillCatalog, useSkill, type Effect } from './advanced';
import type { Element } from './elements';
import { equipment, equipmentEffects, type Gear, type GearEffects } from '../inventory/catalog';
import { totalStats, type Inventory } from '../inventory/store';
import { useBattleItem } from '../inventory/battle-item';
import { dungeonBoss } from '../field/dungeon';
import { measure, type Metrics } from './metrics';
import { orderRound } from './turn-order';

export const opponent = monsters[0]!;
export const battleEnemy = (boss?: boolean) => boss ? dungeonBoss : opponent;
export const skills = {
  attacker: { kind: 'heavy-strike', label: '強撃', mp: 2 },
  tank: { kind: 'defense-up', label: '防御強化', mp: 3 },
  healer: { kind: 'heal', label: 'ヒール', mp: 3 },
} as const;
export const scenarios = {
  standard: '通常',
  lowHp: '味方瀕死・敗北検証',
  lowMp: 'MP不足',
  nearWin: '勝利直前',
  advanced: '拡張スキル検証',
} as const;
export type Scenario = keyof typeof scenarios;
type Result = 'ongoing' | 'victory' | 'defeat' | 'escaped';

export interface Fighter {
  id: string;
  name: string;
  stats: Stats;
  hp: number;
  mp: number;
  guarding: boolean;
  defenseTurns: number;
  element?: Element;
  weaponElement?: Element;
  armorElement?: Element;
  gearEffects?: GearEffects;
  learned?: string[];
  effects?: Effect[];
  used?: string[];
  endured?: boolean;
}
export interface Battle {
  id: string;
  revision: number;
  allies: Fighter[];
  enemies: Fighter[];
  order: string[];
  round: number;
  turn: number;
  rng: number;
  escapeFailures: number;
  result: Result;
  log: string[];
  identified?: string[];
  geared?: boolean;
  spentItem?: string;
  boss?: boolean;
  metrics?: Record<string, Metrics>;
}
export type Command = { kind: 'attack' | 'heavy-strike' | 'heal'; target: string }
  | { kind: 'guard' | 'defense-up' | 'escape' | 'enemy' }
  | { kind: 'skill'; id: string; target?: string; amount?: number }
  | { kind: 'item'; id: string; target?: string };

export function draw(battle: Battle) {
  battle.rng = (Math.imul(battle.rng, 1664525) + 1013904223) >>> 0;
  return battle.rng / 4294967296;
}

function note(battle: Battle, text: string) {
  battle.log = [...battle.log.slice(-11), text];
}

function beginRound(battle: Battle) {
  battle.round++;
  battle.turn = 0;
  const units = [...battle.allies, ...battle.enemies];
  battle.order = orderRound(units.map((unit) => ({
    id: unit.id, hp: unit.hp, speed: effectiveStats(unit).spd,
  })), (limit) => Math.floor(draw(battle) * limit));
  const priority = new Set(units.filter((unit) => unit.effects?.some(({ id }) => id === 'quick')).map(({ id }) => id));
  battle.order = [...battle.order.filter((id) => priority.has(id)), ...battle.order.filter((id) => !priority.has(id))];
  for (const unit of units) unit.effects = unit.effects?.filter(({ id }) => id !== 'quick' && id !== 'revived') ?? [];
}

function fighter(id: string, name: string, stats: Stats, hp = stats.hp, mp = stats.mp): Fighter {
  return { id, name, stats, hp, mp, guarding: false, defenseTurns: 0, effects: [], learned: [], used: [], endured: false, element: 'none' };
}

export function equipmentSnapshot(loadout: Gear) {
  return {
    weaponElement: equipment.get(loadout.weapon ?? '')?.element ?? 'none',
    armorElement: equipment.get(loadout.body ?? '')?.element ?? 'none',
    gearEffects: equipmentEffects(loadout),
  };
}

export function startBattle(growth: Growth, id: string, seed: number, scenario: Scenario = 'standard',
  debug: { type: string; defense: Element } = { type: 'mage', defense: 'water' }, inventory?: Inventory, boss = false): Battle {
  const allies: Fighter[] = characterTypes.filter((character) => growth.members[character.id]).map(({ id: memberId, name }) => {
    const { hp, mp } = growth.members[memberId]!;
    const stats = inventory ? totalStats({ growth, inventory }, memberId) : memberStats(memberId, growth);
    return { ...(inventory ? equipmentSnapshot(inventory.loadouts[memberId] ?? {}) : {}), ...fighter(memberId, name, stats,
      scenario === 'lowHp' ? 1 : hp, scenario === 'lowMp' ? 0 : mp), learned: learnedSkills(growth, memberId) };
  });
  if (scenario === 'advanced') {
    const type = characterTypes.find(({ id }) => id === debug.type) ?? characterTypes[0]!;
    const stats = { ...type.base, hp: 160, mp: 300, spd: 30 };
    const unit = fighter(type.id, type.name, stats, 130);
    unit.learned = [...skillCatalog.values()].filter(({ characterType }) => debug.type === 'all' || characterType === type.id).map(({ id }) => id);
    const existing = allies.findIndex(({ id }) => id === type.id);
    if (existing >= 0) allies[existing] = unit;
    else allies.unshift(unit);
  }
  if (!allies.some(({ hp }) => hp > 0)) throw new Error('戦闘できる味方がいません。');
  const enemy = battleEnemy(boss);
  const battle: Battle = {
    id, revision: 0, allies, ...(boss ? { boss: true } : {}),
    enemies: [fighter(enemy.id, enemy.name,
      scenario === 'lowHp' ? { ...enemy.stats, atk: 45 } : enemy.stats,
      scenario === 'nearWin' ? 1 : enemy.stats.hp)],
    order: [], round: 0, turn: 0, rng: seed >>> 0, escapeFailures: 0, result: 'ongoing', log: ['戦闘開始'], identified: [],
  };
  if (inventory) battle.geared = true;
  if (scenario === 'advanced') {
    const target = battle.enemies[0]!;
    target.element = debug.defense;
    target.stats = { ...target.stats, hp: 320 };
    target.hp = target.stats.hp;
    battle.enemies.push(fighter('debug-minion', '練習ミニスライム（仮）', { ...opponent.stats, hp: 90 }));
    if (debug.type === 'healer' || debug.type === 'all') {
      const activeId = debug.type === 'all' ? 'attacker' : debug.type;
      allies.find((ally) => ally.id !== activeId)!.hp = 0;
    }
  }
  beginRound(battle);
  return battle;
}

export function currentFighter(battle: Battle) {
  if (battle.result !== 'ongoing') return undefined;
  return [...battle.allies, ...battle.enemies].find(({ id }) => id === battle.order[battle.turn]);
}

function averageSpeed(group: Fighter[]) {
  const alive = group.filter(({ hp }) => hp > 0);
  return alive.reduce((sum, unit) => sum + effectiveStats(unit).spd, 0) / alive.length;
}

function targetFrom(group: Fighter[], id: string) {
  const target = group.find((unit) => unit.id === id && unit.hp > 0);
  if (!target) throw new Error('行動対象が見つかりません。');
  return target;
}

export function act(source: Battle, command: Command): Battle {
  const battle = structuredClone(source);
  delete battle.spentItem;
  const actor = currentFighter(battle);
  if (!actor) throw new Error('行動できる戦闘がありません。');
  const enemy = battle.enemies.includes(actor);
  if (enemy !== (command.kind === 'enemy')) throw new Error('現在の行動順を確認してください。');
  const prior = [...(actor.effects ?? [])];
  actor.guarding = false;
  const roll = () => draw(battle);
  const log = (line: string) => note(battle, line);
  const basic = { mp: 0, target: 'enemy', power: 1 } as const;
  let free = false;

  if (overrideAction(battle, actor, roll, log)) {
    // Incapacitation or confusion consumes this action opportunity.
  } else if (command.kind === 'enemy') {
    const alive = battle.allies.filter(({ hp }) => hp > 0);
    executeAttack(battle, actor, [alive[Math.floor(draw(battle) * alive.length)]!], basic, roll, log, true);
  } else if (command.kind === 'attack') {
    executeAttack(battle, actor, [targetFrom(battle.enemies, command.target)], basic, roll, log, true);
  } else if (command.kind === 'guard') {
    actor.guarding = true;
    note(battle, `${actor.name}は防御した。`);
  } else if (command.kind === 'escape') {
    if (battle.boss) throw new Error('ボス戦からは逃走できません。');
    const chance = escapeChance(averageSpeed(battle.allies), averageSpeed(battle.enemies), battle.escapeFailures);
    if (draw(battle) * 100 < chance) battle.result = 'escaped';
    else {
      battle.escapeFailures++;
      note(battle, '逃走に失敗した。');
    }
  } else if (command.kind === 'defense-up' || (command.kind === 'skill' && command.id === 'defense-up')) {
    if (!canUseSkill(actor, 'defense-up')) throw new Error('防御強化を使えません。');
    const spent = skillCost(actor, 'defense-up');
    actor.mp -= spent;
    measure(battle, actor, 'spentMp', spent);
    measure(battle, actor, 'effects');
    actor.defenseTurns = 3;
    note(battle, `${actor.name}の防御力が上がった。`);
  } else if (command.kind === 'item') {
    useBattleItem(battle, command.id, command.target, log);
  } else if (command.kind === 'skill') {
    free = useSkill(battle, actor, command.id, command.target, roll, log, command.amount);
  } else if ('target' in command) {
    free = useSkill(battle, actor, command.kind, command.target, roll, log);
  }

  battle.revision++;
  if (free) return battle;
  afterAction(actor, prior);
  if (actor.defenseTurns > 0 && command.kind !== 'defense-up' && !(command.kind === 'skill' && command.id === 'defense-up')) actor.defenseTurns--;
  if (battle.result === 'ongoing') {
    if (battle.enemies.every(({ hp }) => hp === 0)) battle.result = 'victory';
    else if (battle.allies.every(({ hp }) => hp === 0)) battle.result = 'defeat';
  }
  if (battle.result !== 'ongoing') {
    for (const unit of [...battle.allies, ...battle.enemies]) {
      unit.guarding = false;
      unit.defenseTurns = 0;
      unit.effects = [];
    }
    return battle;
  }

  const alive = new Set([...battle.allies, ...battle.enemies].filter(({ hp, effects }) => hp > 0 && !effects?.some(({ id }) => id === 'revived')).map(({ id }) => id));
  battle.turn++;
  while (battle.turn < battle.order.length && !alive.has(battle.order[battle.turn]!)) battle.turn++;
  if (battle.turn >= battle.order.length) {
    roundEnd(battle, log);
    if (!battle.enemies.some(({ hp }) => hp)) battle.result = 'victory';
    else if (!battle.allies.some(({ hp }) => hp)) battle.result = 'defeat';
    if (battle.result === 'ongoing') beginRound(battle);
    else {
      battle.turn = battle.order.length - 1;
      for (const unit of [...battle.allies, ...battle.enemies]) {
        unit.guarding = false;
        unit.defenseTurns = 0;
        unit.effects = [];
      }
    }
  }
  return battle;
}
