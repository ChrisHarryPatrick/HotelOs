import { planWeek, assignBlocks, mergeLinkedReservations, totalServicesForStay, PlannerInput, PlannerStay } from './housekeeping-planner';

const days = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'];

function stay(id: string, roomId: string, nights: number | null, arrivalIdx: number, extra: Partial<PlannerStay> = {}): PlannerStay {
  const departIdx = nights === null ? 99 : arrivalIdx + nights;
  return {
    id,
    roomId,
    nights,
    flags: days.map((_, j) => j > arrivalIdx && j < departIdx),
    servicesDone: 0,
    lastServiceIdx: arrivalIdx,
    stayoverDaysLeft: nights === null ? 99 : Math.max(0, departIdx - Math.max(arrivalIdx + 1, 0)),
    ...extra,
  };
}

function build(stays: PlannerStay[], hk: number[], checkouts: number[] = []): PlannerInput {
  const rooms = [...new Set(stays.map(s => s.roomId))].map((id, i) => ({ id, number: String(101 + i) }));
  const checkoutRoomIdsByDay = days.map((_, d) => Array.from({ length: checkouts[d] ?? 0 }, (_, k) => `co-${d}-${k}`));
  return {
    days,
    rooms: [...rooms, ...checkoutRoomIdsByDay.flat().map((id, i) => ({ id, number: String(300 + i) }))],
    checkoutRoomIdsByDay,
    stays,
    day0ServicedRoomIds: new Set(),
    housekeepersByDay: hk,
    manualCheckoutsByDay: days.map(() => undefined),
    checkoutMinutes: 35,
    stayoverMinutes: 20,
    shiftMinutes: 480,
    allowanceMinutes: 60,
  };
}

const steadyHk = [3, 3, 3, 3, 3, 3, 3];
const inHouse = (n: number) =>
  Array.from({ length: n }, (_, i) => stay(`s${i}`, `r${i}`, 14, -((i % 3) + 1), { servicesDone: 1 }));

describe('stay-length service rules', () => {
  it.each([
    [1, 0], [2, 0], [3, 1], [4, 2], [5, 2], [6, 3], [7, 3], [8, 3], [14, 6],
  ])('%i-night stay owes %i services', (nights, owed) => {
    expect(totalServicesForStay(nights)).toBe(owed);
  });

  it('1-2 night stays get no scheduled service and are marked on-request', () => {
    const plan = planWeek(build([stay('a', 'rA', 1, 0), stay('b', 'rB', 2, 0)], steadyHk));
    expect(plan.days.every(d => d.stayoverServiceCount === 0)).toBe(true);
    expect(plan.compliance.every(c => c.onRequestOnly && c.required === 0)).toBe(true);
    expect(plan.rotation.get('rB')).toContain('REQ');
  });

  it('3-night stay gets one service, on day 2 of the stay', () => {
    const plan = planWeek(build([stay('a', 'rA', 3, 0)], steadyHk));
    expect(plan.days.map(d => d.stayoverServiceCount)).toEqual([0, 1, 0, 0, 0, 0, 0]);
  });

  it('4-night stay gets two services', () => {
    const plan = planWeek(build([stay('a', 'rA', 4, 0)], steadyHk));
    expect(plan.compliance[0].required).toBe(2);
    expect(plan.compliance[0].planned).toBe(2);
  });

  it('5-night stay gets two services', () => {
    const plan = planWeek(build([stay('a', 'rA', 5, 0)], steadyHk));
    expect(plan.compliance[0].required).toBe(2);
    expect(plan.compliance[0].planned).toBe(2);
  });

  it.each([6, 7])('%i-night stay gets three services', nights => {
    const plan = planWeek(build([stay('a', 'rA', nights, 0)], steadyHk));
    expect(plan.compliance[0].planned).toBe(3);
  });

  it('8+ night stay gets at least 3 services in the 7-day week', () => {
    const plan = planWeek(build([stay('a', 'rA', 10, 0)], steadyHk));
    expect(plan.compliance[0].planned).toBeGreaterThanOrEqual(3);
  });

  it('does not re-service a stay whose quota was already met', () => {
    const plan = planWeek(build([stay('a', 'rA', 6, -3, { servicesDone: 3 })], steadyHk));
    expect(plan.compliance[0].required).toBe(0);
    expect(plan.days.every(d => d.stayoverServiceCount === 0)).toBe(true);
  });
});

