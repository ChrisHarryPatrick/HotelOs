import { baselineFor, chooseModel, recentMean, weekdayMean } from './demand-model';

const mk = (weeks: number, noise = 0) => {
  const out: Record<string, number> = {};
  const start = Date.parse('2026-10-04T00:00:00Z');
  for (let i = 0; i < weeks * 7; i++) {
    const d = new Date(start + i * 86_400_000);
    const base = [1200, 600, 600, 600, 650, 900, 1500][d.getUTCDay()];
    out[d.toISOString().slice(0, 10)] = base + ((i * 37) % 5 - 2) * noise;
  }
  return out;
};

describe('chooseModel', () => {
  it('learns the weekday pattern when weekdays differ a lot', () => {
    const m = chooseModel(mk(6, 20));
    expect(m.method).toBe('weekday');
    expect(m.errorPct).toBeLessThanOrEqual(10);
    expect(m.testedDays).toBeGreaterThanOrEqual(30);
    expect(m.confidence).toBe('high');
  });
  it('prefers the recent average when there is no weekday pattern', () => {
    const flat: Record<string, number> = {};
    for (let i = 0; i < 40; i++) flat[new Date(Date.parse('2026-10-04T00:00:00Z') + i * 86_400_000).toISOString().slice(0, 10)] = 800 + ((i * i * 31) % 11) * 10;
    expect(['recent', 'blend']).toContain(chooseModel(flat).method);
  });
  it('does not pretend to know when there are too few days to test', () => {
    const m = chooseModel({ '2026-12-14': 900 });
    expect(m).toMatchObject({ method: 'guest-list', errorPct: null, testedDays: 0, confidence: 'low' });
    expect(chooseModel(mk(1)).method).toBe('guest-list');
  });
  it('gives medium confidence when the best error is large', () => {
    const wild: Record<string, number> = {};
    for (let i = 0; i < 40; i++) wild[new Date(Date.parse('2026-10-04T00:00:00Z') + i * 86_400_000).toISOString().slice(0, 10)] = i % 2 ? 300 : 1500;
    expect(chooseModel(wild).confidence).toBe('medium');
  });
});

describe('baselineFor', () => {
  const h = mk(6, 0);
  it('uses the same weekday under the weekday method', () => {
    const m = chooseModel(mk(6, 20));
    expect(Math.round(baselineFor(m, h, '2026-12-19', 700)!)).toBe(1500);
    expect(Math.round(baselineFor(m, h, '2026-12-15', 700)!)).toBe(600);
  });
  it('falls back to the guest-list level when history cannot be trusted', () => {
    expect(baselineFor(chooseModel({ '2026-12-14': 900 }), { '2026-12-14': 900 }, '2026-12-19', 1337)).toBe(1337);
  });
  it('returns null when there is nothing at all', () => expect(baselineFor(chooseModel({}), {}, '2026-12-19', null)).toBeNull());
  it('weekdayMean leaves the day itself out and needs the minimum samples', () => {
    expect(weekdayMean({ '2026-12-05': 10 }, '2026-12-12', 2)).toBeNull();
    expect(weekdayMean({ '2026-12-05': 10, '2026-11-28': 20 }, '2026-12-12', 2)).toBe(15);
    expect(recentMean({ '2026-12-10': 10 }, '2026-12-12')).toBeNull();
  });
});
