import definitions from '../../data/battle-skills.json';
import catalog from '../../data/skills.json';
import { getNode, type Growth } from '../sphere/board';
import type { Stats } from '../sphere/stats';
import type { Battle, Fighter } from './battle';
import { measure } from './metrics';
import { damage, hitChance, criticalChance } from './mechanics';
import { elementMultiplier, type Element } from './elements';

type Target = 'enemy' | 'allEnemies' | 'random' | 'self' | 'ally' | 'allAllies' | 'dead' | 'allDead';
type Clean = 'status' | 'debuff' | 'buff' | 'statusDebuff' | 'all';
export interface Effect { id: string; amount: number; duration: number; chance?: number; source?: string }
interface Skill {
  mp: number; target: Target; power?: number; effect?: Effect[]; self?: Effect[]; hits?: number;
  magic?: boolean; hybrid?: boolean; weapon?: boolean; element?: Element; sure?: boolean; crt?: number;
  pierce?: number; formula?: 'defense' | 'missingHp'; heal?: number; healType?: 'revive' | 'percent';
  clean?: Clean; transfer?: boolean; once?: boolean; free?: boolean;
}
const rules = definitions as Record<string, Skill>;
export const skillCatalog = new Map(catalog.map((item) => [item.id, item]));
export const skillRules = new Map(Object.entries(rules));
const ailments: Record<string, { label: string; rounds: number }> = {
  poison: { label: '毒', rounds: 3 }, burn: { label: '火傷', rounds: 3 },
  paralysis: { label: '麻痺', rounds: 3 }, freeze: { label: '凍結', rounds: 1 },
  silence: { label: '沈黙', rounds: 3 }, seal: { label: '封印', rounds: 3 },
  blind: { label: '暗闇', rounds: 3 }, confusion: { label: '混乱', rounds: 2 },
};
export const labEffects: Record<string, { label: string; rounds: number }> = { ...ailments, wall: { label: '鉄壁', rounds: 0 } };
export function prepareLabEffect(battle: Battle, unitId: string, effectId: string): Battle {
  if (battle.id !== 'debug' || !Object.hasOwn(labEffects, effectId)) throw new Error('デバッグ専用の操作です。');
  const next = structuredClone(battle);
  const target = [...next.allies, ...next.enemies].find(({ id, hp }) => id === unitId && hp > 0);
  if (!target) throw new Error('対象を確認してください。');
  const effect = labEffects[effectId]!;
  store(target, { id: effectId, amount: 1, duration: effect.rounds });
  next.revision++;
  return next;
}

export const defaultDebuffResistance = 40;
const resistanceSkills: Record<string, string> = {
  seal: 'attacker-skill-20', freeze: 'tank-skill-20', burn: 'fighter-skill-20',
  silence: 'mage-skill-24', paralysis: 'healer-skill-20', confusion: 'supporter-skill-20',
  blind: 'all-rounder-skill-21',
};
type StatName = 'atk' | 'def' | 'int' | 'spd' | 'hit' | 'crt';
const statNames = ['atk', 'def', 'int', 'spd', 'hit', 'crt'] as const;
const isStat = (id: string): id is StatName => statNames.includes(id as StatName);
const status = (id: string) => Object.hasOwn(ailments, id);
const between = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));
const has = (unit: Fighter, id: string) => unit.learned?.includes(id) ?? false;
const find = (unit: Fighter, id: string) => unit.effects?.find((entry) => entry.id === id);
const effects = (unit: Fighter) => unit.effects ?? [];
const all = (battle: Battle) => [...battle.allies, ...battle.enemies];
const friendly = (battle: Battle, unit: Fighter) => battle.allies.includes(unit) ? battle.allies : battle.enemies;
const enemiesOf = (battle: Battle, unit: Fighter) => battle.allies.includes(unit) ? battle.enemies : battle.allies;
const alive = (group: Fighter[]) => group.filter(({ hp }) => hp > 0);
type Draw = () => number;
type Note = (line: string) => void;

export function learnedSkills(growth: Growth, memberId: string) {
  return Object.keys(growth.members[memberId]!.activated).flatMap((id) => {
    const node = getNode(id);
    return 'skillId' in node ? [node.skillId] : [];
  });
}

