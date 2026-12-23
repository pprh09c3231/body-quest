import { memberStats, type Growth } from '../sphere/board';
import { characterTypes } from '../sphere/stats';
import { battleEnemy, currentFighter, equipmentSnapshot, type Battle, type Fighter } from './battle';
import { learnedSkills, skillRules, type Effect } from './advanced';
import { totalStats, type Inventory } from '../inventory/store';
import { creditGold } from '../inventory/economy';
import { readMetrics, type Metrics } from './metrics';

function invalid(): never {
  throw new Error('戦闘データが正しくありません。');
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  return value as Record<string, unknown>;
}

function integer(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) return invalid();
  return value;
}

const effectIds = new Set(('atk def int spd hit crt poison burn paralysis freeze silence seal blind confusion quick focus fury cover taunt magicGuard guard wall allCover counter regen healUp double elementGuard powerUp revived').split(' '));
function readEffects(value: unknown): Effect[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 45) return invalid();
  return value.map((entry) => {
    const { id, amount, duration, source } = record(entry);
    if (typeof id !== 'string' || !effectIds.has(id) || typeof amount !== 'number' || !Number.isFinite(amount)
      || Math.abs(amount) > 100 || (source !== undefined && typeof source !== 'string')) return invalid();
    return { id, amount, duration: integer(duration, 0, 12), ...(source === undefined ? {} : { source }) };
  });
}

function group(value: unknown, roster: Pick<Fighter, 'id' | 'name' | 'stats' | 'learned' | 'gearEffects' | 'weaponElement' | 'armorElement'>[]): Fighter[] {
  if (!Array.isArray(value) || value.length !== roster.length) return invalid();
  const ids = new Set<string>();
  return value.map((entry) => {
    const { id, hp, mp, guarding, defenseTurns, effects, used, endured } = record(entry);
    const unit = roster.find((candidate) => candidate.id === id);
    if (!unit || ids.has(unit.id) || typeof guarding !== 'boolean') return invalid();
    ids.add(unit.id);
    return {
      id: unit.id, name: unit.name, stats: unit.stats, guarding, hp: integer(hp, 0, unit.stats.hp), mp: integer(mp, 0, unit.stats.mp),
      defenseTurns: integer(defenseTurns, 0, 3), effects: readEffects(effects), element: 'none', learned: unit.learned ?? [],
      used: used === undefined ? [] : Array.isArray(used) && used.length <= 117
        && new Set(used).size === used.length && used.every((skill) => typeof skill === 'string' && skillRules.get(skill)?.once
          && unit.learned?.includes(skill)) ? used : invalid(),
      endured: endured === undefined ? false : typeof endured === 'boolean' ? endured : invalid(),
      ...(unit.gearEffects ? { gearEffects: unit.gearEffects, weaponElement: unit.weaponElement, armorElement: unit.armorElement } : {}),
    };
  });
}

export function validateBattle(value: unknown, growth: Growth, inventory?: Inventory): Battle | null {
  if (value === null) return null;
  const raw = record(value);
  const { id, order, result, log } = raw;
  if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)
    || !Array.isArray(order) || order.length === 0 || new Set(order).size !== order.length
    || !Array.isArray(log) || log.length > 12 || log.some((line) => typeof line !== 'string' || line.length > 150)
    || (result !== 'ongoing' && result !== 'victory' && result !== 'defeat' && result !== 'escaped')) return invalid();
  const geared = raw.geared === true && inventory !== undefined;
  const allies = group(raw.allies, characterTypes.filter((unit) => growth.members[unit.id])
    .map(({ id: unitId, name }) => ({
      id: unitId, name, stats: geared ? totalStats({ growth, inventory }, unitId) : memberStats(unitId, growth),
      learned: learnedSkills(growth, unitId),
      ...(geared ? equipmentSnapshot(inventory.loadouts[unitId] ?? {}) : {}),
    })));
  const boss = raw.boss === true;
  const enemies = group(raw.enemies, [battleEnemy(boss)]);
  const ids = new Set([...allies, ...enemies].map((unit) => unit.id));
  if (order.some((unit) => typeof unit !== 'string' || !ids.has(unit))) return invalid();
  const metrics = readMetrics(raw.metrics, allies.map(({ id }) => id));
  const battle: Battle = {
    ...(metrics ? { metrics } : {}),
    id, order, result, log, allies, enemies, ...(boss ? { boss: true } : {}), ...(geared ? { geared: true } : {}),
    round: integer(raw.round, 1), turn: integer(raw.turn, 0, order.length - 1),
    revision: integer(raw.revision), rng: integer(raw.rng, 0, 0xffffffff),
    escapeFailures: integer(raw.escapeFailures),
    identified: readIdentified(raw.identified),
  };
  if (result === 'ongoing' && (!currentFighter(battle)?.hp || !allies.some(({ hp }) => hp) || !enemies.some(({ hp }) => hp))) return invalid();
  if (result === 'victory' && enemies.some(({ hp }) => hp)) return invalid();
  if (result === 'defeat' && allies.some(({ hp }) => hp)) return invalid();
  return battle;
}

export function readIdentified(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 2 || new Set(value).size !== value.length || value.some((id) => id !== battleEnemy().id && id !== battleEnemy(true).id)) return invalid();
  return value;
}

export interface BattleRecord { id: string; outcome: 'victory' | 'defeat' | 'escaped'; round: number; log: string[]; enemyId?: string; metrics?: Record<string, Metrics> }
export function readBattleHistory(value: unknown): BattleRecord[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 30) return invalid();
  const ids = new Set<string>();
  return value.map((entry) => {
    const { id, outcome, round, log, enemyId, metrics } = record(entry);
    if (typeof id !== 'string' || ids.has(id) || (outcome !== 'victory' && outcome !== 'defeat' && outcome !== 'escaped')
      || !Array.isArray(log) || log.length > 12 || log.some((line) => typeof line !== 'string' || line.length > 150)) return invalid();
    ids.add(id);
    if (enemyId !== undefined && enemyId !== battleEnemy().id && enemyId !== battleEnemy(true).id) return invalid();
    const collection = readMetrics(metrics, characterTypes.map(({ id }) => id));
    return { id, outcome, round: integer(round, 1), log, ...(enemyId ? { enemyId } : {}), ...(collection ? { metrics: collection } : {}) };
  });
}

export function settleBattle(battle: Battle, growth: Growth, gold: number, inventory?: Inventory) {
  if (battle.result === 'ongoing') return { growth, gold };
  const updated = structuredClone(growth);
  for (const [id, member] of Object.entries(updated.members)) {
    if (battle.result === 'defeat') {
      const stats = inventory ? totalStats({ growth: updated, inventory }, id) : memberStats(id, updated);
      member.hp = stats.hp;
      member.mp = stats.mp;
    } else {
      const unit = battle.allies.find((entry) => entry.id === id);
      if (unit) {
        member.hp = unit.hp;
        member.mp = unit.mp;
        if (battle.result === 'victory' && member.hp > 0 && unit.learned?.includes('all-rounder-skill-20')) {
          member.hp = Math.min(unit.stats.hp, member.hp + Math.floor(unit.stats.hp * .05));
          member.mp = Math.min(unit.stats.mp, member.mp + Math.floor(unit.stats.mp * .05));
        }
      }
    }
  }
  const nextGold = battle.result === 'defeat' ? Math.floor(gold * 0.8)
    : battle.result === 'victory' ? creditGold(gold, battleEnemy(battle.boss).gold, battle.allies.map((unit) => unit.gearEffects?.goldBonus ?? 0)) : gold;
  return { growth: updated, gold: nextGold };
}
