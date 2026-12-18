import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { reachableStaffRoles } from './audience';
import { AUDIENCES } from './messages.dto';
import { CheckedImage } from '../maintenance/maintenance-photos.service';

export interface Sender { userId: string; role: string; employeeId?: string | null }

const KEEP = 200;
// Pictures are listed by id only; the bytes are fetched one at a time by someone allowed to see them.
const SHOWN = {
  id: true, fromStaff: true, senderName: true, body: true, important: true, readAt: true, createdAt: true,
  images: { select: { id: true, mimeType: true, sizeBytes: true }, orderBy: { createdAt: 'asc' as const } },
} as const;

function content(body: string | undefined, images: CheckedImage[]) {
  const text = (body ?? '').trim();
  if (!text && !images.length) throw new BadRequestException('Write a message or add a picture.');
  return text;
}
const nested = (propertyId: string, images: CheckedImage[]) => ({ create: images.map(i => ({ propertyId, mimeType: i.mimeType, sizeBytes: i.sizeBytes, data: i.data })) });

// One conversation per housekeeper or technician, between that person and management.
// A staff login only ever reaches its own conversation: the employee comes from the login, never from the request.
@Injectable()
export class MessagesService {
  constructor(private prisma: PrismaService) {}

  private async reachable(propertyId: string, role: string) {
    const logins = await this.prisma.user.findMany({
      where: { propertyId, status: 'active', employeeId: { not: null }, role: { in: reachableStaffRoles(role) } },
      select: { employeeId: true, role: true },
    });
    const staffRole = new Map(logins.map(l => [l.employeeId!, l.role]));
    const employees = await this.prisma.employee.findMany({
      where: { propertyId, id: { in: [...staffRole.keys()] } }, select: { id: true, firstName: true, lastName: true },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
    });
    return employees.map(e => ({ employeeId: e.id, name: `${e.firstName} ${e.lastName}`, team: staffRole.get(e.id) === 'HOUSEKEEPER' ? 'HOUSEKEEPING' as const : 'MAINTENANCE' as const }));
  }

  private async person(propertyId: string, role: string, employeeId: string) {
    const found = (await this.reachable(propertyId, role)).find(p => p.employeeId === employeeId);
    if (!found) throw new NotFoundException('That person is not one you can message.');
    return found;
  }

  async contacts(propertyId: string, role: string) {
    const people = await this.reachable(propertyId, role);
    const ids = people.map(p => p.employeeId);
    const [latest, unread] = await Promise.all([
      this.prisma.message.findMany({ where: { propertyId, employeeId: { in: ids } }, orderBy: { createdAt: 'desc' }, distinct: ['employeeId'], select: { ...SHOWN, employeeId: true } }),
      this.prisma.message.groupBy({ by: ['employeeId'], where: { propertyId, employeeId: { in: ids }, fromStaff: true, readAt: null }, _count: { _all: true } }),
    ]);
    const last = new Map(latest.map(m => [m.employeeId, m]));
    const count = new Map(unread.map(u => [u.employeeId, u._count._all]));
    const list = people.map(p => ({ ...p, unread: count.get(p.employeeId) ?? 0, last: last.get(p.employeeId) ?? null }));
    list.sort((a, b) => Number(b.unread > 0) - Number(a.unread > 0) || (b.last?.createdAt.getTime() ?? 0) - (a.last?.createdAt.getTime() ?? 0));
    return { people: list, unread: list.reduce((s, p) => s + p.unread, 0) };
  }

  async thread(propertyId: string, role: string, employeeId: string) {
    const person = await this.person(propertyId, role, employeeId);
    return { person, messages: await this.history(propertyId, employeeId) };
  }

  async sendToOne(propertyId: string, from: Sender, employeeId: string, body: string | undefined, important = false, images: CheckedImage[] = []) {
    await this.person(propertyId, from.role, employeeId);
    const text = content(body, images);
    const senderName = await this.nameOf(from.userId);
    return this.prisma.message.create({ data: { propertyId, employeeId, fromStaff: false, senderId: from.userId, senderName, body: text, important, images: nested(propertyId, images) }, select: SHOWN });
  }

  async sendToTeam(propertyId: string, from: Sender, audience: (typeof AUDIENCES)[number], body: string | undefined, important = false, images: CheckedImage[] = []) {
    const people = (await this.reachable(propertyId, from.role)).filter(p => audience === 'ALL' || p.team === audience);
    if (!people.length) throw new BadRequestException('There is nobody with a login to send this to.');
    const text = content(body, images);
    const senderName = await this.nameOf(from.userId);
    // Each person gets their own copy, so deleting or reading one never affects another
    await this.prisma.$transaction(people.map(p => this.prisma.message.create({
      data: { propertyId, employeeId: p.employeeId, fromStaff: false, senderId: from.userId, senderName, body: text, important, images: nested(propertyId, images) }, select: { id: true },
    })));
    return { sent: people.length };
  }

  async readFromStaff(propertyId: string, role: string, employeeId: string, ids: string[]) {
    await this.person(propertyId, role, employeeId);
    return this.markRead(propertyId, employeeId, true, ids);
  }

  private own(user: Sender): string {
    if (!user.employeeId) throw new ForbiddenException('This login is not linked to a staff record.');
    return user.employeeId;
  }

  async mine(propertyId: string, user: Sender) {
    const messages = await this.history(propertyId, this.own(user));
    return { messages, unread: messages.filter(m => !m.fromStaff && !m.readAt).length };
  }

  async sendMine(propertyId: string, user: Sender, body: string | undefined, at: Date, images: CheckedImage[] = []) {
    const employeeId = this.own(user);
    const text = content(body, images);
    const senderName = await this.nameOf(user.userId);
    return this.prisma.message.create({ data: { propertyId, employeeId, fromStaff: true, senderId: user.userId, senderName, body: text, createdAt: at, images: nested(propertyId, images) }, select: SHOWN });
  }

  readMine(propertyId: string, user: Sender, ids: string[]) {
    return this.markRead(propertyId, this.own(user), false, ids);
  }

  async imageForManager(propertyId: string, role: string, employeeId: string, imageId: string) {
    await this.person(propertyId, role, employeeId);
    return this.image(propertyId, employeeId, imageId);
  }

  imageForMe(propertyId: string, user: Sender, imageId: string) {
    return this.image(propertyId, this.own(user), imageId);
  }

  // Only a picture that belongs to this conversation can be read through it.
  private async image(propertyId: string, employeeId: string, imageId: string) {
    const img = await this.prisma.messageImage.findFirst({ where: { id: imageId, propertyId, message: { employeeId, propertyId } }, select: { mimeType: true, data: true } });
    if (!img) throw new NotFoundException('Picture not found');
    return { mimeType: img.mimeType, data: Buffer.from(img.data) };
  }

  private async history(propertyId: string, employeeId: string) {
    const newest = await this.prisma.message.findMany({ where: { propertyId, employeeId }, orderBy: { createdAt: 'desc' }, take: KEEP, select: SHOWN });
    return newest.reverse();
  }

  // Only messages the other side sent, in this one conversation, can be marked read.
  private async markRead(propertyId: string, employeeId: string, fromStaff: boolean, ids: string[]) {
    const res = await this.prisma.message.updateMany({ where: { id: { in: ids }, propertyId, employeeId, fromStaff, readAt: null }, data: { readAt: new Date() } });
    return { read: res.count };
  }

  private async nameOf(userId: string) {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { firstName: true, lastName: true } });
    return u ? `${u.firstName} ${u.lastName}` : 'Unknown';
  }
}