export function effectiveStats(unit: Fighter) {
  const result = { ...unit.stats };
  for (const stat of statNames) {
    const delta = effects(unit).filter(({ id }) => id === stat).reduce((sum, { amount }) => sum + amount, 0)
      + (stat === 'def' && unit.defenseTurns ? 20 : 0);
    result[stat] = stat === 'hit' || stat === 'crt' ? result[stat] + between(delta, -80, 100)
      : result[stat] * (1 + between(delta, -80, 100) / 100);
  }
  if (find(unit, 'burn')) result.atk *= .8;
  if (find(unit, 'blind')) result.hit -= 30;
  return result;
}

export function skillCost(unit: Fighter, id: string) {
  const cost = skillRules.get(id)?.mp ?? 0;
  if (!cost) return 0;
  return Math.max(1, Math.floor(cost * (has(unit, 'mage-skill-22') ? .8 : 1) * (1 - between(unit.gearEffects?.costReduction ?? 0, 0, 100) / 100)));
}

export function canUseSkill(unit: Fighter, id: string) {
  const skill = skillRules.get(id);
  return Boolean(skill && has(unit, id) && unit.mp >= skillCost(unit, id)
    && !unit.used?.includes(id) && (!skill.magic || !find(unit, 'silence'))
    && (skill.magic || skill.power === undefined || !find(unit, 'seal')));
}

export function statusLabels(unit: Fighter) {
  const names: Record<string, string> = { fury: '熱血・魂', double: '連続魔', focus: '心眼', wall: '鉄壁', guard: '守護', regen: 'リジェネ', cover: 'かばう', allCover: '絶対守護', taunt: '挑発', counter: '反撃の構え' };
  return effects(unit).map(({ id, amount, duration }) => {
    const label = ailments[id]?.label ?? names[id] ?? (isStat(id) ? id.toUpperCase() + (amount > 0 ? '↑' : '↓') : id);
    return duration > 0 ? `${label} ${duration}` : label;
  });
}

export function skillTargets(battle: Battle, actor: Fighter, id: string) {
  const skill = skillRules.get(id);
  if (!skill) return [];
  switch (skill.target) {
    case 'self': return [actor];
    case 'ally': case 'allAllies': return alive(friendly(battle, actor));
    case 'dead': case 'allDead': return friendly(battle, actor).filter(({ hp }) => hp === 0);
    default: return alive(enemiesOf(battle, actor));
  }
}
export function needsTarget(id: string) {
  const mode = skillRules.get(id)?.target;
  return mode === 'enemy' || mode === 'ally' || mode === 'dead';
}

function remove(unit: Fighter, id: string) {
  unit.effects = effects(unit).filter((entry) => entry.id !== id);
}

function store(unit: Fighter, entry: Effect) {
  const list = effects(unit);
  const existing = list.find(({ id, amount }) => id === entry.id && Math.sign(amount) === Math.sign(entry.amount));
  if (existing && Math.abs(existing.amount) > Math.abs(entry.amount)) return;
  unit.effects = [...list.filter((candidate) => candidate !== existing), entry];
}

function restore(unit: Fighter, resource: 'hp' | 'mp', amount: number) {
  const gain = Math.max(0, Math.min(unit.stats[resource] - unit[resource], Math.floor(amount)));
  unit[resource] += gain;
  return gain;
}

function hurt(unit: Fighter, amount: number, note: Note) {
  if (amount >= unit.hp && has(unit, 'tank-skill-19') && !unit.endured) {
    unit.hp = 1;
    unit.endured = true;
    note(`${unit.name}は食いしばった。`);
    return;
  }
  unit.hp = Math.max(0, unit.hp - amount);
  if (!unit.hp) {
    unit.guarding = false;
    unit.defenseTurns = 0;
    unit.effects = [];
  }
}

