import { BadRequestException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { execFile } from 'child_process';
import { mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { promisify } from 'util';
import { PrismaService } from '../prisma/prisma.service';
import { ParsedSummary, parseInHouseSummary } from './inhouse-summary-parser';
import { parseGuestList } from './guest-list-parser';
import { applyRoomSync, planRoomSync } from './room-status-sync';
import { recordHistory } from './guest-history.store';
import { ExistingReservation, HistoryStay, ReconcilePreview, RoomInfo, maskName, mergeStatus, planRoomStatusSync, reconcile, targetStatus } from './inhouse-reconcile';

const run = promisify(execFile);
const MAX_PDF_BYTES = 5 * 1024 * 1024;
const IMPORT_ROLES = ['PLATFORM_ADMIN', 'ORG_OWNER', 'GENERAL_MANAGER', 'HOUSEKEEPING_MANAGER', 'FRONT_DESK_MANAGER'];

export interface UploadedPdf { buffer: Buffer; size: number; originalname?: string }
export interface ImportUser { userId: string; role: string; organizationId: string }

export interface ImportDecisions {
  assignments: Record<string, string>;
  confirmedTurnovers: string[];
  separateTurnovers: string[];
  closeReservationIds: string[];
  cancelReservationIds: string[];
  applyDateMatches: boolean;
}

const dateOnly = (d: Date) => d.toISOString().slice(0, 10);
const utcDate = (s: string) => new Date(s + 'T00:00:00.000Z');

// Isolated so the PDF reader can be swapped for a library without touching the rest.
export async function extractPdfText(file: UploadedPdf): Promise<string> {
  if (!file?.buffer?.length) throw new BadRequestException('Choose a PDF file to upload.');
  if (file.size > MAX_PDF_BYTES) throw new BadRequestException('That file is larger than 5 MB.');
  if (file.buffer.subarray(0, 5).toString('latin1') !== '%PDF-') throw new BadRequestException('That file is not a PDF.');
  const dir = await mkdtemp(join(tmpdir(), 'hotelos-inhouse-'));
  try {
    const path = join(dir, 'report.pdf');
    await writeFile(path, file.buffer, { mode: 0o600 });
    const { stdout } = await run('pdftotext', ['-layout', '-enc', 'UTF-8', path, '-'], { timeout: 20_000, maxBuffer: 10 * 1024 * 1024 });
    return stdout;
  } catch (err: any) {
    if (err?.code === 'ENOENT') {
      throw new ServiceUnavailableException('Reading PDFs needs the "pdftotext" program on the server (install poppler: "brew install poppler" or "apt install poppler-utils").');
    }
    throw new BadRequestException('That PDF could not be read. Export the report again and retry.');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export function parseReport(text: string): ParsedSummary {
  if (/Standard Guest List Report/i.test(text)) return parseGuestList(text);
  if (/In House Summary/i.test(text)) return parseInHouseSummary(text);
  throw new BadRequestException('This is not a report HotelOS can read. Upload the "Standard Guest List" (preferred, it has room numbers) or the "In House Summary".');
}

function strArray(v: unknown, label: string, max = 500): string[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > max || v.some(x => typeof x !== 'string' || x.length > 64)) throw new BadRequestException(`${label} is invalid`);
  return v as string[];
}

export function parseDecisions(raw: string | undefined): ImportDecisions {
  if (!raw) return { assignments: {}, confirmedTurnovers: [], separateTurnovers: [], closeReservationIds: [], cancelReservationIds: [], applyDateMatches: true };
  let p: any;
  try { p = JSON.parse(raw); } catch { throw new BadRequestException('decisions must be valid JSON'); }
  const assignments: Record<string, string> = {};
  if (p.assignments !== undefined) {
    if (typeof p.assignments !== 'object' || p.assignments === null || Array.isArray(p.assignments)) throw new BadRequestException('assignments is invalid');
    for (const [k, v] of Object.entries(p.assignments)) {
      if (typeof v !== 'string' || k.length > 64 || v.length > 64) throw new BadRequestException('assignments is invalid');
      if (v) assignments[k] = v;
    }
  }
  return {
    assignments,
    confirmedTurnovers: strArray(p.confirmedTurnovers, 'confirmedTurnovers'),
    separateTurnovers: strArray(p.separateTurnovers, 'separateTurnovers'),
    closeReservationIds: strArray(p.closeReservationIds, 'closeReservationIds'),
    cancelReservationIds: strArray(p.cancelReservationIds, 'cancelReservationIds'),
    applyDateMatches: p.applyDateMatches !== false,
  };
}

@Injectable()
export class InHouseImportService {
  constructor(private prisma: PrismaService) {}

  async assertAccess(propertyId: string, user: ImportUser) {
    if (!IMPORT_ROLES.includes(user.role)) throw new ForbiddenException('Your role cannot import or change reservations.');
    const property = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { id: true, name: true, timezone: true, organizationId: true } });
    if (!property) throw new NotFoundException('Property not found');
    if (user.role !== 'PLATFORM_ADMIN' && property.organizationId !== user.organizationId) throw new ForbiddenException('You do not have access to this property.');
    return property;
  }

  private localDate(tz: string, d: Date) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  }

  private async load(property: { id: string; timezone: string }, parsed: ParsedSummary) {
    if (!parsed.generatedAtUtc) throw new BadRequestException('The report has no "generated" timestamp, so its date cannot be determined.');
    const reportDate = this.localDate(property.timezone, new Date(parsed.generatedAtUtc));

    const [rooms, reservations] = await Promise.all([
      this.prisma.room.findMany({ where: { propertyId: property.id }, select: { id: true, number: true, status: true, isOutOfOrder: true, roomType: { select: { code: true } } } }),
      this.prisma.reservation.findMany({
        where: {
          propertyId: property.id,
          OR: [
            { confirmationNumber: { in: [...parsed.rows.map(r => r.confirmNumber), ...parsed.cancelled] } },
            { status: 'CHECKED_IN' },
            { status: 'CONFIRMED', checkOut: { gte: utcDate(reportDate) } },
          ],
        },
        select: { id: true, roomId: true, confirmationNumber: true, checkIn: true, checkOut: true, status: true },
      }),
    ]);
    const roomInfo: RoomInfo[] = rooms.map(r => ({ id: r.id, number: r.number, typeCode: r.roomType?.code ?? null, status: r.status, outOfOrder: r.isOutOfOrder }));
    const roomById = new Map(rooms.map(r => [r.id, r]));
    const existing: ExistingReservation[] = reservations.map(r => ({
      id: r.id,
      roomId: r.roomId,
      roomNumber: roomById.get(r.roomId)?.number ?? '?',
      roomTypeCode: roomById.get(r.roomId)?.roomType?.code ?? null,
      confirmationNumber: r.confirmationNumber,
      checkIn: dateOnly(r.checkIn),
      checkOut: dateOnly(r.checkOut),
      status: r.status,
    }));
    const confirms = parsed.rows.map(r => r.confirmNumber);
    const [decided, past] = await Promise.all([
      this.prisma.guestLinkDecision.findMany({ where: { propertyId: property.id, OR: [{ departingConfirm: { in: confirms } }, { arrivingConfirm: { in: confirms } }] }, select: { departingConfirm: true, arrivingConfirm: true, decision: true } }),
      this.prisma.guestStayHistory.findMany({ where: { propertyId: property.id, depart: { lte: utcDate(parsed.rows.reduce((m, r) => (r.arrive > m ? r.arrive : m), reportDate)) } }, select: { confirmationNumber: true, nameKey: true, memberHash: true, roomNumber: true, arrive: true, depart: true } }),
    ]);
    const priorDecisions = new Map<string, 'SAME' | 'DIFFERENT'>(decided.map(d => [`${d.departingConfirm}|${d.arrivingConfirm}`, d.decision === 'SAME' ? 'SAME' : 'DIFFERENT']));
    const history: HistoryStay[] = past.map(h => ({ confirmNumber: h.confirmationNumber, nameKey: h.nameKey, member: h.memberHash, roomNumber: h.roomNumber, arrive: dateOnly(h.arrive), depart: dateOnly(h.depart) }));
    return { reportDate, roomInfo, existing, priorDecisions, history, today: this.localDate(property.timezone, new Date()) };
  }

  hotelWarning(property: { name: string }, hotel: string | null): string | null {
    if (!hotel) return 'The report does not say which hotel it is for.';
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
    const words = property.name.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 3);
    const target = norm(hotel);
    return words.length && !words.some(w => target.includes(w)) ? `This report is for "${hotel}", which does not look like ${property.name}.` : null;
  }

  async preview(propertyId: string, user: ImportUser, file: UploadedPdf) {
    const property = await this.assertAccess(propertyId, user);
    const parsed = parseReport(await extractPdfText(file));
    const ctx = await this.load(property, parsed);
    const preview = reconcile({ rows: parsed.rows, cancelled: parsed.cancelled, reportDate: ctx.reportDate, reservations: ctx.existing, rooms: ctx.roomInfo, priorDecisions: ctx.priorDecisions, history: ctx.history });
    const warnings = [...parsed.warnings, ...preview.warnings];
    if (parsed.kind === 'IN_HOUSE_SUMMARY') warnings.unshift('This report has no room numbers, so rooms must be chosen by hand. The Standard Guest List report includes them.');
    const hw = this.hotelWarning(property, parsed.hotel);
    if (hw) warnings.unshift(hw);
    if (ctx.reportDate !== ctx.today) warnings.unshift(`This report is for ${ctx.reportDate}, not today (${ctx.today}).`);
    return {
      kind: parsed.kind,
      hotel: parsed.hotel,
      rooms: ctx.roomInfo.map(r => ({ id: r.id, number: r.number, typeCode: r.typeCode })).sort((a, b) => (parseInt(a.number, 10) || 0) - (parseInt(b.number, 10) || 0)),
      ...preview,
      warnings,
    };
  }

  async commit(propertyId: string, user: ImportUser, file: UploadedPdf, decisions: ImportDecisions) {
    const property = await this.assertAccess(propertyId, user);
    const parsed = parseReport(await extractPdfText(file));
    const hw = this.hotelWarning(property, parsed.hotel);
    if (hw) throw new BadRequestException(hw);
    const ctx = await this.load(property, parsed);
    if (ctx.reportDate < ctx.today) throw new BadRequestException(`This report is from ${ctx.reportDate}. Importing it now could overwrite newer information; upload today's report.`);
    const preview: ReconcilePreview = reconcile({ rows: parsed.rows, cancelled: parsed.cancelled, reportDate: ctx.reportDate, reservations: ctx.existing, rooms: ctx.roomInfo, priorDecisions: ctx.priorDecisions, history: ctx.history });
    const rowByConfirm = new Map(parsed.rows.map(r => [r.confirmNumber, r]));
    const roomNumberById = new Map(ctx.roomInfo.map(r => [r.id, r.number]));
    const exById = new Map(ctx.existing.map(e => [e.id, e]));
    const matchedBy = new Map(preview.matched.map(m => [m.confirmNumber, m]));
    const stayConfirms = new Set(preview.stays.map(s => s.confirmNumber));

    for (const [confirm, roomId] of Object.entries(decisions.assignments)) {
      if (!stayConfirms.has(confirm)) throw new BadRequestException(`Confirm ${confirm} is not in this report.`);
      if (!roomNumberById.has(roomId)) throw new BadRequestException('A chosen room does not belong to this property.');
    }
    const absentIds = new Set(preview.absent.map(a => a.reservationId));
    const cancelledIds = new Set(preview.cancelledActive.map(a => a.reservationId));
    for (const id of decisions.closeReservationIds) if (!absentIds.has(id)) throw new BadRequestException('A reservation selected to close is still in the report or is not checked in.');
    for (const id of decisions.cancelReservationIds) if (!cancelledIds.has(id)) throw new BadRequestException('A reservation selected to cancel is not cancelled in the report.');
    const askedAbout = new Set(preview.turnovers.map(t => t.arrivingConfirm));
    for (const id of [...decisions.confirmedTurnovers, ...decisions.separateTurnovers]) {
      if (!askedAbout.has(id)) throw new BadRequestException(`Confirm ${id} was not one of the same-guest questions for this report.`);
    }
    if (decisions.confirmedTurnovers.some(id => decisions.separateTurnovers.includes(id))) {
      throw new BadRequestException('A stay cannot be both the same guest and a different guest.');
    }
    const removing = new Set([...decisions.closeReservationIds, ...decisions.cancelReservationIds]);

    const finalRoom = new Map<string, string>();
    for (const s of preview.stays) {
      const m = matchedBy.get(s.confirmNumber);
      const chosen = m?.conflict ? undefined : decisions.assignments[s.confirmNumber];
      const room = chosen ?? s.autoRoomId;
      if (room) finalRoom.set(s.confirmNumber, room);
    }
    const claimedIds = new Set<string>(preview.matched.map(m => m.reservationId));
    if (decisions.applyDateMatches) preview.legacyLinks.forEach(l => claimedIds.add(l.reservationId));

    // A room chosen for a new stay that already holds an untagged reservation with the same dates adopts it instead of duplicating it
    const adoptions = new Map<string, string>();
    for (const s of preview.stays) {
      if (s.state !== 'NEW') continue;
      const roomId = finalRoom.get(s.confirmNumber);
      const row = rowByConfirm.get(s.confirmNumber)!;
      if (!roomId) continue;
      const target = ctx.existing.find(e => e.roomId === roomId && !e.confirmationNumber && !claimedIds.has(e.id) && !removing.has(e.id)
        && ['CHECKED_IN', 'CONFIRMED'].includes(e.status) && e.checkIn === row.arrive && e.checkOut === row.depart);
      if (target) { adoptions.set(s.confirmNumber, target.id); claimedIds.add(target.id); }
    }

    type Span = { roomId: string; from: string; to: string };
    const spans: Span[] = [];
    for (const e of ctx.existing) {
      if (!['CHECKED_IN', 'CONFIRMED'].includes(e.status) || removing.has(e.id) || claimedIds.has(e.id)) continue;
      spans.push({ roomId: e.roomId, from: e.checkIn, to: e.checkOut });
    }
    for (const s of preview.stays) {
      const roomId = finalRoom.get(s.confirmNumber);
      const m = matchedBy.get(s.confirmNumber);
      if (!roomId || (s.state === 'LINKED' && !decisions.applyDateMatches)) continue;
      if (m?.conflict) { const e = exById.get(m.reservationId)!; spans.push({ roomId: e.roomId, from: e.checkIn, to: e.checkOut }); continue; }
      const row = rowByConfirm.get(s.confirmNumber)!;
      spans.push({ roomId, from: row.arrive, to: row.depart });
    }
    const clashes = new Set<string>();
    for (let i = 0; i < spans.length; i++) for (let j = i + 1; j < spans.length; j++) {
      const a = spans[i], b = spans[j];
      if (a.roomId === b.roomId && a.from < b.to && b.from < a.to) clashes.add(roomNumberById.get(a.roomId) ?? '?');
    }
    if (clashes.size) throw new BadRequestException(`Two stays would overlap in room ${[...clashes].join(', ')}. Change one of the rooms, or close the older reservation.`);

    const reportAt = utcDate(ctx.reportDate);
    const counts = { updated: 0, roomsChanged: 0, linkedByDates: 0, created: 0, turnoversLinked: 0, turnoversUnanswered: 0, closed: 0, cancelled: 0, notImported: 0, roomStatusesFixed: 0 };
    const source = parsed.kind === 'GUEST_LIST' ? 'guest-list' : 'inhouse-summary';

    await this.prisma.$transaction(async tx => {
      const idByConfirm = new Map<string, { id: string; roomId: string }>();

      for (const m of preview.matched) {
        const row = rowByConfirm.get(m.confirmNumber)!;
        const ex = exById.get(m.reservationId)!;
        if (m.conflict) { idByConfirm.set(m.confirmNumber, { id: ex.id, roomId: ex.roomId }); continue; }
        const roomId = finalRoom.get(m.confirmNumber) ?? ex.roomId;
        idByConfirm.set(m.confirmNumber, { id: ex.id, roomId });
        const data: Record<string, unknown> = {};
        if (ex.checkIn !== row.arrive) data.checkIn = utcDate(row.arrive);
        if (ex.checkOut !== row.depart) data.checkOut = utcDate(row.depart);
        if (m.newStatus) data.status = m.newStatus;
        if (roomId !== ex.roomId) data.roomId = roomId;
        if (Object.keys(data).length === 0) continue;
        await tx.reservation.update({ where: { id: ex.id }, data });
        counts.updated++;
        if (data.roomId) counts.roomsChanged++;
      }

      const tagExisting = async (confirm: string, existingId: string, roomId: string) => {
        const row = rowByConfirm.get(confirm)!;
        const ex = exById.get(existingId)!;
        await tx.reservation.update({
          where: { id: existingId },
          data: {
            confirmationNumber: row.confirmNumber,
            ...(row.itineraryNumber ? { pmsReservationId: row.itineraryNumber } : {}),
            guestName: row.guestName,
            guestCount: Math.max(1, row.adults + row.children),
            status: mergeStatus(ex.status, targetStatus(row, ctx.reportDate)),
            ...(roomId !== ex.roomId ? { roomId } : {}),
          },
        });
        idByConfirm.set(confirm, { id: existingId, roomId });
        counts.linkedByDates++;
        if (roomId !== ex.roomId) counts.roomsChanged++;
      };

      if (decisions.applyDateMatches) {
        for (const l of preview.legacyLinks) await tagExisting(l.confirmNumber, l.reservationId, finalRoom.get(l.confirmNumber) ?? exById.get(l.reservationId)!.roomId);
      }

      for (const s of preview.stays) {
        if (s.state !== 'NEW') continue;
        const roomId = finalRoom.get(s.confirmNumber);
        const row = rowByConfirm.get(s.confirmNumber)!;
        if (!roomId) { counts.notImported++; continue; }
        const adoptId = adoptions.get(s.confirmNumber);
        if (adoptId) { await tagExisting(s.confirmNumber, adoptId, roomId); continue; }
        const created = await tx.reservation.create({
          data: {
            propertyId,
            roomId,
            confirmationNumber: row.confirmNumber,
            pmsReservationId: row.itineraryNumber,
            guestName: row.guestName,
            guestCount: Math.max(1, row.adults + row.children),
            checkIn: utcDate(row.arrive),
            checkOut: utcDate(row.depart),
            status: targetStatus(row, ctx.reportDate),
            pmsData: { source, roomType: row.roomType, reportDate: ctx.reportDate },
          },
        });
        idByConfirm.set(row.confirmNumber, { id: created.id, roomId });
        counts.created++;
      }

      // A stay only counts as one guest carrying on when a person said so, now or on an earlier import:
      // a matching name (even a matching Rewards number) is not proof, so an unanswered question means a real check-out.
      for (const t of preview.turnovers) {
        const answered = decisions.confirmedTurnovers.includes(t.arrivingConfirm) ? 'SAME'
          : decisions.separateTurnovers.includes(t.arrivingConfirm) ? 'DIFFERENT'
          : null;
        if (answered) {
          await tx.guestLinkDecision.upsert({
            where: { propertyId_departingConfirm_arrivingConfirm: { propertyId, departingConfirm: t.departingConfirm, arrivingConfirm: t.arrivingConfirm } },
            create: { propertyId, departingConfirm: t.departingConfirm, arrivingConfirm: t.arrivingConfirm, decision: answered, decidedBy: user.userId },
            update: { decision: answered, decidedBy: user.userId, decidedAt: new Date() },
          });
        }
        const said = answered ?? t.priorDecision;
        if (!said) counts.turnoversUnanswered++;
        if (said !== 'SAME') continue;
        const a = idByConfirm.get(t.departingConfirm);
        const b = idByConfirm.get(t.arrivingConfirm);
        if (!a || !b || a.roomId !== b.roomId) continue;
        await tx.reservation.update({
          where: { id: b.id },
          data: { linkedReservationId: a.id, backToBackConfidence: t.confidence, backToBackVerified: true },
        });
        counts.turnoversLinked++;
      }
      // The In House Summary has no room numbers, so it would blank the ones already known
      if (parsed.kind === 'GUEST_LIST') await recordHistory(tx, propertyId, parsed, { refresh: true });

      const legacyBy = new Map(preview.legacyLinks.map(l => [l.confirmNumber, l.reservationId]));
      const syncStays = preview.stays.flatMap(st => {
        const roomId = finalRoom.get(st.confirmNumber);
        const row = rowByConfirm.get(st.confirmNumber)!;
        const m = matchedBy.get(st.confirmNumber);
        if (!roomId || m?.conflict) return [];
        const target = targetStatus(row, ctx.reportDate);
        const exId = m?.reservationId ?? (decisions.applyDateMatches ? legacyBy.get(st.confirmNumber) : undefined) ?? adoptions.get(st.confirmNumber);
        const status = exId ? mergeStatus(exById.get(exId)!.status, target) : target;
        return [{ roomId, arrive: row.arrive, depart: row.depart, status }];
      });
      const fixes = planRoomStatusSync(syncStays, ctx.roomInfo, ctx.reportDate);
      for (const f of fixes) {
        await tx.room.update({ where: { id: f.roomId }, data: { status: f.to as any, housekeepingStatus: f.housekeepingStatus as any } });
      }
      counts.roomStatusesFixed = fixes.length;

      for (const id of decisions.closeReservationIds) {
        const ex = exById.get(id)!;
        if (ex.status === 'CHECKED_IN') {
          await tx.reservation.update({ where: { id }, data: { status: 'CHECKED_OUT', checkOut: ex.checkOut < ctx.reportDate ? utcDate(ex.checkOut) : reportAt } });
          counts.closed++;
        } else {
          await tx.reservation.update({ where: { id }, data: { status: 'CANCELLED' } });
          counts.cancelled++;
        }
      }
      for (const id of decisions.cancelReservationIds) {
        await tx.reservation.update({ where: { id }, data: { status: 'CANCELLED' } });
        counts.cancelled++;
      }

      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          propertyId,
          userId: user.userId,
          action: 'RESERVATION_IMPORT',
          resource: 'reservation',
          details: { source, reportDate: ctx.reportDate, rows: parsed.rows.length, ...counts },
        },
      });
    }, { timeout: 30_000 });

    return { reportDate: ctx.reportDate, ...counts };
  }

  private async syncDate(property: { timezone: string }, date?: string) {
    if (date !== undefined && date !== '') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException('Invalid date');
      return date;
    }
    return this.localDate(property.timezone, new Date());
  }

  async previewRoomSync(propertyId: string, user: ImportUser, date?: string) {
    const property = await this.assertAccess(propertyId, user);
    const d = await this.syncDate(property, date);
    return { date: d, fixes: await planRoomSync(this.prisma, propertyId, d) };
  }

  async applyRoomSync(propertyId: string, user: ImportUser, date?: string) {
    const property = await this.assertAccess(propertyId, user);
    const d = await this.syncDate(property, date);
    const fixes = await planRoomSync(this.prisma, propertyId, d);
    const fixed = await applyRoomSync(this.prisma, propertyId, fixes, user, d);
    return { date: d, fixed, fixes };
  }

  async listStays(propertyId: string, user: ImportUser) {
    const property = await this.assertAccess(propertyId, user);
    const today = this.localDate(property.timezone, new Date());
    const [rooms, stays] = await Promise.all([
      this.prisma.room.findMany({ where: { propertyId }, select: { id: true, number: true, roomType: { select: { code: true } } } }),
      this.prisma.reservation.findMany({
        where: { propertyId, OR: [{ status: 'CHECKED_IN' }, { status: 'CONFIRMED', checkOut: { gte: utcDate(today) } }] },
        select: { id: true, roomId: true, guestName: true, confirmationNumber: true, checkIn: true, checkOut: true, status: true },
        orderBy: [{ checkIn: 'asc' }],
        take: 600,
      }),
    ]);
    const roomById = new Map(rooms.map(r => [r.id, r]));
    return {
      today,
      rooms: rooms.map(r => ({ id: r.id, number: r.number, typeCode: r.roomType?.code ?? null })).sort((a, b) => (parseInt(a.number, 10) || 0) - (parseInt(b.number, 10) || 0)),
      stays: stays.map(s => ({
        id: s.id,
        displayName: maskName(s.guestName ?? ''),
        confirmNumber: s.confirmationNumber,
        roomId: s.roomId,
        roomNumber: roomById.get(s.roomId)?.number ?? '?',
        typeCode: roomById.get(s.roomId)?.roomType?.code ?? null,
        checkIn: dateOnly(s.checkIn),
        checkOut: dateOnly(s.checkOut),
        status: s.status,
      })),
    };
  }

  async changeRoom(propertyId: string, user: ImportUser, reservationId: string, roomId: unknown) {
    await this.assertAccess(propertyId, user);
    if (typeof roomId !== 'string' || !roomId) throw new BadRequestException('roomId is required');
    const [res, room] = await Promise.all([
      this.prisma.reservation.findFirst({ where: { id: reservationId, propertyId }, select: { id: true, roomId: true, checkIn: true, checkOut: true, status: true } }),
      this.prisma.room.findFirst({ where: { id: roomId, propertyId }, select: { id: true, number: true } }),
    ]);
    if (!res) throw new NotFoundException('Reservation not found');
    if (!room) throw new BadRequestException('That room does not belong to this property.');
    if (!['CHECKED_IN', 'CONFIRMED'].includes(res.status)) throw new BadRequestException('Only current or upcoming stays can be moved.');
    if (res.roomId === room.id) return { id: res.id, roomNumber: room.number, changed: false };
    const clash = await this.prisma.reservation.findFirst({
      where: { propertyId, id: { not: res.id }, roomId: room.id, status: { in: ['CHECKED_IN', 'CONFIRMED'] }, checkIn: { lt: res.checkOut }, checkOut: { gt: res.checkIn } },
      select: { id: true },
    });
    if (clash) throw new BadRequestException(`Room ${room.number} already has a stay on those dates.`);
    await this.prisma.$transaction([
      this.prisma.reservation.update({ where: { id: res.id }, data: { roomId: room.id } }),
      this.prisma.auditLog.create({
        data: {
          organizationId: user.organizationId, propertyId, userId: user.userId,
          action: 'RESERVATION_ROOM_CHANGED', resource: 'reservation', resourceId: res.id,
          details: { fromRoomId: res.roomId, toRoomId: room.id },
        },
      }),
    ]);
    return { id: res.id, roomNumber: room.number, changed: true };
  }
}
