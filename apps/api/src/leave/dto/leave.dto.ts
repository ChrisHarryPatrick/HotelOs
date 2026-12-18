import { IsBoolean, IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class StaffLeaveDto {
  @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) startDate: string;
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) endDate?: string;
  @IsOptional() @IsBoolean() allDay?: boolean;
  @IsOptional() @IsString() @Matches(/^\d{2}:\d{2}$/) startTime?: string;
  @IsOptional() @IsString() @Matches(/^\d{2}:\d{2}$/) endTime?: string;
  @IsString() @MaxLength(400) reason: string;
}

export class ManagerLeaveDto extends StaffLeaveDto {
  @IsString() employeeId: string;
}

export class LeaveDecisionDto {
  @IsIn(['APPROVED', 'DENIED']) decision: 'APPROVED' | 'DENIED';
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class LeaveNoteDto {
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}
