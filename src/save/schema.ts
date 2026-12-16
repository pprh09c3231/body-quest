import { goldLimit, initialBalances } from '../core/initial-state';
import { validateHistory, type Completion } from '../training/training';

export interface SaveData {
  schemaVersion: 2;
  tp: number;
  gold: number;
  savedAt: string;
  training: Completion[];
}

export function createInitialSave(): SaveData {
  return { schemaVersion: 2, ...initialBalances, savedAt: new Date().toISOString(), training: [] };
}

function isBalance(value: unknown, limit: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= limit;
}

export function validateSave(value: unknown): SaveData {
  if (!value || typeof value !== 'object' || !('schemaVersion' in value)) {
    throw new Error('セーブ形式が正しくありません。');
  }
  const { schemaVersion } = value;
  if (schemaVersion !== 1 && schemaVersion !== 2) {
    throw new Error('このセーブのバージョンには対応していません。');
  }
  const { tp, gold, savedAt, training } = value as Record<string, unknown>;
  if (!isBalance(tp, Number.MAX_SAFE_INTEGER) || !isBalance(gold, goldLimit) || !Number.isInteger(gold)
    || typeof savedAt !== 'string' || !Number.isFinite(Date.parse(savedAt))
    || new Date(savedAt).toISOString() !== savedAt) {
    throw new Error('セーブの残高または保存日時が正しくありません。');
  }
  return { schemaVersion: 2, tp, gold, savedAt, training: schemaVersion === 1 ? [] : validateHistory(training) };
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
