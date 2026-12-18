import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import * as bcrypt from 'bcryptjs';
import { CreateUserDto, UpdateUserDto } from './dto/user.dto';
import { passwordProblem } from '../auth/password-policy';

export interface Actor { userId: string; role: string; organizationId: string }

const SELECT = { id: true, email: true, firstName: true, lastName: true, role: true, status: true, propertyId: true, employeeId: true, lastLoginAt: true, createdAt: true } as const;

// Roles an actor may hand out or change. Nobody can create a platform admin here; only an owner can create another owner.
function mayManageRole(actorRole: string, targetRole: string): boolean {
  if (targetRole === 'PLATFORM_ADMIN') return false;
  if (actorRole === 'PLATFORM_ADMIN' || actorRole === 'ORG_OWNER') return true;
  if (actorRole === 'GENERAL_MANAGER') return !['ORG_OWNER', 'GENERAL_MANAGER'].includes(targetRole);
  return false;
}

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService) {}

  findAll(organizationId: string) {
    return this.prisma.user.findMany({ where: { organizationId }, select: SELECT, orderBy: [{ role: 'asc' }, { lastName: 'asc' }] });
  }

  async findOne(id: string, organizationId: string) {
    const u = await this.prisma.user.findFirst({ where: { id, organizationId }, select: SELECT });
    if (!u) throw new NotFoundException('User not found');
    return u;
  }

  async create(dto: CreateUserDto, actor: Actor) {
    if (!mayManageRole(actor.role, dto.role)) throw new ForbiddenException('You cannot create a user with that role.');
    const email = dto.email.toLowerCase();
    const problem = passwordProblem(dto.password, { email });
    if (problem) throw new BadRequestException(problem);
    if (await this.prisma.user.findUnique({ where: { email } })) throw new ConflictException('Email already registered');
    if (dto.propertyId) await this.assertProperty(dto.propertyId, actor.organizationId);

    const user = await this.prisma.user.create({
      data: {
        organizationId: actor.organizationId, email, firstName: dto.firstName, lastName: dto.lastName, role: dto.role as any,
        propertyId: dto.propertyId ?? null, passwordHash: await bcrypt.hash(dto.password, 12), mustChangePassword: true,
      },
      select: SELECT,
    });
    await this.audit(actor, 'USER_CREATED', user.id, { role: user.role });
    return user;
  }

  async update(id: string, dto: UpdateUserDto, actor: Actor) {
    const target = await this.prisma.user.findFirst({ where: { id, organizationId: actor.organizationId } });
    if (!target) throw new NotFoundException('User not found');
    if (target.role === 'PLATFORM_ADMIN' || !mayManageRole(actor.role, target.role)) throw new ForbiddenException('You cannot change this user.');
    if (id === actor.userId && (dto.role !== undefined || dto.status !== undefined)) throw new ForbiddenException('You cannot change your own role or status.');
    if (dto.role !== undefined && !mayManageRole(actor.role, dto.role)) throw new ForbiddenException('You cannot give that role.');
    if (dto.propertyId) await this.assertProperty(dto.propertyId, actor.organizationId);

    const data: any = {};
    for (const k of ['firstName', 'lastName', 'role', 'status', 'propertyId'] as const) if (dto[k] !== undefined) data[k] = dto[k];
    if (dto.password) {
      const problem = passwordProblem(dto.password, { email: target.email });
      if (problem) throw new BadRequestException(problem);
      data.passwordHash = await bcrypt.hash(dto.password, 12);
      data.mustChangePassword = true;
    }
    const revoke = dto.password !== undefined || dto.status === 'disabled' || dto.role !== undefined;
    const [user] = await this.prisma.$transaction([
      this.prisma.user.update({ where: { id }, data, select: SELECT }),
      ...(revoke ? [this.prisma.session.deleteMany({ where: { userId: id } })] : []),
    ]);
    await this.audit(actor, 'USER_UPDATED', id, { fields: Object.keys(data).filter(k => k !== 'passwordHash') });
    return user;
  }

  private async assertProperty(propertyId: string, organizationId: string) {
    const p = await this.prisma.property.findFirst({ where: { id: propertyId, organizationId }, select: { id: true } });
    if (!p) throw new BadRequestException('Property not found in your organization.');
  }

  private audit(actor: Actor, action: string, resourceId: string, details: any) {
    return this.prisma.auditLog.create({ data: { organizationId: actor.organizationId, userId: actor.userId, action, resource: 'USER', resourceId, details } });
  }
}
