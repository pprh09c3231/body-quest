import { goldLimit } from '../core/initial-state';
import { memberStats, type Growth } from '../sphere/board';
import { clampResources } from '../sphere/stats';
import { dropTable, equipment, firstGear, gearStats, items, product, slots, type Category, type Gear, type Slot } from './catalog';
import { canUseShield, drawDrop, economyRules } from './economy';

interface Sale { serial: number; category: Category; id: string; quantity: number; unitPrice: number }
export interface Inventory {
  equipment: Record<string, number>;
  item: Record<string, number>;
  loadouts: Record<string, Gear>;
  locked: string[];
  favorites: string[];
  buyback: Sale[];
  saleSerial: number;
}
export interface Market { inventory: Inventory; gold: number; growth: Growth }
export type MarketAction =
  | { kind: 'buy' | 'sell'; category: Category; id: string; quantity: number }
  | { kind: 'buyback'; index: number; expected: Sale }
  | { kind: 'equip'; memberId: string; slot: Slot; id?: string }
  | { kind: 'lock' | 'favorite'; id: string }
  | { kind: 'rest'; inn?: boolean }
  | { kind: 'bulkSell'; ids: string[] }
  | { kind: 'use'; memberId: string; id: string };

export function createInventory(growth: Growth): Inventory {
  const stock: Record<string, number> = {};
  const loadouts: Record<string, Gear> = {};
  for (const memberId of Object.keys(growth.members)) {
    const selected = { ...firstGear[memberId] };
    loadouts[memberId] = selected;
    for (const id of Object.values(selected)) stock[id] = (stock[id] ?? 0) + 1;
  }
  return { equipment: stock, item: { ...economyRules.initialItems }, loadouts, locked: [], favorites: [], buyback: [], saleSerial: 0 };
}

function counts(market: Market, category: Category) {
  return category === 'sphere' ? market.growth.inventory : market.inventory[category];
}

export function equippedCount(inventory: Inventory, id: string) {
  return Object.values(inventory.loadouts).reduce((sum, gear) =>
    sum + Object.values(gear).filter((item) => item === id).length, 0);
}

export function totalStats(market: Pick<Market, 'growth' | 'inventory'>, id: string) {
  return gearStats(memberStats(id, market.growth), market.inventory.loadouts[id] ?? {});
}

export function reconcileVitals(market: Pick<Market, 'growth' | 'inventory'>) {
  for (const [id, member] of Object.entries(market.growth.members)) {
    Object.assign(member, clampResources(member, totalStats(market, id)));
  }
}

function validQuantity(quantity: number) {
  if (!Number.isSafeInteger(quantity) || quantity < 1) throw new Error('数量を確認してください。');
}

function add(market: Market, category: Category, id: string, delta: number, trading = true) {
  const stock = counts(market, category);
  const next = (stock[id] ?? 0) + delta;
  const cap = category === 'equipment' ? Number.MAX_SAFE_INTEGER : economyRules.itemLimit;
  if (next < 0) throw new Error('所持数が足りません。');
  if (trading && (!Number.isSafeInteger(next) || next > cap)) throw new Error('所持上限を超えます。');
  stock[id] = Math.min(next, cap);
}

function sell(market: Market, category: Category, id: string, quantity: number) {
  validQuantity(quantity);
  const sale = product(category, id);
  if (sale.sell === null) throw new Error('この品は売れません。');
  if (category === 'equipment') {
    if (market.inventory.locked.includes(id)) throw new Error('ロックした装備です。');
    if ((market.inventory.equipment[id] ?? 0) - equippedCount(market.inventory, id) < quantity) {
      throw new Error('装備中の分は売れません。');
    }
  }
  const revenue = sale.sell * quantity;
  if (!Number.isSafeInteger(revenue) || market.gold + revenue > goldLimit) throw new Error('所持Gの上限を超えます。');
  add(market, category, id, -quantity);
  market.gold += revenue;
  market.inventory.saleSerial++;
  market.inventory.buyback = [{ serial: market.inventory.saleSerial, category, id, quantity, unitPrice: sale.sell }, ...market.inventory.buyback].slice(0, economyRules.buybackLimit);
}

