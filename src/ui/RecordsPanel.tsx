import { useRef, useState } from 'react';
import { bestiary, summarizeBattles } from '../battle/records';
import { createInitialSave, parseBackup, type SaveData } from '../save/schema';
import { trainingRecords, sampleTraining } from '../training/records';
import { exerciseFor } from '../training/training';
import { downloadBackup, exportStamp } from '../save/backup-download';
import { characterTypes } from '../sphere/stats';

const tabs = { training: '運動記録', battles: '戦闘分析', bestiary: '図鑑', backup: 'バックアップ' } as const;
const outcomes = { victory: '勝利', defeat: '敗北', escaped: '逃走' };
const tp = (cents: number) => (cents / 100).toLocaleString('ja-JP', { maximumFractionDigits: 2 });

function sample(date: string): SaveData {
  const base = createInitialSave();
  const training = sampleTraining(date);
  return { ...base, training, tp: training.reduce((sum, entry) => sum + entry.earnedCents, 0) / 100,
    identifiedEnemies: ['practice-slime'], battleHistory: [
      { id: 'sample-1', outcome: 'victory', round: 3, metrics: { attacker: { dealt: 40, received: 12, healed: 0, spentMp: 2, blocks: 0, covered: 0, effects: 0 } }, log: ['戦闘開始', '練習スライムに勝利した。'] },
      { id: 'sample-2', outcome: 'escaped', round: 1, log: ['逃走成功'] },
      { id: 'sample-3', outcome: 'defeat', round: 5, log: ['敗北した。'] },
    ] };
}

