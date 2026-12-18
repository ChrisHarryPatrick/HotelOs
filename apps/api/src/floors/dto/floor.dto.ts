import { PartialType } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

export class CreateFloorDto {
  @IsString() @MinLength(1) @MaxLength(100) name: string;
  @IsInt() @Min(-10) @Max(200) number: number;
  @IsOptional() @IsString() @MaxLength(40) buildingId?: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsOptional() @IsIn(['active', 'inactive']) status?: string;
}

export class UpdateFloorDto extends PartialType(CreateFloorDto) {}
