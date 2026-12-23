import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { version } from '../../package.json';
import { initialBalances } from '../core/initial-state';
import { openSaveRepository, type SaveRepository } from '../save/repository';
import { parseBackup, type SaveData } from '../save/schema';
import { Training, useTrainingDate } from './Training';
import { SphereBoard } from './SphereBoard';
import { BattlePanel } from './BattlePanel';
import { FieldPanel } from './FieldPanel';
import { areaAt } from '../field/world';
import type { DungeonAction } from '../field/dungeon';
import { downloadBackup, markBackupExport } from '../save/backup-download';
const RecordsPanel = lazy(() => import('./RecordsPanel').then((module) => ({ default: module.RecordsPanel })));
const DungeonPanel = lazy(() => import('./DungeonPanel').then((module) => ({ default: module.DungeonPanel })));
const GuildPanel = lazy(() => import('./DungeonPanel').then((module) => ({ default: module.GuildPanel })));
const DungeonLab = lazy(() => import('./DungeonPanel').then((module) => ({ default: module.DungeonLab })));
const MarketPanel = lazy(() => import('./MarketPanel').then(({ MarketPanel }) => ({ default: MarketPanel })));

const sections = ['運動', '冒険', '育成', '装備・店', '記録'] as const;
type Section = typeof sections[number];

function Preview() {
  const parent = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let dispose: (() => void) | undefined;
    let cancelled = false;
    void import('../scenes/preview').then(({ mountPreview }) => {
      if (cancelled || !parent.current) return;
      const game = mountPreview(parent.current);
      dispose = () => game.destroy(true);
    }).catch((error: unknown) => console.error('仮シーンを表示できませんでした。', error));
    return () => {
      cancelled = true;
      dispose?.();
    };
  }, []);

  return <figure className="preview">
    <div className="canvas" ref={parent} aria-hidden="true" />
    <figcaption>描画プレビュー（仮素材）</figcaption>
  </figure>;
}

