import { Prisma } from '@prisma/client';
import { isStayover, roomStatusOnStart } from './service-types';

// Puts a room back to "needs cleaning" when a started job on it is stopped or removed.
// Leaves it alone while another job on the room is still running, or if it is out of order.
export async function releaseRoom(tx: Prisma.TransactionClient, task: { roomId: string | null; type: string }) {
  if (!task.roomId || (await tx.task.count({ where: { roomId: task.roomId, status: 'IN_PROGRESS' } }))) return;
  await tx.room.updateMany({
    where: { id: task.roomId, isOutOfOrder: false, status: roomStatusOnStart(task.type) as any },
    data: { status: (isStayover(task.type) ? 'OCCUPIED_SERVICE_REQUIRED' : 'DIRTY_VACANT') as any },
  });
}
