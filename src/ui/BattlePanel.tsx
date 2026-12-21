import { useEffect, useRef, useState } from 'react';
import { act, battleEnemy, currentFighter, scenarios, skills, startBattle, type Battle, type Command, type Scenario } from '../battle/battle';
import { createGrowth } from '../sphere/board';
import { canUseSkill, labEffects, needsTarget, prepareLabEffect, skillCatalog, skillCost, skillRules, skillTargets, statusLabels } from '../battle/advanced';
import { elements, type Element } from '../battle/elements';
import { chooseAction, tactics, type Tactic } from '../battle/tactics';
import { characterTypes } from '../sphere/stats';
import type { BattleRecord } from '../battle/save';
import { combatItem, itemTargets } from '../inventory/battle-item';
import { economyRules } from '../inventory/economy';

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

export function Fight({ battle, busy, debug, stock, dispatch, close, setup, showEffectSetup = true }: {
  battle: Battle; busy: boolean; debug: boolean; stock: Record<string, number>; dispatch: (command: Command) => void; close: () => void; setup: (unit: string, effect: string) => void; showEffectSetup?: boolean;
}) {
  const actor = currentFighter(battle);
  const enemyTurn = actor ? battle.enemies.includes(actor) : false;
  const skill = actor ? skills[actor.id as keyof typeof skills] : undefined;
  const [targetSelection, setTargetSelection] = useState<{ revision: number; id: string }>();
  const targets = battle.allies.filter(({ hp }) => hp > 0);
  const target = targetSelection?.revision === battle.revision ? targetSelection.id : actor?.id;
  const [itemsOpen, setItemsOpen] = useState(false);
  const [chosenItem, setChosenItem] = useState('');
  const [chosenRecipient, setChosenRecipient] = useState('');
  const availableItems = Object.entries(stock).flatMap(([id, count]) => {
    const item = combatItem(id);
    return count > 0 && item ? [{ item, count }] : [];
  });
  const selection = availableItems.find(({ item }) => item.id === chosenItem)?.item ?? availableItems[0]?.item;
  const recipients = selection ? itemTargets(battle, selection) : [];
  const recipient = recipients.find(({ id }) => id === chosenRecipient)?.id ?? recipients[0]?.id;
  const [selectedSkill, setSelectedSkill] = useState('');
  const [skillTarget, setSkillTarget] = useState('');
  const [transfer, setTransfer] = useState('1');
  const [enemyTarget, setEnemyTarget] = useState('');
  const [tacticByUnit, setTacticByUnit] = useState<Partial<Record<string, Tactic>>>(() => {
    if (debug) return {};
    try { return JSON.parse(localStorage.getItem('bodyquest-tactics') ?? '{}') ?? {}; } catch { return {}; }
  });
  const [speed, setSpeed] = useState('1');
  const [labTarget, setLabTarget] = useState('');
  const [labEffect, setLabEffect] = useState('poison');
  const extended = (actor?.learned ?? []).filter((id) => skillRules.has(id) && id !== skill?.kind);
  const selected = extended.includes(selectedSkill) ? selectedSkill : extended[0];
  const candidates = actor && selected ? skillTargets(battle, actor, selected) : [];
  const selectedTarget = candidates.find(({ id }) => id === skillTarget)?.id ?? candidates[0]?.id;
  const activeTactic = actor ? tacticByUnit[actor.id] ?? 'manual' : 'manual';
  const command = actor && !enemyTurn ? chooseAction(battle, actor, activeTactic) : undefined;
  const attempted = useRef('');
  const actionKey = `${battle.id}:${battle.revision}`;

  useEffect(() => {
    if ((!enemyTurn && !command) || busy || attempted.current === actionKey) return;
    const timer = window.setTimeout(() => {
      attempted.current = actionKey;
      dispatch(command ?? { kind: 'enemy' });
    }, speed === 'skip' ? 0 : 450 / Number(speed));
    return () => window.clearTimeout(timer);
  }, [actionKey, busy, dispatch, enemyTurn, command, speed]);

  const outcome = battle.result === 'victory' ? (debug ? '勝利' : `勝利・${battleEnemy(battle.boss).gold} G 獲得`)
    : battle.result === 'defeat' ? '敗北' : '逃走成功';
  const testTargets = [...battle.enemies, ...battle.allies].filter(({ hp }) => hp > 0);
  const testTarget = testTargets.find(({ id }) => id === labTarget)?.id ?? testTargets[0]?.id;
  const labels = new Map([...battle.allies, ...battle.enemies].map(({ id, name }) => [id, name]));
  const opponentAlive = battle.enemies.find(({ hp, id }) => hp > 0 && id === enemyTarget) ?? battle.enemies.find(({ hp }) => hp > 0);

  return <>
    <div className="battle-heading">
      <h2>{debug ? 'デバッグ戦闘' : '戦闘'}</h2>
      <span>{battle.round}ターン目</span>
      <button disabled={busy} onClick={close}>{battle.result === 'ongoing' && !debug ? '戦闘を中断' : '終了'}</button>
    </div>
    <div className="battle-content">
      <figure className="battle-opponent">
        <figcaption>敵・仮素材</figcaption>
        <BattleArt />
        {battle.enemies.map((unit) => <div key={unit.id}>
          <p>{unit.name}{battle.identified?.includes(unit.id) ? `　HP ${unit.hp}/${unit.stats.hp}・MP ${unit.mp}/${unit.stats.mp}` : ''}</p>
          <meter className="battle-hp" aria-label={`${unit.name} HPゲージ`} max={unit.stats.hp} value={unit.hp} />
          {statusLabels(unit).length > 0 && <p>{statusLabels(unit).join('・')}</p>}
        </div>)}
      </figure>
      <div>
        <ul className="battle-allies">
          {battle.allies.map((unit) => <li key={unit.id}>
            <strong>{unit.name}{unit.hp === 0 ? '（戦闘不能）' : ''}</strong>
            <span>HP {unit.hp}/{unit.stats.hp}　MP {unit.mp}/{unit.stats.mp}</span>
            <meter className="battle-hp" aria-label={`${unit.name} HP`} max={unit.stats.hp} value={unit.hp} />
            <meter className="battle-mp" aria-label={`${unit.name} MP`} max={unit.stats.mp} value={unit.mp} />
            {unit.defenseTurns > 0 && <span>防御強化 {unit.defenseTurns}</span>}
            {statusLabels(unit).length > 0 && <span>{statusLabels(unit).join('・')}</span>}
          </li>)}
        </ul>
        {battle.result === 'ongoing' && <p>行動順　{battle.order.slice(battle.turn).map((id) => labels.get(id)).join(' → ')}</p>}
      </div>
    </div>
    {battle.result !== 'ongoing' ? <p role="status">{outcome}</p> : <>
      <p role="status">{actor?.name}の行動</p>
      <div className="actions">
        <label>速度 <select value={speed} onChange={(event) => setSpeed(event.currentTarget.value)}>
          <option value="1">1倍</option><option value="2">2倍</option><option value="4">4倍</option><option value="skip">スキップ</option>
        </select></label>
        {actor && !enemyTurn && <label>作戦 <select value={activeTactic} onChange={(event) => {
          const next = { ...tacticByUnit, [actor.id]: event.currentTarget.value as Tactic };
          setTacticByUnit(next);
          if (!debug) {
            try { localStorage.setItem('bodyquest-tactics', JSON.stringify(next)); } catch { /* Settings are optional. */ }
          }
        }}>{Object.entries(tactics).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>}
      </div>
      {enemyTurn ? <button disabled={busy} onClick={() => dispatch({ kind: 'enemy' })}>敵の行動を進める</button>
        : <div className="actions">
          {battle.enemies.filter(({ hp }) => hp > 0).length > 1 && <label>攻撃対象 <select value={opponentAlive?.id}
            onChange={(event) => setEnemyTarget(event.currentTarget.value)}>
            {battle.enemies.filter(({ hp }) => hp > 0).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select></label>}
          <button disabled={busy || !opponentAlive} onClick={() => dispatch({ kind: 'attack', target: opponentAlive!.id })}>たたかう</button>
          {skill?.kind === 'heal' && <label>回復対象 <select value={target} onChange={(event) => setTargetSelection({
            revision: battle.revision, id: event.currentTarget.value,
          })}>{targets.map((unit) => <option value={unit.id} key={unit.id}>{unit.name}</option>)}</select></label>}
          {skill && actor && <button disabled={busy || !canUseSkill(actor, skill.kind) || !opponentAlive}
            onClick={() => {
              if (skill.kind === 'heal' && target) dispatch({ kind: 'heal', target });
              if (skill.kind === 'heavy-strike') dispatch({ kind: 'heavy-strike', target: opponentAlive!.id });
              if (skill.kind === 'defense-up') dispatch({ kind: 'defense-up' });
            }}>{skill.label}（{skillCost(actor, skill.kind)} MP）{actor.mp < skillCost(actor, skill.kind) ? '・MP不足' : ''}</button>}
          <button disabled={busy} onClick={() => dispatch({ kind: 'guard' })}>ぼうぎょ</button>
          <button aria-expanded={itemsOpen} onClick={() => setItemsOpen((open) => !open)}>アイテム</button>
          {itemsOpen && <fieldset>
            <legend>戦闘用アイテム</legend>
            {selection ? <div className="actions">
              <label>道具 <select value={selection.id} onChange={(event) => setChosenItem(event.currentTarget.value)}>
                {availableItems.map(({ item, count }) => <option key={item.id} value={item.id}>{item.name} ×{count}</option>)}
              </select></label>
              {!selection.target.startsWith('all') && selection.kind !== 'escape' && <label>使用対象 <select value={recipient ?? ''}
                onChange={(event) => setChosenRecipient(event.currentTarget.value)}>
                {recipients.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </select></label>}
              <button disabled={busy || (battle.boss && selection.kind === 'escape') || (!recipients.length && selection.kind !== 'escape')} onClick={() =>
                dispatch({ kind: 'item', id: selection.id, target: recipient })}>道具を使う</button>
            </div> : <p>使える道具がありません。</p>}
          </fieldset>}
          {actor && selected && <fieldset>
            <legend>習得スキル</legend>
            <div className="actions">
              <label>スキル <select value={selected} onChange={(event) => {
                setSelectedSkill(event.currentTarget.value);
                setSkillTarget('');
              }}>{extended.map((id) => <option key={id} value={id}>{skillCatalog.get(id)?.name}（{skillCost(actor, id)} MP）</option>)}</select></label>
              {needsTarget(selected) && <label>対象 <select value={selectedTarget ?? ''} onChange={(event) => setSkillTarget(event.currentTarget.value)}>
                {candidates.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </select></label>}
              {skillRules.get(selected)?.transfer && <label>譲渡MP <input type="number" min="1" max={actor.mp} value={transfer}
                onChange={(event) => setTransfer(event.currentTarget.value)} /></label>}
              <button disabled={busy || !candidates.length || !canUseSkill(actor, selected)}
                onClick={() => dispatch({ kind: 'skill', id: selected, target: selectedTarget, amount: Number(transfer) })}>使う</button>
            </div>
            <p>{skillCatalog.get(selected)?.description}</p>
          </fieldset>}
          <button disabled={busy || battle.boss} onClick={() => dispatch({ kind: 'escape' })}>にげる</button>
        </div>}
    </>}
    <p className="battle-event" aria-live="polite">{battle.log.at(-1)}</p>
    {debug && <details open>
      <summary>デバッグ情報</summary>
      <p>行動数 {battle.revision}・乱数状態 {battle.rng}・逃走失敗 {battle.escapeFailures}</p>
      <p>敵HP {battle.enemies[0]!.hp}/{battle.enemies[0]!.stats.hp}</p>
      {showEffectSetup && battle.result === 'ongoing' && <div className="actions">
        <label>検証対象 <select value={testTarget ?? ''} onChange={(event) => setLabTarget(event.currentTarget.value)}>
          {testTargets.map(({ id, name }) => <option value={id} key={id}>{name}</option>)}
        </select></label>
        <label>検証効果 <select value={labEffect} onChange={(event) => setLabEffect(event.currentTarget.value)}>
          {Object.entries(labEffects).map(([id, data]) => <option value={id} key={id}>{data.label}</option>)}
        </select></label>
        <button disabled={!testTarget} onClick={() => { if (testTarget) setup(testTarget, labEffect); }}>効果を付ける</button>
      </div>}
      <ol className="battle-log">{battle.log.map((line, index) => <li key={index}>{line}</li>)}</ol>
    </details>}
  </>;
}

export function BattlePanel({ battle, history, itemStock, debugOnly = false, busy, begin, actInSave, finish, exit }: {
  battle: Battle | null;
  history: readonly BattleRecord[];
  itemStock: Record<string, number>;
  debugOnly?: boolean;
  busy: boolean;
  begin: () => void;
  actInSave: (battle: Battle, command: Command) => void;
  finish: (battle: Battle) => void;
  exit: () => void;
}) {
  const [debug, setDebug] = useState<Battle>();
  const [debugStock, setDebugStock] = useState<Record<string, number>>({});
  const [scenario, setScenario] = useState<Scenario>('standard');
  const [seed, setSeed] = useState('42');
  const [labType, setLabType] = useState('mage');
  const [labDefense, setLabDefense] = useState<Element>('water');
  const [debugError, setDebugError] = useState('');
  const [resume, setResume] = useState(Boolean(battle));
  const visible = debug ?? (resume ? battle : undefined);
  const numericSeed = Number(seed);
  const validSeed = seed !== '' && Number.isInteger(numericSeed) && numericSeed >= 0 && numericSeed <= 0xffffffff;

  function simulate() {
    if (!validSeed) return;
    setDebugError('');
    // Use a clean starting roster so reproducibility does not depend on the personal save.
    setDebugStock({ ...economyRules.initialItems });
    setDebug(startBattle(debugRoster, 'debug', numericSeed, scenario, { type: labType, defense: labDefense }));
  }

  return <section className="battle-panel" aria-label="冒険">
    {visible ? <Fight key={debug ? 'debug' : visible.id} battle={visible} busy={busy} debug={Boolean(debug)} stock={debug ? debugStock : itemStock}
      dispatch={(command) => {
        if (!debug) actInSave(visible, command);
        else {
          try {
            if (command.kind === 'item' && !debugStock[command.id]) throw new Error('道具を持っていません。');
            const next = act(debug, command);
            if (next.spentItem) {
              const consumed = next.spentItem;
              setDebugStock({ ...debugStock, [consumed]: (debugStock[consumed] ?? 0) - 1 });
            }
            setDebug(next);
            setDebugError('');
          } catch (error) {
            setDebugError(error instanceof Error ? error.message : 'デバッグ行動に失敗しました。');
          }
        }
      }}
      setup={(unit, effect) => { if (debug) setDebug(prepareLabEffect(debug, unit, effect)); }}
      close={() => {
        if (debug) setDebug(undefined);
        else if (visible.result === 'ongoing') setResume(false);
        else finish(visible);
      }} />
      : <>
        <div className="battle-heading"><h2>{debugOnly ? '戦闘デバッグ' : '冒険'}</h2><button onClick={exit}>{debugOnly ? 'フィールドへ' : 'ホームへ'}</button></div>
        {!debugOnly && <button disabled={busy} onClick={() => { setResume(true); if (!battle) begin(); }}>
          {battle ? '戦闘を再開' : '基本戦闘を始める'}
        </button>}
        <fieldset>
          <legend>デバッグ戦闘</legend>
          <p>練習用データで実行します。セーブや報酬は変わりません。</p>
          <div className="actions">
            <label>状況 <select value={scenario} onChange={(event) => setScenario(event.currentTarget.value as Scenario)}>
              {Object.entries(scenarios).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select></label>
            {scenario === 'advanced' && <>
              <label>検証キャラ <select value={labType} onChange={(event) => setLabType(event.currentTarget.value)}>
                <option value="all">全習得（複合検証）</option>
                {characterTypes.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </select></label>
              <label>敵の防御属性 <select value={labDefense} onChange={(event) => setLabDefense(event.currentTarget.value as Element)}>
                {elements.map((id, index) => <option key={id} value={id}>{['無', '水', '火', '氷', '雷', '光', '闇'][index]}</option>)}
              </select></label>
            </>}
            <label>乱数シード <input type="number" inputMode="numeric" min="0" max="4294967295" value={seed}
              onChange={(event) => setSeed(event.currentTarget.value)} /></label>
            <button disabled={!validSeed || busy} onClick={simulate}>デバッグ開始</button>
          </div>
        </fieldset>
        {history.length > 0 && <details>
          <summary>戦闘履歴（直近{history.length}戦）</summary>
          {history.map((entry, index) => <details key={entry.id}>
            <summary>{index + 1}戦前　{{ victory: '勝利', defeat: '敗北', escaped: '逃走' }[entry.outcome]}・{entry.round}ターン</summary>
            <pre className="battle-log">{entry.log.join('\n')}</pre>
          </details>)}
        </details>}
      </>}
    {debugError && <p role="alert">{debugError}</p>}
  </section>;
}
