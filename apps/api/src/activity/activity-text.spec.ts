import { actionLabel, safeDetails, summarize } from './activity-text';

describe('activity text', () => {
  it('has a plain label for known actions and a tidy one for others', () => {
    expect(actionLabel('LEAVE_APPROVED')).toBe('Time off approved');
    expect(actionLabel('SOMETHING_NEW')).toBe('Something new');
  });
  it('hides anything that looks like a secret, at any depth', () => {
    expect(safeDetails({ a: 1, passwordHash: 'x', nested: { apiToken: 'y', ok: true }, list: [{ secret: 1 }] }))
      .toEqual({ a: 1, passwordHash: '[hidden]', nested: { apiToken: '[hidden]', ok: true }, list: [{ secret: '[hidden]' }] });
  });
  it('summarises leave and schedule events', () => {
    expect(summarize('LEAVE_DENIED', { employee: 'Hana Lopez', startDate: '2026-12-20', endDate: '2026-12-22', note: 'Too busy' })).toBe('Hana Lopez: 2026-12-20 to 2026-12-22. Reason: Too busy');
    expect(summarize('SCHEDULE_COPIED', { shiftsToAdd: 30, from: '2026-12-20', to: '2026-12-26', skippedBecauseOfLeave: 2 })).toMatch(/30 shifts added.*2 skipped for time off/);
  });
});