export function RecordsPanel({ save, date, busy, exit, exportReal, restoreReal }: {
  save: SaveData; date: string; busy: boolean; exit: () => void; exportReal: () => void; restoreReal: (text: string) => void;
}) {
  const [tab, setTab] = useState<keyof typeof tabs>('training');
  const [month, setMonth] = useState(date.slice(0, 7));
  const [lab, setLab] = useState<SaveData>();
  const [preview, setPreview] = useState<{ text: string; parsed: SaveData }>();
  const [notice, setNotice] = useState('');
  const [stamp, setStamp] = useState(exportStamp);
  const file = useRef<HTMLInputElement>(null);
  const readSequence = useRef(0);
  const current = lab ?? save;
  const training = trainingRecords(current.training, date);
  const calendar = month === date.slice(0, 7) ? training.calendar : trainingRecords(current.training, month + '-01').calendar;
  const battles = summarizeBattles(current.battleHistory);
  const maxBar = Math.max(100, ...training.days.map(({ cents }) => cents));

  function stage(text: string) {
    try {
      setPreview({ text, parsed: parseBackup(text) });
      setNotice('');
    } catch (error) {
      setPreview(undefined);
      setNotice(error instanceof Error ? error.message : 'バックアップを読み込めません。');
    }
  }

  return <section className="records-panel" aria-label="記録管理">
    <div className="battle-heading">
      <h2>{lab ? '記録デバッグ' : '記録'}</h2>
      <button onClick={exit}>ホームへ</button>
    </div>
    <div className="actions">
      <button onClick={() => {
        readSequence.current++;
        setLab(lab ? undefined : sample(date));
        setPreview(undefined);
        setNotice('');
      }}>{lab ? '実際の記録に戻る' : '記録デバッグ'}</button>
      {lab && <span>サンプルデータで試せます。実セーブには反映されません。</span>}
    </div>
    <nav className="actions" aria-label="記録の種類">
      {Object.entries(tabs).map(([id, label]) => <button key={id} aria-pressed={tab === id}
        onClick={() => { setTab(id as keyof typeof tabs); setStamp(exportStamp()); }}>{label}</button>)}
    </nav>
    {tab === 'training' && <>
      <p>今日 {tp(training.earnedToday)} TP・今週 {tp(training.weekCents)} TP・今月 {tp(training.monthCents)} TP</p>
      <p>週達成率 {training.weeklyCount}/{training.weekSize}（{Math.round(training.weeklyCount / training.weekSize * 100)}%）
        ・累計 {training.completeDays} 日・1日最多 {tp(training.bestCents)} TP</p>
      {training.nextMilestone && <p>次の倍率まであと {training.nextMilestone.days - training.completeDays} 日</p>}
      <figure>
        <figcaption>直近28日の獲得 TP</figcaption>
        <div className="training-chart" role="img" aria-label={training.days.map(({ date, cents }) => date + ' ' + tp(cents) + ' TP').join('、')}>
          {training.days.map(({ date, cents }) => <span key={date} aria-hidden="true" title={date + '・' + tp(cents) + ' TP'}
            style={{ height: Math.max(2, cents / maxBar * 100) + '%' }} />)}
        </div>
      </figure>
      <label>表示月 <input type="month" value={month} onChange={(event) => {
        if (/^\d{4}-\d{2}$/.test(event.currentTarget.value)) setMonth(event.currentTarget.value);
      }} /></label>
      <div className="record-calendar">
        {calendar.map((day, index) => <span key={day.date} className={day.count === day.expected ? 'complete' : ''}>
          <strong>{index + 1}日</strong><span>{day.count}/{day.expected}・{tp(day.cents)} TP</span>
        </span>)}
      </div>
      <details><summary>種目別累計</summary>
        <ul>{Object.entries(training.byExercise).map(([id, count]) => <li key={id}>{exerciseFor(id).name} {count}回</li>)}</ul>
      </details>
      <details><summary>部位別の記録数</summary>
        <ul>{Object.entries(training.byArea).map(([area, count]) => <li key={area}>{area} {count}件</li>)}</ul>
      </details>
    </>}
    {tab === 'battles' && <>
      <p>直近 {current.battleHistory.length} 戦・勝利 {battles.victory}・敗北 {battles.defeat}・逃走 {battles.escaped}
        ・平均 {battles.averageRounds.toFixed(1)} ターン</p>
      {current.battleHistory.map((entry, index) => <details key={entry.id}>
        <summary>{index + 1}戦前　{outcomes[entry.outcome]}・{entry.round}ターン</summary>
        <pre className="battle-log">{entry.log.join('\n')}</pre>
        {entry.metrics ? <ul>{Object.entries(entry.metrics).map(([id, row]) => <li key={id}>
          {characterTypes.find((character) => character.id === id)?.name ?? id}　
          与ダメージ {row.dealt}・被ダメージ {row.received}・回復 {row.healed}・消費MP {row.spentMp}
          ・ブロック {row.blocks}・肩代わり {row.covered}・効果付与 {row.effects}
        </li>)}</ul> : <p>個人別集計の記録はありません。</p>}
      </details>)}
    </>}
    {tab === 'bestiary' && bestiary(current.identifiedEnemies).map((entry) => <article className="quest-entry" key={entry.id}>
      <h3>{entry.name}</h3>
      {entry.details ? <>
        <p>{Object.entries(entry.details.stats).map(([id, value]) => id.toUpperCase() + ' ' + value).join('・')}</p>
        <p>属性倍率（無・水・火・氷・雷・光・闇） {entry.details.multipliers.map((value) => value + '倍').join('・')}</p>
        <p>状態異常耐性 0%・デバフ耐性 {entry.details.debuffResistance}%</p>
        <p>使用する技　通常攻撃</p>
      </>
        : <p>未鑑定。戦闘で鑑定すると詳細が表示されます。</p>}
    </article>)}
    {tab === 'backup' && <>
      {!lab && Date.now() - stamp >= 7 * 86_400_000 && <p>7日以上経過しています。外部バックアップを出力できます。</p>}
      <p>JSON を「ファイル」や PC に保存し、復元前に内容を確認できます。</p>
      <div className="actions">
        <button disabled={busy && !lab} onClick={() => {
          if (lab) downloadBackup(JSON.stringify(lab, null, 2), 'bodyquest-backup-debug.json');
          else { exportReal(); window.setTimeout(() => setStamp(exportStamp()), 500); }
        }}>バックアップを出力</button>
        <button disabled={busy && !lab} onClick={() => file.current?.click()}>復元ファイルを選ぶ</button>
        {lab && <button onClick={() => {
          readSequence.current++;
          stage(JSON.stringify({ ...sample(date), gold: 123 }));
        }}>サンプル復元を試す</button>}
        <input ref={file} type="file" accept=".json,application/json" hidden onChange={async (event) => {
          const selected = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (!selected) return;
          const sequence = ++readSequence.current;
          try {
            const content = await selected.text();
            if (sequence === readSequence.current) stage(content);
          } catch {
            if (sequence === readSequence.current) setNotice('ファイルを開けませんでした。');
          }
        }} />
      </div>
      {preview && <div className="quest-entry">
        <p>復元候補　{preview.parsed.tp} TP・{preview.parsed.gold} G・運動 {preview.parsed.training.length}件</p>
        <div className="actions">
          <button disabled={busy && !lab} onClick={() => {
            if (lab) { setLab(preview.parsed); setNotice('練習データを復元しました。'); }
            else restoreReal(preview.text);
            setPreview(undefined);
          }}>{lab ? '練習データに復元する' : 'この内容でセーブを復元する'}</button>
          <button onClick={() => setPreview(undefined)}>取り消す</button>
        </div>
      </div>}
    </>}
    {notice && <p role="status">{notice}</p>}
  </section>;
}
