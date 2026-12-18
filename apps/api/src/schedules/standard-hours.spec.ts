import { planStandardHours, ShiftRow } from './standard-hours';
import { zonedToUtc } from '../staff/dates';

const TZ = 'America/Chicago';
const rules = { startTime: '09:00', endTime: '17:30', lunchMinutes: 30 };
const row = (id: string, date: string, from: string, to: string, extra: Partial<ShiftRow> = {}): ShiftRow => ({
  id, employeeId: 'e1', date, shiftStart: zonedToUtc(date, from, TZ), shiftEnd: zonedToUtc(date, to, TZ), breakStart: null, breakEnd: null, status: 'SCHEDULED', ...extra,
});

describe('planStandardHours', () => {
  it('moves 8:00-4:00 shifts to 9:00-5:30 on the hotel clock', () => {
    const r = planStandardHours([row('a', '2026-12-16', '08:00', '16:00')], rules, TZ);
    expect(r.change).toHaveLength(1);
    expect(r.change[0].newStart.getTime()).toBe(zonedToUtc('2026-12-16', '09:00', TZ).getTime());
    expect(r.change[0].newEnd.getTime()).toBe(zonedToUtc('2026-12-16', '17:30', TZ).getTime());
  });
  it('leaves shifts that are already standard, and counts them', () => {
    const r = planStandardHours([row('a', '2026-12-16', '09:00', '17:30')], rules, TZ);
    expect(r).toMatchObject({ change: [], alreadyStandard: 1 });
  });
  it('leaves absent, cancelled and break-carrying shifts alone', () => {
    const r = planStandardHours([
      row('abs', '2026-12-16', '08:00', '16:00', { status: 'ABSENT' }),
      row('can', '2026-12-17', '08:00', '16:00', { status: 'CANCELLED' }),
      row('brk', '2026-12-18', '08:00', '16:00', { breakStart: zonedToUtc('2026-12-18', '12:00', TZ), breakEnd: zonedToUtc('2026-12-18', '12:30', TZ) }),
    ], rules, TZ);
    expect(r.change).toHaveLength(0);
    expect(r.skippedBreak).toBe(1);
  });
  it('keeps the standard time across a daylight saving change', () => {
    const r = planStandardHours([row('a', '2027-03-15', '08:00', '16:00')], rules, TZ);
    expect(r.change[0].newStart.toISOString()).toBe('2027-03-15T14:00:00.000Z');
  });
  it('handles an overnight standard shift', () => {
    const r = planStandardHours([row('a', '2026-12-16', '08:00', '16:00')], { startTime: '22:00', endTime: '06:00', lunchMinutes: 30 }, TZ);
    expect(r.change[0].newEnd.getTime() - r.change[0].newStart.getTime()).toBe(8 * 3600e3);
  });
});
