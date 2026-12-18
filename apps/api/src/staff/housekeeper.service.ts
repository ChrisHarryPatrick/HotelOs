import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TasksService } from '../tasks/tasks.service';
import { assessWeek } from '../schedules/overtime';
import { rulesFromSettings, standardPaidMinutes } from '../schedules/shift-rules';
import { addDays, parseDay, roomNumberValue, todayIn, weekOf } from './dates';
import { CompleteMyTaskDto, SkipMyTaskDto, StopMyTaskDto, skipReasonText, stopReasonText } from './staff.dto';

export interface StaffActor { userId: string; employeeId: string | null; organizationId: string; propertyId: string | null }

import { busyMinutes, stoppedSessions } from './busy-time';
import { LAST_STOP } from '../tasks/last-stop';
import { releaseRoom } from '../tasks/release-room';
import { recordAudit } from '../common/audit';
import { wasDelayed } from '../common/client-action';

const TASK_SELECT = {
  id: true, type: true, status: true, priority: true, title: true, description: true, notes: true,
  serviceProvided: true, estimatedMinutes: true, actualMinutes: true, startedAt: true, completedAt: true, scheduledFor: true,
  room: { select: { id: true, number: true, doNotDisturb: true, floor: { select: { name: true, number: true } } } },
  area: { select: { id: true, name: true } },
  history: LAST_STOP,
} satisfies Prisma.TaskSelect;

const byRoom = (a: { room?: { number: string } | null }, b: { room?: { number: string } | null }) =>
  roomNumberValue(a.room?.number) - roomNumberValue(b.room?.number);

@Injectable()
export class HousekeeperService {
  constructor(private prisma: PrismaService, private tasks: TasksService) {}

  private me(actor: StaffActor): string {
    if (!actor.employeeId) throw new BadRequestException('Your login is not linked to an employee.');
    return actor.employeeId;
  }

