import 'fake-indexeddb/auto';
import { deleteDB, openDB } from 'idb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openSaveRepository, type SaveRepository } from '../src/save/repository';

const name = 'bodyquest-test';
let repository: SaveRepository;

beforeEach(async () => {
  repository = await openSaveRepository(name);
});

afterEach(async () => {
  vi.restoreAllMocks();
  repository.close();
  await deleteDB(name);
});

describe('latest save', () => {
  it('initializes one save with the specified balances', async () => {
    expect(await repository.load()).toBeUndefined();
    const initial = await repository.initialize();
    expect(initial).toMatchObject({ schemaVersion: 9, tp: 0, gold: 500 });
    expect(await repository.initialize()).toEqual(initial);
    expect(await repository.recovery()).toEqual([]);
  });

  it('persists across reopen and keeps exactly three previous generations', async () => {
    await repository.initialize();
    for (let gold = 501; gold <= 504; gold++) {
      await repository.save((current) => ({ ...current, gold }));
    }
    repository.close();
    repository = await openSaveRepository(name);
    expect(await repository.initialize()).toMatchObject({ gold: 504 });
    expect((await repository.recovery()).map((entry) => entry.gold)).toEqual([503, 502, 501]);
  });

  it('leaves both the current save and recovery generations intact when a write aborts', async () => {
    await repository.initialize();
    await repository.save((current) => ({ ...current, gold: 501 }));
    const saved = await repository.load();
    const recovery = await repository.recovery();
    const originalPut = IDBObjectStore.prototype.put;
    const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
      const request = originalPut.call(this, value, key);
      request.addEventListener('success', () => this.transaction.abort());
      return request;
    });
    await expect(repository.save((current) => ({ ...current, gold: 999 }))).rejects.toThrow();
    spy.mockRestore();
    expect(await repository.load()).toEqual(saved);
    expect(await repository.recovery()).toEqual(recovery);
  });

  it('serializes concurrent updates to the latest save', async () => {
    await repository.initialize();
    await Promise.all([1, 2, 3].map(() =>
      repository.save((current) => ({ ...current, gold: current.gold + 1 })),
    ));
    expect(await repository.load()).toMatchObject({ gold: 503 });
  });

  it('exports and restores valid JSON while keeping the previous current save', async () => {
    const initial = await repository.initialize();
    const backup = await repository.exportBackup();
    const beforeRestore = await repository.save((current) => ({ ...current, gold: 525 }));
    expect(await repository.restoreBackup(backup)).toEqual(initial);
    expect(await repository.load()).toEqual(initial);
    expect((await repository.recovery())[0]).toEqual(beforeRestore);
  });

  it('rejects malformed, unsupported and invalid backups without changing storage', async () => {
    const initial = await repository.initialize();
    for (const backup of [
      '{',
      JSON.stringify({ ...initial, schemaVersion: 10 }),
      JSON.stringify({ ...initial, gold: -1 }),
      JSON.stringify({ ...initial, savedAt: 'yesterday' }),
    ]) {
      await expect(repository.restoreBackup(backup)).rejects.toThrow();
    }
    expect(await repository.load()).toEqual(initial);
    expect(await repository.recovery()).toEqual([]);
  });

  it('preserves an existing save with a future version', async () => {
    const initial = await repository.initialize();
    const db = await openDB(name);
    const future = { current: { ...initial, schemaVersion: 10 }, recovery: [] };
    await db.put('saves', future, 'latest');
    await expect(repository.initialize()).rejects.toThrow('バージョン');
    await expect(repository.restoreBackup(JSON.stringify(initial))).rejects.toThrow('バージョン');
    expect(await db.get('saves', 'latest')).toEqual(future);
    db.close();
  });
});
