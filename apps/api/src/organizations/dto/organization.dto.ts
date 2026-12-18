import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

// Only these may be changed. Anything else in the request is refused, so it can never reach users, plans or other records.
export class UpdateOrganizationDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(100) name?: string;
  @IsOptional() @IsString() @MaxLength(500) logoUrl?: string;
}
