export function damageFloor(hp: number, maxHp: number) {
  if (hp <= 1) return hp;
  return Math.max(1, hp - Math.floor(maxHp * 5 / 100));
}

export function markOnce(ledger: readonly string[], id: string): readonly string[] {
  return ledger.includes(id) ? ledger : [...ledger, id];
}
