import { Module } from '@nestjs/common';
import { LeaveController, MyLeaveController } from './leave.controller';
import { StaffingModule } from '../staffing/staffing.module';
import { LeaveService } from './leave.service';

@Module({ imports: [StaffingModule], controllers: [LeaveController, MyLeaveController], providers: [LeaveService], exports: [LeaveService] })
export class LeaveModule {}
