import { Injectable, NotFoundException, BadRequestException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RoomStatus } from '@prisma/client';
import { CreateRoomDto } from './dto/create-room.dto';
import { UpdateRoomDto } from './dto/update-room.dto';
import { UpdateRoomStatusDto } from './dto/update-room-status.dto';
import { SetRoomStatusDto } from './dto/set-room-status.dto';
import { planManualStatus } from './manual-status';
import { TakeOutOfOrderDto, UpdateOutOfOrderDto } from './dto/out-of-order.dto';
import { blockedReason, cleanReason, daysLeft, resolvePeriod } from './out-of-order';
import { releaseExpiredOutOfOrder } from './out-of-order-release';
import { recordAudit } from '../common/audit';
import { todayIn } from '../staff/dates';

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const THIS_PERIOD = { where: { returnedAt: null }, select: { id: true, startDate: true, endDate: true, reason: true }, take: 1 } as const;

const ALLOWED_TRANSITIONS: Record<RoomStatus, RoomStatus[]> = {
  CLEAN_VACANT:                  ['CHECKOUT_PENDING', 'DIRTY_VACANT', 'OUT_OF_SERVICE', 'OUT_OF_ORDER', 'OCCUPIED_CLEAN'],
  OCCUPIED_CLEAN:                ['OCCUPIED_SERVICE_REQUIRED', 'DO_NOT_DISTURB', 'CHECKOUT_PENDING', 'MAINTENANCE_REQUIRED'],
  OCCUPIED_SERVICE_REQUIRED:     ['OCCUPIED_CLEANING_IN_PROGRESS', 'DO_NOT_DISTURB'],
  OCCUPIED_CLEANING_IN_PROGRESS: ['OCCUPIED_CLEAN', 'OCCUPIED_SERVICE_REQUIRED'],
  DO_NOT_DISTURB:                ['OCCUPIED_CLEAN', 'OCCUPIED_SERVICE_REQUIRED', 'CHECKOUT_PENDING'],
  CHECKOUT_PENDING:              ['CLEANING_IN_PROGRESS', 'DIRTY_VACANT', 'MAINTENANCE_REQUIRED'],
  DIRTY_VACANT:                  ['CLEANING_IN_PROGRESS', 'MAINTENANCE_REQUIRED', 'OUT_OF_SERVICE'],
  CLEANING_IN_PROGRESS:          ['CLEAN_AWAITING_INSPECTION', 'DIRTY_VACANT'],
  CLEAN_AWAITING_INSPECTION:     ['INSPECTED_READY', 'CLEAN_VACANT', 'DIRTY_VACANT'],
  INSPECTED_READY:               ['OCCUPIED_CLEAN', 'CLEAN_VACANT'],
  MAINTENANCE_REQUIRED:          ['OUT_OF_ORDER', 'DIRTY_VACANT', 'CHECKOUT_PENDING'],
  OUT_OF_SERVICE:                ['DIRTY_VACANT', 'CLEAN_VACANT', 'MAINTENANCE_REQUIRED'],
  OUT_OF_ORDER:                  ['OUT_OF_SERVICE', 'MAINTENANCE_REQUIRED'],
};

@Injectable()
export class RoomsService {
  constructor(private prisma: PrismaService) {}

  async findAll(propertyId: string, filters?: { status?: RoomStatus; floorId?: string; buildingId?: string }) {
    await releaseExpiredOutOfOrder(this.prisma, propertyId);
    return this.prisma.room.findMany({
      where: { propertyId, ...filters },
      include: {
        floor: true,
        building: { select: { id: true, name: true, code: true } },
        roomType: true,
        outOfOrderPeriods: THIS_PERIOD,
        tasks: {
          where: { status: { in: ['PENDING', 'ASSIGNED', 'IN_PROGRESS'] } },
          select: { id: true, type: true, status: true, priority: true, assignedEmployee: { select: { firstName: true, lastName: true } } },
        },
      },
      orderBy: [{ floor: { number: 'asc' } }, { number: 'asc' }],
    });
  }

  async findOne(id: string, propertyId: string) {
    await releaseExpiredOutOfOrder(this.prisma, propertyId);
    const room = await this.prisma.room.findFirst({
      where: { id, propertyId },
      include: {
        floor: true,
        building: true,
        roomType: true,
        tasks: { orderBy: { createdAt: 'desc' }, take: 10, include: { assignedEmployee: { select: { firstName: true, lastName: true } } } },
        reservations: { where: { status: { in: ['CONFIRMED', 'CHECKED_IN'] } }, orderBy: { checkIn: 'asc' } },
        maintenanceReports: { where: { status: { not: 'CLOSED' } }, orderBy: { createdAt: 'desc' } },
        outOfOrderPeriods: THIS_PERIOD,
      },
    });
    if (!room) throw new NotFoundException('Room not found');
    return room;
  }

