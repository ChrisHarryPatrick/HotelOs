import { recordAudit } from '../common/audit';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Department, EmployeeStatus } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { generateTemporaryPassword } from '../auth/password-policy';
import { EMPLOYEE_FIELDS } from './dto/account.dto';

export interface Actor { userId: string; role: string; organizationId: string }

const DEPARTMENT_LOGIN_ROLE: Partial<Record<Department, 'HOUSEKEEPER' | 'MAINTENANCE_EMPLOYEE'>> = {
  HOUSEKEEPING: 'HOUSEKEEPER',
  MAINTENANCE: 'MAINTENANCE_EMPLOYEE',
};

const pick = (dto: any): any => {
  const out: any = {};
  for (const k of EMPLOYEE_FIELDS) if (dto?.[k] !== undefined) out[k] = dto[k];
  return out;
};

@Injectable()
export class EmployeesService {
  constructor(private prisma: PrismaService) {}

  async findAll(propertyId: string, filters: { department?: Department; status?: EmployeeStatus } = {}) {
    const employees = await this.prisma.employee.findMany({
      where: { propertyId, ...filters },
      include: {
        schedules: { where: { date: this.today() }, orderBy: { date: 'desc' }, take: 1 },
        _count: { select: { assignedTasks: true } },
      },
      orderBy: [{ department: 'asc' }, { lastName: 'asc' }],
    });
    const accounts = await this.accountsFor(employees.map(e => e.id));
    return employees.map(e => ({ ...e, account: accounts.get(e.id) ?? null }));
  }

  async findOne(id: string, propertyId: string) {
    const emp = await this.prisma.employee.findFirst({
      where: { id, propertyId },
      include: {
        schedules: { orderBy: { date: 'desc' }, take: 7 },
        assignedTasks: {
          where: { status: { in: ['PENDING', 'ASSIGNED', 'IN_PROGRESS'] } },
          include: { room: { select: { number: true } } },
          orderBy: { scheduledFor: 'asc' },
        },
      },
    });
    if (!emp) throw new NotFoundException('Employee not found');
    const accounts = await this.accountsFor([emp.id]);
    return { ...emp, account: accounts.get(emp.id) ?? null };
  }

  async create(dto: any, propertyId: string, organizationId: string, userId?: string) {
    const emp = await this.prisma.employee.create({ data: { ...pick(dto), propertyId, organizationId } });
    await recordAudit(this.prisma, { propertyId, userId, action: 'EMPLOYEE_ADDED', resource: 'EMPLOYEE', resourceId: emp.id, details: { name: `${emp.firstName} ${emp.lastName}`, department: emp.department, jobRole: emp.jobRole } });
    return emp;
  }

  async update(id: string, dto: any, propertyId: string, userId?: string) {
    const before = await this.ensureAccess(id, propertyId);
    const data = pick(dto);
    const emp = await this.prisma.employee.update({ where: { id }, data });
    // Someone who is no longer active cannot keep a working login
    if (data.status && data.status !== 'ACTIVE') await this.revokeLogin(id);
    const changed = Object.keys(data).filter(k => JSON.stringify((before as any)[k]) !== JSON.stringify((data as any)[k]));
    if (changed.length) {
      await recordAudit(this.prisma, { propertyId, userId, action: 'EMPLOYEE_CHANGED', resource: 'EMPLOYEE', resourceId: id, details: { name: `${emp.firstName} ${emp.lastName}`, changed: Object.fromEntries(changed.map(k => [k, { from: (before as any)[k] ?? null, to: (data as any)[k] ?? null }])) } });
    }
    return emp;
  }

  async remove(id: string, propertyId: string, userId?: string) {
    const before = await this.ensureAccess(id, propertyId);
    await this.revokeLogin(id);
    const emp = await this.prisma.employee.update({ where: { id }, data: { status: 'TERMINATED' } });
    await recordAudit(this.prisma, { propertyId, userId, action: 'EMPLOYEE_REMOVED', resource: 'EMPLOYEE', resourceId: id, details: { name: `${before.firstName} ${before.lastName}`, previousStatus: before.status } });
    return emp;
  }

