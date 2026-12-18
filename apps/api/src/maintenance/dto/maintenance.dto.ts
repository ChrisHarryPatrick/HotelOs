import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional, IsString, MaxLength, MinLength, ValidateIf } from 'class-validator';

const PRIORITIES = ['URGENT', 'HIGH', 'NORMAL', 'LOW'];
export const MANAGER_STATUSES = ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED', 'ESCALATED'];

// multipart forms send everything as text; "false" must stay false
const toBool = ({ obj, key }: { obj: any; key: string }) => obj[key] === true || obj[key] === 'true';

// What a housekeeper (or manager) reports. Room or area is required so maintenance knows where to go.
export class CreateReportDto {
  @IsString() @MinLength(3) @MaxLength(120) title: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @IsOptional() @IsIn(PRIORITIES) priority?: string;
  @IsOptional() @IsString() @MaxLength(40) roomId?: string;
  @IsOptional() @IsString() @MaxLength(40) areaId?: string;
  @IsOptional() @Transform(toBool) @IsBoolean() affectsRoomStatus?: boolean;
  @IsOptional() @Transform(toBool) @IsBoolean() isGuestDamage?: boolean;
}

export class CreateWorkOrderDto extends CreateReportDto {
  @IsOptional() @IsString() @MaxLength(40) assignedTechnicianId?: string;
}

export class UpdateWorkOrderDto {
  @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @MinLength(3) @MaxLength(120) title?: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @IsOptional() @IsString() @MaxLength(40) roomId?: string;
  @IsOptional() @IsString() @MaxLength(40) areaId?: string;
  @IsOptional() @IsIn(PRIORITIES) priority?: string;
  @IsOptional() @IsIn(MANAGER_STATUSES) status?: string;
  @ValidateIf((_, v) => v !== null) @IsOptional() @IsString() @MaxLength(40) assignedTechnicianId?: string | null;
  @IsOptional() @IsBoolean() affectsRoomStatus?: boolean;
  @IsOptional() @IsBoolean() isGuestDamage?: boolean;
  @IsOptional() @IsString() @MaxLength(2000) resolutionNotes?: string;
}

export class TechnicianNoteDto {
  @IsString() @MinLength(3) @MaxLength(2000) notes: string;
}

export class CreateTechnicianWorkOrderDto extends CreateReportDto {
  @IsOptional() @Transform(({ obj, key }: { obj: any; key: string }) => obj[key] !== false && obj[key] !== 'false') @IsBoolean() assignToMe?: boolean;
}
