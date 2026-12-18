import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { isStaffRole } from '../roles';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(config: ConfigService, private prisma: PrismaService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.get('JWT_ACCESS_SECRET'),
    });
  }

  async validate(payload: any) {
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, status: true, role: true, organizationId: true, propertyId: true, employeeId: true, mustChangePassword: true },
    });
    if (!user || user.status !== 'active') throw new UnauthorizedException();

    // Staff logins only work while they are tied to an active employee of their own property
    if (isStaffRole(user.role)) {
      if (!user.employeeId || !user.propertyId) throw new UnauthorizedException('This login is not linked to an employee.');
      const emp = await this.prisma.employee.findFirst({
        where: { id: user.employeeId, propertyId: user.propertyId, organizationId: user.organizationId },
        select: { status: true },
      });
      if (!emp || emp.status !== 'ACTIVE') throw new UnauthorizedException('This employee is no longer active.');
    }

    return {
      userId: user.id,
      role: user.role,
      organizationId: user.organizationId,
      propertyId: user.propertyId,
      employeeId: user.employeeId,
      mustChangePassword: user.mustChangePassword,
    };
  }
}
