import layout from '../../data/dungeon.json';
import quests from '../../data/quests.json';
import { goldLimit } from '../core/initial-state';
import { creditGold, economyRules } from '../inventory/economy';
import { totalStats, type Market } from '../inventory/store';
import { beginQuest, recordQuestEvent, reportQuest, type Objective, type QuestProgress } from '../quest/progress';
import { damageFloor, markOnce } from './dungeon-rules';
import type { Direction, Position } from './terrain';
import { areaAt, returnToBase, type FieldState } from './world';

export const dungeonMap = layout;
export const dungeonBoss = layout.boss;
type Floor = keyof typeof layout.floors;
export type DungeonLocation = Position & { floor: Floor };
export type QuestId = keyof typeof quests;
export const guildQuests = quests as Record<QuestId, {
  name: string; objective: Objective; main: boolean; gold?: number;
}>;
export type Encounter = 'wild' | 'boss';

export interface DungeonProgress {
  location: DungeonLocation | null;
  flags: string[];
  opened: string[];
  visited: string[];
  quest: Partial<Record<QuestId, QuestProgress>>;
  bossWins: number;
  encounterSteps: number | null;
  fight: { id: string; kind: Encounter } | null;
}

export interface DungeonState extends Market {
  field: FieldState;
  dungeon: DungeonProgress;
}
export type DungeonAction =
  | { kind: 'enter' | 'interact' | 'checkpoint' | 'entrance' }
  | { kind: 'step'; direction: Direction }
  | { kind: 'accept' | 'report' | 'cancel'; quest: QuestId };

const deltas: Record<Direction, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

export function newDungeon(): DungeonProgress {
  return { location: null, flags: [], opened: [], visited: [], quest: {}, bossWins: 0, encounterSteps: null, fight: null };
}

export function tile(location: DungeonLocation) {
  return layout.floors[location.floor].rows[location.y]?.[location.x] ?? '#';
}

function has(state: DungeonProgress, id: string) {
  return state.flags.includes(id);
}

function mark(state: DungeonProgress, id: string) {
  state.flags = [...markOnce(state.flags, id)];
}

function locationKey(location: DungeonLocation) {
  return `${location.floor}:${location.x},${location.y}`;
}

function place(dungeon: DungeonProgress, next: DungeonLocation) {
  dungeon.location = next;
  dungeon.visited = [...markOnce(dungeon.visited, locationKey(next))];
}

function floorStart(floor: Floor): DungeonLocation {
  return { ...layout.floors[floor].start, floor };
}

function fromLayout(value: { floor: string; x: number; y: number }): DungeonLocation {
  return { floor: value.floor as Floor, x: value.x, y: value.y };
}

function nextRandom(field: FieldState) {
  field.rng = (Math.imul(field.rng, 1664525) + 1013904223) >>> 0;
  return field.rng;
}

interface Prizes {
  gold?: number;
  items?: Record<string, number>;
  equipment?: Record<string, number>;
  spheres?: Record<string, number>;
}

function grant(state: DungeonState, prize: Prizes) {
  if (prize.gold) state.gold = Math.min(goldLimit, creditGold(state.gold, prize.gold));
  for (const [items, count, cap] of [
    [state.inventory.item, prize.items, economyRules.itemLimit],
    [state.inventory.equipment, prize.equipment, Number.MAX_SAFE_INTEGER],
    [state.growth.inventory, prize.spheres, economyRules.itemLimit],
  ] as const) {
    for (const [id, amount] of Object.entries(count ?? {})) items[id] = Math.min(cap, (items[id] ?? 0) + amount);
  }
}

function isChest(key: string): key is keyof typeof layout.chests {
  return Object.hasOwn(layout.chests, key);
}

export function actionLabel(dungeon: DungeonProgress) {
  const current = dungeon.location;
  if (!current) return;
  const key = tile(current);
  if (isChest(key) && !dungeon.opened.includes(key) && (key !== 'G' || dungeon.bossWins)) return '宝箱を開ける';
  if (key === 'E') return '野外へ出る';
  if (key === 'A') return '地下1階へ';
  if (key === 'V') return '地下2階へ';
  if (key === 'K' && !has(dungeon, 'key')) return '鍵を拾う';
  if (key === 'S' && !has(dungeon, 'switch')) return 'スイッチを押す';
  if (key === 'B') return dungeon.bossWins ? 'ボスと再戦' : 'ボスに挑む';
}

