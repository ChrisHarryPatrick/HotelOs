import { Module } from '@nestjs/common';
import { TasksModule } from '../tasks/tasks.module';
import { MaintenanceModule } from '../maintenance/maintenance.module';
import { HousekeeperService } from './housekeeper.service';
import { HousekeeperController, TechnicianController } from './staff.controller';

@Module({
  imports: [TasksModule, MaintenanceModule],
  controllers: [HousekeeperController, TechnicianController],
  providers: [HousekeeperService],
})
export class StaffModule {}
