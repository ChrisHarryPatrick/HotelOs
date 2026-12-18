import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateBuildingDto, UpdateBuildingDto } from './dto/building.dto';

@Injectable()
export class BuildingsService {
  constructor(private prisma: PrismaService) {}

  findAll(propertyId: string) {
    return this.prisma.building.findMany({ where: { propertyId }, include: { _count: { select: { rooms: true, floors: true } } }, orderBy: { name: 'asc' } });
  }

  async findOne(id: string, propertyId: string) {
    const b = await this.prisma.building.findFirst({ where: { id, propertyId }, include: { floors: { orderBy: { number: 'asc' } } } });
    if (!b) throw new NotFoundException('Building not found');
    return b;
  }

  create(dto: CreateBuildingDto, propertyId: string) {
    return this.prisma.building.create({ data: { ...dto, propertyId } });
  }

  async update(id: string, dto: UpdateBuildingDto, propertyId: string) {
    const b = await this.prisma.building.findFirst({ where: { id, propertyId } });
    if (!b) throw new NotFoundException('Building not found');
    return this.prisma.building.update({ where: { id }, data: dto });
  }

  async remove(id: string, propertyId: string) {
    const b = await this.prisma.building.findFirst({ where: { id, propertyId } });
    if (!b) throw new NotFoundException('Building not found');
    return this.prisma.building.delete({ where: { id } });
  }
}
