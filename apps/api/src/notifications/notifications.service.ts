import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { todayIn } from '../staff/dates';
import { KEY_RE, RawItem, buildItems, summarize } from './notification-rules';

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const dayLabel = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

@Injectable()
export class NotificationsService {
  constructor(private prisma: PrismaService) {}

  async list(propertyId: string, userId: string, now: Date = new Date()) {
    const property = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { timezone: true } });
    const today = todayIn(property?.timezone || 'UTC', now);
    const [leave, reports, seenRows] = await Promise.all([
      this.prisma.leaveRequest.findMany({ where: { propertyId, status: 'PENDING' }, orderBy: { createdAt: 'asc' }, take: 200, include: { employee: { select: { firstName: true, lastName: true } } } }),
      this.prisma.maintenanceReport.findMany({
        where: { propertyId, status: { in: ['OPEN', 'RESOLVED'] } },
        orderBy: { createdAt: 'asc' }, take: 200, include: { room: { select: { number: true } }, area: { select: { name: true } } },
      }),
      this.prisma.notificationSeen.findMany({ where: { userId }, select: { itemKey: true } }),
    ]);

    const raw: RawItem[] = [];
    for (const l of leave) {
      const span = l.startDate.getTime() === l.endDate.getTime() ? dayLabel(ymd(l.startDate)) : `${dayLabel(ymd(l.startDate))} to ${dayLabel(ymd(l.endDate))}`;
      raw.push({ kind: 'leave', id: l.id, title: `${l.employee.firstName} ${l.employee.lastName} asked for time off`, detail: `${span}${l.allDay ? '' : ` (${l.startTime}-${l.endTime})`}`, at: l.createdAt, startsOn: ymd(l.startDate) });
    }
    for (const r of reports) {
      const where = r.room ? `Room ${r.room.number}` : r.area?.name ?? '';
      if (r.status === 'OPEN') raw.push({ kind: 'maint-open', id: r.id, title: `${r.isGuestDamage ? 'Guest damage reported' : 'New maintenance report'}: ${r.title}`, detail: [where, r.priority.toLowerCase()].filter(Boolean).join(' · '), at: r.createdAt, priority: r.priority });
      // RESOLVED means the technician is done and a manager still has to approve it
      else raw.push({ kind: 'maint-approval', id: r.id, title: `Work finished, needs your approval: ${r.title}`, detail: where, at: r.resolvedAt ?? r.updatedAt, priority: r.priority });
    }
    const items = buildItems(raw, new Set(seenRows.map(s => s.itemKey)), now, today);
    return { serverTime: now.toISOString(), counts: summarize(items), items };
  }

  // Remembers that this manager has opened these items. Only touches the caller's own read marks.
  async markSeen(userId: string, keys: string[]) {
    const unique = [...new Set(keys)];
    if (unique.length > 200) throw new BadRequestException('Too many items at once.');
    if (unique.some(k => !KEY_RE.test(k))) throw new BadRequestException('One of the items is not valid.');
    if (!unique.length) return { marked: 0 };
    const res = await this.prisma.notificationSeen.createMany({ data: unique.map(itemKey => ({ userId, itemKey })), skipDuplicates: true });
    return { marked: res.count };
  }
}
