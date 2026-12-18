// What needs a manager's attention, how long it may wait, and when it counts as overdue.
// Everything here is derived from the live records (a time-off request that is still waiting, a maintenance report that is still
// unassigned or awaiting approval), so an item disappears the moment someone deals with it and nothing can get stuck.
export type NotificationKind = 'leave' | 'maint-open' | 'maint-approval';

export interface RawItem {
  kind: NotificationKind;
  id: string;
  title: string;
  detail: string;
  at: Date;
  priority?: string | null;
  // For time off: the first day of the request, so one starting soon is chased sooner
  startsOn?: string | null;
}

export interface NotificationItem {
  key: string;
  kind: NotificationKind;
  section: 'time-off' | 'maintenance';
  title: string;
  detail: string;
  at: string;
  ageMinutes: number;
  priority: string | null;
  link: string;
  seen: boolean;
  overdue: boolean;
  overdueReason: string | null;
}

const H = 60;
export function overdueAfterMinutes(item: Pick<RawItem, 'kind' | 'priority' | 'startsOn'>, today: string): number {
  if (item.kind === 'leave') {
    const soon = item.startsOn && item.startsOn <= addDays(today, 2);
    return soon ? 4 * H : 24 * H; // time off starting within two days is chased after 4 hours, otherwise after a day
  }
  if (item.kind === 'maint-approval') return 24 * H;
  switch (item.priority) {
    case 'URGENT': return 1 * H;
    case 'HIGH': return 4 * H;
    case 'LOW': return 48 * H;
    default: return 24 * H;
  }
}

function addDays(day: string, n: number) { return new Date(Date.parse(day + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10); }

export const keyOf = (kind: NotificationKind, id: string) => `${kind}:${id}`;
export const KEY_RE = /^(leave|maint-open|maint-approval):[A-Za-z0-9_-]{1,40}$/;

const waited = (min: number) => (min < 60 ? `${min} min` : min < 48 * 60 ? `${Math.round(min / 60)} h` : `${Math.round(min / 1440)} days`);

export function buildItems(raw: RawItem[], seen: Set<string>, now: Date, today: string): NotificationItem[] {
  return raw.map(r => {
    const ageMinutes = Math.max(0, Math.floor((now.getTime() - r.at.getTime()) / 60_000));
    const limit = overdueAfterMinutes(r, today);
    const overdue = ageMinutes >= limit;
    const key = keyOf(r.kind, r.id);
    return {
      key, kind: r.kind, section: r.kind === 'leave' ? 'time-off' as const : 'maintenance' as const,
      title: r.title, detail: r.detail, at: r.at.toISOString(), ageMinutes, priority: r.priority ?? null,
      link: r.kind === 'leave' ? '/time-off' : '/maintenance', seen: seen.has(key), overdue,
      overdueReason: overdue ? `Waiting ${waited(ageMinutes)} with no answer${r.kind === 'leave' && r.startsOn && r.startsOn <= addDays(today, 2) ? ' and the time off starts soon' : ''}` : null,
    };
  }).sort((a, b) => Number(b.overdue) - Number(a.overdue) || b.at.localeCompare(a.at));
}

export function summarize(items: NotificationItem[]) {
  const by = (section: NotificationItem['section']) => {
    const xs = items.filter(i => i.section === section);
    return { total: xs.length, unseen: xs.filter(i => !i.seen).length, overdue: xs.filter(i => i.overdue).length };
  };
  return { timeOff: by('time-off'), maintenance: by('maintenance') };
}
