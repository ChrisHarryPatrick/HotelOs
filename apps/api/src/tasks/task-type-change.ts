import type { RoomStatus } from '@prisma/client';

export type SwitchableType = 'CLEANING_CHECKOUT' | 'CLEANING_STAYOVER';
const SWITCHABLE: string[] = ['CLEANING_CHECKOUT', 'CLEANING_STAYOVER'];
const CHECKOUT_TITLE = (n: string) => `Checkout Clean – Rm ${n}`;
const STAYOVER_TITLE = (n: string) => `Stayover Service – Rm ${n}`;

export interface TypeChangeInput {
  type: string; status: string; isLocked: boolean; title: string; priority: string; estimatedMinutes: number | null; roomId: string | null;
}

// Switching a not-yet-started room job between check-out and stayover, e.g. a guest extends, or leaves early. A time
// the manager typed in is kept; the standard time is swapped for the new type's. The room's status follows, so the
// board and the next "Create today's jobs" agree: still-in-the-room means stayover, gone means check-out.
export function planTypeChange(task: TypeChangeInput, to: SwitchableType, roomNumber: string, roomStatus: RoomStatus, minutes: { checkout: number; stayover: number }, otherJobRunning: boolean, legacy?: { checkout: number[]; stayover: number[] }):
  { error: string } | { title: string; estimatedMinutes: number | null; priority?: string; roomStatus: RoomStatus | null } {
  if (!task.roomId || !SWITCHABLE.includes(task.type)) return { error: 'Only room check-out and stayover cleans can be switched.' };
  if (task.type === to) return { error: `This job is already a ${to === 'CLEANING_CHECKOUT' ? 'check-out' : 'stayover'} clean.` };
  if (!['PENDING', 'ASSIGNED'].includes(task.status)) return { error: task.status === 'IN_PROGRESS' ? 'This job has been started. Stop it first, then switch it.' : 'Finished jobs cannot be switched.' };
  if (task.isLocked) return { error: 'This job is locked. Unlock it first.' };

  const was = task.type === 'CLEANING_CHECKOUT' ? minutes.checkout : minutes.stayover;
  // a job made before room-by-room times existed carries a flat time (the weekly average or the old 35 / 20): still a standard time, not a typed-in one
  const wasLegacy = legacy ? (task.type === 'CLEANING_CHECKOUT' ? legacy.checkout : legacy.stayover) : [];
  const now = to === 'CLEANING_CHECKOUT' ? minutes.checkout : minutes.stayover;
  const standardTitle = task.title === CHECKOUT_TITLE(roomNumber) || task.title === STAYOVER_TITLE(roomNumber);
  const out: { title: string; estimatedMinutes: number | null; priority?: string; roomStatus: RoomStatus | null } = {
    title: standardTitle ? (to === 'CLEANING_CHECKOUT' ? CHECKOUT_TITLE(roomNumber) : STAYOVER_TITLE(roomNumber)) : task.title,
    estimatedMinutes: task.estimatedMinutes === null || task.estimatedMinutes === was || wasLegacy.includes(task.estimatedMinutes) ? now : task.estimatedMinutes,
    roomStatus: null,
  };
  if (to === 'CLEANING_STAYOVER' && task.priority === 'HIGH') out.priority = 'NORMAL';
  if (!otherJobRunning) {
    if (to === 'CLEANING_STAYOVER' && (roomStatus === 'CHECKOUT_PENDING' || roomStatus === 'DIRTY_VACANT')) out.roomStatus = 'OCCUPIED_SERVICE_REQUIRED';
    if (to === 'CLEANING_CHECKOUT' && (roomStatus === 'OCCUPIED_CLEAN' || roomStatus === 'OCCUPIED_SERVICE_REQUIRED')) out.roomStatus = 'CHECKOUT_PENDING';
  }
  return out;
}
