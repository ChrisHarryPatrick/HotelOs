import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { toCsv } from '../common/csv';
import { addDays, DATE_RE, localParts, parseDay } from '../staff/dates';
import { actionLabel, safeDetails, summarize } from './activity-text';

const EXPORT_CAP = 20_000;
const PAGE = 50;

export interface ActivityFilter { from?: string; to?: string; action?: string; resource?: string; userId?: string; q?: string }

@Injectable()
export class ActivityService {
  constructor(private prisma: PrismaService) {}

  private async scope(propertyId: string) {
    const p = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { organizationId: true, timezone: true, name: true } });
    return { org: p?.organizationId ?? '', tz: p?.timezone || 'UTC', name: p?.name ?? '' };
  }

  private window(from?: string, to?: string) {
    if (from) parseDay(from, 'from');
    if (to) parseDay(to, 'to');
    return { gte: from ? parseDay(from) : undefined, lt: to ? parseDay(addDays(to, 1)) : undefined };
  }

  private where(propertyId: string, org: string, f: ActivityFilter): Prisma.AuditLogWhereInput {
    const range = this.window(f.from, f.to);
    const and: Prisma.AuditLogWhereInput[] = [{ OR: [{ propertyId }, { propertyId: null, organizationId: org }] }];
    if (range.gte || range.lt) and.push({ createdAt: range });
    if (f.action) and.push({ action: f.action });
    if (f.resource) and.push({ resource: f.resource });
    if (f.userId) and.push({ userId: f.userId });
    if (f.q?.trim()) {
      const q = f.q.trim();
      and.push({ OR: [
        { action: { contains: q.replace(/\s+/g, '_'), mode: 'insensitive' } }, { resourceId: q },
        { user: { OR: [{ firstName: { contains: q, mode: 'insensitive' } }, { lastName: { contains: q, mode: 'insensitive' } }] } },
      ] });
    }
    return { AND: and };
  }

  async list(propertyId: string, f: ActivityFilter, page = 1) {
    const { org } = await this.scope(propertyId);
    const where = this.where(propertyId, org, f);
    const pageNo = Math.max(1, Math.floor(page) || 1);
    const [rows, total, actions, people] = await Promise.all([
      this.prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (pageNo - 1) * PAGE, take: PAGE, include: { user: { select: { firstName: true, lastName: true, role: true } } } }),
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.groupBy({ by: ['action'], where: { OR: [{ propertyId }, { propertyId: null, organizationId: org }] }, _count: true, orderBy: { action: 'asc' } }),
      this.prisma.user.findMany({ where: { organizationId: org, OR: [{ propertyId }, { propertyId: null }] }, select: { id: true, firstName: true, lastName: true }, orderBy: { lastName: 'asc' } }),
    ]);
    return {
      page: pageNo, pageSize: PAGE, total, hasMore: pageNo * PAGE < total,
      items: rows.map(r => ({
        id: r.id, at: r.createdAt, action: r.action, label: actionLabel(r.action), resource: r.resource, resourceId: r.resourceId,
        who: r.user ? `${r.user.firstName} ${r.user.lastName}` : 'System', role: r.user?.role ?? null,
        summary: summarize(r.action, r.details), details: safeDetails(r.details),
      })),
      filters: { actions: actions.map(a => ({ action: a.action, label: actionLabel(a.action), count: a._count })), people: people.map(u => ({ id: u.id, name: `${u.firstName} ${u.lastName}` })) },
    };
  }

  async exportActivity(propertyId: string, f: ActivityFilter) {
    if (!f.from || !f.to) throw new BadRequestException('Choose a start and end date for the download.');
    const { org, tz } = await this.scope(propertyId);
    const rows = await this.prisma.auditLog.findMany({ where: this.where(propertyId, org, f), orderBy: { createdAt: 'asc' }, take: EXPORT_CAP + 1, include: { user: { select: { firstName: true, lastName: true, role: true } } } });
    if (rows.length > EXPORT_CAP) throw new BadRequestException(`That is more than ${EXPORT_CAP} entries. Pick a shorter date range.`);
    const local = (d: Date) => { const p = localParts(d, tz); return `${p.date} ${p.time}`; };
    return toCsv(['When (hotel time)', 'Who', 'Role', 'What happened', 'Action code', 'Record type', 'Record id', 'Summary', 'Details'],
      rows.map(r => [local(r.createdAt), r.user ? `${r.user.firstName} ${r.user.lastName}` : 'System', r.user?.role ?? '', actionLabel(r.action), r.action, r.resource, r.resourceId ?? '', summarize(r.action, r.details), JSON.stringify(safeDetails(r.details) ?? {})]));
  }

  private taskWhere(propertyId: string, from: string, to: string): Prisma.TaskWhereInput {
    if (!DATE_RE.test(from) || !DATE_RE.test(to)) throw new BadRequestException('Choose a start and end date.');
    if (to < from) throw new BadRequestException('The end date is before the start date.');
    if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > 366) throw new BadRequestException('Pick a range of one year or less.');
    return { propertyId, scheduledFor: { gte: parseDay(from), lt: parseDay(addDays(to, 1)) } };
  }
  private static readonly TASK_INCLUDE = {
    room: { select: { number: true } }, area: { select: { name: true } }, assignedEmployee: { select: { firstName: true, lastName: true } },
  } satisfies Prisma.TaskInclude;

  async workRecords(propertyId: string, from: string, to: string, page = 1) {
    const where = this.taskWhere(propertyId, from, to);
    const pageNo = Math.max(1, Math.floor(page) || 1);
    const [rows, total, byStatus] = await Promise.all([
      this.prisma.task.findMany({ where, orderBy: [{ scheduledFor: 'desc' }, { createdAt: 'desc' }], skip: (pageNo - 1) * 100, take: 100, include: ActivityService.TASK_INCLUDE }),
      this.prisma.task.count({ where }),
      this.prisma.task.groupBy({ by: ['status'], where, _count: true }),
    ]);
    return {
      page: pageNo, pageSize: 100, total, hasMore: pageNo * 100 < total,
      byStatus: Object.fromEntries(byStatus.map(s => [s.status, s._count])),
      items: rows.map(t => ({
        id: t.id, date: t.scheduledFor?.toISOString().slice(0, 10) ?? null, place: t.room ? `Room ${t.room.number}` : t.area?.name ?? '', type: t.type, status: t.status, priority: t.priority,
        assignedTo: t.assignedEmployee ? `${t.assignedEmployee.firstName} ${t.assignedEmployee.lastName}` : null,
        startedAt: t.startedAt, completedAt: t.completedAt, estimatedMinutes: t.estimatedMinutes, actualMinutes: t.actualMinutes, serviceProvided: t.serviceProvided, managerNote: t.description, staffNote: t.notes,
      })),
    };
  }

  async exportWork(propertyId: string, from: string, to: string) {
    const { tz } = await this.scope(propertyId);
    const rows = await this.prisma.task.findMany({ where: this.taskWhere(propertyId, from, to), orderBy: [{ scheduledFor: 'asc' }, { createdAt: 'asc' }], take: EXPORT_CAP + 1, include: ActivityService.TASK_INCLUDE });
    if (rows.length > EXPORT_CAP) throw new BadRequestException(`That is more than ${EXPORT_CAP} tasks. Pick a shorter date range.`);
    const local = (d: Date | null) => { if (!d) return ''; const p = localParts(d, tz); return `${p.date} ${p.time}`; };
    return toCsv(['Date', 'Room or area', 'Job type', 'Status', 'Priority', 'Assigned to', 'Started', 'Finished', 'Estimated minutes', 'Actual minutes', 'Service given', 'Manager note', 'Staff note', 'Task id'],
      rows.map(t => [t.scheduledFor?.toISOString().slice(0, 10) ?? '', t.room ? `Room ${t.room.number}` : t.area?.name ?? '', t.type, t.status, t.priority, t.assignedEmployee ? `${t.assignedEmployee.firstName} ${t.assignedEmployee.lastName}` : '', local(t.startedAt), local(t.completedAt), t.estimatedMinutes ?? '', t.actualMinutes ?? '', t.serviceProvided ?? '', t.description ?? '', t.notes ?? '', t.id]));
  }

  async exportLeave(propertyId: string, from: string, to: string) {
    parseDay(from, 'from'); parseDay(to, 'to');
    const rows = await this.prisma.leaveRequest.findMany({
      where: { propertyId, startDate: { lte: parseDay(to) }, endDate: { gte: parseDay(from) } }, orderBy: { startDate: 'asc' }, take: EXPORT_CAP,
      include: { employee: { select: { firstName: true, lastName: true, department: true } } },
    });
    const ids = [...new Set(rows.map(r => r.decidedByUserId).filter((x): x is string => !!x))];
    const users = ids.length ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, firstName: true, lastName: true } }) : [];
    const name = new Map(users.map(u => [u.id, `${u.firstName} ${u.lastName}`]));
    const d = (x: Date) => x.toISOString().slice(0, 10);
    return toCsv(['Employee', 'Department', 'From', 'To', 'Whole day', 'Start time', 'End time', 'Reason', 'Status', 'Decided by', 'Decided at', 'Decision note', 'Requested at'],
      rows.map(r => [`${r.employee.firstName} ${r.employee.lastName}`, r.employee.department, d(r.startDate), d(r.endDate), r.allDay ? 'yes' : 'no', r.startTime ?? '', r.endTime ?? '', r.reason, r.status, r.decidedByUserId ? name.get(r.decidedByUserId) ?? '' : '', r.decidedAt ?? '', r.decisionNote ?? '', r.createdAt]));
  }
}