export function dungeonAction(source: DungeonState, action: DungeonAction, unrestricted = false) {
  const state = structuredClone(source);
  const dungeon = state.dungeon;
  let message = '';
  let encounter: Encounter | undefined;
  if (action.kind === 'accept' || action.kind === 'cancel' || action.kind === 'report') {
    if (!unrestricted && (dungeon.location || areaAt(state.field.position) !== 'town')) throw new Error('クエストの手続きは街のギルドで行います。');
    const definition = guildQuests[action.quest];
    const current = dungeon.quest[action.quest];
    if (action.kind === 'accept') {
      dungeon.quest[action.quest] = beginQuest(current);
      return { state, message: 'クエストを受注しました。' };
    }
    if (!current || current.status !== 'active') throw new Error('受注中のクエストがありません。');
    if (action.kind === 'cancel') {
      if (definition.main) throw new Error('メインクエストは取り消せません。');
      delete dungeon.quest[action.quest];
      return { state, message: '受注を取り消しました。' };
    }
    dungeon.quest[action.quest] = reportQuest(current, definition.objective, state.inventory.item);
    if (definition.objective.kind === 'collect') {
      const { itemId, quantity } = definition.objective;
      state.inventory.item[itemId] = state.inventory.item[itemId]! - quantity;
    }
    if (definition.gold) grant(state, { gold: definition.gold });
    return { state, message: definition.gold ? `報告しました。+${definition.gold} G` : '報告しました。' };
  }
  if (action.kind === 'enter') {
    if (dungeon.location || (!unrestricted && (state.field.position.x !== layout.entrance.x || state.field.position.y !== layout.entrance.y))) {
      throw new Error('ダンジョン入口で入れます。');
    }
    place(dungeon, floorStart('B1'));
    return { state, message: '遺跡に入りました。' };
  }
  const current = dungeon.location;
  if (!current) throw new Error('ダンジョンに入ってください。');
  if (action.kind === 'checkpoint' || action.kind === 'entrance') {
    const atCheckpoint = tile(current) === 'Q';
    if (!has(dungeon, 'checkpoint') || (action.kind === 'checkpoint' ? tile(current) !== 'E' : !atCheckpoint)) {
      throw new Error('チェックポイント間の移動は入口か解放地点で使えます。');
    }
    place(dungeon, action.kind === 'checkpoint' ? fromLayout(layout.checkPoint) : floorStart('B1'));
    return { state, message: 'チェックポイント間を移動しました。' };
  }
  if (action.kind === 'interact') {
    const key = tile(current);
    if (!actionLabel(dungeon)) throw new Error('ここで調べられるものがありません。');
    if (isChest(key)) {
      dungeon.opened = [...markOnce(dungeon.opened, key)];
      grant(state, layout.chests[key]);
      message = '宝箱の中身を入手しました。';
    } else if (key === 'E') { dungeon.location = null; message = '野外へ出ました。'; }
    else if (key === 'A' || key === 'V') { place(dungeon, key === 'A' ? { x: 12, y: 5, floor: 'B1' } : floorStart('B2')); }
    else if (key === 'K') { mark(dungeon, 'key'); message = '遺跡の鍵を拾いました。'; }
    else if (key === 'S') { mark(dungeon, 'switch'); message = '離れた場所で壁が開く音がしました。'; }
    else if (key === 'B') encounter = 'boss';
    return { state, message, encounter };
  }
  if (action.kind !== 'step') throw new Error('操作が見つかりません。');
  const [dx, dy] = deltas[action.direction];
  const destination = { ...current, x: current.x + dx, y: current.y + dy };
  const key = tile(destination);
  if (key === '#' || (key === 'H' && !has(dungeon, 'switch'))) return { state: source, message: '' };
  if ((key === 'D' && !has(dungeon, 'key')) || (key === 'L' && !has(dungeon, 'plate'))) {
    return { state: source, message: '扉が閉まっています。' };
  }
  if (key === 'G' && !dungeon.bossWins) return { state: source, message: '番人の先へは進めません。' };

  place(dungeon, destination);
  state.field.steps++;
  const protectedStep = state.field.holySteps > 0;
  if (protectedStep) {
    state.field.holySteps--;
    if (!state.field.holySteps) message = '聖水の効果が切れました。';
  }
  if (key === 'Q' && !has(dungeon, 'checkpoint')) { mark(dungeon, 'checkpoint'); message = 'チェックポイントを解放しました。'; }
  if (key === 'F' && !has(dungeon, 'plate')) { mark(dungeon, 'plate'); message = '床スイッチで扉が開きました。'; }
  if (key === 'D') mark(dungeon, 'door');
  if (key === 'H') mark(dungeon, 'hidden');
  if (key === 'X') {
    for (const [id, member] of Object.entries(state.growth.members)) member.hp = damageFloor(member.hp, totalStats(state, id).hp);
    message = 'ダメージ床を踏みました。';
  }
  if (key === 'P') { place(dungeon, { floor: 'B2', x: 2, y: 7 }); message = '地下2階に落ちました。'; }
  if (key === 'U') { place(dungeon, { floor: 'B1', x: 11, y: 7 }); message = '転移床で移動しました。'; }
  if (key === '.' && !protectedStep) {
    const steps = dungeon.encounterSteps ?? 5 + nextRandom(state.field) % 31;
    dungeon.encounterSteps = steps <= 1 ? null : steps - 1;
    if (steps <= 1) encounter = 'wild';
  }
  return { state, message, encounter };
}

export function dungeonVictory(state: DungeonState, kind: Encounter) {
  const dungeon = state.dungeon;
  if (kind === 'boss') {
    dungeon.bossWins++;
    if (dungeon.bossWins === 1) grant(state, layout.firstVictory);
  }
  const enemyId = kind === 'boss' ? layout.boss.id : 'practice-slime';
  for (const id of Object.keys(dungeon.quest) as QuestId[]) {
    const quest = dungeon.quest[id]!;
    dungeon.quest[id] = recordQuestEvent(quest, guildQuests[id].objective, { kind: 'defeat', enemyId });
  }
}

export function leaveAfterDefeat(state: DungeonState) {
  state.dungeon.location = null;
  state.field = returnToBase(state.field);
}
