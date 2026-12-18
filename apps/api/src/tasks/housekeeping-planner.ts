export const DEFAULT_CHECKOUT_MINUTES = 35;
export const DEFAULT_STAYOVER_MINUTES = 20;
export const DEFAULT_SHIFT_MINUTES = 480;
export const DEFAULT_ALLOWANCE_MINUTES = 60;
export const STAYOVERS_PER_WEEK = 3;

export interface PlannerRoom { id: string; number: string }

// One guest stay in one room. `nights` is the full reservation length (null = room is occupied
// but no reservation record exists, so the departure date is unknown).
export interface PlannerStay {
  id: string;
  roomId: string;
  nights: number | null;
  flags: boolean[];
  servicesDone: number;
  lastServiceIdx: number;
  stayoverDaysLeft: number;
  // Day indexes (negative = before the window, -1 = yesterday) of stayover services in the last 6 days.
  // When given, stays of 8+ nights are scheduled so that any 7 consecutive days hold at least 3 services,
  // 2-3 days apart, even though the plan is re-computed every day. Leave undefined to plan one window at a time.
  recentServiceIdxs?: number[];
}

export interface PlannerInput {
  days: string[];
  rooms: PlannerRoom[];
  checkoutRoomIdsByDay: string[][];
  stays: PlannerStay[];
  day0ServicedRoomIds: Set<string>;
  housekeepersByDay: number[];
  manualCheckoutsByDay: (number | undefined)[];
  manualStayoversTotal?: number;
  checkoutMinutes: number;
  stayoverMinutes: number;
  shiftMinutes: number;
  allowanceMinutes: number;
  restBreakMinutes?: number;
}

export type DayStatus = 'OK' | 'TIGHT' | 'OVERTIME' | 'NO_STAFF';

export interface PlannedDay {
  date: string;
  manual: boolean;
  checkoutCount: number;
  checkoutRoomIds: string[];
  stayoverOccupied: number;
  stayoverEligible: number;
  stayoverTarget: number;
  stayoverServiceCount: number;
  stayoverServiceRoomIds: string[];
  forcedStayoverCount: number;
  deferredStayoverCount: number;
  // stayovers owed today by the minimum-service rules: never held back
  forcedStayoverRoomIds: string[];
  optionalStayoverRoomIds: string[];
  checkoutMinutes: number;
  stayoverMinutes: number;
  totalMinutes: number;
  totalHours: number;
  housekeepers: number;
  avgMinutesPerHousekeeper: number | null;
  avgHoursPerHousekeeper: number | null;
  capacityMinutes: number;
  status: DayStatus;
  extraHousekeepersNeeded: number;
  extraHoursNeeded: number;
}

export interface StayCompliance {
  stayId: string;
  roomId: string;
  nights: number | null;
  stayoverDays: number;
  required: number;
  planned: number;
  met: boolean;
  onRequestOnly: boolean;
}

export type RotationMark = 'CO' | 'SO' | 'STAY' | 'REQ' | '';

export interface PlanResult {
  days: PlannedDay[];
  compliance: StayCompliance[];
  rotation: Map<string, RotationMark[]>;
}

export function totalServicesForStay(nights: number | null): number {
  if (nights === null) return Infinity;
  if (nights <= 2) return 0;
  if (nights === 3) return 1;
  if (nights <= 5) return 2;
  if (nights <= 7) return 3;
  return Math.max(3, Math.floor((nights * STAYOVERS_PER_WEEK) / 7));
}

export function isOnRequestOnly(nights: number | null): boolean {
  return nights !== null && nights <= 2;
}

