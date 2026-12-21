import { items, type Item } from './catalog';
import type { Battle, Fighter } from '../battle/battle';

export function combatItem(id: string) {
  const item = items.get(id);
  return item && item.kind !== 'return' && item.kind !== 'suppressEncounters' ? item : undefined;
}
export function itemTargets(battle: Battle, item: Item) {
  if (item.target === 'enemy') return battle.enemies.filter(({ hp }) => hp > 0);
  return battle.allies.filter(({ hp }) => item.kind === 'revive' ? hp === 0 : hp > 0);
}

const conditions = new Set(['poison', 'burn', 'freeze', 'paralysis', 'silence', 'seal', 'blind', 'confusion']);

export function useBattleItem(battle: Battle, id: string, targetId: string | undefined, note: (line: string) => void) {
  const item = combatItem(id);
  if (!item) throw new Error('戦闘中に使えない道具です。');
  const candidates = itemTargets(battle, item);
  const targets = item.target.startsWith('all') ? candidates : candidates.filter(({ id }) => id === targetId);
  if (item.kind === 'escape') {
    if (battle.boss) throw new Error('ボス戦からは逃走できません。');
    battle.result = 'escaped';
  }
  else {
    if (!targets.length) throw new Error('対象が見つかりません。');
    for (const unit of targets) applyTo(unit);
  }
  battle.spentItem = id;
  note(item.name + 'を使った。');

  function applyTo(unit: Fighter) {
    if (!item) return;
    if (item.kind === 'hp' || item.kind === 'mp') {
      const key = item.kind;
      unit[key] = Math.min(unit.stats[key], unit[key] + (item.amount ?? unit.stats[key]));
    } else if (item.kind === 'revive') {
      unit.hp = Math.max(1, Math.floor(unit.stats.hp * (item.percent ?? 0) / 100));
      unit.effects = [{ id: 'revived', amount: 1, duration: 0 }];
    } else if (item.kind === 'cure') {
      unit.effects = (unit.effects ?? []).filter(({ id }) => item.status === 'all' ? !conditions.has(id) : id !== item.status);
    } else if (item.kind === 'clearDebuffs') {
      unit.effects = (unit.effects ?? []).filter(({ id, amount }) => !(amount < 0 || id === 'taunt'));
    } else if (item.kind === 'buff') {
      for (const [id, amount] of Object.entries(item.stats ?? {})) {
        const previous = (unit.effects ?? []).find((effect) => effect.id === id && effect.amount > 0);
        if (!previous || previous.amount <= amount) {
          unit.effects = [...(unit.effects ?? []).filter((effect) => effect !== previous),
            { id, amount, duration: item.turns ?? 3 }];
        }
      }
    } else if (item.kind === 'scan') {
      battle.identified = [...new Set([...(battle.identified ?? []), unit.id])];
    }
  }
}
