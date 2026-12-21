interface Turn {
  id: string;
  speed: number;
  hp: number;
}

export function orderRound(units: readonly Turn[], drawIndex: (upperBound: number) => number) {
  const sorted = units.filter(({ hp }) => hp > 0).sort((a, b) => b.speed - a.speed);
  for (let start = 0; start < sorted.length;) {
    let end = start + 1;
    while (sorted[end]?.speed === sorted[start]!.speed) end++;
    for (let index = end - 1; index > start; index--) {
      const swap = start + drawIndex(index - start + 1);
      [sorted[index], sorted[swap]] = [sorted[swap]!, sorted[index]!];
    }
    start = end;
  }
  return sorted.map(({ id }) => id);
}
