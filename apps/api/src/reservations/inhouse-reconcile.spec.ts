import { reconcile, maskName, targetStatus, mergeStatus, planRoomStatusSync, ExistingReservation, RoomInfo } from './inhouse-reconcile';
import { SummaryRow } from './inhouse-summary-parser';

const TODAY = '2026-12-15';
const row = (confirm: string, name: string, arrive: string, depart: string, type = 'NK1'): SummaryRow => ({
  guestName: name, arrive, depart, nights: Math.round((Date.parse(depart) - Date.parse(arrive)) / 86_400_000),
  rooms: 1, roomType: type, adults: 1, children: 0, confirmNumber: confirm, itineraryNumber: null, roomNumber: null, stage: null,
});
const room = (id: string, number: string, typeCode: string, status = 'OCCUPIED_CLEAN'): RoomInfo => ({ id, number, typeCode, status });
const res = (id: string, roomId: string, roomNumber: string, checkIn: string, checkOut: string, over: Partial<ExistingReservation> = {}): ExistingReservation => ({
  id, roomId, roomNumber, roomTypeCode: 'NK1', confirmationNumber: null, checkIn, checkOut, status: 'CHECKED_IN', ...over,
});

describe('reconcile', () => {
  it('matches by confirmation number and flags changed dates', () => {
    const out = reconcile({
      rows: [row('C1', 'Doe, Jane', '2026-12-10', '2026-12-18')],
      reportDate: TODAY,
      reservations: [res('r1', 'a', '101', '2026-12-10', '2026-12-17', { confirmationNumber: 'C1' })],
      rooms: [room('a', '101', 'NK1')],
    });
    expect(out.matched[0]).toMatchObject({ reservationId: 'r1', roomNumber: '101', changes: ['dates'] });
    expect(out.newStays).toEqual([]);
  });

  it('pairs an untagged reservation only when dates and room type are unique on both sides', () => {
    const out = reconcile({
      rows: [row('C1', 'A, A', '2026-12-10', '2026-12-18')],
      reportDate: TODAY,
      reservations: [res('r1', 'a', '101', '2026-12-10', '2026-12-18')],
      rooms: [room('a', '101', 'NK1')],
    });
    expect(out.legacyLinks).toEqual([{ confirmNumber: 'C1', reservationId: 'r1', roomNumber: '101' }]);
  });

  it('does not guess when several stays share dates and type, and offers those rooms as candidates', () => {
    const out = reconcile({
      rows: [row('C1', 'A, A', '2026-12-10', '2026-12-18'), row('C2', 'B, B', '2026-12-10', '2026-12-18')],
      reportDate: TODAY,
      reservations: [res('r1', 'a', '101', '2026-12-10', '2026-12-18'), res('r2', 'b', '102', '2026-12-10', '2026-12-18')],
      rooms: [room('a', '101', 'NK1'), room('b', '102', 'NK1')],
    });
    expect(out.legacyLinks).toEqual([]);
    expect(out.newStays).toHaveLength(2);
    expect(out.newStays[0].candidates.map(c => c.number).sort()).toEqual(['101', '102']);
    expect(out.newStays[0].suggestedRoomId).toBeNull();
  });

  it('suggests the only occupied room of that type that has no reservation', () => {
    const out = reconcile({
      rows: [row('C1', 'A, A', '2026-12-12', '2026-12-20', 'NQQ1')],
      reportDate: TODAY,
      reservations: [],
      rooms: [room('a', '201', 'NQQ1'), room('b', '202', 'NQQ1', 'CLEAN_VACANT')],
    });
    expect(out.newStays[0].suggestedRoomId).toBe('a');
  });

  it('never offers a room that already holds a known stay', () => {
    const out = reconcile({
      rows: [row('C9', 'A, A', '2026-12-12', '2026-12-20')],
      reportDate: TODAY,
      reservations: [res('r1', 'a', '101', '2026-12-01', '2026-12-30', { confirmationNumber: 'OTHER' })],
      rooms: [room('a', '101', 'NK1'), room('b', '102', 'NK1')],
    });
    expect(out.newStays[0].candidates.map(c => c.id)).toEqual(['b']);
  });

  it('detects a same-guest same-day turnover, inherits the room, and never exceeds 0.75 confidence', () => {
    const out = reconcile({
      rows: [row('OUT', 'Nolan, Peter', '2026-12-10', TODAY), row('IN', 'NOLAN, PETER', TODAY, '2026-12-22')],
      reportDate: TODAY,
      reservations: [res('r1', 'a', '305', '2026-12-10', TODAY, { confirmationNumber: 'OUT' })],
      rooms: [room('a', '305', 'NK1')],
    });
    expect(out.turnovers).toHaveLength(1);
    expect(out.turnovers[0]).toMatchObject({ departingConfirm: 'OUT', arrivingConfirm: 'IN', confidence: 0.75, roomNumber: '305' });
    expect(out.newStays[0]).toMatchObject({ confirmNumber: 'IN', inheritedRoomId: 'a', suggestedRoomId: 'a' });
  });

  it('does not treat different guests as a turnover', () => {
    const out = reconcile({
      rows: [row('OUT', 'Doe, Jane', '2026-12-10', TODAY), row('IN', 'Roe, Rick', TODAY, '2026-12-22')],
      reportDate: TODAY, reservations: [], rooms: [],
    });
    expect(out.turnovers).toEqual([]);
  });

  it('lists reservations missing from the report as possibly gone', () => {
    const out = reconcile({
      rows: [],
      reportDate: TODAY,
      reservations: [res('r1', 'a', '101', '2026-12-10', '2026-12-18'), res('r2', 'b', '102', '2026-12-10', '2026-12-18', { status: 'CONFIRMED' })],
      rooms: [room('a', '101', 'NK1'), room('b', '102', 'NK1')],
    });
    expect(out.absent.map(a => a.reservationId)).toEqual(['r1', 'r2']);
  });

  it('marks an absent reservation that shares dates and type with a pending row as probably that stay', () => {
    const out = reconcile({
      rows: [row('C1', 'A, A', '2026-12-10', '2026-12-18'), row('C2', 'B, B', '2026-12-10', '2026-12-18')],
      reportDate: TODAY,
      reservations: [res('r1', 'a', '101', '2026-12-10', '2026-12-18'), res('r2', 'b', '102', '2026-12-10', '2026-12-18'), res('r3', 'c', '103', '2026-12-01', '2026-12-16')],
      rooms: [room('a', '101', 'NK1'), room('b', '102', 'NK1'), room('c', '103', 'NK1')],
    });
    expect(out.absent.find(a => a.reservationId === 'r1')?.probablyPendingRow).toBe(true);
    expect(out.absent.find(a => a.reservationId === 'r3')?.probablyPendingRow).toBe(false);
  });

  it('does not offer the room of a matched stay even when its stored dates ended before the report date', () => {
    const out = reconcile({
      rows: [row('C1', 'A, A', '2026-11-24', '2026-12-21'), row('C2', 'B, B', '2026-12-12', '2026-12-20')],
      reportDate: TODAY,
      reservations: [res('r1', 'a', '160', '2026-11-24', '2026-12-14', { confirmationNumber: 'C1' })],
      rooms: [room('a', '160', 'NK1'), room('b', '161', 'NK1')],
    });
    expect(out.newStays[0].candidates.map(c => c.id)).toEqual(['b']);
  });

  it('keeps a reservation HotelOS marked checked-out unchanged and says so', () => {
    const out = reconcile({
      rows: [row('C1', 'A, A', '2026-12-10', '2026-12-18')],
      reportDate: TODAY,
      reservations: [res('r1', 'a', '101', '2026-12-10', '2026-12-18', { confirmationNumber: 'C1', status: 'CHECKED_OUT' })],
      rooms: [room('a', '101', 'NK1')],
    });
    expect(out.matched[0].conflict).toContain('left unchanged');
  });

  it('masks guest names to last name and first initial', () => {
    expect(maskName('Doe, Jane')).toBe('Doe, J.');
    expect(maskName('CON CONSTRUCTION, I')).toBe('CON CONSTRUCTION, I.');
  });
});

