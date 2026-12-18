import { leaveOverlaps, validateLeave } from './leave-rules';

const today = '2026-12-15';
const ok = { reason: 'Doctor appointment' };

describe('validateLeave', () => {
  it('accepts one whole day, defaulting the end to the start', () => {
    expect(validateLeave({ startDate: '2026-12-20', ...ok }, today)).toEqual({ startDate: '2026-12-20', endDate: '2026-12-20', allDay: true, startTime: null, endTime: null, reason: 'Doctor appointment' });
  });
  it('accepts a range and a part day', () => {
    expect(validateLeave({ startDate: '2026-12-20', endDate: '2026-12-24', ...ok }, today).endDate).toBe('2026-12-24');
    expect(validateLeave({ startDate: '2026-12-20', allDay: false, startTime: '13:00', endTime: '15:30', ...ok }, today)).toMatchObject({ allDay: false, startTime: '13:00', endTime: '15:30' });
  });
  it('refuses the past, backwards ranges, and very long requests', () => {
    expect(() => validateLeave({ startDate: '2026-12-14', ...ok }, today)).toThrow(/today or later/);
    expect(validateLeave({ startDate: '2026-12-14', ...ok }, today, true).startDate).toBe('2026-12-14');
    expect(() => validateLeave({ startDate: '2026-12-20', endDate: '2026-12-19', ...ok }, today)).toThrow(/before the first/);
    expect(() => validateLeave({ startDate: '2026-12-20', endDate: '2027-03-01', ...ok }, today)).toThrow(/at most 60/);
    expect(() => validateLeave({ startDate: '2028-01-01', ...ok }, today)).toThrow(/year ahead/);
  });
  it('needs a real reason and real dates', () => {
    expect(() => validateLeave({ startDate: '2026-12-20', reason: ' x ' }, today)).toThrow(/reason/);
    expect(() => validateLeave({ startDate: '2026-02-30', ...ok }, today)).toThrow(/real date/);
    expect(() => validateLeave({ startDate: '12/20/2026', ...ok }, today)).toThrow();
  });
  it('checks part-day times', () => {
    const base = { startDate: '2026-12-20', allDay: false, ...ok };
    expect(() => validateLeave({ ...base }, today)).toThrow(/start and end time/);
    expect(() => validateLeave({ ...base, startTime: '15:00', endTime: '13:00' }, today)).toThrow(/after the start/);
    expect(() => validateLeave({ ...base, startTime: '25:00', endTime: '26:00' }, today)).toThrow(/start and end time/);
    expect(() => validateLeave({ ...base, endDate: '2026-12-21', startTime: '09:00', endTime: '10:00' }, today)).toThrow(/one day only/);
    expect(() => validateLeave({ startDate: '2026-12-20', startTime: '09:00', ...ok }, today)).toThrow(/Remove the times/);
  });
});

describe('leaveOverlaps', () => {
  const day = (d: string, extra = {}) => ({ startDate: d, endDate: d, allDay: true, startTime: null, endTime: null, ...extra });
  it('flags overlapping days', () => {
    expect(leaveOverlaps(day('2026-12-20'), { ...day('2026-12-20'), endDate: '2026-12-22' })).toBe(true);
    expect(leaveOverlaps(day('2026-12-20'), day('2026-12-21'))).toBe(false);
  });
  it('lets two part-day requests share a day when the hours differ', () => {
    const am = day('2026-12-20', { allDay: false, startTime: '08:00', endTime: '10:00' });
    const pm = day('2026-12-20', { allDay: false, startTime: '13:00', endTime: '15:00' });
    expect(leaveOverlaps(am, pm)).toBe(false);
    expect(leaveOverlaps(am, { ...pm, startTime: '09:00' })).toBe(true);
    expect(leaveOverlaps(am, day('2026-12-20'))).toBe(true);
  });
});
