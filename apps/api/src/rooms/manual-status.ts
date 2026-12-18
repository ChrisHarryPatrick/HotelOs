import type { RoomStatus } from '@prisma/client';

export type ManualStatus = 'CLEAN' | 'DIRTY' | 'OFF_SALE';

// Statuses where a guest is in the room. Those rooms stay occupied until check-out.
export const GUEST_IN_ROOM: RoomStatus[] = ['OCCUPIED_CLEAN', 'OCCUPIED_SERVICE_REQUIRED', 'OCCUPIED_CLEANING_IN_PROGRESS', 'DO_NOT_DISTURB'];

export interface ManualInput { number: string; status: RoomStatus; isOutOfOrder: boolean; isOutOfService: boolean }

// What a manager's "Clean", "Dirty" or "Off sale" means for one room right now. A room with a guest in it keeps its
// guest: clean is "occupied, clean" and dirty is "needs service". Out-of-order rooms go through their own return flow
// so the days and reason on record stay true.
export function planManualStatus(room: ManualInput, to: ManualStatus): { error: string } | { status: RoomStatus; housekeeping: 'CLEAN' | 'DIRTY' | null; cancelsOpenJobs: boolean; sameAsNow: boolean } {
  if (room.isOutOfOrder || room.status === 'OUT_OF_ORDER') return { error: `Room ${room.number} is out of order. Return it to service first, then set it clean or dirty.` };
  const guest = GUEST_IN_ROOM.includes(room.status);
  if (to === 'OFF_SALE') {
    if (guest) return { error: `A guest is in room ${room.number}. Take it off sale after check-out.` };
    return { status: 'OUT_OF_SERVICE', housekeeping: null, cancelsOpenJobs: true, sameAsNow: room.status === 'OUT_OF_SERVICE' && room.isOutOfService };
  }
  const status: RoomStatus = to === 'CLEAN' ? (guest ? 'OCCUPIED_CLEAN' : 'CLEAN_VACANT') : (guest ? 'OCCUPIED_SERVICE_REQUIRED' : 'DIRTY_VACANT');
  return { status, housekeeping: to === 'CLEAN' ? 'CLEAN' : 'DIRTY', cancelsOpenJobs: to === 'CLEAN', sameAsNow: room.status === status && !room.isOutOfService };
}