describe('reconcile with a report that has room numbers', () => {
  const gl = (confirm: string, name: string, arrive: string, depart: string, roomNumber: string | null, stage: SummaryRow['stage'] = 'IN_HOUSE', type = 'NK1'): SummaryRow => ({
    ...row(confirm, name, arrive, depart, type), roomNumber, stage,
  });
  const rooms = [room('r101', '101', 'NK1'), room('r102', '102', 'NK1'), room('r103', '103', 'NK1'), room('r142', '142', 'NK1')];

  it('uses the report room for a stay HotelOS has never seen', () => {
    const out = reconcile({ rows: [gl('C1', 'Doe, Jane', '2026-12-10', '2026-12-17', '101')], reportDate: TODAY, reservations: [], rooms });
    expect(out.stays[0]).toMatchObject({ state: 'NEW', autoRoomId: 'r101', source: 'REPORT' });
    expect(out.totals.needRoom).toBe(0);
  });

  it('leaves a stay without a room for a person to place, suggesting only rooms that are free', () => {
    const out = reconcile({
      rows: [gl('C1', 'Doe, Jane', TODAY, '2026-12-20', null, 'NONE'), gl('C2', 'Roe, Rick', '2026-12-10', '2026-12-17', '101')],
      reportDate: TODAY, reservations: [], rooms: [room('r101', '101', 'NK1', 'CLEAN_VACANT'), room('r102', '102', 'NK1', 'CLEAN_VACANT')],
    });
    const stay = out.stays.find(s => s.confirmNumber === 'C1')!;
    expect(stay.autoRoomId).toBeNull();
    expect(stay.candidates.map(c => c.number)).toEqual(['102']);
    expect(out.totals.needRoom).toBe(1);
  });

  it('moves a known reservation to the room the report shows', () => {
    const out = reconcile({
      rows: [gl('C1', 'Doe, Jane', '2026-12-10', '2026-12-17', '102')],
      reportDate: TODAY,
      reservations: [res('r1', 'r101', '101', '2026-12-10', '2026-12-17', { confirmationNumber: 'C1' })],
      rooms,
    });
    expect(out.matched[0]).toMatchObject({ changes: ['room'], previousRoomNumber: '101', roomNumber: '102', reportRoomId: 'r102' });
  });

  it('adopts an untagged reservation in the same room with the same dates', () => {
    const out = reconcile({
      rows: [gl('C1', 'Doe, Jane', '2026-12-10', '2026-12-17', '101')],
      reportDate: TODAY,
      reservations: [res('r1', 'r101', '101', '2026-12-10', '2026-12-17')],
      rooms,
    });
    expect(out.legacyLinks).toEqual([{ confirmNumber: 'C1', reservationId: 'r1', roomNumber: '101' }]);
    expect(out.stays[0].state).toBe('LINKED');
  });

  it('treats the same guest leaving and arriving in the same room as a stayover', () => {
    const out = reconcile({
      rows: [gl('OUT', 'Nolan, Peter', '2026-12-10', TODAY, '103', 'CHECKED_OUT'), gl('IN', 'Nolan, Peter', TODAY, '2026-12-22', '103')],
      reportDate: TODAY, reservations: [], rooms,
    });
    expect(out.turnovers[0]).toMatchObject({ sameRoom: true, confidence: 0.85, roomNumber: '103', arrivingRoomNumber: '103' });
  });

  it('treats the same guest in two different rooms as a room move, not a stayover', () => {
    const out = reconcile({
      rows: [gl('OUT', 'Nolan, Peter', '2026-12-10', TODAY, '103', 'CHECKED_OUT'), gl('IN', 'Nolan, Peter', TODAY, '2026-12-22', '142')],
      reportDate: TODAY, reservations: [], rooms,
    });
    expect(out.turnovers[0]).toMatchObject({ sameRoom: false, confidence: 0, roomNumber: '103', arrivingRoomNumber: '142' });
  });

  it('checks a reservation in from the report stage but never moves one backwards', () => {
    const rows = [gl('C1', 'Doe, Jane', '2026-12-10', '2026-12-17', '101', 'IN_HOUSE'), gl('C2', 'Roe, Rick', TODAY, '2026-12-17', '102', 'PRE_ARRIVAL')];
    const out = reconcile({
      rows, reportDate: TODAY, rooms,
      reservations: [
        res('r1', 'r101', '101', '2026-12-10', '2026-12-17', { confirmationNumber: 'C1', status: 'CONFIRMED' }),
        res('r2', 'r102', '102', TODAY, '2026-12-17', { confirmationNumber: 'C2', status: 'CHECKED_IN' }),
      ],
    });
    expect(out.matched.find(m => m.confirmNumber === 'C1')).toMatchObject({ newStatus: 'CHECKED_IN', changes: ['status'] });
    expect(out.matched.find(m => m.confirmNumber === 'C2')).toMatchObject({ newStatus: null, changes: [] });
    expect(targetStatus({ stage: 'CHECKED_OUT', arrive: TODAY }, TODAY)).toBe('CHECKED_OUT');
    expect(mergeStatus('CHECKED_IN', 'CONFIRMED')).toBe('CHECKED_IN');
  });

  it('lists reservations HotelOS holds as active that the report cancelled, and ignores the cancelled rows themselves', () => {
    const out = reconcile({
      rows: [], cancelled: ['GONE'], reportDate: TODAY, rooms,
      reservations: [res('r1', 'r101', '101', '2026-12-15', '2026-12-18', { confirmationNumber: 'GONE', status: 'CONFIRMED' })],
    });
    expect(out.cancelledActive.map(c => c.reservationId)).toEqual(['r1']);
    expect(out.absent).toEqual([]);
  });

  it('flags an old reservation sitting in a room the report gives to someone else', () => {
    const out = reconcile({
      rows: [gl('C1', 'Doe, Jane', '2026-12-12', '2026-12-20', '101')],
      reportDate: TODAY,
      reservations: [res('old', 'r101', '101', '2026-12-01', '2026-12-18', { confirmationNumber: 'OTHER' })],
      rooms,
    });
    expect(out.absent.find(a => a.reservationId === 'old')?.conflictsWithReport).toBe(true);
  });
});

