import guides from '../../data/training-guide.json';
import { completeExercise, scheduleFor, summarize, type Completion } from './training';

const dayMs = 86_400_000;
const guideAreas: Record<string, { area: string }> = guides;

export function shiftDay(date: string, offset: number) {
  return new Date(Date.parse(date) + offset * dayMs).toISOString().slice(0, 10);
}

export function trainingRecords(history: readonly Completion[], date: string) {
  const today = summarize(history, date);
  const monday = shiftDay(date, -((new Date(date).getUTCDay() + 6) % 7));
  const sunday = shiftDay(monday, 6);
  const month = date.slice(0, 7);
  const byExercise: Record<string, number> = {};
  const byArea: Record<string, number> = {};
  const daily = new Map<string, { cents: number; count: number }>();
  let monthCents = 0;
  let weekCents = 0;
  for (const entry of history) {
    const previous = daily.get(entry.date) ?? { cents: 0, count: 0 };
    daily.set(entry.date, { cents: previous.cents + entry.earnedCents, count: previous.count + 1 });
    byExercise[entry.exerciseId] = (byExercise[entry.exerciseId] ?? 0) + 1;
    for (const area of guideAreas[entry.exerciseId]?.area.split('・') ?? []) {
      byArea[area] = (byArea[area] ?? 0) + 1;
    }
    if (entry.date.startsWith(month)) monthCents += entry.earnedCents;
    if (entry.date >= monday && entry.date <= sunday) weekCents += entry.earnedCents;
  }
  const days = Array.from({ length: 28 }, (_, index) => {
    const day = shiftDay(date, index - 27);
    const entry = daily.get(day);
    return { date: day, cents: entry?.cents ?? 0, count: entry?.count ?? 0 };
  });
  const first = month + '-01';
  const nextMonth = new Date(first);
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  const monthDays = (nextMonth.getTime() - Date.parse(first)) / dayMs;
  const calendar = Array.from({ length: monthDays }, (_, index) => {
    const day = shiftDay(first, index);
    const entry = daily.get(day);
    return { date: day, cents: entry?.cents ?? 0, count: entry?.count ?? 0, expected: scheduleFor(day).length };
  });
  const bestCents = [...daily.values()].reduce((best, entry) => Math.max(best, entry.cents), 0);
  return { ...today, byExercise, byArea, days, calendar, bestCents, weekCents, monthCents };
}

export function sampleTraining(date: string) {
  const history: Completion[] = [];
  for (let offset = -14; offset <= 0; offset++) {
    if (offset % 4 === 0) continue;
    const day = shiftDay(date, offset);
    for (const id of scheduleFor(day)) history.push(completeExercise(history, day, id));
  }
  return history;
}