function applyEffect(battle: Battle, actor: Fighter, target: Fighter, effect: Effect, draw: Draw, note: Note, transfer?: number) {
  const { id, amount } = effect;
  if (id === 'recoil') { actor.hp = Math.max(1, actor.hp - Math.floor(actor.stats.hp * amount)); return; }
  if (id === 'mpRestore') { restore(target, 'mp', target.stats.mp * amount); return; }
  if (id === 'hpRestore') { restore(target, 'hp', target.stats.hp * amount); return; }
  if (id === 'transfer') {
    if (target === actor || !Number.isInteger(transfer) || !transfer || transfer < 1 || transfer > actor.mp) throw new Error('譲渡するMPを確認してください。');
    actor.mp -= restore(target, 'mp', transfer);
    return;
  }
  if (id === 'scan') { battle.identified = [...new Set([...(battle.identified ?? []), target.id])]; return; }
  if (id === 'delay') {
    const index = battle.order.indexOf(target.id);
    if (index > battle.turn) battle.order.push(...battle.order.splice(index, 1));
    return;
  }
  const adverse = status(id) || (isStat(id) && amount < 0) || id === 'taunt';
  if (adverse) {
    const resistance = status(id) ? (id === 'poison' ? target.gearEffects?.poisonResistance ?? 0 : has(target, resistanceSkills[id] ?? '') ? 50 : 0) : defaultDebuffResistance;
    const bonus = status(id) && has(actor, 'supporter-skill-19') ? 10 : 0;
    if (draw() * 100 >= between((effect.chance ?? 100) + bonus, 0, 100) * (1 - resistance / 100)) {
      note(`${target.name}：RESIST`);
      return;
    }
  }
  const duration = status(id) ? ailments[id]!.rounds : effect.duration
    + (effect.duration && !adverse && has(actor, 'supporter-skill-17') ? 1 : 0)
    + (effect.duration && adverse && has(actor, 'supporter-skill-18') ? 1 : 0);
  if (id === 'taunt') remove(target, id);
  store(target, { id, amount, duration, ...(['cover', 'taunt'].includes(id) ? { source: actor.id } : {}) });
  measure(battle, actor, 'effects');
  note(`${target.name}：${ailments[id]?.label ?? id}`);
}

function purge(unit: Fighter, clean: Clean) {
  unit.effects = effects(unit).filter(({ id, amount }) => {
    if (id === 'revived') return true;
    const isAilment = status(id);
    const isDebuff = (isStat(id) && amount < 0) || id === 'taunt';
    return !(clean === 'all' || (isAilment && ['status', 'statusDebuff'].includes(clean))
      || (isDebuff && ['debuff', 'statusDebuff'].includes(clean)) || (!isAilment && !isDebuff && clean === 'buff'));
  });
}

function redirect(battle: Battle, attacker: Fighter, original: Fighter, area: boolean) {
  const taunter = !area && find(attacker, 'taunt')?.source;
  const target = (taunter && alive(friendly(battle, original)).find(({ id }) => id === taunter)) || original;
  const cover = find(target, 'cover')?.source;
  const covering = alive(friendly(battle, target)).find((unit) => unit !== target && !find(unit, 'freeze')
    && !find(unit, 'paralysis') && (find(unit, 'allCover') || (!area && unit.id === cover)));
  if (covering) measure(battle, covering, 'covered');
  return covering ?? target;
}

function modifiers(unit: Fighter, ids: string[]) {
  return ids.reduce((factor, id) => factor * (1 - (find(unit, id)?.amount ?? 0)), 1);
}

