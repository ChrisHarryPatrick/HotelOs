import { BadRequestException } from '@nestjs/common';
import { addDays, dayDiff, parseDay } from '../staff/dates';

// Taking a room out of order: how many days, which day it comes back, and whether the room can be taken out right now.
// A room that is out of order on a day cannot be sold or cleaned that day; it is back in service on `endDate`.
export const MAX_OOO_DAYS = 365;

// Statuses of rooms nobody is in or working in, so they can go out of order right now.
export const CAN_GO_OUT_OF_ORDER = ['CLEAN_VACANT', 'DIRTY_VACANT', 'INSPECTED_READY', 'CLEAN_AWAITING_INSPECTION', 'MAINTENANCE_REQUIRED', 'OUT_OF_SERVICE'];

export interface OooPeriod { startDate: string; endDate: string; days: number }

export function resolvePeriod(input: { days?: unknown; returnDate?: unknown }, today: string, startDate: string = today): OooPeriod {
  const hasDays = input.days !== undefined && input.days !== null;
  const hasDate = input.returnDate !== undefined && input.returnDate !== null && input.returnDate !== '';
  if (hasDays === hasDate) throw new BadRequestException('Say either how many days or the day it goes back in service, not both.');
  let endDate: string;
  if (hasDays) {
    const d = input.days;
    if (typeof d !== 'number' || !Number.isInteger(d) || d < 1 || d > MAX_OOO_DAYS) throw new BadRequestException(`Days must be a whole number from 1 to ${MAX_OOO_DAYS}.`);
    endDate = addDays(startDate, d);
  } else {
    if (typeof input.returnDate !== 'string') throw new BadRequestException('The return date must look like 2026-12-20.');
    parseDay(input.returnDate, 'The return date');
    endDate = input.returnDate;
  }
  if (endDate <= startDate) throw new BadRequestException('The room must come back in service after the day it goes out of order.');
  if (dayDiff(today, endDate) > MAX_OOO_DAYS) throw new BadRequestException(`A room cannot be out of order for more than ${MAX_OOO_DAYS} days.`);
  return { startDate, endDate, days: dayDiff(startDate, endDate) };
}

export function cleanReason(raw: unknown): string {
  if (typeof raw !== 'string') throw new BadRequestException('Say why the room is out of order.');
  const reason = raw.replace(/\s+/g, ' ').trim();
  if (reason.length < 3) throw new BadRequestException('Say why the room is out of order (at least 3 letters).');
  if (reason.length > 300) throw new BadRequestException('Keep the reason to 300 characters or fewer.');
  return reason;
}

export const daysLeft = (endDate: string, today: string) => Math.max(0, dayDiff(today, endDate));

// Why a room cannot go out of order right now, or null if it can.
export function blockedReason(status: string): string | null {
  if (CAN_GO_OUT_OF_ORDER.includes(status)) return null;
  if (status === 'OUT_OF_ORDER') return 'This room is already out of order.';
  if (['OCCUPIED_CLEAN', 'OCCUPIED_SERVICE_REQUIRED', 'OCCUPIED_CLEANING_IN_PROGRESS', 'DO_NOT_DISTURB'].includes(status)) return 'A guest is in this room. Take it out of order after check-out.';
  if (status === 'CHECKOUT_PENDING') return 'The guest is checking out. Take it out of order once the room is vacated.';
  if (status === 'CLEANING_IN_PROGRESS') return 'Housekeeping is cleaning this room now. Try again when they finish.';
  return 'This room cannot be taken out of order in its current state.';
}