describe('planRoomStatusSync', () => {
  const rooms = (status: string) => [room('a', '102', 'RM2', status)];
  const stay = (arrive: string, depart: string, status: string) => [{ roomId: 'a', arrive, depart, status }];

  it('marks a dirty/vacant room occupied when its guest arrived earlier and is still checked in', () => {
    expect(planRoomStatusSync(stay('2026-12-07', '2026-12-19', 'CHECKED_IN'), rooms('DIRTY_VACANT'), TODAY))
      .toEqual([{ roomId: 'a', roomNumber: '102', from: 'DIRTY_VACANT', to: 'OCCUPIED_SERVICE_REQUIRED', housekeepingStatus: 'DIRTY' }]);
  });

  it('marks a clean vacant room occupied once its guest is checked in', () => {
    expect(planRoomStatusSync(stay(TODAY, '2026-12-19', 'CHECKED_IN'), rooms('INSPECTED_READY'), TODAY)[0]).toMatchObject({ to: 'OCCUPIED_CLEAN' });
  });

  it('leaves a dirty room alone when the guest only arrived today (the previous guest may not be cleaned yet)', () => {
    expect(planRoomStatusSync(stay(TODAY, '2026-12-19', 'CHECKED_IN'), rooms('DIRTY_VACANT'), TODAY)).toEqual([]);
  });

  it('marks an occupied room checkout-pending after its guest checked out', () => {
    expect(planRoomStatusSync(stay('2026-12-10', TODAY, 'CHECKED_OUT'), rooms('OCCUPIED_CLEAN'), TODAY)[0]).toMatchObject({ to: 'CHECKOUT_PENDING' });
  });

  it('never touches out of service, do-not-disturb or rooms being cleaned', () => {
    for (const st of ['OUT_OF_ORDER', 'OUT_OF_SERVICE', 'DO_NOT_DISTURB', 'CLEANING_IN_PROGRESS', 'MAINTENANCE_REQUIRED']) {
      expect(planRoomStatusSync(stay('2026-12-07', '2026-12-19', 'CHECKED_IN'), rooms(st), TODAY)).toEqual([]);
    }
  });

  it('does not mark a room checkout-pending when a new guest is checked in', () => {
    const both = [...stay('2026-12-10', TODAY, 'CHECKED_OUT'), ...stay(TODAY, '2026-12-20', 'CHECKED_IN')];
    expect(planRoomStatusSync(both, rooms('OCCUPIED_CLEAN'), TODAY)).toEqual([]);
  });

  describe('same-guest questions', () => {
    const rowIn = (confirm: string, name: string, arrive: string, depart: string, roomNumber: string, memberNumber: string | null = null): SummaryRow =>
      ({ ...row(confirm, name, arrive, depart, 'RM1'), roomNumber, memberNumber });
    const rooms = [room('r117', '117', 'RM1'), room('r118', '118', 'RM1')];

    it('asks about a name written in a different order, and about a shared first name only in the same room', () => {
      const out = reconcile({
        rows: [
          rowIn('A', 'HARPER, QUINN', '2026-12-10', '2026-12-12', '117'),
          rowIn('B', 'Quinn Harper', '2026-12-12', '2026-12-14', '117'),
          rowIn('C', 'Bennett, Quinn', '2026-12-14', '2026-12-15', '117'),
          rowIn('D', 'Reed, Alex', '2026-12-10', '2026-12-12', '118'),
          rowIn('E', 'Pike, Alex', '2026-12-12', '2026-12-13', '117'),
        ],
        reportDate: TODAY, reservations: [], rooms,
      });
      const by = Object.fromEntries(out.turnovers.map(t => [`${t.departingConfirm}>${t.arrivingConfirm}`, t]));
      expect(by['A>B']).toMatchObject({ level: 'LIKELY', sameRoom: true });
      expect(by['B>C']).toMatchObject({ level: 'POSSIBLE', sameRoom: true });
      // different rooms and only a first name in common: not worth a question
      expect(by['D>E']).toBeUndefined();
    });

    it('never reaches certainty, even with the same Rewards number, and notes different numbers', () => {
      const out = reconcile({
        rows: [
          rowIn('A', 'Walsh, Devon', '2026-12-10', '2026-12-12', '117', '100000004D'),
          rowIn('B', 'Walsh, D', '2026-12-12', '2026-12-14', '117', '100000004D'),
          rowIn('C', 'Walsh, Devon', '2026-12-14', '2026-12-15', '117', '999999999Z'),
        ],
        reportDate: TODAY, reservations: [], rooms,
      });
      const ab = out.turnovers.find(t => t.arrivingConfirm === 'B')!;
      const bc = out.turnovers.find(t => t.arrivingConfirm === 'C')!;
      expect(ab.level).toBe('STRONG');
      expect(ab.confidence).toBeLessThan(1);
      expect(bc.reasons).toContain('different Rewards numbers');
      expect(bc.confidence).toBeLessThan(ab.confidence);
    });

    it('hands back an earlier answer for the same two confirmations', () => {
      const out = reconcile({
        rows: [rowIn('A', 'Doe, Jane', '2026-12-10', '2026-12-12', '117'), rowIn('B', 'Doe, Jane', '2026-12-12', '2026-12-14', '117')],
        reportDate: TODAY, reservations: [], rooms,
        priorDecisions: new Map([['A|B', 'DIFFERENT' as const]]),
      });
      expect(out.turnovers[0].priorDecision).toBe('DIFFERENT');
    });

    it('suggests the room a returning guest stayed in before, as a hint only, and only if it is free and the right type', () => {
      const base = { confirmNumber: 'H1', nameKey: 'jane roe', member: null, roomNumber: '118', arrive: '2026-11-01', depart: '2026-11-03' };
      const out = reconcile({
        rows: [{ ...row('N1', 'Roe, Jane', '2026-12-16', '2026-12-18', 'RM1'), roomNumber: null }],
        reportDate: TODAY, reservations: [], rooms,
        history: [base, { ...base, confirmNumber: 'H2', nameKey: 'other person', roomNumber: '117' }],
      });
      expect(out.newStays[0].returningRoomNumber).toBe('118');
      expect(out.newStays[0].suggestedRoomId).not.toBe('r118');
    });
  });
});
