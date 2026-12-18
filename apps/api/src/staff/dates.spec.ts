import { addDays, parseDay, roomNumberValue, todayIn, weekOf } from './dates';

describe('staff date helpers', () => {
  it('uses the hotel time zone for "today"', () => {
    const lateNightUtc = new Date('2026-12-16T03:30:00Z'); // still Dec 15 evening in Chicago
    expect(todayIn('America/Chicago', lateNightUtc)).toBe('2026-12-15');
    expect(todayIn('UTC', lateNightUtc)).toBe('2026-12-16');
  });

  it('weeks run Sunday to Saturday', () => {
    expect(weekOf('2026-12-15')).toEqual({ start: '2026-12-13', end: '2026-12-19' });
    expect(weekOf('2026-12-13')).toEqual({ start: '2026-12-13', end: '2026-12-19' });
    expect(weekOf('2026-12-19')).toEqual({ start: '2026-12-13', end: '2026-12-19' });
  });

  it('adds days across month ends', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
  });

  it('rejects dates that are not real', () => {
    expect(() => parseDay('2026-02-30')).toThrow();
    expect(() => parseDay('15/12/2026')).toThrow();
    expect(parseDay('2026-12-15').toISOString()).toBe('2026-12-15T00:00:00.000Z');
  });

  it('orders room numbers by their digits', () => {
    expect(['210', '102', '119'].sort((a, b) => roomNumberValue(a) - roomNumberValue(b))).toEqual(['102', '119', '210']);
  });
});
