import type { PrismaService } from '../prisma/prisma.service';
import { memberHash, nameKey } from './guest-match';
import { ParsedSummary } from './inhouse-summary-parser';

const utcDate = (s: string) => new Date(s + 'T00:00:00.000Z');

type Db = Pick<PrismaService, 'guestStayHistory'>;

// Keeps the stays of a guest list and drops any it shows as cancelled. `refresh` is for today's report, which
// outranks what is stored (extended stays, room moves); older lists only fill gaps.
export async function recordHistory(db: Db, propertyId: string, report: ParsedSummary, { refresh = false } = {}): Promise<number> {
  const stays = report.rows.map(r => ({
    propertyId,
    confirmationNumber: r.confirmNumber,
    guestName: r.guestName.slice(0, 120),
    nameKey: nameKey(r.guestName),
    memberHash: memberHash(r.memberNumber),
    roomNumber: r.roomNumber,
    roomTypeCode: r.roomType,
    arrive: utcDate(r.arrive),
    depart: utcDate(r.depart),
    nights: r.nights,
    adults: r.adults,
    children: r.children,
  }));
  const stale = [...report.cancelled, ...(refresh ? stays.map(s => s.confirmationNumber) : [])];
  if (stale.length) await db.guestStayHistory.deleteMany({ where: { propertyId, confirmationNumber: { in: stale } } });

  let added = 0;
  for (let i = 0; i < stays.length; i += 500) {
    added += (await db.guestStayHistory.createMany({ data: stays.slice(i, i + 500), skipDuplicates: true })).count;
  }
  return added;
}
