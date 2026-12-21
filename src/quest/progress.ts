export type Objective =
  | { kind: 'defeat'; enemyId: string; quantity: number }
  | { kind: 'collect'; itemId: string; quantity: number }
  | { kind: 'visit'; locationId: string }
  | { kind: 'talk'; npcId: string };

export interface QuestProgress {
  status: 'active' | 'completed';
  defeats: number;
  matched: boolean;
}

export type QuestEvent =
  | { kind: 'defeat'; enemyId: string }
  | { kind: 'visit'; locationId: string }
  | { kind: 'talk'; npcId: string };

export function beginQuest(previous?: QuestProgress): QuestProgress {
  if (previous) throw new Error('受注済みのクエストです。');
  return { status: 'active', defeats: 0, matched: false };
}

export function recordQuestEvent(progress: QuestProgress, objective: Objective, event: QuestEvent): QuestProgress {
  if (progress.status !== 'active') return progress;
  if (objective.kind === 'defeat' && event.kind === 'defeat' && objective.enemyId === event.enemyId) {
    return { ...progress, defeats: Math.min(objective.quantity, progress.defeats + 1) };
  }
  if ((objective.kind === 'visit' && event.kind === 'visit' && objective.locationId === event.locationId)
    || (objective.kind === 'talk' && event.kind === 'talk' && objective.npcId === event.npcId)) {
    return { ...progress, matched: true };
  }
  return progress;
}

export function canCompleteQuest(progress: QuestProgress, objective: Objective, stock: Readonly<Record<string, number>>) {
  if (progress.status !== 'active') return false;
  if (objective.kind === 'collect') return (stock[objective.itemId] ?? 0) >= objective.quantity;
  if (objective.kind === 'defeat') return progress.defeats >= objective.quantity;
  return progress.matched;
}

export function reportQuest(progress: QuestProgress, objective: Objective, stock: Readonly<Record<string, number>>): QuestProgress {
  if (!canCompleteQuest(progress, objective, stock)) throw new Error('報告できるクエストがありません。');
  return { ...progress, status: 'completed' };
}
