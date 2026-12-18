import { LUNCH_APPLIES_OVER_MINUTES } from './shift-rules';

export const WEEKLY_LIMIT_MINUTES = 40 * 60;
export const NEAR_LIMIT_MINUTES = 36 * 60;

export interface ShiftInput { id: string; employeeId: string; date: string; shiftStart: Date; shiftEnd: Date; breakStart?: Date | null; breakEnd?: Date | null }

export interface ShiftOvertime {
  scheduleId: string;
  workedMinutes: number;
  overtimeMinutes: number;
  reason: 'long-shift' | 'weekly' | null;
}

export interface EmployeeWeek {
  employeeId: string;
  workedMinutes: number;
  overtimeMinutes: number;
  weeklyOvertimeMinutes: number;
  longShifts: number;
  level: 'ok' | 'near' | 'overtime';
}

// Paid minutes for a shift: its length less the unpaid lunch. A lunch recorded on the shift is used as recorded;
// otherwise the hotel's standard lunch comes off any shift longer than five hours.
export function workedMinutes(s: Pick<ShiftInput, 'shiftStart' | 'shiftEnd' | 'breakStart' | 'breakEnd'>, defaultLunchMinutes = 0): number {
  const total = Math.round((s.shiftEnd.getTime() - s.shiftStart.getTime()) / 60_000);
  const brk = s.breakStart && s.breakEnd
    ? Math.max(0, Math.round((s.breakEnd.getTime() - s.breakStart.getTime()) / 60_000))
    : total > LUNCH_APPLIES_OVER_MINUTES ? defaultLunchMinutes : 0;
  return Math.max(0, total - brk);
}

export function assessWeek(shifts: ShiftInput[], standardShiftMinutes: number, defaultLunchMinutes = 0): { shifts: Record<string, ShiftOvertime>; employees: Record<string, EmployeeWeek> } {
  const outShifts: Record<string, ShiftOvertime> = {};
  const byEmp = new Map<string, ShiftInput[]>();
  for (const s of shifts) byEmp.set(s.employeeId, [...(byEmp.get(s.employeeId) ?? []), s]);
  const employees: Record<string, EmployeeWeek> = {};

  for (const [employeeId, list] of byEmp) {
    list.sort((a, b) => a.date.localeCompare(b.date) || a.shiftStart.getTime() - b.shiftStart.getTime());
    let running = 0;
    let longShifts = 0;
    let otTotal = 0;
    for (const s of list) {
      const worked = workedMinutes(s, defaultLunchMinutes);
      const excess = Math.max(0, worked - standardShiftMinutes);
      const accrual = Math.max(0, running + worked - Math.max(running, WEEKLY_LIMIT_MINUTES));
      const overtime = Math.max(excess, accrual);
      if (excess > 0) longShifts++;
      outShifts[s.id] = { scheduleId: s.id, workedMinutes: worked, overtimeMinutes: overtime, reason: overtime === 0 ? null : accrual >= excess ? 'weekly' : 'long-shift' };
      running += worked;
      otTotal += overtime;
    }
    const weekly = Math.max(0, running - WEEKLY_LIMIT_MINUTES);
    employees[employeeId] = {
      employeeId, workedMinutes: running, overtimeMinutes: Math.max(weekly, otTotal), weeklyOvertimeMinutes: weekly, longShifts,
      level: weekly > 0 || longShifts > 0 ? 'overtime' : running >= NEAR_LIMIT_MINUTES ? 'near' : 'ok',
    };
  }
  return { shifts: outShifts, employees };
}
