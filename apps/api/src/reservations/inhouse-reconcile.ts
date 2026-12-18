import { ReportStage, SummaryRow } from './inhouse-summary-parser';
import { GuestMatch, MatchLevel, MatchSignal, SIGNAL_TEXT, memberHash, nameKey, scoreSameGuest } from './guest-match';

export const OCCUPIED_ROOM_STATUSES = ['OCCUPIED_CLEAN', 'OCCUPIED_SERVICE_REQUIRED', 'OCCUPIED_CLEANING_IN_PROGRESS', 'DO_NOT_DISTURB'];
const VACANT_READY_STATUSES = ['CLEAN_VACANT', 'INSPECTED_READY'];
const ACTIVE = ['CHECKED_IN', 'CONFIRMED'];

export type FinalStatus = 'CONFIRMED' | 'CHECKED_IN' | 'CHECKED_OUT';
const RANK: Record<string, number> = { TENTATIVE: 0, CONFIRMED: 1, CHECKED_IN: 2, CHECKED_OUT: 3 };

export function targetStatus(row: Pick<SummaryRow, 'stage' | 'arrive'>, reportDate: string): FinalStatus {
  if (row.stage === 'CHECKED_OUT') return 'CHECKED_OUT';
  if (row.stage === 'IN_HOUSE') return 'CHECKED_IN';
  if (row.stage === 'PRE_ARRIVAL' || row.stage === 'NONE') return 'CONFIRMED';
  return row.arrive <= reportDate ? 'CHECKED_IN' : 'CONFIRMED';
}

// Never moves a reservation backwards (e.g. checked in at the desk but still "pre-arrival" in the report).
export function mergeStatus(existing: string, target: FinalStatus): FinalStatus {
  return (RANK[existing] ?? 0) >= RANK[target] ? (existing as FinalStatus) : target;
}

export interface ExistingReservation {
  id: string;
  roomId: string;
  roomNumber: string;
  roomTypeCode: string | null;
  confirmationNumber: string | null;
  checkIn: string;
  checkOut: string;
  status: string;
}

export interface RoomInfo {
  id: string;
  number: string;
  typeCode: string | null;
  status: string;
  // Rooms that are out of order keep that status; the sync never changes them
  outOfOrder?: boolean;
}

export interface CandidateRoom {
  id: string;
  number: string;
  reason: 'FROM_REPORT' | 'SAME_DATES_AND_TYPE' | 'OCCUPIED_NO_RESERVATION' | 'VACANT_READY';
}

export interface PreviewStay {
  confirmNumber: string;
  displayName: string;
  roomType: string;
  arrive: string;
  depart: string;
  nights: number;
  candidates: CandidateRoom[];
  suggestedRoomId: string | null;
  reportRoomId: string | null;
  inheritedRoomId: string | null;
  inheritedRoomNumber: string | null;
  // room a guest with the same Rewards number or name had on an earlier stay; a hint only, never chosen automatically
  returningRoomNumber: string | null;
}

export type ChangeKind = 'dates' | 'status' | 'room';

export interface PreviewMatched {
  confirmNumber: string;
  reservationId: string;
  roomNumber: string;
  previousRoomNumber: string | null;
  reportRoomId: string | null;
  changes: ChangeKind[];
  newStatus: FinalStatus | null;
  conflict: string | null;
}

export interface PreviewLegacyLink {
  confirmNumber: string;
  reservationId: string;
  roomNumber: string;
}

export interface PreviewTurnover {
  departingConfirm: string;
  arrivingConfirm: string;
  displayName: string;
  sameRoomType: boolean;
  // 0-1; a name match never reaches certainty, so these always need a person to confirm. 0 = different rooms (a room move).
  confidence: number;
  roomNumber: string | null;
  arrivingRoomNumber: string | null;
  sameRoom: boolean | null;
  date: string;
  // how the two reservations resemble each other; only a question for the manager, never a verdict
  level: MatchLevel;
  reasons: string[];
  priorDecision: 'SAME' | 'DIFFERENT' | null;
}

export interface HistoryStay {
  confirmNumber: string;
  nameKey: string;
  member: string | null;
  roomNumber: string | null;
  arrive: string;
  depart: string;
}

