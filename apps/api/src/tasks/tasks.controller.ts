import { Controller, Get, Post, Put, Patch, Delete, Param, Body, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { TasksService } from './tasks.service';
import { WeeklyPlannerService } from './weekly-planner.service';
import { RoomTimingService } from './room-timing.service';
import { TIMING_LIMITS } from './service-times';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { AssignTaskDto } from './dto/assign-task.dto';
import { ChangeTaskTypeDto } from './dto/change-task-type.dto';
import { CompleteTaskDto } from './dto/complete-task.dto';
import { TaskStatus, TaskType, TaskPriority } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { recordAudit } from '../common/audit';
import { DeleteManyDto } from '../common/dto/delete-many.dto';

@ApiTags('tasks')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('properties/:propertyId/tasks')
export class TasksController {
  constructor(private service: TasksService, private planner: WeeklyPlannerService, private prisma: PrismaService, private timing: RoomTimingService) {}

  @Get()
  findAll(
    @Param('propertyId') propertyId: string,
    @Query('status') status?: TaskStatus,
    @Query('type') type?: TaskType,
    @Query('employeeId') employeeId?: string,
    @Query('date') date?: string,
    @Query('priority') priority?: TaskPriority,
    @Query('roomId') roomId?: string,
  ) {
    return this.service.findAll(propertyId, { status, type, employeeId, date, priority, roomId });
  }

  @Get('day-outlook')
  async dayOutlook(@Param('propertyId') propertyId: string) {
    const { checkouts, priorities, ...summary } = await this.service.dayOutlook(propertyId);
    return summary;
  }

  @Get('daily-summary')
  getDailySummary(@Param('propertyId') propertyId: string, @Query('date') date?: string) {
    return this.service.getDailySummary(propertyId, date);
  }

  @Post('generate-daily')
  generateDaily(
    @Param('propertyId') propertyId: string,
    @Query('autoAssign') autoAssign: string,
    @Query('date') date: string,
    @CurrentUser('userId') userId: string,
  ) {
    return this.service.generateDailyTasks(propertyId, autoAssign === 'true', userId, date);
  }

  @Post('clear-daily')
  clearDaily(
    @Param('propertyId') propertyId: string,
    @Query('date') date: string,
    @CurrentUser('userId') userId: string,
  ) {
    return this.service.clearDailyTasks(propertyId, userId, date);
  }

  @Post('rebalance-daily')
  rebalanceDaily(
    @Param('propertyId') propertyId: string,
    @Query('date') date: string,
    @CurrentUser('userId') userId: string,
  ) {
    return this.service.rebalanceDailyTasks(propertyId, userId, date);
  }

  @Get('capacity')
  capacity(@Param('propertyId') propertyId: string, @Query('date') date?: string) {
    return this.service.capacityView(propertyId, date);
  }

  @Get('timing')
  async timingSettings(@Param('propertyId') propertyId: string) {
    return { settings: await this.timing.get(propertyId), limits: TIMING_LIMITS };
  }

  @Put('timing')
  async saveTiming(@Param('propertyId') propertyId: string, @Body() body: Record<string, unknown>, @CurrentUser('userId') userId: string) {
    const { before, after } = await this.timing.save(propertyId, body ?? {});
    await recordAudit(this.prisma, { propertyId, userId, action: 'ROOM_TIMING_CHANGED', resource: 'PROPERTY', resourceId: propertyId, details: { from: before, to: after } });
    return { settings: after, limits: TIMING_LIMITS };
  }

  @Get('weekly-plan')
  weeklyPlan(
    @Param('propertyId') propertyId: string,
    @Query('start') start: string,
    @Query('checkoutMinutes') checkoutMinutes?: string,
    @Query('stayoverMinutes') stayoverMinutes?: string,
    @Query('shiftMinutes') shiftMinutes?: string,
    @Query('allowanceMinutes') allowanceMinutes?: string,
    @Query('overrides') overrides?: string,
  ) {
    const blank = (v?: string) => (v === undefined || v === '' ? undefined : v);
    return this.planner.getWeeklyPlan(
      propertyId,
      start,
      {
        checkoutMinutes: blank(checkoutMinutes),
        stayoverMinutes: blank(stayoverMinutes),
        shiftMinutes: blank(shiftMinutes),
        allowanceMinutes: blank(allowanceMinutes),
      },
      overrides,
    );
  }

  @Put('planner-settings')
  async savePlannerSettings(@Param('propertyId') propertyId: string, @Body() body: Record<string, unknown>, @CurrentUser('userId') userId: string) {
    const before = await this.planner.getSettings(propertyId);
    const saved = await this.planner.saveSettings(propertyId, {
      checkoutMinutes: body?.checkoutMinutes,
      stayoverMinutes: body?.stayoverMinutes,
      shiftMinutes: body?.shiftMinutes,
      allowanceMinutes: body?.allowanceMinutes,
    });
    await recordAudit(this.prisma, { propertyId, userId, action: 'PLANNER_SETTINGS_CHANGED', resource: 'PROPERTY', resourceId: propertyId, details: { from: before, to: saved } });
    return saved;
  }

  @Get('duplicates')
  duplicates(@Param('propertyId') propertyId: string) {
    return this.service.duplicates(propertyId);
  }

  @Post('merge-duplicates')
  mergeDuplicates(@Param('propertyId') propertyId: string, @CurrentUser('userId') userId: string) {
    return this.service.mergeDuplicates(propertyId, userId);
  }

  @Get(':id')
  findOne(@Param('propertyId') propertyId: string, @Param('id') id: string) {
    return this.service.findOne(id, propertyId);
  }

  @Post()
  create(
    @Param('propertyId') propertyId: string,
    @Body() dto: CreateTaskDto,
    @CurrentUser('userId') userId: string,
  ) {
    return this.service.create(dto, propertyId, userId);
  }

  @Patch(':id')
  update(@Param('propertyId') propertyId: string, @Param('id') id: string, @Body() dto: UpdateTaskDto) {
    return this.service.update(id, dto, propertyId);
  }

  @Patch(':id/assign')
  assign(
    @Param('propertyId') propertyId: string,
    @Param('id') id: string,
    @Body() dto: AssignTaskDto,
    @CurrentUser('userId') userId: string,
  ) {
    return this.service.assign(id, dto, propertyId, userId);
  }

  @Patch(':id/type')
  changeType(@Param('propertyId') propertyId: string, @Param('id') id: string, @Body() dto: ChangeTaskTypeDto, @CurrentUser('userId') userId: string) {
    return this.service.changeType(id, propertyId, dto, userId);
  }

  @Patch(':id/skip')
  skip(
    @Param('propertyId') propertyId: string,
    @Param('id') id: string,
    @CurrentUser('userId') userId: string,
  ) {
    return this.service.skip(id, propertyId, userId);
  }

  @Patch(':id/start')
  start(@Param('propertyId') propertyId: string, @Param('id') id: string) {
    return this.service.start(id, propertyId);
  }

  @Patch(':id/complete')
  complete(
    @Param('propertyId') propertyId: string,
    @Param('id') id: string,
    @Body() dto: CompleteTaskDto,
    @CurrentUser('userId') userId: string,
  ) {
    return this.service.complete(id, dto, propertyId, userId);
  }

  @Patch(':id/lock')
  lock(@Param('propertyId') propertyId: string, @Param('id') id: string, @CurrentUser('userId') userId: string) {
    return this.service.lock(id, propertyId, userId);
  }

  @Patch(':id/unlock')
  unlock(@Param('propertyId') propertyId: string, @Param('id') id: string) {
    return this.service.unlock(id, propertyId);
  }

  @Delete(':id')
  remove(@Param('propertyId') propertyId: string, @Param('id') id: string, @CurrentUser('userId') userId: string) {
    return this.service.deleteMany([id], propertyId, userId);
  }

  @Post('delete-many')
  deleteMany(@Param('propertyId') propertyId: string, @Body() dto: DeleteManyDto, @CurrentUser('userId') userId: string) {
    return this.service.deleteMany(dto.ids, propertyId, userId);
  }
}
