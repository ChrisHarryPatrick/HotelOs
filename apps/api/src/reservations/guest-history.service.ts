import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { recordAudit } from '../common/audit';
import { InHouseImportService, ImportUser, UploadedPdf, extractPdfText, parseReport } from './inhouse-import.service';
import { maskName } from './inhouse-reconcile';
import { SIGNAL_TEXT, memberHash, nameKey, scoreSameGuest, GuestMatch } from './guest-match';
import { recordHistory } from './guest-history.store';

const dateOnly = (d: Date) => d.toISOString().slice(0, 10);

export interface HistoryPair {
  departingConfirm: string;
  arrivingConfirm: string;
  roomNumber: string;
  date: string;
  departingName: string;
  arrivingName: string;
  level: GuestMatch['level'];
  confidence: number;
  reasons: string[];
  decision: 'SAME' | 'DIFFERENT' | null;
}

interface PairStay { confirmationNumber: string; guestName: string; memberHash: string | null; roomNumber: string | null; arrive: Date; depart: Date }

export function findPairs(stays: PairStay[]): Omit<HistoryPair, 'decision'>[] {
  const byRoom = new Map<string, PairStay[]>();
  for (const s of stays) if (s.roomNumber) byRoom.set(s.roomNumber, [...(byRoom.get(s.roomNumber) ?? []), s]);
  const out: Omit<HistoryPair, 'decision'>[] = [];
  for (const [room, list] of byRoom) {
    const byArrive = new Map<string, PairStay[]>();
    for (const s of list) byArrive.set(dateOnly(s.arrive), [...(byArrive.get(dateOnly(s.arrive)) ?? []), s]);
    for (const a of list) {
      for (const b of byArrive.get(dateOnly(a.depart)) ?? []) {
        if (b.confirmationNumber === a.confirmationNumber) continue;
        const m = scoreSameGuest({ guestName: a.guestName, member: a.memberHash }, { guestName: b.guestName, member: b.memberHash });
        if (!m) continue;
        out.push({
          departingConfirm: a.confirmationNumber,
          arrivingConfirm: b.confirmationNumber,
          roomNumber: room,
          date: dateOnly(b.arrive),
          departingName: maskName(a.guestName),
          arrivingName: maskName(b.guestName),
          level: m.level,
          confidence: m.confidence,
          reasons: m.signals.map(s => SIGNAL_TEXT[s]),
        });
      }
    }
  }
  return out;
}

@Injectable()
export class GuestHistoryService {
  constructor(private prisma: PrismaService, private access: InHouseImportService) {}

  private async readGuestList(propertyId: string, user: ImportUser, file: UploadedPdf) {
    const property = await this.access.assertAccess(propertyId, user);
    const parsed = parseReport(await extractPdfText(file));
    if (parsed.kind !== 'GUEST_LIST') throw new BadRequestException('Guest history needs the Standard Guest List report, because it has room numbers.');
    const hw = this.access.hotelWarning(property, parsed.hotel);
    if (hw) throw new BadRequestException(hw);
    return parsed;
  }

  async preview(propertyId: string, user: ImportUser, file: UploadedPdf) {
    const parsed = await this.readGuestList(propertyId, user, file);
    const existing = await this.prisma.guestStayHistory.count({
      where: { propertyId, confirmationNumber: { in: parsed.rows.map(r => r.confirmNumber) } },
    });
    const arrivals = parsed.rows.map(r => r.arrive).sort();
    const departs = parsed.rows.map(r => r.depart).sort();
    return {
      stays: parsed.rows.length,
      cancelledIgnored: parsed.cancelled.length,
      alreadyKnown: existing,
      newStays: parsed.rows.length - existing,
      firstArrival: arrivals[0] ?? null,
      lastDeparture: departs[departs.length - 1] ?? null,
      withoutRoom: parsed.rows.filter(r => !r.roomNumber).length,
      warnings: parsed.warnings,
    };
  }

  async commit(propertyId: string, user: ImportUser, file: UploadedPdf) {
    const parsed = await this.readGuestList(propertyId, user, file);
    const added = await recordHistory(this.prisma, propertyId, parsed);
    await recordAudit(this.prisma, { propertyId, userId: user.userId, action: 'GUEST_HISTORY_IMPORT', resource: 'guest_history', details: { stays: parsed.rows.length, added, cancelledIgnored: parsed.cancelled.length } });
    return { stays: parsed.rows.length, added, alreadyKnown: parsed.rows.length - added, cancelledIgnored: parsed.cancelled.length };
  }

  private async loadStays(propertyId: string): Promise<PairStay[]> {
    return this.prisma.guestStayHistory.findMany({
      where: { propertyId, roomNumber: { not: null } },
      select: { confirmationNumber: true, guestName: true, memberHash: true, roomNumber: true, arrive: true, depart: true },
    });
  }

