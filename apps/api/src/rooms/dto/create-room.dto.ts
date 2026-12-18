import { IsString, IsOptional, IsBoolean, IsInt, Min, Max, MinLength, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { RoomStatus } from '@prisma/client';

export class CreateRoomDto {
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(10)
  number: string;

  @ApiPropertyOptional() @IsOptional() @IsString()
  name?: string;

  @ApiPropertyOptional() @IsOptional() @IsString()
  floorId?: string;

  @ApiPropertyOptional() @IsOptional() @IsString()
  buildingId?: string;

  @ApiPropertyOptional() @IsOptional() @IsString()
  roomTypeId?: string;

  @ApiPropertyOptional() @IsOptional() @IsBoolean()
  isVip?: boolean;

  @ApiPropertyOptional() @IsOptional() @IsBoolean()
  hasJacuzzi?: boolean;
}