// Services still owed inside the plan window for a stay.
export function requiredInWindow(stay: PlannerStay): number {
  if (isOnRequestOnly(stay.nights)) return 0;
  const daysInWindow = stay.flags.filter(Boolean).length;
  if (daysInWindow === 0) return 0;
  const extended = stay.nights === null || stay.nights >= 8;
  if (extended) {
    const share = Math.round((daysInWindow * STAYOVERS_PER_WEEK) / 7);
    return stay.nights === null ? share : Math.min(share, Math.max(0, totalServicesForStay(stay.nights) - stay.servicesDone));
  }
  const remaining = Math.max(0, totalServicesForStay(stay.nights) - stay.servicesDone);
  const left = Math.max(stay.stayoverDaysLeft, daysInWindow);
  return Math.min(daysInWindow, remaining, Math.round((remaining * daysInWindow) / left));
}

export function roomNumberValue(n: string): number {
  return parseInt(n.replace(/\D/g, ''), 10) || 0;
}

const byRoomNumber = (a: PlannerRoom, b: PlannerRoom) =>
  roomNumberValue(a.number) - roomNumberValue(b.number) || a.number.localeCompare(b.number);

export function planWeek(input: PlannerInput): PlanResult {
  const D = input.days.length;
  const roomById = new Map(input.rooms.map(r => [r.id, r]));
  const effectiveShift = Math.max(0, input.shiftMinutes - input.allowanceMinutes - (input.restBreakMinutes ?? 0));

  const suffix = new Map<string, number[]>();
  const required = new Map<string, number>();
  for (const s of input.stays) {
    const sfx = new Array(D + 1).fill(0);
    for (let i = D - 1; i >= 0; i--) sfx[i] = sfx[i + 1] + (s.flags[i] ? 1 : 0);
    suffix.set(s.id, sfx);
    required.set(s.id, requiredInWindow(s));
  }

  const done = new Map<string, number>();
  const last = new Map(input.stays.map(s => [s.id, s.lastServiceIdx]));
  const serviceIdxs = new Map(input.stays.map(s => [s.id, [...(s.recentServiceIdxs ?? [])]]));
  const servicedByRoom = new Map<string, boolean[]>();
  const days: PlannedDay[] = [];

  for (let i = 0; i < D; i++) {
    const checkoutIds = input.checkoutRoomIdsByDay[i] ?? [];
    const manualCheckouts = input.manualCheckoutsByDay[i];
    const checkoutCount = manualCheckouts ?? checkoutIds.length;
    const checkoutMin = checkoutCount * input.checkoutMinutes;
    const housekeepers = input.housekeepersByDay[i] ?? 0;
    const capacity = housekeepers * effectiveShift;

    const staying = input.stays.filter(s => s.flags[i] && roomById.has(s.roomId));
    const eligibleStays = staying.filter(s => !isOnRequestOnly(s.nights));
    const manualStay = input.manualStayoversTotal !== undefined;
    const stayoverOccupied = manualStay ? input.manualStayoversTotal! : staying.length;
    const stayoverEligible = manualStay ? stayoverOccupied : eligibleStays.length;
    const target = Math.ceil((stayoverEligible * STAYOVERS_PER_WEEK) / 7);

    let serviceIds: string[] = [];
    let forcedIds: string[] = [];
    let optionalIds: string[] = [];
    let forcedCount = 0;
    let capacityDeferred = 0;
    let serviceCount: number;

    if (manualStay) {
      serviceCount = target;
    } else {
      const forced: { stay: PlannerStay; room: PlannerRoom }[] = [];
      const eligible: { stay: PlannerStay; room: PlannerRoom; ds: number }[] = [];
      for (const stay of eligibleStays) {
        const room = roomById.get(stay.roomId)!;
        const ds = i - (last.get(stay.id) ?? i - 2);
        const need = (required.get(stay.id) ?? 0) - (done.get(stay.id) ?? 0);
        const remaining = suffix.get(stay.id)![i];
        const firstService = (done.get(stay.id) ?? 0) === 0 && stay.servicesDone === 0;
        const minGap = firstService ? 1 : 2;
        if (i === 0 && input.day0ServicedRoomIds.has(stay.roomId)) { forced.push({ stay, room }); continue; }
        if (stay.recentServiceIdxs && (stay.nights === null || stay.nights >= 8)) {
          const inLastSix = (serviceIdxs.get(stay.id) ?? []).filter(x => x >= i - 6 && x < i).length;
          if (ds >= 3 || (ds >= minGap && inLastSix < 3)) forced.push({ stay, room });
          continue;
        }
        if (need <= 0) continue;
        if (ds >= 3 || remaining <= need || (ds >= minGap && remaining < 2 * need)) forced.push({ stay, room });
        else if (ds >= minGap) eligible.push({ stay, room, ds });
      }
      eligible.sort((a, b) => b.ds - a.ds || byRoomNumber(a.room, b.room));

      const wanted = Math.max(0, target - forced.length);
      let optionalLimit = wanted;
      if (housekeepers > 0) {
        const spare = capacity - checkoutMin - forced.length * input.stayoverMinutes;
        optionalLimit = Math.min(wanted, Math.max(0, Math.floor(spare / input.stayoverMinutes)));
        capacityDeferred = Math.max(0, Math.min(wanted, eligible.length) - optionalLimit);
      }
      const optional = eligible.slice(0, optionalLimit);
      const chosen = [...forced, ...optional].sort((a, b) => byRoomNumber(a.room, b.room));
      forcedIds = forced.map(f => f.room.id);
      optionalIds = optional.map(o => o.room.id);
      forcedCount = forced.length;
      serviceIds = chosen.map(c => c.room.id);
      serviceCount = chosen.length;
      for (const c of chosen) {
        done.set(c.stay.id, (done.get(c.stay.id) ?? 0) + 1);
        last.set(c.stay.id, i);
        serviceIdxs.get(c.stay.id)?.push(i);
        const flags = servicedByRoom.get(c.room.id) ?? new Array(D).fill(false);
        flags[i] = true;
        servicedByRoom.set(c.room.id, flags);
      }
    }

    const stayoverMin = serviceCount * input.stayoverMinutes;
    const total = checkoutMin + stayoverMin;
    const avg = housekeepers > 0 ? total / housekeepers : null;
    let status: DayStatus = 'OK';
    if (total > 0 && housekeepers === 0) status = 'NO_STAFF';
    else if (avg !== null && avg > input.shiftMinutes) status = 'OVERTIME';
    else if (avg !== null && avg > effectiveShift) status = 'TIGHT';
    const neededHk = effectiveShift > 0 ? Math.ceil(total / effectiveShift) : 0;

    days.push({
      date: input.days[i],
      manual: manualCheckouts !== undefined || manualStay,
      checkoutCount,
      checkoutRoomIds: manualCheckouts === undefined ? checkoutIds : [],
      stayoverOccupied,
      stayoverEligible,
      stayoverTarget: target,
      stayoverServiceCount: serviceCount,
      stayoverServiceRoomIds: serviceIds,
      forcedStayoverCount: forcedCount,
      deferredStayoverCount: capacityDeferred,
      forcedStayoverRoomIds: forcedIds,
      optionalStayoverRoomIds: optionalIds,
      checkoutMinutes: checkoutMin,
      stayoverMinutes: stayoverMin,
      totalMinutes: total,
      totalHours: Math.round((total / 60) * 10) / 10,
      housekeepers,
      avgMinutesPerHousekeeper: avg === null ? null : Math.round(avg),
      avgHoursPerHousekeeper: avg === null ? null : Math.round((avg / 60) * 10) / 10,
      capacityMinutes: capacity,
      status,
      extraHousekeepersNeeded: Math.max(0, neededHk - housekeepers),
      extraHoursNeeded: Math.round((Math.max(0, total - capacity) / 60) * 10) / 10,
    });
  }

  const compliance: StayCompliance[] = manualStayoverFree(input)
    ? input.stays.map(s => {
        const req = required.get(s.id) ?? 0;
        const planned = done.get(s.id) ?? 0;
        return {
          stayId: s.id,
          roomId: s.roomId,
          nights: s.nights,
          stayoverDays: suffix.get(s.id)![0],
          required: req,
          planned,
          met: planned >= req,
          onRequestOnly: isOnRequestOnly(s.nights),
        };
      }).sort((a, b) => byRoomNumber(roomById.get(a.roomId)!, roomById.get(b.roomId)!))
    : [];

  const rotation = new Map<string, RotationMark[]>();
  if (manualStayoverFree(input)) {
    const requestOnlyRooms = new Set(input.stays.filter(s => isOnRequestOnly(s.nights)).map(s => s.roomId));
    const ids = new Set<string>([...input.stays.map(s => s.roomId), ...input.checkoutRoomIdsByDay.flat()]);
    for (const id of ids) {
      const row: RotationMark[] = [];
      for (let i = 0; i < D; i++) {
        const staying = input.stays.some(s => s.roomId === id && s.flags[i]);
        if ((input.checkoutRoomIdsByDay[i] ?? []).includes(id)) row.push('CO');
        else if (servicedByRoom.get(id)?.[i]) row.push('SO');
        else if (staying && requestOnlyRooms.has(id)) row.push('REQ');
        else if (staying) row.push('STAY');
        else row.push('');
      }
      rotation.set(id, row);
    }
  }

  return { days, compliance, rotation };
}

