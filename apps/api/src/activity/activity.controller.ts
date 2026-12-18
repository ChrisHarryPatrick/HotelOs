import { Controller, Get, Param, Query, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RECORD_REVIEW_ROLES } from '../auth/roles';
import { recordAudit } from '../common/audit';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { ActivityService } from './activity.service';

function download(res: Response, name: string, csv: string) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return csv;
}

@ApiTags('activity')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Roles(...RECORD_REVIEW_ROLES)
@Controller('properties/:propertyId')
export class ActivityController {
  constructor(private service: ActivityService, private prisma: PrismaService) {}

  @Get('activity') list(
    @Param('propertyId') p: string, @Query('from') from?: string, @Query('to') to?: string, @Query('action') action?: string,
    @Query('userId') userId?: string, @Query('q') q?: string, @Query('page') page?: string,
  ) { return this.service.list(p, { from, to, action, userId, q }, Number(page) || 1); }

  @Get('activity/export') async exportActivity(
    @Param('propertyId') p: string, @Res({ passthrough: true }) res: Response, @CurrentUser('userId') userId: string,
    @Query('from') from?: string, @Query('to') to?: string, @Query('action') action?: string, @Query('q') q?: string,
  ) {
    const csv = await this.service.exportActivity(p, { from, to, action, q });
    await recordAudit(this.prisma, { propertyId: p, userId, action: 'RECORDS_EXPORTED', resource: 'ACTIVITY', details: { kind: 'activity log', from, to } });
    return download(res, `activity-${from}-to-${to}.csv`, csv);
  }

  @Get('records/work') work(@Param('propertyId') p: string, @Query('from') from: string, @Query('to') to: string, @Query('page') page?: string) { return this.service.workRecords(p, from, to, Number(page) || 1); }

  @Get('records/work/export') async exportWork(@Param('propertyId') p: string, @Query('from') from: string, @Query('to') to: string, @Res({ passthrough: true }) res: Response, @CurrentUser('userId') userId: string) {
    const csv = await this.service.exportWork(p, from, to);
    await recordAudit(this.prisma, { propertyId: p, userId, action: 'RECORDS_EXPORTED', resource: 'TASK', details: { kind: 'work records', from, to } });
    return download(res, `work-records-${from}-to-${to}.csv`, csv);
  }

  @Get('records/leave/export') async exportLeave(@Param('propertyId') p: string, @Query('from') from: string, @Query('to') to: string, @Res({ passthrough: true }) res: Response, @CurrentUser('userId') userId: string) {
    const csv = await this.service.exportLeave(p, from, to);
    await recordAudit(this.prisma, { propertyId: p, userId, action: 'RECORDS_EXPORTED', resource: 'LEAVE_REQUEST', details: { kind: 'time off', from, to } });
    return download(res, `time-off-${from}-to-${to}.csv`, csv);
  }
}
