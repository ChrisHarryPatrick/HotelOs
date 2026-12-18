
export const PRIORITY_RANK: Record<string, number> = { URGENT: 0, HIGH: 1, NORMAL: 2, LOW: 3 };
const STATUS_RANK: Record<string, number> = { IN_PROGRESS: 0, PAUSED: 1, ASSIGNED: 2, PENDING: 3, FAILED_INSPECTION: 4 };

export const OPEN_STATUSES = ['PENDING', 'ASSIGNED', 'IN_PROGRESS', 'PAUSED', 'FAILED_INSPECTION'];

export interface MergeableTask {
  id: string;
  type: string;
  status: string;
  priority: string;
  roomId: string | null;
  areaId: string | null;
  assignedEmployeeId: string | null;
  description: string | null;
  estimatedMinutes: number | null;
  scheduledFor: Date | null;
  createdAt: Date;
}

export function duplicateKey(t: Pick<MergeableTask, 'type' | 'roomId' | 'areaId' | 'scheduledFor'>): string | null {
  const place = t.roomId ?? t.areaId;
  if (!place || !t.scheduledFor) return null;
  return `${t.type}|${t.roomId ? 'room' : 'area'}:${place}|${t.scheduledFor.toISOString().slice(0, 10)}`;
}

// Notes joined one per line, each only once (ignoring case and spacing).
export function mergeNotes(texts: (string | null | undefined)[]): string | null {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of texts) {
    const t = raw?.trim().replace(/[ \t]+/g, ' ');
    if (!t) continue;
    const k = t.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(t);
  }
  return out.length ? out.join('\n') : null;
}

export const higherPriority = (a: string, b: string) => ((PRIORITY_RANK[a] ?? 2) <= (PRIORITY_RANK[b] ?? 2) ? a : b);

export function pickKeeper<T extends MergeableTask>(group: T[]): T {
  return [...group].sort((a, b) =>
    (STATUS_RANK[a.status] ?? 9) - (STATUS_RANK[b.status] ?? 9) || a.createdAt.getTime() - b.createdAt.getTime(),
  )[0];
}

export interface MergePlan<T extends MergeableTask> {
  keeper: T;
  merged: T[];
  description: string | null;
  priority: string;
  assignedEmployeeId: string | null;
  estimatedMinutes: number | null;
}

export function planMerges<T extends MergeableTask>(tasks: T[]): MergePlan<T>[] {
  const groups = new Map<string, T[]>();
  for (const t of tasks) {
    if (!OPEN_STATUSES.includes(t.status)) continue;
    const k = duplicateKey(t);
    if (!k) continue;
    groups.set(k, [...(groups.get(k) ?? []), t]);
  }
  const plans: MergePlan<T>[] = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const keeper = pickKeeper(group);
    const merged = group.filter(t => t.id !== keeper.id);
    const ordered = [keeper, ...merged.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())];
    plans.push({
      keeper,
      merged,
      description: mergeNotes(ordered.map(t => t.description)),
      priority: ordered.map(t => t.priority).reduce(higherPriority),
      assignedEmployeeId: keeper.assignedEmployeeId ?? merged.find(t => t.assignedEmployeeId)?.assignedEmployeeId ?? null,
      estimatedMinutes: keeper.estimatedMinutes ?? merged.find(t => t.estimatedMinutes)?.estimatedMinutes ?? null,
    });
  }
  return plans;
}