  async create(dto: CreateRoomDto, propertyId: string) {
    return this.prisma.room.create({ data: { ...dto, propertyId } });
  }

  async update(id: string, dto: UpdateRoomDto, propertyId: string) {
    await this.ensureAccess(id, propertyId);
    return this.prisma.room.update({ where: { id }, data: dto });
  }

  async updateStatus(id: string, dto: UpdateRoomStatusDto, propertyId: string) {
    const room = await this.ensureAccess(id, propertyId);
    this.assertNotOutOfOrderChange(room, dto.status);
    const allowed = ALLOWED_TRANSITIONS[room.status] ?? [];
    if (!allowed.includes(dto.status)) {
      throw new BadRequestException(
        `Status transition from ${room.status} to ${dto.status} is not permitted`,
      );
    }
    const updateData: any = { status: dto.status, notes: dto.notes ?? room.notes };
    if (['INSPECTED_READY', 'CLEAN_AWAITING_INSPECTION', 'CLEAN_VACANT'].includes(dto.status)) {
      updateData.lastCleanedAt = new Date();
    }
    const updated = await this.prisma.room.update({ where: { id }, data: updateData });

    if (dto.status === 'DIRTY_VACANT' && room.status === 'CLEAN_AWAITING_INSPECTION') {
      await this.prisma.task.create({
        data: {
          propertyId,
          roomId: id,
          type: 'CLEANING_CHECKOUT',
          title: `Re-clean - Rm ${room.number}`,
          description: 'Failed inspection - requires re-cleaning',
          status: 'PENDING',
          priority: 'HIGH',
        },
      });
    }

    return updated;
  }

  // Clean, dirty or off sale, chosen by a manager. Unlike the step-by-step status changes this works from any state,
  // because the front desk knows things the system does not. Jobs not yet started that the new state makes pointless
  // are cancelled, with the reason in their history. Everything is written to the activity log.
  async setStatus(roomId: string, propertyId: string, dto: SetRoomStatusDto, userId?: string) {
    await releaseExpiredOutOfOrder(this.prisma, propertyId);
    const room = await this.ensureAccess(roomId, propertyId);
    const plan = planManualStatus(room, dto.to);
    if ('error' in plan) throw new ConflictException(plan.error);
    if (plan.sameAsNow) throw new BadRequestException(`Room ${room.number} is already ${dto.to === 'OFF_SALE' ? 'off sale' : dto.to === 'CLEAN' ? 'clean' : 'dirty'}.`);
    if (await this.prisma.task.count({ where: { roomId, propertyId, status: 'IN_PROGRESS' } })) throw new ConflictException('A housekeeper is working in this room right now. Stop or finish that job first.');

    const open = plan.cancelsOpenJobs
      ? await this.prisma.task.findMany({ where: { roomId, propertyId, status: { in: ['PENDING', 'ASSIGNED'] }, isLocked: false, type: { in: ['CLEANING_CHECKOUT', 'CLEANING_STAYOVER', 'CLEANING_DEEP', 'CLEANING_LIGHT'] } }, select: { id: true, status: true } })
      : [];
    const why = dto.to === 'OFF_SALE' ? 'taken off sale' : 'marked clean';
    const note = (dto.note ?? '').trim() || null;
    await this.prisma.$transaction([
      this.prisma.room.update({ where: { id: roomId }, data: {
        status: plan.status, isOutOfService: dto.to === 'OFF_SALE',
        ...(plan.housekeeping ? { housekeepingStatus: plan.housekeeping } : {}),
        ...(dto.to === 'CLEAN' ? { lastCleanedAt: new Date() } : {}),
      } }),
      ...(open.length ? [
        this.prisma.task.updateMany({ where: { id: { in: open.map(t => t.id) }, status: { in: ['PENDING', 'ASSIGNED'] } }, data: { status: 'CANCELLED' } }),
        this.prisma.taskHistory.createMany({ data: open.map(t => ({ taskId: t.id, event: 'TASK_CANCELLED', fromStatus: t.status, toStatus: 'CANCELLED', userId: userId ?? null, notes: `Room ${why} by a manager${note ? `: ${note}` : ''}` })) }),
      ] : []),
    ]);
    await recordAudit(this.prisma, { propertyId, userId, action: 'ROOM_STATUS_SET', resource: 'ROOM', resourceId: roomId, details: { room: room.number, from: room.status, to: plan.status, note, cancelledJobs: open.length } });
    return { id: roomId, number: room.number, status: plan.status, cancelledJobs: open.length };
  }

