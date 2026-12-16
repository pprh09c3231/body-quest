import { openDB, type DBSchema } from 'idb';
import { createInitialSave, parseBackup, validateSave, type SaveData } from './schema';

const slot = 'latest';
const recoveryLimit = 3;
const store = 'saves';

interface SaveHistory {
  current: SaveData;
  recovery: SaveData[];
}

interface SaveDatabase extends DBSchema {
  saves: { key: typeof slot; value: SaveHistory };
}

export async function openSaveRepository(name = 'bodyquest') {
  const db = await openDB<SaveDatabase>(name, 1, {
    upgrade(database, oldVersion) {
      if (oldVersion < 1) database.createObjectStore(store);
    },
    blocking() {
      db.close();
    },
  });

  async function write(update: (current: SaveData) => unknown, initializeOnly = false) {
    const tx = db.transaction(store, 'readwrite');
    try {
      const history = await tx.store.get(slot);
      const current = history ? validateSave(history.current) : createInitialSave();
      if (history && initializeOnly) {
        await tx.done;
        return current;
      }
      const next = validateSave(update(current));
      const recovery = history ? [current, ...history.recovery].slice(0, recoveryLimit) : [];
      await tx.store.put({ current: next, recovery }, slot);
      await tx.done;
      return next;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // IndexedDB may have already aborted the transaction.
      }
      await tx.done.catch(() => undefined);
      throw error;
    }
  }

  return {
    initialize: () => write((current) => current, true),
    save: write,
    async load() {
      const history = await db.get(store, slot);
      return history ? validateSave(history.current) : undefined;
    },
    async recovery() {
      const history = await db.get(store, slot);
      return history?.recovery.map(validateSave) ?? [];
    },
    async exportBackup() {
      const history = await db.get(store, slot);
      if (!history) throw new Error('エクスポートできるセーブがありません。');
      return JSON.stringify(validateSave(history.current), null, 2);
    },
    async restoreBackup(text: string) {
      const backup = parseBackup(text);
      return write(() => backup);
    },
    close: () => db.close(),
  };
}

export type SaveRepository = Awaited<ReturnType<typeof openSaveRepository>>;
