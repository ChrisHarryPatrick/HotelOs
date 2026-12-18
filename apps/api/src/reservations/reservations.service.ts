import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ReservationStatus } from '@prisma/client';
import { CreateReservationDto, UpdateReservationDto } from './dto/reservation.dto';

@Injectable()
export class ReservationsService {
  constructor(private prisma: PrismaService) {}

  findAll(propertyId: string, filters: { date?: string; status?: ReservationStatus; roomId?: string } = {}) {
    const { date, ...rest } = filters;
    const dateFilter = date
      ? { OR: [{ checkIn: { lte: new Date(date) } }, { checkOut: { gte: new Date(date) } }] }
      : {};
    return this.prisma.reservation.findMany({
      where: { propertyId, ...rest, ...dateFilter },
      include: { room: { select: { id: true, number: true, floor: { select: { number: true } } } } },
      orderBy: { checkIn: 'asc' },
    });
  }

  async findOne(id: string, propertyId: string) {
    const r = await this.prisma.reservation.findFirst({ where: { id, propertyId }, include: { room: true, tasks: true } });
    if (!r) throw new NotFoundException('Reservation not found');
    return r;
  }

  async create(dto: CreateReservationDto, propertyId: string) {
    await this.assertRoom(dto.roomId, propertyId);
    return this.prisma.reservation.create({ data: { ...dto, checkIn: new Date(dto.checkIn), checkOut: new Date(dto.checkOut), propertyId } });
  }

  async update(id: string, dto: UpdateReservationDto, propertyId: string) {
    const r = await this.prisma.reservation.findFirst({ where: { id, propertyId } });
    if (!r) throw new NotFoundException('Reservation not found');
    if (dto.roomId) await this.assertRoom(dto.roomId, propertyId);
    const data = { ...dto, checkIn: dto.checkIn ? new Date(dto.checkIn) : undefined, checkOut: dto.checkOut ? new Date(dto.checkOut) : undefined };
    return this.prisma.reservation.update({ where: { id }, data });
  }

  private async assertRoom(roomId: string, propertyId: string) {
    if (!(await this.prisma.room.findFirst({ where: { id: roomId, propertyId }, select: { id: true } }))) throw new BadRequestException('Room not found.');
  }

  async detectBackToBack(propertyId: string) {
    const today = new Date(); today.setHours(0, 0, 0, 0);

    const checkouts = await this.prisma.reservation.findMany({
      where: { propertyId, checkOut: today, status: 'CHECKED_IN' },
      include: { room: { select: { id: true, number: true } } },
    });

    const results: Array<{
      checkout: (typeof checkouts)[number];
      arrival: Awaited<ReturnType<typeof this.prisma.reservation.findFirst>>;
      confidence: number;
      reasons: string[];
      requiresVerification: boolean;
    }> = [];

    for (const checkout of checkouts) {
      const incoming = await this.prisma.reservation.findMany({
        where: {
          propertyId,
          roomId: checkout.roomId,
          checkIn: today,
          status: { in: ['CONFIRMED', 'CHECKED_IN'] },
        },
      });

      for (const arrival of incoming) {
        let confidence = 0;
        const reasons: string[] = [];

        if (checkout.guestProfileId && checkout.guestProfileId === arrival.guestProfileId) {
          confidence = 1.0; reasons.push('Matching PMS guest profile');
        } else if (checkout.pmsReservationId && arrival.pmsReservationId) {
          // Name similarity check (simplified - production would use fuzzy matching)
          const nameA = checkout.guestName.toLowerCase().replace(/[^a-z]/g, '');
          const nameB = arrival.guestName.toLowerCase().replace(/[^a-z]/g, '');
          if (nameA === nameB) { confidence = 0.75; reasons.push('Matching guest name'); }
          else if (nameA.substring(0, 5) === nameB.substring(0, 5)) { confidence = 0.5; reasons.push('Similar guest name prefix'); }
        }

        if (confidence > 0) {
          results.push({ checkout, arrival, confidence, reasons, requiresVerification: confidence < 0.9 });
        }
      }
    }
    return results;
  }
}
