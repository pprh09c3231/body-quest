import { useEffect, useRef, useState } from 'react';
import { areaAt, fieldMap, type FieldState } from '../field/world';
import type { Direction } from '../field/terrain';
import { dungeonMap } from '../field/dungeon';

const controls: Record<Direction, { mark: string; label: string }> = {
  up: { mark: '▲', label: '上へ' }, left: { mark: '◀', label: '左へ' },
  down: { mark: '▼', label: '下へ' }, right: { mark: '▶', label: '右へ' },
};
const keyDirections: Record<string, Direction> = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  w: 'up', s: 'down', a: 'left', d: 'right',
};
type FieldView = ReturnType<typeof import('../scenes/field-view').mountFieldView>;

export function FieldPanel({ field, inventory, disabled, move, useItem, rest, shop, guild, dungeon, dungeonDebug, debug, exit }: {
  field: FieldState; inventory: Record<string, number>; disabled: boolean;
  move: (direction: Direction) => void;
  useItem: (id: 'return-stone' | 'holy-water') => void;
  rest: () => void;
  shop: () => void;
  guild: () => void;
  dungeon: () => void;
  dungeonDebug: () => void;
  debug: () => void;
  exit: () => void;
}) {
  const [overview, setOverview] = useState(false);
  const [menu, setMenu] = useState(false);
  const parent = useRef<HTMLDivElement>(null);
  const view = useRef<FieldView | undefined>(undefined);
  const repeat = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const touchPointer = useRef<number | undefined>(undefined);
  const latest = useRef({ field, overview, move, stopped: disabled || menu || overview });
  latest.current = { field, overview, move, stopped: disabled || menu || overview };
  const area = areaAt(field.position);
  const atEntrance = field.position.x === dungeonMap.entrance.x && field.position.y === dungeonMap.entrance.y;

  useEffect(() => {
    let alive = true;
    void import('../scenes/field-view').then(({ mountFieldView }) => {
      if (!alive || !parent.current) return;
      view.current = mountFieldView(parent.current, latest.current.field.position, latest.current.overview);
    }).catch((error: unknown) => console.error('フィールドを表示できませんでした。', error));
    return () => {
      alive = false;
      view.current?.destroy();
      view.current = undefined;
    };
  }, []);

  useEffect(() => {
    view.current?.show(field.position, overview);
  }, [field.position, overview]);

  function stop() {
    if (repeat.current !== undefined) clearInterval(repeat.current);
    repeat.current = undefined;
    touchPointer.current = undefined;
  }

  function walk(direction: Direction) {
    if (!latest.current.stopped) latest.current.move(direction);
  }

  function hold(direction: Direction) {
    stop();
    walk(direction);
    const startedAt = performance.now();
    repeat.current = setInterval(() => {
      if (performance.now() - startedAt >= 250) walk(direction);
    }, 125);
  }

  useEffect(() => {
    const onDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && target.matches('input, textarea, select, [contenteditable]')) return;
      const direction = keyDirections[event.key] ?? keyDirections[event.key.toLowerCase()];
      if (!direction || latest.current.stopped) return;
      event.preventDefault();
      if (!event.repeat) hold(direction);
    };
    const onUp = (event: KeyboardEvent) => {
      if (keyDirections[event.key] || keyDirections[event.key.toLowerCase()]) stop();
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', stop);
    return () => {
      stop();
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', stop);
    };
  }, []);

  return <section className="field-panel" aria-label="フィールド">
    <div className="battle-heading">
      <h2>{area === 'base' ? '拠点' : area === 'town' ? '街' : fieldMap.name}</h2>
      <span>座標 {field.position.x}, {field.position.y}・{field.steps}歩</span>
      <button onClick={exit}>ホームへ</button>
    </div>
    <div ref={parent} className="field-canvas" aria-label={overview ? 'フィールド全体地図' : '見下ろしフィールド'} />
    {field.holySteps > 0 && <p>聖水　あと {field.holySteps} 歩</p>}
    <div className="field-footer">
      <div className="field-pad" aria-label="方向キー">
        {(Object.keys(controls) as Direction[]).map((direction) => {
          const control = controls[direction];
          return <button key={direction} data-direction={direction} aria-label={control.label}
            disabled={menu || overview} onPointerDown={(event) => {
              if (event.button !== 0 || touchPointer.current !== undefined) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              hold(direction);
              touchPointer.current = event.pointerId;
            }} onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}
            onClick={(event) => { if (event.detail === 0) walk(direction); }}>{control.mark}</button>;
        })}
      </div>
      <div className="actions">
        <button onClick={() => { stop(); setMenu(!menu); }}>{menu ? 'メニューを閉じる' : 'メニュー'}</button>
        <button onClick={() => { stop(); setOverview(!overview); }}>{overview ? '地図を閉じる' : '全体地図'}</button>
        {overview && <span>訪問済み {field.explored.length} タイル</span>}
        {area === 'base' && <button disabled={disabled} onClick={rest}>拠点で全快</button>}
        {area === 'town' && <>
          <button disabled={disabled} onClick={shop}>店・宿屋</button>
          <button disabled={disabled} onClick={guild}>ギルド</button>
        </>}
        {atEntrance && <button disabled={disabled} onClick={dungeon}>遺跡へ入る</button>}
        <button onClick={dungeonDebug}>遺跡・クエストデバッグ</button>
        <button onClick={debug}>戦闘デバッグ</button>
        {menu && <>
          <button disabled={disabled || !(inventory['holy-water'] ?? 0)} onClick={() => useItem('holy-water')}>
            聖水を使う（{inventory['holy-water'] ?? 0}）
          </button>
          <button disabled={disabled || area === 'base' || !(inventory['return-stone'] ?? 0)} onClick={() => useItem('return-stone')}>
            帰還の石を使う（{inventory['return-stone'] ?? 0}）
          </button>
        </>}
      </div>
    </div>
  </section>;
}
