import { Body, Controller, Get, NotFoundException, Param, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { recordAudit } from '../common/audit';
import { bedKindOf } from '../tasks/service-times';
import { UpdateRoomTypeDto } from './dto/update-room-type.dto';

@ApiTags('room-types')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('properties/:propertyId/room-types')
export class RoomTypesController {
  constructor(private prisma: PrismaService) {}

  @Get()
  async list(@Param('propertyId') propertyId: string) {
    const types = await this.prisma.roomType.findMany({
      where: { propertyId },
      orderBy: { code: 'asc' },
      select: { id: true, code: true, name: true, description: true, bedConfiguration: true, features: true, _count: { select: { rooms: true } } },
    });
    return types.map(({ _count, ...t }) => ({ ...t, rooms: _count.rooms, bed: bedKindOf(t.bedConfiguration) }));
  }

  @Patch(':id')
  async update(@Param('propertyId') propertyId: string, @Param('id') id: string, @Body() dto: UpdateRoomTypeDto, @CurrentUser('userId') userId: string) {
    const before = await this.prisma.roomType.findFirst({ where: { id, propertyId }, select: { name: true, description: true, bedConfiguration: true, features: true, code: true } });
    if (!before) throw new NotFoundException('Room type not found');
    const data = {
      ...(dto.bedConfiguration !== undefined ? { bedConfiguration: dto.bedConfiguration === null ? null : dto.bedConfiguration.replace(/\s+/g, ' ').trim() } : {}),
      ...(dto.features !== undefined ? { features: dto.features } : {}),
      ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
      ...(dto.description !== undefined ? { description: dto.description.trim() } : {}),
    };
    const after = await this.prisma.roomType.update({ where: { id }, data, select: { id: true, code: true, name: true, description: true, bedConfiguration: true, features: true } });
    await recordAudit(this.prisma, { propertyId, userId, action: 'ROOM_TYPE_CHANGED', resource: 'ROOM_TYPE', resourceId: id, details: { code: before.code, from: before, to: data } });
    return { ...after, bed: bedKindOf(after.bedConfiguration) };
  }
}