function manualStayoverFree(input: PlannerInput): boolean {
  return input.manualStayoversTotal === undefined;
}

export interface BlockItem { id: string; number: string; minutes: number }

// Splits rooms, in room-number order, into one contiguous block per housekeeper so each
// ends near the same total minutes. `existingLoads` are minutes a housekeeper already holds.
// Returns the housekeeper index for every item id.
export function assignBlocks(items: BlockItem[], existingLoads: number[]): Map<string, number> {
  const result = new Map<string, number>();
  const n = existingLoads.length;
  if (n === 0) return result;
  const sorted = [...items].sort((a, b) => roomNumberValue(a.number) - roomNumberValue(b.number) || a.number.localeCompare(b.number));
  const total = existingLoads.reduce((s, m) => s + m, 0) + sorted.reduce((s, i) => s + i.minutes, 0);
  const target = total / n;
  const loads = [...existingLoads];
  let k = 0;
  for (const item of sorted) {
    while (k < n - 1 && loads[k] + item.minutes / 2 > target) k++;
    loads[k] += item.minutes;
    result.set(item.id, k);
  }
  return result;
}

export interface PlanReservation {
  id: string;
  roomId: string;
  checkIn: string;
  checkOut: string;
  linkedReservationId: string | null;
}

export interface MergedStay {
  id: string;
  roomId: string;
  checkIn: string;
  checkOut: string;
  chainLength: number;
}

export function mergeLinkedReservations(all: PlanReservation[]): { stays: MergedStay[]; suppressedCheckoutIds: Set<string> } {
  const byId = new Map(all.map(r => [r.id, r]));
  const parentOf = new Map<string, PlanReservation>();
  const hasChild = new Set<string>();
  for (const r of all) {
    const p = r.linkedReservationId ? byId.get(r.linkedReservationId) : undefined;
    if (p && p.roomId === r.roomId && p.checkOut === r.checkIn && p.id !== r.id && !hasChild.has(p.id)) {
      parentOf.set(r.id, p);
      hasChild.add(p.id);
    }
  }
  const stays: MergedStay[] = [];
  for (const r of all) {
    if (hasChild.has(r.id)) continue;
    let root = r;
    let length = 1;
    const guard = new Set<string>([r.id]);
    while (parentOf.has(root.id) && !guard.has(parentOf.get(root.id)!.id)) {
      root = parentOf.get(root.id)!;
      guard.add(root.id);
      length++;
    }
    stays.push({ id: r.id, roomId: r.roomId, checkIn: root.checkIn, checkOut: r.checkOut, chainLength: length });
  }
  return { stays, suppressedCheckoutIds: hasChild };
}
