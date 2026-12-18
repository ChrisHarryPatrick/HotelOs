import { STAFF_ROLES } from '../auth/roles';

// Department managers reach their own team only; owners, general managers and the front desk reach everyone.
export function reachableStaffRoles(role: string): (typeof STAFF_ROLES)[number][] {
  if (role === 'HOUSEKEEPING_MANAGER' || role === 'HOUSEKEEPING_SUPERVISOR') return ['HOUSEKEEPER'];
  if (role === 'MAINTENANCE_MANAGER') return ['MAINTENANCE_EMPLOYEE'];
  return [...STAFF_ROLES];
}
