import { dungeonMap, guildQuests, tile, type DungeonLocation, type DungeonProgress, type QuestId } from './dungeon';

function invalid(): never {
  throw new Error('ダンジョン・クエストの記録が不正です。');
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  return value as Record<string, unknown>;
}

function integer(value: unknown, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > max) return invalid();
  return value;
}

function ids(value: unknown, allowed: (id: string) => boolean): string[] {
  if (!Array.isArray(value) || new Set(value).size !== value.length
    || value.some((id) => typeof id !== 'string' || !allowed(id))) return invalid();
  return value;
}

function position(value: unknown): DungeonLocation {
  const { floor, x, y } = object(value);
  if (floor !== 'B1' && floor !== 'B2') return invalid();
  const result = { floor, x: integer(x, 14), y: integer(y, 10) };
  if (tile(result as DungeonLocation) === '#') return invalid();
  return result as DungeonLocation;
}

const flags = new Set(['key', 'door', 'switch', 'hidden', 'plate', 'checkpoint']);

export function validateDungeon(value: unknown): DungeonProgress {
  const raw = object(value);
  const location = raw.location === null ? null : position(raw.location);
  const quest: DungeonProgress['quest'] = {};
  for (const [id, data] of Object.entries(object(raw.quest))) {
    if (!Object.hasOwn(guildQuests, id)) return invalid();
    const { status, defeats, matched } = object(data);
    if ((status !== 'active' && status !== 'completed') || typeof matched !== 'boolean') return invalid();
    const objective = guildQuests[id as QuestId].objective;
    quest[id as QuestId] = { status, defeats: integer(defeats, objective.kind === 'defeat' ? objective.quantity : 0), matched };
  }
  const explored = ids(raw.visited, (id) => {
    const match = /^(B[12]):(0|[1-9][0-9]*),(0|[1-9][0-9]*)$/.exec(id);
    return !!match && tile({ floor: match[1] as DungeonLocation['floor'], x: Number(match[2]), y: Number(match[3]) }) !== '#';
  });
  if (location && !explored.includes(`${location.floor}:${location.x},${location.y}`)) return invalid();
  const fight = raw.fight === null ? null : object(raw.fight);
  if (fight && (typeof fight.id !== 'string' || !/^[a-f0-9-]{36}$/.test(fight.id)
    || (fight.kind !== 'boss' && fight.kind !== 'wild'))) return invalid();
  const encounterSteps = raw.encounterSteps === null ? null : integer(raw.encounterSteps, 35);
  if (encounterSteps === 0) return invalid();
  return { location, flags: ids(raw.flags, (id) => flags.has(id)), opened: ids(raw.opened, (id) => Object.hasOwn(dungeonMap.chests, id)),
    visited: explored, quest, bossWins: integer(raw.bossWins), encounterSteps, fight: fight as DungeonProgress['fight'] };
}
