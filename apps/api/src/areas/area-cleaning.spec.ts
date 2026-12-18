import { assessArea, suggestDay } from './area-cleaning';

const base = { timesPerWeek: 3, doneThisWeek: 0, lastCleanedOn: '2026-12-14', plannedAhead: 0, missedOpen: 0 };

describe('assessArea', () => {
  it('has nothing to say about an area cleaned as needed', () => expect(assessArea({ ...base, timesPerWeek: null }, '2026-12-15').state).toBe('as_needed'));
  it('is finished for the week once the target is met', () => expect(assessArea({ ...base, doneThisWeek: 3 }, '2026-12-15').state).toBe('done_week'));
  it('is due when the gap since the last cleaning has reached the spacing (3 times a week is every 2 days)', () => {
    expect(assessArea({ ...base, lastCleanedOn: '2026-12-14' }, '2026-12-15').state).toBe('ok');
    expect(assessArea({ ...base, lastCleanedOn: '2026-12-13' }, '2026-12-15').state).toBe('due');
  });
  it('is due when it has never been cleaned', () => expect(assessArea({ ...base, lastCleanedOn: null }, '2026-12-15')).toMatchObject({ state: 'due', reason: 'No cleaning on record yet' }));
  it('does not nag when a cleaning is already planned', () => expect(assessArea({ ...base, lastCleanedOn: '2026-12-01', plannedAhead: 1 }, '2026-12-15').state).toBe('scheduled'));
  it('is overdue when a planned cleaning was never finished', () => expect(assessArea({ ...base, missedOpen: 1 }, '2026-12-15')).toMatchObject({ state: 'overdue', mustBeToday: true }));
  it('must happen today when the days left equal the cleanings owed', () => {
    expect(assessArea({ ...base, doneThisWeek: 2, lastCleanedOn: '2026-12-18' }, '2026-12-19')).toMatchObject({ state: 'due', mustBeToday: true });
  });
  it('is overdue when more is owed than there are days left', () => {
    expect(assessArea({ ...base, doneThisWeek: 0, lastCleanedOn: '2026-12-18' }, '2026-12-19')).toMatchObject({ state: 'overdue', mustBeToday: true });
  });
  it('once a day means due every day', () => {
    const a = { ...base, timesPerWeek: 7, doneThisWeek: 3 };
    expect(assessArea({ ...a, lastCleanedOn: '2026-12-14' }, '2026-12-15').state).toBe('due');
    expect(assessArea({ ...a, lastCleanedOn: '2026-12-15' }, '2026-12-15').state).toBe('ok');
  });
  it('once a week means every seven days', () => {
    const a = { ...base, timesPerWeek: 1 };
    expect(assessArea({ ...a, lastCleanedOn: '2026-12-10' }, '2026-12-15').state).toBe('ok');
    expect(assessArea({ ...a, lastCleanedOn: '2026-12-08' }, '2026-12-15').state).toBe('due');
  });
});

describe('suggestDay', () => {
  const days = [
    { date: '2026-12-15', spareMinutes: 40, scheduledHousekeepers: 3 },
    { date: '2026-12-16', spareMinutes: 200, scheduledHousekeepers: 3 },
    { date: '2026-12-17', spareMinutes: 120, scheduledHousekeepers: 2 },
    { date: '2026-12-18', spareMinutes: 500, scheduledHousekeepers: 4 },
  ];
  it('picks the quietest day inside the window, not just the first', () => expect(suggestDay(30, false, '2026-12-15', days)).toMatchObject({ date: '2026-12-16', fits: true }));
  it('uses today only when the cleaning cannot wait', () => expect(suggestDay(30, true, '2026-12-15', days)?.date).toBe('2026-12-15'));
  it('skips days nobody is working', () => expect(suggestDay(30, false, '2026-12-15', days.map(d => d.date === '2026-12-16' ? { ...d, scheduledHousekeepers: 0 } : d))?.date).toBe('2026-12-17'));
  it('offers the roomiest day and says it is tight when nothing fits', () => expect(suggestDay(300, false, '2026-12-15', days)).toMatchObject({ date: '2026-12-16', fits: false }));
  it('has no suggestion when nobody is scheduled', () => expect(suggestDay(30, false, '2026-12-15', days.map(d => ({ ...d, scheduledHousekeepers: 0 })))).toBeNull());
  it('breaks a tie with the earlier day', () => expect(suggestDay(30, false, '2026-12-15', [{ date: '2026-12-16', spareMinutes: 100, scheduledHousekeepers: 1 }, { date: '2026-12-17', spareMinutes: 100, scheduledHousekeepers: 1 }])?.date).toBe('2026-12-16'));
});