export function equipChoice(inventory: Inventory, memberId: string, slot: Slot, id: string) {
  const gear = inventory.loadouts[memberId];
  const entry = equipment.get(id);
  const free = Math.max(0, (inventory.equipment[id] ?? 0) - equippedCount(inventory, id));
  let reason: string | undefined;
  if (!gear || entry?.slot !== slot) reason = '装備先が違います。';
  else if (gear[slot] === id) reason = '装備中';
  else if (slot === 'shield' && !canUseShield(equipment.get(gear.weapon ?? '')?.weaponClass)) {
    reason = 'この武器と盾は同時に装備できません。';
  } else if (!free) reason = '空いている装備がありません。';
  return { free, reason };
}

function equip(market: Market, memberId: string, slot: Slot, id?: string) {
  const loadout = market.inventory.loadouts[memberId];
  if (!loadout || !slots.includes(slot)) throw new Error('装備先が見つかりません。');
  if (!id) { delete loadout[slot]; return; }
  if (loadout[slot] === id) return;
  const { reason } = equipChoice(market.inventory, memberId, slot, id);
  if (reason) throw new Error(reason);
  loadout[slot] = id;
  if (slot === 'weapon' && !canUseShield(equipment.get(id)?.weaponClass)) delete loadout.shield;
}

export function applyMarket(source: Market, action: MarketAction): Market {
  const market = structuredClone(source);
  switch (action.kind) {
    case 'buy': {
      const { buy } = product(action.category, action.id);
      validQuantity(action.quantity);
      if (buy === null || !Number.isSafeInteger(buy * action.quantity) || market.gold < buy * action.quantity) {
        throw new Error('購入できません。価格と所持Gを確認してください。');
      }
      add(market, action.category, action.id, action.quantity);
      market.gold -= buy * action.quantity;
      break;
    }
    case 'sell':
      sell(market, action.category, action.id, action.quantity);
      break;
    case 'bulkSell':
      for (const id of new Set(action.ids)) {
        const quantity = (market.inventory.equipment[id] ?? 0) - equippedCount(market.inventory, id);
        if (quantity > 0) sell(market, 'equipment', id, quantity);
      }
      break;
    case 'buyback': {
      const sale = market.inventory.buyback[action.index];
      const { expected } = action;
      if (!sale || sale.serial !== expected.serial || sale.id !== expected.id || sale.category !== expected.category
        || sale.quantity !== expected.quantity || sale.unitPrice !== expected.unitPrice) throw new Error('買い戻し履歴が更新されました。');
      const cost = sale.unitPrice * sale.quantity;
      if (cost > market.gold) throw new Error('Gが足りません。');
      add(market, sale.category, sale.id, sale.quantity);
      market.gold -= cost;
      market.inventory.buyback.splice(action.index, 1);
      break;
    }
    case 'equip':
      equip(market, action.memberId, action.slot, action.id);
      break;
    case 'lock':
    case 'favorite': {
      if (!market.inventory.equipment[action.id]) throw new Error('装備を持っていません。');
      const list = action.kind === 'lock' ? market.inventory.locked : market.inventory.favorites;
      const index = list.indexOf(action.id);
      if (index < 0) list.push(action.id);
      else list.splice(index, 1);
      break;
    }
    case 'rest': {
      const fee = action.inn ? economyRules.innPrices[0]! : 0;
      if (market.gold < fee) throw new Error('Gが足りません。');
      market.gold -= fee;
      for (const [id, member] of Object.entries(market.growth.members)) {
        const stats = totalStats(market, id);
        member.hp = stats.hp;
        member.mp = stats.mp;
      }
      break;
    }
    case 'use': {
      const item = items.get(action.id);
      if (!item || !['hp', 'mp', 'revive'].includes(item.kind)) throw new Error('この道具はここでは使えません。');
      const group = Object.entries(market.growth.members).filter(([id, member]) =>
        (item.kind === 'revive' ? member.hp === 0 : member.hp > 0)
        && (item.target.startsWith('all') || id === action.memberId));
      if (!group.length) throw new Error('対象がいません。');
      const resource = item.kind === 'mp' ? 'mp' : 'hp';
      const targets = group.map(([id, member]) => ({ member, max: totalStats(market, id)[resource] }));
      if (targets.every(({ member, max }) => member[resource] >= max)) throw new Error('すでに全快しています。');
      add(market, 'item', item.id, -1);
      for (const { member, max } of targets) {
        const gain = item.kind === 'revive' ? Math.max(1, Math.floor(max * (item.percent ?? 0) / 100)) : item.amount ?? max;
        member[resource] = Math.min(max, member[resource] + gain);
      }
      break;
    }
  }
  reconcileVitals(market);
  return market;
}

