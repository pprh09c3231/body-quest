import 'fake-indexeddb/auto';
import { deleteDB, openDB } from 'idb';
import { expect, it } from 'vitest';
import guide from '../data/training-guide.json';
import { openSaveRepository } from '../src/save/repository';
import { completeExercise, exercises, scheduleFor, summarize, today, type Completion } from '../src/training/training';

const week = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'];

it('defines 18 unique exercises with guides and 14 valid weekly slots', () => {
  const ids = new Set(exercises.map(({ id }) => id));
  expect(ids.size).toBe(18);
  expect(new Set(Object.keys(guide))).toEqual(ids);
  const schedule = week.flatMap(scheduleFor);
  expect(schedule).toHaveLength(14);
  expect(schedule.every((id) => ids.has(id))).toBe(true);
});

it('uses the calendar date in Japan and separates Monday-start weeks', () => {
  expect(today(new Date('2026-12-20T14:59:59.000Z'))).toBe('2026-12-20');
  expect(today(new Date('2026-12-20T15:00:00.000Z'))).toBe('2026-12-21');
  const sunday = completeExercise([], '2026-12-20', 'stretch');
  expect(summarize([sunday], '2026-12-21').weeklyCount).toBe(0);
  expect(summarize([sunday], '2026-12-21').completeDays).toBe(1);
});

it('pays 38 TP for a full first week plus the one-time 7-day milestone', () => {
  const history: Completion[] = [];
  for (const date of week) {
    for (const id of scheduleFor(date)) history.push(completeExercise(history, date, id));
  }
  expect(history[11]?.earnedCents).toBe(800);
  expect(history[13]?.earnedCents).toBe(1800);
  expect(history.reduce((sum, row) => sum + row.earnedCents, 0)).toBe(4800);
  expect(summarize(history, week[6]!).multiplier).toBe(1.1);
  expect(completeExercise(history, '2026-12-21', 'wall-push-up').earnedCents).toBe(110);
  expect(() => completeExercise(history, week[6]!, 'stretch')).toThrow('記録済み');
  expect(() => completeExercise(history, week[6]!, 'push-up')).toThrow('指定メニュー');
});

it('migrates the stored v1 snapshot and records history and TP together across competing tabs', async () => {
  const name = 'bodyquest-training-test';
  let repo = await openSaveRepository(name);
  repo.close();
  const db = await openDB(name);
  const legacy = { schemaVersion: 1, tp: 17.25, gold: 521, savedAt: '2026-12-14T00:00:00.000Z' };
  await db.put('saves', { current: legacy, recovery: [] }, 'latest');
  db.close();
  repo = await openSaveRepository(name);
  const another = await openSaveRepository(name);
  try {
    expect(await repo.initialize()).toMatchObject({ ...legacy, schemaVersion: 9, training: [] });
    const now = new Date(legacy.savedAt);
    const results = await Promise.allSettled([
      repo.recordExercise(week[0]!, 'wall-push-up', now),
      another.recordExercise(week[0]!, 'wall-push-up', now),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    await expect(repo.recordExercise(week[1]!, 'squat', now)).rejects.toThrow('日付');
    const saved = await another.load();
    expect(saved).toMatchObject({ tp: 18.25, gold: 521, training: [
      { date: week[0], exerciseId: 'wall-push-up', earnedCents: 100 },
    ] });
    const backup = await repo.exportBackup();
    expect(await another.restoreBackup(backup)).toEqual(saved);
    expect(await repo.restoreBackup(JSON.stringify(legacy))).toMatchObject({ tp: 17.25, training: [] });
  } finally {
    another.close();
    repo.close();
    await deleteDB(name);
  }
});