  async bulkUpdateStatus(propertyId: string, roomIds: string[], status: RoomStatus) {
    const rooms = await this.prisma.room.findMany({ where: { id: { in: roomIds }, propertyId } });
    rooms.forEach(r => this.assertNotOutOfOrderChange(r, status));
    const invalidRooms = rooms.filter(r => !ALLOWED_TRANSITIONS[r.status]?.includes(status));
    if (invalidRooms.length > 0) {
      throw new BadRequestException(`Invalid status transitions for rooms: ${invalidRooms.map(r => r.number).join(', ')}`);
    }
    await this.prisma.room.updateMany({ where: { id: { in: roomIds }, propertyId }, data: { status } });
    return { updated: roomIds.length };
  }

  async getStatusSummary(propertyId: string) {
    const rooms = await this.prisma.room.groupBy({
      by: ['status'],
      where: { propertyId },
      _count: { status: true },
    });
    return rooms.reduce((acc, r) => ({ ...acc, [r.status]: r._count.status }), {} as Record<string, number>);
  }

  async remove(id: string, propertyId: string) {
    await this.ensureAccess(id, propertyId);
    return this.prisma.room.delete({ where: { id } });
  }

  // Rooms go out of order, and come back, only through the out-of-order routes, so every period has a reason and an end date.
  private assertNotOutOfOrderChange(room: { number: string; status: RoomStatus; isOutOfOrder: boolean }, to: RoomStatus) {
    if (to === 'OUT_OF_ORDER') throw new BadRequestException(`Room ${room.number}: use "Take out of order" so the days and the reason are recorded.`);
    if (room.isOutOfOrder) throw new BadRequestException(`Room ${room.number} is out of order. Return it to service first.`);
  }