export interface PreviewAbsent {
  reservationId: string;
  roomNumber: string;
  checkIn: string;
  checkOut: string;
  status: string;
  hadConfirmNumber: boolean;
  // shares dates and room type with a report row that still needs a room, so it is probably that stay
  probablyPendingRow: boolean;
  // sits in a room the report gives to another stay for overlapping dates, so both cannot be true
  conflictsWithReport: boolean;
}

export interface PreviewCancelledActive {
  reservationId: string;
  roomNumber: string;
  checkIn: string;
  checkOut: string;
}

export interface PreviewStayRow {
  confirmNumber: string;
  displayName: string;
  roomType: string;
  arrive: string;
  depart: string;
  nights: number;
  stage: ReportStage | null;
  state: 'MATCHED' | 'LINKED' | 'NEW';
  // room the server will use unless it is changed
  autoRoomId: string | null;
  source: 'REPORT' | 'EXISTING' | 'TURNOVER' | null;
  suggestedRoomId: string | null;
  candidates: CandidateRoom[];
  previousRoomNumber: string | null;
  conflict: string | null;
  changes: ChangeKind[];
  returningRoomNumber: string | null;
}

export interface ReconcilePreview {
  reportDate: string;
  totals: { rows: number; matched: number; linkedByDates: number; needRoom: number; turnovers: number; absent: number; cancelled: number };
  matched: PreviewMatched[];
  legacyLinks: PreviewLegacyLink[];
  newStays: PreviewStay[];
  stays: PreviewStayRow[];
  turnovers: PreviewTurnover[];
  absent: PreviewAbsent[];
  cancelledActive: PreviewCancelledActive[];
  roomStatusFixes: RoomStatusFix[];
  warnings: string[];
}

export function normalizeName(n: string): string {
  return n.toLowerCase().replace(/[^a-z]/g, '');
}

// "Doe, Jane" -> "Doe, J." so screens show enough to recognise a stay without exposing a full name.
export function maskName(n: string): string {
  const [last, first] = n.split(',').map(s => s.trim());
  if (!first) return n.split(' ')[0];
  return `${last}, ${first[0].toUpperCase()}.`;
}

const key = (a: string, d: string, t: string | null) => `${a}|${d}|${t ?? ''}`;
const overlaps = (a1: string, a2: string, b1: string, b2: string) => a1 < b2 && b1 < a2;

