import { Injectable, UnauthorizedException, ConflictException, ForbiddenException, BadRequestException, HttpException, HttpStatus } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import * as bcrypt from 'bcryptjs';
import { randomBytes } from 'crypto';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { passwordProblem } from './password-policy';

const MAX_FAILED_LOGINS = 8;
const LOGIN_WINDOW_MS = 15 * 60_000;

@Injectable()
export class AuthService {
  private failures = new Map<string, { count: number; first: number }>();
  private dummyHash: string | null = null;

  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private config: ConfigService,
  ) {}

  // Whether new hotels may sign up on this server. Off unless switched on.
  registrationOpen() {
    return this.config.get('ALLOW_REGISTRATION') === 'true';
  }

  async register(dto: RegisterDto) {
    // Closed unless switched on: anyone on the hotel wifi can reach this server
    if (!this.registrationOpen()) {
      throw new ForbiddenException('Registration is turned off on this server. Ask the owner to create your account.');
    }
    const existing = await this.prisma.user.findUnique({ where: { email: dto.email.toLowerCase() } });
    if (existing) throw new ConflictException('Email already registered');

    const passwordHash = await bcrypt.hash(dto.password, 12);
    const slug = dto.organizationName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 50) + '-' + randomBytes(3).toString('hex');

    const org = await this.prisma.organization.create({
      data: { name: dto.organizationName, slug, plan: 'STARTER' },
    });

    const user = await this.prisma.user.create({
      data: {
        organizationId: org.id,
        email: dto.email.toLowerCase(),
        passwordHash,
        firstName: dto.firstName,
        lastName: dto.lastName,
        role: 'ORG_OWNER',
      },
    });

    return this.issueTokens(user);
  }

  async login(dto: LoginDto, ipAddress?: string) {
    const email = dto.email.toLowerCase();
    const key = `${email}|${ipAddress ?? ''}`;
    this.assertNotLocked(key);

    const user = await this.prisma.user.findUnique({ where: { email } });
    // Always run one password comparison so a missing account takes as long as a wrong password
    const hash = user?.passwordHash ?? (this.dummyHash ??= bcrypt.hashSync('not-a-real-password', 12));
    const valid = await bcrypt.compare(dto.password, hash);
    if (!user || user.status !== 'active' || !valid) {
      this.recordFailure(key);
      throw new UnauthorizedException('Invalid credentials');
    }
    this.failures.delete(key);

    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });

    return this.issueTokens(user, ipAddress);
  }

  async refresh(refreshToken: string) {
    const session = await this.prisma.session.findUnique({ where: { refreshToken } });
    if (!session || session.expiresAt < new Date()) {
      if (session) await this.prisma.session.delete({ where: { id: session.id } });
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    const user = await this.prisma.user.findUnique({ where: { id: session.userId } });
    if (!user || user.status !== 'active') throw new UnauthorizedException('User not found');

    await this.prisma.session.delete({ where: { id: session.id } });
    return this.issueTokens(user);
  }

  async logout(refreshToken: string) {
    await this.prisma.session.deleteMany({ where: { refreshToken } });
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.status !== 'active') throw new UnauthorizedException();
    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) throw new UnauthorizedException('Current password is incorrect');
    const problem = passwordProblem(newPassword, { email: user.email, current: currentPassword });
    if (problem) throw new BadRequestException(problem);

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { passwordHash, mustChangePassword: false } }),
      this.prisma.session.deleteMany({ where: { userId } }),
      this.prisma.auditLog.create({
        data: { organizationId: user.organizationId, propertyId: user.propertyId, userId, action: 'PASSWORD_CHANGED', resource: 'USER', resourceId: userId },
      }),
    ]);
    return this.issueTokens({ ...user, mustChangePassword: false });
  }

  async getMe(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        status: true,
        organizationId: true,
        propertyId: true,
        employeeId: true,
        mustChangePassword: true,
        preferredLocale: true,
        lastLoginAt: true,
        organization: { select: { id: true, name: true, slug: true, plan: true } },
      },
    });
    if (!user) throw new UnauthorizedException();

    let resolvedPropertyId = user.propertyId;
    if (!resolvedPropertyId) {
      const firstProperty = await this.prisma.property.findFirst({
        where: { organizationId: user.organizationId },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
      });
      resolvedPropertyId = firstProperty?.id ?? null;
    }
    const property = resolvedPropertyId
      ? await this.prisma.property.findFirst({ where: { id: resolvedPropertyId, organizationId: user.organizationId }, select: { id: true, name: true, timezone: true } })
      : null;

    return { ...user, propertyId: resolvedPropertyId, property };
  }

  private assertNotLocked(key: string) {
    const f = this.failures.get(key);
    if (!f) return;
    if (Date.now() - f.first > LOGIN_WINDOW_MS) { this.failures.delete(key); return; }
    if (f.count >= MAX_FAILED_LOGINS) {
      const minutes = Math.max(1, Math.ceil((f.first + LOGIN_WINDOW_MS - Date.now()) / 60_000));
      throw new HttpException(`Too many failed sign-in attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`, HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  private recordFailure(key: string) {
    const now = Date.now();
    const f = this.failures.get(key);
    if (!f || now - f.first > LOGIN_WINDOW_MS) this.failures.set(key, { count: 1, first: now });
    else f.count++;
    if (this.failures.size > 5000) {
      for (const [k, v] of this.failures) if (now - v.first > LOGIN_WINDOW_MS) this.failures.delete(k);
    }
  }

  private async issueTokens(user: any, ipAddress?: string) {
    const payload = { sub: user.id, email: user.email, role: user.role, orgId: user.organizationId };

    const accessToken = this.jwtService.sign(payload);

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    const refreshToken = randomBytes(40).toString('hex');
    await this.prisma.session.create({
      data: { userId: user.id, refreshToken, expiresAt, ipAddress },
    });

    return { accessToken, refreshToken, expiresIn: 900 };
  }
}
