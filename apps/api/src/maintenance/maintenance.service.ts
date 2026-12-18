import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { MaintenanceStatus, Prisma, TaskPriority } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CheckedImage, MaintenancePhotosService, PHOTO_META } from './maintenance-photos.service';
import { CreateReportDto, CreateWorkOrderDto, UpdateWorkOrderDto } from './dto/maintenance.dto';

export interface MaintenanceActor { userId: string; role: string; organizationId: string; employeeId?: string | null }

export const REPORT_INCLUDE = {
  reportingEmployee: { select: { id: true, firstName: true, lastName: true, department: true } },
  assignedTechnician: { select: { id: true, firstName: true, lastName: true } },
  room: { select: { id: true, number: true, floor: { select: { name: true, number: true } } } },
  area: { select: { id: true, name: true } },
  photos: { select: PHOTO_META, orderBy: { createdAt: 'asc' as const } },
} satisfies Prisma.MaintenanceReportInclude;

type ReportRow = Prisma.MaintenanceReportGetPayload<{ include: typeof REPORT_INCLUDE }>;

const ACTIVE: MaintenanceStatus[] = ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'ESCALATED'];
const fullName = (p?: { firstName: string; lastName: string } | null) => (p ? `${p.firstName} ${p.lastName}` : null);

@Injectable()
export class MaintenanceService {
  constructor(private prisma: PrismaService, private photos: MaintenancePhotosService) {}

  async findAll(propertyId: string, filters: { status?: MaintenanceStatus; assignee?: string } = {}) {
    const where: Prisma.MaintenanceReportWhereInput = { propertyId };
    if (filters.status) where.status = filters.status;
    if (filters.assignee === 'unassigned') where.assignedTechnicianId = null;
    else if (filters.assignee) where.assignedTechnicianId = filters.assignee;
    const rows = await this.prisma.maintenanceReport.findMany({
      where, include: REPORT_INCLUDE, orderBy: [{ priority: 'asc' }, { createdAt: 'desc' }], take: 500,
    });
    return this.serializeMany(rows);
  }

  async findOne(id: string, propertyId: string) {
    const r = await this.prisma.maintenanceReport.findFirst({ where: { id, propertyId }, include: REPORT_INCLUDE });
    if (!r) throw new NotFoundException('Maintenance report not found');
    const [item] = await this.serializeMany([r]);
    return { ...item, activity: await this.activity(id) };
  }

