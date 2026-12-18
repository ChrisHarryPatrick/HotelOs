import { PartialType } from '@nestjs/swagger';
import { ReservationStatus } from '@prisma/client';
import { IsBoolean, IsDateString, IsEmail, IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

export class CreateReservationDto {
  @IsString() @MaxLength(40) roomId: string;
  @IsString() @MinLength(1) @MaxLength(200) guestName: string;
  @IsDateString() checkIn: string;
  @IsDateString() checkOut: string;
  @IsOptional() @IsString() @MaxLength(60) pmsReservationId?: string;
  @IsOptional() @IsString() @MaxLength(60) confirmationNumber?: string;
  @IsOptional() @IsEmail() guestEmail?: string;
  @IsOptional() @IsString() @MaxLength(40) guestPhone?: string;
  @IsOptional() @IsInt() @Min(1) @Max(20) guestCount?: number;
  @IsOptional() @IsEnum(ReservationStatus) status?: ReservationStatus;
  @IsOptional() @IsBoolean() isVip?: boolean;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @IsOptional() @IsString() @MaxLength(2000) specialRequests?: string;
}

export class UpdateReservationDto extends PartialType(CreateReservationDto) {}
