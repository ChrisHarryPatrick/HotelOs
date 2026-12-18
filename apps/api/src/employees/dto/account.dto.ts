import { IsEmail, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class CreateAccountDto {
  @IsEmail() @MaxLength(120) email: string;
}

export class UpdateAccountDto {
  @IsOptional() @IsIn(['active', 'disabled']) status?: string;
}

export const EMPLOYEE_FIELDS = [
  'firstName', 'lastName', 'email', 'phone', 'department', 'jobRole', 'status', 'employmentType',
  'languages', 'skills', 'maxDailyRooms', 'maxDailyHours', 'notes', 'employeeNumber',
] as const;
