import { openDB, type DBSchema } from 'idb';
import { completeExercise, today } from '../training/training';
import { applyGrowth, type Action } from '../sphere/board';
import { act, draw, startBattle, type Command } from '../battle/battle';
import { applyMarket, grantPracticeDrops, type MarketAction } from '../inventory/store';
import { settleBattle } from '../battle/save';
import { areaAt, returnToBase, stepField } from '../field/world';
import type { Direction } from '../field/terrain';
import { dungeonAction, dungeonVictory, leaveAfterDefeat, type DungeonAction } from '../field/dungeon';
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

  async function write(update: (current: SaveData) => unknown, initializeOnly = false,
    checkpoint: (before: SaveData, after: SaveData) => boolean = () => true) {
    const tx = db.transaction(store, 'readwrite');
    try {
      const history = await tx.store.get(slot);
      const current = history ? validateSave(history.current) : createInitialSave();
      if (history && initializeOnly && history.current.schemaVersion === current.schemaVersion) {
        await tx.done;
        return current;
      }
      const changed = update(current);
      if (history && changed === current) {
        await tx.done;
        return current;
      }
      const next = validateSave(changed);
      const recovery = !history ? [] : checkpoint(current, next)
        ? [history.current, ...history.recovery].slice(0, recoveryLimit) : history.recovery;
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
        const area = areaAt(current.field.position);
        if (['buy', 'sell', 'bulkSell', 'buyback'].includes(action.kind) && area !== 'town') {
          throw new Error('売買は街の店で利用できます。');
        }
        if (action.kind === 'rest' && area !== (action.inn ? 'town' : 'base')) {
          throw new Error(action.inn ? '宿屋は街にあります。' : '無料の全快は拠点で利用できます。');
        }
        const market = applyMarket({ inventory: current.inventory, growth: current.growth, gold: current.gold }, action);
        return { ...current, ...market, savedAt: new Date().toISOString() };
      });
    },
    fieldStep(direction: Direction, now = Date.now()) {
      return write((current) => {
        if (current.battle || current.dungeon.location) throw new Error('フィールドで移動できる状態ではありません。');
        const result = stepField(current.field, direction);
        if (result.field === current.field) return current;
        const field = result.field;
        if (now - field.checkpointAt >= 5000 || areaAt(current.field.position) !== areaAt(field.position) || result.encounter) {
          field.checkpointAt = now;
        }
        const battle = result.encounter
          ? { ...startBattle(current.growth, crypto.randomUUID(), result.seed!, 'standard', undefined, current.inventory),
            identified: current.identifiedEnemies }
          : null;
        field.battleId = battle?.id ?? null;
        return { ...current, field, battle, savedAt: new Date(now).toISOString() };
      }, false, (before, after) => before.field.checkpointAt !== after.field.checkpointAt || after.battle !== null);
    },
    useFieldItem(id: 'return-stone' | 'holy-water') {
      return write((current) => {
        if (current.battle) throw new Error('戦闘中に使えない道具です。');
        if (current.dungeon.location) throw new Error('野外で使う道具です。');
        const count = current.inventory.item[id] ?? 0;
        if (count < 1) throw new Error('道具を持っていません。');
        if (id === 'return-stone' && areaAt(current.field.position) === 'base') throw new Error('すでに拠点にいます。');
        const inventory = { ...current.inventory, item: { ...current.inventory.item, [id]: count - 1 } };
        const field = id === 'return-stone' ? returnToBase(current.field) : { ...current.field, holySteps: 200 };
        return { ...current, field, inventory, savedAt: new Date().toISOString() };
      });
    },
    async dungeon(action: DungeonAction, now = Date.now()) {
      let notice = '';
      const saved = await write((current) => {
        if (current.battle) throw new Error('戦闘中に操作できません。');
        const source = { dungeon: current.dungeon, field: current.field, growth: current.growth, inventory: current.inventory, gold: current.gold };
        const result = dungeonAction(source, action);
        notice = result.message;
        if (result.state === source) return current;
        const next = result.state;
        const id = result.encounter ? crypto.randomUUID() : undefined;
        if (id) next.field.rng = (Math.imul(next.field.rng, 1664525) + 1013904223) >>> 0;
        const battle = id ? {
          ...startBattle(next.growth, id, next.field.rng, 'standard', undefined, next.inventory, result.encounter === 'boss'),
          identified: current.identifiedEnemies,
        } : null;
        if (id && result.encounter) next.dungeon.fight = { id, kind: result.encounter };
        if (action.kind !== 'step' || battle || notice || now - next.field.checkpointAt >= 5000) next.field.checkpointAt = now;
        return { ...current, ...next, battle, savedAt: new Date(now).toISOString() };
      }, false, (before, after) => action.kind !== 'step' || before.field.checkpointAt !== after.field.checkpointAt || after.battle !== null);
      return { saved, notice };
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
        if (battle.result === 'victory' && !battle.boss) {
          const drops = grantPracticeDrops({ ...settled, inventory }, () => draw(battle),
            battle.allies.map((unit) => unit.gearEffects?.dropBonus ?? 0));
          if (drops.length) battle.log = [...battle.log.slice(-11), 'ドロップ：' + drops.join('・')];
        }
        const adventure = { ...settled, inventory, field: current.field, dungeon: structuredClone(current.dungeon) };
        if (battle.result === 'victory' && current.dungeon.fight) {
          const first = battle.boss && current.dungeon.bossWins === 0;
          dungeonVictory(adventure, current.dungeon.fight.kind);
          if (first) battle.log = [...battle.log.slice(-11), '初勝利報酬：毒よけの指輪を入手しました。'];
        }
        if (battle.result === 'defeat' && current.dungeon.fight) leaveAfterDefeat(adventure);
        else if (battle.result === 'defeat' && current.field.battleId) adventure.field = returnToBase(current.field);
        const battleHistory = battle.result === 'ongoing' ? current.battleHistory : [
          { id: battle.id, outcome: battle.result, round: battle.round, log: battle.log, enemyId: battle.enemies[0]!.id, metrics: battle.metrics },
          ...current.battleHistory,
        ].slice(0, 30);
        return { ...current, ...adventure, battle, battleHistory,
          identifiedEnemies: battle.identified ?? current.identifiedEnemies, savedAt: new Date().toISOString() };
      });
    },
    closeBattle(id: string) {
      return write((current) => {
        if (current.battle?.id !== id || current.battle.result === 'ongoing') throw new Error('終了した戦闘がありません。');
        return { ...current, battle: null, field: { ...current.field, battleId: null }, dungeon: { ...current.dungeon, fight: null }, savedAt: new Date().toISOString() };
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
