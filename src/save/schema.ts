import { goldLimit, initialBalances } from '../core/initial-state';
import { validateHistory, type Completion } from '../training/training';
import { createGrowth, validateGrowth, type Growth } from '../sphere/board';
import type { Battle } from '../battle/battle';
import { readBattleHistory, readIdentified, validateBattle, type BattleRecord } from '../battle/save';

export interface SaveData {
  schemaVersion: 5;
  tp: number;
  gold: number;
  savedAt: string;
  training: Completion[];
  growth: Growth;
  battle: Battle | null;
  identifiedEnemies: string[];
  battleHistory: BattleRecord[];
}

export function createInitialSave(): SaveData {
  return { schemaVersion: 5, ...initialBalances, savedAt: new Date().toISOString(), training: [], growth: createGrowth(), battle: null, identifiedEnemies: [], battleHistory: [] };
}

function isBalance(value: unknown, limit: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= limit;
}

export function validateSave(value: unknown): SaveData {
  if (!value || typeof value !== 'object' || !('schemaVersion' in value)) {
    throw new Error('セーブ形式が正しくありません。');
  }
  const { schemaVersion } = value;
  if (schemaVersion !== 1 && schemaVersion !== 2 && schemaVersion !== 3 && schemaVersion !== 4 && schemaVersion !== 5) {
    throw new Error('このセーブのバージョンには対応していません。');
  }
  const { tp, gold, savedAt, training, growth, battle, identifiedEnemies, battleHistory } = value as Record<string, unknown>;
  if (!isBalance(tp, Number.MAX_SAFE_INTEGER) || !isBalance(gold, goldLimit) || !Number.isInteger(gold)
    || typeof savedAt !== 'string' || !Number.isFinite(Date.parse(savedAt))
    || new Date(savedAt).toISOString() !== savedAt) {
    throw new Error('セーブの残高または保存日時が正しくありません。');
  }
  const validatedGrowth = schemaVersion >= 3 ? validateGrowth(growth) : createGrowth();
  return {
    schemaVersion: 5, tp, gold, savedAt,
    training: schemaVersion === 1 ? [] : validateHistory(training),
    growth: validatedGrowth,
    battle: schemaVersion >= 4 ? validateBattle(battle, validatedGrowth) : null,
    identifiedEnemies: readIdentified(identifiedEnemies),
    battleHistory: readBattleHistory(battleHistory),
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
