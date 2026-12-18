import { Controller, Get, Post, Patch, Delete, Param, Body, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RoomsService } from './rooms.service';
import { CreateRoomDto } from './dto/create-room.dto';
import { UpdateRoomDto } from './dto/update-room.dto';
import { UpdateRoomStatusDto } from './dto/update-room-status.dto';
import { SetRoomStatusDto } from './dto/set-room-status.dto';
import { RoomStatus } from '@prisma/client';
import { TakeOutOfOrderDto, UpdateOutOfOrderDto } from './dto/out-of-order.dto';

@ApiTags('rooms')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('properties/:propertyId/rooms')
export class RoomsController {
  constructor(private service: RoomsService) {}

  @Get()
  @ApiQuery({ name: 'status', required: false, enum: RoomStatus })
  @ApiQuery({ name: 'floorId', required: false })
  @ApiQuery({ name: 'buildingId', required: false })
  findAll(
    @Param('propertyId') propertyId: string,
    @Query('status') status?: RoomStatus,
    @Query('floorId') floorId?: string,
    @Query('buildingId') buildingId?: string,
  ) {
    return this.service.findAll(propertyId, { status, floorId, buildingId });
  }

  @Get('status-summary')
  getStatusSummary(@Param('propertyId') propertyId: string) {
    return this.service.getStatusSummary(propertyId);
  }

  @Get('out-of-order')
  outOfOrder(@Param('propertyId') propertyId: string) { return this.service.outOfOrderList(propertyId); }

  @Get(':id/out-of-order')
  outOfOrderHistory(@Param('propertyId') propertyId: string, @Param('id') id: string) { return this.service.outOfOrderHistory(id, propertyId); }

  @Post(':id/out-of-order')
  takeOutOfOrder(@Param('propertyId') propertyId: string, @Param('id') id: string, @Body() dto: TakeOutOfOrderDto, @CurrentUser('userId') userId: string) { return this.service.takeOutOfOrder(id, propertyId, dto, userId); }

  @Patch(':id/out-of-order')
  updateOutOfOrder(@Param('propertyId') propertyId: string, @Param('id') id: string, @Body() dto: UpdateOutOfOrderDto, @CurrentUser('userId') userId: string) { return this.service.updateOutOfOrder(id, propertyId, dto, userId); }

  @Post(':id/out-of-order/return')
  returnToService(@Param('propertyId') propertyId: string, @Param('id') id: string, @CurrentUser('userId') userId: string) { return this.service.returnToService(id, propertyId, userId); }

  @Get(':id')
  findOne(@Param('propertyId') propertyId: string, @Param('id') id: string) {
    return this.service.findOne(id, propertyId);
  }

  @Post()
  create(@Param('propertyId') propertyId: string, @Body() dto: CreateRoomDto) {
    return this.service.create(dto, propertyId);
  }

  @Patch(':id')
  update(@Param('propertyId') propertyId: string, @Param('id') id: string, @Body() dto: UpdateRoomDto) {
    return this.service.update(id, dto, propertyId);
  }

  @Post(':id/set-status')
  setStatus(@Param('propertyId') propertyId: string, @Param('id') id: string, @Body() dto: SetRoomStatusDto, @CurrentUser('userId') userId: string) { return this.service.setStatus(id, propertyId, dto, userId); }

  @Patch(':id/status')
  updateStatus(@Param('propertyId') propertyId: string, @Param('id') id: string, @Body() dto: UpdateRoomStatusDto) {
    return this.service.updateStatus(id, dto, propertyId);
  }

  @Delete(':id')
  remove(@Param('propertyId') propertyId: string, @Param('id') id: string) {
    return this.service.remove(id, propertyId);
  }
}
