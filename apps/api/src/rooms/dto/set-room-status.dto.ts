import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class SetRoomStatusDto {
  @IsIn(['CLEAN', 'DIRTY', 'OFF_SALE']) to: 'CLEAN' | 'DIRTY' | 'OFF_SALE';
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}
