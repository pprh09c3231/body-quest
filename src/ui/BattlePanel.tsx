import { useEffect, useRef, useState } from 'react';
import { act, currentFighter, opponent, scenarios, skills, startBattle, type Battle, type Command, type Scenario } from '../battle/battle';
import { createGrowth } from '../sphere/board';

const debugRoster = createGrowth();

function BattleArt() {
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let alive = true;
    let dispose: (() => void) | undefined;
    void import('../scenes/battle-view').then(({ mountBattleView }) => {
      if (!alive || !container.current) return;
      const game = mountBattleView(container.current);
      dispose = () => game.destroy(true);
    }).catch((error: unknown) => console.error('戦闘の仮素材を表示できませんでした。', error));
    return () => {
      alive = false;
      dispose?.();
    };
  }, []);
  return <div className="battle-art" ref={container} aria-hidden="true" />;
}

function Fight({ battle, busy, debug, dispatch, close }: {
  battle: Battle; busy: boolean; debug: boolean; dispatch: (command: Command) => void; close: () => void;
}) {
  const actor = currentFighter(battle);
  const enemyTurn = actor ? battle.enemies.includes(actor) : false;
  const skill = actor ? skills[actor.id as keyof typeof skills] : undefined;
  const [targetSelection, setTargetSelection] = useState<{ revision: number; id: string }>();
  const targets = battle.allies.filter(({ hp }) => hp > 0);
  const target = targetSelection?.revision === battle.revision ? targetSelection.id : actor?.id;
  const attempted = useRef('');
  const actionKey = `${battle.id}:${battle.revision}`;

  useEffect(() => {
    if (!enemyTurn || busy || attempted.current === actionKey) return;
    const timer = window.setTimeout(() => {
      attempted.current = actionKey;
      dispatch({ kind: 'enemy' });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [actionKey, busy, dispatch, enemyTurn]);

  const outcome = battle.result === 'victory' ? (debug ? '勝利' : `勝利・${opponent.gold} G 獲得`)
    : battle.result === 'defeat' ? '敗北' : '逃走成功';
  const labels = new Map([...battle.allies, ...battle.enemies].map(({ id, name }) => [id, name]));
  const opponentAlive = battle.enemies.find(({ hp }) => hp > 0);

  return <>
    <div className="battle-heading">
      <h2>{debug ? 'デバッグ戦闘' : '戦闘'}</h2>
      <span>{battle.round}ターン目</span>
      <button disabled={busy} onClick={close}>{battle.result === 'ongoing' && !debug ? '戦闘を中断' : '終了'}</button>
    </div>
    <div className="battle-content">
      <figure className="battle-opponent">
        <figcaption>{battle.enemies[0]!.name}・仮素材</figcaption>
        <BattleArt />
        <meter className="battle-hp" aria-label="敵HPゲージ" max={battle.enemies[0]!.stats.hp} value={battle.enemies[0]!.hp} />
      </figure>
      <div>
        <ul className="battle-allies">
          {battle.allies.map((unit) => <li key={unit.id}>
            <strong>{unit.name}{unit.hp === 0 ? '（戦闘不能）' : ''}</strong>
            <span>HP {unit.hp}/{unit.stats.hp}　MP {unit.mp}/{unit.stats.mp}</span>
            <meter className="battle-hp" aria-label={`${unit.name} HP`} max={unit.stats.hp} value={unit.hp} />
            <meter className="battle-mp" aria-label={`${unit.name} MP`} max={unit.stats.mp} value={unit.mp} />
            {unit.defenseTurns > 0 && <span>防御強化 {unit.defenseTurns}</span>}
          </li>)}
        </ul>
        {battle.result === 'ongoing' && <p>行動順　{battle.order.slice(battle.turn).map((id) => labels.get(id)).join(' → ')}</p>}
      </div>
    </div>
    {battle.result !== 'ongoing' ? <p role="status">{outcome}</p> : <>
      <p role="status">{actor?.name}の行動</p>
      {enemyTurn ? <button disabled={busy} onClick={() => dispatch({ kind: 'enemy' })}>敵の行動を進める</button>
        : <div className="actions">
          <button disabled={busy || !opponentAlive} onClick={() => dispatch({ kind: 'attack', target: opponentAlive!.id })}>たたかう</button>
          {skill?.kind === 'heal' && <label>回復対象 <select value={target} onChange={(event) => setTargetSelection({
            revision: battle.revision, id: event.currentTarget.value,
          })}>{targets.map((unit) => <option value={unit.id} key={unit.id}>{unit.name}</option>)}</select></label>}
          {skill && actor && <button disabled={busy || actor.mp < skill.mp || !opponentAlive}
            onClick={() => {
              if (skill.kind === 'heal' && target) dispatch({ kind: 'heal', target });
              if (skill.kind === 'heavy-strike') dispatch({ kind: 'heavy-strike', target: opponentAlive!.id });
              if (skill.kind === 'defense-up') dispatch({ kind: 'defense-up' });
            }}>{skill.label}（{skill.mp} MP）{actor.mp < skill.mp ? '・MP不足' : ''}</button>}
          <button disabled={busy} onClick={() => dispatch({ kind: 'guard' })}>ぼうぎょ</button>
          <button disabled>アイテム（準備中）</button>
          <button disabled={busy} onClick={() => dispatch({ kind: 'escape' })}>にげる</button>
        </div>}
    </>}
    <p className="battle-event" aria-live="polite">{battle.log.at(-1)}</p>
    {debug && <details open>
      <summary>デバッグ情報</summary>
      <p>行動数 {battle.revision}・乱数状態 {battle.rng}・逃走失敗 {battle.escapeFailures}</p>
      <p>敵HP {battle.enemies[0]!.hp}/{battle.enemies[0]!.stats.hp}</p>
      <ol className="battle-log">{battle.log.map((line, index) => <li key={index}>{line}</li>)}</ol>
    </details>}
  </>;
}

export function BattlePanel({ battle, busy, begin, actInSave, finish, exit }: {
  battle: Battle | null;
  busy: boolean;
  begin: () => void;
  actInSave: (battle: Battle, command: Command) => void;
  finish: (battle: Battle) => void;
  exit: () => void;
}) {
  const [debug, setDebug] = useState<Battle>();
  const [scenario, setScenario] = useState<Scenario>('standard');
  const [seed, setSeed] = useState('42');
  const [debugError, setDebugError] = useState('');
  const [resume, setResume] = useState(Boolean(battle));
  const visible = debug ?? (resume ? battle : undefined);
  const numericSeed = Number(seed);
  const validSeed = seed !== '' && Number.isInteger(numericSeed) && numericSeed >= 0 && numericSeed <= 0xffffffff;

  function simulate() {
    if (!validSeed) return;
    setDebugError('');
    // Use a clean starting roster so reproducibility does not depend on the personal save.
    setDebug(startBattle(debugRoster, 'debug', numericSeed, scenario));
  }

  return <section className="battle-panel" aria-label="冒険">
    {visible ? <Fight key={debug ? 'debug' : visible.id} battle={visible} busy={busy} debug={Boolean(debug)}
      dispatch={(command) => {
        if (!debug) actInSave(visible, command);
        else {
          try {
            setDebug(act(debug, command));
            setDebugError('');
          } catch (error) {
            setDebugError(error instanceof Error ? error.message : 'デバッグ行動に失敗しました。');
          }
        }
      }}
      close={() => {
        if (debug) setDebug(undefined);
        else if (visible.result === 'ongoing') setResume(false);
        else finish(visible);
      }} />
      : <>
        <div className="battle-heading"><h2>冒険</h2><button onClick={exit}>ホームへ</button></div>
        <button disabled={busy} onClick={() => { setResume(true); if (!battle) begin(); }}>
          {battle ? '戦闘を再開' : '基本戦闘を始める'}
        </button>
        <fieldset>
          <legend>デバッグ戦闘</legend>
          <p>練習用データで実行します。セーブや報酬は変わりません。</p>
          <div className="actions">
            <label>状況 <select value={scenario} onChange={(event) => setScenario(event.currentTarget.value as Scenario)}>
              {Object.entries(scenarios).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select></label>
            <label>乱数シード <input type="number" inputMode="numeric" min="0" max="4294967295" value={seed}
              onChange={(event) => setSeed(event.currentTarget.value)} /></label>
            <button disabled={!validSeed || busy} onClick={simulate}>デバッグ開始</button>
          </div>
        </fieldset>
      </>}
    {debugError && <p role="alert">{debugError}</p>}
  </section>;
}
