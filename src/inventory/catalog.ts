import equipmentData from '../../data/equipment.json';
import itemData from '../../data/items.json';
import shops from '../../data/shops.json';
import spheres from '../../data/spheres.json';
import type { Element } from '../battle/elements';
import type { Stat, Stats } from '../sphere/stats';
import { economyRules, sellGold, type WeaponClass } from './economy';

export const slots = ['weapon', 'shield', 'body', 'accessory'] as const;
export type Slot = typeof slots[number];
export type Category = 'equipment' | 'item' | 'sphere';
export type Gear = Partial<Record<Slot, string>>;
export interface GearEffects {
  poisonResistance?: number;
  goldBonus?: number;
  dropBonus?: number;
  costReduction?: number;
}
export interface Equipment {
  id: string; name: string; slot: Slot; rarity: number; stats: Partial<Stats>;
  weaponClass?: WeaponClass; element?: Element; effects?: GearEffects;
}
export interface Item {
  id: string; name: string; buyGold: number | null; kind: string; target: string;
  amount?: number | null; status?: string; percent?: number;
  stats?: Partial<Record<Stat, number>>; turns?: number;
}

export const equipment = new Map((equipmentData as Equipment[]).map((entry) => [entry.id, entry]));
export const items = new Map((itemData as Item[]).map((entry) => [entry.id, entry]));
const privatePrices: Record<string, number> = shops.nonRetailPrices;
const availableEquipment = new Set([...shops.weapon, ...shops.armor]);
export const sphereItems = new Map(Object.keys(spheres.bonuses).flatMap((stat) =>
  Object.entries(spheres.sizes).map(([size, prices], index) => {
    const id = stat + '-' + size;
    return [id, { id, name: stat.toUpperCase() + 'スフィア（' + ['小', '中', '大'][index] + '）', ...prices }] as const;
  })));
export const dropTable = shops.practiceDrops;

export function product(category: Category, id: string) {
  if (category === 'item') {
    const item = items.get(id);
    if (!item) throw new Error('道具が見つかりません。');
    const internal = item.buyGold ?? privatePrices[id];
    return { name: item.name, buy: item.buyGold, sell: internal === undefined ? null : sellGold(internal) };
  }
  if (category === 'sphere') {
    const sphere = sphereItems.get(id);
    if (!sphere) throw new Error('スフィアが見つかりません。');
    return { name: sphere.name, buy: sphere.buyGold, sell: sphere.sellGold };
  }
  const entry = equipment.get(id);
  if (!entry) throw new Error('装備が見つかりません。');
  const price = economyRules.shopPrices.early[entry.rarity - 1] ?? null;
  return { name: entry.name, buy: availableEquipment.has(id) ? price : null, sell: price === null ? null : sellGold(price) };
}
export const firstGear: Record<string, Gear> = shops.initialEquipment;

export function gearStats(base: Stats, loadout: Gear) {
  const stats = { ...base };
  for (const id of Object.values(loadout)) {
    const entry = equipment.get(id);
    if (!entry) continue;
    for (const stat of Object.keys(entry.stats) as Stat[]) stats[stat] += entry.stats[stat] ?? 0;
  }
  stats.spd = Math.max(1, stats.spd);
  return stats;
}

export function equipmentEffects(loadout: Gear): GearEffects {
  const result: GearEffects = {};
  for (const id of Object.values(loadout)) {
    const effects = equipment.get(id)?.effects ?? {};
    for (const key of Object.keys(effects) as (keyof GearEffects)[]) result[key] = (result[key] ?? 0) + (effects[key] ?? 0);
  }
  return result;
}
