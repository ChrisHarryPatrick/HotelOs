import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { StaffingService } from './staffing.service';

@ApiTags('staffing')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('properties/:propertyId/staffing')
export class StaffingController {
  constructor(private service: StaffingService) {}

  @Get('outlook') outlook(@Param('propertyId') p: string, @Query('days') days?: string) { return this.service.outlook(p, days ? Number(days) : 14); }
}
