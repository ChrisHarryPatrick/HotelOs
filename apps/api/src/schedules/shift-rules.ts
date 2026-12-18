import { BadRequestException } from '@nestjs/common';

// The hotel's standard working day: when a shift normally starts and ends, and the unpaid lunch taken out of it.
// 9:00 to 5:30 with a 30 minute lunch is 8 paid hours. Stored per property, so each hotel can set its own.
export interface ShiftRules { startTime: string; endTime: string; lunchMinutes: number }

export const DEFAULT_SHIFT_RULES: ShiftRules = { startTime: '09:00', endTime: '17:30', lunchMinutes: 30 };
// A shift shorter than this has no lunch taken out, unless a break is recorded on it.
export const LUNCH_APPLIES_OVER_MINUTES = 5 * 60;

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const elapsedMinutes = (start: string, end: string) => (mins(end) - mins(start) + 1440) % 1440;
export const standardPaidMinutes = (r: ShiftRules) => elapsedMinutes(r.startTime, r.endTime) - r.lunchMinutes;

export function rulesFromSettings(settings: unknown): ShiftRules {
  const raw = (settings as any)?.shiftRules;
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SHIFT_RULES };
  try { return validateRules(raw); } catch { return { ...DEFAULT_SHIFT_RULES }; }
}

export function validateRules(raw: any): ShiftRules {
  const startTime = raw?.startTime, endTime = raw?.endTime, lunch = raw?.lunchMinutes;
  if (typeof startTime !== 'string' || !HHMM.test(startTime)) throw new BadRequestException('Standard start time must look like 09:00.');
  if (typeof endTime !== 'string' || !HHMM.test(endTime)) throw new BadRequestException('Standard end time must look like 17:30.');
  if (typeof lunch !== 'number' || !Number.isInteger(lunch) || lunch < 0 || lunch > 120) throw new BadRequestException('Lunch must be a whole number of minutes between 0 and 120.');
  const rules = { startTime, endTime, lunchMinutes: lunch };
  if (startTime === endTime) throw new BadRequestException('The standard shift cannot start and end at the same time.');
  if (standardPaidMinutes(rules) < 60) throw new BadRequestException('The standard shift must leave at least one paid hour after lunch.');
  return rules;
}