  private async today(propertyId: string) {
    const p = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { timezone: true } });
    return todayIn(p?.timezone || 'UTC');
  }

  private async overlappingReservations(roomId: string, start: string, end: string, today: string) {
    const rows = await this.prisma.reservation.findMany({
      where: { roomId, status: { in: ['CONFIRMED', 'CHECKED_IN'] }, checkIn: { lt: new Date(end + 'T00:00:00.000Z') }, checkOut: { gt: new Date(start + 'T00:00:00.000Z') } },
      select: { status: true, checkIn: true, checkOut: true }, orderBy: { checkIn: 'asc' },
    });
    // No guest names here: the manager only needs to know that stays are affected and when
    const inHouse = rows.some(r => r.status === 'CHECKED_IN' && ymd(r.checkIn) <= today && ymd(r.checkOut) > today);
    return { inHouse, upcoming: rows.filter(r => !(r.status === 'CHECKED_IN' && ymd(r.checkIn) <= today)).map(r => ({ arrives: ymd(r.checkIn), departs: ymd(r.checkOut) })) };
  }

  async outOfOrderList(propertyId: string) {
    await releaseExpiredOutOfOrder(this.prisma, propertyId);
    const today = await this.today(propertyId);
    const rows = await this.prisma.roomOutOfOrder.findMany({
      where: { propertyId, returnedAt: null },
      include: { room: { select: { id: true, number: true, floor: { select: { name: true } } } } },
      orderBy: [{ endDate: 'asc' }],
    });
    const recorded = rows.map(r => ({
      id: r.id as string | null, roomId: r.roomId, number: r.room.number, floor: r.room.floor?.name ?? null,
      startDate: ymd(r.startDate) as string | null, endDate: ymd(r.endDate) as string | null, days: Math.round((r.endDate.getTime() - r.startDate.getTime()) / 86_400_000) as number | null,
      daysLeft: daysLeft(ymd(r.endDate), today) as number | null, reason: r.reason as string | null, noRecord: false,
    }));
    const covered = new Set(rows.map(r => r.roomId));
    const legacy = await this.prisma.room.findMany({ where: { propertyId, isOutOfOrder: true, id: { notIn: [...covered] } }, select: { id: true, number: true, floor: { select: { name: true } } }, orderBy: { number: 'asc' } });
    return [...recorded, ...legacy.map(r => ({ id: null, roomId: r.id, number: r.number, floor: r.floor?.name ?? null, startDate: null, endDate: null, days: null, daysLeft: null, reason: null, noRecord: true }))];
  }

  async outOfOrderHistory(roomId: string, propertyId: string) {
    await releaseExpiredOutOfOrder(this.prisma, propertyId);
    await this.ensureAccess(roomId, propertyId);
    const today = await this.today(propertyId);
    const rows = await this.prisma.roomOutOfOrder.findMany({ where: { roomId, propertyId }, orderBy: { createdAt: 'desc' }, take: 50 });
    const ids = [...new Set(rows.flatMap(r => [r.createdById, r.returnedById]).filter((x): x is string => !!x))];
    const people = ids.length ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, firstName: true, lastName: true } }) : [];
    const name = (id: string | null) => { const u = people.find(p => p.id === id); return u ? `${u.firstName} ${u.lastName}` : null; };
    const shape = (r: (typeof rows)[number]) => ({
      id: r.id, startDate: ymd(r.startDate), endDate: ymd(r.endDate), days: Math.round((r.endDate.getTime() - r.startDate.getTime()) / 86_400_000),
      daysLeft: r.returnedAt ? 0 : daysLeft(ymd(r.endDate), today), reason: r.reason, createdBy: name(r.createdById), createdAt: r.createdAt,
      returnedAt: r.returnedAt, endedBy: r.endedBy, returnedBy: name(r.returnedById),
    });
    const room = await this.prisma.room.findUnique({ where: { id: roomId }, select: { isOutOfOrder: true } });
    const current = rows.filter(r => !r.returnedAt).map(shape)[0] ?? null;
    return { current, noRecord: !current && !!room?.isOutOfOrder, past: rows.filter(r => r.returnedAt).map(shape) };
  }

  async takeOutOfOrder(roomId: string, propertyId: string, dto: TakeOutOfOrderDto, userId?: string) {
    await releaseExpiredOutOfOrder(this.prisma, propertyId);
    const room = await this.ensureAccess(roomId, propertyId);
    const today = await this.today(propertyId);
    const hasPeriod = !!(await this.prisma.roomOutOfOrder.findFirst({ where: { roomId, returnedAt: null }, select: { id: true } }));
    const adopting = room.isOutOfOrder && !hasPeriod;
    if (room.isOutOfOrder && hasPeriod) throw new ConflictException(`Room ${room.number} is already out of order.`);
    const blocked = adopting ? null : blockedReason(room.status);
    if (blocked) throw new ConflictException(blocked);
    const period = resolvePeriod(dto, today);
    const reason = cleanReason(dto.reason);

    const res = await this.overlappingReservations(roomId, period.startDate, period.endDate, today);
    if (res.inHouse) throw new ConflictException('A guest is checked in to this room. Take it out of order after check-out.');
    if (res.upcoming.length && !dto.acknowledgeReservations) {
      throw new ConflictException({ statusCode: 409, error: 'Conflict', code: 'RESERVATIONS_OVERLAP', conflicts: res.upcoming, message: `${res.upcoming.length} reservation${res.upcoming.length === 1 ? '' : 's'} for this room fall${res.upcoming.length === 1 ? 's' : ''} in these dates. Move ${res.upcoming.length === 1 ? 'it' : 'them'} to another room, or confirm to continue.` });
    }

    const open = await this.prisma.task.findMany({ where: { roomId, propertyId, status: { in: ['PENDING', 'ASSIGNED'] }, type: { in: ['CLEANING_CHECKOUT', 'CLEANING_STAYOVER', 'CLEANING_DEEP', 'CLEANING_LIGHT'] } }, select: { id: true, status: true } });
    const [record] = await this.prisma.$transaction([
      this.prisma.roomOutOfOrder.create({ data: { propertyId, roomId, startDate: new Date(period.startDate + 'T00:00:00.000Z'), endDate: new Date(period.endDate + 'T00:00:00.000Z'), reason, createdById: userId ?? null } }),
      this.prisma.room.update({ where: { id: roomId }, data: { status: 'OUT_OF_ORDER', isOutOfOrder: true } }),
      ...(open.length ? [this.prisma.task.updateMany({ where: { id: { in: open.map(t => t.id) } }, data: { status: 'CANCELLED' } }),
        this.prisma.taskHistory.createMany({ data: open.map(t => ({ taskId: t.id, event: 'TASK_CANCELLED', fromStatus: t.status, toStatus: 'CANCELLED', userId: userId ?? null, notes: `Room taken out of order until ${period.endDate}: ${reason}` })) })] : []),
    ]);
    await recordAudit(this.prisma, { propertyId, userId, action: 'ROOM_OUT_OF_ORDER', resource: 'ROOM', resourceId: roomId, details: { room: room.number, ...period, reason, cancelledTasks: open.length, reservationsInPeriod: res.upcoming.length, adoptedExistingFlag: adopting } });
    return { id: record.id, roomId, number: room.number, ...period, reason, cancelledTasks: open.length, reservationsInPeriod: res.upcoming.length };
  }

  async updateOutOfOrder(roomId: string, propertyId: string, dto: UpdateOutOfOrderDto, userId?: string) {
    await releaseExpiredOutOfOrder(this.prisma, propertyId);
    const room = await this.ensureAccess(roomId, propertyId);
    const current = await this.prisma.roomOutOfOrder.findFirst({ where: { roomId, propertyId, returnedAt: null } });
    if (!current && room.isOutOfOrder) throw new BadRequestException('This room has no days or reason recorded yet. Use "Take out of order" to add them.');
    if (!current) throw new NotFoundException('This room is not out of order.');
    const today = await this.today(propertyId);
    const changesDate = dto.days !== undefined || dto.returnDate !== undefined;
    if (!changesDate && dto.reason === undefined) throw new BadRequestException('Change the days, the return date or the reason.');
    const start = ymd(current.startDate);
    const period = changesDate ? resolvePeriod(dto, today, start) : { startDate: start, endDate: ymd(current.endDate), days: 0 };
    if (period.endDate <= today) throw new BadRequestException('That day has already come. To bring the room back now, use "Return to service".');
    const reason = dto.reason !== undefined ? cleanReason(dto.reason) : current.reason;

    let reservationsInPeriod = 0;
    if (period.endDate > ymd(current.endDate)) {
      const res = await this.overlappingReservations(roomId, ymd(current.endDate), period.endDate, today);
      reservationsInPeriod = res.upcoming.length;
      if (res.upcoming.length && !dto.acknowledgeReservations) {
        throw new ConflictException({ statusCode: 409, error: 'Conflict', code: 'RESERVATIONS_OVERLAP', conflicts: res.upcoming, message: `${res.upcoming.length} reservation${res.upcoming.length === 1 ? '' : 's'} for this room fall${res.upcoming.length === 1 ? 's' : ''} in the extra days. Move ${res.upcoming.length === 1 ? 'it' : 'them'} to another room, or confirm to continue.` });
      }
    }
    await this.prisma.roomOutOfOrder.update({ where: { id: current.id }, data: { endDate: new Date(period.endDate + 'T00:00:00.000Z'), reason } });
    await recordAudit(this.prisma, { propertyId, userId, action: 'ROOM_OUT_OF_ORDER_CHANGED', resource: 'ROOM', resourceId: roomId, details: { room: room.number, before: { endDate: ymd(current.endDate), reason: current.reason }, after: { endDate: period.endDate, reason }, reservationsInPeriod } });
    return { id: current.id, roomId, number: room.number, startDate: start, endDate: period.endDate, reason };
  }

  // Brings the room back now, before its end date. It needs a clean before it can be sold, so it returns as dirty vacant.
  async returnToService(roomId: string, propertyId: string, userId?: string) {
    await releaseExpiredOutOfOrder(this.prisma, propertyId);
    const room = await this.ensureAccess(roomId, propertyId);
    const current = await this.prisma.roomOutOfOrder.findFirst({ where: { roomId, propertyId, returnedAt: null } });
    if (!current && !room.isOutOfOrder) throw new NotFoundException('This room is not out of order.');
    await this.prisma.$transaction([
      ...(current ? [this.prisma.roomOutOfOrder.update({ where: { id: current.id }, data: { returnedAt: new Date(), returnedById: userId ?? null, endedBy: 'MANUAL' } })] : []),
      this.prisma.room.update({ where: { id: roomId }, data: { isOutOfOrder: false, status: 'DIRTY_VACANT' } }),
    ]);
    await recordAudit(this.prisma, { propertyId, userId, action: 'ROOM_BACK_IN_SERVICE', resource: 'ROOM', resourceId: roomId, details: { room: room.number, endedBy: 'MANUAL', plannedEndDate: current ? ymd(current.endDate) : null, reason: current?.reason ?? null, hadNoRecordedPeriod: !current } });
    return { roomId, number: room.number, status: 'DIRTY_VACANT' };
  }

  private async ensureAccess(id: string, propertyId: string) {
    const room = await this.prisma.room.findFirst({ where: { id, propertyId } });
    if (!room) throw new NotFoundException('Room not found');
    return room;
  }
}
