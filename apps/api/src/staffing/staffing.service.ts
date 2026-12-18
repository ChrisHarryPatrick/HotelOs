import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { WeeklyPlannerService } from '../tasks/weekly-planner.service';
import { NotFoundException } from '@nestjs/common';
import { addDays, dayDiff, localParts, parseDay, todayIn } from '../staff/dates';
import { approvedLeaveDays } from '../leave/leave-rules';
import { HistoryStats, OutlookDayInput, buildOutlook, headline } from './staffing-outlook';
import { baselineFor, chooseModel } from './demand-model';
import { ImpactDayInput, assessDay, assessRequest } from './leave-impact';

const ROOM_CLEANS = ['CLEANING_CHECKOUT', 'CLEANING_STAYOVER', 'CLEANING_DEEP', 'CLEANING_LIGHT'] as const;
const HISTORY_DAYS = 56;
const ymd = (d: Date) => d.toISOString().slice(0, 10);

@Injectable()
export class StaffingService {
  constructor(private prisma: PrismaService, private planner: WeeklyPlannerService) {}

  async history(propertyId: string, today: string, tz: string, settings: { checkoutMinutes: number; stayoverMinutes: number }): Promise<HistoryStats & { daysWithData: number; perDay: Record<string, number> }> {
    const since = new Date(Date.now() - HISTORY_DAYS * 86_400_000);
    const done = await this.prisma.task.findMany({
      where: { propertyId, status: 'COMPLETED', type: { in: [...ROOM_CLEANS] }, completedAt: { gte: since } },
      select: { type: true, estimatedMinutes: true, completedAt: true },
    });
    const perDay = new Map<string, number>();
    for (const t of done) {
      const day = localParts(t.completedAt!, tz).date;
      if (day >= today) continue;
      const minutes = t.estimatedMinutes ?? (t.type === 'CLEANING_CHECKOUT' ? settings.checkoutMinutes : settings.stayoverMinutes);
      perDay.set(day, (perDay.get(day) ?? 0) + minutes);
    }
    const byWeekdayRaw: Record<number, number[]> = {};
    const recent: number[] = [];
    const previous: number[] = [];
    for (const [day, minutes] of [...perDay.entries()].sort((a, b) => b[0].localeCompare(a[0]))) {
      const dow = new Date(day + 'T00:00:00Z').getUTCDay();
      (byWeekdayRaw[dow] ??= []).push(minutes);
      const age = Math.round((Date.parse(today + 'T00:00:00Z') - Date.parse(day + 'T00:00:00Z')) / 86_400_000);
      (age <= 28 ? recent : previous).push(minutes);
    }
    const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
    const byWeekday: HistoryStats['byWeekday'] = {};
    for (const [dow, xs] of Object.entries(byWeekdayRaw)) { const last6 = xs.slice(0, 6); byWeekday[+dow] = { avgMinutes: avg(last6)!, samples: last6.length }; }
    return { byWeekday, recentAvgMinutes: avg(recent), previousAvgMinutes: avg(previous), recentDays: recent.length, previousDays: previous.length, daysWithData: perDay.size, perDay: Object.fromEntries(perDay) };
  }

