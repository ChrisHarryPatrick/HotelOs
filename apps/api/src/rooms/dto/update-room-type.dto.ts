import { ArrayMaxSize, ArrayUnique, IsArray, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';
import { ROOM_FEATURES } from '../../tasks/service-times';

export class UpdateRoomTypeDto {
  @IsOptional() @ValidateIf((_o, v) => v !== null)
  @Matches(/^[1-4]\s+(King|Queen|Double|Full|Twin)$/i, { message: 'Bed setup looks like "1 King" or "2 Queen".' })
  bedConfiguration?: string | null;

  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(ROOM_FEATURES.length) @IsIn(ROOM_FEATURES as unknown as string[], { each: true })
  features?: string[];

  @IsOptional() @IsString() @MinLength(1) @MaxLength(60) name?: string;
  @IsOptional() @IsString() @MaxLength(120) description?: string;
}
