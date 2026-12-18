import { roomStatusAfterComplete, roomStatusOnStart, serviceProblem } from './service-types';

describe('stayover service rules', () => {
  it('needs a service for stayovers only', () => {
    expect(serviceProblem('CLEANING_STAYOVER')).toMatch(/Choose/);
    expect(serviceProblem('CLEANING_CHECKOUT')).toBeNull();
    expect(serviceProblem('CLEANING_STAYOVER', 'TOWELS_ONLY')).toBeNull();
    expect(serviceProblem('CLEANING_STAYOVER', 'FULL_SERVICE')).toBeNull();
    expect(serviceProblem('CLEANING_STAYOVER', 'SHEETS_ONLY')).toBeNull();
  });
  it('rejects unknown services and an undescribed "Other"', () => {
    expect(serviceProblem('CLEANING_STAYOVER', 'MINIBAR')).toMatch(/not recognised/);
    expect(serviceProblem('CLEANING_STAYOVER', 'OTHER', '  ')).toMatch(/Describe/);
    expect(serviceProblem('CLEANING_STAYOVER', 'OTHER', 'Extra pillows')).toBeNull();
  });
  it('sends only check-outs to inspection', () => {
    expect(roomStatusAfterComplete('CLEANING_STAYOVER')).toBe('OCCUPIED_CLEAN');
    expect(roomStatusAfterComplete('CLEANING_CHECKOUT')).toBe('CLEAN_AWAITING_INSPECTION');
    expect(roomStatusOnStart('CLEANING_STAYOVER')).toBe('OCCUPIED_CLEANING_IN_PROGRESS');
    expect(roomStatusOnStart('CLEANING_CHECKOUT')).toBe('CLEANING_IN_PROGRESS');
  });
});