export function rollPracticeDrops(draw: () => number, bonuses: readonly number[] = []) {
  const equipmentId = drawDrop(dropTable.equipment.map((item, index) => ({ item, percent: economyRules.equipmentDropRates.normal[index]! })), draw(), bonuses);
  const itemId = drawDrop(dropTable.items.map(({ id, percent }) => ({ item: id, percent })), draw(), bonuses);
  const sphereId = drawDrop(dropTable.spheres.map((item, index) => ({ item, percent: economyRules.sphereDropRates.normal[index]! })), draw(), bonuses);
  return { equipmentId, itemId, sphereId };
}

export function grantPracticeDrops(market: Market, draw: () => number, bonuses: readonly number[] = []) {
  const { equipmentId, itemId, sphereId } = rollPracticeDrops(draw, bonuses);
  const granted: string[] = [];
  for (const [category, id] of [['equipment', equipmentId], ['item', itemId], ['sphere', sphereId]] as const) {
    if (!id) continue;
    const stock = counts(market, category);
    const before = stock[id] ?? 0;
    add(market, category, id, 1, false);
    if (stock[id]! > before) granted.push(product(category, id).name);
  }
  return granted;
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('所持品データが正しくありません。');
  return value as Record<string, unknown>;
}

export function validateInventory(value: unknown, growth: Growth): Inventory {
  const raw = object(value);
  const inventory: Inventory = { equipment: {}, item: {}, loadouts: {}, locked: [], favorites: [], buyback: [], saleSerial: 0 };
  for (const category of ['equipment', 'item'] as const) {
    for (const [id, count] of Object.entries(object(raw[category]))) {
      product(category, id);
      if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0
        || (category === 'item' && count > economyRules.itemLimit)) throw new Error('所持数が正しくありません。');
      inventory[category][id] = count;
    }
  }
  const loadouts = object(raw.loadouts);
  if (Object.keys(loadouts).length !== Object.keys(growth.members).length) throw new Error('装備中のキャラクターが正しくありません。');
  for (const memberId of Object.keys(growth.members)) {
    const gear: Gear = {};
    for (const [slot, id] of Object.entries(object(loadouts[memberId]))) {
      if (typeof id !== 'string' || !slots.includes(slot as Slot) || equipment.get(id)?.slot !== slot) {
        throw new Error('装備中の品が正しくありません。');
      }
      gear[slot as Slot] = id;
    }
    if (gear.shield && !canUseShield(equipment.get(gear.weapon ?? '')?.weaponClass)) throw new Error('盾を装備できません。');
    inventory.loadouts[memberId] = gear;
  }
  for (const gear of Object.values(inventory.loadouts)) for (const id of Object.values(gear)) {
    if ((inventory.equipment[id] ?? 0) < equippedCount(inventory, id)) throw new Error('装備中の品が所持数を超えています。');
  }
  for (const property of ['locked', 'favorites'] as const) {
    const list = raw[property];
    if (!Array.isArray(list) || new Set(list).size !== list.length || list.some((id) => typeof id !== 'string' || !equipment.has(id))) {
      throw new Error('装備の設定が正しくありません。');
    }
    inventory[property] = list;
  }
  const serial = raw.saleSerial;
  if (typeof serial !== 'number' || !Number.isSafeInteger(serial) || serial < 0) throw new Error('売却履歴が正しくありません。');
  inventory.saleSerial = serial;
  const seen = new Set<number>();
  const buyback = raw.buyback;
  if (!Array.isArray(buyback) || buyback.length > economyRules.buybackLimit) throw new Error('売却履歴が正しくありません。');
  inventory.buyback = buyback.map((entry) => {
    const { serial: entrySerial, category, id, quantity, unitPrice } = object(entry);
    if ((category !== 'equipment' && category !== 'item' && category !== 'sphere') || typeof id !== 'string'
      || typeof quantity !== 'number' || typeof unitPrice !== 'number' || !Number.isSafeInteger(unitPrice) || unitPrice < 0
      || !Number.isSafeInteger(quantity * unitPrice) || quantity * unitPrice > goldLimit) throw new Error('売却履歴が正しくありません。');
    validQuantity(quantity);
    product(category, id);
    if (typeof entrySerial !== 'number' || !Number.isSafeInteger(entrySerial)
      || entrySerial < 1 || entrySerial > serial || seen.has(entrySerial)) throw new Error('売却履歴が正しくありません。');
    seen.add(entrySerial);
    return { serial: entrySerial, category, id, quantity, unitPrice };
  });
  return inventory;
}
