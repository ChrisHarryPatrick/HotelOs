import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { STAFF_ROLES } from '../auth/roles';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { StaffingService } from '../staffing/staffing.service';
import { LeaveActor, LeaveService } from './leave.service';
import { LeaveDecisionDto, LeaveNoteDto, ManagerLeaveDto, StaffLeaveDto } from './dto/leave.dto';

@ApiTags('my leave')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Roles(...STAFF_ROLES)
@Controller('properties/:propertyId/my/leave')
export class MyLeaveController {
  constructor(private service: LeaveService) {}

  @Get() mine(@Param('propertyId') p: string, @CurrentUser() u: LeaveActor) { return this.service.mine(p, u); }
  @Post() request(@Param('propertyId') p: string, @Body() dto: StaffLeaveDto, @CurrentUser() u: LeaveActor) { return this.service.create(p, u, dto, false); }
  @Post(':id/cancel') cancel(@Param('propertyId') p: string, @Param('id') id: string, @CurrentUser() u: LeaveActor) { return this.service.cancelMine(p, u, id); }
}

@ApiTags('leave')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('properties/:propertyId/leave')
export class LeaveController {
  constructor(private service: LeaveService, private staffing: StaffingService) {}

  // Can the hotel still cover every guest's housekeeping if this is approved? Checked against the guest list and past weeks.
  @Get(':id/impact') impact(@Param('propertyId') p: string, @Param('id') id: string) { return this.staffing.leaveImpact(p, id); }

  @Get() list(@Param('propertyId') p: string, @Query('status') status?: string, @Query('employeeId') employeeId?: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.service.list(p, { status, employeeId, from, to });
  }
  @Get('between') between(@Param('propertyId') p: string, @Query('from') from: string, @Query('to') to: string) { return this.service.between(p, from, to); }
  @Post() record(@Param('propertyId') p: string, @Body() dto: ManagerLeaveDto, @CurrentUser() u: LeaveActor) { return this.service.create(p, u, dto, true); }
  @Post(':id/decision') decide(@Param('propertyId') p: string, @Param('id') id: string, @Body() dto: LeaveDecisionDto, @CurrentUser() u: LeaveActor) { return this.service.decide(p, id, u, dto); }
  @Post(':id/revoke') revoke(@Param('propertyId') p: string, @Param('id') id: string, @Body() dto: LeaveNoteDto, @CurrentUser() u: LeaveActor) { return this.service.revoke(p, id, u, dto.note); }
}
