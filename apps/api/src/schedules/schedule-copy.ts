import { addDays, dayDiff, localParts, weekOf, zonedToUtc } from '../staff/dates';

export interface SourceShift {
  employeeId: string;
  date: string;
  shiftStart: Date;
  shiftEnd: Date;
  breakStart: Date | null;
  breakEnd: Date | null;
  notes: string | null;
}

export interface ShiftToWrite {
  employeeId: string;
  date: string;
  shiftStart: Date;
  shiftEnd: Date;
  breakStart: Date | null;
  breakEnd: Date | null;
  notes: string | null;
}

export type CopyMode = 'NEXT_WEEK' | 'WEEKS' | 'MONTH';

// The dates a copy will fill. The source week itself is never a target; days before `today` are never touched.
export function targetDates(sourceAnyDay: string, mode: CopyMode, opts: { weeks?: number; month?: string }, today: string): string[] {
  const { start, end } = weekOf(sourceAnyDay);
  let from = addDays(end, 1);
  let to: string;
  if (mode === 'NEXT_WEEK') to = addDays(end, 7);
  else if (mode === 'WEEKS') to = addDays(end, 7 * Math.max(1, Math.min(8, opts.weeks ?? 1)));
  else {
    const month = opts.month ?? end.slice(0, 7);
    const [y, m] = month.split('-').map(Number);
    const monthStart = `${month}-01`;
    to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    if (from < monthStart) from = monthStart;
    if (to <= end) return [];
  }
  if (from < today) from = today;
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out.filter(d => d > start);
}

export function planScheduleCopy(args: {
  source: SourceShift[];
  sourceWeekStart: string;
  targets: string[];
  timeZone: string;
  existing: Set<string>;
  onLeave: Set<string>;
  overwrite: boolean;
}) {
  const create: ShiftToWrite[] = [];
  const replace: ShiftToWrite[] = [];
  let skippedLeave = 0;
  let skippedExisting = 0;
  const tz = args.timeZone;

  const bySlot = new Map<number, SourceShift[]>();
  for (const s of args.source) bySlot.set(dayDiff(args.sourceWeekStart, s.date), [...(bySlot.get(dayDiff(args.sourceWeekStart, s.date)) ?? []), s]);

  for (const date of args.targets) {
    const slot = ((dayDiff(args.sourceWeekStart, date) % 7) + 7) % 7;
    for (const s of bySlot.get(slot) ?? []) {
      const key = `${s.employeeId}|${date}`;
      if (args.onLeave.has(key)) { skippedLeave++; continue; }
      const exists = args.existing.has(key);
      if (exists && !args.overwrite) { skippedExisting++; continue; }
      const move = (at: Date | null): Date | null => {
        if (!at) return null;
        const p = localParts(at, tz);
        return zonedToUtc(addDays(date, dayDiff(s.date, p.date)), p.time, tz);
      };
      const row: ShiftToWrite = { employeeId: s.employeeId, date, shiftStart: move(s.shiftStart)!, shiftEnd: move(s.shiftEnd)!, breakStart: move(s.breakStart), breakEnd: move(s.breakEnd), notes: s.notes };
      (exists ? replace : create).push(row);
    }
  }
  return { create, replace, skippedLeave, skippedExisting };
}
