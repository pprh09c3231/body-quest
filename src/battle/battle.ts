import monsters from '../../data/monsters.json';
import { characterTypes, type Stats } from '../sphere/stats';
import { memberStats, type Growth } from '../sphere/board';
import { criticalChance, damage, escapeChance, heal, hitChance } from './mechanics';
import { orderRound } from './turn-order';

export const opponent = monsters[0]!;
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
}
export type Command = { kind: 'attack' | 'heavy-strike' | 'heal'; target: string }
  | { kind: 'guard' | 'defense-up' | 'escape' | 'enemy' };

function draw(battle: Battle) {
  battle.rng = (Math.imul(battle.rng, 1664525) + 1013904223) >>> 0;
  return battle.rng / 4294967296;
}

function note(battle: Battle, text: string) {
  battle.log = [...battle.log.slice(-11), text];
}

function beginRound(battle: Battle) {
  battle.round++;
  battle.turn = 0;
  battle.order = orderRound([...battle.allies, ...battle.enemies].map(({ id, hp, stats }) => ({
    id, hp, speed: stats.spd,
  })), (limit) => Math.floor(draw(battle) * limit));
}

function fighter(id: string, name: string, stats: Stats, hp = stats.hp, mp = stats.mp): Fighter {
  return { id, name, stats, hp, mp, guarding: false, defenseTurns: 0 };
}

export function startBattle(growth: Growth, id: string, seed: number, scenario: Scenario = 'standard'): Battle {
  const allies = characterTypes.filter((character) => growth.members[character.id]).map(({ id: memberId, name }) => {
    const { hp, mp } = growth.members[memberId]!;
    return fighter(memberId, name, memberStats(memberId, growth),
      scenario === 'lowHp' ? 1 : hp, scenario === 'lowMp' ? 0 : mp);
  });
  if (!allies.some(({ hp }) => hp > 0)) throw new Error('戦闘できる味方がいません。');
  const battle: Battle = {
    id, revision: 0, allies,
    enemies: [fighter(opponent.id, opponent.name,
      scenario === 'lowHp' ? { ...opponent.stats, atk: 45 } : opponent.stats,
      scenario === 'nearWin' ? 1 : opponent.stats.hp)],
    order: [], round: 0, turn: 0, rng: seed >>> 0, escapeFailures: 0, result: 'ongoing', log: ['戦闘開始'],
  };
  beginRound(battle);
  return battle;
}

export function currentFighter(battle: Battle) {
  if (battle.result !== 'ongoing') return undefined;
  return [...battle.allies, ...battle.enemies].find(({ id }) => id === battle.order[battle.turn]);
}

function attack(battle: Battle, attacker: Fighter, target: Fighter, power: number) {
  if (draw(battle) * 100 >= hitChance(attacker.stats, target.stats)) {
    note(battle, `${attacker.name} → ${target.name}：MISS`);
    return;
  }
  const critical = draw(battle) * 100 < criticalChance(attacker.stats);
  const stats = target.defenseTurns > 0 ? { ...target.stats, def: target.stats.def * 1.2 } : target.stats;
  const amount = damage(attacker.stats, stats, { type: 'physical', power, critical, guarding: target.guarding });
  target.hp = Math.max(0, target.hp - amount);
  note(battle, `${attacker.name} → ${target.name}：${amount} ダメージ${critical ? '（会心）' : ''}`);
}

function averageSpeed(group: Fighter[]) {
  const alive = group.filter(({ hp }) => hp > 0);
  return alive.reduce((sum, unit) => sum + unit.stats.spd, 0) / alive.length;
}

function targetFrom(group: Fighter[], id: string) {
  const target = group.find((unit) => unit.id === id && unit.hp > 0);
  if (!target) throw new Error('行動対象が見つかりません。');
  return target;
}

export function act(source: Battle, command: Command): Battle {
  const battle = structuredClone(source);
  const actor = currentFighter(battle);
  if (!actor) throw new Error('行動できる戦闘がありません。');
  const enemy = battle.enemies.includes(actor);
  if (enemy !== (command.kind === 'enemy')) throw new Error('現在の行動順を確認してください。');
  actor.guarding = false;

  if (command.kind === 'enemy') {
    const alive = battle.allies.filter(({ hp }) => hp > 0);
    attack(battle, actor, alive[Math.floor(draw(battle) * alive.length)]!, 1);
  } else if (command.kind === 'attack') {
    attack(battle, actor, targetFrom(battle.enemies, command.target), 1);
  } else if (command.kind === 'guard') {
    actor.guarding = true;
    note(battle, `${actor.name}は防御した。`);
  } else if (command.kind === 'escape') {
    const chance = escapeChance(averageSpeed(battle.allies), averageSpeed(battle.enemies), battle.escapeFailures);
    if (draw(battle) * 100 < chance) battle.result = 'escaped';
    else {
      battle.escapeFailures++;
      note(battle, '逃走に失敗した。');
    }
  } else {
    const skill = skills[actor.id as keyof typeof skills];
    if (!skill || skill.kind !== command.kind) throw new Error('このスキルは使えません。');
    if (actor.mp < skill.mp) throw new Error('MPが足りません。');
    actor.mp -= skill.mp;
    if (command.kind === 'heal') {
      const target = targetFrom(battle.allies, command.target);
      const amount = heal(actor.stats, target.stats, target.hp, 1);
      target.hp += amount;
      note(battle, `${target.name}のHPが ${amount} 回復した。`);
    } else if (command.kind === 'heavy-strike') {
      attack(battle, actor, targetFrom(battle.enemies, command.target), 1.5);
    } else {
      actor.defenseTurns = 3;
      note(battle, `${actor.name}の防御力が上がった。`);
    }
  }

  if (actor.defenseTurns > 0 && command.kind !== 'defense-up') actor.defenseTurns--;
  battle.revision++;
  if (battle.result === 'ongoing') {
    if (battle.enemies.every(({ hp }) => hp === 0)) battle.result = 'victory';
    else if (battle.allies.every(({ hp }) => hp === 0)) battle.result = 'defeat';
  }
  if (battle.result !== 'ongoing') {
    for (const unit of [...battle.allies, ...battle.enemies]) {
      unit.guarding = false;
      unit.defenseTurns = 0;
    }
    return battle;
  }

  const alive = new Set([...battle.allies, ...battle.enemies].filter(({ hp }) => hp > 0).map(({ id }) => id));
  battle.turn++;
  while (battle.turn < battle.order.length && !alive.has(battle.order[battle.turn]!)) battle.turn++;
  if (battle.turn >= battle.order.length) beginRound(battle);
  return battle;
}
