import { CanActivate, ExecutionContext, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../../prisma/prisma.service';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { ALLOW_PASSWORD_CHANGE_KEY, IS_PUBLIC_KEY } from '../../common/decorators/public.decorator';
import { decidePropertyAccess, decideRouteAccess } from '../access-policy';

const PROPERTY_CACHE_MS = 60_000;

// Runs after sign-in checking on every route:
// 1. accounts that must change their password can only reach the change-password routes
// 2. the role must be allowed on the route (staff logins are refused unless the route lists them)
// 3. any /properties/:propertyId/... route must belong to the user's own organization (and property)
@Injectable()
export class AccessGuard implements CanActivate {
  private propertyOrg = new Map<string, { orgId: string | null; at: number }>();

  constructor(private reflector: Reflector, private prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) return true;

    const req = context.switchToHttp().getRequest();
    const user = req.user;
    if (!user) throw new ForbiddenException('Sign in required.');

    if (user.mustChangePassword && !this.reflector.getAllAndOverride<boolean>(ALLOW_PASSWORD_CHANGE_KEY, targets)) {
      throw new ForbiddenException({ statusCode: 403, code: 'PASSWORD_CHANGE_REQUIRED', message: 'Choose a new password before continuing.' });
    }

    const allowedRoles = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, targets);
    const decision = decideRouteAccess({ role: user.role, method: req.method, allowedRoles });
    if (!decision.allow) throw new ForbiddenException(decision.reason);

    const propertyId: string | undefined = req.params?.propertyId;
    if (propertyId) {
      const orgId = await this.organizationOf(propertyId);
      const ok = user.role === 'PLATFORM_ADMIN'
        ? !!orgId
        : decidePropertyAccess({ role: user.role, userOrganizationId: user.organizationId, userPropertyId: user.propertyId, propertyId, propertyOrganizationId: orgId });
      if (!ok) throw new NotFoundException('Property not found');
    }
    return true;
  }

  private async organizationOf(propertyId: string): Promise<string | null> {
    const hit = this.propertyOrg.get(propertyId);
    if (hit && Date.now() - hit.at < PROPERTY_CACHE_MS) return hit.orgId;
    const p = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { organizationId: true } });
    this.propertyOrg.set(propertyId, { orgId: p?.organizationId ?? null, at: Date.now() });
    return p?.organizationId ?? null;
  }
}
