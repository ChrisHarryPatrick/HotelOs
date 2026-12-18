import { blockedReason, cleanReason, daysLeft, resolvePeriod } from './out-of-order';

const today = '2026-12-16';
describe('resolvePeriod', () => {
  it('turns a number of days into the day it comes back', () => expect(resolvePeriod({ days: 3 }, today)).toEqual({ startDate: today, endDate: '2026-12-19', days: 3 }));
  it('turns a return date into a number of days', () => expect(resolvePeriod({ returnDate: '2026-12-20' }, today)).toEqual({ startDate: today, endDate: '2026-12-20', days: 4 }));
  it('needs exactly one of them', () => {
    expect(() => resolvePeriod({}, today)).toThrow();
    expect(() => resolvePeriod({ days: 2, returnDate: '2026-12-20' }, today)).toThrow();
  });
  it('rejects bad days', () => { for (const d of [0, -1, 1.5, 366, '3', NaN]) expect(() => resolvePeriod({ days: d }, today)).toThrow(); });
  it('rejects a return date that is today, in the past, not real, or too far away', () => {
    for (const r of [today, '2026-12-01', '2026-02-30', 'soon', '2028-01-01']) expect(() => resolvePeriod({ returnDate: r }, today)).toThrow();
  });
  it('crosses a month and a year', () => expect(resolvePeriod({ days: 20 }, '2026-12-16').endDate).toBe('2027-01-05'));
});
describe('cleanReason', () => {
  it('trims and collapses spaces', () => expect(cleanReason('  Water   leak \n in bathroom ')).toBe('Water leak in bathroom'));
  it('rejects empty, tiny, long and non-text', () => { for (const r of ['', '  ', 'ab', 'x'.repeat(301), 5, null, undefined]) expect(() => cleanReason(r)).toThrow(); });
});
describe('blockedReason', () => {
  it('lets vacant rooms go out of order', () => { for (const s of ['CLEAN_VACANT', 'DIRTY_VACANT', 'INSPECTED_READY', 'MAINTENANCE_REQUIRED', 'OUT_OF_SERVICE']) expect(blockedReason(s)).toBeNull(); });
  it('blocks rooms with guests or housekeepers in them', () => { for (const s of ['OCCUPIED_CLEAN', 'DO_NOT_DISTURB', 'CHECKOUT_PENDING', 'CLEANING_IN_PROGRESS', 'OUT_OF_ORDER']) expect(blockedReason(s)).toEqual(expect.any(String)); });
});
describe('daysLeft', () => { it('never goes negative', () => { expect(daysLeft('2026-12-19', today)).toBe(3); expect(daysLeft('2026-12-10', today)).toBe(0); }); });
