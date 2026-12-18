import { Module } from '@nestjs/common';
import { TasksController } from './tasks.controller';
import { TasksService } from './tasks.service';
import { RoomTimingService } from './room-timing.service';
import { WeeklyPlannerService } from './weekly-planner.service';

@Module({
  controllers: [TasksController],
  providers: [TasksService, WeeklyPlannerService, RoomTimingService],
  exports: [TasksService, WeeklyPlannerService, RoomTimingService],
})
export class TasksModule {}