function strike(battle: Battle, actor: Fighter, original: Fighter, skill: Skill, draw: Draw, note: Note, area: boolean,
  charges: boolean, followUp = false) {
  const target = redirect(battle, actor, original, area);

  const from = effectiveStats(actor);
  const to = effectiveStats(target);
  const accuracy = hitChance(from, to);
  const hit = skill.sure || (charges && find(actor, 'focus')) || draw() * 100 < accuracy;
  if (!hit) { note(`${actor.name} → ${target.name}：MISS`); return { hit: false, target }; }
  if (find(target, 'wall')) {
    remove(target, 'wall');
    measure(battle, target, 'blocks');
    note(`${target.name}：BLOCK`);
    return { hit: true, target, blocked: true };
  }
  const critical = draw() * 100 < criticalChance({ ...from, crt: from.crt + (skill.crt ?? 0)
    + (skill.magic && has(actor, 'mage-skill-23') ? 10 : 0) });
  const element = skill.element ?? (skill.weapon || !skill.magic ? actor.weaponElement ?? actor.element ?? 'none' : 'none');
  let power = skill.power ?? 1;
  if (skill.formula === 'missingHp') power += 3 * (1 - actor.hp / actor.stats.hp);
  if (skill.formula === 'defense') from.atk = from.def;
  const fury = charges ? find(actor, 'fury')?.amount ?? 1 : 1;
  const increases = (1 + (find(actor, 'powerUp')?.amount ?? 0))
    * (has(actor, skill.magic ? 'mage-skill-21' : 'attacker-skill-17') ? 1.1 : 1)
    * (has(actor, 'fighter-skill-19') && actor.hp / actor.stats.hp <= .3 ? 1.2 : 1)
    * (element !== 'none' && has(actor, 'all-rounder-skill-18') ? 1.1 : 1);
  const reduction = modifiers(target, ['guard', ...(skill.magic ? ['magicGuard'] : []), ...(element !== 'none' ? ['elementGuard'] : [])])
    * (has(target, skill.magic ? 'tank-skill-18' : 'tank-skill-17') ? .9 : 1)
    * (element !== 'none' && has(target, 'all-rounder-skill-19') ? .9 : 1);
  const amount = damage(from, to, {
    type: skill.magic ? 'magic' : 'physical', power, critical, guarding: target.guarding,
    attackElement: element, defenseElement: target.armorElement ?? target.element ?? 'none',
    finalMultiplier: fury * increases * reduction,
    criticalMultiplier: has(actor, 'attacker-skill-19') ? 1.7 : 1,
    pierce: skill.pierce,
  });
  const hpBefore = target.hp;
  hurt(target, amount, note);
  measure(battle, actor, 'dealt', hpBefore - target.hp);
  measure(battle, target, 'received', hpBefore - target.hp);
  const affinity = elementMultiplier(element, target.armorElement ?? target.element ?? 'none');
  note(`${actor.name} → ${target.name}：${amount} ダメージ${critical ? '（会心）' : ''}${affinity === 1 ? '' : affinity > 1 ? ' WEAK' : ' RESIST'}`);
  if (battle.id === 'debug') note(`計算：命中 ${accuracy.toFixed(2)}%、属性 ×${affinity}、補正 ×${(fury * increases * reduction).toFixed(2)}`);
  if (target.hp && !followUp) for (const effect of skill.effect ?? []) applyEffect(battle, actor, target, effect, draw, note);
  return { hit: true, target };
}

export function executeAttack(battle: Battle, actor: Fighter, targets: Fighter[], skill: Skill, draw: Draw, note: Note, normal = false) {
  const double = Boolean(skill.magic && find(actor, 'double'));
  const counters = new Set<Fighter>();
  let hit = false;
  const area = skill.target === 'allEnemies';
  for (let cast = 0; cast < (double ? 2 : 1); cast++) {
    for (let index = 0; index < (skill.hits ?? 1); index++) {
      if (actor.hp === 0) break;
      const live = alive(targets);
      const selected = skill.target === 'random' && live.length ? [live[Math.floor(draw() * live.length)]!] : live;
      for (const target of selected) {
        for (const part of skill.hybrid ? [skill, { ...skill, magic: true }] : [skill]) {
          if (!target.hp) break;
          const result = strike(battle, actor, target, part, draw, note, area, true);
          hit ||= result.hit;
          if (result.hit && !result.blocked && !part.magic) counters.add(result.target);
        }
      }
    }
  }
  if (hit) {
    remove(actor, 'fury');
    remove(actor, 'focus');
    if (double) remove(actor, 'double');
  }
  const basic: Skill = { mp: 0, target: 'enemy', power: 1 };
  if (normal && hit && targets[0]?.hp && has(actor, 'attacker-skill-18') && draw() < .1) {
    const followUp = strike(battle, actor, targets[0], basic, draw, note, false, false, true);
    if (followUp.hit && !followUp.blocked) counters.add(followUp.target);
  }
  for (const counter of counters) {
    if (counter === actor || !counter.hp || !actor.hp || find(counter, 'freeze') || find(counter, 'paralysis')) continue;
    if (find(counter, 'counter') || (has(counter, 'fighter-skill-18') && draw() < .2)) {
      strike(battle, counter, actor, basic, draw, note, false, false, true);
    }
  }
}

