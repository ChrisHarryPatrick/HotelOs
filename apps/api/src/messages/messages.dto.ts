import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

const trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

export class StaffMessageDto {
  @trim() @IsOptional() @IsString() @MaxLength(1000) body?: string;
}

// Forms sent with pictures arrive as text, so "true" and "false" are turned back into booleans.
const flag = () => Transform(({ obj, key }) => (obj[key] === 'true' ? true : obj[key] === 'false' ? false : obj[key]));

export class ManagerMessageDto extends StaffMessageDto {
  @flag() @IsOptional() @IsBoolean() important?: boolean;
}

export const AUDIENCES = ['ALL', 'HOUSEKEEPING', 'MAINTENANCE'] as const;

export class BroadcastDto extends ManagerMessageDto {
  @IsIn(AUDIENCES as unknown as string[]) audience: (typeof AUDIENCES)[number];
}

export class ReadDto {
  @IsArray() @ArrayMaxSize(200) @IsString({ each: true }) ids: string[];
}
