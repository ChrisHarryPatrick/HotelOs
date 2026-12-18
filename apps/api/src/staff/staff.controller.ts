import { ActionTime, ClientActionInterceptor } from '../common/client-action';
import { Body, Controller, DefaultValuePipe, Get, Param, ParseIntPipe, Patch, Post, Query, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { HousekeeperService, StaffActor } from './housekeeper.service';
import { MaintenanceService } from '../maintenance/maintenance.service';
import { MaintenancePhotosService } from '../maintenance/maintenance-photos.service';
import { CreateReportDto, CreateTechnicianWorkOrderDto } from '../maintenance/dto/maintenance.dto';
import { photoUpload } from '../maintenance/maintenance.controller';
import { UploadedImage } from '../maintenance/image-validation';
import { CompleteMyTaskDto, ResolveJobDto, StopMyTaskDto, SkipMyTaskDto } from './staff.dto';
import { TechnicianNoteDto } from '../maintenance/dto/maintenance.dto';

type Actor = StaffActor & { role: string };

// Everything the housekeeper app needs, and nothing else. The employee always comes from the login, never from the request.
@ApiTags('housekeeper app')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Roles('HOUSEKEEPER')
@Controller('properties/:propertyId/my/housekeeping')
export class HousekeeperController {
  constructor(private service: HousekeeperService, private maintenance: MaintenanceService, private photos: MaintenancePhotosService) {}

  @Get('profile') profile(@Param('propertyId') p: string, @CurrentUser() u: Actor) { return this.service.profile(p, u); }
  @Get('day') day(@Param('propertyId') p: string, @CurrentUser() u: Actor, @Query('date') date?: string) { return this.service.myDay(p, u, date); }
  @Get('schedule') schedule(@Param('propertyId') p: string, @CurrentUser() u: Actor, @Query('start') start?: string, @Query('end') end?: string) { return this.service.mySchedule(p, u, start, end); }
  @Get('history') history(
    @Param('propertyId') p: string, @CurrentUser() u: Actor,
    @Query('days', new DefaultValuePipe(30), ParseIntPipe) days: number, @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
  ) { return this.service.myHistory(p, u, days, page); }

  @Patch('tasks/:id/start') @UseInterceptors(ClientActionInterceptor) start(@Param('propertyId') p: string, @Param('id') id: string, @CurrentUser() u: Actor, @ActionTime() at: Date) { return this.service.start(p, u, id, at); }
  @Patch('tasks/:id/complete') @UseInterceptors(ClientActionInterceptor) complete(@Param('propertyId') p: string, @Param('id') id: string, @Body() dto: CompleteMyTaskDto, @CurrentUser() u: Actor, @ActionTime() at: Date) { return this.service.complete(p, u, id, dto, at); }
  @Patch('tasks/:id/stop') @UseInterceptors(ClientActionInterceptor) stop(@Param('propertyId') p: string, @Param('id') id: string, @Body() dto: StopMyTaskDto, @CurrentUser() u: Actor, @ActionTime() at: Date) { return this.service.stop(p, u, id, dto, at); }
  @Patch('tasks/:id/skip') @UseInterceptors(ClientActionInterceptor) skip(@Param('propertyId') p: string, @Param('id') id: string, @Body() dto: SkipMyTaskDto, @CurrentUser() u: Actor, @ActionTime() at: Date) { return this.service.skip(p, u, id, dto, at); }

  @Get('locations') locations(@Param('propertyId') p: string) { return this.service.locations(p); }
  @Get('issues') issues(@Param('propertyId') p: string, @CurrentUser() u: Actor) { return this.maintenance.forReporter(p, u.employeeId!); }

  @Post('issues')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(ClientActionInterceptor, photoUpload)
  reportIssue(@Param('propertyId') p: string, @Body() dto: CreateReportDto, @UploadedFiles() files: UploadedImage[] | undefined, @CurrentUser() u: Actor, @ActionTime() at: Date) {
    return this.maintenance.createReport(dto, p, { userId: u.userId, role: u.role, organizationId: u.organizationId, employeeId: u.employeeId }, this.photos.check(files), true, at);
  }
}

@ApiTags('maintenance app')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Roles('MAINTENANCE_EMPLOYEE')
@Controller('properties/:propertyId/my/maintenance')
export class TechnicianController {
  constructor(private maintenance: MaintenanceService, private photos: MaintenancePhotosService, private staff: HousekeeperService) {}

  @Get('schedule') schedule(@Param('propertyId') p: string, @CurrentUser() u: Actor, @Query('start') start?: string, @Query('end') end?: string) { return this.staff.mySchedule(p, u, start, end); }

  @Get('jobs') jobs(@Param('propertyId') p: string, @CurrentUser() u: Actor, @Query('scope') scope?: string) {
    return this.maintenance.forTechnician(p, u.employeeId!, scope === 'done' ? 'done' : 'active');
  }
  @Get('locations') locations(@Param('propertyId') p: string) { return this.maintenance.locations(p); }

  @Post('jobs')
  @ApiConsumes('multipart/form-data', 'application/json')
  @UseInterceptors(ClientActionInterceptor, photoUpload)
  create(@Param('propertyId') p: string, @Body() dto: CreateTechnicianWorkOrderDto, @UploadedFiles() files: UploadedImage[] | undefined, @CurrentUser() u: Actor, @ActionTime() at: Date) {
    const { assignToMe, ...rest } = dto;
    return this.maintenance.createReport(
      { ...rest, assignedTechnicianId: assignToMe === false ? undefined : u.employeeId! } as any,
      p, { userId: u.userId, role: u.role, organizationId: u.organizationId, employeeId: u.employeeId }, this.photos.check(files), true, at,
    );
  }

  @Get('jobs/:id') job(@Param('propertyId') p: string, @Param('id') id: string, @CurrentUser() u: Actor) { return this.maintenance.oneForTechnician(id, p, u.employeeId!); }
  @Patch('jobs/:id/start') @UseInterceptors(ClientActionInterceptor) start(@Param('propertyId') p: string, @Param('id') id: string, @CurrentUser() u: Actor, @ActionTime() at: Date) { return this.maintenance.technicianAction(id, p, u, 'start', undefined, [], at); }
  @Patch('jobs/:id/escalate') @UseInterceptors(ClientActionInterceptor) escalate(@Param('propertyId') p: string, @Param('id') id: string, @Body() dto: TechnicianNoteDto, @CurrentUser() u: Actor, @ActionTime() at: Date) { return this.maintenance.technicianAction(id, p, u, 'escalate', dto.notes, [], at); }

  @Patch('jobs/:id/resolve')
  @ApiConsumes('multipart/form-data', 'application/json')
  @UseInterceptors(ClientActionInterceptor, photoUpload)
  resolve(@Param('propertyId') p: string, @Param('id') id: string, @Body() dto: ResolveJobDto, @UploadedFiles() files: UploadedImage[] | undefined, @CurrentUser() u: Actor, @ActionTime() at: Date) {
    return this.maintenance.technicianAction(id, p, u, 'resolve', dto.notes, this.photos.check(files), at);
  }
}
