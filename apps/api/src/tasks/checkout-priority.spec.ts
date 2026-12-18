import { arrivalWorkFits, checkoutPriorities, CheckoutRoom, DayLoad } from './checkout-priority';

const load: DayLoad = { housekeepers: 3, stayovers: 9, checkoutMinutes: 35, stayoverMinutes: 20, shiftStart: '09:00', checkoutTime: '11:00', checkInTime: '15:00', lunchMinutes: 30 };
const room = (taskId: string, arrivalDue = false): CheckoutRoom => ({ taskId, roomTypeId: 'k', typeName: 'King', arrivalDue });
const ready = (n: number) => new Map<string | null, number>([['k', n]]);

describe('checkoutPriorities', () => {
  it('leaves check-outs normal while there are ready rooms and no one is due in them', () => {
    const p = checkoutPriorities([room('a'), room('b')], ready(5), load);
    expect([...p.values()].map(v => v.priority)).toEqual(['NORMAL', 'NORMAL']);
  });

  it('raises only the room an arriving guest is booked into', () => {
    const p = checkoutPriorities([room('a', true), room('b')], ready(5), load);
    expect(p.get('a')).toEqual({ priority: 'HIGH', reason: 'Guest arriving today' });
    expect(p.get('b')!.priority).toBe('NORMAL');
  });

  it('is urgent when the arriving guest has no other ready room of that type to go to', () => {
    const p = checkoutPriorities([room('a', true), room('b')], ready(0), load);
    expect(p.get('a')!.priority).toBe('URGENT');
    expect(p.get('b')).toEqual({ priority: 'HIGH', reason: 'No King room is ready' });
  });

  it('counts the stayovers that spill past check-out time against the time left for arrivals', () => {
    expect(arrivalWorkFits(10, { ...load, stayovers: 18 })).toBe(true);
    expect(arrivalWorkFits(10, { ...load, stayovers: 40 })).toBe(false);
    const p = checkoutPriorities(Array.from({ length: 10 }, (_, i) => room(`r${i}`, true)), ready(5), { ...load, stayovers: 40 });
    expect(p.get('r0')!.priority).toBe('URGENT');
  });

  it('does not call the day tight when nobody has been scheduled yet', () => {
    expect(arrivalWorkFits(50, { ...load, housekeepers: 0 })).toBe(true);
  });
});