describe('weekly rotation', () => {
  it('gives every in-house extended stay at least 3 services with no gap under 2 days', () => {
    const plan = planWeek(build(inHouse(60), steadyHk, [8, 6, 10, 5, 7, 9, 4]));
    expect(plan.compliance.filter(c => !c.met)).toEqual([]);
    for (const [roomId, row] of plan.rotation) {
      if (!roomId.startsWith('r')) continue;
      const idx = row.map((m, i) => (m === 'SO' ? i : -1)).filter(i => i >= 0);
      expect(idx.length).toBeGreaterThanOrEqual(3);
      for (let k = 1; k < idx.length; k++) expect(idx[k] - idx[k - 1]).toBeGreaterThanOrEqual(2);
    }
  });

  it('daily stayover target is eligible rooms x 3 / 7 rounded up', () => {
    const plan = planWeek(build(inHouse(60), steadyHk));
    expect(plan.days[0].stayoverTarget).toBe(Math.ceil((60 * 3) / 7));
  });

  it('spreads stayover work evenly across the week when staffing is steady', () => {
    const plan = planWeek(build(inHouse(60), steadyHk));
    const counts = plan.days.map(d => d.stayoverServiceCount);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(6);
  });

  it('defers optional stayovers on heavy checkout days instead of overloading', () => {
    const light = planWeek(build(inHouse(60), steadyHk));
    const heavy = planWeek(build(inHouse(60), steadyHk, [30]));
    expect(heavy.days[0].stayoverServiceCount).toBeLessThan(light.days[0].stayoverServiceCount);
  });

  it('keeps stayovers already tasked on day 0 on the list', () => {
    const input = build(inHouse(20), steadyHk);
    input.day0ServicedRoomIds = new Set(['r5']);
    expect(planWeek(input).days[0].stayoverServiceRoomIds).toContain('r5');
  });
});

describe('workload and alerts', () => {
  it('computes workload minutes and per-housekeeper averages', () => {
    const d = planWeek(build(inHouse(14), [2, 2, 2, 2, 2, 2, 2], [10])).days[0];
    expect(d.checkoutMinutes).toBe(10 * 35);
    expect(d.totalMinutes).toBe(d.checkoutMinutes + d.stayoverServiceCount * 20);
    expect(d.avgMinutesPerHousekeeper).toBe(Math.round(d.totalMinutes / 2));
  });

  it('flags overtime and how many extra housekeepers are needed', () => {
    const d = planWeek(build(inHouse(10), [2, 2, 2, 2, 2, 2, 2], [40])).days[0];
    expect(d.status).toBe('OVERTIME');
    expect(d.extraHousekeepersNeeded).toBeGreaterThan(0);
    expect(d.extraHoursNeeded).toBeGreaterThan(0);
  });

  it('flags a day with work but nobody scheduled', () => {
    expect(planWeek(build(inHouse(10), [0, 2, 2, 2, 2, 2, 2], [5])).days[0].status).toBe('NO_STAFF');
  });

  it('uses the typed stayover total for every day and skips room-level planning', () => {
    const input = build(inHouse(5), steadyHk, [4]);
    input.manualStayoversTotal = 60;
    const plan = planWeek(input);
    expect(plan.days[0].stayoverServiceCount).toBe(Math.ceil((60 * 3) / 7));
    expect(plan.compliance).toEqual([]);
  });
});

