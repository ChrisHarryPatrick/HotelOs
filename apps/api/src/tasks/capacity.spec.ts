import { assignWithCapacity, chooseDeferrals, loadOf } from './capacity';

const rooms = (spec: [string, number, number | null][]) => spec.map(([number, minutes, floor]) => ({ id: number, number, minutes, floor }));
const sum = (a: { minutes: number }[]) => a.reduce((s, x) => s + x.minutes, 0);

describe('assignWithCapacity', () => {
  it('keeps the existing balanced, contiguous runs when nobody is over', () => {
    const items = rooms([['101', 30, 1], ['102', 30, 1], ['103', 30, 1], ['104', 30, 1]]);
    const r = assignWithCapacity(items, [{ minutes: 0, floors: [] }, { minutes: 0, floors: [] }], 420, 5);
    expect(r.over).toEqual([]);
    expect([...r.owner.entries()].sort()).toEqual([['101', 0], ['102', 0], ['103', 1], ['104', 1]]);
  });

  it('moves a room across when one person would be over the limit with the extra floor charge', () => {
    const items = rooms([
      ...Array.from({ length: 13 }, (_, i) => [`1${String(i).padStart(2, '0')}`, 30, 1] as [string, number, number]),
      ['201', 30, 2], ['202', 30, 2],
    ]);
    const r = assignWithCapacity(items, [{ minutes: 0, floors: [] }, { minutes: 0, floors: [] }], 420, 5);
    expect(r.over).toEqual([]);
    for (const l of r.loads) expect(l).toBeLessThanOrEqual(420);
  });

  it('keeps every person on a contiguous run of room numbers', () => {
    const items = rooms(Array.from({ length: 20 }, (_, i) => [String(101 + i), 28, 1] as [string, number, number]));
    const r = assignWithCapacity(items, [{ minutes: 0, floors: [] }, { minutes: 100, floors: [1] }, { minutes: 0, floors: [] }], 420, 5);
    const seq = items.map(i => r.owner.get(i.id)!);
    expect(seq).toEqual([...seq].sort((a, b) => a - b));
  });

  it('counts what a person already holds', () => {
    const items = rooms([['101', 60, 1], ['102', 60, 1]]);
    const r = assignWithCapacity(items, [{ minutes: 400, floors: [1] }, { minutes: 0, floors: [] }], 420, 5);
    expect(r.owner.get('101')).toBe(1);
    expect(r.owner.get('102')).toBe(1);
    expect(r.over).toEqual([]);
  });

  it('reports who stays over the limit when the day simply does not fit, and still assigns every room', () => {
    const items = rooms(Array.from({ length: 10 }, (_, i) => [String(101 + i), 100, 1] as [string, number, number]));
    const r = assignWithCapacity(items, [{ minutes: 0, floors: [] }, { minutes: 0, floors: [] }], 420, 5);
    expect(r.owner.size).toBe(10);
    expect(r.over.length).toBeGreaterThan(0);
    expect(r.loads[0] + r.loads[1]).toBe(1000);
  });

  it('handles no housekeepers', () => {
    expect(assignWithCapacity(rooms([['101', 30, 1]]), [], 420, 5).owner.size).toBe(0);
  });
});

describe('loadOf', () => {
  it('adds 5 minutes for each floor after the first and ignores rooms without a floor', () => {
    expect(loadOf(100, [1, 1, 2, 3], 5)).toBe(110);
    expect(loadOf(100, [null, 2], 5)).toBe(100);
  });
});

describe('chooseDeferrals', () => {
  const later = [{ id: 'a', minutes: 20 }, { id: 'b', minutes: 20 }, { id: 'c', minutes: 20 }];
  it('defers nothing when everything fits', () => expect(chooseDeferrals(800, 840, later)).toEqual({ deferredIds: [], overtimeMinutes: 0 }));
  it('defers the lowest priority stayovers first, only as many as needed', () => {
    expect(chooseDeferrals(850, 840, later)).toEqual({ deferredIds: ['c'], overtimeMinutes: 0 });
    expect(chooseDeferrals(880, 840, later)).toEqual({ deferredIds: ['c', 'b'], overtimeMinutes: 0 });
  });
  it('flags the rest as overtime when deferring is not enough, because check-outs stay', () => {
    expect(chooseDeferrals(1000, 840, later)).toEqual({ deferredIds: ['c', 'b', 'a'], overtimeMinutes: 100 });
  });
  it('flags overtime when nothing can be deferred', () => expect(chooseDeferrals(900, 840, [])).toEqual({ deferredIds: [], overtimeMinutes: 60 }));
});
