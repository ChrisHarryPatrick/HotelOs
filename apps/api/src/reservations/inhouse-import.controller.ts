import { BadRequestException, Body, Controller, Get, Param, Post, Put, Query, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { InHouseImportService, ImportUser, UploadedPdf, parseDecisions } from './inhouse-import.service';

const upload = FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024, files: 1 } });

@ApiTags('reservations')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('properties/:propertyId/reservations/import')
export class InHouseImportController {
  constructor(private service: InHouseImportService) {}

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
  commit(
    @Param('propertyId') propertyId: string,
    @CurrentUser() user: ImportUser,
    @Body('decisions') decisions: string | undefined,
    @UploadedFile() file?: UploadedPdf,
  ) {
    if (!file) throw new BadRequestException('Choose a PDF file to upload.');
    return this.service.commit(propertyId, user, file, parseDecisions(decisions));
  }

  @Get('stays')
  stays(@Param('propertyId') propertyId: string, @CurrentUser() user: ImportUser) {
    return this.service.listStays(propertyId, user);
  }

  @Put('stays/:reservationId/room')
  changeRoom(
    @Param('propertyId') propertyId: string,
    @Param('reservationId') reservationId: string,
    @CurrentUser() user: ImportUser,
    @Body('roomId') roomId: string,
  ) {
    return this.service.changeRoom(propertyId, user, reservationId, roomId);
  }

  @Get('room-sync')
  previewRoomSync(@Param('propertyId') propertyId: string, @CurrentUser() user: ImportUser, @Query('date') date?: string) {
    return this.service.previewRoomSync(propertyId, user, date);
  }

  @Post('room-sync')
  applyRoomSync(@Param('propertyId') propertyId: string, @CurrentUser() user: ImportUser, @Query('date') date?: string) {
    return this.service.applyRoomSync(propertyId, user, date);
  }
}
