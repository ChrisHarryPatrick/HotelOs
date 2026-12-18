import { addDays, dayDiff } from '../staff/dates';

export type AreaState = 'as_needed' | 'done_week' | 'scheduled' | 'ok' | 'due' | 'overdue';

export interface AreaInput {
  timesPerWeek: number | null;
  doneThisWeek: number;
  lastCleanedOn: string | null;
  plannedAhead: number;
  missedOpen: number;
}

export interface AreaAssessment { state: AreaState; reason: string; mustBeToday: boolean; nextDueOn: string | null; remaining: number }

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export function assessArea(a: AreaInput, today: string): AreaAssessment {
  const n = a.timesPerWeek;
  if (!n || n < 1) return { state: 'as_needed', reason: 'Cleaned as needed', mustBeToday: false, nextDueOn: null, remaining: 0 };
  const dow = new Date(today + 'T00:00:00Z').getUTCDay();
  const daysLeft = 7 - dow;
  const remaining = Math.max(0, n - a.doneThisWeek);
  if (remaining === 0) return { state: 'done_week', reason: `Done ${n}× this week`, mustBeToday: false, nextDueOn: null, remaining };
  if (a.missedOpen > 0) return { state: 'overdue', reason: 'A planned cleaning was not finished', mustBeToday: true, nextDueOn: today, remaining };
  if (a.plannedAhead > 0) return { state: 'scheduled', reason: `${plural(a.plannedAhead, 'cleaning')} planned`, mustBeToday: false, nextDueOn: null, remaining };

  const spacing = Math.max(1, Math.floor(7 / n));
  const since = a.lastCleanedOn ? dayDiff(a.lastCleanedOn, today) : null;
  if (remaining > daysLeft) return { state: 'overdue', reason: `${plural(remaining, 'cleaning')} still owed this week and only ${plural(daysLeft, 'day')} left`, mustBeToday: true, nextDueOn: today, remaining };
  if (remaining === daysLeft) return { state: 'due', reason: `Needs to be done today to reach ${n}× this week`, mustBeToday: true, nextDueOn: today, remaining };
  if (since === null) return { state: 'due', reason: 'No cleaning on record yet', mustBeToday: false, nextDueOn: today, remaining };
  if (since >= spacing) return { state: 'due', reason: `Last cleaned ${since === 1 ? 'yesterday' : `${since} days ago`}; goal is ${n}× a week`, mustBeToday: false, nextDueOn: today, remaining };
  return { state: 'ok', reason: `Next due ${addDays(a.lastCleanedOn!, spacing)}`, mustBeToday: false, nextDueOn: addDays(a.lastCleanedOn!, spacing), remaining };
}

export interface DayRoom { date: string; spareMinutes: number | null; scheduledHousekeepers: number }
export interface DaySuggestion { date: string; spareMinutes: number | null; fits: boolean; reason: string }

// The best day to do an area: the quietest day in a short window (today only when it cannot wait). A day needs at least one
// housekeeper on shift. Days where the area's minutes fit in the spare time come first; among those, the most spare time wins and
// the earliest day breaks a tie. If nothing fits, the day with the most spare time is offered, and it says it is tight.
export function suggestDay(areaMinutes: number, mustBeToday: boolean, today: string, days: DayRoom[], windowDays = 3): DaySuggestion | null {
  const last = mustBeToday ? today : addDays(today, windowDays - 1);
  const pool = days.filter(d => d.date >= today && d.date <= last && d.scheduledHousekeepers > 0);
  if (!pool.length) return null;
  const fitting = pool.filter(d => d.spareMinutes !== null && d.spareMinutes >= areaMinutes);
  const better = (a: DayRoom, b: DayRoom) => ((b.spareMinutes ?? -1) - (a.spareMinutes ?? -1)) || a.date.localeCompare(b.date);
  if (fitting.length) {
    const best = [...fitting].sort(better)[0];
    const spare = Math.round(best.spareMinutes! / 60 * 10) / 10;
    return { date: best.date, spareMinutes: best.spareMinutes, fits: true, reason: best.date === today ? `Today has about ${spare} h of spare housekeeping time` : `Lighter day: about ${spare} h of spare housekeeping time` };
  }
  const unknown = pool.filter(d => d.spareMinutes === null);
  const best = [...pool.filter(d => d.spareMinutes !== null)].sort(better)[0] ?? unknown[0];
  return { date: best.date, spareMinutes: best.spareMinutes, fits: false, reason: best.spareMinutes === null ? 'No room forecast for that day yet' : 'Every day looks busy; this one has the most room' };
}
