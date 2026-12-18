import { releaseExpiredOutOfOrder } from '../rooms/out-of-order-release';
import { Injectable, NotFoundException, BadRequestException, ForbiddenException, ConflictException } from '@nestjs/common';
import { releaseRoom } from './release-room';
import { SERVICE_LABELS, ServiceType, roomStatusAfterComplete, roomStatusOnStart, serviceProblem } from './service-types';
import { PrismaService } from '../prisma/prisma.service';
import { TaskStatus, TaskType, TaskPriority, Prisma } from '@prisma/client';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { AssignTaskDto } from './dto/assign-task.dto';
import { CompleteTaskDto } from './dto/complete-task.dto';
import { ChangeTaskTypeDto } from './dto/change-task-type.dto';
import { planTypeChange } from './task-type-change';
import { applyRoomSync, planRoomSync } from '../reservations/room-status-sync';
import { checkoutPriorities } from './checkout-priority';
import { rulesFromSettings } from '../schedules/shift-rules';
import { MANUAL_ASSIGN_NOTE, planRebalance } from './task-rebalance';
import { WeeklyPlannerService } from './weekly-planner.service';
import { assignWithCapacity, chooseDeferrals } from './capacity';
import { DEFAULT_CHECKOUT_MINUTES, DEFAULT_STAYOVER_MINUTES } from './housekeeping-planner';
import { loadDayWork, summarizeLoad } from './day-load';
import { RoomTimingService, factsOf } from './room-timing.service';
import { activeMinutes, checkoutMinutes as roomCheckoutMinutes, stayoverEstimate } from './service-times';
import { OPEN_STATUSES, higherPriority, mergeNotes, planMerges } from './task-merge';
import { recordAudit } from '../common/audit';
import { LAST_STOP } from './last-stop';
import { wasDelayed } from '../common/client-action';

const DEFAULT_CHECKOUT_TIME = '11:00';
const DEFAULT_CHECKIN_TIME = '15:00';

@Injectable()
export class TasksService {
  constructor(private prisma: PrismaService, private planner: WeeklyPlannerService, private timing: RoomTimingService) {}

  async findAll(propertyId: string, filters: {
    status?: TaskStatus;
    type?: TaskType;
    priority?: TaskPriority;
    employeeId?: string;
    roomId?: string;
    areaId?: string;
    date?: string;
  } = {}) {
    const where: Prisma.TaskWhereInput = { propertyId };
    if (filters.status) where.status = filters.status;
    if (filters.type) where.type = filters.type;
    if (filters.priority) where.priority = filters.priority;
    if (filters.employeeId) where.assignedEmployeeId = filters.employeeId;
    if (filters.roomId) where.roomId = filters.roomId;
    if (filters.areaId) where.areaId = filters.areaId;
    if (filters.date) {
      const start = new Date(filters.date + 'T00:00:00.000Z');
      const end = new Date(filters.date + 'T23:59:59.999Z');
      where.OR = [
        { scheduledFor: { gte: start, lte: end } },
        { scheduledFor: null, createdAt: { gte: start, lte: end } },
      ];
    }

    const reasons = await this.refreshPriorities(propertyId);

    const tasks = await this.prisma.task.findMany({
      where,
      include: {
        assignedEmployee: { select: { id: true, firstName: true, lastName: true, employeeNumber: true } },
        room: { select: { id: true, number: true, floor: { select: { name: true, number: true } } } },
        area: { select: { id: true, name: true } },
        history: LAST_STOP,
      },
      orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
    });
    return tasks.map(t => ({ ...t, priorityReason: reasons.get(t.id) ?? null }));
  }

