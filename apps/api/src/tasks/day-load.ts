import { PrismaService } from '../prisma/prisma.service';
import { factsOf } from './room-timing.service';
import { RoomFacts, TimingSettings, liveMinutes } from './service-times';

export const DAY_CLEANING_TYPES = ['CLEANING_CHECKOUT', 'CLEANING_STAYOVER', 'CLEANING_DEEP', 'CLEANING_LIGHT', 'CLEANING_PUBLIC_AREA'] as const;

export const REFUSED_NOTE = /do not disturb|guest declined/i;

export interface DayWork {
  id: string;
  type: string;
  status: string;
  assignedEmployeeId: string | null;
  estimatedMinutes: number | null;
  liveMinutes: number;
  isLocked: boolean;
  serviceProvided: string | null;
  refused: boolean;
  roomId: string | null;
  roomNumber: string | null;
  facts: RoomFacts | null;
  isPublicArea: boolean;
}

// Every cleaning job of one hotel day with the minutes it counts for now. Cancelled jobs are included only when the guest
// refused (the door check still happened); all other cancelled jobs are left out.
export async function loadDayWork(prisma: PrismaService, propertyId: string, dayStart: Date, dayEnd: Date, timing: TimingSettings): Promise<DayWork[]> {
  const rows = await prisma.task.findMany({
    where: {
      propertyId,
      type: { in: [...DAY_CLEANING_TYPES] },
      OR: [{ scheduledFor: { gte: dayStart, lte: dayEnd } }, { scheduledFor: null, createdAt: { gte: dayStart, lte: dayEnd } }],
    },
    select: {
      id: true, type: true, status: true, assignedEmployeeId: true, estimatedMinutes: true, isLocked: true, serviceProvided: true, roomId: true,
      room: { select: { number: true, name: true, hasJacuzzi: true, floor: { select: { number: true } }, roomType: { select: { name: true, description: true, bedConfiguration: true, features: true } } } },
      history: { where: { event: 'TASK_SKIPPED' }, select: { notes: true } },
    },
  });
  const out: DayWork[] = [];
  for (const r of rows) {
    const refused = r.status === 'CANCELLED' && r.type === 'CLEANING_STAYOVER' && r.history.some(h => REFUSED_NOTE.test(h.notes ?? ''));
    if (r.status === 'CANCELLED' && !refused) continue;
    const facts = r.room ? factsOf(r.room) : null;
    out.push({
      id: r.id, type: r.type, status: r.status, assignedEmployeeId: r.assignedEmployeeId, estimatedMinutes: r.estimatedMinutes,
      liveMinutes: liveMinutes({ id: r.id, type: r.type, status: r.status, estimatedMinutes: r.estimatedMinutes, serviceProvided: r.serviceProvided, refused, facts }, timing),
      isLocked: r.isLocked, serviceProvided: r.serviceProvided, refused, roomId: r.roomId, roomNumber: r.room?.number ?? null, facts,
      isPublicArea: r.type === 'CLEANING_PUBLIC_AREA',
    });
  }
  return out;
}

export interface HousekeeperLoad {
  id: string;
  committedMinutes: number;
  doneMinutes: number;
  remainingMinutes: number;
  freedMinutes: number;
  floors: number;
  floorPenaltyMinutes: number;
  rooms: number;
  openStayovers: number;
}

export function summarizeLoad(work: DayWork[], employeeId: string, timing: TimingSettings): HousekeeperLoad {
  const mine = work.filter(w => w.assignedEmployeeId === employeeId);
  const floors = new Set(mine.map(w => w.facts?.floor).filter((f): f is number => typeof f === 'number'));
  const penalty = Math.max(0, floors.size - 1) * timing.floorPenalty;
  let done = 0, remaining = 0, freed = 0;
  for (const w of mine) {
    const finished = w.status === 'COMPLETED' || w.refused;
    if (finished) done += w.liveMinutes; else remaining += w.liveMinutes;
    if (finished && w.type === 'CLEANING_STAYOVER') freed += Math.max(0, (w.estimatedMinutes ?? 0) - w.liveMinutes);
  }
  return {
    id: employeeId,
    committedMinutes: done + remaining + penalty,
    doneMinutes: done,
    remainingMinutes: remaining + penalty,
    freedMinutes: freed,
    floors: floors.size,
    floorPenaltyMinutes: penalty,
    rooms: mine.filter(w => !w.isPublicArea && w.status !== 'CANCELLED').length,
    openStayovers: mine.filter(w => w.type === 'CLEANING_STAYOVER' && ['PENDING', 'ASSIGNED'].includes(w.status)).length,
  };
}
