import { useEffect, useRef, useState } from 'react';
import { act, startBattle, type Battle, type Command } from '../battle/battle';
import { settleBattle } from '../battle/save';
import { actionLabel, dungeonAction, dungeonMap, dungeonVictory, guildQuests, leaveAfterDefeat, newDungeon, tile,
  type DungeonAction, type DungeonLocation, type DungeonState, type QuestId } from '../field/dungeon';
import { createField } from '../field/world';
import { canCompleteQuest } from '../quest/progress';
import { createGrowth } from '../sphere/board';
import { createInventory } from '../inventory/store';
import { Fight } from './BattlePanel';

const moves = { up: '上へ', left: '左へ', down: '下へ', right: '右へ' } as const;
const markers: Record<string, string> = { K: '鍵', W: '箱', C: '箱', G: '箱', S: 'SW', F: 'SW', Q: 'CP', A: '↑', V: '↓',
  E: '口', D: '扉', L: '扉', H: '隠', X: '傷', P: '穴', U: '転', B: '敵' };
type Send = (action: DungeonAction) => void;
const keys: Record<string, 'up' | 'down' | 'left' | 'right'> = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  w: 'up', s: 'down', a: 'left', d: 'right',
};

export function GuildPanel({ state, send, exit, busy }: { state: DungeonState; send: Send; exit: () => void; busy: boolean }) {
  return <section className="dungeon-panel" aria-label="街のギルド">
    <div className="battle-heading"><h2>街のギルド</h2><button onClick={exit}>戻る</button></div>
    {Object.entries(guildQuests).map(([key, quest]) => {
      const id = key as QuestId;
      const progress = state.dungeon.quest[id];
      const ready = progress && canCompleteQuest(progress, quest.objective, state.inventory.item);
      return <article key={id} className="quest-entry">
        <h3>{quest.name}</h3>
        <p>{quest.objective.kind === 'collect'
          ? `やくそう ${state.inventory.item.herb ?? 0}/${quest.objective.quantity} 個。報告時に納品して ${quest.gold} G。`
          : `受注後に番人を倒して報告。討伐 ${progress?.defeats ?? 0}/1。`}</p>
        {!progress && <button disabled={busy} onClick={() => send({ kind: 'accept', quest: id })}>受注する</button>}
        {progress?.status === 'active' && <div className="actions">
          <button disabled={busy || !ready} onClick={() => send({ kind: 'report', quest: id })}>報告する</button>
          {!quest.main && <button disabled={busy} onClick={() => send({ kind: 'cancel', quest: id })}>受注を取り消す</button>}
        </div>}
        {progress?.status === 'completed' && <p>報告済み</p>}
      </article>;
    })}
  </section>;
}

export function DungeonPanel({ state, send, exit, busy }: { state: DungeonState; send: Send; exit: () => void; busy: boolean }) {
  const { dungeon } = state;
  const point = dungeon.location!;
  const current = tile(point);
  const label = actionLabel(dungeon);
  const latest = useRef({ send, busy });
  latest.current = { send, busy };
  const interval = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  function stop() {
    if (interval.current !== undefined) clearInterval(interval.current);
    interval.current = undefined;
  }
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && event.target.matches('select, input, textarea')) return;
      const direction = keys[event.key] ?? keys[event.key.toLowerCase()];
      if (!direction) return;
      event.preventDefault();
      if (!latest.current.busy) latest.current.send({ kind: 'step', direction });
    };
    window.addEventListener('keydown', handler);
    window.addEventListener('blur', stop);
    return () => {
      stop();
      window.removeEventListener('keydown', handler);
      window.removeEventListener('blur', stop);
    };
  }, []);
  return <section className="dungeon-panel" aria-label="ダンジョン">
    <div className="battle-heading">
      <h2>{dungeonMap.name} 地下{point.floor === 'B1' ? '1' : '2'}階</h2>
      <span>座標 {point.x}, {point.y}</span>
      <button onClick={exit}>ホームへ</button>
    </div>
    <div className="dungeon-layout">
      <div className="dungeon-grid" role="img" aria-label="見下ろしダンジョン地図">
        {dungeonMap.floors[point.floor].rows.map((row, y) => Array.from(row, (cell, x) => {
          const selected = x === point.x && y === point.y;
          const open = (cell === 'D' && dungeon.flags.includes('door')) || (cell === 'L' && dungeon.flags.includes('plate'));
          const wall = cell === '#' || (cell === 'H' && !dungeon.flags.includes('switch'));
          const feature = open || dungeon.opened.includes(cell) ? '' : markers[cell];
          return <span key={y + ',' + x} className={`dungeon-tile ${wall ? 'wall' : ''} ${selected ? 'hero' : ''}`}>
            {selected ? '◆' : wall ? '' : feature}
          </span>;
        }))}
      </div>
      <div className="dungeon-side">
        <div className="field-pad" aria-label="方向キー">
          {(Object.keys(moves) as (keyof typeof moves)[]).map((direction) => <button key={direction} data-direction={direction}
            aria-label={moves[direction]} onPointerDown={(event) => {
              if (event.button !== 0 || busy) return;
              stop();
              event.currentTarget.setPointerCapture(event.pointerId);
              send({ kind: 'step', direction });
              const started = performance.now();
              interval.current = setInterval(() => {
                if (!latest.current.busy && performance.now() - started >= 250) latest.current.send({ kind: 'step', direction });
              }, 125);
            }} onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}
            onClick={(event) => { if (event.detail === 0 && !busy) send({ kind: 'step', direction }); }}>
            {{ up: '▲', left: '◀', down: '▼', right: '▶' }[direction]}</button>)}
        </div>
        {label && <button disabled={busy} onClick={() => send({ kind: 'interact' })}>{label}</button>}
        {dungeon.flags.includes('checkpoint') && current === 'E' &&
          <button disabled={busy} onClick={() => send({ kind: 'checkpoint' })}>チェックポイントへ</button>}
        {dungeon.flags.includes('checkpoint') && current === 'Q' &&
          <button disabled={busy} onClick={() => send({ kind: 'entrance' })}>入口へ</button>}
        <p>探索 {dungeon.visited.length} タイル・宝箱 {dungeon.opened.length}/3・ボス勝利 {dungeon.bossWins}回</p>
        {state.field.holySteps > 0 && <p>聖水 あと{state.field.holySteps}歩</p>}
      </div>
    </div>
  </section>;
}

