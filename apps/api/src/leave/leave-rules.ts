import { BadRequestException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { addDays, parseDay } from '../staff/dates';

export const MAX_LEAVE_DAYS = 60;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export interface LeaveInput {
  startDate: string;
  endDate?: string;
  allDay?: boolean;
  startTime?: string;
  endTime?: string;
  reason: string;
}
export interface CleanLeave {
  startDate: string;
  endDate: string;
  allDay: boolean;
  startTime: string | null;
  endTime: string | null;
  reason: string;
}

// Checks a time-off request and returns it in the shape it is stored. `today` is the hotel's date; staff cannot ask for days already gone.
export function validateLeave(input: LeaveInput, today: string, allowPast = false): CleanLeave {
  parseDay(input.startDate, 'Start date');
  const endDate = input.endDate || input.startDate;
  parseDay(endDate, 'End date');
  if (endDate < input.startDate) throw new BadRequestException('The last day cannot be before the first day.');
  if (!allowPast && input.startDate < today) throw new BadRequestException('Time off has to start today or later.');
  if (input.startDate > addDays(today, 366)) throw new BadRequestException('Time off can be requested up to a year ahead.');
  const days = daysInRange(input.startDate, endDate).length;
  if (days > MAX_LEAVE_DAYS) throw new BadRequestException(`One request can cover at most ${MAX_LEAVE_DAYS} days. Split it into two.`);

  const reason = (input.reason ?? '').trim();
  if (reason.length < 3) throw new BadRequestException('Please give a short reason.');
  if (reason.length > 300) throw new BadRequestException('The reason is too long (300 characters at most).');

  const allDay = input.allDay !== false;
  if (allDay) {
    if (input.startTime || input.endTime) throw new BadRequestException('Remove the times, or turn off "whole day".');
    return { startDate: input.startDate, endDate, allDay: true, startTime: null, endTime: null, reason };
  }
  if (endDate !== input.startDate) throw new BadRequestException('Part-day time off is for one day only.');
  if (!input.startTime || !input.endTime || !TIME_RE.test(input.startTime) || !TIME_RE.test(input.endTime)) throw new BadRequestException('Give the start and end time, like 13:00.');
  if (input.endTime <= input.startTime) throw new BadRequestException('The end time has to be after the start time.');
  return { startDate: input.startDate, endDate, allDay: false, startTime: input.startTime, endTime: input.endTime, reason };
}

export function daysInRange(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

type Span = { startDate: string; endDate: string; allDay: boolean; startTime: string | null; endTime: string | null };

// Two requests clash when their days overlap, unless both are part-day requests whose hours do not touch.
export function leaveOverlaps(a: Span, b: Span): boolean {
  if (a.endDate < b.startDate || b.endDate < a.startDate) return false;
  if (!a.allDay && !b.allDay && a.startDate === b.startDate) return a.startTime! < b.endTime! && b.startTime! < a.endTime!;
  return true;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

// Employee id -> dates they are off for the whole day (approved requests only).
export async function approvedLeaveDays(prisma: Pick<PrismaClient, 'leaveRequest'>, propertyId: string, from: string, to: string, employeeIds?: string[]) {
  const rows = await prisma.leaveRequest.findMany({
    where: {
      propertyId, status: 'APPROVED', allDay: true,
      startDate: { lte: new Date(to + 'T00:00:00.000Z') }, endDate: { gte: new Date(from + 'T00:00:00.000Z') },
      ...(employeeIds ? { employeeId: { in: employeeIds } } : {}),
    },
    select: { employeeId: true, startDate: true, endDate: true },
  });
  const map = new Map<string, Set<string>>();
  for (const r of rows) {
    const set = map.get(r.employeeId) ?? new Set<string>();
    for (const d of daysInRange(ymd(r.startDate), ymd(r.endDate))) if (d >= from && d <= to) set.add(d);
    map.set(r.employeeId, set);
  }
  return map;
}
