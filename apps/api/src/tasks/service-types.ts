export const SERVICE_TYPES = ['FULL_SERVICE', 'TOWELS_ONLY', 'SHEETS_ONLY', 'OTHER'] as const;
export type ServiceType = (typeof SERVICE_TYPES)[number];

export const SERVICE_LABELS: Record<ServiceType, string> = {
  FULL_SERVICE: 'Full service',
  TOWELS_ONLY: 'Towels only',
  SHEETS_ONLY: 'Sheets only',
  OTHER: 'Other',
};

// A stayover room is occupied: it is recorded with the service it got and never goes to inspection.
export const isStayover = (type: string) => type === 'CLEANING_STAYOVER';

export function serviceProblem(type: string, service?: string | null, notes?: string | null): string | null {
  if (!isStayover(type)) return null;
  if (!service) return 'Choose the service this room received: full service, towels only, sheets only, or other.';
  if (!(SERVICE_TYPES as readonly string[]).includes(service)) return 'That service type is not recognised.';
  if (service === 'OTHER' && (notes ?? '').trim().length < 3) return 'Describe what was done for "Other".';
  return null;
}

export const roomStatusAfterComplete = (type: string) => (isStayover(type) ? 'OCCUPIED_CLEAN' : 'CLEAN_AWAITING_INSPECTION');
export const roomStatusOnStart = (type: string) => (isStayover(type) ? 'OCCUPIED_CLEANING_IN_PROGRESS' : 'CLEANING_IN_PROGRESS');
