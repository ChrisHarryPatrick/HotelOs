import { planScheduleCopy, targetDates } from './schedule-copy';
import { localParts, zonedToUtc } from '../staff/dates';

const TZ = 'America/Chicago';
describe('zonedToUtc / localParts', () => {
  it('turns hotel clock time into the right moment, winter and summer', () => {
    expect(zonedToUtc('2026-12-15', '08:00', TZ).toISOString()).toBe('2026-12-15T14:00:00.000Z');
    expect(zonedToUtc('2027-03-16', '08:00', TZ).toISOString()).toBe('2027-03-16T13:00:00.000Z');
  });
  it('round-trips', () => expect(localParts(zonedToUtc('2027-03-16', '16:30', TZ), TZ)).toEqual({ date: '2027-03-16', time: '16:30' }));
});

describe('targetDates', () => {
  it('next week is the seven days after the source week', () => {
    const d = targetDates('2026-12-15', 'NEXT_WEEK', {}, '2026-12-15');
    expect(d[0]).toBe('2026-12-20');
    expect(d).toHaveLength(7);
    expect(d[6]).toBe('2026-12-26');
  });
  it('several weeks, capped at eight', () => {
    expect(targetDates('2026-12-15', 'WEEKS', { weeks: 3 }, '2026-12-15')).toHaveLength(21);
    expect(targetDates('2026-12-15', 'WEEKS', { weeks: 40 }, '2026-12-15')).toHaveLength(56);
  });
  it('the rest of the month stops on the last day of that month', () => {
    const d = targetDates('2026-12-15', 'MONTH', {}, '2026-12-15');
    expect(d[0]).toBe('2026-12-20');
    expect(d[d.length - 1]).toBe('2026-12-31');
  });
  it('a named later month covers all of it', () => {
    const d = targetDates('2026-12-15', 'MONTH', { month: '2027-01' }, '2026-12-15');
    expect(d[0]).toBe('2027-01-01');
    expect(d[d.length - 1]).toBe('2027-01-31');
    expect(d).toHaveLength(31);
  });
  it('never goes into the past', () => {
    expect(targetDates('2026-12-01', 'NEXT_WEEK', {}, '2026-12-15')).toEqual([]);
    expect(targetDates('2026-12-01', 'WEEKS', { weeks: 4 }, '2026-12-15')[0]).toBe('2026-12-15');
  });
});

describe('planScheduleCopy', () => {
  const shift = (employeeId: string, date: string, start = '08:00', end = '16:00') => ({
    employeeId, date, shiftStart: zonedToUtc(date, start, TZ), shiftEnd: zonedToUtc(date, end, TZ), breakStart: null, breakEnd: null, notes: null as string | null,
  });
  const base = { sourceWeekStart: '2026-12-13', timeZone: TZ, existing: new Set<string>(), onLeave: new Set<string>(), overwrite: false };

  it('repeats a Monday shift on the next Monday at the same clock time', () => {
    const r = planScheduleCopy({ ...base, source: [shift('e1', '2026-12-14')], targets: ['2026-12-20', '2026-12-21'] });
    expect(r.create).toHaveLength(1);
    expect(r.create[0].date).toBe('2026-12-21');
    expect(r.create[0].shiftStart.toISOString()).toBe('2026-12-21T14:00:00.000Z');
  });
  it('keeps 8:00 AM at 8:00 AM when daylight saving starts in between', () => {
    const r = planScheduleCopy({ ...base, source: [shift('e1', '2026-12-14')], targets: ['2027-03-15'] });
    expect(r.create[0].shiftStart.toISOString()).toBe('2027-03-15T13:00:00.000Z');
  });
  it('skips days off for approved leave and days already scheduled, and says how many', () => {
    const r = planScheduleCopy({
      ...base, source: [shift('e1', '2026-12-14'), shift('e2', '2026-12-14')], targets: ['2026-12-21'],
      onLeave: new Set(['e1|2026-12-21']), existing: new Set(['e2|2026-12-21']),
    });
    expect(r).toMatchObject({ skippedLeave: 1, skippedExisting: 1 });
    expect(r.create).toHaveLength(0);
  });
  it('replaces existing shifts only when asked', () => {
    const r = planScheduleCopy({ ...base, overwrite: true, source: [shift('e2', '2026-12-14')], targets: ['2026-12-21'], existing: new Set(['e2|2026-12-21']) });
    expect(r.replace).toHaveLength(1);
    expect(r.create).toHaveLength(0);
  });
  it('keeps a shift that ends after midnight ending the next day', () => {
    const night = { ...shift('e1', '2026-12-14'), shiftStart: zonedToUtc('2026-12-14', '22:00', TZ), shiftEnd: zonedToUtc('2026-12-15', '06:00', TZ) };
    const r = planScheduleCopy({ ...base, source: [night], targets: ['2026-12-21'] });
    expect(localParts(r.create[0].shiftEnd, TZ)).toEqual({ date: '2026-12-22', time: '06:00' });
  });
  it('carries the laundry marker along', () => {
    const r = planScheduleCopy({ ...base, source: [{ ...shift('e1', '2026-12-14'), notes: 'LAUNDRY' }], targets: ['2026-12-21'] });
    expect(r.create[0].notes).toBe('LAUNDRY');
  });
});
