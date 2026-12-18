import { Injectable, NotFoundException, ConflictException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { recordAudit } from '../common/audit';
import { addDays, parseDay, todayIn, weekOf } from '../staff/dates';
import { approvedLeaveDays } from '../leave/leave-rules';
import { CopyMode, planScheduleCopy, targetDates } from './schedule-copy';
import { CopyScheduleDto } from './dto/copy-schedule.dto';
import { NEAR_LIMIT_MINUTES, WEEKLY_LIMIT_MINUTES, assessWeek } from './overtime';
import { planStandardHours } from './standard-hours';
import { ShiftRules, rulesFromSettings, standardPaidMinutes, validateRules } from './shift-rules';

@Injectable()
export class SchedulesService {
  constructor(private prisma: PrismaService) {}

  findByDate(propertyId: string, date: string) {
    const [y, m, day] = date.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1, day));
    return this.prisma.schedule.findMany({
      where: { propertyId, date: d },
      include: {
        employee: { select: { id: true, firstName: true, lastName: true, jobRole: true, department: true } },
      },
      orderBy: { employee: { lastName: 'asc' } },
    });
  }

  // The hotel's standard shift and unpaid lunch (9:00 to 5:30 with 30 minutes off unless the hotel set something else).
  async getRules(propertyId: string): Promise<ShiftRules & { standardPaidMinutes: number }> {
    const property = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { settings: true } });
    const rules = rulesFromSettings(property?.settings);
    return { ...rules, standardPaidMinutes: standardPaidMinutes(rules) };
  }

  async saveRules(propertyId: string, raw: unknown, userId?: string) {
    const next = validateRules(raw);
    const property = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { settings: true } });
    if (!property) throw new NotFoundException('Property not found');
    const before = rulesFromSettings(property.settings);
    await this.prisma.property.update({ where: { id: propertyId }, data: { settings: { ...((property.settings as Record<string, unknown>) ?? {}), shiftRules: { ...next } } } });
    await recordAudit(this.prisma, { propertyId, userId, action: 'SHIFT_RULES_CHANGED', resource: 'PROPERTY', resourceId: propertyId, details: { before, after: next } });
    return { ...next, standardPaidMinutes: standardPaidMinutes(next) };
  }

  async week(propertyId: string, anyDay: string) {
    parseDay(anyDay, 'start');
    const { start, end } = weekOf(anyDay);
    const [rows, rules] = await Promise.all([
      this.prisma.schedule.findMany({
        where: { propertyId, date: { gte: parseDay(start), lte: parseDay(end) }, status: { notIn: ['CANCELLED'] } },
        include: { employee: { select: { id: true, firstName: true, lastName: true, jobRole: true, department: true } } },
        orderBy: [{ date: 'asc' }, { employee: { lastName: 'asc' } }],
      }),
      this.getRules(propertyId),
    ]);
    const counted = rows.filter(r => r.status !== 'ABSENT');
    const result = assessWeek(counted.map(r => ({ id: r.id, employeeId: r.employeeId, date: r.date.toISOString().slice(0, 10), shiftStart: r.shiftStart, shiftEnd: r.shiftEnd, breakStart: r.breakStart, breakEnd: r.breakEnd })), rules.standardPaidMinutes, rules.lunchMinutes);
    return {
      weekStart: start, weekEnd: end,
      rules: { standardShiftMinutes: rules.standardPaidMinutes, startTime: rules.startTime, endTime: rules.endTime, lunchMinutes: rules.lunchMinutes, weeklyLimitMinutes: WEEKLY_LIMIT_MINUTES, nearLimitMinutes: NEAR_LIMIT_MINUTES },
      schedules: rows.map(r => ({ ...r, hours: result.shifts[r.id] ? { workedMinutes: result.shifts[r.id].workedMinutes, overtimeMinutes: result.shifts[r.id].overtimeMinutes, reason: result.shifts[r.id].reason } : null })),
      employees: result.employees,
      summary: { inOvertime: Object.values(result.employees).filter(e => e.level === 'overtime').length, nearLimit: Object.values(result.employees).filter(e => e.level === 'near').length },
    };
  }

  findByEmployee(propertyId: string, employeeId: string, startDate: string, endDate: string) {
    return this.prisma.schedule.findMany({
      where: { propertyId, employeeId, date: { gte: new Date(startDate), lte: new Date(endDate) } },
      orderBy: { date: 'asc' },
    });
  }

  async upsert(propertyId: string, employeeId: string, dto: any, userId?: string) {
    const emp = await this.prisma.employee.findFirst({ where: { id: employeeId, propertyId } });
    if (!emp) throw new NotFoundException('Employee not found');
    if (typeof dto?.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dto.date)) throw new BadRequestException('date must look like 2026-12-15');
    const [y, m, day] = (dto.date as string).split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, day));
    const off = await approvedLeaveDays(this.prisma, propertyId, dto.date, dto.date, [employeeId]);
    if (off.get(employeeId)?.has(dto.date)) throw new ConflictException(`${emp.firstName} ${emp.lastName} has approved time off on ${dto.date}. Cancel the time off first if they are working after all.`);
    // Only the shift fields can be set; the employee and property always come from the URL
    const data: any = { date };
    for (const k of ['shiftStart', 'shiftEnd', 'breakStart', 'breakEnd', 'status', 'notes'] as const) if (dto[k] !== undefined) data[k] = dto[k];
    const before = await this.prisma.schedule.findUnique({ where: { employeeId_date: { employeeId, date } } });
    const saved = await this.prisma.schedule.upsert({
      where: { employeeId_date: { employeeId, date } },
      update: data,
      create: { ...data, propertyId, employeeId },
    });
    await recordAudit(this.prisma, {
      propertyId, userId, action: before ? 'SCHEDULE_CHANGED' : 'SCHEDULE_ADDED', resource: 'SCHEDULE', resourceId: saved.id,
      details: { employee: `${emp.firstName} ${emp.lastName}`, date: dto.date, shiftStart: saved.shiftStart, shiftEnd: saved.shiftEnd, status: saved.status, previous: before ? { shiftStart: before.shiftStart, shiftEnd: before.shiftEnd, status: before.status } : null },
    });
    return saved;
  }

  // Repeats one week's shifts on the following week(s) or through a month. With dryRun it only reports what would happen.
  // Days an employee has approved time off, and days that already have a shift, are skipped (unless overwrite is on for the latter).
  async copy(propertyId: string, dto: CopyScheduleDto, userId?: string) {
    parseDay(dto.sourceDate, 'sourceDate');
    const property = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { timezone: true } });
    const tz = property?.timezone || 'UTC';
    const today = todayIn(tz);
    const { start: weekStart, end: weekEnd } = weekOf(dto.sourceDate);
    const targets = targetDates(dto.sourceDate, dto.mode as CopyMode, { weeks: dto.weeks, month: dto.month }, today);
    if (!targets.length) throw new BadRequestException('Nothing to fill: those dates are already in the past.');

    const dept = dto.department && dto.department !== 'ALL' ? (dto.department as 'HOUSEKEEPING' | 'MAINTENANCE') : undefined;
    const employees = await this.prisma.employee.findMany({ where: { propertyId, status: 'ACTIVE', ...(dept ? { department: dept } : {}) }, select: { id: true } });
    const ids = employees.map(e => e.id);
    const first = targets[0], last = targets[targets.length - 1];

    const [sourceRows, existingRows, leave] = await Promise.all([
      this.prisma.schedule.findMany({ where: { propertyId, employeeId: { in: ids }, date: { gte: parseDay(weekStart), lte: parseDay(weekEnd) }, status: { not: 'CANCELLED' } } }),
      this.prisma.schedule.findMany({ where: { propertyId, employeeId: { in: ids }, date: { gte: parseDay(first), lte: parseDay(last) } }, select: { employeeId: true, date: true } }),
      approvedLeaveDays(this.prisma, propertyId, first, last, ids),
    ]);
    if (!sourceRows.length) throw new BadRequestException(`There is no schedule in the week of ${weekStart} to copy.`);

    const ymd = (d: Date) => d.toISOString().slice(0, 10);
    const onLeave = new Set<string>();
    for (const [emp, days] of leave) for (const d of days) onLeave.add(`${emp}|${d}`);
    const plan = planScheduleCopy({
      source: sourceRows.map(r => ({ employeeId: r.employeeId, date: ymd(r.date), shiftStart: r.shiftStart, shiftEnd: r.shiftEnd, breakStart: r.breakStart, breakEnd: r.breakEnd, notes: r.notes })),
      sourceWeekStart: weekStart, targets, timeZone: tz,
      existing: new Set(existingRows.map(r => `${r.employeeId}|${ymd(r.date)}`)), onLeave, overwrite: !!dto.overwrite,
    });
    const summary = {
      from: first, to: last, sourceWeek: weekStart, shiftsToAdd: plan.create.length, shiftsToReplace: plan.replace.length,
      skippedBecauseOfLeave: plan.skippedLeave, skippedBecauseAlreadyScheduled: plan.skippedExisting,
    };
    if (dto.dryRun) return { dryRun: true, ...summary };

    const write = (r: (typeof plan.create)[number]) => ({ shiftStart: r.shiftStart, shiftEnd: r.shiftEnd, breakStart: r.breakStart, breakEnd: r.breakEnd, notes: r.notes, status: 'SCHEDULED' as const });
    await this.prisma.$transaction([
      ...plan.create.map(r => this.prisma.schedule.create({ data: { propertyId, employeeId: r.employeeId, date: parseDay(r.date), ...write(r) } })),
      ...plan.replace.map(r => this.prisma.schedule.update({ where: { employeeId_date: { employeeId: r.employeeId, date: parseDay(r.date) } }, data: write(r) })),
    ]);
    await recordAudit(this.prisma, { propertyId, userId, action: 'SCHEDULE_COPIED', resource: 'SCHEDULE', details: { ...summary, mode: dto.mode, weeks: dto.weeks ?? null, month: dto.month ?? null, department: dto.department ?? 'ALL', overwrite: !!dto.overwrite } });
    return { dryRun: false, ...summary };
  }

  // Move existing shifts to the hotel's standard hours. A dry run lists exactly which shifts would change; applying only touches
  // the shift ids the manager kept ticked. Shifts before today are history and are never changed.
  async applyStandardHours(propertyId: string, dto: { from?: string; to?: string; dryRun?: boolean; ids?: string[] }, userId?: string) {
    const property = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { timezone: true, settings: true } });
    if (!property) throw new NotFoundException('Property not found');
    const tz = property.timezone || 'UTC';
    const today = todayIn(tz);
    const from = dto.from ?? today;
    const to = dto.to ?? addDays(from, 27);
    parseDay(from, 'from'); parseDay(to, 'to');
    if (from < today) throw new BadRequestException('Shifts before today are history and cannot be changed.');
    if (to < from) throw new BadRequestException('"to" must not be before "from".');
    if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > 92) throw new BadRequestException('Choose a range of 93 days or fewer.');
    if (!dto.dryRun && (!Array.isArray(dto.ids) || dto.ids.some(i => typeof i !== 'string'))) throw new BadRequestException('Say which shifts to change.');

    const rules = rulesFromSettings(property.settings);
    const rows = await this.prisma.schedule.findMany({
      where: { propertyId, date: { gte: parseDay(from), lte: parseDay(to) }, employee: { status: 'ACTIVE' } },
      include: { employee: { select: { firstName: true, lastName: true, department: true } } },
      orderBy: [{ date: 'asc' }, { employee: { firstName: 'asc' } }],
    });
    const byId = new Map(rows.map(r => [r.id, r]));
    const plan = planStandardHours(rows.map(r => ({ id: r.id, employeeId: r.employeeId, date: r.date.toISOString().slice(0, 10), shiftStart: r.shiftStart, shiftEnd: r.shiftEnd, breakStart: r.breakStart, breakEnd: r.breakEnd, status: r.status })), rules, tz);
    const summary = { from, to, standardStart: rules.startTime, standardEnd: rules.endTime, alreadyStandard: plan.alreadyStandard, leftAloneBecauseOfBreak: plan.skippedBreak };
    if (dto.dryRun) {
      return {
        dryRun: true, ...summary,
        shifts: plan.change.map(c => { const r = byId.get(c.id)!; return { id: c.id, employee: `${r.employee.firstName} ${r.employee.lastName}`, department: r.employee.department, date: c.date, oldStart: c.oldStart, oldEnd: c.oldEnd, newStart: c.newStart, newEnd: c.newEnd, laundry: r.notes === 'LAUNDRY' }; }),
      };
    }
    const chosen = new Set(dto.ids);
    const todo = plan.change.filter(c => chosen.has(c.id));
    if (!todo.length) throw new BadRequestException('None of the chosen shifts need changing.');
    await this.prisma.$transaction(todo.map(c => this.prisma.schedule.update({ where: { id: c.id }, data: { shiftStart: c.newStart, shiftEnd: c.newEnd } })));
    await recordAudit(this.prisma, { propertyId, userId, action: 'SHIFTS_SET_TO_STANDARD', resource: 'SCHEDULE', details: { ...summary, changed: todo.length, shiftIds: todo.map(c => c.id) } });
    return { dryRun: false, ...summary, changed: todo.length };
  }

  async remove(id: string, propertyId: string, userId?: string) {
    const s = await this.prisma.schedule.findFirst({ where: { id, propertyId }, include: { employee: { select: { firstName: true, lastName: true } } } });
    if (!s) throw new NotFoundException('Schedule not found');
    const gone = await this.prisma.schedule.delete({ where: { id } });
    await recordAudit(this.prisma, { propertyId, userId, action: 'SCHEDULE_REMOVED', resource: 'SCHEDULE', resourceId: id, details: { employee: `${s.employee.firstName} ${s.employee.lastName}`, date: s.date.toISOString().slice(0, 10), shiftStart: s.shiftStart, shiftEnd: s.shiftEnd } });
    return gone;
  }
}
