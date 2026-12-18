// Roles that only ever see their own simple profile (housekeeper app / maintenance app).
export const STAFF_ROLES = ['HOUSEKEEPER', 'MAINTENANCE_EMPLOYEE'] as const;

export const MANAGER_ROLES = [
  'PLATFORM_ADMIN',
  'ORG_OWNER',
  'GENERAL_MANAGER',
  'HOUSEKEEPING_MANAGER',
  'FRONT_DESK_MANAGER',
  'HOUSEKEEPING_SUPERVISOR',
  'MAINTENANCE_MANAGER',
] as const;

export const OWNER_ROLES = ['PLATFORM_ADMIN', 'ORG_OWNER', 'GENERAL_MANAGER'] as const;

// May create and manage staff logins (still limited to their own department for managers below owner level).
export const ACCOUNT_ADMIN_ROLES = ['PLATFORM_ADMIN', 'ORG_OWNER', 'GENERAL_MANAGER', 'HOUSEKEEPING_MANAGER', 'MAINTENANCE_MANAGER'] as const;

export const MAINTENANCE_ADMIN_ROLES = [
  'PLATFORM_ADMIN', 'ORG_OWNER', 'GENERAL_MANAGER', 'HOUSEKEEPING_MANAGER', 'HOUSEKEEPING_SUPERVISOR', 'MAINTENANCE_MANAGER', 'FRONT_DESK_MANAGER',
] as const;

export const isStaffRole = (role: string) => (STAFF_ROLES as readonly string[]).includes(role);

export const EVERY_ROLE = [...MANAGER_ROLES, 'AUDITOR', ...STAFF_ROLES] as const;

export const RECORD_REVIEW_ROLES = ['PLATFORM_ADMIN', 'ORG_OWNER', 'GENERAL_MANAGER', 'HOUSEKEEPING_MANAGER', 'MAINTENANCE_MANAGER', 'AUDITOR'] as const;
