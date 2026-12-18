import type { OutboxItem } from './outbox';

// Shows what the person has done but the server has not heard yet, so the screen matches what they did.
const waiting = (items: OutboxItem[], target: 'task' | 'job') => items.filter(i => !i.error && i.effect.target === target);

function applyTask(t: any, item: OutboxItem): any | null {
  const at = new Date(item.createdAt).toISOString();
  switch (item.effect.kind) {
    case 'start': return t.status === 'ASSIGNED' ? { ...t, status: 'IN_PROGRESS', startedAt: at, waiting: true } : t;
    case 'complete': return ['ASSIGNED', 'IN_PROGRESS'].includes(t.status) ? { ...t, status: 'COMPLETED', completedAt: at, waiting: true } : t;
    case 'stop': return t.status === 'IN_PROGRESS' ? { ...t, status: 'ASSIGNED', history: [], waiting: true } : t;
    case 'skip': return t.status === 'ASSIGNED' ? null : t;
    default: return t;
  }
}

export function applyToDay(day: any, items: OutboxItem[]) {
  const todo = waiting(items, 'task');
  if (!day || !todo.length) return day;
  const apply = (list: any[]) => list.flatMap(t => {
    const out = todo.filter(i => i.effect.id === t.id).reduce<any>((acc, i) => (acc ? applyTask(acc, i) : null), t);
    return out ? [out] : [];
  });
  const tasks = apply(day.tasks);
  const open = tasks.filter(t => t.status !== 'COMPLETED');
  return {
    ...day, tasks, carriedOver: apply(day.carriedOver),
    summary: { ...day.summary, total: tasks.length, done: tasks.length - open.length, remainingMinutes: open.reduce((s, t) => s + (t.estimatedMinutes ?? 0), 0) },
  };
}

export function applyToJob(job: any, items: OutboxItem[]) {
  if (!job) return job;
  return waiting(items, 'job').filter(i => i.effect.id === job.id).reduce((j, i) => {
    switch (i.effect.kind) {
      case 'start': return j.status === 'ASSIGNED' ? { ...j, status: 'IN_PROGRESS', waiting: true } : j;
      case 'resolve': return ['ASSIGNED', 'IN_PROGRESS'].includes(j.status) ? { ...j, status: 'RESOLVED', resolutionNotes: i.effect.notes, waiting: true } : j;
      case 'escalate': return ['ASSIGNED', 'IN_PROGRESS'].includes(j.status) ? { ...j, status: 'ESCALATED', waiting: true } : j;
      default: return j;
    }
  }, job);
}

export function applyToJobs(list: any[] | undefined, items: OutboxItem[], done: boolean) {
  if (!list) return list;
  const out = list.map(j => applyToJob(j, items));
  return done ? out : out.filter(j => !['RESOLVED', 'ESCALATED'].includes(j.status));
}
