import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, Min } from 'class-validator';

export class CopyScheduleDto {
  @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) sourceDate: string;
  @IsIn(['NEXT_WEEK', 'WEEKS', 'MONTH']) mode: 'NEXT_WEEK' | 'WEEKS' | 'MONTH';
  @IsOptional() @IsInt() @Min(1) @Max(8) weeks?: number;
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}$/) month?: string;
  @IsOptional() @IsIn(['HOUSEKEEPING', 'MAINTENANCE', 'ALL']) department?: string;
  @IsOptional() @IsBoolean() overwrite?: boolean;
  // Preview only: say what would happen and change nothing
  @IsOptional() @IsBoolean() dryRun?: boolean;
}
