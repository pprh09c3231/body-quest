import type { Stats } from '../sphere/stats';
import { elementMultiplier, type Element } from './elements';

type AttackType = 'physical' | 'magic';
const clamp = (value: number, minimum: number, maximum: number) => Math.min(maximum, Math.max(minimum, value));

export function hitChance(attacker: Stats, defender: Stats) {
  return clamp(attacker.hit - defender.spd * 0.3, 0, 100);
}

export function criticalChance(attacker: Stats) {
  return clamp(attacker.crt, 0, 100);
}

export function damage(attacker: Stats, defender: Stats, options: {
  type: AttackType;
  power: number;
  critical: boolean;
  guarding: boolean;
  attackElement?: Element;
  defenseElement?: Element;
  finalMultiplier?: number;
  criticalMultiplier?: number;
  pierce?: number;
}) {
  const magic = options.type === 'magic';
  const attack = magic ? attacker.atk * 0.5 + attacker.int * 1.5 : attacker.atk;
  const defense = magic ? defender.def * 0.5 + defender.int * 0.5 : defender.def;
  return Math.floor(Math.max(0, attack * options.power - defense * (1 - (options.pierce ?? 0)))
    * elementMultiplier(options.attackElement ?? 'none', options.defenseElement ?? 'none')
    * (options.critical ? options.criticalMultiplier ?? 1.5 : 1) * (options.guarding ? 0.5 : 1) * (options.finalMultiplier ?? 1));
}

export function heal(caster: Stats, target: Pick<Stats, 'hp'>, hp: number, power: number) {
  return Math.min(Math.max(0, target.hp - hp), Math.floor(caster.int * 1.5 * power));
}

export function escapeChance(allyAverageSpeed: number, enemyAverageSpeed: number, failures: number) {
  if (allyAverageSpeed <= 0 || enemyAverageSpeed <= 0) throw new Error('逃走判定には生存者の速度が必要です。');
  return clamp(clamp(50 * allyAverageSpeed / enemyAverageSpeed, 20, 95) + failures * 15, 20, 95);
}
