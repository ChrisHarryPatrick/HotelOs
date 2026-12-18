import { Controller, Get, Post, Patch, Delete, Param, Body, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AreasService } from './areas.service';
import { AreaCategory } from '@prisma/client';
import { CreateAreaDto, UpdateAreaDto } from './dto/area.dto';

@ApiTags('areas')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('properties/:propertyId/areas')
export class AreasController {
  constructor(private service: AreasService) {}

  @Get() findAll(@Param('propertyId') p: string, @Query('category') category?: AreaCategory) { return this.service.findAll(p, category); }
  @Get('cleaning-due') cleaningDue(@Param('propertyId') p: string) { return this.service.cleaningDue(p); }
  @Get(':id') findOne(@Param('propertyId') p: string, @Param('id') id: string) { return this.service.findOne(id, p); }
  @Post() create(@Param('propertyId') p: string, @Body() dto: CreateAreaDto) { return this.service.create(dto, p); }
  @Patch(':id') update(@Param('propertyId') p: string, @Param('id') id: string, @Body() dto: UpdateAreaDto) { return this.service.update(id, dto, p); }
  @Delete(':id') remove(@Param('propertyId') p: string, @Param('id') id: string) { return this.service.remove(id, p); }
}