  private async analyse(propertyId: string, days: string[]) {
    const property = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { timezone: true } });
    const tz = property?.timezone || 'UTC';
    const today = todayIn(tz);
    const span = days.length;
    const settings = await this.planner.getSettings(propertyId);
    const capacity = Math.max(60, settings.shiftMinutes - settings.allowanceMinutes);

    // Demand from the uploaded reservations, worked out as if there were plenty of staff so a shortage cannot hide the real need
    const plenty = (ds: string[]) => ({ housekeepers: Object.fromEntries(ds.map(d => [d, 30])) });
    const starts = Array.from({ length: Math.ceil(span / 7) }, (_, i) => i * 7);
    const weeks = await Promise.all(starts.map(o => this.planner.compute(propertyId, days[o], settings, plenty(days.slice(o, o + 7)))));
    const forecast = new Map<string, number>();
    const planned = new Map<string, { checkouts: number; stayovers: number; minutes: number }>();
    weeks.forEach(w => w.result.days.forEach(d => { forecast.set(d.date, d.totalMinutes); planned.set(d.date, { checkouts: d.checkoutCount, stayovers: d.stayoverServiceCount, minutes: d.totalMinutes }); }));

    // Reservations only say something about days up to the latest arrival we know of
    const latest = await this.prisma.reservation.aggregate({ where: { propertyId, status: { in: ['CONFIRMED', 'CHECKED_IN'] } }, _max: { checkIn: true } });
    const coverageThrough = latest._max.checkIn ? ymd(latest._max.checkIn) : null;
    const lastUpload = await this.prisma.auditLog.findFirst({ where: { propertyId, action: 'RESERVATION_IMPORT' }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } });

    const [scheduledByDay, history, pending, roster, onLeave] = await Promise.all([
      this.planner.scheduledHousekeepers(propertyId, days),
      this.history(propertyId, today, tz, settings),
      this.prisma.leaveRequest.findMany({
        where: { propertyId, status: 'PENDING', allDay: true, employee: { department: 'HOUSEKEEPING' }, startDate: { lte: parseDay(days[span - 1]) }, endDate: { gte: parseDay(days[0]) } },
        include: { employee: { select: { id: true, firstName: true, lastName: true } } },
      }),
      this.prisma.employee.findMany({ where: { propertyId, status: 'ACTIVE', department: 'HOUSEKEEPING' }, select: { id: true, firstName: true, lastName: true, jobRole: true } }),
      approvedLeaveDays(this.prisma, propertyId, days[0], days[span - 1]),
    ]);
    const housekeepers = roster.filter(e => !e.jobRole?.toLowerCase().includes('laundry'));

    const model = chooseModel(history.perDay);
    const beyondList = (date: string) => (coverageThrough === null ? 0 : Math.max(0, dayDiff(coverageThrough, date) - 1));
    const covered = days.filter(d => d >= today && beyondList(d) === 0 && forecast.has(d)).slice(0, 3).map(d => forecast.get(d)!);
    const guestListLevel = covered.length ? covered.reduce((a, b) => a + b, 0) / covered.length : null;

    const inputs: OutlookDayInput[] = days.map(date => {
      const scheduled = scheduledByDay.get(date) ?? [];
      const scheduledIds = new Set(scheduled.map(s => s.id));
      const waiting = pending.filter(p => ymd(p.startDate) <= date && ymd(p.endDate) >= date && scheduledIds.has(p.employeeId));
      return {
        date, daysAhead: Math.max(0, dayDiff(today, date)),
        forecastMinutes: coverageThrough !== null ? forecast.get(date) ?? null : null,
        daysBeyondList: beyondList(date),
        baselineMinutes: baselineFor(model, history.perDay, date, guestListLevel),
        scheduled: scheduled.length,
        scheduledIfLeaveApproved: scheduled.length - new Set(waiting.map(w => w.employeeId)).size,
        pendingLeaveNames: waiting.map(w => `${w.employee.firstName} ${w.employee.lastName}`),
        availableNames: housekeepers.filter(e => !scheduledIds.has(e.id) && !onLeave.get(e.id)?.has(date)).map(e => `${e.firstName} ${e.lastName}`),
      };
    });
    const outlook = buildOutlook(inputs, history, capacity, model);
    return { tz, today, settings, capacity, coverageThrough, lastUpload, history, scheduledByDay, pending, planned, outlook, model };
  }

  async outlook(propertyId: string, horizon = 14) {
    const span = Math.max(7, Math.min(14, Math.floor(horizon) || 14));
    const tz0 = (await this.prisma.property.findUnique({ where: { id: propertyId }, select: { timezone: true } }))?.timezone || 'UTC';
    const days = Array.from({ length: span }, (_, i) => addDays(todayIn(tz0), i));
    const { today, capacity, coverageThrough, lastUpload, history, outlook, model } = await this.analyse(propertyId, days);
    return {
      generatedAt: new Date().toISOString(),
      today,
      capacityHoursPerHousekeeper: Math.round((capacity / 60) * 10) / 10,
      headline: headline(outlook),
      model: { method: model.method, label: model.label, errorPct: model.errorPct, testedDays: model.testedDays, confidence: model.confidence },
      sources: {
        reservationsThrough: coverageThrough,
        lastGuestListUpload: lastUpload?.createdAt ?? null,
        historyDays: history.daysWithData,
        trendPct: history.recentAvgMinutes && history.previousAvgMinutes && history.recentDays >= 6 && history.previousDays >= 6
          ? Math.round((history.recentAvgMinutes / history.previousAvgMinutes - 1) * 100) : null,
      },
      days: outlook,
    };
  }

  async spareByDay(propertyId: string, span = 7) {
    const tz = (await this.prisma.property.findUnique({ where: { id: propertyId }, select: { timezone: true } }))?.timezone || 'UTC';
    const days = Array.from({ length: span }, (_, i) => addDays(todayIn(tz), i));
    const { capacity, outlook } = await this.analyse(propertyId, days);
    return outlook.map(d => ({
      date: d.date,
      scheduledHousekeepers: d.scheduled,
      spareMinutes: d.expectedMinutes === null ? null : Math.max(0, d.scheduled * capacity - d.expectedMinutes),
    }));
  }

  // For one time-off request: day by day, can the hotel still do every check-out and stayover service on the guest list without them?
  async leaveImpact(propertyId: string, leaveId: string) {
    const leave = await this.prisma.leaveRequest.findFirst({ where: { id: leaveId, propertyId }, include: { employee: { select: { id: true, firstName: true, lastName: true, department: true, jobRole: true } } } });
    if (!leave) throw new NotFoundException('Time-off request not found');
    const name = `${leave.employee.firstName} ${leave.employee.lastName}`;
    const tz0 = (await this.prisma.property.findUnique({ where: { id: propertyId }, select: { timezone: true } }))?.timezone || 'UTC';
    const today = todayIn(tz0);
    const first = ymd(leave.startDate) > today ? ymd(leave.startDate) : today;
    const last = ymd(leave.endDate);
    const asked = Math.max(0, dayDiff(first, last) + 1);
    const capped = Math.min(asked, 28);
    const common = { leaveId, employee: name, status: leave.status, startDate: ymd(leave.startDate), endDate: ymd(leave.endDate), allDay: leave.allDay };

    if (leave.employee.department !== 'HOUSEKEEPING') {
      return { ...common, verdict: 'no_effect', summary: 'This is a maintenance request. It does not change housekeeping coverage. Check open work orders before approving.', days: [], sources: null, truncated: false };
    }
    if (capped === 0) return { ...common, verdict: 'no_effect', summary: 'These days have already passed.', days: [], sources: null, truncated: false };

    const days = Array.from({ length: capped }, (_, i) => addDays(first, i));
    const a = await this.analyse(propertyId, days);
    const lostMinutes = leave.allDay || !leave.startTime || !leave.endTime ? a.capacity : (() => { const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)); return Math.max(0, m(leave.endTime!) - m(leave.startTime!)); })();

    const lastSame = (date: string) => {
      let d = addDays(date, -7);
      while (d >= a.today) d = addDays(d, -7);
      const minutes = a.history.perDay[d];
      return minutes === undefined ? null : { date: d, minutes };
    };
    const impactDays = days.map(date => {
      const od = a.outlook.find(o => o.date === date)!;
      const pl = a.planned.get(date);
      const scheduled = a.scheduledByDay.get(date) ?? [];
      const covers = a.coverageThrough !== null && date <= a.coverageThrough;
      const dow = new Date(date + 'T00:00:00Z').getUTCDay();
      const typical = a.history.byWeekday[dow] && a.history.byWeekday[dow].samples >= 2 ? a.history.byWeekday[dow].avgMinutes : null;
      const rooms = pl ? pl.checkouts + pl.stayovers : 0;
      // Never ask less of the team than the guest list requires, even if past weeks were quieter
      const required = od.expectedMinutes === null ? null : Math.max(od.expectedMinutes, pl && a.coverageThrough !== null ? pl.minutes : 0);
      const input: ImpactDayInput = {
        date, weekday: od.weekday, scheduled: scheduled.length, employeeScheduled: scheduled.some(s => s.id === leave.employeeId),
        lostMinutes, capacityPerHousekeeper: a.capacity, requiredMinutes: required, guestListCovers: covers,
        checkouts: a.coverageThrough !== null && pl ? pl.checkouts : null, stayoverServices: a.coverageThrough !== null && pl ? pl.stayovers : null, guestListMinutes: a.coverageThrough !== null && pl ? pl.minutes : null,
        lastSameWeekday: lastSame(date), typicalMinutes: typical,
        othersPending: a.pending.filter(p => p.employeeId !== leave.employeeId && ymd(p.startDate) <= date && ymd(p.endDate) >= date && scheduled.some(s => s.id === p.employeeId)).length,
        avgMinutesPerRoom: rooms > 0 && pl ? pl.minutes / rooms : a.settings.checkoutMinutes,
      };
      return assessDay(input);
    });
    const result = assessRequest(impactDays);
    return {
      ...common, ...result, days: impactDays, truncated: asked > capped,
      sources: { reservationsThrough: a.coverageThrough, lastGuestListUpload: a.lastUpload?.createdAt ?? null, historyDays: a.history.daysWithData },
    };
  }
}
