import { Controller, Get, Post, Put, Delete, Param, Body, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { SchedulesService } from './schedules.service';
import { CopyScheduleDto } from './dto/copy-schedule.dto';

@ApiTags('schedules')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('properties/:propertyId/schedules')
export class SchedulesController {
  constructor(private service: SchedulesService) {}

  @Get() findByDate(@Param('propertyId') p: string, @Query('date') date: string) { return this.service.findByDate(p, date || new Date().toISOString().split('T')[0]); }
  @Get('rules') rules(@Param('propertyId') p: string) { return this.service.getRules(p); }
  @Put('rules') saveRules(@Param('propertyId') p: string, @Body() dto: any, @CurrentUser('userId') userId: string) { return this.service.saveRules(p, dto, userId); }
  @Get('week') week(@Param('propertyId') p: string, @Query('start') start: string) { return this.service.week(p, start); }
  @Get('employee/:employeeId') findByEmployee(@Param('propertyId') p: string, @Param('employeeId') id: string, @Query('start') start: string, @Query('end') end: string) { return this.service.findByEmployee(p, id, start, end); }
  @Post('employee/:employeeId') upsert(@Param('propertyId') p: string, @Param('employeeId') id: string, @Body() dto: any, @CurrentUser('userId') userId: string) { return this.service.upsert(p, id, dto, userId); }
  @Post('standard-hours') standardHours(@Param('propertyId') p: string, @Body() dto: any, @CurrentUser('userId') userId: string) { return this.service.applyStandardHours(p, dto ?? {}, userId); }
  @Post('copy') copy(@Param('propertyId') p: string, @Body() dto: CopyScheduleDto, @CurrentUser('userId') userId: string) { return this.service.copy(p, dto, userId); }
  @Delete(':id') remove(@Param('propertyId') p: string, @Param('id') id: string, @CurrentUser('userId') userId: string) { return this.service.remove(id, p, userId); }
}
