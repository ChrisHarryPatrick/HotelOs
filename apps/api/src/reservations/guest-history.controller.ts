import { BadRequestException, Body, Controller, Get, Param, Post, Put, Query, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { ImportUser, UploadedPdf } from './inhouse-import.service';
import { GuestHistoryService } from './guest-history.service';

const upload = FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
const CONFIRM_RE = /^[A-Za-z0-9]{6,30}$/;

// Guest history holds guest names, so it is manager-only (no @Roles means managers only) and every call re-checks the property.
@ApiTags('reservations')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('properties/:propertyId/reservations/history')
export class GuestHistoryController {
  constructor(private service: GuestHistoryService) {}

  @Get('summary')
  summary(@Param('propertyId') propertyId: string, @CurrentUser() user: ImportUser) {
    return this.service.summary(propertyId, user);
  }

  @Get('pairs')
  pairs(@Param('propertyId') propertyId: string, @CurrentUser() user: ImportUser, @Query('open') open?: string) {
    return this.service.pairs(propertyId, user, open !== 'false');
  }

  @Post('preview')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(upload)
  preview(@Param('propertyId') propertyId: string, @CurrentUser() user: ImportUser, @UploadedFile() file?: UploadedPdf) {
    if (!file) throw new BadRequestException('Choose a PDF file to upload.');
    return this.service.preview(propertyId, user, file);
  }

  @Post('commit')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(upload)
  commit(@Param('propertyId') propertyId: string, @CurrentUser() user: ImportUser, @UploadedFile() file?: UploadedPdf) {
    if (!file) throw new BadRequestException('Choose a PDF file to upload.');
    return this.service.commit(propertyId, user, file);
  }

  @Put('decision')
  decide(
    @Param('propertyId') propertyId: string,
    @CurrentUser() user: ImportUser,
    @Body() body: { departingConfirm?: unknown; arrivingConfirm?: unknown; decision?: unknown },
  ) {
    const { departingConfirm, arrivingConfirm, decision } = body ?? {};
    if (typeof departingConfirm !== 'string' || !CONFIRM_RE.test(departingConfirm) || typeof arrivingConfirm !== 'string' || !CONFIRM_RE.test(arrivingConfirm)) {
      throw new BadRequestException('Both confirmation numbers are required.');
    }
    if (decision !== 'SAME' && decision !== 'DIFFERENT') throw new BadRequestException('decision must be SAME or DIFFERENT.');
    return this.service.decide(propertyId, user, departingConfirm, arrivingConfirm, decision);
  }
}
