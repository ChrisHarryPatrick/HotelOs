import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { BedKind, DEFAULT_TIMING, JACUZZI_WORDS, RoomFacts, TIMING_LIMITS, TimingSettings, bedKindOf } from './service-times';

type Raw = Partial<Record<keyof TimingSettings, unknown>>;

const FACT_SELECT = {
  id: true,
  name: true,
  hasJacuzzi: true,
  floor: { select: { number: true } },
  roomType: { select: { name: true, description: true, bedConfiguration: true, features: true } },
} as const;

export function factsOf(room: {
  name: string | null; hasJacuzzi: boolean; floor: { number: number } | null;
  roomType: { name: string; description: string | null; bedConfiguration: string | null; features?: string[] } | null;
}): RoomFacts {
  const type = room.roomType;
  // The bed setup a manager recorded on the room type wins; its description and name are only read when it is empty
  const recorded: BedKind = bedKindOf(type?.bedConfiguration);
  return {
    bed: recorded !== 'UNKNOWN' ? recorded : bedKindOf(type?.description, type?.name),
    // the room's own flag, the room type's features, or the room / room type saying so in its own words
    jacuzzi: room.hasJacuzzi || !!type?.features?.includes('JACUZZI') || JACUZZI_WORDS.test([room.name, type?.name, type?.description].filter(Boolean).join(' ')),
    floor: room.floor?.number ?? null,
  };
}

@Injectable()
export class RoomTimingService {
  constructor(private prisma: PrismaService) {}

  async get(propertyId: string): Promise<TimingSettings> {
    const property = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { settings: true } });
    const saved = ((property?.settings as any)?.housekeepingTiming ?? {}) as Raw;
    const out = { ...DEFAULT_TIMING } as Record<string, unknown>;
    for (const key of Object.keys(DEFAULT_TIMING) as (keyof TimingSettings)[]) {
      const v = saved[key];
      if (key === 'restBreaks') { if (typeof v === 'boolean') out[key] = v; continue; }
      if (typeof v === 'number' && Number.isInteger(v)) out[key] = v;
    }
    return out as unknown as TimingSettings;
  }

  validate(raw: Raw, base: TimingSettings): TimingSettings {
    const next = { ...base } as Record<string, unknown>;
    for (const key of Object.keys(DEFAULT_TIMING) as (keyof TimingSettings)[]) {
      const v = raw[key];
      if (v === undefined) continue;
      if (key === 'restBreaks') {
        if (typeof v !== 'boolean') throw new BadRequestException('Paid rest breaks must be on or off.');
        next[key] = v;
        continue;
      }
      const [min, max, label] = TIMING_LIMITS[key];
      const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
      if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max) throw new BadRequestException(`${label} must be a whole number of minutes between ${min} and ${max}.`);
      next[key] = n;
    }
    return next as unknown as TimingSettings;
  }

  async save(propertyId: string, raw: Raw): Promise<{ before: TimingSettings; after: TimingSettings }> {
    const before = await this.get(propertyId);
    const after = this.validate(raw, before);
    const property = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { settings: true } });
    if (!property) throw new BadRequestException('Property not found');
    await this.prisma.property.update({
      where: { id: propertyId },
      data: { settings: { ...((property.settings as Record<string, unknown>) ?? {}), housekeepingTiming: { ...after } } },
    });
    return { before, after };
  }

  async facts(propertyId: string, roomIds?: string[]): Promise<Map<string, RoomFacts>> {
    const rooms = await this.prisma.room.findMany({ where: { propertyId, ...(roomIds ? { id: { in: roomIds } } : {}) }, select: FACT_SELECT });
    return new Map(rooms.map(r => [r.id, factsOf(r)]));
  }
}
