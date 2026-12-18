import { ShiftRules } from './shift-rules';
import { addDays, zonedToUtc } from '../staff/dates';

export interface ShiftRow { id: string; employeeId: string; date: string; shiftStart: Date; shiftEnd: Date; breakStart: Date | null; breakEnd: Date | null; status: string }
export interface StandardChange { id: string; employeeId: string; date: string; oldStart: Date; oldEnd: Date; newStart: Date; newEnd: Date }

// Which shifts would move to the hotel's standard hours. Only shifts that are still SCHEDULED are considered, shifts that
// already run exactly the standard hours are left out, and a shift with a recorded break is left alone (a break set by hand
// should not be silently invalidated). Times are rebuilt on the hotel's own clock, so daylight saving cannot shift them.
export function planStandardHours(shifts: ShiftRow[], rules: ShiftRules, timeZone: string): { change: StandardChange[]; alreadyStandard: number; skippedBreak: number } {
  const change: StandardChange[] = [];
  let alreadyStandard = 0, skippedBreak = 0;
  for (const s of shifts) {
    if (s.status !== 'SCHEDULED') continue;
    const newStart = zonedToUtc(s.date, rules.startTime, timeZone);
    let newEnd = zonedToUtc(s.date, rules.endTime, timeZone);
    if (newEnd.getTime() <= newStart.getTime()) newEnd = zonedToUtc(addDays(s.date, 1), rules.endTime, timeZone);
    if (s.shiftStart.getTime() === newStart.getTime() && s.shiftEnd.getTime() === newEnd.getTime()) { alreadyStandard++; continue; }
    if (s.breakStart || s.breakEnd) { skippedBreak++; continue; }
    change.push({ id: s.id, employeeId: s.employeeId, date: s.date, oldStart: s.shiftStart, oldEnd: s.shiftEnd, newStart, newEnd });
  }
  return { change, alreadyStandard, skippedBreak };
}
