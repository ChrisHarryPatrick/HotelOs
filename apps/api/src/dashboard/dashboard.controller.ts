import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { DashboardService } from './dashboard.service';

@ApiTags('dashboard')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('properties/:propertyId/dashboard')
export class DashboardController {
  constructor(private service: DashboardService) {}

  @Get('summary')
  getSummary(@Param('propertyId') propertyId: string) {
    return this.service.getOperationsSummary(propertyId);
  }

  @Get('floor-view')
  getFloorView(@Param('propertyId') propertyId: string, @Query('date') date?: string) {
    return this.service.getFloorView(propertyId, date);
  }

  @Get('employee-workload')
  getEmployeeWorkload(@Param('propertyId') propertyId: string, @Query('date') date?: string) {
    return this.service.getEmployeeWorkload(propertyId, date);
  }
}
