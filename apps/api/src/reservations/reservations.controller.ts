import { Controller, Get, Post, Patch, Param, Body, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ReservationsService } from './reservations.service';
import { ReservationStatus } from '@prisma/client';
import { CreateReservationDto, UpdateReservationDto } from './dto/reservation.dto';

@ApiTags('reservations')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('properties/:propertyId/reservations')
export class ReservationsController {
  constructor(private service: ReservationsService) {}

  @Get() findAll(@Param('propertyId') p: string, @Query('date') date?: string, @Query('status') status?: ReservationStatus, @Query('roomId') roomId?: string) {
    return this.service.findAll(p, { date, status, roomId });
  }
  @Get('back-to-back') detectBackToBack(@Param('propertyId') p: string) { return this.service.detectBackToBack(p); }
  @Get(':id') findOne(@Param('propertyId') p: string, @Param('id') id: string) { return this.service.findOne(id, p); }
  @Post() create(@Param('propertyId') p: string, @Body() dto: CreateReservationDto) { return this.service.create(dto, p); }
  @Patch(':id') update(@Param('propertyId') p: string, @Param('id') id: string, @Body() dto: UpdateReservationDto) { return this.service.update(id, dto, p); }
}
