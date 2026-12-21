import mapData from '../../data/maps.json';
import { consumeProtectedStep, encounterRange, getTerrain, isPassable, moveOnGrid, type Direction, type EncounterTerrain, type Position, type Terrain } from './terrain';

type Tile = Terrain | 'base';
const legend: Record<string, Tile> = {
  '^': 'mountain', '~': 'water', '=': 'bridge', '-': 'road', '.': 'grass', f: 'forest', B: 'base', T: 'town',
};
export const fieldMap = mapData;
export const tiles = mapData.rows.map((row) => Array.from(row, (key) => {
  if (!legend[key]) throw new Error('未登録の地形記号があります。');
  return legend[key];
}));
const grid = tiles.map((row) => row.map((tile) => tile === 'base' ? 'town' : tile));

export interface FieldState {
  position: Position;
  explored: string[];
  steps: number;
  holySteps: number;
  encounter: Partial<Record<EncounterTerrain, { remaining: number }>>;
  rng: number;
  battleId: string | null;
  checkpointAt: number;
}

export function coordinate({ x, y }: Position) {
  return x + ',' + y;
}

export function areaAt({ x, y }: Position) {
  const tile = tiles[y]?.[x];
  return tile === 'base' ? 'base' : tile === 'town' ? 'town' : 'field';
}

export function createField(seed = Date.now() >>> 0): FieldState {
  return {
    position: { ...mapData.start }, explored: [coordinate(mapData.start)], steps: 0, holySteps: 0,
    encounter: {}, rng: seed >>> 0, battleId: null, checkpointAt: 0,
  };
}

function random(field: FieldState) {
  field.rng = (Math.imul(field.rng, 1664525) + 1013904223) >>> 0;
  return field.rng / 4294967296;
}

export function stepField(field: FieldState, direction: Direction) {
  const move = moveOnGrid(grid, field.position, direction);
  if (!move) return { field, encounter: false, protectionEnded: false };
  const next = structuredClone(field);
  next.position = move.position;
  const visited = coordinate(move.position);
  if (!next.explored.includes(visited)) next.explored.push(visited);
  next.steps++;
  const protection = consumeProtectedStep(next.holySteps);
  next.holySteps = protection.remaining;
  const range = encounterRange(move.terrain);
  if (!range || protection.protected) return { field: next, encounter: false, protectionEnded: protection.ended };
  const key = move.terrain as EncounterTerrain;
  const progress = next.encounter[key] ?? { remaining: range.min + Math.floor(random(next) * (range.max - range.min + 1)) };
  if (progress.remaining === 1) {
    delete next.encounter[key];
    return { field: next, encounter: true, seed: Math.floor(random(next) * 4294967296), protectionEnded: false };
  }
  next.encounter[key] = { remaining: progress.remaining - 1 };
  return { field: next, encounter: false, protectionEnded: false };
}

export function returnToBase(field: FieldState): FieldState {
  return { ...field, position: { ...mapData.start } };
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('フィールドの記録が不正です。');
  return value as Record<string, unknown>;
}

function number(value: unknown, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > max) throw new Error('歩数の記録が不正です。');
  return value;
}

export function validateField(value: unknown): FieldState {
  const raw = object(value);
  const point = object(raw.position);
  const position = { x: number(point.x), y: number(point.y) };
  if (!isPassable(getTerrain(grid, position))) throw new Error('フィールドの座標が不正です。');
  const { explored, battleId } = raw;
  if (!Array.isArray(explored) || new Set(explored).size !== explored.length || !explored.includes(coordinate(position))
    || explored.some((key) => {
      if (typeof key !== 'string' || !/^\d+,\d+$/.test(key)) return true;
      const [x, y] = key.split(',').map(Number);
      return !isPassable(getTerrain(grid, { x: x!, y: y! })) || coordinate({ x: x!, y: y! }) !== key;
    }) || (battleId !== null && (typeof battleId !== 'string' || !/^[a-f0-9-]{36}$/.test(battleId)))) {
    throw new Error('探索記録が不正です。');
  }
  const encounter: FieldState['encounter'] = {};
  for (const [id, counter] of Object.entries(object(raw.encounter))) {
    const range = encounterRange(id as Terrain);
    if (!range) throw new Error('遭遇地形が不正です。');
    const remaining = number(object(counter).remaining, range.max);
    if (remaining < 1) throw new Error('遭遇歩数が不正です。');
    encounter[id as EncounterTerrain] = { remaining };
  }
  return { position, explored, steps: number(raw.steps), holySteps: number(raw.holySteps, 200), encounter,
    rng: number(raw.rng, 0xffffffff), battleId, checkpointAt: number(raw.checkpointAt) };
}
