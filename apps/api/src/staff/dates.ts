import { BadRequestException } from '@nestjs/common';

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function todayIn(timeZone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timeZone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function parseDay(value: string, label = 'date'): Date {
  if (!DATE_RE.test(value)) throw new BadRequestException(`${label} must look like 2026-12-15.`);
  const d = new Date(value + 'T00:00:00.000Z');
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) throw new BadRequestException(`${label} is not a real date.`);
  return d;
}

export function addDays(value: string, n: number): string {
  return new Date(Date.parse(value + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
}

export function weekOf(value: string): { start: string; end: string } {
  const dow = new Date(value + 'T00:00:00Z').getUTCDay();
  const start = addDays(value, -dow);
  return { start, end: addDays(start, 6) };
}

export function roomNumberValue(n?: string | null): number {
  return parseInt((n ?? '').replace(/\D/g, ''), 10) || 0;
}

function zoneOffsetMs(at: Date, timeZone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(at).map(p => [p.type, p.value]),
  ) as Record<string, string>;
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

export function zonedToUtc(day: string, hhmm: string, timeZone: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const first = guess - zoneOffsetMs(new Date(guess), timeZone || 'UTC');
  return new Date(guess - zoneOffsetMs(new Date(first), timeZone || 'UTC'));
}

export function localParts(at: Date, timeZone: string): { date: string; time: string } {
  const tz = timeZone || 'UTC';
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).format(at);
  return { date, time };
}

export function dayDiff(from: string, to: string): number {
  return Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86_400_000);
}
