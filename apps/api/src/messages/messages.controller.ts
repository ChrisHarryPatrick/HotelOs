import { Body, Controller, Get, HttpCode, Param, Post, Res, StreamableFile, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { Response } from 'express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { MANAGER_ROLES, STAFF_ROLES } from '../auth/roles';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { ActionTime, ClientActionInterceptor } from '../common/client-action';
import { BroadcastDto, ManagerMessageDto, ReadDto, StaffMessageDto } from './messages.dto';
import { MessagesService, Sender } from './messages.service';
import { MaintenancePhotosService } from '../maintenance/maintenance-photos.service';
import { photoUpload } from '../maintenance/maintenance.controller';
import { UploadedImage } from '../maintenance/image-validation';

// A picture is shown inline in the page and can never run as anything else.
function sendPicture(res: Response, img: { mimeType: string; data: Buffer }) {
  res.set({
    'Content-Type': img.mimeType, 'Content-Length': String(img.data.length), 'Content-Disposition': 'inline',
    'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=3600', 'Content-Security-Policy': "default-src 'none'; sandbox",
  });
  return new StreamableFile(img.data);
}

@ApiTags('messages')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Roles(...MANAGER_ROLES)
@Controller('properties/:propertyId/messages')
export class MessagesController {
  constructor(private service: MessagesService, private photos: MaintenancePhotosService) {}

  @Get() contacts(@Param('propertyId') p: string, @CurrentUser() u: Sender) { return this.service.contacts(p, u.role); }
  @Post() @ApiConsumes('multipart/form-data', 'application/json') @UseInterceptors(photoUpload)
  toTeam(@Param('propertyId') p: string, @Body() dto: BroadcastDto, @UploadedFiles() files: UploadedImage[] | undefined, @CurrentUser() u: Sender) { return this.service.sendToTeam(p, u, dto.audience, dto.body, dto.important, this.photos.check(files)); }
  @Get(':employeeId') thread(@Param('propertyId') p: string, @Param('employeeId') id: string, @CurrentUser() u: Sender) { return this.service.thread(p, u.role, id); }
  @Post(':employeeId') @ApiConsumes('multipart/form-data', 'application/json') @UseInterceptors(photoUpload)
  send(@Param('propertyId') p: string, @Param('employeeId') id: string, @Body() dto: ManagerMessageDto, @UploadedFiles() files: UploadedImage[] | undefined, @CurrentUser() u: Sender) { return this.service.sendToOne(p, u, id, dto.body, dto.important, this.photos.check(files)); }
  @Get(':employeeId/images/:imageId') async picture(@Param('propertyId') p: string, @Param('employeeId') id: string, @Param('imageId') imageId: string, @CurrentUser() u: Sender, @Res({ passthrough: true }) res: Response) { return sendPicture(res, await this.service.imageForManager(p, u.role, id, imageId)); }
  @Post(':employeeId/read') @HttpCode(200) read(@Param('propertyId') p: string, @Param('employeeId') id: string, @Body() dto: ReadDto, @CurrentUser() u: Sender) { return this.service.readFromStaff(p, u.role, id, dto.ids); }
}

@ApiTags('messages')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Roles(...STAFF_ROLES)
@Controller('properties/:propertyId/my/messages')
export class MyMessagesController {
  constructor(private service: MessagesService, private photos: MaintenancePhotosService) {}

  @Get() mine(@Param('propertyId') p: string, @CurrentUser() u: Sender) { return this.service.mine(p, u); }
  @Post() @ApiConsumes('multipart/form-data', 'application/json') @UseInterceptors(ClientActionInterceptor, photoUpload)
  send(@Param('propertyId') p: string, @Body() dto: StaffMessageDto, @UploadedFiles() files: UploadedImage[] | undefined, @CurrentUser() u: Sender, @ActionTime() at: Date) { return this.service.sendMine(p, u, dto.body, at, this.photos.check(files)); }
  @Get('images/:imageId') async picture(@Param('propertyId') p: string, @Param('imageId') imageId: string, @CurrentUser() u: Sender, @Res({ passthrough: true }) res: Response) { return sendPicture(res, await this.service.imageForMe(p, u, imageId)); }
  @Post('read') @HttpCode(200) read(@Param('propertyId') p: string, @Body() dto: ReadDto, @CurrentUser() u: Sender) { return this.service.readMine(p, u, dto.ids); }
}
