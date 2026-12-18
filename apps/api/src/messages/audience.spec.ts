import { reachableStaffRoles } from './audience';

describe('who a manager can message', () => {
  it('keeps department managers to their own team', () => {
    expect(reachableStaffRoles('HOUSEKEEPING_MANAGER')).toEqual(['HOUSEKEEPER']);
    expect(reachableStaffRoles('HOUSEKEEPING_SUPERVISOR')).toEqual(['HOUSEKEEPER']);
    expect(reachableStaffRoles('MAINTENANCE_MANAGER')).toEqual(['MAINTENANCE_EMPLOYEE']);
  });

  it('lets owners, general managers and the front desk reach both teams', () => {
    for (const role of ['ORG_OWNER', 'GENERAL_MANAGER', 'FRONT_DESK_MANAGER', 'PLATFORM_ADMIN']) {
      expect(reachableStaffRoles(role)).toEqual(['HOUSEKEEPER', 'MAINTENANCE_EMPLOYEE']);
    }
  });
});
