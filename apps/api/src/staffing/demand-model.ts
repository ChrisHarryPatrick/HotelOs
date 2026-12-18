// Picks, by itself, how to estimate the housekeeping work on days the guest list cannot see yet.
// It tries a few simple methods against the days of cleaning that actually happened (a backtest) and keeps the one with the smallest error.
// With too little history to test, it says so and falls back to "next week looks like this week" from the guest list.
export type ModelMethod = 'weekday' | 'recent' | 'blend' | 'guest-list';

export interface ModelChoice {
  method: ModelMethod;
  errorPct: number | null;
  testedDays: number;
  confidence: 'high' | 'medium' | 'low';
  label: string;
}

export const MIN_TEST_DAYS = 10;
const LAST_N_SAME_WEEKDAY = 6;

const dow = (date: string) => new Date(date + 'T00:00:00Z').getUTCDay();
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const addDays = (date: string, n: number) => new Date(Date.parse(date + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);

// Mean of the most recent same-weekday values strictly before `date` (leave the day itself out, so a test is fair).
export function weekdayMean(perDay: Record<string, number>, date: string, minSamples = 1): number | null {
  const same = Object.keys(perDay).filter(d => d !== date && d < date && dow(d) === dow(date)).sort().reverse().slice(0, LAST_N_SAME_WEEKDAY);
  return same.length >= minSamples ? mean(same.map(d => perDay[d])) : null;
}

export function recentMean(perDay: Record<string, number>, date: string): number | null {
  const xs = Array.from({ length: 7 }, (_, i) => perDay[addDays(date, -(i + 1))]).filter((x): x is number => typeof x === 'number');
  return xs.length >= 3 ? mean(xs) : null;
}

const predict = (method: ModelMethod, perDay: Record<string, number>, date: string): number | null => {
  const w = weekdayMean(perDay, date, 1);
  const r = recentMean(perDay, date);
  if (method === 'weekday') return w;
  if (method === 'recent') return r;
  if (method === 'blend') return w !== null && r !== null ? (w + r) / 2 : null;
  return null;
};

const LABEL: Record<ModelMethod, string> = {
  weekday: 'the usual pattern for each weekday',
  recent: 'the average of the last seven days',
  blend: 'a mix of the weekday pattern and the last seven days',
  'guest-list': 'the current guest list, assuming later days look similar',
};

export function chooseModel(perDay: Record<string, number>): ModelChoice {
  const days = Object.keys(perDay);
  const scored = (['weekday', 'recent', 'blend'] as const).map(method => {
    const errs: number[] = [];
    for (const d of days.sort()) {
      const actual = perDay[d];
      const p = predict(method, perDay, d);
      if (p === null || actual <= 0) continue;
      errs.push(Math.abs(p - actual) / actual);
    }
    return { method, n: errs.length, err: mean(errs) };
  }).filter(s => s.n >= 5 && s.err !== null);

  if (days.length >= MIN_TEST_DAYS && scored.length) {
    const order = ['weekday', 'blend', 'recent'];
    const best = scored.sort((a, b) => a.err! - b.err! || order.indexOf(a.method) - order.indexOf(b.method))[0];
    const errorPct = Math.round(best.err! * 100);
    return { method: best.method, errorPct, testedDays: best.n, confidence: errorPct <= 15 && best.n >= 14 ? 'high' : 'medium', label: LABEL[best.method] };
  }
  // Not enough finished days to test any method fairly, so history is not used to override the guest list
  return { method: 'guest-list', errorPct: null, testedDays: 0, confidence: 'low', label: LABEL['guest-list'] };
}

// The estimated total work for a future day under the chosen method (before the trend adjustment).
// `guestListLevel` is how much work the guest list implies on the days it fully covers, used when history cannot be trusted yet.
export function baselineFor(choice: ModelChoice, perDay: Record<string, number>, date: string, guestListLevel: number | null): number | null {
  const w = weekdayMean(perDay, date, 2);
  const lastSeven = Object.keys(perDay).sort().slice(-7).map(d => perDay[d]);
  const rr = lastSeven.length >= 3 ? mean(lastSeven) : null;
  if (choice.method === 'weekday') return w ?? rr ?? guestListLevel;
  if (choice.method === 'recent') return rr ?? guestListLevel;
  if (choice.method === 'blend') return (w !== null && rr !== null ? (w + rr) / 2 : w ?? rr) ?? guestListLevel;
  return guestListLevel ?? w ?? rr;
}
