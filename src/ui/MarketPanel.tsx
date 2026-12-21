import { useState } from 'react';
import { createGrowth, memberStats } from '../sphere/board';
import { characterTypes } from '../sphere/stats';
import { equipment, gearStats, items, product, slots, sphereItems, type Category, type Slot } from '../inventory/catalog';
import { applyMarket, createInventory, equipChoice, equippedCount, grantPracticeDrops, totalStats, type Market, type MarketAction } from '../inventory/store';

const slotLabels: Record<Slot, string> = { weapon: '武器', shield: '盾', body: '体防具', accessory: 'アクセサリー' };
const categories = { equipment: '装備', item: '道具', sphere: 'スフィア' };
const tables = { equipment, item: items, sphere: sphereItems };

function sandbox(): Market {
  const growth = createGrowth();
  return { growth, inventory: createInventory(growth), gold: 10000 };
}

export function MarketPanel({ real, area, busy, save, exit, exitLabel }: {
  real: Market; area: 'base' | 'town' | 'field'; exitLabel: string; busy: boolean; save: (action: MarketAction) => void; exit: () => void;
}) {
  const [debug, setDebug] = useState<Market>();
  const [mode, setMode] = useState<'equip' | 'shop' | 'buyback'>('equip');
  const [category, setCategory] = useState<Category>('equipment');
  const [memberId, setMemberId] = useState('attacker');
  const [itemId, setItemId] = useState('');
  const [equipId, setEquipId] = useState('');
  const [slot, setSlot] = useState<Slot>('weapon');
  const [quantity, setQuantity] = useState(1);
  const [filter, setFilter] = useState('');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [sort, setSort] = useState('name');
  const [marked, setMarked] = useState<string[]>([]);
  const [seed, setSeed] = useState('42');
  const [dropCount, setDropCount] = useState(20);
  const [message, setMessage] = useState('');
  const market = debug ?? real;
  const inShop = Boolean(debug) || area === 'town';
  const gear = market.inventory.loadouts[memberId] ?? {};
  const stats = totalStats(market, memberId);
  const stock = category === 'sphere' ? market.growth.inventory : market.inventory[category];

  function send(action: MarketAction, confirmation?: string) {
    if (confirmation && !window.confirm(confirmation)) return;
    if (!debug) { save(action); return; }
    try {
      setDebug(applyMarket(debug, action));
      if (action.kind === 'equip') {
        const before = debug.inventory.loadouts[action.memberId]?.[action.slot];
        const id = action.id ?? before;
        const name = equipment.get(id ?? '')?.name ?? slotLabels[action.slot];
        setMessage(name + (action.id ? 'を装備しました。' : 'を外しました。'));
      } else setMessage('デバッグデータを更新しました。');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '操作できませんでした。');
    }
  }

  function simulate() {
    const initial = Number(seed);
    if (!debug || seed === '' || !Number.isInteger(initial) || initial < 0 || initial > 0xffffffff
      || !Number.isInteger(dropCount) || dropCount < 1 || dropCount > 1000) {
      setMessage('シードは0〜4294967295、抽選回数は1〜1000で入力してください。');
      return;
    }
    let state = initial;
    const draw = () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
    const next = structuredClone(debug);
    const summary = new Map<string, number>();
    for (let index = 0; index < dropCount; index++) {
      for (const name of grantPracticeDrops(next, draw)) summary.set(name, (summary.get(name) ?? 0) + 1);
    }
    setDebug(next);
    setMessage(`${dropCount}回のドロップ結果　${summary.size ? [...summary].map(([name, count]) => `${name}×${count}`).join('、') : 'ドロップなし'}`);
  }

  const sorted = [...tables[category].keys()].filter((id) => {
    const entry = product(category, id);
    return (stock[id] || (inShop && entry.buy !== null)) && entry.name.toLowerCase().includes(filter.trim().toLowerCase())
      && (!onlyFavorites || category !== 'equipment' || market.inventory.favorites.includes(id));
  }).sort((a, b) => {
    const first = product(category, a);
    const second = product(category, b);
    return sort === 'rarity' && category === 'equipment'
      ? equipment.get(b)!.rarity - equipment.get(a)!.rarity
      : sort === 'price' ? (first.buy ?? Infinity) - (second.buy ?? Infinity) : first.name.localeCompare(second.name, 'ja');
  });
  const selected = sorted.includes(itemId) ? itemId : sorted[0];
  const price = selected ? product(category, selected) : undefined;
  const equipOptions = [...equipment.values()].filter((item) => item.slot === slot && market.inventory.equipment[item.id]);
  const choices = equipOptions.map((entry) => ({ ...entry, ...equipChoice(market.inventory, memberId, slot, entry.id) }));
  const available = choices.filter(({ reason }) => !reason);
  const proposed = available.find(({ id }) => id === equipId) ?? available[0];
  const unavailable = !equipOptions.length ? 'この枠に使える装備を持っていません。'
    : choices.find(({ reason }) => reason?.includes('盾'))?.reason
      ?? '空いている装備がありません。他のキャラから外すか、店で購入できます。';
  const comparisonGear = proposed && { ...gear, [slot]: proposed.id };
  if (comparisonGear && (proposed?.weaponClass === 'two-handed-sword' || proposed?.weaponClass === 'fists')) delete comparisonGear.shield;
  const comparison = comparisonGear ? gearStats(memberStats(memberId, market.growth), comparisonGear) : undefined;

  return <section className="market-panel" aria-label="装備・店">
    <div className="battle-heading">
      <h2>{debug ? 'デバッグ装備・店' : '装備・店'}</h2>
      <button onClick={exit}>{exitLabel}</button>
    </div>
    <div className="actions">
      <button onClick={() => {
        setDebug(debug ? undefined : sandbox());
        setMarked([]);
        setMessage('');
      }}>{debug ? '通常に戻る' : '装備・売買デバッグ'}</button>
      {debug && <><strong>練習用 {market.gold.toLocaleString('ja-JP')} G</strong>
        <button onClick={() => { setDebug(sandbox()); setMarked([]); setMessage('練習データを初期化しました。'); }}>練習データを初期化</button></>}
    </div>
    {debug && <fieldset>
      <legend>ドロップ検証</legend>
      <p>同じシードなら同じ抽選結果になります。獲得品は練習用の所持品に加わります。</p>
      <div className="actions">
        <label>乱数シード <input type="number" inputMode="numeric" value={seed} onChange={(event) => setSeed(event.currentTarget.value)} /></label>
        <label>抽選回数 <input type="number" min="1" max="1000" value={dropCount} onChange={(event) => setDropCount(Number(event.currentTarget.value))} /></label>
        <button onClick={simulate}>ドロップ抽選</button>
      </div>
    </fieldset>}
    <nav className="actions" aria-label="装備と取引">
      <button aria-pressed={mode === 'equip'} onClick={() => setMode('equip')}>装備</button>
      <button aria-pressed={mode === 'shop'} onClick={() => setMode('shop')}>{inShop ? '所持品・店' : '所持品'}</button>
      <button disabled={!inShop} aria-pressed={mode === 'buyback'} onClick={() => setMode('buyback')}>買い戻し</button>
      <button disabled={(!debug && area !== 'base') || (busy && !debug)} onClick={() => send({ kind: 'rest' }, '拠点で全員を全快させますか？')}>拠点で全快</button>
      <button disabled={!inShop || (busy && !debug)} onClick={() => send({ kind: 'rest', inn: true }, '50 G で宿屋に泊まりますか？')}>宿屋（50 G）</button>
    </nav>
    {mode === 'equip' && <>
      <div className="actions">
        <label>キャラ <select value={memberId} onChange={(event) => setMemberId(event.currentTarget.value)}>
          {characterTypes.filter(({ id }) => market.growth.members[id]).map(({ id, name }) => <option value={id} key={id}>{name}</option>)}
        </select></label>
        <label>装備枠 <select value={slot} onChange={(event) => { setSlot(event.currentTarget.value as Slot); setEquipId(''); }}>
          {slots.map((key) => <option value={key} key={key}>{slotLabels[key]}</option>)}
        </select></label>
        <label>候補 <select value={proposed?.id ?? ''} onChange={(event) => setEquipId(event.currentTarget.value)}>
          {!proposed && <option value="">装備できる候補なし</option>}
          {choices.map(({ id, name, rarity, reason, free }) => <option key={id} value={id} disabled={Boolean(reason)}>
            ★{rarity} {name}（{reason ? reason === '装備中' ? '装備中' : free ? '同時装備不可' : '空きなし' : '空き' + free}）
          </option>)}
        </select></label>
        <button disabled={!proposed || (busy && !debug)}
          onClick={() => { if (proposed) send({ kind: 'equip', memberId, slot, id: proposed.id }); }}>装備する</button>
        <button disabled={!gear[slot] || (busy && !debug)} onClick={() => {
          setEquipId(gear[slot] ?? '');
          send({ kind: 'equip', memberId, slot });
        }}>外す</button>
      </div>
      {!proposed && <p>{unavailable}</p>}
      <p>{slots.map((key) => `${slotLabels[key]} ${equipment.get(gear[key] ?? '')?.name ?? '空き'}`).join('・')}</p>
      <p>{Object.entries(stats).map(([key, current]) => {
        const next = comparison?.[key as keyof typeof stats];
        return key.toUpperCase() + ' ' + current + (next !== undefined && next !== current ? '→' + next : '');
      }).join('・')}</p>
    </>}
    {mode === 'shop' && <>
      {!inShop && <p>購入・売却は街の店で利用できます。</p>}
      <div className="actions">
        <label>種類 <select value={category} onChange={(event) => { setCategory(event.currentTarget.value as Category); setItemId(''); }}>
          {Object.entries(categories).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        <label>絞り込み <input type="search" value={filter} onChange={(event) => setFilter(event.currentTarget.value)} /></label>
        <label>並び順 <select value={sort} onChange={(event) => setSort(event.currentTarget.value)}>
          <option value="name">名前</option><option value="price">価格</option><option value="rarity">レア度</option>
        </select></label>
        {category === 'equipment' && <label><input type="checkbox" checked={onlyFavorites}
          onChange={(event) => setOnlyFavorites(event.currentTarget.checked)} />お気に入りのみ</label>}
      </div>
      <div className="actions">
        <label>品物 <select value={selected ?? ''} onChange={(event) => setItemId(event.currentTarget.value)}>
          {!sorted.length && <option value="">該当なし</option>}
          {sorted.map((id) => <option value={id} key={id}>{product(category, id).name}（所持{stock[id] ?? 0}）</option>)}
        </select></label>
        <label>数量 <input type="number" min="1" value={quantity} onChange={(event) => setQuantity(Number(event.currentTarget.value))} /></label>
        <button disabled={!inShop || !selected || price?.buy == null || (busy && !debug)}
          onClick={() => selected && send({ kind: 'buy', category, id: selected, quantity })}>購入（{price?.buy ?? '非売'}{price?.buy != null ? ' G/個' : ''}）</button>
        <button disabled={!inShop || !selected || price?.sell == null || (busy && !debug)}
          onClick={() => selected && send({ kind: 'sell', category, id: selected, quantity }, '選択した品を売却しますか？')}>売却（{price?.sell ?? '不可'}{price?.sell != null ? ' G/個' : ''}）</button>
      </div>
      {category === 'equipment' && selected && <>
        <p>装備中 {equippedCount(market.inventory, selected)}・売却可 {Math.max(0, (stock[selected] ?? 0) - equippedCount(market.inventory, selected))}</p>
        <div className="actions">
          <button disabled={!stock[selected]} onClick={() => send({ kind: 'lock', id: selected })}>{market.inventory.locked.includes(selected) ? 'ロック解除' : 'ロック'}</button>
          <button disabled={!stock[selected]} onClick={() => send({ kind: 'favorite', id: selected })}>{market.inventory.favorites.includes(selected) ? 'お気に入り解除' : 'お気に入り'}</button>
          <label><input type="checkbox" checked={marked.includes(selected)} disabled={!stock[selected]}
            onChange={(event) => setMarked(event.currentTarget.checked ? [...marked, selected] : marked.filter((id) => id !== selected))} />一括売却に追加</label>
          <button disabled={!inShop || !marked.length || (busy && !debug)} onClick={() =>
            send({ kind: 'bulkSell', ids: marked }, '選択した装備の未装備分をまとめて売却しますか？')}>一括売却（{marked.length}種）</button>
        </div>
      </>}
      {category === 'item' && selected && ['hp', 'mp', 'revive'].includes(items.get(selected)?.kind ?? '') && <>
        <label>使用対象 <select value={memberId} onChange={(event) => setMemberId(event.currentTarget.value)}>
          {characterTypes.filter(({ id }) => market.growth.members[id]).map(({ id, name }) => <option value={id} key={id}>{name}</option>)}
        </select></label>
        <button disabled={!stock[selected] || (busy && !debug)} onClick={() => send({ kind: 'use', id: selected, memberId })}>道具を使う</button>
      </>}
    </>}
    {mode === 'buyback' && !inShop && <p>買い戻しは街の店で利用できます。</p>}
    {mode === 'buyback' && inShop && (market.inventory.buyback.length ? <ul>
      {market.inventory.buyback.map((entry, index) => <li key={entry.serial}>
        {product(entry.category, entry.id).name} ×{entry.quantity}　
        <button disabled={busy && !debug} onClick={() => send({ kind: 'buyback', index, expected: entry })}>買い戻す（{entry.quantity * entry.unitPrice} G）</button>
      </li>)}
    </ul> : <p>売却履歴がありません。</p>)}
    {message && <p role="status">{message}</p>}
  </section>;
}