function createLab(): DungeonState {
  const growth = createGrowth();
  const field = createField(42);
  field.holySteps = 200;
  return { field, growth, dungeon: newDungeon(), inventory: createInventory(growth), gold: 500 };
}

export function DungeonLab({ exit }: { exit: () => void }) {
  const [state, setState] = useState(createLab);
  const [battle, setBattle] = useState<Battle>();
  const [notice, setNotice] = useState('');
  const [guild, setGuild] = useState(false);
  const [shortFight, setShortFight] = useState(true);

  function send(action: DungeonAction) {
    try {
      const result = dungeonAction(state, action, true);
      setState(result.state);
      setNotice(result.message);
      if (result.encounter) {
        const next = startBattle(result.state.growth, 'debug', 42, 'standard', undefined, result.state.inventory, result.encounter === 'boss');
        if (shortFight) next.enemies[0]!.hp = 1;
        setBattle(next);
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '操作できません。');
    }
  }

  function battleAction(command: Command) {
    if (!battle) return;
    try {
      if (command.kind === 'item' && !state.inventory.item[command.id]) throw new Error('道具を持っていません。');
      const next = act(battle, command);
      const practice = structuredClone(state);
      if (next.spentItem) {
        practice.inventory.item[next.spentItem] = (practice.inventory.item[next.spentItem] ?? 0) - 1;
      }
      if (next.result !== 'ongoing') {
        Object.assign(practice, settleBattle(next, practice.growth, practice.gold, practice.inventory));
        if (next.result === 'victory') dungeonVictory(practice, next.boss ? 'boss' : 'wild');
        if (next.result === 'defeat') leaveAfterDefeat(practice);
      }
      setBattle(next);
      setState(practice);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '戦闘を進められません。');
    }
  }

  function jump(location: DungeonLocation) {
    const dungeon = { ...state.dungeon, location, visited: [...new Set([...state.dungeon.visited, `${location.floor}:${location.x},${location.y}`])] };
    setState({ ...state, dungeon });
    setGuild(false);
    setNotice('');
  }

  return <section className="dungeon-panel" aria-label="ダンジョン・クエストデバッグ">
    <div className="battle-heading"><h2>ダンジョン・クエストデバッグ</h2><button onClick={exit}>フィールドへ</button></div>
    <p>練習用 {state.gold.toLocaleString('ja-JP')} G・実セーブには反映されません。</p>
    {!battle && <div className="actions">
      <button onClick={() => jump({ floor: 'B1', x: 1, y: 5 })}>仕掛けの入口へ</button>
      <button onClick={() => jump({ floor: 'B2', x: 11, y: 5 })}>ボス前へ</button>
      <button onClick={() => setGuild(true)}>ギルドを開く</button>
      <label><input type="checkbox" checked={shortFight} onChange={(event) => setShortFight(event.currentTarget.checked)} />敵HPを1にして試す</label>
      <button onClick={() => { setState(createLab()); setGuild(false); setNotice('練習データを初期化しました。'); }}>練習データを初期化</button>
    </div>}
    {battle ? <Fight battle={battle} busy={false} stock={state.inventory.item} debug dispatch={battleAction}
      close={() => setBattle(undefined)} setup={() => undefined} showEffectSetup={false} />
      : guild ? <GuildPanel state={state} send={send} busy={false} exit={() => setGuild(false)} />
      : state.dungeon.location && <DungeonPanel state={state} send={send} busy={false} exit={exit} />}
    {notice && <p role="status">{notice}</p>}
    {!battle && <p>やくそう {state.inventory.item.herb ?? 0}個・毒よけの指輪 {state.inventory.equipment['antidote-ring'] ?? 0}個</p>}
  </section>;
}
