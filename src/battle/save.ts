import { goldLimit } from '../core/initial-state';
import { memberStats, type Growth } from '../sphere/board';
import { characterTypes } from '../sphere/stats';
import { currentFighter, opponent, type Battle, type Fighter } from './battle';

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

function group(value: unknown, roster: Pick<Fighter, 'id' | 'name' | 'stats'>[]): Fighter[] {
  if (!Array.isArray(value) || value.length !== roster.length) return invalid();
  const ids = new Set<string>();
  return value.map((entry) => {
    const { id, hp, mp, guarding, defenseTurns } = record(entry);
    const unit = roster.find((candidate) => candidate.id === id);
    if (!unit || ids.has(unit.id) || typeof guarding !== 'boolean') return invalid();
    ids.add(unit.id);
    return {
      id: unit.id, name: unit.name, stats: unit.stats, guarding, hp: integer(hp, 0, unit.stats.hp), mp: integer(mp, 0, unit.stats.mp),
      defenseTurns: integer(defenseTurns, 0, 3),
    };
  });
}

export function validateBattle(value: unknown, growth: Growth): Battle | null {
  if (value === null) return null;
  const raw = record(value);
  const { id, order, result, log } = raw;
  if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)
    || !Array.isArray(order) || order.length === 0 || new Set(order).size !== order.length
    || !Array.isArray(log) || log.length > 12 || log.some((line) => typeof line !== 'string' || line.length > 150)
    || (result !== 'ongoing' && result !== 'victory' && result !== 'defeat' && result !== 'escaped')) return invalid();
  const allies = group(raw.allies, characterTypes.filter((unit) => growth.members[unit.id])
    .map(({ id: unitId, name }) => ({ id: unitId, name, stats: memberStats(unitId, growth) })));
  const enemies = group(raw.enemies, [opponent]);
  const ids = new Set([...allies, ...enemies].map((unit) => unit.id));
  if (order.some((unit) => typeof unit !== 'string' || !ids.has(unit))) return invalid();
  const battle: Battle = {
    id, order, result, log, allies, enemies,
    round: integer(raw.round, 1), turn: integer(raw.turn, 0, order.length - 1),
    revision: integer(raw.revision), rng: integer(raw.rng, 0, 0xffffffff),
    escapeFailures: integer(raw.escapeFailures),
  };
  if (result === 'ongoing' && (!currentFighter(battle)?.hp || !allies.some(({ hp }) => hp) || !enemies.some(({ hp }) => hp))) return invalid();
  if (result === 'victory' && enemies.some(({ hp }) => hp)) return invalid();
  if (result === 'defeat' && allies.some(({ hp }) => hp)) return invalid();
  return battle;
}

export function settleBattle(battle: Battle, growth: Growth, gold: number) {
  if (battle.result === 'ongoing') return { growth, gold };
  const updated = structuredClone(growth);
  for (const [id, member] of Object.entries(updated.members)) {
    if (battle.result === 'defeat') {
      const stats = memberStats(id, updated);
      member.hp = stats.hp;
      member.mp = stats.mp;
    } else {
      const unit = battle.allies.find((entry) => entry.id === id);
      if (unit) {
        member.hp = unit.hp;
        member.mp = unit.mp;
      }
    }
  }
  const nextGold = battle.result === 'defeat' ? Math.floor(gold * 0.8)
    : battle.result === 'victory' ? Math.min(goldLimit, gold + opponent.gold) : gold;
  return { growth: updated, gold: nextGold };
}
