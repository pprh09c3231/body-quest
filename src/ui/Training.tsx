import { useEffect, useRef, useState } from 'react';
import guideData from '../../data/training-guide.json';
import { exerciseFor, exercises, scheduleFor, summarize, today, type Completion } from '../training/training';
import { ExerciseDiagram } from './ExerciseDiagram';

const guides: Record<string, { area: string; form: string; breath: string; caution: string; easier: string }> = guideData;
const stretch = [
  { label: '肩回し', seconds: 20 }, { label: '胸', seconds: 20 }, { label: '背中', seconds: 20 },
  { label: 'もも裏・左', seconds: 15 }, { label: 'もも裏・右', seconds: 15 },
  { label: 'ふくらはぎ・左', seconds: 15 }, { label: 'ふくらはぎ・右', seconds: 15 },
];

interface Timer {
  phase: 'countdown' | 'exercise' | 'rest' | 'done';
  index: number;
  deadline?: number;
  pausedMs?: number;
}

export function Training({ date, history, busy, complete, exit }: {
  date: string;
  history: readonly Completion[];
  busy: boolean;
  complete: (date: string, exerciseId: string) => void;
  exit: () => void;
}) {
  const schedule = scheduleFor(date);
  const [selected, setSelected] = useState(() => schedule.find((id) => !history.some(
    (entry) => entry.date === date && entry.exerciseId === id,
  )) ?? schedule[0]!);
  const [timer, setTimer] = useState<Timer>();
  const [clock, setClock] = useState(() => Date.now());
  const [feedback, setFeedback] = useState(false);
  const audio = useRef<AudioContext>(null);
  const exercise = exerciseFor(selected);
  const guide = guides[selected]!;
  const { amount, unit, perSide } = exercise.level1;
  const timed = unit === 'seconds';
  const steps = selected === 'stretch' ? stretch : (perSide ? ['左', '右'] : [exercise.name])
    .map((label) => ({ label, seconds: timed ? amount : 0 }));
  const step = steps[timer?.index ?? 0]!;
  const recorded = history.some((entry) => entry.date === date && entry.exerciseId === selected);
  const counts = summarize(history, date);
  const remaining = timer?.pausedMs ?? (timer?.deadline ? Math.max(0, timer.deadline - clock) : 0);

  useEffect(() => () => { void audio.current?.close(); }, []);

  function signal() {
    if (!feedback) return;
    navigator.vibrate?.(100);
    const context = audio.current;
    if (!context || context.state !== 'running') return;
    const tone = context.createOscillator();
    const volume = context.createGain();
    volume.gain.value = 0.09;
    tone.frequency.value = 660;
    tone.connect(volume);
    volume.connect(context.destination);
    tone.start();
    tone.stop(context.currentTime + 0.12);
  }

  function advance(index: number) {
    setTimer({ phase: index + 1 === steps.length ? 'done' : 'rest', index });
  }

  useEffect(() => {
    if (!timer?.deadline) return;
    const deadline = timer.deadline;
    const tick = window.setInterval(() => {
      const now = Date.now();
      setClock(now);
      if (now < deadline) return;
      window.clearInterval(tick);
      signal();
      if (timer.phase === 'countdown') {
        setTimer({ phase: 'exercise', index: timer.index, deadline: step.seconds ? now + step.seconds * 1000 : undefined });
      } else {
        advance(timer.index);
      }
    }, 100);
    return () => window.clearInterval(tick);
  }, [timer, step.seconds, feedback, steps.length]);

  function start(index = 0) {
    if (feedback && typeof AudioContext !== 'undefined') {
      audio.current ??= new AudioContext();
      void audio.current.resume().catch(() => undefined);
    }
    const now = Date.now();
    setClock(now);
    setTimer({ phase: 'countdown', index, deadline: now + 3000 });
  }

  function pauseOrResume() {
    if (!timer) return;
    const now = Date.now();
    setClock(now);
    setTimer(timer.pausedMs !== undefined
      ? { phase: timer.phase, index: timer.index, deadline: now + timer.pausedMs }
      : { phase: timer.phase, index: timer.index, pausedMs: Math.max(0, (timer.deadline ?? now) - now) });
  }

  return <section className="training" aria-label="運動">
    <div className="training-header">
      <h2>運動</h2>
      <p>今日 {counts.todayCount}/{schedule.length}・週 {counts.weeklyCount}/{counts.weekSize}・累計 {counts.completeDays}日（{counts.multiplier}倍）</p>
      <button onClick={exit}>ホームへ</button>
    </div>
    <nav className="actions" aria-label="今日の固定メニュー">
      {schedule.map((id) => <button aria-pressed={selected === id} key={id} onClick={() => {
        setTimer(undefined);
        setSelected(id);
      }}>{exerciseFor(id).name}{history.some((row) => row.date === date && row.exerciseId === id) ? ' ✓' : ''}</button>)}
    </nav>
    <div className="training-content">
      <figure className="exercise-art"><ExerciseDiagram id={selected} /><figcaption>フォームの仮図解</figcaption></figure>
      <div className="exercise-guide">
        <h3>{exercise.name} Lv1</h3>
        <p>{guide.area}・{perSide ? '左右各 ' : ''}{timed && amount >= 60 ? `${amount / 60}分` : `${amount}${timed ? '秒' : '回'}`}</p>
        <p>{guide.form}</p>
        <p>{guide.breath} {guide.caution}</p>
        <p>負荷を下げる方法　{guide.easier}</p>
        <p>痛みや体調不良があるときは休みましょう。</p>
      </div>
    </div>
    <div className="actions">
      <label>種目ガイド <select value={selected} onChange={(event) => {
        setTimer(undefined);
        setSelected(event.currentTarget.value);
      }}>{exercises.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select></label>
      <label><input type="checkbox" checked={feedback} onChange={(event) => setFeedback(event.currentTarget.checked)} /> 音・振動</label>
      {!timer && <button onClick={() => start()}>開始</button>}
      {timer && (timer.deadline !== undefined || timer.pausedMs !== undefined) &&
        <button onClick={pauseOrResume}>{timer.pausedMs !== undefined ? '再開' : '一時停止'}</button>}
      {timer?.phase === 'exercise' && !timed && <button onClick={() => advance(timer.index)}>回数を終えた</button>}
      {timer?.phase === 'rest' && <button onClick={() => start(timer.index + 1)}>次へ</button>}
      {timer && <button onClick={() => setTimer(undefined)}>{timer.phase === 'done' ? '閉じる' : '中止'}</button>}
      {timer?.phase === 'done' && schedule.includes(selected) &&
        <button disabled={busy || recorded} onClick={() => complete(date, selected)}>{recorded ? '記録済み' : '達成を記録'}</button>}
    </div>
    {timer && <p role="status">{step.label}・{timer.phase === 'rest' ? '休憩中'
      : timer.phase === 'done' ? '終了'
      : timer.phase === 'exercise' && !timed ? `${amount}回` : `${Math.ceil(remaining / 1000)}秒`}</p>}
    {recorded && !timer && <p>今日は記録済みです。</p>}
    {counts.nextMilestone && <p>次の倍率まであと {counts.nextMilestone.days - counts.completeDays} 日</p>}
    <p>獲得 TP は今日の指定メニューの達成時に保存されます。</p>
  </section>;
}

export function useTrainingDate() {
  const [date, setDate] = useState(today);
  useEffect(() => {
    const update = () => setDate(today());
    const interval = window.setInterval(update, 1000);
    window.addEventListener('focus', update);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', update);
    };
  }, []);
  return date;
}
