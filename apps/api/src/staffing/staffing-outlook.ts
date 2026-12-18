// Turns three things into "how many housekeepers will each day need":
// - the work the uploaded reservations imply (checkouts and stayover services),
// - what each weekday has actually involved over the past weeks (history),
// - whether work has been growing or shrinking lately (trend).
// Pure numbers in, plain-language reasons out, so every suggestion can be explained.

import { ModelChoice } from './demand-model';

export interface HistoryStats {
  byWeekday: Record<number, { avgMinutes: number; samples: number }>;
  recentAvgMinutes: number | null;
  previousAvgMinutes: number | null;
  recentDays: number;
  previousDays: number;
}

export interface OutlookDayInput {
  date: string;
  daysAhead: number;
  forecastMinutes: number | null;
  daysBeyondList?: number;
  baselineMinutes?: number | null;
  scheduled: number;
  scheduledIfLeaveApproved: number;
  pendingLeaveNames: string[];
  availableNames: string[];
}

export type DayStatus = 'short' | 'tight' | 'ok' | 'over' | 'unknown';

export interface OutlookDay {
  date: string;
  weekday: string;
  basis: 'reservations' | 'blend' | 'estimate' | 'history' | 'none';
  knownHours: number | null;
  estimatedHours: number;
  confidence: 'high' | 'medium' | 'low';
  expectedMinutes: number | null;
  expectedHours: number | null;
  forecastHours: number | null;
  typicalHours: number | null;
  scheduled: number;
  needed: number | null;
  gap: number | null;
  utilizationPct: number | null;
  status: DayStatus;
  reasons: string[];
  availableToAdd: string[];
  pendingLeaveNames: string[];
  leaveWouldCauseShortage: boolean;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const hours = (m: number) => Math.round((m / 60) * 10) / 10;
const MIN_HISTORY_DAYS = 6;

// How much busier or quieter recent weeks have been than the weeks before, limited to -20% / +25% so one odd week cannot swing it.
export function trendFactor(h: HistoryStats): number {
  if (!h.recentAvgMinutes || !h.previousAvgMinutes || h.recentDays < MIN_HISTORY_DAYS || h.previousDays < MIN_HISTORY_DAYS) return 1;
  return Math.max(0.8, Math.min(1.25, h.recentAvgMinutes / h.previousAvgMinutes));
}

export const forecastWeight = (daysAhead: number) => (daysAhead <= 2 ? 1 : daysAhead <= 6 ? 0.75 : 0.5);

export function buildOutlook(days: OutlookDayInput[], history: HistoryStats, capacityPerHousekeeper: number, model?: ModelChoice): OutlookDay[] {
  const trend = trendFactor(history);
  const historyBased = !!model && model.method !== 'guest-list';
  return days.map(d => {
    const dow = new Date(d.date + 'T00:00:00Z').getUTCDay();
    const weekday = WEEKDAYS[dow];
    const wd = history.byWeekday[dow];
    const typical = wd && wd.samples >= 2 ? wd.avgMinutes : null;
    const reasons: string[] = [];
    const known = d.forecastMinutes;
    const beyond = d.daysBeyondList ?? 0;
    const rawBaseline = d.baselineMinutes !== undefined ? d.baselineMinutes : typical;
    const baseline = rawBaseline === null ? null : rawBaseline * (d.baselineMinutes !== undefined && !historyBased ? 1 : trend);

    let expected: number | null;
    let basis: OutlookDay['basis'];
    let confidence: OutlookDay['confidence'] = 'low';
    let estimated = 0;
    if (known !== null && beyond <= 0) {
      const w = forecastWeight(d.daysAhead);
      const blended = baseline !== null && (d.baselineMinutes === undefined || historyBased) ? w * known + (1 - w) * baseline : known;
      // Past weeks can raise the estimate (bookings change) but never lower it below what the guest list already requires
      expected = Math.max(known, blended);
      basis = expected > known + 1 ? 'blend' : 'reservations';
      confidence = 'high';
      estimated = Math.max(0, expected - known);
      reasons.push(`Guests on the list need about ${hours(known)} h of cleaning (check-outs and stayover services).`);
      if (estimated > 1) reasons.push(`${weekday}s have usually needed more, so ${hours(estimated)} h is added in case bookings change.`);
      else if (baseline !== null && historyBased && known < baseline * 0.75) reasons.push(`That is well below the usual ${hours(baseline)} h for a ${weekday}. If the guest list is incomplete, re-upload it.`);
    } else if (known !== null) {
      const share = Math.min(1, beyond / 4);
      const extra = baseline === null ? 0 : Math.max(0, baseline - known);
      estimated = share * extra;
      expected = known + estimated;
      basis = 'estimate';
      confidence = model?.confidence === 'high' ? 'medium' : beyond <= 2 ? 'medium' : 'low';
      reasons.push(`Guests already in-house account for about ${hours(known)} h of cleaning.`);
      if (baseline === null) reasons.push('Nothing is available to estimate guests who have not booked yet, so only the known guests are counted.');
      else if (estimated > 1) reasons.push(`About ${hours(estimated)} h more is estimated for guests who have not booked yet, based on ${model?.label ?? 'past weeks'}${model?.errorPct != null ? ` (this method has been off by about ${model.errorPct}% over ${model.testedDays} past days)` : ' (not enough finished days to test it yet)'}.`);
      else reasons.push(`That already meets the estimate for a ${weekday} (${hours(baseline)} h).`);
    } else if (baseline !== null) {
      expected = baseline; basis = 'history'; estimated = baseline;
      confidence = model?.confidence === 'high' ? 'medium' : 'low';
      reasons.push(`No guest list is loaded. Based on ${model?.label ?? `past ${weekday}s`} (${hours(baseline)} h).`);
    } else {
      expected = null; basis = 'none';
      reasons.push('Not enough information: upload the guest list or wait until a few weeks of history build up.');
    }
    if (trend >= 1.05 && historyBased) reasons.push(`Recent weeks have been about ${Math.round((trend - 1) * 100)}% busier than the weeks before.`);
    else if (trend <= 0.95 && historyBased) reasons.push(`Recent weeks have been about ${Math.round((1 - trend) * 100)}% quieter than the weeks before.`);

    const needed = expected === null ? null : Math.ceil(expected / capacityPerHousekeeper - 1e-9);
    const gap = needed === null ? null : needed - d.scheduled;
    const util = expected === null || d.scheduled === 0 ? null : Math.round((expected / (d.scheduled * capacityPerHousekeeper)) * 100);

    let status: DayStatus = 'ok';
    if (expected === null) status = 'unknown';
    else if (gap! > 0) status = 'short';
    else if (util !== null && util >= 90) status = 'tight';
    else if (gap! <= -2) status = 'over';

    if (status === 'short') reasons.push(`${d.scheduled} scheduled, about ${needed} needed: add ${gap}.`);
    if (status === 'tight') reasons.push(`${d.scheduled} scheduled will be ${util}% busy, with little room for a late checkout or call-out.`);
    if (status === 'over') reasons.push(`${d.scheduled} scheduled, about ${needed} needed: you may be able to give someone the day off.`);

    const leaveRisk = needed !== null && d.pendingLeaveNames.length > 0 && d.scheduledIfLeaveApproved < needed && d.scheduled >= needed;
    if (d.pendingLeaveNames.length) {
      reasons.push(needed !== null && d.scheduledIfLeaveApproved < needed
        ? `Waiting time-off (${d.pendingLeaveNames.join(', ')}) would leave you ${needed - d.scheduledIfLeaveApproved} short if approved.`
        : `Waiting time-off (${d.pendingLeaveNames.join(', ')}) can be approved without causing a shortage.`);
    }

    return {
      date: d.date, weekday, basis,
      expectedMinutes: expected === null ? null : Math.round(expected),
      expectedHours: expected === null ? null : hours(expected),
      forecastHours: d.forecastMinutes === null ? null : hours(d.forecastMinutes),
      knownHours: known === null ? null : hours(known), estimatedHours: hours(estimated), confidence,
      typicalHours: typical === null ? null : hours(typical),
      scheduled: d.scheduled, needed, gap, utilizationPct: util, status, reasons,
      availableToAdd: status === 'short' || status === 'tight' ? d.availableNames.slice(0, 6) : [],
      pendingLeaveNames: d.pendingLeaveNames,
      leaveWouldCauseShortage: leaveRisk,
    };
  });
}

export function headline(days: OutlookDay[]): string {
  const short = days.filter(d => d.status === 'short');
  const tight = days.filter(d => d.status === 'tight');
  if (!short.length && !tight.length) return 'Staffing looks fine for the days ahead.';
  const fmt = (d: OutlookDay) => `${d.weekday.slice(0, 3)} ${d.date.slice(5)}${d.gap && d.gap > 0 ? ` (+${d.gap})` : ''}`;
  const parts: string[] = [];
  if (short.length) parts.push(`More housekeepers likely needed on ${short.map(fmt).join(', ')}.`);
  if (tight.length) parts.push(`Tight (little spare capacity): ${tight.map(fmt).join(', ')}.`);
  return parts.join(' ');
}
