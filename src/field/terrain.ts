import encounterData from '../../data/encounters.json';

export type EncounterTerrain = keyof typeof encounterData;
export type Terrain = EncounterTerrain | 'town' | 'bridge' | 'mountain' | 'water';
export type Direction = 'up' | 'down' | 'left' | 'right';
export interface Position { x: number; y: number }
export const encounterRanges = encounterData;

const directionDelta: Record<Direction, readonly [number, number]> = {
  up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0],
};

export function isPassable(terrain: Terrain | undefined) {
  return terrain !== undefined && terrain !== 'mountain' && terrain !== 'water';
}

export function getTerrain(grid: readonly (readonly Terrain[])[], position: Position) {
  return grid[position.y]?.[position.x];
}

export function moveOnGrid(grid: readonly (readonly Terrain[])[], origin: Position, direction: Direction) {
  const [dx, dy] = directionDelta[direction];
  const position = { x: origin.x + dx, y: origin.y + dy };
  const terrain = getTerrain(grid, position);
  return terrain && isPassable(terrain) ? { position, terrain } : undefined;
}

export function encounterRange(terrain: Terrain) {
  return Object.hasOwn(encounterRanges, terrain) ? encounterRanges[terrain as EncounterTerrain] : undefined;
}

export function consumeProtectedStep(steps: number) {
  return { protected: steps > 0, remaining: Math.max(0, steps - 1), ended: steps === 1 };
}
