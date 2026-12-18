import { PrismaClient } from '@prisma/client';
import { todayIn } from '../staff/dates';
import { recordAudit } from '../common/audit';

// Puts back in service every room whose out-of-order period has reached its end date. It runs before rooms, the floor view,
// the dashboard and daily task planning are read, so nobody ever sees a room that should already be back. It is safe to run
// any number of times. A returned room needs a clean before it can be sold again, so it comes back as dirty vacant.
export async function releaseExpiredOutOfOrder(prisma: PrismaClient, propertyId: string): Promise<number> {
  const property = await prisma.property.findUnique({ where: { id: propertyId }, select: { timezone: true } });
  const today = todayIn(property?.timezone || 'UTC');
  const due = await prisma.roomOutOfOrder.findMany({
    where: { propertyId, returnedAt: null, endDate: { lte: new Date(today + 'T00:00:00.000Z') } },
    include: { room: { select: { id: true, number: true, status: true } } },
  });
  let released = 0;
  for (const p of due) {
    // The guard on returnedAt means two requests racing to release the same period only release it once
    const claimed = await prisma.roomOutOfOrder.updateMany({ where: { id: p.id, returnedAt: null }, data: { returnedAt: new Date(), endedBy: 'EXPIRED' } });
    if (claimed.count === 0) continue;
    await prisma.room.update({ where: { id: p.roomId }, data: { isOutOfOrder: false, ...(p.room.status === 'OUT_OF_ORDER' ? { status: 'DIRTY_VACANT' as const } : {}) } });
    await recordAudit(prisma, { propertyId, action: 'ROOM_BACK_IN_SERVICE', resource: 'ROOM', resourceId: p.roomId, details: { room: p.room.number, endedBy: 'EXPIRED', endDate: p.endDate.toISOString().slice(0, 10), reason: p.reason } });
    released++;
  }
  return released;
}
