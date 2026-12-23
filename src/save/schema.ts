import { goldLimit, initialBalances } from '../core/initial-state';
import { validateHistory, type Completion } from '../training/training';
import { createGrowth, validateGrowth, type Growth } from '../sphere/board';
import type { Battle } from '../battle/battle';
import { createField, validateField, type FieldState } from '../field/world';
import { newDungeon, type DungeonProgress } from '../field/dungeon';
import { validateDungeon } from '../field/dungeon-save';
import { createInventory, reconcileVitals, validateInventory, type Inventory } from '../inventory/store';
import { readBattleHistory, readIdentified, validateBattle, type BattleRecord } from '../battle/save';

export interface SaveData {
  schemaVersion: 9;
  tp: number;
  gold: number;
  savedAt: string;
  training: Completion[];
  growth: Growth;
  battle: Battle | null;
  identifiedEnemies: string[];
  battleHistory: BattleRecord[];
  inventory: Inventory;
  field: FieldState;
  dungeon: DungeonProgress;
}

export function createInitialSave(): SaveData {
  const growth = createGrowth();
  return { schemaVersion: 9, ...initialBalances, savedAt: new Date().toISOString(), training: [], growth,
    battle: null, identifiedEnemies: [], battleHistory: [], inventory: createInventory(growth), field: createField(), dungeon: newDungeon() };
}

function isBalance(value: unknown, limit: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= limit;
}

export function validateSave(value: unknown): SaveData {
  if (!value || typeof value !== 'object' || !('schemaVersion' in value)) {
    throw new Error('セーブ形式が正しくありません。');
  }
  const { schemaVersion } = value;
  if (schemaVersion !== 1 && schemaVersion !== 2 && schemaVersion !== 3 && schemaVersion !== 4 && schemaVersion !== 5 && schemaVersion !== 6 && schemaVersion !== 7 && schemaVersion !== 8 && schemaVersion !== 9) {
    throw new Error('このセーブのバージョンには対応していません。');
  }
  const { tp, gold, savedAt, training, growth, battle, identifiedEnemies, battleHistory, inventory, field, dungeon } = value as Record<string, unknown>;
  if (!isBalance(tp, Number.MAX_SAFE_INTEGER) || !isBalance(gold, goldLimit) || !Number.isInteger(gold)
    || typeof savedAt !== 'string' || !Number.isFinite(Date.parse(savedAt))
    || new Date(savedAt).toISOString() !== savedAt) {
    throw new Error('セーブの残高または保存日時が正しくありません。');
  }
  const validatedGrowth = schemaVersion >= 3 ? validateGrowth(growth, schemaVersion >= 6) : createGrowth();
  const validatedInventory = schemaVersion >= 6 ? validateInventory(inventory, validatedGrowth) : createInventory(validatedGrowth);
  reconcileVitals({ growth: validatedGrowth, inventory: validatedInventory });
  const validatedBattle = schemaVersion >= 4 ? validateBattle(battle, validatedGrowth, validatedInventory) : null;
  const validatedField = schemaVersion >= 7 ? validateField(field) : createField();
  if (validatedField.battleId && validatedField.battleId !== validatedBattle?.id) {
    throw new Error('フィールドと戦闘の記録が一致しません。');
  }
  const validatedDungeon = schemaVersion >= 8 ? validateDungeon(dungeon) : newDungeon();
  if ((validatedDungeon.fight && (validatedDungeon.fight.id !== validatedBattle?.id || validatedField.battleId
    || Boolean(validatedBattle.boss) !== (validatedDungeon.fight.kind === 'boss')))
    || (validatedBattle?.boss && !validatedDungeon.fight)) throw new Error('遺跡と戦闘の記録が一致しません。');
  return {
    schemaVersion: 9, tp, gold, savedAt,
    training: schemaVersion === 1 ? [] : validateHistory(training),
    growth: validatedGrowth,
    battle: validatedBattle,
    field: validatedField,
    dungeon: validatedDungeon,
    identifiedEnemies: readIdentified(identifiedEnemies),
    battleHistory: readBattleHistory(battleHistory),
    inventory: validatedInventory,
  };
}

export function parseBackup(text: string): SaveData {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('バックアップを JSON として読み込めません。');
  }
  return validateSave(value);
}
