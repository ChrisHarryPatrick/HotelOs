import { Controller, Get, Post, Patch, Delete, Param, Body, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { EmployeesService, Actor } from './employees.service';
import { Roles } from '../auth/decorators/roles.decorator';
import { ACCOUNT_ADMIN_ROLES } from '../auth/roles';
import { CreateAccountDto, UpdateAccountDto } from './dto/account.dto';
import { Department, EmployeeStatus } from '@prisma/client';

@ApiTags('employees')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('properties/:propertyId/employees')
export class EmployeesController {
  constructor(private service: EmployeesService) {}

  @Get()
  findAll(
    @Param('propertyId') propertyId: string,
    @Query('department') department?: Department,
    @Query('status') status?: EmployeeStatus,
  ) {
    return this.service.findAll(propertyId, { department, status });
  }

  @Get(':id')
  findOne(@Param('propertyId') propertyId: string, @Param('id') id: string) {
    return this.service.findOne(id, propertyId);
  }

  @Post()
  create(
    @Param('propertyId') propertyId: string,
    @Body() dto: any,
    @CurrentUser('organizationId') organizationId: string,
    @CurrentUser('userId') userId: string,
  ) {
    return this.service.create(dto, propertyId, organizationId, userId);
  }

  @Patch(':id')
  update(@Param('propertyId') propertyId: string, @Param('id') id: string, @Body() dto: any, @CurrentUser('userId') userId: string) {
    return this.service.update(id, dto, propertyId, userId);
  }

  @Post(':id/account')
  @Roles(...ACCOUNT_ADMIN_ROLES)
  createAccount(@Param('propertyId') propertyId: string, @Param('id') id: string, @Body() dto: CreateAccountDto, @CurrentUser() user: Actor) {
    return this.service.createAccount(id, dto.email, propertyId, user);
  }

  @Post(':id/account/reset-password')
  @Roles(...ACCOUNT_ADMIN_ROLES)
  resetPassword(@Param('propertyId') propertyId: string, @Param('id') id: string, @CurrentUser() user: Actor) {
    return this.service.resetPassword(id, propertyId, user);
  }

  @Patch(':id/account')
  @Roles(...ACCOUNT_ADMIN_ROLES)
  setAccountStatus(@Param('propertyId') propertyId: string, @Param('id') id: string, @Body() dto: UpdateAccountDto, @CurrentUser() user: Actor) {
    return this.service.setAccountStatus(id, dto.status === 'disabled' ? 'disabled' : 'active', propertyId, user);
  }

  @Delete(':id')
  remove(@Param('propertyId') propertyId: string, @Param('id') id: string, @CurrentUser('userId') userId: string) {
    return this.service.remove(id, propertyId, userId);
  }
}
