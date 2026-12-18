import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { LeaveStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { recordAudit } from '../common/audit';
import { DATE_RE, parseDay, todayIn } from '../staff/dates';
import { CleanLeave, daysInRange, leaveOverlaps, validateLeave } from './leave-rules';
import { LeaveDecisionDto, ManagerLeaveDto, StaffLeaveDto } from './dto/leave.dto';

export interface LeaveActor { userId: string; role: string; organizationId: string; employeeId: string | null; propertyId: string | null }

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const INCLUDE = { employee: { select: { id: true, firstName: true, lastName: true, jobRole: true, department: true } } } satisfies Prisma.LeaveRequestInclude;

@Injectable()
export class LeaveService {
  constructor(private prisma: PrismaService) {}

  private async today(propertyId: string) {
    const p = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { timezone: true } });
    return todayIn(p?.timezone || 'UTC');
  }

  private shape(r: any, names?: Map<string, string>) {
    return {
      id: r.id, employee: r.employee, startDate: ymd(r.startDate), endDate: ymd(r.endDate), allDay: r.allDay, startTime: r.startTime, endTime: r.endTime,
      days: daysInRange(ymd(r.startDate), ymd(r.endDate)).length, reason: r.reason, status: r.status,
      decidedAt: r.decidedAt, decisionNote: r.decisionNote, decidedBy: r.decidedByUserId ? names?.get(r.decidedByUserId) ?? null : null,
      requestedAt: r.createdAt, scheduleShiftsRemoved: Array.isArray(r.affectedScheduleIds) ? r.affectedScheduleIds.length : 0,
    };
  }

  private async userNames(rows: { decidedByUserId: string | null }[]) {
    const ids = [...new Set(rows.map(r => r.decidedByUserId).filter((x): x is string => !!x))];
    const users = ids.length ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, firstName: true, lastName: true } }) : [];
    return new Map(users.map(u => [u.id, `${u.firstName} ${u.lastName}`]));
  }

  private async assertNoClash(employeeId: string, c: CleanLeave, exceptId?: string) {
    const rows = await this.prisma.leaveRequest.findMany({
      where: { employeeId, status: { in: ['PENDING', 'APPROVED'] }, ...(exceptId ? { NOT: { id: exceptId } } : {}), startDate: { lte: parseDay(c.endDate) }, endDate: { gte: parseDay(c.startDate) } },
    });
    const clash = rows.find(r => leaveOverlaps({ startDate: ymd(r.startDate), endDate: ymd(r.endDate), allDay: r.allDay, startTime: r.startTime, endTime: r.endTime }, c));
    if (clash) throw new ConflictException(`There is already a ${clash.status === 'APPROVED' ? 'approved' : 'waiting'} request covering ${ymd(clash.startDate)}${clash.endDate.getTime() !== clash.startDate.getTime() ? ' to ' + ymd(clash.endDate) : ''}.`);
  }

  async create(propertyId: string, actor: LeaveActor, dto: StaffLeaveDto | ManagerLeaveDto, byManager: boolean) {
    const employeeId = byManager ? (dto as ManagerLeaveDto).employeeId : actor.employeeId;
    if (!employeeId) throw new BadRequestException('This login is not linked to an employee record.');
    const emp = await this.prisma.employee.findFirst({ where: { id: employeeId, propertyId, status: 'ACTIVE' }, select: { id: true, firstName: true, lastName: true } });
    if (!emp) throw new NotFoundException('Employee not found');
    const clean = validateLeave(dto, await this.today(propertyId), byManager);
    await this.assertNoClash(emp.id, clean);

    const created = await this.prisma.leaveRequest.create({
      data: { propertyId, employeeId: emp.id, requestedByUserId: actor.userId, startDate: parseDay(clean.startDate), endDate: parseDay(clean.endDate), allDay: clean.allDay, startTime: clean.startTime, endTime: clean.endTime, reason: clean.reason },
      include: INCLUDE,
    });
    await recordAudit(this.prisma, { propertyId, userId: actor.userId, action: 'LEAVE_REQUESTED', resource: 'LEAVE_REQUEST', resourceId: created.id, details: { employee: `${emp.firstName} ${emp.lastName}`, ...clean, enteredByManager: byManager } });
    if (byManager) return this.decide(propertyId, created.id, actor, { decision: 'APPROVED', note: 'Recorded by a manager' });
    return this.shape(created);
  }

  async mine(propertyId: string, actor: LeaveActor) {
    if (!actor.employeeId) throw new BadRequestException('This login is not linked to an employee record.');
    const rows = await this.prisma.leaveRequest.findMany({ where: { propertyId, employeeId: actor.employeeId }, include: INCLUDE, orderBy: { startDate: 'desc' }, take: 100 });
    const names = await this.userNames(rows);
    return rows.map(r => this.shape(r, names));
  }

  async cancelMine(propertyId: string, actor: LeaveActor, id: string) {
    const r = await this.prisma.leaveRequest.findFirst({ where: { id, propertyId, employeeId: actor.employeeId ?? '-' } });
    if (!r) throw new NotFoundException('Request not found');
    if (r.status !== 'PENDING') throw new ConflictException(r.status === 'APPROVED' ? 'This one is already approved. Ask your manager to cancel it.' : 'This request is already closed.');
    const updated = await this.prisma.leaveRequest.update({ where: { id }, data: { status: 'CANCELLED', decisionNote: 'Withdrawn by the employee' }, include: INCLUDE });
    await recordAudit(this.prisma, { propertyId, userId: actor.userId, action: 'LEAVE_CANCELLED', resource: 'LEAVE_REQUEST', resourceId: id, details: { by: 'employee' } });
    return this.shape(updated);
  }

  // Manager view: newest first, filterable. Also says how many are waiting so the menu can show a badge.
  async list(propertyId: string, f: { status?: string; employeeId?: string; from?: string; to?: string }) {
    const where: Prisma.LeaveRequestWhereInput = { propertyId };
    if (f.status && f.status !== 'ALL') {
      if (!(['PENDING', 'APPROVED', 'DENIED', 'CANCELLED'] as string[]).includes(f.status)) throw new BadRequestException('Unknown status');
      where.status = f.status as LeaveStatus;
    }
    if (f.employeeId) where.employeeId = f.employeeId;
    if (f.from) { if (!DATE_RE.test(f.from)) throw new BadRequestException('from must look like 2026-12-15'); where.endDate = { gte: parseDay(f.from) }; }
    if (f.to) { if (!DATE_RE.test(f.to)) throw new BadRequestException('to must look like 2026-12-15'); where.startDate = { lte: parseDay(f.to) }; }
    const [rows, pending] = await Promise.all([
      this.prisma.leaveRequest.findMany({ where, include: INCLUDE, orderBy: [{ status: 'asc' }, { startDate: 'desc' }], take: 300 }),
      this.prisma.leaveRequest.count({ where: { propertyId, status: 'PENDING' } }),
    ]);
    const names = await this.userNames(rows);
    return { pending, items: rows.map(r => this.shape(r, names)) };
  }

  async decide(propertyId: string, id: string, actor: LeaveActor, dto: LeaveDecisionDto) {
    const r = await this.prisma.leaveRequest.findFirst({ where: { id, propertyId }, include: INCLUDE });
    if (!r) throw new NotFoundException('Request not found');
    if (r.status !== 'PENDING') throw new ConflictException(`This request was already ${r.status.toLowerCase()}.`);
    const note = dto.note?.trim() || null;
    if (dto.decision === 'DENIED' && (!note || note.length < 3)) throw new BadRequestException('Please say why it is denied, so the employee knows.');
    const start = ymd(r.startDate), end = ymd(r.endDate);
    const now = new Date();

    let removed: string[] = [];
    let freedTasks = 0;
    if (dto.decision === 'APPROVED' && r.allDay) {
      const shifts = await this.prisma.schedule.findMany({ where: { propertyId, employeeId: r.employeeId, date: { gte: r.startDate, lte: r.endDate }, status: { not: 'CANCELLED' } }, select: { id: true } });
      removed = shifts.map(s => s.id);
      const tasks = await this.prisma.task.findMany({
        where: { propertyId, assignedEmployeeId: r.employeeId, status: 'ASSIGNED', scheduledFor: { gte: r.startDate, lt: new Date(r.endDate.getTime() + 86_400_000) } },
        select: { id: true },
      });
      freedTasks = tasks.length;
      await this.prisma.$transaction([
        this.prisma.schedule.updateMany({ where: { id: { in: removed } }, data: { status: 'CANCELLED' } }),
        this.prisma.task.updateMany({ where: { id: { in: tasks.map(t => t.id) } }, data: { assignedEmployeeId: null, status: 'PENDING' } }),
        ...tasks.map(t => this.prisma.taskHistory.create({ data: { taskId: t.id, event: 'TASK_UNASSIGNED', fromStatus: 'ASSIGNED', toStatus: 'PENDING', userId: actor.userId, notes: `${r.employee.firstName} ${r.employee.lastName} has approved time off` } })),
        this.prisma.leaveRequest.update({ where: { id }, data: { status: 'APPROVED', decidedByUserId: actor.userId, decidedAt: now, decisionNote: note, affectedScheduleIds: removed } }),
      ]);
    } else {
      await this.prisma.leaveRequest.update({ where: { id }, data: { status: dto.decision, decidedByUserId: actor.userId, decidedAt: now, decisionNote: note } });
    }
    await recordAudit(this.prisma, {
      propertyId, userId: actor.userId, action: dto.decision === 'APPROVED' ? 'LEAVE_APPROVED' : 'LEAVE_DENIED', resource: 'LEAVE_REQUEST', resourceId: id,
      details: { employee: `${r.employee.firstName} ${r.employee.lastName}`, startDate: start, endDate: end, allDay: r.allDay, note, shiftsTakenOff: removed.length, roomsFreed: freedTasks },
    });
    const fresh = await this.prisma.leaveRequest.findUniqueOrThrow({ where: { id }, include: INCLUDE });
    return { ...this.shape(fresh, await this.userNames([fresh])), roomsFreed: freedTasks };
  }

  async revoke(propertyId: string, id: string, actor: LeaveActor, note?: string) {
    const r = await this.prisma.leaveRequest.findFirst({ where: { id, propertyId }, include: INCLUDE });
    if (!r) throw new NotFoundException('Request not found');
    if (r.status !== 'APPROVED') throw new ConflictException('Only approved time off can be cancelled.');
    const ids = Array.isArray(r.affectedScheduleIds) ? (r.affectedScheduleIds as string[]) : [];
    const [, restored] = await this.prisma.$transaction([
      this.prisma.leaveRequest.update({ where: { id }, data: { status: 'CANCELLED', decisionNote: [r.decisionNote, note?.trim() && `Cancelled: ${note.trim()}`].filter(Boolean).join(' | ') || null, decidedByUserId: actor.userId, decidedAt: new Date() } }),
      this.prisma.schedule.updateMany({ where: { id: { in: ids }, status: 'CANCELLED' }, data: { status: 'SCHEDULED' } }),
    ]);
    await recordAudit(this.prisma, { propertyId, userId: actor.userId, action: 'LEAVE_REVOKED', resource: 'LEAVE_REQUEST', resourceId: id, details: { employee: `${r.employee.firstName} ${r.employee.lastName}`, startDate: ymd(r.startDate), endDate: ymd(r.endDate), note: note ?? null, shiftsRestored: restored.count } });
    const fresh = await this.prisma.leaveRequest.findUniqueOrThrow({ where: { id }, include: INCLUDE });
    return this.shape(fresh, await this.userNames([fresh]));
  }

  async between(propertyId: string, from: string, to: string) {
    parseDay(from, 'from'); parseDay(to, 'to');
    const rows = await this.prisma.leaveRequest.findMany({
      where: { propertyId, status: { in: ['APPROVED', 'PENDING'] }, startDate: { lte: parseDay(to) }, endDate: { gte: parseDay(from) } },
      include: INCLUDE, orderBy: { startDate: 'asc' },
    });
    return rows.map(r => this.shape(r));
  }
}
