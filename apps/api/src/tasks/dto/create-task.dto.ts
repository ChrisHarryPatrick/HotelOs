import { IsString, IsOptional, IsEnum, IsInt, Min, IsDateString } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { TaskType, TaskStatus, TaskPriority } from '@prisma/client';

export class CreateTaskDto {
  @ApiProperty({ enum: TaskType }) @IsEnum(TaskType)
  type: TaskType;

  @ApiProperty() @IsString()
  title: string;

  @ApiPropertyOptional() @IsOptional() @IsString()
  description?: string;

  @ApiPropertyOptional({ enum: TaskPriority }) @IsOptional() @IsEnum(TaskPriority)
  priority?: TaskPriority;

  @ApiPropertyOptional() @IsOptional() @IsString()
  roomId?: string;

  @ApiPropertyOptional() @IsOptional() @IsString()
  areaId?: string;

  @ApiPropertyOptional() @IsOptional() @IsString()
  reservationId?: string;

  @ApiPropertyOptional() @IsOptional() @IsString()
  assignedEmployeeId?: string;

  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1)
  estimatedMinutes?: number;

  @ApiPropertyOptional() @IsOptional() @IsDateString()
  scheduledFor?: string;

  @ApiPropertyOptional() @IsOptional() @IsDateString()
  dueBy?: string;
}
