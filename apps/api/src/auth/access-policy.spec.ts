import { decidePropertyAccess, decideRouteAccess } from './access-policy';

describe('decideRouteAccess', () => {
  it('keeps housekeepers and maintenance staff out of management routes', () => {
    expect(decideRouteAccess({ role: 'HOUSEKEEPER', method: 'GET' }).allow).toBe(false);
    expect(decideRouteAccess({ role: 'MAINTENANCE_EMPLOYEE', method: 'GET' }).allow).toBe(false);
  });

  it('lets staff use only the routes that list their role', () => {
    expect(decideRouteAccess({ role: 'HOUSEKEEPER', method: 'GET', allowedRoles: ['HOUSEKEEPER'] }).allow).toBe(true);
    expect(decideRouteAccess({ role: 'MAINTENANCE_EMPLOYEE', method: 'GET', allowedRoles: ['HOUSEKEEPER'] }).allow).toBe(false);
  });

  it('keeps managers off the staff-only routes (unless platform admin)', () => {
    expect(decideRouteAccess({ role: 'HOUSEKEEPING_MANAGER', method: 'GET', allowedRoles: ['HOUSEKEEPER'] }).allow).toBe(false);
    expect(decideRouteAccess({ role: 'PLATFORM_ADMIN', method: 'GET', allowedRoles: ['HOUSEKEEPER'] }).allow).toBe(true);
  });

  it('managers keep access to ordinary routes', () => {
    expect(decideRouteAccess({ role: 'HOUSEKEEPING_MANAGER', method: 'POST' }).allow).toBe(true);
  });

  it('auditors can read but not change anything', () => {
    expect(decideRouteAccess({ role: 'AUDITOR', method: 'GET' }).allow).toBe(true);
    for (const m of ['POST', 'PATCH', 'PUT', 'DELETE']) expect(decideRouteAccess({ role: 'AUDITOR', method: m }).allow).toBe(false);
  });

  it('owner-only routes refuse mid-level roles', () => {
    const owners = ['ORG_OWNER', 'GENERAL_MANAGER'];
    expect(decideRouteAccess({ role: 'GENERAL_MANAGER', method: 'POST', allowedRoles: owners }).allow).toBe(true);
    expect(decideRouteAccess({ role: 'HOUSEKEEPING_SUPERVISOR', method: 'POST', allowedRoles: owners }).allow).toBe(false);
  });
});

describe('decidePropertyAccess', () => {
  const base = { role: 'ORG_OWNER', userOrganizationId: 'orgA', propertyId: 'p1', propertyOrganizationId: 'orgA' };
  it('allows a property inside the same organization', () => expect(decidePropertyAccess(base)).toBe(true));
  it('refuses another organization\'s property', () => expect(decidePropertyAccess({ ...base, propertyOrganizationId: 'orgB' })).toBe(false));
  it('refuses a property that does not exist', () => expect(decidePropertyAccess({ ...base, propertyOrganizationId: null })).toBe(false));
  it('keeps a property-bound user on their own property', () => {
    expect(decidePropertyAccess({ ...base, userPropertyId: 'p1' })).toBe(true);
    expect(decidePropertyAccess({ ...base, userPropertyId: 'p2' })).toBe(false);
  });
});
