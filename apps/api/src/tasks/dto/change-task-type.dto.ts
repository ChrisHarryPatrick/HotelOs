import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class ChangeTaskTypeDto {
  @IsIn(['CLEANING_CHECKOUT', 'CLEANING_STAYOVER']) type: 'CLEANING_CHECKOUT' | 'CLEANING_STAYOVER';
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}
