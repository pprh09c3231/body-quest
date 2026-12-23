import type { Battle, Fighter } from './battle';

export interface Metrics {
  dealt: number; received: number; healed: number; spentMp: number; blocks: number; covered: number; effects: number;
}
export const metricKeys = ['dealt', 'received', 'healed', 'spentMp', 'blocks', 'covered', 'effects'] as const;

export function measure(battle: Battle, unit: Fighter, key: keyof Metrics, value = 1) {
  if (!value || !battle.allies.includes(unit)) return;
  battle.metrics ??= {};
  const row = battle.metrics[unit.id] ??= { dealt: 0, received: 0, healed: 0, spentMp: 0, blocks: 0, covered: 0, effects: 0 };
  row[key] = Math.min(Number.MAX_SAFE_INTEGER, row[key] + value);
}

export function readMetrics(value: unknown, allowed: readonly string[]) {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('戦闘集計が不正です。');
  const entries = Object.entries(value).map(([id, raw]) => {
    if (!allowed.includes(id) || !raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('戦闘集計が不正です。');
    const row = Object.fromEntries(metricKeys.map((key) => {
      const count = (raw as Record<string, unknown>)[key];
      if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) throw new Error('戦闘集計が不正です。');
      return [key, count];
    })) as unknown as Metrics;
    return [id, row] as const;
  });
  return Object.fromEntries(entries);
}
