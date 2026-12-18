import { Controller, Get, Post, Patch, Delete, Param, Body, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { BuildingsService } from './buildings.service';
import { CreateBuildingDto, UpdateBuildingDto } from './dto/building.dto';

@ApiTags('buildings')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('properties/:propertyId/buildings')
export class BuildingsController {
  constructor(private service: BuildingsService) {}

  @Get() findAll(@Param('propertyId') p: string) { return this.service.findAll(p); }
  @Get(':id') findOne(@Param('propertyId') p: string, @Param('id') id: string) { return this.service.findOne(id, p); }
  @Post() create(@Param('propertyId') p: string, @Body() dto: CreateBuildingDto) { return this.service.create(dto, p); }
  @Patch(':id') update(@Param('propertyId') p: string, @Param('id') id: string, @Body() dto: UpdateBuildingDto) { return this.service.update(id, dto, p); }
  @Delete(':id') remove(@Param('propertyId') p: string, @Param('id') id: string) { return this.service.remove(id, p); }
}
