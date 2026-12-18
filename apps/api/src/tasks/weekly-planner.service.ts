import { Injectable, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RoomTimingService } from './room-timing.service';
import { checkoutMinutes as roomCheckoutMinutes, stayoverEstimate } from './service-times';
import {
  DEFAULT_ALLOWANCE_MINUTES,
  DEFAULT_CHECKOUT_MINUTES,
  DEFAULT_SHIFT_MINUTES,
  DEFAULT_STAYOVER_MINUTES,
  PlannedDay,
  PlannerInput,
  PlannerStay,
  PlanResult,
  assignBlocks,
  mergeLinkedReservations,
  planWeek,
  roomNumberValue,
  totalServicesForStay,
} from './housekeeping-planner';

export interface PlannerSettings {
  checkoutMinutes: number;
  stayoverMinutes: number;
  shiftMinutes: number;
  allowanceMinutes: number;
}

export interface PlanOverrides {
  stayoversTotal?: number;
  checkouts?: Record<string, number>;
  housekeepers?: Record<string, number>;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const OCCUPIED_STATUSES = ['OCCUPIED_CLEAN', 'OCCUPIED_SERVICE_REQUIRED', 'OCCUPIED_CLEANING_IN_PROGRESS', 'DO_NOT_DISTURB'] as const;
const STAYOVER_CLEAN_TYPES = ['CLEANING_STAYOVER', 'CLEANING_DEEP', 'CLEANING_LIGHT'] as const;
const CHECKOUT_CLEAN_TYPES = ['CLEANING_CHECKOUT', 'CLEANING_DEEP', 'CLEANING_LIGHT'] as const;
const PLAN_DAYS = 7;

const utcDate = (s: string) => new Date(s + 'T00:00:00.000Z');
const dateStr = (d: Date) => d.toISOString().split('T')[0];
const addDays = (s: string, n: number) => dateStr(new Date(utcDate(s).getTime() + n * 86_400_000));
const diffDays = (from: string, to: string) => Math.round((utcDate(to).getTime() - utcDate(from).getTime()) / 86_400_000);

function boundedInt(value: unknown, min: number, max: number, label: string): number {
  const n = typeof value === 'string' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max) {
    throw new BadRequestException(`${label} must be a whole number between ${min} and ${max}`);
  }
  return n;
}

@Injectable()
export class WeeklyPlannerService {
  constructor(private prisma: PrismaService, private timing: RoomTimingService) {}

  private async blendedMinutes(propertyId: string): Promise<{ checkout: number; stayover: number } | null> {
    const [facts, t] = await Promise.all([this.timing.facts(propertyId), this.timing.get(propertyId)]);
    if (!facts.size) return null;
    const all = [...facts.values()];
    const avg = (f: (r: (typeof all)[number]) => number) => Math.round(all.reduce((s, r) => s + f(r), 0) / all.length);
    return { checkout: avg(r => roomCheckoutMinutes(r, t)), stayover: avg(r => stayoverEstimate(r, t)) };
  }

