import { openDB, type DBSchema } from 'idb';
import { completeExercise, today } from '../training/training';
import { applyGrowth, type Action } from '../sphere/board';
import { act, draw, startBattle, type Command } from '../battle/battle';
import { applyMarket, grantPracticeDrops, type MarketAction } from '../inventory/store';
import { settleBattle } from '../battle/save';
import { createInitialSave, parseBackup, validateSave, type SaveData } from './schema';

const slot = 'latest';
const recoveryLimit = 3;
const store = 'saves';

interface SaveHistory {
  current: { schemaVersion: number };
  recovery: unknown[];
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
      if (history && initializeOnly && history.current.schemaVersion === current.schemaVersion) {
        await tx.done;
        return current;
      }
      const next = validateSave(update(current));
      const recovery = history ? [history.current, ...history.recovery].slice(0, recoveryLimit) : [];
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
    recordExercise(date: string, exerciseId: string, now = new Date()) {
      return write((current) => {
        if (date !== today(now)) throw new Error('日付が変わりました。今日のメニューを確認してください。');
        const entry = completeExercise(current.training, date, exerciseId);
        return {
          ...current,
          tp: (Math.round(current.tp * 100) + entry.earnedCents) / 100,
          savedAt: now.toISOString(),
          training: [...current.training, entry],
        };
      });
    },
    grow(action: Action, cost: number) {
      return write((current) => {
        if (current.battle) throw new Error('育成する前に戦闘を終了してください。');
        return {
          ...current,
          ...applyGrowth(current.growth, current.tp, action, cost, true),
          savedAt: new Date().toISOString(),
        };
      });
    },
    market(action: MarketAction) {
      return write((current) => {
        if (current.battle) throw new Error('戦闘を終了してから操作してください。');
        const market = applyMarket({ inventory: current.inventory, growth: current.growth, gold: current.gold }, action);
        return { ...current, ...market, savedAt: new Date().toISOString() };
      });
    },
    beginBattle(id = crypto.randomUUID(), seed = Math.floor(Math.random() * 4294967296)) {
      return write((current) => {
        if (current.battle) throw new Error('すでに戦闘があります。');
        return { ...current, battle: { ...startBattle(current.growth, id, seed, 'standard', undefined, current.inventory), identified: current.identifiedEnemies }, savedAt: new Date().toISOString() };
      });
    },
    battleAction(id: string, revision: number, command: Command) {
      return write((current) => {
        if (current.battle?.id !== id || current.battle.revision !== revision) {
          throw new Error('戦闘状態が更新されています。開き直して確認してください。');
        }
        if (command.kind === 'item' && !Object.hasOwn(current.inventory.item, command.id)) throw new Error('道具を持っていません。');
        if (command.kind === 'item' && current.inventory.item[command.id]! < 1) throw new Error('道具を持っていません。');
        const battle = act(current.battle, command);
        const settled = settleBattle(battle, current.growth, current.gold, current.inventory);
        const inventory = structuredClone(current.inventory);
        if (battle.spentItem) {
          inventory.item[battle.spentItem] = inventory.item[battle.spentItem]! - 1;
          delete battle.spentItem;
        }
        if (battle.result === 'victory') {
          const drops = grantPracticeDrops({ ...settled, inventory }, () => draw(battle),
            battle.allies.map((unit) => unit.gearEffects?.dropBonus ?? 0));
          if (drops.length) battle.log = [...battle.log.slice(-11), 'ドロップ：' + drops.join('・')];
        }
        const battleHistory = battle.result === 'ongoing' ? current.battleHistory : [
          { id: battle.id, outcome: battle.result, round: battle.round, log: battle.log },
          ...current.battleHistory,
        ].slice(0, 30);
        return { ...current, ...settled, inventory, battle, battleHistory,
          identifiedEnemies: battle.identified ?? current.identifiedEnemies, savedAt: new Date().toISOString() };
      });
    },
    closeBattle(id: string) {
      return write((current) => {
        if (current.battle?.id !== id || current.battle.result === 'ongoing') throw new Error('終了した戦闘がありません。');
        return { ...current, battle: null, savedAt: new Date().toISOString() };
      });
    },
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
