import { Module } from '@nestjs/common';
import { ReservationsController } from './reservations.controller';
import { InHouseImportController } from './inhouse-import.controller';
import { ReservationsService } from './reservations.service';
import { InHouseImportService } from './inhouse-import.service';
import { GuestHistoryController } from './guest-history.controller';
import { GuestHistoryService } from './guest-history.service';

@Module({
  controllers: [ReservationsController, InHouseImportController, GuestHistoryController],
  providers: [ReservationsService, InHouseImportService, GuestHistoryService],
  exports: [ReservationsService],
})
export class ReservationsModule {}
