import { Module } from '@nestjs/common';
import { StaffingModule } from '../staffing/staffing.module';
import { AreasController } from './areas.controller';
import { AreasService } from './areas.service';

@Module({ imports: [StaffingModule], controllers: [AreasController], providers: [AreasService], exports: [AreasService] })
export class AreasModule {}