  async getSettings(propertyId: string): Promise<PlannerSettings> {
    const property = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { settings: true } });
    const saved = ((property?.settings as any)?.housekeepingPlanner ?? {}) as Partial<PlannerSettings>;
    // Until someone sets an average by hand, the week-ahead plan uses the average of the room-by-room times
    const blended = saved.checkoutMinutes === undefined || saved.stayoverMinutes === undefined ? await this.blendedMinutes(propertyId) : null;
    return {
      checkoutMinutes: saved.checkoutMinutes ?? blended?.checkout ?? DEFAULT_CHECKOUT_MINUTES,
      stayoverMinutes: saved.stayoverMinutes ?? blended?.stayover ?? DEFAULT_STAYOVER_MINUTES,
      shiftMinutes: saved.shiftMinutes ?? DEFAULT_SHIFT_MINUTES,
      allowanceMinutes: saved.allowanceMinutes ?? DEFAULT_ALLOWANCE_MINUTES,
    };
  }

  validateSettings(raw: Partial<Record<keyof PlannerSettings, unknown>>, base: PlannerSettings): PlannerSettings {
    const next: PlannerSettings = {
      checkoutMinutes: raw.checkoutMinutes === undefined ? base.checkoutMinutes : boundedInt(raw.checkoutMinutes, 5, 180, 'Check-out clean minutes'),
      stayoverMinutes: raw.stayoverMinutes === undefined ? base.stayoverMinutes : boundedInt(raw.stayoverMinutes, 5, 120, 'Stayover service minutes'),
      shiftMinutes: raw.shiftMinutes === undefined ? base.shiftMinutes : boundedInt(raw.shiftMinutes, 120, 720, 'Shift minutes'),
      allowanceMinutes: raw.allowanceMinutes === undefined ? base.allowanceMinutes : boundedInt(raw.allowanceMinutes, 0, 240, 'Break/travel allowance minutes'),
    };
    if (next.allowanceMinutes >= next.shiftMinutes) throw new BadRequestException('Break/travel allowance must be shorter than the shift');
    return next;
  }

  async saveSettings(propertyId: string, raw: Partial<Record<keyof PlannerSettings, unknown>>): Promise<PlannerSettings> {
    const next = this.validateSettings(raw, await this.getSettings(propertyId));
    const property = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { settings: true } });
    if (!property) throw new BadRequestException('Property not found');
    await this.prisma.property.update({
      where: { id: propertyId },
      data: { settings: { ...((property.settings as Record<string, unknown>) ?? {}), housekeepingPlanner: { ...next } } },
    });
    return next;
  }

  parseOverrides(raw: string | undefined, start: string): PlanOverrides {
    if (!raw) return {};
    let parsed: any;
    try { parsed = JSON.parse(raw); } catch { throw new BadRequestException('overrides must be valid JSON'); }
    const out: PlanOverrides = {};
    const validDays = new Set(Array.from({ length: PLAN_DAYS }, (_, i) => addDays(start, i)));
    if (parsed.stayoversTotal !== undefined && parsed.stayoversTotal !== null) {
      out.stayoversTotal = boundedInt(parsed.stayoversTotal, 0, 500, 'Total stayover rooms');
    }
    for (const key of ['checkouts', 'housekeepers'] as const) {
      const map = parsed[key];
      if (map === undefined || map === null) continue;
      if (typeof map !== 'object') throw new BadRequestException(`${key} overrides must be an object keyed by date`);
      out[key] = {};
      for (const [day, value] of Object.entries(map)) {
        if (!validDays.has(day)) throw new BadRequestException(`${key} override has a date outside the plan week: ${day}`);
        if (value === null || value === '') continue;
        out[key]![day] = boundedInt(value, 0, key === 'checkouts' ? 300 : 30, `${key} for ${day}`);
      }
    }
    return out;
  }

  async scheduledHousekeepers(propertyId: string, days: string[]) {
    const rows = await this.prisma.schedule.findMany({
      where: { propertyId, date: { in: days.map(utcDate) }, status: { notIn: ['ABSENT', 'CANCELLED'] } },
      include: { employee: true },
    });
    const byDay = new Map<string, { id: string; firstName: string; lastName: string }[]>();
    for (const s of rows) {
      const e = s.employee;
      if (e.status !== 'ACTIVE' || e.department !== 'HOUSEKEEPING') continue;
      if (e.jobRole?.toLowerCase().includes('laundry') || s.notes === 'LAUNDRY') continue;
      const key = dateStr(s.date);
      const list = byDay.get(key) ?? [];
      list.push({ id: e.id, firstName: e.firstName, lastName: e.lastName });
      byDay.set(key, list);
    }
    for (const list of byDay.values()) {
      list.sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName));
    }
    return byDay;
  }

  async compute(propertyId: string, start: string, settings: PlannerSettings, overrides: PlanOverrides = {}) {
    if (!DATE_RE.test(start) || Number.isNaN(utcDate(start).getTime())) throw new BadRequestException('start must be a YYYY-MM-DD date');
    const days = Array.from({ length: PLAN_DAYS }, (_, i) => addDays(start, i));
    const last = days[PLAN_DAYS - 1];

    const property = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { timezone: true } });
    const tz = property?.timezone || 'UTC';
    const localDate = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

    const [rooms, reservations, scheduledByDay] = await Promise.all([
      this.prisma.room.findMany({
        where: { propertyId },
        select: { id: true, number: true, status: true, floor: { select: { number: true, name: true } } },
      }),
      this.prisma.reservation.findMany({
        where: {
          propertyId,
          status: { in: ['CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT'] },
          checkIn: { lte: utcDate(last) },
          checkOut: { gte: utcDate(start) },
        },
        select: { id: true, roomId: true, checkIn: true, checkOut: true, status: true, linkedReservationId: true, backToBackVerified: true },
      }),
      this.scheduledHousekeepers(propertyId, days),
    ]);
    const roomById = new Map(rooms.map(r => [r.id, r]));

    // Today's existing tasks (so the plan matches what Generate already created)
    const dayStart = utcDate(start);
    const dayEnd = new Date(dayStart.getTime() + 86_399_999);
    const todaysTasks = await this.prisma.task.findMany({
      where: {
        propertyId,
        status: { not: 'CANCELLED' },
        type: { in: ['CLEANING_CHECKOUT', 'CLEANING_STAYOVER', 'CLEANING_DEEP', 'CLEANING_LIGHT'] },
        OR: [
          { scheduledFor: { gte: dayStart, lte: dayEnd } },
          { scheduledFor: null, createdAt: { gte: dayStart, lte: dayEnd } },
        ],
      },
      select: { roomId: true, type: true },
    });
    const day0Serviced = new Set(todaysTasks.filter(t => t.type === 'CLEANING_STAYOVER' && t.roomId).map(t => t.roomId!));

    // Check-out cleans: every reservation departing in the window; day 0 also includes rooms that are
    // physically dirty or already tasked, because those still need cleaning today.
    const checkoutSets: Set<string>[] = days.map(() => new Set<string>());
    const stays: PlannerStay[] = [];
    const reservedRooms = new Set<string>();
    const coveringToday = new Set<string>();
    // Rooms whose guest arrived before today and stays past today: they cannot be a check-out today, whatever the room's status says
    const continuingToday = new Set<string>();

    const loaded = new Map(reservations.map(r => [r.id, r]));
    for (let depth = 0; depth < 5; depth++) {
      const missing = [...loaded.values()].map(r => r.linkedReservationId).filter((id): id is string => !!id && !loaded.has(id));
      if (!missing.length) break;
      const parents = await this.prisma.reservation.findMany({
        where: { propertyId, id: { in: missing } },
        select: { id: true, roomId: true, checkIn: true, checkOut: true, status: true, linkedReservationId: true, backToBackVerified: true },
      });
      if (!parents.length) break;
      parents.forEach(p => loaded.set(p.id, p));
    }
    const merged = mergeLinkedReservations(
      [...loaded.values()]
        .filter(r => roomById.has(r.roomId))
        .map(r => ({ id: r.id, roomId: r.roomId, checkIn: dateStr(r.checkIn), checkOut: dateStr(r.checkOut), linkedReservationId: r.linkedReservationId })),
    );
    const staySince = new Map<string, string>();
    let continuedUnverified = 0;

    for (const m of merged.stays) {
      const nights = diffDays(m.checkIn, m.checkOut);
      if (nights <= 0) continue;
      const arrivalIdx = diffDays(start, m.checkIn);
      const departIdx = diffDays(start, m.checkOut);
      if (departIdx < 0) continue;
      reservedRooms.add(m.roomId);
      if (arrivalIdx <= 0 && departIdx >= 0) coveringToday.add(m.roomId);
      if (arrivalIdx < 0 && departIdx > 0 && loaded.get(m.id)?.status !== 'CHECKED_OUT') continuingToday.add(m.roomId);
      if (departIdx < PLAN_DAYS) checkoutSets[departIdx].add(m.roomId);
      if (m.chainLength > 1 && !loaded.get(m.id)?.backToBackVerified) continuedUnverified++;
      staySince.set(m.id, m.checkIn);
      const flags = days.map((_, j) => j > arrivalIdx && j < departIdx);
      if (!flags.some(Boolean)) continue;
      stays.push({
        id: m.id,
        roomId: m.roomId,
        nights,
        flags,
        servicesDone: 0,
        lastServiceIdx: arrivalIdx,
        stayoverDaysLeft: Math.max(0, departIdx - Math.max(arrivalIdx + 1, 0)),
      });
    }

    for (const room of rooms) {
      if ((room.status === 'CHECKOUT_PENDING' || room.status === 'DIRTY_VACANT') && !continuingToday.has(room.id)) checkoutSets[0].add(room.id);
    }
    for (const t of todaysTasks) {
      if (t.roomId && !continuingToday.has(t.roomId) && (CHECKOUT_CLEAN_TYPES as readonly string[]).includes(t.type) && t.type !== 'CLEANING_STAYOVER') {
        checkoutSets[0].add(t.roomId);
      }
    }

    let unknownDeparture = 0;
    for (const room of rooms) {
      if (!(OCCUPIED_STATUSES as readonly string[]).includes(room.status)) continue;
      if (coveringToday.has(room.id) || reservedRooms.has(room.id)) continue;
      unknownDeparture++;
      stays.push({
        id: `unknown-${room.id}`,
        roomId: room.id,
        nights: null,
        flags: days.map(() => true),
        servicesDone: 0,
        lastServiceIdx: -1,
        stayoverDaysLeft: 99,
      });
    }

    const stayRoomIds = [...new Set(stays.map(s => s.roomId))];
    const history = stayRoomIds.length
      ? await this.prisma.task.findMany({
          where: {
            propertyId,
            roomId: { in: stayRoomIds },
            status: 'COMPLETED',
            type: { in: [...STAYOVER_CLEAN_TYPES] },
            completedAt: { not: null },
          },
          select: { roomId: true, completedAt: true },
        })
      : [];
    const historyByRoom = new Map<string, string[]>();
    for (const h of history) {
      const d = localDate(h.completedAt!);
      if (d >= start) continue;
      historyByRoom.set(h.roomId!, [...(historyByRoom.get(h.roomId!) ?? []), d]);
    }

    let assumedHistory = 0;
    const needsStagger = stays
      .filter(s => {
        const since = staySince.get(s.id) ?? '0000-00-00';
        return !(historyByRoom.get(s.roomId) ?? []).some(d => d > since) && s.lastServiceIdx < 0;
      })
      .sort((a, b) => roomNumberValue(roomById.get(a.roomId)!.number) - roomNumberValue(roomById.get(b.roomId)!.number));
    const staggerIdx = new Map(needsStagger.map((s, i) => [s.id, i]));

    for (const s of stays) {
      const arrivalIdx = s.lastServiceIdx;
      const res = staySince.has(s.id);
      const since = staySince.get(s.id) ?? '0000-00-00';
      const records = (historyByRoom.get(s.roomId) ?? []).filter(d => d > since).sort();
      s.recentServiceIdxs = [];
      if (records.length) {
        s.servicesDone = records.length;
        s.lastServiceIdx = Math.max(s.lastServiceIdx, diffDays(start, records[records.length - 1]));
        s.recentServiceIdxs = records.map(d => diffDays(start, d)).filter(i => i >= -6);
      } else if (s.lastServiceIdx < 0) {
        assumedHistory++;
        const stagger = -(1 + ((staggerIdx.get(s.id) ?? 0) % 3));
        if (s.nights !== null && res) {
          const elapsed = Math.max(0, -s.lastServiceIdx - 1);
          const totalDays = Math.max(1, s.nights - 1);
          s.servicesDone = Math.min(totalServicesForStay(s.nights), Math.floor((totalServicesForStay(s.nights) * elapsed) / totalDays));
        }
        s.lastServiceIdx = Math.max(s.lastServiceIdx, stagger);
        s.recentServiceIdxs = [s.lastServiceIdx, s.lastServiceIdx - 2, s.lastServiceIdx - 4].filter(i => i >= -6 && i > arrivalIdx);
      }
    }

    const housekeeperNames = days.map(d => scheduledByDay.get(d) ?? []);
    const timing = await this.timing.get(propertyId);
    const input: PlannerInput = {
      days,
      rooms: rooms.map(r => ({ id: r.id, number: r.number })),
      checkoutRoomIdsByDay: checkoutSets.map(s => [...s]),
      stays: overrides.stayoversTotal !== undefined ? [] : stays,
      day0ServicedRoomIds: day0Serviced,
      housekeepersByDay: days.map((d, i) => overrides.housekeepers?.[d] ?? housekeeperNames[i].length),
      manualCheckoutsByDay: days.map(d => overrides.checkouts?.[d]),
      manualStayoversTotal: overrides.stayoversTotal,
      restBreakMinutes: timing.restBreaks ? timing.restBreakMinutes : 0,
      ...settings,
    };
    const result: PlanResult = planWeek(input);

    return {
      days,
      rooms,
      roomById,
      input,
      result,
      housekeeperNames,
      continuingRoomIds: [...continuingToday],
      liveStayoverCounts: days.map((_, i) => stays.filter(s => s.flags[i]).length),
      assumptions: { roomsWithoutServiceHistory: assumedHistory, unknownDeparture, continuedByNameMatch: continuedUnverified },
    };
  }

  private nameFor(list: { firstName: string; lastName: string }[], index: number, whatIf: boolean) {
    const base = list[index];
    return base ? `${base.firstName} ${base.lastName}` : whatIf ? `Housekeeper ${index + 1} (what-if)` : `Housekeeper ${index + 1}`;
  }

  async getWeeklyPlan(propertyId: string, start: string, settingsOverride: Partial<Record<keyof PlannerSettings, unknown>>, overridesRaw?: string) {
    const saved = await this.getSettings(propertyId);
    const settings = this.validateSettings(settingsOverride, saved);
    const overrides = this.parseOverrides(overridesRaw, start);
    const ctx = await this.compute(propertyId, start, settings, overrides);
    const { result, roomById, housekeeperNames } = ctx;

    const dayViews = result.days.map((day, i) => {
      const hkCount = day.housekeepers;
      const hkList = housekeeperNames[i];
      const whatIf = hkCount !== hkList.length;
      const names = Array.from({ length: hkCount }, (_, k) => this.nameFor(hkList, k, whatIf));

      let items: { id: string; number: string; type: 'CO' | 'SO'; minutes: number }[];
      if (day.manual) {
        items = [
          ...Array.from({ length: day.checkoutCount }, (_, k) => ({ id: `co${k}`, number: String(k), type: 'CO' as const, minutes: settings.checkoutMinutes })),
          ...Array.from({ length: day.stayoverServiceCount }, (_, k) => ({ id: `so${k}`, number: String(day.checkoutCount + k), type: 'SO' as const, minutes: settings.stayoverMinutes })),
        ];
      } else {
        items = [
          ...day.checkoutRoomIds.map(id => ({ id: `co-${id}`, number: roomById.get(id)?.number ?? '0', type: 'CO' as const, minutes: settings.checkoutMinutes })),
          ...day.stayoverServiceRoomIds.map(id => ({ id: `so-${id}`, number: roomById.get(id)?.number ?? '0', type: 'SO' as const, minutes: settings.stayoverMinutes })),
        ];
      }
      const owner = hkCount > 0 ? assignBlocks(items, new Array(hkCount).fill(0)) : new Map<string, number>();
      const assignments = names.map((name, k) => {
        const mine = items.filter(it => owner.get(it.id) === k).sort((a, b) => roomNumberValue(a.number) - roomNumberValue(b.number));
        const minutes = mine.reduce((s, it) => s + it.minutes, 0);
        return {
          name,
          whatIf: !hkList[k],
          checkouts: mine.filter(m => m.type === 'CO').length,
          stayovers: mine.filter(m => m.type === 'SO').length,
          minutes,
          hours: Math.round((minutes / 60) * 10) / 10,
          rooms: day.manual ? [] : mine.map(m => ({ number: m.number, type: m.type, minutes: m.minutes })),
        };
      });

      return {
        ...day,
        checkoutRoomNumbers: day.checkoutRoomIds.map(id => roomById.get(id)?.number).filter(Boolean).sort((a, b) => roomNumberValue(a!) - roomNumberValue(b!)),
        stayoverRoomNumbers: day.stayoverServiceRoomIds.map(id => roomById.get(id)?.number).filter(Boolean),
        scheduledHousekeepers: hkList.length,
        liveStayoverOccupied: ctx.liveStayoverCounts[i],
        assignments,
      };
    });

    const fmt = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
    const alerts: { date: string; level: 'critical' | 'warning'; message: string }[] = [];
    for (const d of result.days) {
      if (d.status === 'NO_STAFF') {
        alerts.push({ date: d.date, level: 'critical', message: `${fmt(d.date)}: ${d.totalHours} h of cleaning (${d.checkoutCount} check-outs, ${d.stayoverServiceCount} stayovers) but no housekeepers are scheduled.` });
      } else if (d.status === 'OVERTIME') {
        alerts.push({ date: d.date, level: 'critical', message: `${fmt(d.date)}: ${d.avgHoursPerHousekeeper} h per housekeeper exceeds the ${settings.shiftMinutes / 60} h shift. Add ${d.extraHousekeepersNeeded} housekeeper${d.extraHousekeepersNeeded === 1 ? '' : 's'} (${d.extraHoursNeeded} h over productive capacity).` });
      } else if (d.status === 'TIGHT') {
        alerts.push({ date: d.date, level: 'warning', message: `${fmt(d.date)}: ${d.avgHoursPerHousekeeper} h per housekeeper leaves no room for breaks and travel (${(settings.shiftMinutes - settings.allowanceMinutes) / 60} h productive).` });
      }
      if (d.deferredStayoverCount > 0) {
        alerts.push({ date: d.date, level: 'warning', message: `${fmt(d.date)}: ${d.deferredStayoverCount} stayover service${d.deferredStayoverCount === 1 ? '' : 's'} held back because check-outs fill the shift; they roll to the following days.` });
      }
    }
    const unmet = result.compliance.filter(c => !c.met && !c.onRequestOnly);
    for (const c of unmet) {
      alerts.push({ date: result.days[0].date, level: 'warning', message: `Room ${roomById.get(c.roomId)?.number}: ${c.planned} of ${c.required} required stayover services fit this week.` });
    }

    const stayCompliance = result.compliance.map(c => ({
      roomNumber: roomById.get(c.roomId)?.number,
      nights: c.nights,
      required: c.required,
      planned: c.planned,
      met: c.met,
      onRequestOnly: c.onRequestOnly,
    }));

    const rotationRows = [...result.rotation.entries()]
      .map(([roomId, marks]) => {
        const room = roomById.get(roomId)!;
        const c = result.compliance.find(x => x.roomId === roomId);
        return { roomId, number: room.number, floor: room.floor?.number ?? null, marks, nights: c?.nights ?? null, onRequestOnly: c?.onRequestOnly ?? false, planned: c?.planned ?? 0, required: c?.required ?? 0 };
      })
      .sort((a, b) => roomNumberValue(a.number) - roomNumberValue(b.number));

    const weekMinutes = result.days.reduce((s, d) => s + d.totalMinutes, 0);
    return {
      start,
      settings,
      savedSettings: saved,
      overrides,
      days: dayViews,
      rotation: rotationRows,
      compliance: {
        stays: stayCompliance.filter(c => !c.onRequestOnly).length,
        met: stayCompliance.filter(c => !c.onRequestOnly && c.met).length,
        onRequestOnly: stayCompliance.filter(c => c.onRequestOnly).length,
        details: stayCompliance,
      },
      totals: {
        checkouts: result.days.reduce((s, d) => s + d.checkoutCount, 0),
        stayovers: result.days.reduce((s, d) => s + d.stayoverServiceCount, 0),
        minutes: weekMinutes,
        hours: Math.round((weekMinutes / 60) * 10) / 10,
      },
      alerts,
      assumptions: ctx.assumptions,
    };
  }
}

export type { PlannedDay };
