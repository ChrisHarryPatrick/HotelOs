import { MergeableTask, duplicateKey, mergeNotes, planMerges } from './task-merge';

const day = new Date('2026-12-15T00:00:00.000Z');
const mk = (o: Partial<MergeableTask>): MergeableTask => ({
  id: 'x', type: 'CLEANING_STAYOVER', status: 'ASSIGNED', priority: 'NORMAL', roomId: 'r101', areaId: null, assignedEmployeeId: null,
  description: null, estimatedMinutes: null, scheduledFor: day, createdAt: new Date('2026-12-15T10:00:00Z'), ...o,
});

describe('mergeNotes', () => {
  it('keeps each note once, ignoring case and spacing', () => expect(mergeNotes(['towels', ' Towels ', null, 'extra  pillows'])).toBe('towels\nextra pillows'));
  it('returns null when there is nothing to say', () => expect(mergeNotes([null, '  ', undefined])).toBeNull());
});

describe('duplicateKey', () => {
  it('is the same for the same room, type and day', () => expect(duplicateKey(mk({}))).toBe(duplicateKey(mk({ id: 'y' }))));
  it('differs by type, room or day', () => {
    const k = duplicateKey(mk({}));
    expect(duplicateKey(mk({ type: 'CLEANING_CHECKOUT' }))).not.toBe(k);
    expect(duplicateKey(mk({ roomId: 'r102' }))).not.toBe(k);
    expect(duplicateKey(mk({ scheduledFor: new Date('2026-12-16T00:00:00Z') }))).not.toBe(k);
  });
  it('is null without a place or a day', () => {
    expect(duplicateKey(mk({ roomId: null, areaId: null }))).toBeNull();
    expect(duplicateKey(mk({ scheduledFor: null }))).toBeNull();
  });
});

describe('planMerges', () => {
  it('combines two open tasks for one room into one, joining the notes and keeping the higher priority', () => {
    const plans = planMerges([
      mk({ id: 'a', description: 'towels', createdAt: new Date('2026-12-15T09:00:00Z') }),
      mk({ id: 'b', description: 'Towels', priority: 'LOW' }),
      mk({ id: 'c', description: 'extra pillow', priority: 'HIGH', assignedEmployeeId: 'e1' }),
    ]);
    expect(plans).toHaveLength(1);
    expect(plans[0].keeper.id).toBe('a');
    expect(plans[0].merged.map(t => t.id).sort()).toEqual(['b', 'c']);
    expect(plans[0]).toMatchObject({ description: 'towels\nextra pillow', priority: 'HIGH', assignedEmployeeId: 'e1' });
  });
  it('keeps the task that is already being worked on', () => {
    const [p] = planMerges([mk({ id: 'a' }), mk({ id: 'b', status: 'IN_PROGRESS', createdAt: new Date('2026-12-15T12:00:00Z') })]);
    expect(p.keeper.id).toBe('b');
  });
  it('never touches finished or cancelled tasks, or different jobs', () => {
    expect(planMerges([mk({ id: 'a' }), mk({ id: 'b', status: 'COMPLETED' })])).toHaveLength(0);
    expect(planMerges([mk({ id: 'a' }), mk({ id: 'b', status: 'CANCELLED' })])).toHaveLength(0);
    expect(planMerges([mk({ id: 'a' }), mk({ id: 'b', roomId: 'r102' })])).toHaveLength(0);
    expect(planMerges([mk({ id: 'a' }), mk({ id: 'b', type: 'CLEANING_CHECKOUT' })])).toHaveLength(0);
  });
  it('handles public areas the same way', () => {
    expect(planMerges([mk({ id: 'a', roomId: null, areaId: 'lobby', type: 'CLEANING_PUBLIC_AREA' }), mk({ id: 'b', roomId: null, areaId: 'lobby', type: 'CLEANING_PUBLIC_AREA' })])).toHaveLength(1);
  });
});
