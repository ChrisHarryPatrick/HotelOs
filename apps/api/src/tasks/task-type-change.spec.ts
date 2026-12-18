import { planTypeChange } from './task-type-change';

const job = (o: object = {}) => ({ type: 'CLEANING_CHECKOUT', status: 'ASSIGNED', isLocked: false, title: 'Checkout Clean – Rm 118', priority: 'HIGH', estimatedMinutes: 35, roomId: 'r1', ...o });
const mins = { checkout: 35, stayover: 20 };

describe('switching a room job between check-out and stayover', () => {
  it('turns a check-out into a stayover when the guest extends', () => {
    expect(planTypeChange(job(), 'CLEANING_STAYOVER', '118', 'CHECKOUT_PENDING', mins, false))
      .toEqual({ title: 'Stayover Service – Rm 118', estimatedMinutes: 20, priority: 'NORMAL', roomStatus: 'OCCUPIED_SERVICE_REQUIRED' });
  });

  it('turns a stayover into a check-out when the guest leaves early', () => {
    expect(planTypeChange(job({ type: 'CLEANING_STAYOVER', title: 'Stayover Service – Rm 118', estimatedMinutes: 20, priority: 'NORMAL' }), 'CLEANING_CHECKOUT', '118', 'OCCUPIED_SERVICE_REQUIRED', mins, false))
      .toEqual({ title: 'Checkout Clean – Rm 118', estimatedMinutes: 35, roomStatus: 'CHECKOUT_PENDING' });
  });

  it('keeps a time or title the manager chose, and leaves the room alone while another job runs there', () => {
    const r = planTypeChange(job({ title: 'Guest request – Rm 118', estimatedMinutes: 50, priority: 'URGENT' }), 'CLEANING_STAYOVER', '118', 'CHECKOUT_PENDING', mins, true) as any;
    expect(r).toMatchObject({ title: 'Guest request – Rm 118', estimatedMinutes: 50, roomStatus: null });
    expect(r.priority).toBeUndefined();
  });

  it('refuses started, finished, locked and other kinds of job', () => {
    for (const bad of [job({ status: 'IN_PROGRESS' }), job({ status: 'COMPLETED' }), job({ isLocked: true }), job({ type: 'CLEANING_DEEP' }), job({ roomId: null })]) {
      expect(planTypeChange(bad, 'CLEANING_STAYOVER', '118', 'CHECKOUT_PENDING', mins, false)).toHaveProperty('error');
    }
    expect(planTypeChange(job({ type: 'CLEANING_STAYOVER' }), 'CLEANING_STAYOVER', '118', 'OCCUPIED_CLEAN', mins, false)).toHaveProperty('error');
  });
});
