import { Module } from '@nestjs/common';
import { MaintenanceController } from './maintenance.controller';
import { MaintenanceService } from './maintenance.service';
import { MaintenancePhotosService } from './maintenance-photos.service';

@Module({
  controllers: [MaintenanceController],
  providers: [MaintenanceService, MaintenancePhotosService],
  exports: [MaintenanceService, MaintenancePhotosService],
})
export class MaintenanceModule {}
