import { PrismaClient } from '@prisma/client';

type Db = Pick<PrismaClient, 'auditLog' | 'property'>;

export interface AuditEntry {
  propertyId: string;
  userId?: string | null;
  action: string;
  resource: string;
  resourceId?: string | null;
  details?: Record<string, unknown>;
}

// Writes one line to the activity log: who did what, to which record, when.
// The organization is looked up from the property, so callers only need to know where they are.
export async function recordAudit(prisma: Db, e: AuditEntry) {
  const property = await prisma.property.findUnique({ where: { id: e.propertyId }, select: { organizationId: true } });
  return prisma.auditLog.create({
    data: {
      organizationId: property?.organizationId ?? null,
      propertyId: e.propertyId,
      userId: e.userId ?? null,
      action: e.action,
      resource: e.resource,
      resourceId: e.resourceId ?? null,
      details: (e.details ?? {}) as any,
    },
  });
}