  async locations(propertyId: string) {
    const [rooms, areas] = await Promise.all([
      this.prisma.room.findMany({ where: { propertyId }, select: { id: true, number: true, floor: { select: { name: true } } } }),
      this.prisma.area.findMany({ where: { propertyId }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    ]);
    const n = (x: string) => parseInt(x.replace(/\D/g, ''), 10) || 0;
    return { rooms: rooms.sort((a, b) => n(a.number) - n(b.number)), areas };
  }

  technicians(propertyId: string) {
    return this.prisma.employee.findMany({
      where: { propertyId, department: 'MAINTENANCE', status: 'ACTIVE' },
      select: { id: true, firstName: true, lastName: true, jobRole: true },
      orderBy: { lastName: 'asc' },
    });
  }

  async createReport(dto: CreateReportDto | CreateWorkOrderDto, propertyId: string, actor: MaintenanceActor, images: CheckedImage[], asEmployee: boolean, at: Date = new Date()) {
    await this.assertLocation(propertyId, dto.roomId, dto.areaId);
    const technicianId = (dto as CreateWorkOrderDto).assignedTechnicianId;
    if (technicianId) await this.assertTechnician(propertyId, technicianId);
    if (asEmployee && !actor.employeeId) throw new BadRequestException('Your login is not linked to an employee.');

    const created = await this.prisma.$transaction(async tx => {
      const report = await tx.maintenanceReport.create({
        data: {
          propertyId, title: dto.title.trim(), description: dto.description?.trim() ?? '',
          priority: (dto.priority as TaskPriority) ?? 'NORMAL',
          roomId: dto.roomId ?? null, areaId: dto.areaId ?? null,
          reportingEmployeeId: asEmployee ? actor.employeeId! : null,
          createdByUserId: actor.userId,
          assignedTechnicianId: technicianId ?? null,
          status: technicianId ? 'ASSIGNED' : 'OPEN',
          affectsRoomStatus: dto.affectsRoomStatus ?? false,
          isGuestDamage: dto.isGuestDamage ?? false,
          createdAt: at,
          photos: { create: this.photos.nested(images, propertyId, actor.userId, 'REPORT') },
        },
        select: { id: true },
      });
      await tx.auditLog.create({
        data: { organizationId: actor.organizationId, propertyId, userId: actor.userId, action: 'MAINTENANCE_CREATED', resource: 'MAINTENANCE_REPORT', resourceId: report.id, details: { title: dto.title, photos: images.length, assignedTo: technicianId ?? null } },
      });
      return report;
    });
    return this.findOne(created.id, propertyId);
  }

  async update(id: string, dto: UpdateWorkOrderDto, propertyId: string, actor: MaintenanceActor) {
    const r = await this.prisma.maintenanceReport.findFirst({ where: { id, propertyId } });
    if (!r) throw new NotFoundException('Maintenance report not found');

    const data: Prisma.MaintenanceReportUncheckedUpdateInput = {};
    for (const k of ['title', 'description', 'resolutionNotes'] as const) if (dto[k] !== undefined) data[k] = dto[k]!.trim();
    if (dto.priority !== undefined) data.priority = dto.priority as TaskPriority;
    if (dto.affectsRoomStatus !== undefined) data.affectsRoomStatus = dto.affectsRoomStatus;
    if (dto.isGuestDamage !== undefined) data.isGuestDamage = dto.isGuestDamage;

    if (dto.roomId || dto.areaId) {
      if (dto.roomId && dto.areaId) throw new BadRequestException('Choose a room or a public area, not both.');
      await this.assertLocation(propertyId, dto.roomId, dto.areaId);
      if ((dto.roomId ?? null) !== r.roomId || (dto.areaId ?? null) !== r.areaId) {
        data.roomId = dto.roomId ?? null;
        data.areaId = dto.areaId ?? null;
      }
      if (dto.areaId) data.affectsRoomStatus = false; // only a room can be held back from sale
    }

    let technicianId = r.assignedTechnicianId;
    let status: MaintenanceStatus = dto.status !== undefined ? (dto.status as MaintenanceStatus) : r.status;
    const assignmentChanged = dto.assignedTechnicianId !== undefined && dto.assignedTechnicianId !== r.assignedTechnicianId;
    if (dto.assignedTechnicianId !== undefined) {
      if (dto.assignedTechnicianId === null) {
        technicianId = null;
        if (dto.status === undefined && ['ASSIGNED', 'IN_PROGRESS'].includes(r.status)) status = 'OPEN';
      } else {
        await this.assertTechnician(propertyId, dto.assignedTechnicianId);
        technicianId = dto.assignedTechnicianId;
        if (dto.status === undefined && r.status === 'OPEN') status = 'ASSIGNED';
      }
      data.assignedTechnicianId = technicianId;
    }
    if (['ASSIGNED', 'IN_PROGRESS'].includes(status) && !technicianId) throw new BadRequestException('Assign a technician before setting this status.');
    if (status !== r.status) {
      data.status = status;
      if (status === 'RESOLVED') data.resolvedAt = new Date();
      else data.resolvedAt = null;
      if (status === 'IN_PROGRESS' && !r.startedAt) data.startedAt = new Date();
      if (status === 'CLOSED') { data.approvedAt = new Date(); data.approvedByUserId = actor.userId; }
      else if (r.status === 'CLOSED') { data.approvedAt = null; data.approvedByUserId = null; }
    }
    // Drop anything sent back unchanged, and keep what the wording and place were before, so an edit never loses them
    for (const k of ['title', 'description', 'affectsRoomStatus'] as const) if (data[k] === r[k]) delete data[k];
    const wording = { title: 'title', description: 'details', roomId: 'place', areaId: 'place', affectsRoomStatus: 'room flag' } as const;
    const edited = (Object.keys(wording) as (keyof typeof wording)[]).filter(k => k in data);
    const previous = Object.fromEntries(edited.map(k => [k, r[k]]));
    if (!Object.keys(data).length) return this.findOne(id, propertyId);

    await this.prisma.$transaction([
      this.prisma.maintenanceReport.update({ where: { id }, data }),
      this.prisma.auditLog.create({
        data: {
          organizationId: actor.organizationId, propertyId, userId: actor.userId, resource: 'MAINTENANCE_REPORT', resourceId: id,
          action: assignmentChanged ? (technicianId ? 'MAINTENANCE_ASSIGNED' : 'MAINTENANCE_UNASSIGNED') : status !== r.status ? 'MAINTENANCE_STATUS_CHANGED' : 'MAINTENANCE_UPDATED',
          details: { from: r.status, to: status, assignedTo: technicianId, fields: Object.keys(data), ...(edited.length ? { previous, note: `Changed ${[...new Set(edited.map(k => wording[k]))].join(', ')}` } : {}) },
        },
      }),
    ]);
    return this.findOne(id, propertyId);
  }

  async deleteMany(ids: string[], propertyId: string, actor: MaintenanceActor) {
    const reports = await this.prisma.maintenanceReport.findMany({
      where: { id: { in: ids }, propertyId },
      include: { room: { select: { number: true } }, area: { select: { name: true } }, _count: { select: { photos: true } } },
    });
    if (!reports.length) throw new NotFoundException('Maintenance report not found');
    await this.prisma.$transaction(reports.flatMap(r => [
      this.prisma.maintenanceReport.delete({ where: { id: r.id } }),
      this.prisma.auditLog.create({
        data: {
          organizationId: actor.organizationId, propertyId, userId: actor.userId, action: 'MAINTENANCE_DELETED', resource: 'MAINTENANCE_REPORT', resourceId: r.id,
          details: {
            job: r.room ? `Room ${r.room.number}` : r.area?.name ?? null, title: r.title, description: r.description, status: r.status,
            guestDamage: r.isGuestDamage, resolutionNotes: r.resolutionNotes, photos: r._count.photos, reportedAt: r.createdAt.toISOString(),
          },
        },
      }),
    ]));
    return { deleted: reports.length };
  }

  async approve(id: string, propertyId: string, actor: MaintenanceActor) {
    const r = await this.ensureReport(id, propertyId);
    if (r.status !== 'RESOLVED') throw new BadRequestException(r.status === 'CLOSED' ? 'This work order is already approved.' : 'Only finished work (waiting for approval) can be approved.');
    await this.prisma.$transaction([
      this.prisma.maintenanceReport.update({ where: { id }, data: { status: 'CLOSED', approvedAt: new Date(), approvedByUserId: actor.userId } }),
      this.prisma.auditLog.create({ data: { organizationId: actor.organizationId, propertyId, userId: actor.userId, action: 'MAINTENANCE_APPROVED', resource: 'MAINTENANCE_REPORT', resourceId: id, details: { from: 'RESOLVED', to: 'CLOSED' } } }),
    ]);
    return this.findOne(id, propertyId);
  }

  async sendBack(id: string, propertyId: string, notes: string, actor: MaintenanceActor) {
    const r = await this.ensureReport(id, propertyId);
    if (r.status !== 'RESOLVED') throw new BadRequestException('Only finished work (waiting for approval) can be sent back.');
    if (!r.assignedTechnicianId) throw new BadRequestException('Assign a technician first.');
    const reason = notes.trim();
    if (reason.length < 3) throw new BadRequestException('Tell the technician what still needs to be done.');
    await this.prisma.$transaction([
      this.prisma.maintenanceReport.update({ where: { id }, data: { status: 'ASSIGNED', resolvedAt: null, resolutionNotes: null } }),
      this.prisma.auditLog.create({ data: { organizationId: actor.organizationId, propertyId, userId: actor.userId, action: 'MAINTENANCE_SENT_BACK', resource: 'MAINTENANCE_REPORT', resourceId: id, details: { from: 'RESOLVED', to: 'ASSIGNED', note: reason, previousResolution: r.resolutionNotes } } }),
    ]);
    return this.findOne(id, propertyId);
  }

  async addPhotos(id: string, propertyId: string, images: CheckedImage[], actor: MaintenanceActor) {
    await this.ensureReport(id, propertyId);
    const photos = await this.photos.addToReport(id, propertyId, images, actor.userId, 'REPORT');
    await this.prisma.auditLog.create({ data: { organizationId: actor.organizationId, propertyId, userId: actor.userId, action: 'MAINTENANCE_PHOTOS_ADDED', resource: 'MAINTENANCE_REPORT', resourceId: id, details: { count: images.length } } });
    return photos;
  }

  async ensureReport(id: string, propertyId: string) {
    const r = await this.prisma.maintenanceReport.findFirst({ where: { id, propertyId } });
    if (!r) throw new NotFoundException('Maintenance report not found');
    return r;
  }

  // Work assigned to one maintenance employee. `active` = still to do; `done` = resolved, closed or handed back to the manager in the last 90 days.
  async forTechnician(propertyId: string, employeeId: string, scope: 'active' | 'done') {
    const where: Prisma.MaintenanceReportWhereInput = scope === 'active'
      ? { propertyId, OR: [
          { assignedTechnicianId: employeeId, status: { in: ['ASSIGNED', 'IN_PROGRESS'] } },
          { reportingEmployeeId: employeeId, status: 'OPEN' },
        ] }
      : { propertyId, assignedTechnicianId: employeeId, status: { in: ['RESOLVED', 'CLOSED', 'ESCALATED'] }, updatedAt: { gte: new Date(Date.now() - 90 * 86_400_000) } };
    const rows = await this.prisma.maintenanceReport.findMany({
      where, include: REPORT_INCLUDE, take: 200,
      orderBy: scope === 'active' ? [{ priority: 'asc' }, { createdAt: 'asc' }] : [{ resolvedAt: 'desc' }],
    });
    return this.serializeMany(rows);
  }

  async oneForTechnician(id: string, propertyId: string, employeeId: string) {
    const r = await this.prisma.maintenanceReport.findFirst({ where: { id, propertyId, OR: [{ assignedTechnicianId: employeeId }, { reportingEmployeeId: employeeId }] }, include: REPORT_INCLUDE });
    if (!r) throw new NotFoundException('Job not found');
    const [item] = await this.serializeMany([r]);
    return { ...item, activity: await this.activity(id) };
  }

  async technicianAction(id: string, propertyId: string, actor: MaintenanceActor, action: 'start' | 'resolve' | 'escalate', notes: string | undefined, images: CheckedImage[] = [], at: Date = new Date()) {
    if (!actor.employeeId) throw new BadRequestException('Your login is not linked to an employee.');
    const r = await this.prisma.maintenanceReport.findFirst({ where: { id, propertyId, assignedTechnicianId: actor.employeeId } });
    if (!r) throw new NotFoundException('Job not found');

    const open: MaintenanceStatus[] = ['ASSIGNED', 'IN_PROGRESS'];
    if (action === 'start' && r.status !== 'ASSIGNED') throw new BadRequestException(r.status === 'IN_PROGRESS' ? 'You already started this job.' : `This job is ${r.status.toLowerCase().replace('_', ' ')}, so it cannot be started.`);
    if (action !== 'start' && !open.includes(r.status)) throw new BadRequestException(`This job is ${r.status.toLowerCase().replace('_', ' ')}, so it cannot be changed.`);
    const note = notes?.trim();
    if (action !== 'start' && (!note || note.length < 3)) throw new BadRequestException(action === 'resolve' ? 'Write what you did to fix it.' : 'Write why it cannot be finished.');

    const now = r.startedAt && at < r.startedAt ? r.startedAt : at;
    const data: Prisma.MaintenanceReportUncheckedUpdateInput =
      action === 'start' ? { status: 'IN_PROGRESS', startedAt: now }
      : action === 'resolve' ? { status: 'RESOLVED', resolutionNotes: note, resolvedAt: now, startedAt: r.startedAt ?? now }
      : { status: 'ESCALATED' };
    await this.prisma.$transaction(async tx => {
      await tx.maintenanceReport.update({ where: { id }, data });
      if (action === 'resolve' && images.length) {
        const existing = await tx.maintenancePhoto.count({ where: { reportId: id } });
        if (existing + images.length > 12) throw new BadRequestException('A report can hold up to 12 photos.');
        await tx.maintenancePhoto.createMany({ data: images.map(i => ({ reportId: id, propertyId, uploadedByUserId: actor.userId, stage: 'RESOLUTION', mimeType: i.mimeType, sizeBytes: i.sizeBytes, data: i.data })) });
      }
      await tx.auditLog.create({
        data: {
          organizationId: actor.organizationId, propertyId, userId: actor.userId, resource: 'MAINTENANCE_REPORT', resourceId: id,
          action: action === 'start' ? 'MAINTENANCE_STARTED' : action === 'resolve' ? 'MAINTENANCE_RESOLVED' : 'MAINTENANCE_ESCALATED',
          details: { from: r.status, to: data.status, note: note ?? null, photos: images.length },
        },
      });
    });
    return this.oneForTechnician(id, propertyId, actor.employeeId);
  }

  async forReporter(propertyId: string, employeeId: string) {
    const rows = await this.prisma.maintenanceReport.findMany({ where: { propertyId, reportingEmployeeId: employeeId }, include: REPORT_INCLUDE, orderBy: { createdAt: 'desc' }, take: 50 });
    return this.serializeMany(rows);
  }

  async serializeMany(rows: ReportRow[]) {
    const ids = [...new Set(rows.map(r => r.createdByUserId).filter((x): x is string => !!x))];
    const users = ids.length ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, firstName: true, lastName: true } }) : [];
    const names = new Map(users.map(u => [u.id, fullName(u)!]));
    return rows.map(({ createdByUserId, ...r }) => ({
      ...r,
      isActive: r.status !== 'CLOSED',
      awaitingApproval: r.status === 'RESOLVED',
      reportedBy: r.reportingEmployee
        ? { name: fullName(r.reportingEmployee), role: r.reportingEmployee.department === 'MAINTENANCE' ? 'Maintenance' : 'Housekeeping' }
        : { name: (createdByUserId && names.get(createdByUserId)) || 'Management', role: 'Management' },
    }));
  }

  async activity(reportId: string) {
    const logs = await this.prisma.auditLog.findMany({ where: { resource: 'MAINTENANCE_REPORT', resourceId: reportId }, orderBy: { createdAt: 'asc' }, take: 100 });
    const userIds = [...new Set(logs.map(l => l.userId).filter((x): x is string => !!x))];
    const users = userIds.length ? await this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, firstName: true, lastName: true } }) : [];
    const names = new Map(users.map(u => [u.id, fullName(u)!]));
    return logs.map(l => ({
      action: l.action,
      at: l.createdAt,
      by: (l.userId && names.get(l.userId)) || null,
      note: (l.details as any)?.note ?? null,
      from: (l.details as any)?.from ?? null,
      to: (l.details as any)?.to ?? null,
    }));
  }

  private async assertLocation(propertyId: string, roomId?: string, areaId?: string) {
    if (!roomId && !areaId) throw new BadRequestException('Choose the room or area where the problem is.');
    if (roomId && !(await this.prisma.room.findFirst({ where: { id: roomId, propertyId }, select: { id: true } }))) throw new BadRequestException('Room not found.');
    if (areaId && !(await this.prisma.area.findFirst({ where: { id: areaId, propertyId }, select: { id: true } }))) throw new BadRequestException('Area not found.');
  }

  private async assertTechnician(propertyId: string, employeeId: string) {
    const t = await this.prisma.employee.findFirst({ where: { id: employeeId, propertyId, department: 'MAINTENANCE', status: 'ACTIVE' }, select: { id: true } });
    if (!t) throw new BadRequestException('Choose an active maintenance employee.');
  }
}
