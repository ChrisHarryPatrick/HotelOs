export type Area = 'manager' | 'housekeeper' | 'maintenance';

export function areaOf(role?: string | null): Area {
  if (role === 'HOUSEKEEPER') return 'housekeeper';
  if (role === 'MAINTENANCE_EMPLOYEE') return 'maintenance';
  return 'manager';
}

export function homeFor(role?: string | null): string {
  const a = areaOf(role);
  return a === 'housekeeper' ? '/my-day' : a === 'maintenance' ? '/my-work' : '/dashboard';
}

const HOUSEKEEPER_ONLY = ['/my-day', '/my-history', '/my-issues'];
const MAINTENANCE_ONLY = ['/my-work'];

// Both teams share one staff site, so a page meant for the other team sends the person to their own. Null when it is theirs.
export function otherTeamRedirect(role: string | null | undefined, pathname: string): string | null {
  const area = areaOf(role);
  const theirs = area === 'housekeeper' ? MAINTENANCE_ONLY : area === 'maintenance' ? HOUSEKEEPER_ONLY : [];
  return theirs.some(p => pathname === p || pathname.startsWith(p + '/')) ? homeFor(role) : null;
}
