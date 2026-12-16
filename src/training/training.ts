import catalog from '../../data/training.json';
import schedule from '../../data/training-schedule.json';
import rewards from '../../data/training-bonus.json';

export interface Completion {
  date: string;
  exerciseId: string;
  earnedCents: number;
}
export const exercises = catalog.exercises;
const byId = new Map(exercises.map((exercise) => [exercise.id, exercise]));
const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;
const weekSize = Object.values(schedule).flat().length;
const dayMs = 86_400_000;
const tokyo = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' });

export function today(now = new Date()) {
  const parts = tokyo.formatToParts(now);
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value;
  return [part('year'), part('month'), part('day')].join('-');
}

function isDate(date: string) {
  const time = Date.parse(date);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(time)
    && new Date(time).toISOString().slice(0, 10) === date;
}

export function scheduleFor(date: string) {
  const weekday = weekdays[new Date(date).getUTCDay()];
  if (!weekday) throw new Error('日付が正しくありません。');
  return schedule[weekday];
}

export function exerciseFor(id: string) {
  const exercise = byId.get(id);
  if (!exercise) throw new Error('運動データが見つかりません。');
  return exercise;
}

function weeklyReward(count: number) {
  return [...rewards.weekly].reverse()
    .find(({ completionPercent }) => count * 100 >= weekSize * completionPercent)?.tp ?? 0;
}

export function summarize(history: readonly Completion[], date: string) {
  const dayCounts = new Map<string, number>();
  let weeklyCount = 0;
  let todayCount = 0;
  let earnedToday = 0;
  const monday = Date.parse(date) - ((new Date(date).getUTCDay() + 6) % 7) * dayMs;
  for (const entry of history) {
    dayCounts.set(entry.date, (dayCounts.get(entry.date) ?? 0) + 1);
    const time = Date.parse(entry.date);
    if (time >= monday && time < monday + 7 * dayMs) weeklyCount++;
    if (entry.date === date) {
      todayCount++;
      earnedToday += entry.earnedCents;
    }
  }
  const completeDays = [...dayCounts].filter(([day, count]) => count === scheduleFor(day).length).length;
  const nextMilestone = rewards.milestones.find(({ days }) => days > completeDays);
  const multiplier = [...rewards.milestones].reverse().find(({ days }) => days <= completeDays)?.multiplier ?? 1;
  return { completeDays, multiplier, nextMilestone, weeklyCount, weekSize, todayCount, earnedToday };
}

export function completeExercise(history: readonly Completion[], date: string, exerciseId: string): Completion {
  if (!isDate(date) || !scheduleFor(date).includes(exerciseId)) {
    throw new Error('今日の指定メニューを選んでください。');
  }
  if (history.some((entry) => entry.date === date && entry.exerciseId === exerciseId)) {
    throw new Error('この運動は記録済みです。');
  }
  const { multiplier, todayCount, weeklyCount, completeDays } = summarize(history, date);
  const dayFinished = todayCount + 1 === scheduleFor(date).length;
  const daily = dayFinished ? rewards.dailyFullCompletion : 0;
  const weekly = weeklyReward(weeklyCount + 1) - weeklyReward(weeklyCount);
  const milestone = dayFinished ? rewards.milestones.find(({ days }) => days === completeDays + 1)?.tp ?? 0 : 0;
  const base = exerciseFor(exerciseId).level1.tp;
  return { date, exerciseId, earnedCents: (base + daily + weekly) * Math.round(multiplier * 100) + milestone * 100 };
}

export function validateHistory(value: unknown): Completion[] {
  if (!Array.isArray(value)) throw new Error('運動履歴が正しくありません。');
  const seen = new Set<string>();
  return value.map((row: unknown) => {
    if (!row || typeof row !== 'object') throw new Error('運動履歴が正しくありません。');
    const { date, exerciseId, earnedCents } = row as Record<string, unknown>;
    if (typeof date !== 'string' || !isDate(date) || typeof exerciseId !== 'string'
      || !scheduleFor(date).includes(exerciseId) || !byId.has(exerciseId)
      || typeof earnedCents !== 'number' || !Number.isSafeInteger(earnedCents) || earnedCents <= 0) {
      throw new Error('運動履歴が正しくありません。');
    }
    const key = `${date}/${exerciseId}`;
    if (seen.has(key)) throw new Error('運動履歴に重複があります。');
    seen.add(key);
    return { date, exerciseId, earnedCents };
  });
}
