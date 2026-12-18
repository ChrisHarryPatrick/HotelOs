import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { SERVICE_TYPES } from '../tasks/service-types';
import { TechnicianNoteDto } from '../maintenance/dto/maintenance.dto';

export class CompleteMyTaskDto {
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
  @IsOptional() @IsIn(SERVICE_TYPES as unknown as string[]) serviceProvided?: string;
}

export const SKIP_REASONS = ['DO_NOT_DISTURB', 'GUEST_DECLINED', 'NO_ACCESS', 'OTHER'] as const;
const SKIP_TEXT: Record<(typeof SKIP_REASONS)[number], string> = {
  DO_NOT_DISTURB: 'Do not disturb',
  GUEST_DECLINED: 'Guest declined service',
  NO_ACCESS: 'Could not get into the room',
  OTHER: 'Other reason',
};
export const skipReasonText = (r: string) => SKIP_TEXT[r as keyof typeof SKIP_TEXT] ?? r;

export const STOP_REASONS = ['GUEST_IN_ROOM', 'NEED_SUPPLIES', 'NEEDS_REPAIR', 'URGENT_ELSEWHERE', 'STARTED_BY_MISTAKE', 'OTHER'] as const;
const STOP_TEXT: Record<(typeof STOP_REASONS)[number], string> = {
  GUEST_IN_ROOM: 'Guest is in the room',
  NEED_SUPPLIES: 'Waiting for supplies or linen',
  NEEDS_REPAIR: 'Something needs fixing first',
  URGENT_ELSEWHERE: 'Asked to do something more urgent',
  STARTED_BY_MISTAKE: 'Started by mistake',
  OTHER: 'Other reason',
};
export const stopReasonText = (r: (typeof STOP_REASONS)[number]) => STOP_TEXT[r];

export class StopMyTaskDto {
  @IsIn(STOP_REASONS as unknown as string[]) reason: (typeof STOP_REASONS)[number];
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class SkipMyTaskDto {
  @IsIn(SKIP_REASONS as unknown as string[]) reason: (typeof SKIP_REASONS)[number];
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class ResolveJobDto extends TechnicianNoteDto {}
