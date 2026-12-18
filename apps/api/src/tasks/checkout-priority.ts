export interface CheckoutRoom { taskId: string; roomTypeId: string | null; typeName: string | null; arrivalDue: boolean }

export interface DayLoad {
  housekeepers: number;
  stayovers: number;
  checkoutMinutes: number;
  stayoverMinutes: number;
  shiftStart: string;
  checkoutTime: string;
  checkInTime: string;
  lunchMinutes: number;
}

export type CheckoutPriority = { priority: 'URGENT' | 'HIGH' | 'NORMAL'; reason: string | null };

const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

// Stayovers are done first, until check-out time. Any that do not fit there eat into the time after it, and the rooms
// guests are waiting for have to fit in what is left before check-in. With nobody scheduled this cannot be judged.
export function arrivalWorkFits(arrivalRooms: number, load: DayLoad): boolean {
  if (load.housekeepers <= 0 || arrivalRooms === 0) return true;
  const morning = load.housekeepers * Math.max(0, mins(load.checkoutTime) - mins(load.shiftStart));
  const overflow = Math.max(0, load.stayovers * load.stayoverMinutes - morning);
  const window = load.housekeepers * Math.max(0, mins(load.checkInTime) - mins(load.checkoutTime) - load.lunchMinutes) - overflow;
  return arrivalRooms * load.checkoutMinutes <= window;
}

// `readyByType` counts rooms that are ready now and not booked by someone still to arrive.
export function checkoutPriorities(rooms: CheckoutRoom[], readyByType: Map<string | null, number>, load: DayLoad): Map<string, CheckoutPriority> {
  const fits = arrivalWorkFits(rooms.filter(r => r.arrivalDue).length, load);
  return new Map(rooms.map(r => {
    const spare = readyByType.get(r.roomTypeId) ?? 0;
    const type = r.typeName ? `${r.typeName} ` : '';
    let out: CheckoutPriority = { priority: 'NORMAL', reason: null };
    if (r.arrivalDue && spare === 0) out = { priority: 'URGENT', reason: `Guest arriving today and no other ${type}room is ready` };
    else if (r.arrivalDue && !fits) out = { priority: 'URGENT', reason: 'Guest arriving today and time before check-in is tight' };
    else if (r.arrivalDue) out = { priority: 'HIGH', reason: 'Guest arriving today' };
    else if (spare === 0) out = { priority: 'HIGH', reason: `No ${type}room is ready` };
    return [r.taskId, out];
  }));
}
