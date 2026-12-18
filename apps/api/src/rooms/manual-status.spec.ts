import { planManualStatus } from './manual-status';

const room = (status: any, extra: object = {}) => ({ number: '204', status, isOutOfOrder: false, isOutOfService: false, ...extra });

describe('a manager setting a room clean, dirty or off sale', () => {
  it('turns an empty room clean or dirty', () => {
    expect(planManualStatus(room('CHECKOUT_PENDING'), 'CLEAN')).toMatchObject({ status: 'CLEAN_VACANT', housekeeping: 'CLEAN', cancelsOpenJobs: true });
    expect(planManualStatus(room('CLEAN_VACANT'), 'DIRTY')).toMatchObject({ status: 'DIRTY_VACANT', housekeeping: 'DIRTY', cancelsOpenJobs: false });
  });

  it('keeps a guest in a room that has one', () => {
    expect(planManualStatus(room('OCCUPIED_SERVICE_REQUIRED'), 'CLEAN')).toMatchObject({ status: 'OCCUPIED_CLEAN' });
    expect(planManualStatus(room('OCCUPIED_CLEAN'), 'DIRTY')).toMatchObject({ status: 'OCCUPIED_SERVICE_REQUIRED' });
    expect(planManualStatus(room('DO_NOT_DISTURB'), 'OFF_SALE')).toHaveProperty('error');
  });

  it('takes an empty room off sale, and puts it back by setting it clean or dirty', () => {
    expect(planManualStatus(room('DIRTY_VACANT'), 'OFF_SALE')).toMatchObject({ status: 'OUT_OF_SERVICE', cancelsOpenJobs: true, sameAsNow: false });
    expect(planManualStatus(room('OUT_OF_SERVICE', { isOutOfService: true }), 'OFF_SALE')).toMatchObject({ sameAsNow: true });
    expect(planManualStatus(room('OUT_OF_SERVICE', { isOutOfService: true }), 'CLEAN')).toMatchObject({ status: 'CLEAN_VACANT', sameAsNow: false });
  });

  it('sends out-of-order rooms through "Return to service" instead', () => {
    expect(planManualStatus(room('OUT_OF_ORDER', { isOutOfOrder: true }), 'CLEAN')).toHaveProperty('error');
    expect(planManualStatus(room('DIRTY_VACANT', { isOutOfOrder: true }), 'DIRTY')).toHaveProperty('error');
  });
});
