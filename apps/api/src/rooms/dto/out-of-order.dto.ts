import { IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class TakeOutOfOrderDto {
  @IsOptional() @IsInt() @Min(1) @Max(365) days?: number;
  @IsOptional() @IsString() @MaxLength(10) returnDate?: string;
  @IsString() @MaxLength(400) reason: string;
  @IsOptional() @IsBoolean() acknowledgeReservations?: boolean;
}

export class UpdateOutOfOrderDto {
  @IsOptional() @IsInt() @Min(1) @Max(365) days?: number;
  @IsOptional() @IsString() @MaxLength(10) returnDate?: string;
  @IsOptional() @IsString() @MaxLength(400) reason?: string;
  @IsOptional() @IsBoolean() acknowledgeReservations?: boolean;
}