  private async timezone(propertyId: string) {
    const p = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { timezone: true } });
    return p?.timezone || 'UTC';
  }

  async profile(propertyId: string, actor: StaffActor) {
    const employeeId = this.me(actor);
    const [emp, prop] = await Promise.all([
      this.prisma.employee.findFirst({ where: { id: employeeId, propertyId }, select: { id: true, firstName: true, lastName: true, jobRole: true } }),
      this.prisma.property.findUnique({ where: { id: propertyId }, select: { name: true, timezone: true } }),
    ]);
    if (!emp || !prop) throw new NotFoundException('Profile not found');
    return { employee: emp, property: { name: prop.name, timezone: prop.timezone }, today: todayIn(prop.timezone) };
  }

  async myDay(propertyId: string, actor: StaffActor, date?: string) {
    const employeeId = this.me(actor);
    const tz = await this.timezone(propertyId);
    const day = date ?? todayIn(tz);
    const start = parseDay(day);
    const end = new Date(day + 'T23:59:59.999Z');

    const reasons = await this.tasks.refreshPriorities(propertyId);
    const outlook = await this.tasks.dayOutlook(propertyId);

    const [tasks, carriedOver, shift] = await Promise.all([
      this.prisma.task.findMany({
        where: {
          propertyId, assignedEmployeeId: employeeId, status: { not: 'CANCELLED' },
          OR: [{ scheduledFor: { gte: start, lte: end } }, { scheduledFor: null, createdAt: { gte: start, lte: end } }],
        },
        select: TASK_SELECT,
      }),
      this.prisma.task.findMany({
        where: { propertyId, assignedEmployeeId: employeeId, status: { in: ['ASSIGNED', 'IN_PROGRESS'] }, scheduledFor: { lt: start } },
        select: TASK_SELECT, take: 50,
      }),
      this.prisma.schedule.findFirst({ where: { propertyId, employeeId, date: start, status: { notIn: ['CANCELLED'] } }, select: { shiftStart: true, shiftEnd: true, breakStart: true, breakEnd: true, notes: true, status: true } }),
    ]);

    const sorted = tasks.sort(byRoom).map(t => ({ ...t, priorityReason: reasons.get(t.id) ?? null }));
    const done = sorted.filter(t => t.status === 'COMPLETED').length;
    const remaining = sorted.filter(t => t.status !== 'COMPLETED');
    return {
      date: day,
      today: todayIn(tz),
      checkoutTime: outlook.checkoutTime,
      beforeCheckout: day === outlook.date && outlook.beforeCheckout,
      shift: shift ? { ...shift, isLaundry: shift.notes === 'LAUNDRY' } : null,
      tasks: sorted,
      carriedOver: carriedOver.sort(byRoom),
      summary: {
        total: sorted.length,
        done,
        remainingMinutes: remaining.reduce((sum, t) => sum + (t.estimatedMinutes ?? 0), 0),
        inProgress: sorted.filter(t => t.status === 'IN_PROGRESS').length,
      },
    };
  }

  async mySchedule(propertyId: string, actor: StaffActor, start?: string, end?: string) {
    const employeeId = this.me(actor);
    const tz = await this.timezone(propertyId);
    const week = weekOf(todayIn(tz));
    if (start) parseDay(start, 'start');
    if (end) parseDay(end, 'end');
    const from = start ?? week.start;
    const to = end ?? (start ? addDays(start, 6) : week.end);
    const a = parseDay(from, 'start'), b = parseDay(to, 'end');
    if (b < a) throw new BadRequestException('end must not be before start.');
    if ((b.getTime() - a.getTime()) / 86_400_000 > 31) throw new BadRequestException('Ask for 31 days or fewer.');
    const rows = await this.prisma.schedule.findMany({
      where: { propertyId, employeeId, date: { gte: a, lte: b }, status: { notIn: ['CANCELLED'] } },
      select: { id: true, date: true, shiftStart: true, shiftEnd: true, breakStart: true, breakEnd: true, status: true, notes: true },
      orderBy: { date: 'asc' },
    });
    // Overtime is worked out per Sunday-to-Saturday week, so a person sees when a long shift or a 40+ hour week applies to them
    const rules = rulesFromSettings((await this.prisma.property.findUnique({ where: { id: propertyId }, select: { settings: true } }))?.settings);
    const standardShiftMinutes = standardPaidMinutes(rules);
    const counted = rows.filter(r => r.status !== 'ABSENT');
    const weeks = new Map<string, typeof counted>();
    for (const r of counted) { const k = weekOf(r.date.toISOString().slice(0, 10)).start; weeks.set(k, [...(weeks.get(k) ?? []), r]); }
    const hoursById: Record<string, { workedMinutes: number; overtimeMinutes: number; reason: string | null }> = {};
    const weekTotals: Record<string, { workedMinutes: number; overtimeMinutes: number }> = {};
    for (const [k, list] of weeks) {
      const res = assessWeek(list.map(r => ({ id: r.id, employeeId, date: r.date.toISOString().slice(0, 10), shiftStart: r.shiftStart, shiftEnd: r.shiftEnd, breakStart: r.breakStart, breakEnd: r.breakEnd })), standardShiftMinutes, rules.lunchMinutes);
      Object.assign(hoursById, res.shifts);
      weekTotals[k] = { workedMinutes: res.employees[employeeId].workedMinutes, overtimeMinutes: res.employees[employeeId].overtimeMinutes };
    }
    return { start: from, end: to, today: todayIn(tz), standardShiftMinutes, lunchMinutes: rules.lunchMinutes, weeks: weekTotals, shifts: rows.map(({ notes, ...r }) => ({ ...r, isLaundry: notes === 'LAUNDRY', hours: hoursById[r.id] ?? null })) };
  }

  async myHistory(propertyId: string, actor: StaffActor, days: number, page: number) {
    const employeeId = this.me(actor);
    const span = [7, 30, 90].includes(days) ? days : 30;
    const pageNo = Math.max(1, Math.floor(page) || 1);
    const since = new Date(Date.now() - span * 86_400_000);
    const where: Prisma.TaskWhereInput = { propertyId, assignedEmployeeId: employeeId, status: 'COMPLETED', completedAt: { gte: since } };
    const PAGE = 50;
    const [items, total, timed] = await Promise.all([
      this.prisma.task.findMany({ where, select: TASK_SELECT, orderBy: { completedAt: 'desc' }, skip: (pageNo - 1) * PAGE, take: PAGE }),
      this.prisma.task.count({ where }),
      this.prisma.task.findMany({ where: { ...where, actualMinutes: { not: null } }, select: { startedAt: true, completedAt: true, history: { where: { employeeId, event: { in: ['TASK_STARTED', 'TASK_STOPPED', 'TASK_START_UNDONE'] } }, orderBy: { createdAt: 'asc' }, select: { event: true, createdAt: true } } } }),
    ]);
    // Rooms can be worked side by side, so shared time is counted once
    const totalMinutes = busyMinutes(timed.flatMap(t => [...stoppedSessions(t.history), t]));
    return {
      days: span, page: pageNo, pageSize: PAGE, total, hasMore: pageNo * PAGE < total, items,
      summary: { rooms: total, timedRooms: timed.length, totalMinutes, averageMinutes: totalMinutes ? Math.round(totalMinutes / timed.length) : null },
    };
  }

  async start(propertyId: string, actor: StaffActor, taskId: string, at: Date = new Date()) {
    const employeeId = this.me(actor);
    const task = await this.own(propertyId, employeeId, taskId);
    const updated = await this.tasks.start(task.id, propertyId, at);
    await this.prisma.taskHistory.create({ data: { taskId, event: 'TASK_STARTED', fromStatus: 'ASSIGNED', toStatus: 'IN_PROGRESS', userId: actor.userId, employeeId, createdAt: at, notes: wasDelayed(at) ? 'Saved on the phone without a connection' : null } });
    return updated;
  }

  async complete(propertyId: string, actor: StaffActor, taskId: string, dto: CompleteMyTaskDto, at: Date = new Date()) {
    const employeeId = this.me(actor);
    await this.own(propertyId, employeeId, taskId);
    return this.tasks.complete(taskId, { notes: dto.notes?.trim() || undefined, serviceProvided: dto.serviceProvided }, propertyId, actor.userId, at);
  }

  // Put a started job back to "to do", with a reason. Time already worked is kept on the task, except for a start made by
  // mistake. The room goes back to needing service, unless someone else is still working in it or it is out of order.
  async stop(propertyId: string, actor: StaffActor, taskId: string, dto: StopMyTaskDto, at: Date = new Date()) {
    const employeeId = this.me(actor);
    const task = await this.own(propertyId, employeeId, taskId);
    if (task.status !== 'IN_PROGRESS') throw new BadRequestException('Only a room you have started can be stopped.');
    const extra = dto.note?.trim();
    if (dto.reason === 'OTHER' && (extra?.length ?? 0) < 3) throw new BadRequestException('Say what happened.');

    const mistake = dto.reason === 'STARTED_BY_MISTAKE';
    const stoppedAt = task.startedAt && at < task.startedAt ? task.startedAt : at;
    const session = task.startedAt ? Math.round((stoppedAt.getTime() - task.startedAt.getTime()) / 60_000) : 0;
    const reason = `${stopReasonText(dto.reason)}${extra ? ' - ' + extra : ''}`;
    const note = mistake ? `Stopped: ${reason}` : `Stopped after ${session} min: ${reason}`;

    await this.prisma.$transaction(async tx => {
      const changed = await tx.task.updateMany({
        where: { id: taskId, status: 'IN_PROGRESS' },
        data: { status: 'ASSIGNED', startedAt: null, ...(mistake ? {} : { actualMinutes: (task.actualMinutes ?? 0) + session }) },
      });
      if (!changed.count) throw new BadRequestException('This room is no longer in progress.');
      await tx.taskHistory.create({ data: { taskId, event: mistake ? 'TASK_START_UNDONE' : 'TASK_STOPPED', fromStatus: 'IN_PROGRESS', toStatus: 'ASSIGNED', notes: note, userId: actor.userId, employeeId, createdAt: stoppedAt } });
      await releaseRoom(tx, task);
    });

    const where = await this.prisma.task.findUnique({ where: { id: taskId }, select: { title: true, room: { select: { number: true } }, assignedEmployee: { select: { firstName: true, lastName: true } } } });
    await recordAudit(this.prisma, { propertyId, userId: actor.userId, action: 'TASK_STOPPED', resource: 'TASK', resourceId: taskId, details: { employee: `${where?.assignedEmployee?.firstName} ${where?.assignedEmployee?.lastName}`, job: where?.room ? `Room ${where.room.number}` : where?.title, note } });
    return { id: taskId, status: 'ASSIGNED' };
  }

  async skip(propertyId: string, actor: StaffActor, taskId: string, dto: SkipMyTaskDto, at: Date = new Date()) {
    const employeeId = this.me(actor);
    const task = await this.own(propertyId, employeeId, taskId);
    if (task.status !== 'ASSIGNED') throw new BadRequestException('Only a room you have not started can be marked as not done.');
    const note = `Not done by housekeeper: ${skipReasonText(dto.reason)}${dto.note?.trim() ? ' - ' + dto.note.trim() : ''}`;
    await this.prisma.$transaction([
      this.prisma.task.update({ where: { id: taskId }, data: { status: 'CANCELLED' } }),
      this.prisma.taskHistory.create({ data: { taskId, event: 'TASK_SKIPPED', fromStatus: 'ASSIGNED', toStatus: 'CANCELLED', notes: note, userId: actor.userId, employeeId, createdAt: at } }),
    ]);
    return { id: taskId, status: 'CANCELLED' };
  }

  async locations(propertyId: string) {
    const [rooms, areas] = await Promise.all([
      this.prisma.room.findMany({ where: { propertyId }, select: { id: true, number: true, floor: { select: { name: true } } } }),
      this.prisma.area.findMany({ where: { propertyId }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    ]);
    return { rooms: rooms.sort((a, b) => roomNumberValue(a.number) - roomNumberValue(b.number)), areas };
  }

  // A task counts only if it is assigned to this employee in this property.
  private async own(propertyId: string, employeeId: string, taskId: string) {
    const task = await this.prisma.task.findFirst({ where: { id: taskId, propertyId, assignedEmployeeId: employeeId } });
    if (!task) throw new NotFoundException('Task not found');
    return task;
  }
}
