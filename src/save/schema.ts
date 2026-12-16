import { goldLimit, initialBalances } from '../core/initial-state';
import { validateHistory, type Completion } from '../training/training';
import { createGrowth, validateGrowth, type Growth } from '../sphere/board';

export interface SaveData {
  schemaVersion: 3;
  tp: number;
  gold: number;
  savedAt: string;
  training: Completion[];
  growth: Growth;
}

export function createInitialSave(): SaveData {
  return { schemaVersion: 3, ...initialBalances, savedAt: new Date().toISOString(), training: [], growth: createGrowth() };
}

function isBalance(value: unknown, limit: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= limit;
}

export function validateSave(value: unknown): SaveData {
  if (!value || typeof value !== 'object' || !('schemaVersion' in value)) {
    throw new Error('セーブ形式が正しくありません。');
  }
  const { schemaVersion } = value;
  if (schemaVersion !== 1 && schemaVersion !== 2 && schemaVersion !== 3) {
    throw new Error('このセーブのバージョンには対応していません。');
  }
  const { tp, gold, savedAt, training, growth } = value as Record<string, unknown>;
  if (!isBalance(tp, Number.MAX_SAFE_INTEGER) || !isBalance(gold, goldLimit) || !Number.isInteger(gold)
    || typeof savedAt !== 'string' || !Number.isFinite(Date.parse(savedAt))
    || new Date(savedAt).toISOString() !== savedAt) {
    throw new Error('セーブの残高または保存日時が正しくありません。');
  }
  return {
    schemaVersion: 3, tp, gold, savedAt,
    training: schemaVersion === 1 ? [] : validateHistory(training),
    growth: schemaVersion === 3 ? validateGrowth(growth) : createGrowth(),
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
