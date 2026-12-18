import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateFloorDto, UpdateFloorDto } from './dto/floor.dto';

@Injectable()
export class FloorsService {
  constructor(private prisma: PrismaService) {}

  findAll(propertyId: string, buildingId?: string) {
    return this.prisma.floor.findMany({
      where: { propertyId, ...(buildingId ? { buildingId } : {}) },
      include: { _count: { select: { rooms: true, areas: true } } },
      orderBy: [{ building: { name: 'asc' } }, { number: 'asc' }],
    });
  }

  async findOne(id: string, propertyId: string) {
    const f = await this.prisma.floor.findFirst({ where: { id, propertyId } });
    if (!f) throw new NotFoundException('Floor not found');
    return f;
  }

  async create(dto: CreateFloorDto, propertyId: string) {
    await this.assertBuilding(dto.buildingId, propertyId);
    return this.prisma.floor.create({ data: { ...dto, propertyId } });
  }

  async update(id: string, dto: UpdateFloorDto, propertyId: string) {
    const f = await this.prisma.floor.findFirst({ where: { id, propertyId } });
    if (!f) throw new NotFoundException('Floor not found');
    await this.assertBuilding(dto.buildingId, propertyId);
    return this.prisma.floor.update({ where: { id }, data: dto });
  }

  async remove(id: string, propertyId: string) {
    const f = await this.prisma.floor.findFirst({ where: { id, propertyId } });
    if (!f) throw new NotFoundException('Floor not found');
    return this.prisma.floor.delete({ where: { id } });
  }

  private async assertBuilding(buildingId: string | undefined, propertyId: string) {
    if (buildingId && !(await this.prisma.building.findFirst({ where: { id: buildingId, propertyId }, select: { id: true } }))) throw new BadRequestException('Building not found.');
  }
}
