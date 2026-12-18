import { Controller, Get, Patch, Body, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { Roles } from '../auth/decorators/roles.decorator';
import { OWNER_ROLES } from '../auth/roles';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { OrganizationsService } from './organizations.service';
import { UpdateOrganizationDto } from './dto/organization.dto';

@ApiTags('organization')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('organization')
export class OrganizationsController {
  constructor(private service: OrganizationsService) {}

  @Get() getMyOrg(@CurrentUser('organizationId') orgId: string) { return this.service.findOne(orgId); }
  @Roles(...OWNER_ROLES) @Patch() update(@CurrentUser('organizationId') orgId: string, @Body() dto: UpdateOrganizationDto) { return this.service.update(orgId, dto); }
}
