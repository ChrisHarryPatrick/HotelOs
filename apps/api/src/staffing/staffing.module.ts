import { Module } from '@nestjs/common';
import { TasksModule } from '../tasks/tasks.module';
import { StaffingController } from './staffing.controller';
import { StaffingService } from './staffing.service';

@Module({ imports: [TasksModule], controllers: [StaffingController], providers: [StaffingService], exports: [StaffingService] })
export class StaffingModule {}