export function App() {
  const [section, setSection] = useState<Section>();
  const [landscape, setLandscape] = useState(() => matchMedia('(orientation: landscape)').matches);
  const [repository, setRepository] = useState<SaveRepository>();
  const [save, setSave] = useState<SaveData>();
  const [busy, setBusy] = useState(false);
  const [reward, setReward] = useState<{ id: number; label: string }>();
  const [message, setMessage] = useState('セーブを読み込んでいます。');
  const fileInput = useRef<HTMLInputElement>(null);
  const running = useRef(false);
  const [showBattleLab, setShowBattleLab] = useState(false);
  const [dungeonPage, setDungeonPage] = useState<'guild' | 'lab'>();
  const [shopFromField, setShopFromField] = useState(false);

  useEffect(() => {
    const media = matchMedia('(orientation: landscape)');
    const update = () => setLandscape(media.matches);
    media.addEventListener('change', update);
    update();
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let opened: SaveRepository | undefined;
    void (async () => {
      try {
        opened = await openSaveRepository();
        if (cancelled) {
          opened.close();
          return;
        }
        const current = await opened.initialize();
        if (cancelled) return;
        setRepository(opened);
        setSave(current);
        if (current.battle) setSection((section) => section ?? '冒険');
        setMessage('セーブを読み込みました。');
      } catch {
        opened?.close();
        if (!cancelled) setMessage('セーブを開けませんでした。ページを開き直してください。');
      }
    })();
    return () => {
      cancelled = true;
      opened?.close();
    };
  }, []);

  async function run(operation: (repo: SaveRepository) => Promise<string | null>) {
    if (!repository || running.current) return;
    running.current = true;
    setBusy(true);
    try {
      const notice = await operation(repository);
      if (notice !== null) setMessage(notice);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'セーブ操作に失敗しました。');
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!reward) return;
    const timeout = window.setTimeout(() => setReward(undefined), 1800);
    return () => window.clearTimeout(timeout);
  }, [reward]);

  function dungeonSend(action: DungeonAction) {
    void run(async (repo) => {
      const { saved, notice } = await repo.dungeon(action);
      setSave(saved);
      return notice || null;
    });
  }

  const date = useTrainingDate();
  const { tp, gold } = save ?? initialBalances;

  if (!landscape) return <main className="rotate">
    <h1 className="app-title">BodyQuest <span className="app-version">v{version}</span></h1>
    <p>端末を横向きにしてください。</p>
  </main>;

  return <main className="shell">
    {reward && <div key={reward.id} className="tp-reward" aria-hidden="true">{reward.label}</div>}
    <header className="masthead">
      <h1 className="app-title">BodyQuest <span className="app-version">v{version}</span></h1>
      <dl className="balances">
        <div><dt>TP</dt><dd>{tp.toLocaleString('ja-JP')}</dd></div>
        <div><dt>G</dt><dd>{gold.toLocaleString('ja-JP')}</dd></div>
      </dl>
    </header>
    {section === '運動' && <Training
      key={date}
      date={date}
      history={save?.training ?? []}
      busy={busy || !repository}
      exit={() => setSection(undefined)}
      complete={(day, id) => void run(async (repo) => {
        const next = await repo.recordExercise(day, id);
        setSave(next);
        const earned = (next.training.at(-1)!.earnedCents / 100).toLocaleString('ja-JP', { maximumFractionDigits: 2 });
        setReward((previous) => ({
          id: (previous?.id ?? 0) + 1,
          label: `TP+${earned}！`,
        }));
        return `達成を記録しました。+${earned} TP`;
      })}
    />}
    {section === '育成' && (save ? <SphereBoard
      growth={save.growth}
      tp={tp}
      busy={busy || !repository}
      exit={() => setSection(undefined)}
      apply={(action, cost) => void run(async (repo) => {
        setSave(await repo.grow(action, cost));
        return cost ? `育成データを保存しました。−${cost} TP` : '育成データを保存しました。';
      })}
    /> : <button onClick={() => setSection(undefined)}>ホームへ</button>)}
    {section === '冒険' && save && !save.battle && !showBattleLab && <Suspense fallback={<p>読み込んでいます。</p>}>
      {dungeonPage === 'lab' ? <DungeonLab exit={() => setDungeonPage(undefined)} />
        : dungeonPage === 'guild' ? <GuildPanel state={save} busy={busy} send={dungeonSend} exit={() => setDungeonPage(undefined)} />
        : save.dungeon.location ? <DungeonPanel state={save} busy={busy} send={dungeonSend} exit={() => setSection(undefined)} />
        : <FieldPanel
      field={save.field}
      inventory={save.inventory.item}
      disabled={busy || !repository}
      exit={() => setSection(undefined)}
      debug={() => setShowBattleLab(true)}
      move={(direction) => void run(async (repo) => {
        const next = await repo.fieldStep(direction);
        setSave(next);
        if (next.battle) return 'モンスターが現れました。';
        return save.field.holySteps === 1 && next.field.holySteps === 0 ? '聖水の効果が切れました。' : null;
      })}
      useItem={(id) => void run(async (repo) => {
        setSave(await repo.useFieldItem(id));
        return id === 'return-stone' ? '拠点に戻りました。' : '聖水を使いました。あと200歩、遭遇を抑えます。';
      })}
      rest={() => void run(async (repo) => {
        setSave(await repo.market({ kind: 'rest' }));
        return '全員が全快しました。';
      })}
      shop={() => { setShopFromField(true); setSection('装備・店'); }}
      guild={() => setDungeonPage('guild')}
      dungeon={() => dungeonSend({ kind: 'enter' })}
      dungeonDebug={() => setDungeonPage('lab')}
    />}</Suspense>}
    {section === '冒険' && (save?.battle || showBattleLab) && <BattlePanel
      debugOnly={showBattleLab && !save?.battle}
      battle={save?.battle ?? null}
      history={save?.battleHistory ?? []}
      itemStock={save?.inventory.item ?? {}}
      busy={busy || !repository}
      exit={() => {
        if (showBattleLab) setShowBattleLab(false);
        else setSection(undefined);
      }}
      begin={() => void run(async (repo) => {
        setSave(await repo.beginBattle());
        return '戦闘を保存しました。';
      })}
      actInSave={(battle, command) => void run(async (repo) => {
        setSave(await repo.battleAction(battle.id, battle.revision, command));
        return '戦闘を保存しました。';
      })}
      finish={(battle) => void run(async (repo) => {
        setSave(await repo.closeBattle(battle.id));
        setShowBattleLab(false);
        return '戦闘結果を保存しました。';
      })}
    />}
    {section === '装備・店' && save && <Suspense fallback={<p role="status">装備・店を読み込んでいます。</p>}><MarketPanel
      real={{ growth: save.growth, inventory: save.inventory, gold: save.gold }}
      area={areaAt(save.field.position)}
      exitLabel={shopFromField ? 'フィールドへ' : 'ホームへ'}
      busy={busy || !repository}
      exit={() => {
        setSection(shopFromField ? '冒険' : undefined);
        setShopFromField(false);
      }}
      save={(action) => void run(async (repo) => {
        setSave(await repo.market(action));
        return '装備・所持品を保存しました。';
      })}
    /></Suspense>}
    {section === '記録' && save && <Suspense fallback={<p>記録を読み込んでいます。</p>}><RecordsPanel
      save={save} date={date} busy={busy || !repository} exit={() => setSection(undefined)}
      exportReal={() => void run(async (repo) => {
        downloadBackup(await repo.exportBackup());
        markBackupExport();
        return 'バックアップを出力しました。';
      })}
      restoreReal={(text) => void run(async (repo) => {
        setSave(await repo.restoreBackup(text));
        return 'バックアップを復元しました。';
      })}
    /></Suspense>}
    {!section && <div className="body">
      <Preview />
      <section className="panel" aria-label="ホームメニュー">
        <nav aria-label="ホーム">
          {sections.map((entry) => <button key={entry} onClick={() => {
            setShowBattleLab(false);
            setDungeonPage(undefined);
            setShopFromField(false);
            setSection(entry);
          }}>{entry}</button>)}
        </nav>
      </section>
    </div>}
    <section className="storage" aria-label="セーブとバックアップ">
      {section !== '育成' && section !== '冒険' && section !== '記録' && <div className="actions">
        <button disabled={!repository || busy} onClick={() => void run(async (repo) => {
          setSave(await repo.save((current) => ({ ...current, savedAt: new Date().toISOString() })));
          return 'セーブしました。';
        })}>保存</button>
        <button disabled={!repository || busy} onClick={() => void run(async (repo) => {
          downloadBackup(await repo.exportBackup());
          markBackupExport();
          return 'バックアップを出力しました。';
        })}>JSON 出力</button>
        <button disabled={!repository || busy} onClick={() => fileInput.current?.click()}>JSON 復元</button>
        <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (!file) return;
          void run(async (repo) => {
            const content = await file.text();
            parseBackup(content);
            if (!window.confirm('選択したバックアップで現在のセーブを置き換えますか？')) {
              return '復元を取り消しました。';
            }
            setSave(await repo.restoreBackup(content));
            return 'バックアップを復元しました。';
          });
        }} />
      </div>}
      <p role="status">{message}</p>
    </section>
  </main>;
}