  async createAccount(id: string, email: string, propertyId: string, actor: Actor) {
    const emp = await this.ensureAccess(id, propertyId);
    this.assertMayManage(actor, emp.department);
    const role = DEPARTMENT_LOGIN_ROLE[emp.department];
    if (!role) throw new BadRequestException('Only housekeeping and maintenance employees get an app login.');
    if (emp.status !== 'ACTIVE') throw new BadRequestException('Only active employees can get a login.');
    if (await this.prisma.user.findUnique({ where: { employeeId: id }, select: { id: true } })) throw new ConflictException('This employee already has a login.');
    const login = email.toLowerCase();
    if (await this.prisma.user.findUnique({ where: { email: login }, select: { id: true } })) throw new ConflictException('That email is already used by another account.');

    const temporaryPassword = generateTemporaryPassword();
    const user = await this.prisma.$transaction(async tx => {
      const u = await tx.user.create({
        data: {
          organizationId: emp.organizationId, propertyId: emp.propertyId, employeeId: emp.id, email: login,
          firstName: emp.firstName, lastName: emp.lastName, role, passwordHash: await bcrypt.hash(temporaryPassword, 12), mustChangePassword: true,
        },
      });
      await tx.employee.update({ where: { id: emp.id }, data: { userId: u.id } });
      await tx.auditLog.create({ data: { organizationId: emp.organizationId, propertyId, userId: actor.userId, action: 'STAFF_LOGIN_CREATED', resource: 'EMPLOYEE', resourceId: emp.id, details: { role } } });
      return u;
    });
    return { email: user.email, role: user.role, temporaryPassword };
  }

  async resetPassword(id: string, propertyId: string, actor: Actor) {
    const emp = await this.ensureAccess(id, propertyId);
    this.assertMayManage(actor, emp.department);
    const user = await this.prisma.user.findUnique({ where: { employeeId: id } });
    if (!user) throw new NotFoundException('This employee has no login yet.');
    const temporaryPassword = generateTemporaryPassword();
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(temporaryPassword, 12), mustChangePassword: true } }),
      this.prisma.session.deleteMany({ where: { userId: user.id } }),
      this.prisma.auditLog.create({ data: { organizationId: emp.organizationId, propertyId, userId: actor.userId, action: 'STAFF_PASSWORD_RESET', resource: 'EMPLOYEE', resourceId: id } }),
    ]);
    return { email: user.email, temporaryPassword };
  }

  async setAccountStatus(id: string, status: 'active' | 'disabled', propertyId: string, actor: Actor) {
    const emp = await this.ensureAccess(id, propertyId);
    this.assertMayManage(actor, emp.department);
    const user = await this.prisma.user.findUnique({ where: { employeeId: id } });
    if (!user) throw new NotFoundException('This employee has no login yet.');
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: user.id }, data: { status } }),
      ...(status === 'disabled' ? [this.prisma.session.deleteMany({ where: { userId: user.id } })] : []),
      this.prisma.auditLog.create({ data: { organizationId: emp.organizationId, propertyId, userId: actor.userId, action: status === 'disabled' ? 'STAFF_LOGIN_DISABLED' : 'STAFF_LOGIN_ENABLED', resource: 'EMPLOYEE', resourceId: id } }),
    ]);
    return { email: user.email, status };
  }

  // Owners and general managers manage every login; department managers only their own department's.
  private assertMayManage(actor: Actor, department: Department) {
    if (['PLATFORM_ADMIN', 'ORG_OWNER', 'GENERAL_MANAGER'].includes(actor.role)) return;
    if (actor.role === 'HOUSEKEEPING_MANAGER' && department === 'HOUSEKEEPING') return;
    if (actor.role === 'MAINTENANCE_MANAGER' && department === 'MAINTENANCE') return;
    throw new ForbiddenException('You cannot manage logins for this department.');
  }

  private async revokeLogin(employeeId: string) {
    const user = await this.prisma.user.findUnique({ where: { employeeId }, select: { id: true } });
    if (!user) return;
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: user.id }, data: { status: 'disabled' } }),
      this.prisma.session.deleteMany({ where: { userId: user.id } }),
    ]);
  }

  private async accountsFor(employeeIds: string[]) {
    const users = employeeIds.length
      ? await this.prisma.user.findMany({ where: { employeeId: { in: employeeIds } }, select: { employeeId: true, email: true, status: true, mustChangePassword: true, lastLoginAt: true } })
      : [];
    return new Map(users.map(u => [u.employeeId!, { email: u.email, status: u.status, mustChangePassword: u.mustChangePassword, lastLoginAt: u.lastLoginAt }]));
  }

  private async ensureAccess(id: string, propertyId: string) {
    const emp = await this.prisma.employee.findFirst({ where: { id, propertyId } });
    if (!emp) throw new NotFoundException('Employee not found');
    return emp;
  }

  private today() {
    const d = new Date(); d.setHours(0, 0, 0, 0); return d;
  }
}
