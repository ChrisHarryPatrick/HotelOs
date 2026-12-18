import { Body, Controller, Get, Param, Patch, Post, Query, StreamableFile, UploadedFiles, UseGuards, UseInterceptors, Res } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { EVERY_ROLE, MAINTENANCE_ADMIN_ROLES } from '../auth/roles';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { MaintenanceService, MaintenanceActor } from './maintenance.service';
import { MaintenancePhotosService } from './maintenance-photos.service';
import { CreateWorkOrderDto, TechnicianNoteDto, UpdateWorkOrderDto } from './dto/maintenance.dto';
import { MAX_PHOTOS_PER_UPLOAD, MAX_PHOTO_BYTES, UploadedImage } from './image-validation';
import { MaintenanceStatus } from '@prisma/client';

export const photoUpload = FilesInterceptor('photos', MAX_PHOTOS_PER_UPLOAD, { limits: { fileSize: MAX_PHOTO_BYTES, files: MAX_PHOTOS_PER_UPLOAD } });
import { DeleteManyDto } from '../common/dto/delete-many.dto';

@ApiTags('maintenance')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('properties/:propertyId/maintenance')
export class MaintenanceController {
  constructor(private service: MaintenanceService, private photos: MaintenancePhotosService) {}

  @Get()
  findAll(@Param('propertyId') p: string, @Query('status') status?: MaintenanceStatus, @Query('assignee') assignee?: string) {
    return this.service.findAll(p, { status, assignee });
  }

  @Get('locations')
  locations(@Param('propertyId') p: string) { return this.service.locations(p); }

  @Get('technicians')
  technicians(@Param('propertyId') p: string) { return this.service.technicians(p); }

  @Get(':id')
  findOne(@Param('propertyId') p: string, @Param('id') id: string) { return this.service.findOne(id, p); }

  @Post()
  @Roles(...MAINTENANCE_ADMIN_ROLES)
  @ApiConsumes('multipart/form-data', 'application/json')
  @UseInterceptors(photoUpload)
  create(@Param('propertyId') p: string, @Body() dto: CreateWorkOrderDto, @UploadedFiles() files: UploadedImage[] | undefined, @CurrentUser() user: MaintenanceActor) {
    return this.service.createReport(dto, p, user, this.photos.check(files), false);
  }

  @Patch(':id')
  @Roles(...MAINTENANCE_ADMIN_ROLES)
  update(@Param('propertyId') p: string, @Param('id') id: string, @Body() dto: UpdateWorkOrderDto, @CurrentUser() user: MaintenanceActor) {
    return this.service.update(id, dto, p, user);
  }

  @Post('delete-many')
  @Roles(...MAINTENANCE_ADMIN_ROLES)
  deleteMany(@Param('propertyId') p: string, @Body() dto: DeleteManyDto, @CurrentUser() user: MaintenanceActor) {
    return this.service.deleteMany(dto.ids, p, user);
  }

  @Post(':id/approve')
  @Roles(...MAINTENANCE_ADMIN_ROLES)
  approve(@Param('propertyId') p: string, @Param('id') id: string, @CurrentUser() user: MaintenanceActor) {
    return this.service.approve(id, p, user);
  }

  @Post(':id/send-back')
  @Roles(...MAINTENANCE_ADMIN_ROLES)
  sendBack(@Param('propertyId') p: string, @Param('id') id: string, @Body() dto: TechnicianNoteDto, @CurrentUser() user: MaintenanceActor) {
    return this.service.sendBack(id, p, dto.notes, user);
  }

  @Post(':id/photos')
  @Roles(...MAINTENANCE_ADMIN_ROLES)
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(photoUpload)
  addPhotos(@Param('propertyId') p: string, @Param('id') id: string, @UploadedFiles() files: UploadedImage[] | undefined, @CurrentUser() user: MaintenanceActor) {
    return this.service.addPhotos(id, p, this.photos.check(files), user);
  }

  @Get(':id/photos/:photoId')
  @Roles(...EVERY_ROLE)
  async photo(
    @Param('propertyId') p: string, @Param('id') id: string, @Param('photoId') photoId: string,
    @CurrentUser() user: MaintenanceActor, @Res({ passthrough: true }) res: Response,
  ) {
    const photo = await this.photos.read(id, photoId, p, user);
    res.set({
      'Content-Type': photo.mimeType,
      'Content-Length': String(photo.data.length),
      'Content-Disposition': 'inline',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=3600',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    });
    return new StreamableFile(photo.data);
  }
}
