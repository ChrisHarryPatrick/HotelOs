import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsString } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { NotificationsService } from './notifications.service';

class SeenDto {
  @IsArray() @ArrayMaxSize(200) @IsString({ each: true }) keys: string[];
}

// What is waiting for a manager (time off, new and finished maintenance work), what is new to them, and what is overdue. Managers only.
@ApiTags('notifications')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('properties/:propertyId/notifications')
export class NotificationsController {
  constructor(private service: NotificationsService) {}

  @Get() list(@Param('propertyId') p: string, @CurrentUser('userId') userId: string) { return this.service.list(p, userId); }
  @Post('seen') seen(@Body() dto: SeenDto, @CurrentUser('userId') userId: string) { return this.service.markSeen(userId, dto.keys); }
}