describe('assignBlocks', () => {
  const items = Array.from({ length: 30 }, (_, i) => ({ id: `i${i}`, number: String(100 + i), minutes: i % 3 === 0 ? 35 : 20 }));

  it('gives each housekeeper one contiguous room block with near-equal minutes', () => {
    const out = assignBlocks(items, [0, 0, 0]);
    const loads = [0, 0, 0];
    items.forEach(i => (loads[out.get(i.id)!] += i.minutes));
    expect(Math.max(...loads) - Math.min(...loads)).toBeLessThanOrEqual(35);
    const order = items.map(i => out.get(i.id)!);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('accounts for minutes a housekeeper already holds', () => {
    const out = assignBlocks(items.slice(0, 10), [200, 0]);
    expect(items.slice(0, 10).filter(i => out.get(i.id) === 1).length).toBeGreaterThan(5);
  });
});

describe('mergeLinkedReservations', () => {
  const r = (id: string, roomId: string, checkIn: string, checkOut: string, linked: string | null = null) => ({ id, roomId, checkIn, checkOut, linkedReservationId: linked });

  it('merges a same-room same-day turnover into one stay and drops the check-out', () => {
    const out = mergeLinkedReservations([r('a', 'r1', '2026-12-10', '2026-12-15'), r('b', 'r1', '2026-12-15', '2026-12-22', 'a')]);
    expect(out.stays).toEqual([{ id: 'b', roomId: 'r1', checkIn: '2026-12-10', checkOut: '2026-12-22', chainLength: 2 }]);
    expect(out.suppressedCheckoutIds.has('a')).toBe(true);
  });

  it('keeps separate stays when the link points at a different room or a different day', () => {
    const out = mergeLinkedReservations([
      r('a', 'r1', '2026-12-10', '2026-12-15'), r('b', 'r2', '2026-12-15', '2026-12-22', 'a'),
      r('c', 'r3', '2026-12-10', '2026-12-14'), r('d', 'r3', '2026-12-15', '2026-12-22', 'c'),
    ]);
    expect(out.stays).toHaveLength(4);
    expect(out.suppressedCheckoutIds.size).toBe(0);
  });

  it('follows a chain of turnovers', () => {
    const out = mergeLinkedReservations([r('a', 'r1', '2026-12-01', '2026-12-05'), r('b', 'r1', '2026-12-05', '2026-12-09', 'a'), r('c', 'r1', '2026-12-09', '2026-12-12', 'b')]);
    expect(out.stays).toEqual([{ id: 'c', roomId: 'r1', checkIn: '2026-12-01', checkOut: '2026-12-12', chainLength: 3 }]);
  });

  it('counts a merged stay by its combined nights for the service rules', () => {
    const merged = planWeek(build([stay('m', 'rM', 12, -5, { servicesDone: 2 })], steadyHk));
    expect(merged.compliance[0].required).toBeGreaterThanOrEqual(3);
  });
});

describe('rolling schedule for extended stays (plan re-computed every day)', () => {
  const week = Array.from({ length: 7 }, (_, i) => `d${i}`);

  function runDaily(prior: number[][], runDays: number) {
    const services: number[][] = prior.map(() => []);
    for (let t = 0; t < runDays; t++) {
      const stays: PlannerStay[] = prior.map((p, k) => {
        const all = [...p, ...services[k]].filter(x => x < t).map(x => x - t);
        const recent = all.filter(x => x >= -6);
        return {
          id: `s${k}`, roomId: `r${k}`, nights: 60, flags: week.map(() => true),
          servicesDone: all.length, lastServiceIdx: all.length ? Math.max(...all) : -10,
          stayoverDaysLeft: 99, recentServiceIdxs: recent,
        };
      });
      const plan = planWeek({
        days: week, rooms: prior.map((_, k) => ({ id: `r${k}`, number: String(101 + k) })), checkoutRoomIdsByDay: week.map(() => []),
        stays, day0ServicedRoomIds: new Set(), housekeepersByDay: week.map(() => 3), manualCheckoutsByDay: week.map(() => undefined),
        checkoutMinutes: 35, stayoverMinutes: 20, shiftMinutes: 480, allowanceMinutes: 60,
      });
      for (const id of plan.days[0].stayoverServiceRoomIds) services[Number(id.slice(1))].push(t);
    }
    return services;
  }

  it('gives a long stay at least 3 services in every 7 days, 2-3 days apart', () => {
    const prior = Array.from({ length: 12 }, (_, k) => [[-1, -3, -5], [-2, -4, -6], [-3, -5]][k % 3]);
    const services = runDaily(prior, 21);
    services.forEach((days, k) => {
      for (let w = 0; w + 6 < 21; w++) expect(days.filter(d => d >= w && d <= w + 6).length).toBeGreaterThanOrEqual(3);
      const full = [...prior[k].filter(x => x >= -6), ...days].sort((a, b) => a - b);
      for (let j = 1; j < full.length; j++) {
        expect(full[j] - full[j - 1]).toBeGreaterThanOrEqual(2);
        expect(full[j] - full[j - 1]).toBeLessThanOrEqual(3);
      }
    });
  });

  it('without recent history it keeps the one-window behaviour (3 services, 2+ days apart)', () => {
    const plan = planWeek(build(inHouse(12), steadyHk));
    for (const c of plan.compliance) expect(c.planned).toBeGreaterThanOrEqual(3);
  });
});

describe('what the daily assignment needs from the planner', () => {
  it('lists the stayovers owed today separately from the optional ones, and the two lists add up to the day', () => {
    const plan = planWeek(build(inHouse(12), steadyHk));
    for (const d of plan.days) {
      expect(d.forcedStayoverRoomIds.length).toBe(d.forcedStayoverCount);
      expect([...d.forcedStayoverRoomIds, ...d.optionalStayoverRoomIds].sort()).toEqual([...d.stayoverServiceRoomIds].sort());
      expect(d.forcedStayoverRoomIds.filter(id => d.optionalStayoverRoomIds.includes(id))).toEqual([]);
    }
  });

  it('paid rest breaks shorten the productive shift, so the same day reads as tighter', () => {
    const base = build([], [1, 1, 1, 1, 1, 1, 1], [12, 0, 0, 0, 0, 0, 0]);
    const plain = planWeek(base).days[0];
    const withBreaks = planWeek({ ...base, restBreakMinutes: 30 }).days[0];
    expect(plain.capacityMinutes).toBe(420);
    expect(withBreaks.capacityMinutes).toBe(390);
  });
});
