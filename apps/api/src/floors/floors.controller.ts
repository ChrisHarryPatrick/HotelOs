import { Controller, Get, Post, Patch, Delete, Param, Body, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { FloorsService } from './floors.service';
import { CreateFloorDto, UpdateFloorDto } from './dto/floor.dto';

@ApiTags('floors')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('properties/:propertyId/floors')
export class FloorsController {
  constructor(private service: FloorsService) {}

  @Get() findAll(@Param('propertyId') p: string, @Query('buildingId') buildingId?: string) { return this.service.findAll(p, buildingId); }
  @Get(':id') findOne(@Param('propertyId') p: string, @Param('id') id: string) { return this.service.findOne(id, p); }
  @Post() create(@Param('propertyId') p: string, @Body() dto: CreateFloorDto) { return this.service.create(dto, p); }
  @Patch(':id') update(@Param('propertyId') p: string, @Param('id') id: string, @Body() dto: UpdateFloorDto) { return this.service.update(id, dto, p); }
  @Delete(':id') remove(@Param('propertyId') p: string, @Param('id') id: string) { return this.service.remove(id, p); }
}
