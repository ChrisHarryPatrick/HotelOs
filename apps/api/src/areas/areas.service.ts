import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AreaCategory } from '@prisma/client';
import { CreateAreaDto, UpdateAreaDto } from './dto/area.dto';
import { StaffingService } from '../staffing/staffing.service';
import { addDays, todayIn, weekOf, zonedToUtc, localParts } from '../staff/dates';
import { assessArea, suggestDay } from './area-cleaning';

const OPEN = ['PENDING', 'ASSIGNED', 'IN_PROGRESS'] as const;

export function areaCodeFrom(name: string): string {
  return name.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'AREA';
}

@Injectable()
export class AreasService {
  constructor(private prisma: PrismaService, private staffing: StaffingService) {}

  findAll(propertyId: string, category?: AreaCategory) {
    return this.prisma.area.findMany({
      where: { propertyId, ...(category ? { category } : {}) },
      include: { floor: true, building: { select: { id: true, name: true } }, tasks: { where: { status: { in: ['PENDING', 'ASSIGNED', 'IN_PROGRESS'] } }, select: { id: true, type: true, status: true, priority: true } } },
      orderBy: [{ category: 'asc' }, { name: 'asc' }],
    });
  }

  async cleaningDue(propertyId: string) {
    const property = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { timezone: true } });
    const tz = property?.timezone || 'UTC';
    const today = todayIn(tz);
    const week = weekOf(today);
    const weekStartUtc = zonedToUtc(week.start, '00:00', tz);
    const dayStartUtc = (d: string) => new Date(d + 'T00:00:00.000Z');

    const [areas, doneWeek, lastDone, openTasks, room] = await Promise.all([
      this.prisma.area.findMany({ where: { propertyId, status: 'active' }, select: { id: true, name: true, category: true, estimatedMinutes: true, timesPerWeek: true }, orderBy: [{ category: 'asc' }, { name: 'asc' }] }),
      this.prisma.task.groupBy({ by: ['areaId'], where: { propertyId, type: 'CLEANING_PUBLIC_AREA', areaId: { not: null }, status: 'COMPLETED', completedAt: { gte: weekStartUtc } }, _count: { _all: true } }),
      this.prisma.task.groupBy({ by: ['areaId'], where: { propertyId, type: 'CLEANING_PUBLIC_AREA', areaId: { not: null }, status: 'COMPLETED' }, _max: { completedAt: true } }),
      this.prisma.task.findMany({ where: { propertyId, type: 'CLEANING_PUBLIC_AREA', areaId: { not: null }, status: { in: [...OPEN] } }, select: { areaId: true, scheduledFor: true, estimatedMinutes: true, status: true, assignedEmployee: { select: { firstName: true, lastName: true } } }, orderBy: { scheduledFor: 'asc' } }),
      this.staffing.spareByDay(propertyId, 7),
    ]);

    // Area jobs already planned use up part of a day's spare time, so suggestions do not all pile onto one day
    const spare = new Map(room.map(d => [d.date, { ...d }]));
    for (const t of openTasks) {
      const d = t.scheduledFor ? t.scheduledFor.toISOString().slice(0, 10) : null;
      const row = d ? spare.get(d) : undefined;
      if (row && row.spareMinutes !== null) row.spareMinutes = Math.max(0, row.spareMinutes - (t.estimatedMinutes ?? 0));
    }

    const rank = { overdue: 0, due: 1, scheduled: 2, ok: 3, done_week: 4, as_needed: 5 } as const;
    const rows = areas.map(a => {
      const mine = openTasks.filter(t => t.areaId === a.id);
      const lastAt = lastDone.find(x => x.areaId === a.id)?._max.completedAt ?? null;
      const assessment = assessArea({
        timesPerWeek: a.timesPerWeek,
        doneThisWeek: doneWeek.find(x => x.areaId === a.id)?._count._all ?? 0,
        lastCleanedOn: lastAt ? localParts(lastAt, tz).date : null,
        plannedAhead: mine.filter(t => t.scheduledFor && t.scheduledFor >= dayStartUtc(today)).length,
        missedOpen: mine.filter(t => t.scheduledFor && t.scheduledFor < dayStartUtc(today)).length,
      }, today);
      return { a, lastAt, assessment };
    }).sort((x, y) => rank[x.assessment.state] - rank[y.assessment.state] || x.a.name.localeCompare(y.a.name));

    const out = rows.map(({ a, lastAt, assessment }) => {
      let suggestion = null as ReturnType<typeof suggestDay>;
      if (assessment.state === 'due' || assessment.state === 'overdue') {
        suggestion = suggestDay(a.estimatedMinutes, assessment.mustBeToday, today, [...spare.values()]);
        const row = suggestion ? spare.get(suggestion.date) : undefined;
        if (row && row.spareMinutes !== null) row.spareMinutes = Math.max(0, row.spareMinutes - a.estimatedMinutes);
      }
      return {
        id: a.id, name: a.name, category: a.category, estimatedMinutes: a.estimatedMinutes, timesPerWeek: a.timesPerWeek,
        doneThisWeek: doneWeek.find(x => x.areaId === a.id)?._count._all ?? 0, remainingThisWeek: assessment.remaining,
        planned: openTasks.filter(t => t.areaId === a.id && t.scheduledFor).map(t => ({
          date: t.scheduledFor!.toISOString().slice(0, 10), status: t.status,
          assignedTo: t.assignedEmployee ? `${t.assignedEmployee.firstName} ${t.assignedEmployee.lastName}` : null,
        })),
        lastCleanedAt: lastAt, state: assessment.state, reason: assessment.reason, mustBeToday: assessment.mustBeToday, suggestion,
      };
    });
    return {
      today, weekStart: week.start, weekEnd: week.end,
      summary: { due: out.filter(a => a.state === 'due').length, overdue: out.filter(a => a.state === 'overdue').length },
      areas: out,
    };
  }

  async findOne(id: string, propertyId: string) {
    const a = await this.prisma.area.findFirst({ where: { id, propertyId } });
    if (!a) throw new NotFoundException('Area not found');
    return a;
  }

  async create(dto: CreateAreaDto, propertyId: string) {
    const name = dto.name.trim();
    await this.assertNameFree(name, propertyId);
    const base = areaCodeFrom(name);
    let code = base;
    for (let n = 2; await this.prisma.area.findFirst({ where: { propertyId, code }, select: { id: true } }); n++) code = `${base}-${n}`;
    return this.prisma.area.create({
      data: {
        propertyId, name, code, category: dto.category,
        estimatedMinutes: dto.estimatedMinutes ?? 15,
        cleaningFrequencyMinutes: dto.cleaningFrequencyMinutes ?? null,
        timesPerWeek: dto.timesPerWeek ?? null,
        description: dto.description?.trim() || null,
      },
    });
  }

  async update(id: string, dto: UpdateAreaDto, propertyId: string) {
    await this.findOne(id, propertyId);
    const data: any = {};
    if (dto.name !== undefined) { data.name = dto.name.trim(); await this.assertNameFree(data.name, propertyId, id); }
    for (const k of ['category', 'estimatedMinutes', 'cleaningFrequencyMinutes', 'timesPerWeek'] as const) if (dto[k] !== undefined) data[k] = dto[k];
    if (dto.description !== undefined) data.description = dto.description.trim() || null;
    return this.prisma.area.update({ where: { id }, data });
  }

  async remove(id: string, propertyId: string) {
    await this.findOne(id, propertyId);
    const [tasks, reports] = await Promise.all([
      this.prisma.task.count({ where: { areaId: id } }),
      this.prisma.maintenanceReport.count({ where: { areaId: id } }),
    ]);
    if (tasks || reports) throw new ConflictException(`This area has ${tasks ? `${tasks} cleaning task${tasks > 1 ? 's' : ''}` : ''}${tasks && reports ? ' and ' : ''}${reports ? `${reports} maintenance report${reports > 1 ? 's' : ''}` : ''} on record, so it cannot be deleted.`);
    return this.prisma.area.delete({ where: { id } });
  }

  private async assertNameFree(name: string, propertyId: string, exceptId?: string) {
    const clash = await this.prisma.area.findFirst({ where: { propertyId, name: { equals: name, mode: 'insensitive' }, ...(exceptId ? { NOT: { id: exceptId } } : {}) }, select: { id: true } });
    if (clash) throw new ConflictException(`There is already an area called "${name}".`);
  }
}
