import { PartialType } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

export class CreateBuildingDto {
  @IsString() @MinLength(1) @MaxLength(100) name: string;
  @IsString() @MinLength(1) @MaxLength(20) code: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsOptional() @IsInt() @Min(0) @Max(200) floorCount?: number;
  @IsOptional() @IsIn(['active', 'inactive']) status?: string;
}

export class UpdateBuildingDto extends PartialType(CreateBuildingDto) {}
