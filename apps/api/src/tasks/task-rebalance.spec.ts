import { planRebalance, RebalanceTask } from './task-rebalance';

const t = (room: string, emp: string | null, over: Partial<RebalanceTask> = {}): RebalanceTask => ({
  id: `t${room}`, roomNumber: room, status: emp ? 'ASSIGNED' : 'PENDING', assignedEmployeeId: emp, estimatedMinutes: 30, isLocked: false, pinned: false, ...over,
});
const apply = (tasks: RebalanceTask[], moves: { taskId: string; employeeId: string }[]) => {
  const m = new Map(moves.map(x => [x.taskId, x.employeeId]));
  return tasks.map(x => ({ room: x.roomNumber, emp: m.get(x.id) ?? x.assignedEmployeeId }));
};

describe('planRebalance', () => {
  it('turns interleaved assignments into two contiguous halves', () => {
    const rooms = ['102', '103', '105', '106', '108', '109', '111', '115', '116', '117', '118', '119'];
    const tasks = rooms.map((r, i) => t(r, i % 2 ? 'liz' : 'meghan'));
    const out = apply(tasks, planRebalance(tasks, ['meghan', 'liz']).moves);
    const switches = out.filter((x, i) => i > 0 && x.emp !== out[i - 1].emp).length;
    expect(switches).toBe(1);
    expect(out[0].emp).toBe('meghan');
    expect(out[out.length - 1].emp).toBe('liz');
    expect(out.filter(x => x.emp === 'meghan')).toHaveLength(6);
  });

  it('assigns unassigned tasks too', () => {
    const tasks = ['101', '102', '103', '104'].map(r => t(r, null));
    const { moves } = planRebalance(tasks, ['a', 'b']);
    expect(moves).toHaveLength(4);
    expect(apply(tasks, moves).map(x => x.emp)).toEqual(['a', 'a', 'b', 'b']);
  });

  it('leaves started, finished, locked and hand-assigned tasks alone and counts them as load', () => {
    const tasks = [
      t('101', 'b', { status: 'IN_PROGRESS' }),
      t('102', 'b', { status: 'COMPLETED' }),
      t('103', 'a', { pinned: true }),
      t('104', 'a', { isLocked: true }),
      t('105', null), t('106', null), t('107', null), t('108', null),
    ];
    const { moves, movable } = planRebalance(tasks, ['a', 'b']);
    expect(movable).toBe(4);
    expect(moves.every(m => !['t101', 't102', 't103', 't104'].includes(m.taskId))).toBe(true);
    // a and b each already hold 60 minutes, so the four open rooms split evenly
    const out = apply(tasks, moves).filter(x => ['105', '106', '107', '108'].includes(x.room)).map(x => x.emp);
    expect(out).toEqual(['a', 'a', 'b', 'b']);
  });

  it('makes no changes when nothing is out of order', () => {
    const tasks = [t('101', 'a'), t('102', 'a'), t('103', 'b'), t('104', 'b')];
    expect(planRebalance(tasks, ['a', 'b']).moves).toEqual([]);
  });

  it('does nothing without housekeepers', () => {
    expect(planRebalance([t('101', null)], [])).toEqual({ moves: [], movable: 0, overLimit: [] });
  });
});

describe('planRebalance with a shift limit', () => {
  const mk = (n: string, minutes: number, extra: Partial<RebalanceTask> = {}): RebalanceTask => ({ id: n, roomNumber: n, status: 'PENDING', assignedEmployeeId: null, estimatedMinutes: minutes, isLocked: false, pinned: false, floor: 1, ...extra });
  it('counts what a finished stayover really took, so freed time is given to the next rooms', () => {
    // Ann finished a stayover estimated at 18 but only 12 (partial service); Bea holds 396 of finished work
    const tasks = [
      mk('101', 18, { status: 'COMPLETED', assignedEmployeeId: 'ann', liveMinutes: 12 }),
      mk('102', 396, { status: 'COMPLETED', assignedEmployeeId: 'bea' }),
      mk('201', 30), mk('202', 30), mk('203', 30),
    ];
    const r = planRebalance(tasks, ['ann', 'bea'], 25, { limit: 420, floorPenalty: 5 });
    const byEmployee = (id: string) => r.moves.filter(m => m.employeeId === id).length;
    expect(byEmployee('ann')).toBe(3);
    expect(byEmployee('bea')).toBe(0);
    expect(r.overLimit).toEqual([]);
  });
  it('names who is still over the limit when the day does not fit', () => {
    const r = planRebalance([mk('101', 300), mk('102', 300)], ['ann'], 25, { limit: 420, floorPenalty: 5 });
    expect(r.overLimit).toEqual(['ann']);
    expect(r.moves).toHaveLength(2);
  });
});