export function useSkill(battle: Battle, actor: Fighter, id: string, targetId: string | undefined,
  draw: Draw, note: Note, transfer?: number) {
  const skill = skillRules.get(id);
  if (skill && actor.mp < skillCost(actor, id)) throw new Error('MPが足りません。');
  if (!skill || !canUseSkill(actor, id)) throw new Error('このスキルは使えません。');
  const candidates = skillTargets(battle, actor, id);
  const targets = needsTarget(id) ? candidates.filter((unit) => unit.id === targetId) : candidates;
  if (!targets.length) throw new Error('行動対象が見つかりません。');
  if (skill.free && (skill.effect ?? []).some(({ id: effectId }) => find(actor, effectId))) {
    throw new Error('同じ効果がすでに有効です。');
  }
  if (id === 'all-rounder-skill-01' && battle.identified?.includes(targets[0]!.id)) throw new Error('鑑定済みです。');
  if (skill.free) note(actor.name + '：' + (skillCatalog.get(id)?.name ?? id));
  const spent = skillCost(actor, id);
  actor.mp -= spent;
  measure(battle, actor, 'spentMp', spent);
  if (skill.once) actor.used = [...(actor.used ?? []), id];
  if (skill.power !== undefined) executeAttack(battle, actor, targets, skill, draw, note);
  for (const target of targets) {
    if (skill.heal !== undefined) {
      const modifier = (has(actor, 'healer-skill-17') ? 1.2 : 1) * (1 + (find(actor, 'healUp')?.amount ?? 0))
        * (target.hp / target.stats.hp <= .3 && has(actor, 'healer-skill-19') ? 1.3 : 1);
      if (skill.healType === 'revive') store(target, { id: 'revived', amount: 1, duration: 0 });
      const amount = skill.healType ? Math.max(skill.healType === 'revive' ? 1 : 0, Math.floor(target.stats.hp * skill.heal))
        : effectiveStats(actor).int * 1.5 * skill.heal * modifier;
      const healed = restore(target, 'hp', amount);
      measure(battle, actor, 'healed', healed);
      note(`${target.name}のHPが ${healed} 回復した。`);
    }
    if (skill.clean) purge(target, skill.clean);
    if (skill.power === undefined) for (const effect of skill.effect ?? []) applyEffect(battle, actor, target, effect, draw, note, transfer);
  }
  for (const effect of skill.self ?? []) if (actor.hp) applyEffect(battle, actor, actor, effect, draw, note);
  return Boolean(skill.free);
}

export function afterAction(unit: Fighter, previous: readonly Effect[]) {
  const start = new Set(previous);
  unit.effects = effects(unit).flatMap((effect) => {
    if (!start.has(effect) || !effect.duration || ['poison', 'burn', 'regen'].includes(effect.id)) return [effect];
    return effect.duration > 1 ? [{ ...effect, duration: effect.duration - 1 }] : [];
  });
}

export function roundEnd(battle: Battle, note: Note) {
  const units = all(battle);
  for (const [id, rate] of [['poison', .05], ['burn', .03]] as const) {
    for (const unit of alive(units)) if (find(unit, id)) {
      const amount = Math.floor(unit.stats.hp * rate);
      const hpBefore = unit.hp;
      hurt(unit, amount, note);
      measure(battle, unit, 'received', hpBefore - unit.hp);
      note(`${unit.name}：${ailments[id]!.label} ${amount} ダメージ`);
    }
  }
  for (const unit of alive(units)) {
    if (find(unit, 'regen')) restore(unit, 'hp', unit.stats.hp * find(unit, 'regen')!.amount);
    if (has(unit, 'fighter-skill-17')) restore(unit, 'hp', unit.stats.hp * .03);
    if (has(unit, 'healer-skill-18')) restore(unit, 'mp', unit.stats.mp * .02);
    unit.effects = effects(unit).flatMap((effect) => {
      if (!['poison', 'burn', 'regen'].includes(effect.id)) return [effect];
      return effect.duration > 1 ? [{ ...effect, duration: effect.duration - 1 }] : [];
    });
  }
}

export function overrideAction(battle: Battle, actor: Fighter, draw: Draw, note: Note) {
  if (find(actor, 'freeze') || (find(actor, 'paralysis') && draw() < .5)) {
    note(`${actor.name}は行動できない。`);
    return true;
  }
  if (find(actor, 'confusion')) {
    const candidates = alive(all(battle)).filter((unit) => unit !== actor);
    if (candidates.length) executeAttack(battle, actor, [candidates[Math.floor(draw() * candidates.length)]!], {
      mp: 0, target: 'enemy', power: 1,
    }, draw, note, true);
    return true;
  }
  return false;
}
