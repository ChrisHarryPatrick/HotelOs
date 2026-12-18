import { releaseExpiredOutOfOrder } from '../rooms/out-of-order-release';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { todayIn } from '../staff/dates';

@Injectable()
export class DashboardService {
  constructor(private prisma: PrismaService) {}

  async getOperationsSummary(propertyId: string) {
    await releaseExpiredOutOfOrder(this.prisma, propertyId);
    const prop = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { timezone: true } });
    const nowIso = todayIn(prop?.timezone || 'UTC');
    const today = new Date(nowIso + 'T00:00:00.000Z');
    const tomorrow = new Date(nowIso + 'T23:59:59.999Z');

    const [
      roomStatusCounts,
      taskStatusCounts,
      employeeStatusCounts,
      todayArrivals,
      todayDepartures,
      overdueTasks,
      urgentTasks,
      maintenanceCounts,
      areaRows,
      areaTodayTasks,
      areaLastDone,
      pendingLeave,
    ] = await Promise.all([
      this.prisma.room.groupBy({
        by: ['status'],
        where: { propertyId },
        _count: { status: true },
      }),

      this.prisma.task.groupBy({
        by: ['status'],
        where: {
          propertyId,
          OR: [
            { scheduledFor: { gte: today, lte: tomorrow } },
            { scheduledFor: null, status: { notIn: ['COMPLETED', 'CANCELLED'] } },
          ],
        },
        _count: { status: true },
      }),

      this.prisma.schedule.groupBy({
        by: ['status'],
        where: { propertyId, date: today },
        _count: { status: true },
      }),

      this.prisma.reservation.count({
        where: { propertyId, checkIn: today, status: { in: ['CONFIRMED', 'CHECKED_IN'] } },
      }),

      this.prisma.reservation.count({
        where: { propertyId, checkOut: today, status: { in: ['CHECKED_IN', 'CHECKED_OUT'] } },
      }),

      this.prisma.task.count({
        where: {
          propertyId,
          dueBy: { lt: new Date() },
          status: { notIn: ['COMPLETED', 'CANCELLED'] },
        },
      }),

      this.prisma.task.count({
        where: {
          propertyId,
          priority: 'URGENT',
          status: { in: ['PENDING', 'ASSIGNED'] },
        },
      }),

      // Work orders that still need someone: not yet fixed, or fixed and waiting for the manager's approval
      this.prisma.maintenanceReport.groupBy({
        by: ['status'],
        where: { propertyId, status: { in: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'ESCALATED', 'RESOLVED'] } },
        _count: { status: true },
      }),

      this.prisma.area.findMany({
        where: { propertyId, status: 'active' },
        select: { id: true, name: true, category: true, estimatedMinutes: true, cleaningFrequencyMinutes: true },
        orderBy: [{ category: 'asc' }, { name: 'asc' }],
      }),
      this.prisma.task.findMany({
        where: { propertyId, areaId: { not: null }, status: { not: 'CANCELLED' }, OR: [{ scheduledFor: { gte: today, lte: tomorrow } }, { scheduledFor: null, createdAt: { gte: today, lte: tomorrow } }] },
        select: { areaId: true, status: true, assignedEmployee: { select: { firstName: true, lastName: true } } },
      }),
      this.prisma.task.groupBy({
        by: ['areaId'],
        where: { propertyId, areaId: { not: null }, status: 'COMPLETED' },
        _max: { completedAt: true },
      }),
      this.prisma.leaveRequest.count({ where: { propertyId, status: 'PENDING' } }),
    ]);

    const rooms = roomStatusCounts.reduce((acc, r) => ({ ...acc, [r.status]: r._count.status }), {} as Record<string, number>);
    const tasks = taskStatusCounts.reduce((acc, t) => ({ ...acc, [t.status]: t._count.status }), {} as Record<string, number>);
    const employees = employeeStatusCounts.reduce((acc, e) => ({ ...acc, [e.status]: e._count.status }), {} as Record<string, number>);

    const totalRooms = Object.values(rooms).reduce((s, v) => s + v, 0);
    const cleanRooms = (rooms['INSPECTED_READY'] ?? 0) + (rooms['CLEAN_VACANT'] ?? 0) + (rooms['CLEAN_AWAITING_INSPECTION'] ?? 0);
    const dirtyRooms = (rooms['DIRTY_VACANT'] ?? 0) + (rooms['CHECKOUT_PENDING'] ?? 0);
    const occupiedRooms = (rooms['OCCUPIED_CLEAN'] ?? 0) + (rooms['OCCUPIED_SERVICE_REQUIRED'] ?? 0) + (rooms['OCCUPIED_CLEANING_IN_PROGRESS'] ?? 0) + (rooms['DO_NOT_DISTURB'] ?? 0);

    return {
      rooms: {
        total: totalRooms,
        occupied: occupiedRooms,
        checkoutPending: rooms['CHECKOUT_PENDING'] ?? 0,
        dirtyVacant: rooms['DIRTY_VACANT'] ?? 0,
        cleaningInProgress: rooms['CLEANING_IN_PROGRESS'] ?? 0,
        awaitingInspection: rooms['CLEAN_AWAITING_INSPECTION'] ?? 0,
        ready: (rooms['INSPECTED_READY'] ?? 0) + (rooms['CLEAN_VACANT'] ?? 0),
        cleanVacant: rooms['CLEAN_VACANT'] ?? 0,
        outOfOrder: rooms['OUT_OF_ORDER'] ?? 0,
        outOfService: rooms['OUT_OF_SERVICE'] ?? 0,
        maintenanceRequired: rooms['MAINTENANCE_REQUIRED'] ?? 0,
        doNotDisturb: rooms['DO_NOT_DISTURB'] ?? 0,
      },
      tasks: {
        pending: tasks['PENDING'] ?? 0,
        assigned: tasks['ASSIGNED'] ?? 0,
        inProgress: tasks['IN_PROGRESS'] ?? 0,
        completed: tasks['COMPLETED'] ?? 0,
        total: Object.values(tasks).reduce((s, v) => s + v, 0),
        overdue: overdueTasks,
        urgent: urgentTasks,
      },
      employees: {
        scheduled: Object.values(employees).reduce((s, v) => s + v, 0),
        inProgress: employees['IN_PROGRESS'] ?? 0,
        absent: employees['ABSENT'] ?? 0,
      },
      maintenance: {
        pending: maintenanceCounts.reduce((sum, c) => sum + c._count.status, 0),
        awaitingApproval: maintenanceCounts.find(c => c.status === 'RESOLVED')?._count.status ?? 0,
        unassigned: maintenanceCounts.find(c => c.status === 'OPEN')?._count.status ?? 0,
      },
      leave: { pending: pendingLeave },
      areas: areaRows.map(a => {
        const t = areaTodayTasks.filter(x => x.areaId === a.id);
        const open = t.filter(x => x.status !== 'COMPLETED');
        const state = t.some(x => x.status === 'IN_PROGRESS') ? 'in_progress' : open.length ? 'to_clean' : t.length ? 'done' : 'none';
        const who = open.find(x => x.assignedEmployee)?.assignedEmployee;
        return {
          id: a.id, name: a.name, category: a.category, estimatedMinutes: a.estimatedMinutes, cleaningFrequencyMinutes: a.cleaningFrequencyMinutes,
          state, tasksToday: t.length, doneToday: t.length - open.length,
          assignedTo: who ? `${who.firstName} ${who.lastName}` : null,
          lastCleanedAt: areaLastDone.find(x => x.areaId === a.id)?._max.completedAt ?? null,
        };
      }),
      reservations: {
        arrivalsToday: todayArrivals,
        departuresToday: todayDepartures,
      },
    };
  }

  private async hotelToday(propertyId: string) {
    const prop = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { timezone: true } });
    return todayIn(prop?.timezone || 'UTC');
  }

  async getFloorView(propertyId: string, date?: string) {
    const dateStr = date ?? (await this.hotelToday(propertyId));
    await releaseExpiredOutOfOrder(this.prisma, propertyId);
    const todayStart = new Date(dateStr + 'T00:00:00.000Z');
    const todayEnd   = new Date(dateStr + 'T23:59:59.999Z');
    const floors = await this.prisma.floor.findMany({
      where: { propertyId },
      include: {
        rooms: {
          include: {
            roomType: { select: { name: true, code: true, description: true, bedConfiguration: true, features: true } },
            outOfOrderPeriods: { where: { returnedAt: null }, select: { startDate: true, endDate: true, reason: true }, take: 1 },
            tasks: {
              where: {
                status: { notIn: ['CANCELLED'] },
                OR: [
                  { scheduledFor: { gte: todayStart, lte: todayEnd } },
                  { scheduledFor: null, createdAt: { gte: todayStart, lte: todayEnd } },
                ],
              },
              include: { assignedEmployee: { select: { id: true, firstName: true, lastName: true } } },
              orderBy: { createdAt: 'desc' },
            },
          },
          orderBy: { number: 'asc' },
        },
      },
      orderBy: [{ building: { name: 'asc' } }, { number: 'asc' }],
    });
    return floors;
  }

  async getEmployeeWorkload(propertyId: string, date?: string) {
    const dateStr = date ?? (await this.hotelToday(propertyId));
    const targetDate = new Date(dateStr + 'T00:00:00.000Z');
    const nextDay = new Date(dateStr + 'T23:59:59.999Z');

    const employees = await this.prisma.employee.findMany({
      where: { propertyId, status: 'ACTIVE' },
      include: {
        schedules: { where: { date: targetDate } },
        assignedTasks: {
          where: {
            status: { notIn: ['CANCELLED'] },
            OR: [
              { scheduledFor: { gte: targetDate, lte: nextDay } },
              { scheduledFor: null, createdAt: { gte: targetDate, lte: nextDay } },
            ],
          },
          include: {
            room: { select: { id: true, number: true, status: true, floor: { select: { number: true } } } },
          },
          orderBy: { room: { number: 'asc' } },
        },
      },
      orderBy: [{ department: 'asc' }, { lastName: 'asc' }],
    });

    return employees.map(emp => ({
      id: emp.id,
      name: `${emp.firstName} ${emp.lastName}`,
      jobRole: emp.jobRole,
      department: emp.department,
      schedule: emp.schedules[0] ?? null,
      tasks: emp.assignedTasks,
      taskCount: emp.assignedTasks.length,
      completedCount: emp.assignedTasks.filter(t => t.status === 'COMPLETED').length,
      estimatedMinutes: emp.assignedTasks.reduce((s, t) => s + (t.estimatedMinutes ?? 0), 0),
    }));
  }
}
