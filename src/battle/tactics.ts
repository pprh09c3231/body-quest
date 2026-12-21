import { canUseSkill, needsTarget, skillCost, skillRules, skillTargets } from './advanced';
import type { Battle, Command, Fighter } from './battle';

export const tactics = {
  manual: '手動', attack: 'ガンガンいこうぜ', balanced: 'バランス重視',
  heal: 'いのちだいじに', saveMp: 'MPせつやく', noMp: 'MPつかうな', normal: '通常攻撃のみ',
};
export type Tactic = keyof typeof tactics;

export function chooseAction(battle: Battle, actor: Fighter, tactic: Tactic): Command | undefined {
  if (tactic === 'manual') return;
  const enemy = battle.enemies.find(({ hp }) => hp > 0);
  if (!enemy) return;
  const normal = { kind: 'attack', target: enemy.id } as const;
  if (tactic === 'normal') return normal;
  const unknown = battle.enemies.find(({ id, hp }) => hp > 0 && !battle.identified?.includes(id));
  if (unknown && tactic !== 'noMp' && canUseSkill(actor, 'all-rounder-skill-01')) {
    return { kind: 'skill', id: 'all-rounder-skill-01', target: unknown.id };
  }
  const available = (actor.learned ?? []).filter((id) => {
    const rule = skillRules.get(id);
    return rule && canUseSkill(actor, id) && !rule.free && !rule.transfer
      && (tactic !== 'noMp' || skillCost(actor, id) === 0)
      && (tactic !== 'saveMp' || skillCost(actor, id) <= 3);
  });
  const target = [...battle.allies].filter(({ hp }) => hp > 0)
    .sort((a, b) => a.hp / a.stats.hp - b.hp / b.stats.hp)[0];
  if (target && target.hp / target.stats.hp <= (tactic === 'heal' ? .75 : .4)) {
    const heal = available.find((id) => {
      const rule = skillRules.get(id)!;
      return rule.heal !== undefined && rule.healType !== 'revive'
        && skillTargets(battle, actor, id).includes(target);
    });
    if (heal && tactic !== 'attack') return { kind: 'skill', id: heal, target: needsTarget(heal) ? target.id : undefined };
  }
  const attacks = available.filter((id) => skillRules.get(id)!.power !== undefined);
  attacks.sort((a, b) => {
    const score = (id: string) => {
      const rule = skillRules.get(id)!;
      return rule.power! * (rule.hits ?? 1) * (rule.target === 'allEnemies' ? battle.enemies.filter((unit) => unit.hp > 0).length : 1);
    };
    return score(b) - score(a);
  });
  const id = attacks[0];
  return id ? { kind: 'skill', id, target: needsTarget(id) ? enemy.id : undefined } : normal;
}
