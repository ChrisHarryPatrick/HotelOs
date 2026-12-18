import { IsString, MaxLength, MinLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class ChangePasswordDto {
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(100)
  currentPassword: string;

  @ApiProperty() @IsString() @MinLength(10) @MaxLength(100)
  newPassword: string;
}
