import { Module } from '@nestjs/common';
import { RoomsController } from './rooms.controller';
import { RoomsService } from './rooms.service';
import { RoomTypesController } from './room-types.controller';

@Module({
  controllers: [RoomsController, RoomTypesController],
  providers: [RoomsService],
  exports: [RoomsService],
})
export class RoomsModule {}
