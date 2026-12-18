import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { detectImageType, ImageMime, MAX_PHOTOS_PER_REPORT, MAX_PHOTOS_PER_UPLOAD, MAX_PHOTO_BYTES, UploadedImage } from './image-validation';

export interface Viewer { role: string; userId: string; employeeId?: string | null }
export interface CheckedImage { data: Buffer; mimeType: ImageMime; sizeBytes: number }

@Injectable()
export class MaintenancePhotosService {
  constructor(private prisma: PrismaService) {}

  check(files: UploadedImage[] | undefined): CheckedImage[] {
    const list = files ?? [];
    if (list.length > MAX_PHOTOS_PER_UPLOAD) throw new BadRequestException(`You can add up to ${MAX_PHOTOS_PER_UPLOAD} photos at a time.`);
    return list.map((f, i) => {
      if (!f?.buffer?.length) throw new BadRequestException(`Photo ${i + 1} is empty.`);
      if (f.size > MAX_PHOTO_BYTES) throw new BadRequestException(`Photo ${i + 1} is larger than ${MAX_PHOTO_BYTES / 1024 / 1024} MB.`);
      const mimeType = detectImageType(f.buffer);
      if (!mimeType) throw new BadRequestException(`Photo ${i + 1} is not a JPEG, PNG or WebP image.`);
      return { data: f.buffer, mimeType, sizeBytes: f.size };
    });
  }

  // Photo rows to nest inside a report create (checked images only).
  nested(images: CheckedImage[], propertyId: string, userId: string, stage: 'REPORT' | 'RESOLUTION'): Prisma.MaintenancePhotoCreateWithoutReportInput[] {
    return images.map(i => ({ propertyId, uploadedByUserId: userId, stage, mimeType: i.mimeType, sizeBytes: i.sizeBytes, data: i.data }));
  }

  async addToReport(reportId: string, propertyId: string, images: CheckedImage[], userId: string, stage: 'REPORT' | 'RESOLUTION') {
    if (!images.length) throw new BadRequestException('Choose at least one photo.');
    const existing = await this.prisma.maintenancePhoto.count({ where: { reportId } });
    if (existing + images.length > MAX_PHOTOS_PER_REPORT) throw new BadRequestException(`A report can hold up to ${MAX_PHOTOS_PER_REPORT} photos.`);
    await this.prisma.maintenancePhoto.createMany({
      data: images.map(i => ({ reportId, propertyId, uploadedByUserId: userId, stage, mimeType: i.mimeType, sizeBytes: i.sizeBytes, data: i.data })),
    });
    return this.prisma.maintenancePhoto.findMany({ where: { reportId }, select: PHOTO_META, orderBy: { createdAt: 'asc' } });
  }

  // The picture itself. Managers see every report in their property; a housekeeper only the reports they filed;
  // a maintenance technician only the reports assigned to them.
  async read(reportId: string, photoId: string, propertyId: string, viewer: Viewer) {
    const photo = await this.prisma.maintenancePhoto.findFirst({
      where: { id: photoId, reportId, propertyId },
      select: { mimeType: true, data: true, report: { select: { reportingEmployeeId: true, assignedTechnicianId: true } } },
    });
    if (!photo) throw new NotFoundException('Photo not found');
    if (viewer.role === 'HOUSEKEEPER' && (!viewer.employeeId || photo.report.reportingEmployeeId !== viewer.employeeId)) throw new ForbiddenException('You can only see photos from your own reports.');
    if (viewer.role === 'MAINTENANCE_EMPLOYEE' && (!viewer.employeeId || (photo.report.assignedTechnicianId !== viewer.employeeId && photo.report.reportingEmployeeId !== viewer.employeeId))) throw new ForbiddenException('This photo is not on a job assigned to you.');
    return { mimeType: photo.mimeType, data: Buffer.from(photo.data) };
  }
}

export const PHOTO_META = { id: true, stage: true, mimeType: true, sizeBytes: true, createdAt: true } as const;
