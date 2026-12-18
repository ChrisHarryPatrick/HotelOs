import { assessDay, assessRequest, ImpactDayInput } from './leave-impact';

const base: ImpactDayInput = {
  date: '2026-12-21', weekday: 'Monday', scheduled: 3, employeeScheduled: true, lostMinutes: 420, capacityPerHousekeeper: 420,
  requiredMinutes: 600, guestListCovers: true, checkouts: 14, stayoverServices: 6, guestListMinutes: 610,
  lastSameWeekday: { date: '2026-12-14', minutes: 580 }, typicalMinutes: 560, othersPending: 0, avgMinutesPerRoom: 30,
};

describe('assessDay', () => {
  it('is covered when the others can do all the work, and says why', () => {
    const d = assessDay(base);
    expect(d.status).toBe('covered');
    expect(d.housekeepersAfter).toBe(2);
    expect(d.capacityHours).toBe(14);
    expect(d.basis).toBe('guest list');
    expect(d.notes.join(' ')).toMatch(/14 check-outs and 6 stayover services/);
    expect(d.notes.join(' ')).toMatch(/Last Monday/);
  });
  it('is short when the others cannot, and counts rooms at risk', () => {
    const d = assessDay({ ...base, requiredMinutes: 1000 });
    expect(d.status).toBe('short');
    expect(d.shortHours).toBeCloseTo(2.7, 1);
    expect(d.roomsAtRisk).toBe(Math.ceil(160 / 30));
  });
  it('is tight at 90% use or more', () => expect(assessDay({ ...base, requiredMinutes: 780 }).status).toBe('tight'));
  it('has no effect when they are not scheduled', () => {
    const d = assessDay({ ...base, employeeScheduled: false, requiredMinutes: 5000 });
    expect(d.status).toBe('no_effect');
    expect(d.roomsAtRisk).toBe(0);
  });
  it('is unverified, not fine, with nothing to check against', () => {
    const d = assessDay({ ...base, requiredMinutes: null, guestListCovers: false, checkouts: null, lastSameWeekday: null, typicalMinutes: null });
    expect(d.status).toBe('unverified');
    expect(d.basis).toBe('none');
  });
  it('only counts the hours lost for part-day time off', () => {
    const d = assessDay({ ...base, lostMinutes: 120, requiredMinutes: 900 });
    expect(d.capacityHours).toBe(19);
    expect(d.housekeepersAfter).toBe(3);
    expect(d.status).toBe('covered');
  });
  it('flags a day that other waiting requests would push short', () => {
    const d = assessDay({ ...base, othersPending: 1, requiredMinutes: 500 });
    expect(d.status).toBe('covered');
    expect(d.alsoShortIfOthersApproved).toBe(true);
  });
  it('says when it is going on past weeks only', () => {
    const d = assessDay({ ...base, guestListCovers: false, checkouts: null, stayoverServices: null, guestListMinutes: null });
    expect(d.basis).toBe('past weeks only');
    expect(d.notes[0]).toMatch(/does not reach this day/);
  });
  it('says so when only the guests already in-house are known', () => {
    const d = assessDay({ ...base, guestListCovers: false });
    expect(d.basis).toBe('in-house guests plus an estimate');
    expect(d.notes[0]).toMatch(/already in-house: 14 check-outs/);
    expect(d.notes[0]).toMatch(/not booked yet are estimated/);
  });
});

describe('assessRequest', () => {
  const day = (o: Partial<ImpactDayInput> = {}) => assessDay({ ...base, ...o });
  it('is safe only when every affected day is covered from the guest list', () => expect(assessRequest([day(), day({ date: '2026-12-22' })]).verdict).toBe('safe'));
  it('is a risk when any day is short', () => {
    const r = assessRequest([day(), day({ requiredMinutes: 1000, date: '2026-12-22', weekday: 'Tuesday' })]);
    expect(r.verdict).toBe('risk');
    expect(r.summary).toMatch(/Tue 12-22/);
  });
  it('is only a caution when it relies on history or has no data', () => {
    expect(assessRequest([day({ guestListCovers: false })]).verdict).toBe('caution');
    expect(assessRequest([day({ requiredMinutes: null })]).verdict).toBe('caution');
  });
  it('has no effect when they are not working any of the days', () => expect(assessRequest([day({ employeeScheduled: false })]).verdict).toBe('no_effect'));
});