export function reconcile(input: {
  rows: SummaryRow[];
  cancelled?: string[];
  reportDate: string;
  reservations: ExistingReservation[];
  rooms: RoomInfo[];
  priorDecisions?: Map<string, 'SAME' | 'DIFFERENT'>;
  history?: HistoryStay[];
}): ReconcilePreview {
  const { rows, reportDate, reservations, rooms } = input;
  const cancelled = new Set(input.cancelled ?? []);
  const warnings: string[] = [];
  const roomByNumber = new Map(rooms.map(r => [r.number, r]));
  const active = reservations.filter(r => ACTIVE.includes(r.status) && (r.checkOut >= reportDate || r.status === 'CHECKED_IN'));
  const byConfirm = new Map(reservations.filter(r => r.confirmationNumber).map(r => [r.confirmationNumber!, r]));

  const reportRoomOf = (row: SummaryRow) => (row.roomNumber ? roomByNumber.get(row.roomNumber) : undefined);
  rows.filter(r => r.roomNumber && !roomByNumber.has(r.roomNumber)).forEach(r =>
    warnings.push(`Confirm ${r.confirmNumber}: room ${r.roomNumber} is not a room in HotelOS, so it needs a room chosen.`));

  const matched: PreviewMatched[] = [];
  const claimed = new Set<string>();
  const planned = new Map<string, { id: string; number: string }>();
  const stateOf = new Map<string, 'MATCHED' | 'LINKED' | 'NEW'>();
  const sourceOf = new Map<string, 'REPORT' | 'EXISTING' | 'TURNOVER'>();
  let unmatched: SummaryRow[] = [];

  for (const row of rows) {
    const ex = byConfirm.get(row.confirmNumber);
    if (!ex) { unmatched.push(row); continue; }
    claimed.add(ex.id);
    stateOf.set(row.confirmNumber, 'MATCHED');
    const reportRoom = reportRoomOf(row);
    const changes: ChangeKind[] = [];
    let conflict: string | null = null;
    let newStatus: FinalStatus | null = null;
    const target = targetStatus(row, reportDate);

    if (['CANCELLED', 'NO_SHOW'].includes(ex.status)) {
      conflict = `Marked ${ex.status.replace('_', ' ').toLowerCase()} in HotelOS but still in the report; left unchanged.`;
    } else if (ex.status === 'CHECKED_OUT' && target !== 'CHECKED_OUT') {
      conflict = 'Marked checked out in HotelOS but still in the report; left unchanged.';
    } else if ((RANK[target] ?? 0) > (RANK[ex.status] ?? 0)) {
      changes.push('status');
      newStatus = target;
    }
    const finalRoom = !conflict && reportRoom ? reportRoom : { id: ex.roomId, number: ex.roomNumber };
    if (!conflict && (ex.checkIn !== row.arrive || ex.checkOut !== row.depart)) changes.push('dates');
    if (!conflict && reportRoom && reportRoom.id !== ex.roomId) changes.push('room');
    planned.set(row.confirmNumber, { id: finalRoom.id, number: finalRoom.number });
    sourceOf.set(row.confirmNumber, reportRoom ? 'REPORT' : 'EXISTING');
    matched.push({
      confirmNumber: row.confirmNumber,
      reservationId: ex.id,
      roomNumber: finalRoom.number,
      previousRoomNumber: changes.includes('room') ? ex.roomNumber : null,
      reportRoomId: !conflict && reportRoom ? reportRoom.id : null,
      changes,
      newStatus,
      conflict,
    });
  }

  const untagged = active.filter(r => !r.confirmationNumber && !claimed.has(r.id));
  const legacyLinks: PreviewLegacyLink[] = [];
  const sameKeyRooms = new Map<string, CandidateRoom[]>();
  const stillUnmatched: SummaryRow[] = [];

  const noRoomRows: SummaryRow[] = [];
  for (const row of unmatched) {
    const reportRoom = reportRoomOf(row);
    if (!reportRoom) { noRoomRows.push(row); continue; }
    const same = untagged.filter(r => !claimed.has(r.id) && r.roomId === reportRoom.id && r.checkIn === row.arrive && r.checkOut === row.depart);
    if (same.length === 1) {
      claimed.add(same[0].id);
      stateOf.set(row.confirmNumber, 'LINKED');
      sourceOf.set(row.confirmNumber, 'REPORT');
      planned.set(row.confirmNumber, { id: reportRoom.id, number: reportRoom.number });
      legacyLinks.push({ confirmNumber: row.confirmNumber, reservationId: same[0].id, roomNumber: reportRoom.number });
    } else {
      stillUnmatched.push(row);
    }
  }

  // (b) no room in the report: pair only when dates + room type identify exactly one of each
  const legacyByKey = new Map<string, ExistingReservation[]>();
  untagged.filter(r => !claimed.has(r.id)).forEach(r => legacyByKey.set(key(r.checkIn, r.checkOut, r.roomTypeCode), [...(legacyByKey.get(key(r.checkIn, r.checkOut, r.roomTypeCode)) ?? []), r]));
  const rowsByKey = new Map<string, SummaryRow[]>();
  noRoomRows.forEach(r => rowsByKey.set(key(r.arrive, r.depart, r.roomType), [...(rowsByKey.get(key(r.arrive, r.depart, r.roomType)) ?? []), r]));
  for (const [k, group] of rowsByKey) {
    const legacy = legacyByKey.get(k) ?? [];
    if (group.length === 1 && legacy.length === 1) {
      const ex = legacy[0];
      claimed.add(ex.id);
      stateOf.set(group[0].confirmNumber, 'LINKED');
      sourceOf.set(group[0].confirmNumber, 'EXISTING');
      planned.set(group[0].confirmNumber, { id: ex.roomId, number: ex.roomNumber });
      legacyLinks.push({ confirmNumber: group[0].confirmNumber, reservationId: ex.id, roomNumber: ex.roomNumber });
    } else {
      stillUnmatched.push(...group);
      if (legacy.length) sameKeyRooms.set(k, legacy.map(l => ({ id: l.roomId, number: l.roomNumber, reason: 'SAME_DATES_AND_TYPE' as const })));
    }
  }
  unmatched = stillUnmatched;
  for (const row of unmatched) {
    stateOf.set(row.confirmNumber, 'NEW');
    const rr = reportRoomOf(row);
    if (rr) { planned.set(row.confirmNumber, { id: rr.id, number: rr.number }); sourceOf.set(row.confirmNumber, 'REPORT'); }
  }

  // Rooms that hold a stay we know about (so they are not offered for someone else)
  const heldRoomIds = new Set(active.filter(r => claimed.has(r.id) || r.confirmationNumber).map(r => r.roomId));
  for (const room of planned.values()) heldRoomIds.add(room.id);
  const unclaimedActiveRoomIds = new Set(active.filter(r => !claimed.has(r.id)).map(r => r.roomId));

  // Same guest leaving and arriving on the same day (name match only, so never fully trusted)
  const turnovers: PreviewTurnover[] = [];
  const inherit = new Map<string, { id: string; number: string }>();
  const identity = (r: SummaryRow) => ({ guestName: r.guestName, member: memberHash(r.memberNumber) });
  for (const b of rows) {
    let a: SummaryRow | null = null;
    let match: GuestMatch | null = null;
    for (const x of rows) {
      if (x.confirmNumber === b.confirmNumber || x.depart !== b.arrive) continue;
      const m = scoreSameGuest(identity(x), identity(b));
      if (m && (!match || m.confidence > match.confidence)) { a = x; match = m; }
    }
    if (!a || !match) continue;
    const sameType = a.roomType === b.roomType;
    const aRoom = planned.get(a.confirmNumber) ?? null;
    const bRoom = planned.get(b.confirmNumber) ?? null;
    const known = !!(aRoom && bRoom);
    const sameRoom = known ? aRoom!.id === bRoom!.id : null;
    // A first or last name in common is too weak to ask about unless it could really be one guest staying put
    if (match.level === 'POSSIBLE' && sameRoom !== true) continue;
    // The room is only carried over for a likely or strong match, and the manager still confirms the stay
    if (match.level !== 'POSSIBLE' && aRoom && !bRoom) { inherit.set(b.confirmNumber, aRoom); sourceOf.set(b.confirmNumber, 'TURNOVER'); }
    const base = sameRoom === false ? 0 : sameRoom ? match.confidence + 0.1 : sameType ? match.confidence : match.confidence - 0.15;
    turnovers.push({
      departingConfirm: a.confirmNumber,
      arrivingConfirm: b.confirmNumber,
      displayName: maskName(b.guestName),
      sameRoomType: sameType,
      confidence: Math.max(0, Math.min(0.95, Math.round(base * 100) / 100)),
      roomNumber: aRoom?.number ?? null,
      arrivingRoomNumber: bRoom?.number ?? null,
      sameRoom,
      date: b.arrive,
      level: match.level,
      reasons: match.signals.map((sig: MatchSignal) => SIGNAL_TEXT[sig]),
      priorDecision: input.priorDecisions?.get(`${a.confirmNumber}|${b.confirmNumber}`) ?? null,
    });
  }

  const newStays: PreviewStay[] = unmatched.map(row => {
    const inherited = inherit.get(row.confirmNumber) ?? null;
    const reportRoom = reportRoomOf(row) ?? null;
    const candidates: CandidateRoom[] = reportRoom ? [{ id: reportRoom.id, number: reportRoom.number, reason: 'FROM_REPORT' }] : [];
    const seen = new Set(candidates.map(c => c.id));
    if (!reportRoom) {
      for (const c of sameKeyRooms.get(key(row.arrive, row.depart, row.roomType)) ?? []) if (!seen.has(c.id)) { candidates.push(c); seen.add(c.id); }
      if (!inherited) {
        for (const room of rooms) {
          if (room.typeCode !== row.roomType || seen.has(room.id) || heldRoomIds.has(room.id) || unclaimedActiveRoomIds.has(room.id)) continue;
          if (OCCUPIED_ROOM_STATUSES.includes(room.status)) { candidates.push({ id: room.id, number: room.number, reason: 'OCCUPIED_NO_RESERVATION' }); seen.add(room.id); }
        }
        if (row.arrive <= reportDate && !candidates.some(c => c.reason === 'OCCUPIED_NO_RESERVATION')) {
          for (const room of rooms) {
            if (room.typeCode === row.roomType && !seen.has(room.id) && VACANT_READY_STATUSES.includes(room.status) && !heldRoomIds.has(room.id)) {
              candidates.push({ id: room.id, number: room.number, reason: 'VACANT_READY' });
            }
          }
        }
      }
    }
    let returningRoomNumber: string | null = null;
    if (!reportRoom && !inherited && input.history?.length) {
      const me = memberHash(row.memberNumber);
      const myKey = nameKey(row.guestName);
      const before = input.history
        .filter(h => h.roomNumber && h.confirmNumber !== row.confirmNumber && h.depart <= row.arrive
          && ((me && h.member === me) || (myKey.split(' ').length >= 2 && h.nameKey === myKey)))
        .sort((x, y) => y.depart.localeCompare(x.depart));
      for (const h of before) {
        const room = roomByNumber.get(h.roomNumber!);
        if (room && room.typeCode === row.roomType && !heldRoomIds.has(room.id) && !unclaimedActiveRoomIds.has(room.id)) { returningRoomNumber = room.number; break; }
      }
    }
    const top = candidates.filter(c => c.reason === candidates[0]?.reason);
    return {
      confirmNumber: row.confirmNumber,
      displayName: maskName(row.guestName),
      roomType: row.roomType,
      arrive: row.arrive,
      depart: row.depart,
      nights: row.nights,
      candidates,
      suggestedRoomId: reportRoom ? reportRoom.id : inherited ? inherited.id : top.length === 1 ? top[0].id : null,
      reportRoomId: reportRoom?.id ?? null,
      inheritedRoomId: inherited?.id ?? null,
      inheritedRoomNumber: inherited?.number ?? null,
      returningRoomNumber,
    };
  });

  const inReport = new Set(rows.map(r => r.confirmNumber));
  const reportSpans = rows.map(r => ({ roomId: planned.get(r.confirmNumber)?.id ?? inherit.get(r.confirmNumber)?.id, from: r.arrive, to: r.depart }));
  const absent: PreviewAbsent[] = active
    .filter(r => !claimed.has(r.id) && !(r.confirmationNumber && (inReport.has(r.confirmationNumber) || cancelled.has(r.confirmationNumber)))
      && (r.status === 'CHECKED_IN' || r.checkIn <= reportDate))
    .map(r => ({
      reservationId: r.id,
      roomNumber: r.roomNumber,
      checkIn: r.checkIn,
      checkOut: r.checkOut,
      status: r.status,
      hadConfirmNumber: !!r.confirmationNumber,
      probablyPendingRow: !r.confirmationNumber && unmatched.some(u => !u.roomNumber && key(u.arrive, u.depart, u.roomType) === key(r.checkIn, r.checkOut, r.roomTypeCode)),
      conflictsWithReport: reportSpans.some(s => s.roomId === r.roomId && overlaps(s.from, s.to, r.checkIn, r.checkOut)),
    }));

  const cancelledActive: PreviewCancelledActive[] = reservations
    .filter(r => r.confirmationNumber && cancelled.has(r.confirmationNumber) && [...ACTIVE, 'TENTATIVE'].includes(r.status))
    .map(r => ({ reservationId: r.id, roomNumber: r.roomNumber, checkIn: r.checkIn, checkOut: r.checkOut }));

  rows.filter(r => r.rooms !== 1).forEach(r => warnings.push(`Confirm ${r.confirmNumber} books ${r.rooms} rooms; multi-room reservations need to be handled by hand.`));
  rows.filter(r => !rooms.some(x => x.typeCode === r.roomType)).forEach(r =>
    warnings.push(`Confirm ${r.confirmNumber}: room type ${r.roomType} does not exist in HotelOS, so no rooms can be suggested.`));

  const existingStatus = new Map(reservations.map(r => [r.id, r.status]));
  const matchedBy = new Map(matched.map(m => [m.confirmNumber, m]));
  const newBy = new Map(newStays.map(s => [s.confirmNumber, s]));
  const stays: PreviewStayRow[] = rows.map(row => {
    const state = stateOf.get(row.confirmNumber)!;
    const m = matchedBy.get(row.confirmNumber);
    const n = newBy.get(row.confirmNumber);
    const room = planned.get(row.confirmNumber) ?? inherit.get(row.confirmNumber) ?? null;
    return {
      confirmNumber: row.confirmNumber,
      displayName: maskName(row.guestName),
      roomType: row.roomType,
      arrive: row.arrive,
      depart: row.depart,
      nights: row.nights,
      stage: row.stage,
      state,
      autoRoomId: room?.id ?? null,
      source: room ? sourceOf.get(row.confirmNumber) ?? null : null,
      suggestedRoomId: n?.suggestedRoomId ?? room?.id ?? null,
      returningRoomNumber: n?.returningRoomNumber ?? null,
      candidates: n?.candidates ?? [],
      previousRoomNumber: m?.previousRoomNumber ?? null,
      conflict: m?.conflict ?? null,
      changes: m?.changes ?? [],
    };
  });

  return {
    reportDate,
    totals: {
      rows: rows.length,
      matched: matched.length,
      linkedByDates: legacyLinks.length,
      needRoom: newStays.filter(s => !s.reportRoomId && !s.inheritedRoomId).length,
      turnovers: turnovers.length,
      absent: absent.length,
      cancelled: cancelled.size,
    },
    matched,
    legacyLinks,
    newStays,
    stays,
    turnovers,
    absent,
    cancelledActive,
    roomStatusFixes: planRoomStatusSync(
      stays.flatMap(st => {
        const room = st.autoRoomId;
        const m = matchedBy.get(st.confirmNumber);
        if (!room || m?.conflict) return [];
        const row = rows.find(r => r.confirmNumber === st.confirmNumber)!;
        const exStatus = m ? existingStatus.get(m.reservationId) : undefined;
        const status = m ? mergeStatus(exStatus ?? 'CONFIRMED', targetStatus(row, reportDate)) : targetStatus(row, reportDate);
        return [{ roomId: room, arrive: row.arrive, depart: row.depart, status }];
      }),
      rooms,
      reportDate,
    ),
    warnings,
  };
}

