import { isStaffRole } from './roles';

export interface RouteAccessInput {
  role: string;
  method: string;
  allowedRoles?: string[];
}

const SAFE_METHODS = ['GET', 'HEAD', 'OPTIONS'];

// Decides whether a role may use a route.
// - A route with an explicit role list is open only to those roles (PLATFORM_ADMIN always passes).
// - A route with no list is a management route: staff logins (housekeeper, maintenance) are refused,
// auditors may only read, everyone else keeps the access they had before.
export function decideRouteAccess({ role, method, allowedRoles }: RouteAccessInput): { allow: boolean; reason?: string } {
  if (allowedRoles && allowedRoles.length > 0) {
    return allowedRoles.includes(role) || role === 'PLATFORM_ADMIN' ? { allow: true } : { allow: false, reason: 'Your role cannot use this feature.' };
  }
  if (isStaffRole(role)) return { allow: false, reason: 'Your role cannot use this feature.' };
  if (role === 'AUDITOR' && !SAFE_METHODS.includes(method.toUpperCase())) return { allow: false, reason: 'Auditors have read-only access.' };
  return { allow: true };
}

export interface PropertyAccessInput {
  role: string;
  userOrganizationId: string;
  userPropertyId?: string | null;
  propertyId: string;
  propertyOrganizationId?: string | null;
}

// A property is reachable only inside the user's own organization, and only that property when the user is tied to one.
export function decidePropertyAccess(i: PropertyAccessInput): boolean {
  if (!i.propertyOrganizationId) return false;
  if (i.propertyOrganizationId !== i.userOrganizationId) return false;
  if (i.userPropertyId && i.userPropertyId !== i.propertyId) return false;
  return true;
}
