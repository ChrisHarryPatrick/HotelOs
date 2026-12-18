import { IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { AreaCategory } from '@prisma/client';

export class CreateAreaDto {
  @IsString() @MinLength(2) @MaxLength(80) name: string;
  @IsEnum(AreaCategory) category: AreaCategory;
  @IsOptional() @IsInt() @Min(1) @Max(480) estimatedMinutes?: number;
  @IsOptional() @IsInt() @Min(15) @Max(10080) cleaningFrequencyMinutes?: number;
  @IsOptional() @IsInt() @Min(1) @Max(21) timesPerWeek?: number;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
}

export class UpdateAreaDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(80) name?: string;
  @IsOptional() @IsEnum(AreaCategory) category?: AreaCategory;
  @IsOptional() @IsInt() @Min(1) @Max(480) estimatedMinutes?: number;
  @IsOptional() @IsInt() @Min(15) @Max(10080) cleaningFrequencyMinutes?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(21) timesPerWeek?: number | null;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
}
