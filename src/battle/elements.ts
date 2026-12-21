export const elements = ['none', 'water', 'fire', 'ice', 'lightning', 'light', 'dark'] as const;
export type Element = typeof elements[number];

const advantage: Partial<Record<Element, Element>> = {
  water: 'fire',
  fire: 'ice',
  ice: 'lightning',
  lightning: 'water',
  light: 'dark',
  dark: 'light',
};

export function elementMultiplier(attack: Element, defense: Element): 0.5 | 1 | 1.5 {
  if (advantage[attack] === defense) return 1.5;
  if (advantage[defense] === attack) return 0.5;
  return 1;
}
