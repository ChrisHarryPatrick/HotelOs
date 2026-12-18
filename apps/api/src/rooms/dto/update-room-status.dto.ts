import { IsEnum, IsOptional, IsString } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { RoomStatus } from '@prisma/client';

export class UpdateRoomStatusDto {
  @ApiProperty({ enum: RoomStatus }) @IsEnum(RoomStatus)
  status: RoomStatus;

  @ApiPropertyOptional() @IsOptional() @IsString()
  notes?: string;
}
