import { IsEmail, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

// Housekeeper / maintenance logins are created from the employee record, never here
export const MANAGEABLE_ROLES = ['ORG_OWNER', 'GENERAL_MANAGER', 'HOUSEKEEPING_MANAGER', 'FRONT_DESK_MANAGER', 'HOUSEKEEPING_SUPERVISOR', 'MAINTENANCE_MANAGER', 'AUDITOR'];

export class CreateUserDto {
  @IsEmail() email: string;
  @IsString() @MinLength(10) @MaxLength(100) password: string;
  @IsString() @MinLength(1) @MaxLength(50) firstName: string;
  @IsString() @MinLength(1) @MaxLength(50) lastName: string;
  @IsIn(MANAGEABLE_ROLES) role: string;
  @IsOptional() @IsString() propertyId?: string;
}

export class UpdateUserDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(50) firstName?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(50) lastName?: string;
  @IsOptional() @IsIn(MANAGEABLE_ROLES) role?: string;
  @IsOptional() @IsIn(['active', 'disabled']) status?: string;
  @IsOptional() @IsString() propertyId?: string;
  @IsOptional() @IsString() @MinLength(10) @MaxLength(100) password?: string;
}
