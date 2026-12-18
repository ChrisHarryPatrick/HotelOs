import { ModelChoice } from './demand-model';
import { HistoryStats, buildOutlook, forecastWeight, headline, trendFactor } from './staffing-outlook';

const CAP = 420;
const hist = (over: Partial<HistoryStats> = {}): HistoryStats => ({
  byWeekday: { 6: { avgMinutes: 1500, samples: 5 }, 2: { avgMinutes: 600, samples: 5 } },
  recentAvgMinutes: 900, previousAvgMinutes: 900, recentDays: 20, previousDays: 20, ...over,
});
const day = (o: Partial<Parameters<typeof buildOutlook>[0][0]> = {}) => ({
  date: '2026-12-19', daysAhead: 1, forecastMinutes: 1500, scheduled: 3, scheduledIfLeaveApproved: 3, pendingLeaveNames: [], availableNames: ['Ana', 'Ben'], ...o,
});

describe('trendFactor', () => {
  it('is 1 without enough history', () => expect(trendFactor(hist({ recentDays: 3 }))).toBe(1));
  it('follows recent growth but is capped', () => {
    expect(trendFactor(hist({ recentAvgMinutes: 990 }))).toBeCloseTo(1.1);
    expect(trendFactor(hist({ recentAvgMinutes: 3000 }))).toBe(1.25);
    expect(trendFactor(hist({ recentAvgMinutes: 100 }))).toBe(0.8);
  });
});

describe('forecastWeight', () => it('trusts reservations most for the next few days', () => {
  expect([forecastWeight(0), forecastWeight(2), forecastWeight(4), forecastWeight(10)]).toEqual([1, 1, 0.75, 0.5]);
}));

describe('buildOutlook', () => {
  it('never plans below what the guest list requires, even when past weeks were quieter', () => {
    // Saturday history is 1500 min, the guest list says 2200: a blend (e.g. 0.75*2200+0.25*1500=2025) could never be lower than 2200
    const [d] = buildOutlook([day({ daysAhead: 4, forecastMinutes: 2200, scheduled: 5 })], hist(), CAP);
    expect(d.expectedMinutes).toBeGreaterThanOrEqual(2200);
    const [q] = buildOutlook([day({ daysAhead: 4, forecastMinutes: 1500, scheduled: 3 })], hist({ byWeekday: { 6: { avgMinutes: 300, samples: 5 } } }), CAP);
    expect(q.expectedMinutes).toBe(1500);
  });
  it('says a day is short when scheduled housekeepers cannot cover the expected work', () => {
    const [d] = buildOutlook([day({ forecastMinutes: 1500, scheduled: 3 })], hist(), CAP);
    expect(d).toMatchObject({ weekday: 'Saturday', needed: 4, gap: 1, status: 'short', basis: 'reservations' });
    expect(d.availableToAdd).toEqual(['Ana', 'Ben']);
    expect(d.reasons.join(' ')).toMatch(/add 1/);
  });
  it('flags a nearly full day as tight, and a very overstaffed one as over', () => {
    expect(buildOutlook([day({ forecastMinutes: 1200, scheduled: 3 })], hist(), CAP)[0].status).toBe('tight');
    expect(buildOutlook([day({ date: '2026-12-15', forecastMinutes: 400, scheduled: 4 })], hist(), CAP)[0].status).toBe('over');
    expect(buildOutlook([day({ forecastMinutes: 900, scheduled: 4 })], hist(), CAP)[0].status).toBe('ok');
  });
  it('blends in history for days further out', () => {
    const [d] = buildOutlook([day({ daysAhead: 9, forecastMinutes: 700 })], hist(), CAP);
    expect(d.basis).toBe('blend');
    expect(d.expectedMinutes).toBe(1100);
  });
  it('uses history alone when reservations do not reach the day', () => {
    const [d] = buildOutlook([day({ forecastMinutes: null, daysAhead: 12 })], hist({ recentAvgMinutes: 990 }), CAP);
    expect(d.basis).toBe('history');
    expect(d.expectedMinutes).toBe(1650);
  });
  it('does not guess when there is no information at all', () => {
    const [d] = buildOutlook([day({ forecastMinutes: null })], hist({ byWeekday: {} }), CAP);
    expect(d).toMatchObject({ status: 'unknown', needed: null, basis: 'none' });
  });
  it('warns when approving waiting time off would cause a shortage', () => {
    const [d] = buildOutlook([day({ forecastMinutes: 1100, scheduled: 3, scheduledIfLeaveApproved: 2, pendingLeaveNames: ['Hana Lopez'] })], hist(), CAP);
    expect(d.leaveWouldCauseShortage).toBe(true);
    expect(d.reasons.join(' ')).toMatch(/Hana Lopez.*short/);
  });
  it('says time off is safe when there is room', () => {
    const [d] = buildOutlook([day({ forecastMinutes: 700, scheduled: 4, scheduledIfLeaveApproved: 3, pendingLeaveNames: ['Hana Lopez'] })], hist(), CAP);
    expect(d.leaveWouldCauseShortage).toBe(false);
    expect(d.reasons.join(' ')).toMatch(/without causing a shortage/);
  });
});