export interface RoomStatusFix { roomId: string; roomNumber: string; from: string; to: string; housekeepingStatus: 'CLEAN' | 'DIRTY' }

const DIRTY_VACANT_LIKE = ['DIRTY_VACANT', 'CHECKOUT_PENDING'];
const CLEAN_VACANT_LIKE = ['CLEAN_VACANT', 'INSPECTED_READY'];

// Brings room statuses in line with what the report says about who is in the room.
// Only clearly contradictory statuses are changed; out of service/order, do-not-disturb, maintenance and
// rooms being cleaned are never touched.
export function planRoomStatusSync(stays: { roomId: string; arrive: string; depart: string; status: string }[], rooms: RoomInfo[], reportDate: string): RoomStatusFix[] {
  const roomById = new Map(rooms.map(r => [r.id, r]));
  const byRoom = new Map<string, typeof stays>();
  stays.forEach(s => byRoom.set(s.roomId, [...(byRoom.get(s.roomId) ?? []), s]));
  const fixes: RoomStatusFix[] = [];
  for (const [roomId, list] of byRoom) {
    const room = roomById.get(roomId);
    if (!room || room.outOfOrder) continue;
    const inHouse = list.filter(s => s.status === 'CHECKED_IN' && s.arrive <= reportDate && s.depart > reportDate);
    const fix = (to: string, hk: 'CLEAN' | 'DIRTY') => fixes.push({ roomId, roomNumber: room.number, from: room.status, to, housekeepingStatus: hk });
    if (inHouse.length) {
      if (DIRTY_VACANT_LIKE.includes(room.status) && inHouse.some(s => s.arrive < reportDate)) fix('OCCUPIED_SERVICE_REQUIRED', 'DIRTY');
      else if (CLEAN_VACANT_LIKE.includes(room.status)) fix('OCCUPIED_CLEAN', 'CLEAN');
    } else if (list.some(s => s.status === 'CHECKED_OUT' && s.depart <= reportDate) && ['OCCUPIED_CLEAN', 'OCCUPIED_SERVICE_REQUIRED'].includes(room.status)) {
      fix('CHECKOUT_PENDING', 'DIRTY');
    }
  }
  return fixes;
}