  async dayOutlook(propertyId: string) {
    const property = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { timezone: true, settings: true } });
    if (!property) throw new NotFoundException('Property not found');
    const tz = property.timezone || 'UTC';
    const local = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, ...opts }).format(new Date());
    const date = local({ year: 'numeric', month: '2-digit', day: '2-digit' });
    const day = new Date(date + 'T00:00:00.000Z');
    const onDay = { OR: [{ scheduledFor: { gte: day, lt: new Date(day.getTime() + 86_400_000) } }, { scheduledFor: null, createdAt: { gte: day } }] };
    const open = { in: ['PENDING', 'ASSIGNED', 'IN_PROGRESS'] as TaskStatus[] };

    const [checkouts, stayovers, arrivals, ready, housekeepers, planner] = await Promise.all([
      this.prisma.task.findMany({
        where: { propertyId, type: 'CLEANING_CHECKOUT', status: open, ...onDay },
        select: {
          id: true, status: true, priority: true, title: true,
          room: { select: { id: true, number: true, roomTypeId: true, roomType: { select: { name: true } } } },
          history: { where: { event: 'TASK_MERGED' }, select: { id: true }, take: 1 },
        },
      }),
      this.prisma.task.count({ where: { propertyId, type: 'CLEANING_STAYOVER', status: open, ...onDay } }),
      this.prisma.reservation.findMany({ where: { propertyId, checkIn: day, status: 'CONFIRMED' }, select: { roomId: true } }),
      this.prisma.room.findMany({ where: { propertyId, status: { in: ['CLEAN_VACANT', 'INSPECTED_READY'] }, isOutOfOrder: false, isOutOfService: false }, select: { id: true, roomTypeId: true } }),
      this.prisma.schedule.count({ where: { propertyId, date: day, status: { notIn: ['CANCELLED', 'ABSENT'] }, employee: { department: 'HOUSEKEEPING', status: 'ACTIVE' }, OR: [{ notes: null }, { notes: { not: 'LAUNDRY' } }] } }),
      this.planner.getSettings(propertyId),
    ]);

    const due = new Set(arrivals.map(a => a.roomId));
    const readyByType = new Map<string | null, number>();
    for (const r of ready) if (!due.has(r.id)) readyByType.set(r.roomTypeId, (readyByType.get(r.roomTypeId) ?? 0) + 1);

    const rules = rulesFromSettings(property.settings);
    const hours = (property.settings ?? {}) as { checkoutTime?: string; checkInTime?: string };
    const load = {
      housekeepers, stayovers, checkoutMinutes: planner.checkoutMinutes, stayoverMinutes: planner.stayoverMinutes,
      shiftStart: rules.startTime, lunchMinutes: rules.lunchMinutes,
      checkoutTime: hours.checkoutTime ?? DEFAULT_CHECKOUT_TIME, checkInTime: hours.checkInTime ?? DEFAULT_CHECKIN_TIME,
    };
    const priorities = checkoutPriorities(
      checkouts.map(t => ({ taskId: t.id, roomTypeId: t.room?.roomTypeId ?? null, typeName: t.room?.roomType?.name ?? null, arrivalDue: !!t.room && due.has(t.room.id) })),
      readyByType, load,
    );
    return {
      date,
      beforeCheckout: local({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) < load.checkoutTime,
      checkoutTime: load.checkoutTime,
      checkInTime: load.checkInTime,
      arrivalsToCome: due.size,
      readyRooms: [...readyByType.values()].reduce((a, b) => a + b, 0),
      checkoutsLeft: checkouts.length,
      stayoversLeft: stayovers,
      checkouts,
      priorities,
    };
  }

  // Brings today's check-out priorities up to date as rooms are cleaned and guests arrive. Only jobs made by Generate Tasks
  // are touched: a priority someone chose (a task created by hand, or a repeat request) is left as it is.
  async refreshPriorities(propertyId: string): Promise<Map<string, string>> {
    const { checkouts, priorities } = await this.dayOutlook(propertyId);
    const reasons = new Map<string, string>();
    for (const t of checkouts) {
      const next = priorities.get(t.id);
      const automatic = t.title === `Checkout Clean – Rm ${t.room?.number}` && !t.history.length;
      if (!next || !automatic) continue;
      if (next.reason) reasons.set(t.id, next.reason);
      if (t.status === 'IN_PROGRESS' || t.priority === next.priority) continue;
      const changed = await this.prisma.task.updateMany({ where: { id: t.id, priority: t.priority }, data: { priority: next.priority } });
      if (changed.count) await this.recordHistory(t.id, 'PRIORITY_CHANGED', t.status, t.status, null, `${t.priority} to ${next.priority}: ${next.reason ?? 'no guest is waiting for this room'}`);
    }
    return reasons;
  }

  async getDailySummary(propertyId: string, date?: string) {
    const day = date ? new Date(date) : new Date();
    day.setHours(0, 0, 0, 0);
    const end = new Date(day);
    end.setHours(23, 59, 59, 999);

    const tasks = await this.prisma.task.groupBy({
      by: ['status'],
      where: { propertyId, createdAt: { gte: day, lte: end } },
      _count: true,
    });

    return tasks.reduce((acc, row) => ({ ...acc, [row.status]: row._count }), {} as Record<string, number>);
  }

  async findOne(id: string, propertyId: string) {
    const task = await this.prisma.task.findFirst({
      where: { id, propertyId },
      include: {
        assignedEmployee: { select: { id: true, firstName: true, lastName: true, employeeNumber: true } },
        room: { select: { id: true, number: true, floor: { select: { name: true, number: true } } } },
        area: { select: { id: true, name: true } },
        history: { orderBy: { createdAt: 'desc' }, take: 20 },
      },
    });
    if (!task) throw new NotFoundException('Task not found');
    return task;
  }

  async create(dto: CreateTaskDto, propertyId: string, userId: string) {
    // Everything the task points at must belong to this property
    if (dto.type === 'CLEANING_PUBLIC_AREA' && !dto.areaId) throw new BadRequestException('Choose which public area to clean.');
    let area: { name: string; estimatedMinutes: number } | null = null;
    if (dto.areaId) {
      area = await this.prisma.area.findFirst({ where: { id: dto.areaId, propertyId }, select: { name: true, estimatedMinutes: true } });
      if (!area) throw new BadRequestException('That area does not exist in this property.');
    }
    if (dto.roomId && !(await this.prisma.room.findFirst({ where: { id: dto.roomId, propertyId }, select: { id: true } }))) throw new BadRequestException('That room does not exist in this property.');
    if (dto.assignedEmployeeId && !(await this.prisma.employee.findFirst({ where: { id: dto.assignedEmployeeId, propertyId, status: 'ACTIVE' }, select: { id: true } }))) throw new BadRequestException('Choose an active employee of this property.');
    if (dto.reservationId && !(await this.prisma.reservation.findFirst({ where: { id: dto.reservationId, propertyId }, select: { id: true } }))) throw new BadRequestException('That reservation does not exist in this property.');

    // Cleaning tasks always carry a time estimate and a day, so workload hours and the day's task list stay correct
    let estimatedMinutes = dto.estimatedMinutes;
    let scheduledFor = dto.scheduledFor ? new Date(dto.scheduledFor) : null;
    const isCleaning = ['CLEANING_CHECKOUT', 'CLEANING_STAYOVER', 'CLEANING_DEEP', 'CLEANING_LIGHT'].includes(dto.type as string);
    if (isCleaning) {
      if (estimatedMinutes === undefined || estimatedMinutes === null) {
        const settings = await this.planner.getSettings(propertyId);
        const facts = dto.roomId ? (await this.timing.facts(propertyId, [dto.roomId])).get(dto.roomId) : undefined;
        const t = await this.timing.get(propertyId);
        estimatedMinutes = dto.type === 'CLEANING_CHECKOUT'
          ? (facts ? roomCheckoutMinutes(facts, t) : settings.checkoutMinutes)
          : (facts ? stayoverEstimate(facts, t) : settings.stayoverMinutes);
      }
      if (!scheduledFor) {
        const prop = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { timezone: true } });
        const local = new Intl.DateTimeFormat('en-CA', { timeZone: prop?.timezone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
        scheduledFor = new Date(local + 'T00:00:00.000Z');
      }
    }
    // Public-area jobs also belong to a day, so they show up in the right housekeeper's list
    if (dto.type === 'CLEANING_PUBLIC_AREA') {
      if (estimatedMinutes === undefined || estimatedMinutes === null) estimatedMinutes = area!.estimatedMinutes;
      if (!scheduledFor) {
        const prop = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { timezone: true } });
        const local = new Intl.DateTimeFormat('en-CA', { timeZone: prop?.timezone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
        scheduledFor = new Date(local + 'T00:00:00.000Z');
      }
    }
    if (scheduledFor && (dto.roomId || dto.areaId) && String(dto.type).startsWith('CLEANING_')) {
      const dayStart = new Date(scheduledFor.toISOString().slice(0, 10) + 'T00:00:00.000Z');
      const existing = await this.prisma.task.findFirst({
        where: {
          propertyId, type: dto.type, status: { in: OPEN_STATUSES as TaskStatus[] },
          ...(dto.roomId ? { roomId: dto.roomId } : { areaId: dto.areaId }),
          scheduledFor: { gte: dayStart, lt: new Date(dayStart.getTime() + 86_400_000) },
        },
        orderBy: { createdAt: 'asc' },
      });
      if (existing) {
        const description = mergeNotes([existing.description, dto.description]);
        const priority = higherPriority(existing.priority, dto.priority ?? 'NORMAL') as TaskPriority;
        const takesAssignee = !!dto.assignedEmployeeId && !existing.assignedEmployeeId;
        const merged = await this.prisma.task.update({
          where: { id: existing.id },
          data: {
            description, priority,
            ...(takesAssignee ? { assignedEmployeeId: dto.assignedEmployeeId, status: 'ASSIGNED' as TaskStatus } : {}),
            ...(existing.estimatedMinutes == null && estimatedMinutes != null ? { estimatedMinutes } : {}),
          },
          include: { room: { select: { id: true, number: true } }, area: { select: { id: true, name: true } } },
        });
        await this.recordHistory(existing.id, 'TASK_MERGED', existing.status, merged.status, userId, `Same job requested again; notes and priority combined${dto.description ? `. Added note: ${dto.description}` : ''}`);
        await recordAudit(this.prisma, { propertyId, userId, action: 'TASK_MERGED', resource: 'TASK', resourceId: existing.id, details: { reason: 'duplicate request', addedNote: dto.description ?? null, priority } });
        return Object.assign(merged, { merged: true });
      }
    }
    const task = await this.prisma.task.create({
      data: {
        propertyId,
        type: dto.type,
        title: dto.title,
        description: dto.description,
        priority: dto.priority ?? 'NORMAL',
        status: dto.assignedEmployeeId ? 'ASSIGNED' : 'PENDING',
        roomId: dto.roomId,
        areaId: dto.areaId,
        reservationId: dto.reservationId,
        assignedEmployeeId: dto.assignedEmployeeId,
        estimatedMinutes,
        dueBy: dto.dueBy ? new Date(dto.dueBy) : null,
        scheduledFor,
      },
      include: {
        room: { select: { id: true, number: true } },
        area: { select: { id: true, name: true } },
      },
    });

    await this.recordHistory(task.id, 'TASK_CREATED', null, 'PENDING', userId);
    return task;
  }

  async duplicates(propertyId: string) {
    const plans = await this.openDuplicatePlans(propertyId);
    return {
      groups: plans.map(p => ({
        keepId: p.keeper.id,
        type: p.keeper.type,
        place: (p.keeper as any).room?.number ? `Room ${(p.keeper as any).room.number}` : (p.keeper as any).area?.name ?? 'Unknown',
        date: p.keeper.scheduledFor!.toISOString().slice(0, 10),
        count: p.merged.length + 1,
        notes: p.description,
        priority: p.priority,
      })),
      extraTasks: plans.reduce((n, p) => n + p.merged.length, 0),
    };
  }

  // Folds each set of duplicates into one task. The extras are cancelled with a history line, never deleted.
  async mergeDuplicates(propertyId: string, userId: string) {
    const plans = await this.openDuplicatePlans(propertyId);
    for (const p of plans) {
      await this.prisma.$transaction([
        this.prisma.task.update({
          where: { id: p.keeper.id },
          data: {
            description: p.description, priority: p.priority as TaskPriority, estimatedMinutes: p.estimatedMinutes,
            ...(p.assignedEmployeeId && !p.keeper.assignedEmployeeId ? { assignedEmployeeId: p.assignedEmployeeId, status: 'ASSIGNED' as TaskStatus } : {}),
          },
        }),
        ...p.merged.flatMap(m => [
          this.prisma.task.update({ where: { id: m.id }, data: { status: 'CANCELLED' } }),
          this.prisma.taskHistory.create({ data: { taskId: m.id, event: 'TASK_MERGED', fromStatus: m.status, toStatus: 'CANCELLED', userId, notes: `Duplicate; combined into task ${p.keeper.id}` } }),
        ]),
        this.prisma.taskHistory.create({ data: { taskId: p.keeper.id, event: 'TASK_MERGED', fromStatus: p.keeper.status, toStatus: p.keeper.status, userId, notes: `Combined with ${p.merged.length} duplicate task${p.merged.length > 1 ? 's' : ''}` } }),
      ]);
    }
    const mergedTasks = plans.reduce((n, p) => n + p.merged.length, 0);
    if (plans.length) {
      await recordAudit(this.prisma, { propertyId, userId, action: 'TASKS_MERGED', resource: 'TASK', details: { groups: plans.length, tasksCombined: mergedTasks, kept: plans.map(p => p.keeper.id), cancelled: plans.flatMap(p => p.merged.map(m => m.id)) } });
    }
    return { groups: plans.length, mergedTasks };
  }

  private async openDuplicatePlans(propertyId: string) {
    const open = await this.prisma.task.findMany({
      where: { propertyId, status: { in: OPEN_STATUSES as TaskStatus[] }, scheduledFor: { not: null }, OR: [{ roomId: { not: null } }, { areaId: { not: null } }] },
      include: { room: { select: { number: true } }, area: { select: { name: true } } },
    });
    return planMerges(open as any[]);
  }

  async update(id: string, dto: UpdateTaskDto, propertyId: string) {
    const task = await this.prisma.task.findFirst({ where: { id, propertyId } });
    if (!task) throw new NotFoundException('Task not found');
    if (task.isLocked) throw new ForbiddenException('Task is locked');

    return this.prisma.task.update({
      where: { id },
      data: {
        ...(dto.title !== undefined && { title: dto.title }),
        ...(dto.description !== undefined && { description: dto.description }),
        ...(dto.priority !== undefined && { priority: dto.priority }),
        ...(dto.dueBy !== undefined && { dueBy: dto.dueBy ? new Date(dto.dueBy) : null }),
        ...(dto.estimatedMinutes !== undefined && { estimatedMinutes: dto.estimatedMinutes }),
      },
    });
  }

  async assign(id: string, dto: AssignTaskDto, propertyId: string, userId: string) {
    const task = await this.prisma.task.findFirst({ where: { id, propertyId } });
    if (!task) throw new NotFoundException('Task not found');
    if (!['PENDING', 'ASSIGNED'].includes(task.status)) {
      throw new BadRequestException(`Cannot assign a task with status ${task.status}`);
    }

    const updated = await this.prisma.task.update({
      where: { id },
      data: { assignedEmployeeId: dto.employeeId, status: 'ASSIGNED' },
      include: { assignedEmployee: { select: { id: true, firstName: true, lastName: true } } },
    });
    await this.recordHistory(id, 'TASK_ASSIGNED', task.status, 'ASSIGNED', userId, MANUAL_ASSIGN_NOTE);
    return updated;
  }

  async start(id: string, propertyId: string, at: Date = new Date()) {
    const task = await this.prisma.task.findFirst({ where: { id, propertyId } });
    if (!task) throw new NotFoundException('Task not found');
    if (task.status !== 'ASSIGNED') {
      throw new BadRequestException(`Task must be ASSIGNED before starting, current status: ${task.status}`);
    }

    const updated = await this.prisma.task.update({
      where: { id },
      data: { status: 'IN_PROGRESS', startedAt: at },
    });

    if (task.roomId && ['CLEANING_CHECKOUT', 'CLEANING_STAYOVER', 'CLEANING_DEEP', 'CLEANING_LIGHT'].includes(task.type)) {
      await this.prisma.room.updateMany({
        where: { id: task.roomId, isOutOfOrder: false },
        data: { status: roomStatusOnStart(task.type) as any },
      });
    }

    return updated;
  }

  async complete(id: string, dto: CompleteTaskDto, propertyId: string, userId: string, at: Date = new Date()) {
    const task = await this.prisma.task.findFirst({ where: { id, propertyId } });
    if (!task) throw new NotFoundException('Task not found');
    if (task.status !== 'IN_PROGRESS') {
      throw new BadRequestException(`Task must be IN_PROGRESS to complete, current status: ${task.status}`);
    }

    const problem = serviceProblem(task.type, dto.serviceProvided, dto.notes);
    if (problem) throw new BadRequestException(problem);

    // Never earlier than the start, whatever the phone said
    const now = task.startedAt && at < task.startedAt ? task.startedAt : at;
    const earlier = (await this.prisma.taskHistory.count({ where: { taskId: id, event: 'TASK_STOPPED' } })) ? task.actualMinutes ?? 0 : 0;
    const actualMinutes = task.startedAt ? earlier + Math.round((now.getTime() - task.startedAt.getTime()) / 60000) : null;

    const updated = await this.prisma.task.update({
      where: { id },
      data: {
        status: 'COMPLETED',
        completedAt: now,
        actualMinutes,
        notes: dto.notes ?? task.notes,
        serviceProvided: dto.serviceProvided ?? task.serviceProvided,
        checklist: dto.checklist !== undefined ? dto.checklist : (task.checklist ?? Prisma.JsonNull),
      },
    });

    const serviceNote = dto.serviceProvided ? `Service: ${SERVICE_LABELS[dto.serviceProvided as ServiceType] ?? dto.serviceProvided}` : null;
    const delayed = wasDelayed(at) ? 'Saved on the phone without a connection' : null;
    await this.recordHistory(id, 'TASK_COMPLETED', 'IN_PROGRESS', 'COMPLETED', userId, [serviceNote, dto.notes, delayed].filter(Boolean).join(' - ') || null, now);

    if (task.roomId && ['CLEANING_CHECKOUT', 'CLEANING_STAYOVER', 'CLEANING_DEEP', 'CLEANING_LIGHT'].includes(task.type)) {
      await this.prisma.room.updateMany({
        where: { id: task.roomId, isOutOfOrder: false },
        data: { status: roomStatusAfterComplete(task.type) as any, lastCleanedAt: now },
      });
    }

    return updated;
  }

  // Switches an unstarted room job between check-out and stayover. The reservation itself is never edited here: the next
  // guest list import brings the dates in line with the front desk. The change is recorded in the job's history and the
  // activity log, and the room's status follows so the board and the next "Create today's jobs" agree.
  async changeType(id: string, propertyId: string, dto: ChangeTaskTypeDto, userId: string) {
    const task = await this.prisma.task.findFirst({ where: { id, propertyId }, include: { room: { select: { number: true, status: true, isOutOfOrder: true } } } });
    if (!task) throw new NotFoundException('Task not found');
    if (!task.room) throw new BadRequestException('Only room check-out and stayover cleans can be switched.');
    const settings = await this.planner.getSettings(propertyId);
    const otherJobRunning = (await this.prisma.task.count({ where: { roomId: task.roomId, propertyId, status: 'IN_PROGRESS', id: { not: id } } })) > 0;
    const facts = (await this.timing.facts(propertyId, [task.roomId!])).get(task.roomId!);
    const t = await this.timing.get(propertyId);
    const minutes = facts ? { checkout: roomCheckoutMinutes(facts, t), stayover: stayoverEstimate(facts, t) } : { checkout: settings.checkoutMinutes, stayover: settings.stayoverMinutes };
    const plan = planTypeChange(task, dto.type, task.room.number, task.room.status, minutes, otherJobRunning, { checkout: [settings.checkoutMinutes, DEFAULT_CHECKOUT_MINUTES], stayover: [settings.stayoverMinutes, DEFAULT_STAYOVER_MINUTES] });
    if ('error' in plan) throw new BadRequestException(plan.error);

    const word = (t: string) => (t === 'CLEANING_CHECKOUT' ? 'check-out clean' : 'stayover clean');
    const note = `Changed from ${word(task.type)} to ${word(dto.type)}${dto.note?.trim() ? `: ${dto.note.trim()}` : ''}`;
    const changed = await this.prisma.$transaction(async tx => {
      // Guarded on what we read, so two people switching the same job cannot undo each other
      const res = await tx.task.updateMany({ where: { id, type: task.type, status: { in: ['PENDING', 'ASSIGNED'] }, isLocked: false }, data: { type: dto.type, title: plan.title, estimatedMinutes: plan.estimatedMinutes, ...(plan.priority ? { priority: plan.priority as any } : {}) } });
      if (!res.count) return false;
      await tx.taskHistory.create({ data: { taskId: id, event: 'TASK_TYPE_CHANGED', fromStatus: task.status, toStatus: task.status, userId, notes: note } });
      if (plan.roomStatus && !task.room!.isOutOfOrder) await tx.room.updateMany({ where: { id: task.roomId!, isOutOfOrder: false, status: task.room!.status }, data: { status: plan.roomStatus, housekeepingStatus: 'DIRTY' } });
      return true;
    });
    if (!changed) throw new ConflictException('This job was just changed by someone else. Refresh and look again.');
    await recordAudit(this.prisma, { propertyId, userId, action: 'TASK_TYPE_CHANGED', resource: 'TASK', resourceId: id, details: { room: task.room.number, from: task.type, to: dto.type, roomStatusNow: plan.roomStatus ?? task.room.status, note: dto.note?.trim() || null } });
    return this.prisma.task.findUnique({ where: { id }, include: { assignedEmployee: { select: { id: true, firstName: true, lastName: true } }, room: { select: { id: true, number: true, status: true } } } });
  }

  async lock(id: string, propertyId: string, userId: string) {
    const task = await this.prisma.task.findFirst({ where: { id, propertyId } });
    if (!task) throw new NotFoundException('Task not found');
    return this.prisma.task.update({ where: { id }, data: { isLocked: true, lockedBy: userId } });
  }

  async unlock(id: string, propertyId: string) {
    const task = await this.prisma.task.findFirst({ where: { id, propertyId } });
    if (!task) throw new NotFoundException('Task not found');
    return this.prisma.task.update({ where: { id }, data: { isLocked: false, lockedBy: null } });
  }

  // Removes jobs that are not finished. Finished and skipped ones stay, because they are the cleaning record.
  // What was removed is written to the activity log.
  async deleteMany(ids: string[], propertyId: string, userId: string) {
    const tasks = await this.prisma.task.findMany({
      where: { id: { in: ids }, propertyId },
      include: { room: { select: { number: true } }, area: { select: { name: true } }, assignedEmployee: { select: { firstName: true, lastName: true } } },
    });
    if (!tasks.length) throw new NotFoundException('Task not found');
    const removable = tasks.filter(t => ['PENDING', 'ASSIGNED', 'IN_PROGRESS', 'PAUSED'].includes(t.status));
    if (!removable.length) throw new BadRequestException('Finished jobs are kept as cleaning records and cannot be deleted.');

    const deleted = await this.prisma.$transaction(async tx => {
      let count = 0;
      for (const t of removable) {
        const gone = await tx.task.deleteMany({ where: { id: t.id, status: t.status } });
        if (!gone.count) continue;
        count++;
        if (t.status === 'IN_PROGRESS') await releaseRoom(tx, t);
        await recordAudit(tx, {
          propertyId, userId, action: 'TASK_DELETED', resource: 'TASK', resourceId: t.id,
          details: {
            job: t.room ? `Room ${t.room.number}` : t.area?.name ?? t.title, title: t.title, type: t.type, status: t.status,
            employee: t.assignedEmployee ? `${t.assignedEmployee.firstName} ${t.assignedEmployee.lastName}` : null,
            scheduledFor: t.scheduledFor?.toISOString().slice(0, 10) ?? null,
          },
        });
      }
      return count;
    });
    return { deleted, kept: tasks.length - deleted };
  }

  async skip(id: string, propertyId: string, userId: string) {
    const task = await this.prisma.task.findFirst({ where: { id, propertyId } });
    if (!task) throw new NotFoundException('Task not found');
    if (!['PENDING', 'ASSIGNED'].includes(task.status)) {
      throw new BadRequestException('Only pending or assigned tasks can be skipped');
    }
    await this.recordHistory(id, 'TASK_SKIPPED', task.status, 'CANCELLED', userId,
      `Not completed - skipped by supervisor`);
    return this.prisma.task.update({ where: { id }, data: { status: 'CANCELLED' } });
  }

  // Cancels not-yet-started cleaning tasks for the given day so they can be regenerated.
  // Each cancellation is written to task history; completed and in-progress work is untouched.
  async clearDailyTasks(propertyId: string, userId: string, dateOverride?: string) {
    const dateStr = dateOverride ?? new Date().toISOString().split('T')[0];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) throw new BadRequestException('Invalid date');
    const dayStart = new Date(dateStr + 'T00:00:00.000Z');
    const dayEnd = new Date(dateStr + 'T23:59:59.999Z');

    const tasks = await this.prisma.task.findMany({
      where: {
        propertyId,
        status: { in: ['PENDING', 'ASSIGNED'] },
        type: { in: ['CLEANING_CHECKOUT', 'CLEANING_STAYOVER', 'CLEANING_DEEP', 'CLEANING_LIGHT'] },
        OR: [
          { scheduledFor: { gte: dayStart, lte: dayEnd } },
          { scheduledFor: null, createdAt: { gte: dayStart, lte: dayEnd } },
        ],
      },
      select: { id: true, status: true },
    });

    for (const t of tasks) {
      await this.recordHistory(t.id, 'TASK_CANCELLED', t.status, 'CANCELLED', userId, 'Cleared by supervisor before regenerating');
    }
    await this.prisma.task.updateMany({
      where: { id: { in: tasks.map(t => t.id) } },
      data: { status: 'CANCELLED' },
    });
    return { cancelled: tasks.length };
  }

  async generateDailyTasks(propertyId: string, autoAssign: boolean, userId: string, dateOverride?: string) {
    const dateStr = dateOverride ?? new Date().toISOString().split('T')[0];
    const todayStart = new Date(dateStr + 'T00:00:00.000Z');
    const todayEnd   = new Date(dateStr + 'T23:59:59.999Z');

    const staleTasks = await this.prisma.task.findMany({
      where: {
        propertyId,
        status: { in: ['PENDING', 'ASSIGNED', 'IN_PROGRESS'] },
        type: { in: ['CLEANING_CHECKOUT', 'CLEANING_STAYOVER', 'CLEANING_DEEP', 'CLEANING_LIGHT'] },
        OR: [
          { scheduledFor: { lt: todayStart } },
          { scheduledFor: null, createdAt: { lt: todayStart } },
        ],
      },
      include: { assignedEmployee: { select: { firstName: true, lastName: true } } },
    });
    for (const t of staleTasks) {
      const note = t.assignedEmployee
        ? `Not completed by ${t.assignedEmployee.firstName} ${t.assignedEmployee.lastName}`
        : 'Not completed - no one assigned';
      await this.recordHistory(t.id, 'TASK_SKIPPED', t.status, 'CANCELLED', null, note);
      await this.prisma.task.update({ where: { id: t.id }, data: { status: 'CANCELLED' } });
    }

    await releaseExpiredOutOfOrder(this.prisma, propertyId);
    let roomStatusesFixed = 0;
    const prop = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { timezone: true } });
    const localToday = new Intl.DateTimeFormat('en-CA', { timeZone: prop?.timezone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    if (dateStr === localToday) {
      roomStatusesFixed = await applyRoomSync(this.prisma, propertyId, await planRoomSync(this.prisma, propertyId, dateStr), { userId }, dateStr);
    }

    const settings = await this.planner.getSettings(propertyId);
    const plan = await this.planner.compute(propertyId, dateStr, settings);
    const today = plan.result.days[0];

    // A reservation that runs past today is not a check-out, whatever the room's status says. Any unstarted
    // check-out task created for such a room is withdrawn (recorded in the task history) and the room is
    // planned as a stayover instead.
    const continuing = plan.continuingRoomIds as string[];
    const wrongCheckouts = continuing.length
      ? await this.prisma.task.findMany({
          where: {
            propertyId,
            roomId: { in: continuing },
            type: 'CLEANING_CHECKOUT',
            status: { in: ['PENDING', 'ASSIGNED'] },
            isLocked: false,
            history: { none: { event: 'TASK_TYPE_CHANGED' } },
            OR: [
              { scheduledFor: { gte: todayStart, lte: todayEnd } },
              { scheduledFor: null, createdAt: { gte: todayStart, lte: todayEnd } },
            ],
          },
          select: { id: true, status: true },
        })
      : [];
    for (const t of wrongCheckouts) {
      await this.recordHistory(t.id, 'TASK_CANCELLED', t.status, 'CANCELLED', userId, 'Guest stays past today according to the reservation dates, so this is not a check-out');
      await this.prisma.task.update({ where: { id: t.id }, data: { status: 'CANCELLED' } });
    }

    const checkoutRooms = await this.prisma.room.findMany({
      where: {
        propertyId,
        isOutOfOrder: false,
        OR: [
          { status: { in: ['CHECKOUT_PENDING', 'DIRTY_VACANT'] }, id: { notIn: continuing } },
          { id: { in: today.checkoutRoomIds }, status: { in: ['OCCUPIED_CLEAN', 'OCCUPIED_SERVICE_REQUIRED'] } },
        ],
      },
      include: {
        tasks: { where: { status: { notIn: ['COMPLETED', 'CANCELLED'] }, type: { in: ['CLEANING_CHECKOUT', 'CLEANING_DEEP', 'CLEANING_LIGHT'] } } },
        floor: { select: { number: true } },
        roomType: { select: { name: true, description: true, bedConfiguration: true, features: true } },
      },
    });
    const checkoutRoomIds = new Set(checkoutRooms.map(r => r.id));

    const plannedStayoverRooms = await this.prisma.room.findMany({
      where: { propertyId, id: { in: today.stayoverServiceRoomIds }, status: { not: 'DO_NOT_DISTURB' }, isOutOfOrder: false },
      include: {
        tasks: { where: { status: { notIn: ['COMPLETED', 'CANCELLED'] }, type: 'CLEANING_STAYOVER' } },
        floor: { select: { number: true } },
        roomType: { select: { name: true, description: true, bedConfiguration: true, features: true } },
      },
    });
    const skippedDnd = today.stayoverServiceRoomIds.length - await this.prisma.room.count({
      where: { propertyId, id: { in: today.stayoverServiceRoomIds }, status: { not: 'DO_NOT_DISTURB' } },
    });
    const stayoverRooms = plannedStayoverRooms.filter(r => !r.tasks.length && !checkoutRoomIds.has(r.id));

    const onShift = plan.housekeeperNames[0] as { id: string; firstName: string; lastName: string }[];
    const housekeepers = autoAssign ? onShift : [];

    const timing = await this.timing.get(propertyId);
    const limit = activeMinutes(settings.shiftMinutes, settings.allowanceMinutes, timing);
    const checkoutList = checkoutRooms
      .filter(r => !r.tasks.length)
      .map(r => ({
        ...r,
        taskType: 'CLEANING_CHECKOUT' as const,
        priority: 'NORMAL' as const,
        estMin: roomCheckoutMinutes(factsOf(r), timing),
        floorNumber: r.floor?.number ?? null,
      }));
    let stayoverList = stayoverRooms.map(r => ({
      ...r,
      taskType: 'CLEANING_STAYOVER' as const,
      priority: 'NORMAL' as const,
      estMin: stayoverEstimate(factsOf(r), timing),
      floorNumber: r.floor?.number ?? null,
    }));

    // Minutes already on each housekeeper's list from earlier runs and finished work today (a finished stayover counts
    // what the guest's choice took, so spare time freed by partial services and refusals is available again)
    const dayWork = await loadDayWork(this.prisma, propertyId, todayStart, todayEnd, timing);
    const holders = onShift.map(h => {
      const mine = dayWork.filter(w => w.assignedEmployeeId === h.id);
      return { minutes: mine.reduce((sum, w) => sum + w.liveMinutes, 0), floors: mine.map(w => w.facts?.floor ?? null) };
    });

    // Never drop a check-out. When the day does not fit in everyone's shift, stayovers that are not owed today by the
    // minimum-service rules wait for tomorrow, lowest priority first; whatever is still over is flagged as overtime.
    let deferredStayovers: { number: string; minutes: number }[] = [];
    let overtimeMinutes = 0;
    if (onShift.length > 0) {
      const optionalOrder = new Map(today.optionalStayoverRoomIds.map((id, i) => [id, i]));
      const deferrable = stayoverList.filter(r => optionalOrder.has(r.id)).sort((a, b) => optionalOrder.get(a.id)! - optionalOrder.get(b.id)!);
      const total = holders.reduce((sum, h) => sum + h.minutes, 0) + [...checkoutList, ...stayoverList].reduce((sum, r) => sum + r.estMin, 0);
      const decision = chooseDeferrals(total, onShift.length * limit, deferrable.map(r => ({ id: r.id, minutes: r.estMin })));
      const dropped = new Set(decision.deferredIds);
      deferredStayovers = stayoverList.filter(r => dropped.has(r.id)).map(r => ({ number: r.number, minutes: r.estMin }));
      stayoverList = stayoverList.filter(r => !dropped.has(r.id));
      overtimeMinutes = decision.overtimeMinutes;
    }
    const allRooms = [...checkoutList, ...stayoverList];

    const assignment = assignWithCapacity(
      allRooms.map(r => ({ id: r.id, number: r.number, minutes: r.estMin, floor: r.floorNumber })),
      holders,
      limit,
      timing.floorPenalty,
    );
    const owner = assignment.owner;

    const created: any[] = [];
    for (const room of allRooms) {
      const existingToday = await this.prisma.task.findFirst({
        where: {
          propertyId,
          roomId: room.id,
          type: { in: ['CLEANING_CHECKOUT', 'CLEANING_STAYOVER', 'CLEANING_DEEP', 'CLEANING_LIGHT'] },
          OR: [
            { scheduledFor: { gte: todayStart, lte: todayEnd } },
            { scheduledFor: null, createdAt: { gte: todayStart, lte: todayEnd } },
          ],
          status: { notIn: ['CANCELLED'] },
        },
      });
      if (existingToday) continue;

      const hkIndex = owner.get(room.id);
      const assignedEmployeeId = hkIndex !== undefined ? housekeepers[hkIndex]?.id : undefined;

      const task = await this.prisma.task.create({
        data: {
          propertyId,
          type: room.taskType,
          title: room.taskType === 'CLEANING_CHECKOUT' ? `Checkout Clean – Rm ${room.number}` : `Stayover Service – Rm ${room.number}`,
          priority: room.priority,
          status: assignedEmployeeId ? 'ASSIGNED' : 'PENDING',
          roomId: room.id,
          assignedEmployeeId,
          estimatedMinutes: room.estMin,
          scheduledFor: todayStart,
        },
      });
      await this.recordHistory(task.id, 'TASK_CREATED', null, task.status, userId);
      created.push(task);
    }

    let overLimit: string[] = [];
    if (autoAssign && housekeepers.length > 0) {
      overLimit = (await this.rebalanceTasks(propertyId, userId, dateStr, housekeepers.map(h => h.id))).overLimit;
    }
    const nameOf = new Map(onShift.map(h => [h.id, `${h.firstName} ${h.lastName}`]));

    await this.refreshPriorities(propertyId);

    return {
      generated: created.length,
      checkout: checkoutList.length,
      stayover: stayoverList.length,
      autoAssigned: autoAssign && housekeepers.length > 0,
      housekeepers: housekeepers.length,
      skippedDoNotDisturb: skippedDnd,
      withdrawnCheckouts: wrongCheckouts.length,
      roomStatusesFixed,
      capacity: {
        activeMinutesPerHousekeeper: limit,
        deferredStayovers: deferredStayovers.map(d => d.number),
        deferredMinutes: deferredStayovers.reduce((sum, d) => sum + d.minutes, 0),
        overtimeMinutes,
        overtimeHousekeepers: overLimit.map(id => nameOf.get(id) ?? id),
      },
      workload: {
        totalHours: today.totalHours,
        avgHoursPerHousekeeper: today.avgHoursPerHousekeeper,
        status: today.status,
        extraHousekeepersNeeded: today.extraHousekeepersNeeded,
      },
    };
  }

  async capacityView(propertyId: string, date?: string) {
    const prop = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { timezone: true } });
    if (!prop) throw new NotFoundException('Property not found');
    const dateStr = date ?? new Intl.DateTimeFormat('en-CA', { timeZone: prop.timezone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || Number.isNaN(new Date(dateStr + 'T00:00:00.000Z').getTime())) throw new BadRequestException('Invalid date');
    const dayStart = new Date(dateStr + 'T00:00:00.000Z');
    const dayEnd = new Date(dateStr + 'T23:59:59.999Z');
    const [timing, settings, scheduled] = await Promise.all([
      this.timing.get(propertyId),
      this.planner.getSettings(propertyId),
      this.planner.scheduledHousekeepers(propertyId, [dateStr]),
    ]);
    const dayWork = await loadDayWork(this.prisma, propertyId, dayStart, dayEnd, timing);
    const limit = activeMinutes(settings.shiftMinutes, settings.allowanceMinutes, timing);
    const onShift = scheduled.get(dateStr) ?? [];
    const holderIds = new Set<string>([...onShift.map(h => h.id), ...dayWork.map(w => w.assignedEmployeeId).filter((id): id is string => !!id)]);
    const people = await this.prisma.employee.findMany({
      where: { propertyId, id: { in: [...holderIds] }, department: 'HOUSEKEEPING' },
      select: { id: true, firstName: true, lastName: true },
    });
    const scheduledIds = new Set(onShift.map(h => h.id));
    const housekeepers = people
      .map(p => {
        const load = summarizeLoad(dayWork, p.id, timing);
        const free = limit - load.committedMinutes;
        return {
          ...load,
          name: `${p.firstName} ${p.lastName}`,
          onShift: scheduledIds.has(p.id),
          limitMinutes: limit,
          freeMinutes: Math.max(0, free),
          overMinutes: Math.max(0, -free),
          status: free < 0 ? 'OVER' : free <= 15 ? 'FULL' : 'OK',
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    const unassigned = dayWork.filter(w => !w.assignedEmployeeId && w.status !== 'CANCELLED' && w.status !== 'COMPLETED');
    const committed = housekeepers.reduce((sum, h) => sum + h.committedMinutes, 0);
    const capacity = housekeepers.filter(h => h.onShift).length * limit;
    return {
      date: dateStr,
      activeMinutesPerHousekeeper: limit,
      restBreaks: timing.restBreaks,
      housekeepers,
      unassigned: { jobs: unassigned.length, minutes: unassigned.reduce((sum, w) => sum + w.liveMinutes, 0) },
      totals: { committedMinutes: committed, capacityMinutes: capacity, freedMinutes: housekeepers.reduce((sum, h) => sum + h.freedMinutes, 0) },
      canTakeMore: housekeepers.filter(h => h.onShift && h.freeMinutes >= 10).sort((a, b) => b.freeMinutes - a.freeMinutes).map(h => ({ id: h.id, name: h.name, freeMinutes: h.freeMinutes })),
    };
  }

  // Re-sorts today's unstarted tasks so each housekeeper has one contiguous run of rooms. Hand-assigned tasks stay put.
  async rebalanceDailyTasks(propertyId: string, userId: string, dateOverride?: string) {
    const dateStr = dateOverride ?? new Date().toISOString().split('T')[0];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) throw new BadRequestException('Invalid date');
    const settings = await this.planner.getSettings(propertyId);
    const plan = await this.planner.compute(propertyId, dateStr, settings);
    const housekeepers = plan.housekeeperNames[0] as { id: string }[];
    if (!housekeepers.length) throw new BadRequestException('No housekeepers are scheduled for this day, so there is no one to assign rooms to.');
    const result = await this.rebalanceTasks(propertyId, userId, dateStr, housekeepers.map(h => h.id));
    const names = new Map((housekeepers as { id: string; firstName: string; lastName: string }[]).map(h => [h.id, `${h.firstName} ${h.lastName}`]));
    return { ...result, overLimit: result.overLimit.map(id => names.get(id) ?? id) };
  }

  private async rebalanceTasks(propertyId: string, userId: string, dateStr: string, housekeeperIds: string[]) {
    const dayStart = new Date(dateStr + 'T00:00:00.000Z');
    const dayEnd = new Date(dateStr + 'T23:59:59.999Z');
    const [timing, settings] = await Promise.all([this.timing.get(propertyId), this.planner.getSettings(propertyId)]);
    // every job of the day at what it counts for now, so time freed by finished stayovers is spare capacity again
    const tasks = await loadDayWork(this.prisma, propertyId, dayStart, dayEnd, timing);
    const pinnedRows = await this.prisma.taskHistory.findMany({
      where: { taskId: { in: tasks.map(t => t.id) }, notes: MANUAL_ASSIGN_NOTE },
      select: { taskId: true },
    });
    const pinned = new Set(pinnedRows.map(p => p.taskId));
    const { moves, movable, overLimit } = planRebalance(
      tasks.map(t => ({
        id: t.id,
        roomNumber: t.roomNumber ?? '0',
        status: t.status,
        assignedEmployeeId: t.assignedEmployeeId,
        estimatedMinutes: t.estimatedMinutes,
        liveMinutes: t.liveMinutes,
        floor: t.facts?.floor ?? null,
        isLocked: t.isLocked,
        // public area jobs are never moved by sorting rooms, but their time counts for whoever has them
        pinned: pinned.has(t.id) || t.isPublicArea,
      })),
      housekeeperIds,
      25,
      { limit: activeMinutes(settings.shiftMinutes, settings.allowanceMinutes, timing), floorPenalty: timing.floorPenalty },
    );
    const byId = new Map(tasks.map(t => [t.id, t]));
    await this.prisma.$transaction([
      ...moves.map(m => this.prisma.task.update({ where: { id: m.taskId }, data: { assignedEmployeeId: m.employeeId, status: 'ASSIGNED' } })),
      ...moves.map(m => this.prisma.taskHistory.create({
        data: { taskId: m.taskId, event: 'TASK_ASSIGNED', fromStatus: byId.get(m.taskId)!.status as any, toStatus: 'ASSIGNED', userId, notes: 'Sorted by room' },
      })),
    ]);
    return { moved: moves.length, considered: movable, housekeepers: housekeeperIds.length, overLimit };
  }

  async bulkAssign(propertyId: string, taskIds: string[], employeeId: string, userId: string) {
    const tasks = await this.prisma.task.findMany({
      where: { id: { in: taskIds }, propertyId, status: { in: ['PENDING', 'ASSIGNED'] } },
    });
    if (tasks.length === 0) throw new BadRequestException('No assignable tasks found');

    await this.prisma.task.updateMany({
      where: { id: { in: tasks.map(t => t.id) }, propertyId },
      data: { assignedEmployeeId: employeeId, status: 'ASSIGNED' },
    });

    for (const task of tasks) {
      await this.recordHistory(task.id, 'TASK_ASSIGNED', task.status, 'ASSIGNED', userId, MANUAL_ASSIGN_NOTE);
    }

    return { assigned: tasks.length };
  }

  private async recordHistory(
    taskId: string,
    event: string,
    fromStatus: string | null,
    toStatus: string,
    userId?: string | null,
    notes?: string | null,
    createdAt?: Date,
  ) {
    return this.prisma.taskHistory.create({
      data: { ...(createdAt ? { createdAt } : {}), taskId, event, fromStatus, toStatus, userId, notes },
    });
  }
}