describe('headline', () => {
  it('names the short days', () => {
    const days = buildOutlook([day({ scheduled: 2 }), day({ date: '2026-12-15', forecastMinutes: 400, scheduled: 1 })], hist(), CAP);
    expect(headline(days)).toMatch(/Sat 12-19 \(\+2\)/);
  });
  it('is calm when all is well', () => expect(headline(buildOutlook([day({ forecastMinutes: 800, scheduled: 3 })], hist(), CAP))).toMatch(/looks fine/));
});

describe('days beyond the guest list', () => {
  const weekdayModel: ModelChoice = { method: 'weekday', errorPct: 9, testedDays: 30, confidence: 'high', label: 'the usual pattern for each weekday' };
  const listModel: ModelChoice = { method: 'guest-list', errorPct: null, testedDays: 0, confidence: 'low', label: 'the current guest list, assuming later days look similar' };
  const far = (o = {}) => day({ date: '2026-12-22', daysAhead: 7, forecastMinutes: 300, daysBeyondList: 6, baselineMinutes: 1200, ...o });

  it('counts the guests already in-house and estimates the rest from the model', () => {
    const [d] = buildOutlook([far()], hist(), CAP, weekdayModel);
    expect(d.basis).toBe('estimate');
    expect(d.knownHours).toBe(5);
    expect(d.expectedMinutes).toBe(1200);
    expect(d.estimatedHours).toBe(15);
    expect(d.needed).toBe(3);
    expect(d.reasons.join(' ')).toMatch(/in-house/);
    expect(d.reasons.join(' ')).toMatch(/off by about 9%/);
  });
  it('trusts the known guests fully for the day after the last arrival, and ramps the estimate in over the next days', () => {
    const [near, mid] = buildOutlook([far({ date: '2026-12-16', daysAhead: 1, daysBeyondList: 0, forecastMinutes: 900 }), far({ daysBeyondList: 2, forecastMinutes: 300 })], hist(), CAP, weekdayModel);
    expect(near.expectedMinutes).toBeGreaterThanOrEqual(900);
    expect(near.confidence).toBe('high');
    expect(mid.expectedMinutes).toBe(300 + 0.5 * 900);
  });
  it('never goes below the known guests when the estimate is lower', () => {
    const [d] = buildOutlook([far({ forecastMinutes: 1500, baselineMinutes: 600 })], hist(), CAP, weekdayModel);
    expect(d.expectedMinutes).toBe(1500);
    expect(d.estimatedHours).toBe(0);
  });
  it('is honest when the model could not be tested: low confidence, no history-based trend', () => {
    const [d] = buildOutlook([far({ baselineMinutes: 1000 })], hist({ recentAvgMinutes: 1500, previousAvgMinutes: 900 }), CAP, listModel);
    expect(d.confidence).toBe('low');
    expect(d.expectedMinutes).toBe(1000);
    expect(d.reasons.join(' ')).toMatch(/not enough finished days/);
  });
  it('counts only the known guests when there is no estimate at all', () => {
    const [d] = buildOutlook([far({ baselineMinutes: null })], hist(), CAP, listModel);
    expect(d.expectedMinutes).toBe(300);
    expect(d.reasons.join(' ')).toMatch(/Nothing is available to estimate/);
  });
});