  async summary(propertyId: string, user: ImportUser) {
    await this.access.assertAccess(propertyId, user);
    const [total, range, members, stays, decisions] = await Promise.all([
      this.prisma.guestStayHistory.count({ where: { propertyId } }),
      this.prisma.guestStayHistory.aggregate({ where: { propertyId }, _min: { arrive: true }, _max: { depart: true } }),
      this.prisma.guestStayHistory.groupBy({ by: ['memberHash'], where: { propertyId, memberHash: { not: null } }, _count: { _all: true } }),
      this.loadStays(propertyId),
      this.prisma.guestLinkDecision.findMany({ where: { propertyId }, select: { departingConfirm: true, arrivingConfirm: true } }),
    ]);
    const answered = new Set(decisions.map(d => `${d.departingConfirm}|${d.arrivingConfirm}`));
    const pairs = findPairs(stays);
    return {
      stays: total,
      firstArrival: range._min.arrive ? dateOnly(range._min.arrive) : null,
      lastDeparture: range._max.depart ? dateOnly(range._max.depart) : null,
      returningMembers: members.filter(m => m._count._all > 1).length,
      backToBackPairs: pairs.length,
      unanswered: pairs.filter(p => !answered.has(`${p.departingConfirm}|${p.arrivingConfirm}`)).length,
    };
  }

  async pairs(propertyId: string, user: ImportUser, onlyOpen: boolean): Promise<HistoryPair[]> {
    await this.access.assertAccess(propertyId, user);
    const [stays, decisions] = await Promise.all([
      this.loadStays(propertyId),
      this.prisma.guestLinkDecision.findMany({ where: { propertyId }, select: { departingConfirm: true, arrivingConfirm: true, decision: true } }),
    ]);
    const answer = new Map(decisions.map(d => [`${d.departingConfirm}|${d.arrivingConfirm}`, d.decision === 'SAME' ? 'SAME' as const : 'DIFFERENT' as const]));
    const all: HistoryPair[] = findPairs(stays).map(p => ({ ...p, decision: answer.get(`${p.departingConfirm}|${p.arrivingConfirm}`) ?? null }));
    const rank = { STRONG: 0, LIKELY: 1, POSSIBLE: 2 } as const;
    return all
      .filter(p => !onlyOpen || p.decision === null)
      .sort((a, b) => Number(a.decision !== null) - Number(b.decision !== null) || rank[a.level] - rank[b.level] || b.date.localeCompare(a.date))
      .slice(0, 400);
  }

  async decide(propertyId: string, user: ImportUser, departingConfirm: string, arrivingConfirm: string, decision: 'SAME' | 'DIFFERENT') {
    await this.access.assertAccess(propertyId, user);
    const [a, b] = await Promise.all([
      this.prisma.guestStayHistory.findUnique({ where: { propertyId_confirmationNumber: { propertyId, confirmationNumber: departingConfirm } } }),
      this.prisma.guestStayHistory.findUnique({ where: { propertyId_confirmationNumber: { propertyId, confirmationNumber: arrivingConfirm } } }),
    ]);
    if (!a || !b) throw new NotFoundException('One of those reservations is not in the guest history.');
    if (!a.roomNumber || a.roomNumber !== b.roomNumber || dateOnly(a.depart) !== dateOnly(b.arrive)) {
      throw new BadRequestException('These two stays are not in the same room back to back.');
    }
    let applied = false;
    await this.prisma.$transaction(async tx => {
      await tx.guestLinkDecision.upsert({
        where: { propertyId_departingConfirm_arrivingConfirm: { propertyId, departingConfirm, arrivingConfirm } },
        create: { propertyId, departingConfirm, arrivingConfirm, decision, decidedBy: user.userId },
        update: { decision, decidedBy: user.userId, decidedAt: new Date() },
      });
      const [ra, rb] = await Promise.all([
        tx.reservation.findFirst({ where: { propertyId, confirmationNumber: departingConfirm } }),
        tx.reservation.findFirst({ where: { propertyId, confirmationNumber: arrivingConfirm } }),
      ]);
      if (ra && rb && ra.roomId === rb.roomId && dateOnly(ra.checkOut) === dateOnly(rb.checkIn)) {
        await tx.reservation.update({
          where: { id: rb.id },
          data: decision === 'SAME'
            ? { linkedReservationId: ra.id, backToBackVerified: true, backToBackConfidence: 0.95 }
            : { linkedReservationId: null, backToBackVerified: false, backToBackConfidence: null },
        });
        applied = true;
      }
      await recordAudit(tx as any, { propertyId, userId: user.userId, action: 'GUEST_LINK_DECIDED', resource: 'guest_history', details: { departingConfirm, arrivingConfirm, decision, appliedToReservations: applied } });
    });
    return { decision, appliedToReservations: applied };
  }
}
