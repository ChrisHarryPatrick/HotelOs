import { KEY_RE, RawItem, buildItems, overdueAfterMinutes, summarize } from './notification-rules';

const NOW = new Date('2026-12-16T12:00:00Z');
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000);
const item = (o: Partial<RawItem>): RawItem => ({ kind: 'leave', id: 'a1', title: 't', detail: 'd', at: ago(10), ...o });

describe('overdueAfterMinutes', () => {
  it('chases time off after a day, or after 4 hours when it starts within two days', () => {
    expect(overdueAfterMinutes({ kind: 'leave', startsOn: '2026-12-30' }, '2026-12-16')).toBe(1440);
    expect(overdueAfterMinutes({ kind: 'leave', startsOn: '2026-12-18' }, '2026-12-16')).toBe(240);
  });
  it('chases urgent maintenance within the hour and low priority after two days', () => {
    expect(overdueAfterMinutes({ kind: 'maint-open', priority: 'URGENT' }, '2026-12-16')).toBe(60);
    expect(overdueAfterMinutes({ kind: 'maint-open', priority: 'HIGH' }, '2026-12-16')).toBe(240);
    expect(overdueAfterMinutes({ kind: 'maint-open', priority: 'NORMAL' }, '2026-12-16')).toBe(1440);
    expect(overdueAfterMinutes({ kind: 'maint-open', priority: 'LOW' }, '2026-12-16')).toBe(2880);
    expect(overdueAfterMinutes({ kind: 'maint-approval' }, '2026-12-16')).toBe(1440);
  });
});

describe('buildItems / summarize', () => {
  it('marks items as seen and overdue, puts overdue first, and counts per section', () => {
    const items = buildItems([
      item({ id: 'new', at: ago(5) }),
      item({ id: 'old', at: ago(26 * 60), startsOn: '2026-12-30' }),
      item({ kind: 'maint-open', id: 'm1', priority: 'URGENT', at: ago(90) }),
      item({ kind: 'maint-approval', id: 'm2', at: ago(30) }),
    ], new Set(['leave:old']), NOW, '2026-12-16');
    expect(items[0].overdue).toBe(true);
    expect(items.filter(i => i.overdue).map(i => i.key).sort()).toEqual(['leave:old', 'maint-open:m1']);
    expect(items.find(i => i.key === 'leave:old')!.seen).toBe(true);
    expect(items.find(i => i.key === 'leave:old')!.overdueReason).toMatch(/Waiting 26 h/);
    expect(summarize(items)).toEqual({ timeOff: { total: 2, unseen: 1, overdue: 1 }, maintenance: { total: 2, unseen: 2, overdue: 1 } });
  });
  it('never reports a negative age', () => expect(buildItems([item({ at: new Date(NOW.getTime() + 60_000) })], new Set(), NOW, '2026-12-16')[0].ageMinutes).toBe(0));
  it('only accepts well-formed keys', () => {
    expect(KEY_RE.test('leave:cmxp5ugjw00003dr')).toBe(true);
    for (const bad of ['leave:', 'x:1', 'leave:a b', "leave:1'; drop", 'leave:' + 'a'.repeat(41)]) expect(KEY_RE.test(bad)).toBe(false);
  });
});
