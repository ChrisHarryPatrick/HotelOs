import { Controller, Get, Post, Patch, Param, Body, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { OWNER_ROLES } from '../auth/roles';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { UsersService, Actor } from './users.service';
import { CreateUserDto, UpdateUserDto } from './dto/user.dto';

@ApiTags('users')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Roles(...OWNER_ROLES)
@Controller('users')
export class UsersController {
  constructor(private service: UsersService) {}

  @Get() findAll(@CurrentUser('organizationId') orgId: string) { return this.service.findAll(orgId); }
  @Get(':id') findOne(@Param('id') id: string, @CurrentUser('organizationId') orgId: string) { return this.service.findOne(id, orgId); }
  @Post() create(@Body() dto: CreateUserDto, @CurrentUser() user: Actor) { return this.service.create(dto, user); }
  @Patch(':id') update(@Param('id') id: string, @Body() dto: UpdateUserDto, @CurrentUser() user: Actor) { return this.service.update(id, dto, user); }
}
