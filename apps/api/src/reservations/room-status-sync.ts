import { PrismaService } from '../prisma/prisma.service';
import { RoomStatusFix, RoomInfo, planRoomStatusSync } from './inhouse-reconcile';
import { releaseExpiredOutOfOrder } from '../rooms/out-of-order-release';

const utc = (s: string) => new Date(s + 'T00:00:00.000Z');
const day = (d: Date) => d.toISOString().slice(0, 10);

// Compares every room's status with the reservations stored for it, for one date.
// Only guests who are checked in, or who checked out on that date, are considered, so a stale old
// reservation can never turn an occupied room into a check-out.
export async function planRoomSync(prisma: PrismaService, propertyId: string, date: string): Promise<RoomStatusFix[]> {
  await releaseExpiredOutOfOrder(prisma, propertyId);
  const [rooms, reservations] = await Promise.all([
    prisma.room.findMany({ where: { propertyId }, select: { id: true, number: true, status: true, isOutOfOrder: true } }),
    prisma.reservation.findMany({
      where: {
        propertyId,
        OR: [
          { status: 'CHECKED_IN', checkIn: { lte: utc(date) }, checkOut: { gt: utc(date) } },
          { status: 'CHECKED_OUT', checkOut: utc(date) },
        ],
      },
      select: { roomId: true, checkIn: true, checkOut: true, status: true },
    }),
  ]);
  const info: RoomInfo[] = rooms.map(r => ({ id: r.id, number: r.number, typeCode: null, status: r.status, outOfOrder: r.isOutOfOrder }));
  return planRoomStatusSync(reservations.map(r => ({ roomId: r.roomId, arrive: day(r.checkIn), depart: day(r.checkOut), status: r.status })), info, date);
}

export async function applyRoomSync(prisma: PrismaService, propertyId: string, fixes: RoomStatusFix[], who: { userId: string; organizationId?: string }, date: string) {
  if (!fixes.length) return 0;
  await prisma.$transaction([
    ...fixes.map(f => prisma.room.update({ where: { id: f.roomId }, data: { status: f.to as any, housekeepingStatus: f.housekeepingStatus as any } })),
    prisma.auditLog.create({
      data: {
        propertyId,
        userId: who.userId,
        organizationId: who.organizationId,
        action: 'ROOM_STATUS_SYNC',
        resource: 'room',
        details: { date, rooms: fixes.map(f => ({ number: f.roomNumber, from: f.from, to: f.to })) },
      },
    }),
  ]);
  return fixes.length;
}
