import { Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreatePropertyDto } from './dto/create-property.dto';
import { UpdatePropertyDto } from './dto/update-property.dto';

@Injectable()
export class PropertiesService {
  constructor(private prisma: PrismaService) {}

  async findAll(organizationId: string) {
    return this.prisma.property.findMany({
      where: { organizationId },
      include: {
        _count: { select: { rooms: true, employees: true, buildings: true } },
      },
      orderBy: { name: 'asc' },
    });
  }

  async findOne(id: string, organizationId: string) {
    const property = await this.prisma.property.findFirst({
      where: { id, organizationId },
      include: {
        buildings: { orderBy: { name: 'asc' } },
        _count: { select: { rooms: true, employees: true, floors: true } },
      },
    });
    if (!property) throw new NotFoundException('Property not found');
    return property;
  }

  async create(dto: CreatePropertyDto, organizationId: string) {
    return this.prisma.property.create({
      data: { ...dto, organizationId },
    });
  }

  async update(id: string, dto: UpdatePropertyDto, organizationId: string) {
    await this.ensureAccess(id, organizationId);
    return this.prisma.property.update({ where: { id }, data: dto });
  }

  async remove(id: string, organizationId: string) {
    await this.ensureAccess(id, organizationId);
    return this.prisma.property.delete({ where: { id } });
  }

  private async ensureAccess(id: string, organizationId: string) {
    const property = await this.prisma.property.findFirst({ where: { id, organizationId } });
    if (!property) throw new NotFoundException('Property not found');
    return property;
  }
}
