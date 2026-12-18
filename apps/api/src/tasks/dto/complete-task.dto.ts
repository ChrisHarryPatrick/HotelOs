import { IsOptional, IsString, IsArray, IsIn, MaxLength } from 'class-validator';
import { SERVICE_TYPES } from '../service-types';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class CompleteTaskDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000)
  notes?: string;

  @ApiPropertyOptional({ enum: SERVICE_TYPES }) @IsOptional() @IsIn(SERVICE_TYPES as unknown as string[])
  serviceProvided?: string;

  @ApiPropertyOptional() @IsOptional() @IsArray()
  checklist?: any[];
}
